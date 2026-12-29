import { app, BrowserWindow, dialog, ipcMain, nativeImage, nativeTheme, protocol, screen, shell } from 'electron'
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { constants, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { copyFile, link, lstat, readdir, stat, unlink } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { promisify } from 'node:util'
import { allPosts, exists, imageExtensions, inside, postInfo, updatePost } from './content'
import { scanHugoArtifacts, removeHugoArtifacts } from './hugo-artifacts'
import { canDiscard, canStage, defaultCommitMessage, isStaged, type GitChange, type GitState, type HugoScan, type Preview, type Studio, type StudioUpdate } from './shared'

protocol.registerSchemesAsPrivileged([{ scheme: 'studio', privileges: { standard: true, secure: true } }])
function repositoryRoot() {
  let candidate = app.getAppPath()
  for (;;) {
    if (existsSync(path.join(candidate, 'hugo.yaml')) && existsSync(path.join(candidate, 'desktop', 'package.json'))) return candidate
    const parent = path.dirname(candidate)
    if (parent === candidate) throw new Error('找不到 Blog 仓库。请将 Blog Studio 应用保留在 desktop/release/Blog Studio 目录中。')
    candidate = parent
  }
}
const root = repositoryRoot()
const desktop = path.join(root, 'desktop')
const release = path.join(desktop, 'release', 'Blog Studio')
const { sourceFingerprint } = require('../scripts/source-fingerprint.cjs') as { sourceFingerprint(desktop: string): string }
const userData = path.join(app.getPath('appData'), 'blog-studio')
mkdirSync(userData, { recursive: true })
app.setPath('userData', userData)
const content = path.join(root, 'content')
const photosDir = path.join(content, 'timecapsule', 'images')
const postsDir = path.join(content, 'posts')
const execute = promisify(execFile)
const windows = process.platform === 'win32'
const titleBarHeight = 54
const smoothWindow = windows && Number(process.getSystemVersion().split('.')[2]) < 22000
let window: BrowserWindow
let siteProcess: ChildProcess | undefined
let preview: Preview = { phase: 'stopped', log: '' }
let pendingPreview = 0
let writeQueue = Promise.resolve()
let hugoScan: HugoScan | undefined
let cleaningHugo = false
let updatingStudio = false
let pendingStudio: { name: string; fingerprint: string } | undefined

type BuildInfo = { fingerprint: string; builtAt: string; version: string }
function buildInfo(directory: string): BuildInfo | undefined {
  try { return JSON.parse(readFileSync(path.join(directory, 'build-info.json'), 'utf8')) }
  catch { return undefined }
}

async function checkStudioUpdate(): Promise<StudioUpdate> {
  if (!windows) throw new Error('当前仅支持 Windows 应用打包。')
  if (updatingStudio) throw new Error('正在打包，请稍候。')
  updatingStudio = true
  try {
    const fingerprint = sourceFingerprint(desktop)
    const current = buildInfo(path.join(release, 'resources', 'app'))
    const running = app.isPackaged ? buildInfo(app.getAppPath()) : undefined
    const base = { version: current?.version ?? app.getVersion(), builtAt: current?.builtAt, executable: path.join(release, 'Blog Studio.exe') }
    if (current?.fingerprint === fingerprint && existsSync(base.executable)) {
      return { ...base, state: 'current', message: '本地应用已是最新版本。' }
    }
    if (pendingStudio?.fingerprint !== fingerprint) {
      // Reuse a previously staged package when the user chose to restart later.
      const releaseDir = path.dirname(release)
      const staged = (await readdir(releaseDir).catch(() => []))
        .filter(name => /^\.stage-[0-9a-f-]{36}$/.test(name))
        .find(name => buildInfo(path.join(releaseDir, name, 'resources', 'app'))?.fingerprint === fingerprint &&
          existsSync(path.join(releaseDir, name, 'Blog Studio.exe')))
      if (staged) pendingStudio = { name: staged, fingerprint }
      else {
        const result = await command('node', [path.join(desktop, 'scripts', 'package.cjs'), '--stage'], 900_000)
        const name = /^STUDIO_STAGE=(\.stage-[0-9a-f-]{36})\s*$/m.exec(result.stdout)?.[1]
        if (!name) throw new Error('打包未返回有效的应用暂存目录。')
        const built = buildInfo(path.join(releaseDir, name, 'resources', 'app'))
        if (built?.fingerprint !== fingerprint) throw new Error('源码已变化，请重新检查更新。')
        pendingStudio = { name, fingerprint }
      }
    }
    const next = buildInfo(path.join(path.dirname(release), pendingStudio.name, 'resources', 'app'))
    return { ...base, version: next?.version ?? base.version, builtAt: next?.builtAt, state: 'ready', message: running ? '新版本已打包，重启后替换当前应用。' : '应用已打包，重启后打开新版应用。' }
  } finally { updatingStudio = false }
}

async function applyStudioUpdate() {
  if (updatingStudio || !pendingStudio) throw new Error('请先检查更新并完成打包。')
  if (sourceFingerprint(desktop) !== pendingStudio.fingerprint) throw new Error('源码再次发生变化，请重新检查更新。')
  await writeQueue
  const pending = pendingStudio
  const child = spawn('node', [path.join(desktop, 'scripts', 'package.cjs'), '--apply', pending.name, String(process.pid)],
    { cwd: desktop, detached: true, stdio: 'ignore', windowsHide: true })
  await new Promise<void>((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject) })
  child.unref()
  setTimeout(() => app.quit(), 250)
}

async function findPython() {
  const candidates = process.platform === 'win32' ? [['python'], ['py', '-3'], ['python3']] : [['python3'], ['python']]
  for (const [program, ...prefix] of candidates) {
    try {
      const result = await execute(program, [...prefix, '--version'], { cwd: root, timeout: 5000, windowsHide: true })
      if (/Python 3\./.test(result.stdout || result.stderr)) return { program, prefix }
    } catch {
      // Try the next Python launcher.
    }
  }
  throw new Error('找不到 Python 3。请安装 Python，将它加入 PATH，然后重试。')
}

function titleBarColors() {
  const dark = nativeTheme.shouldUseDarkColors
  return { color: windowBackground(), symbolColor: dark ? '#d1d9eb' : '#394965' }
}

function windowBackground() {
  return nativeTheme.shouldUseDarkColors ? '#101114' : '#f8faff'
}

function syncWindowAppearance() {
  if (window.isDestroyed()) return
  if (!smoothWindow) window.setBackgroundColor(windowBackground())
  if (windows && !smoothWindow) window.setTitleBarOverlay({ ...titleBarColors(), height: titleBarHeight })
}

function syncWindowEdge() {
  window.webContents.send('studio:flat-window-edge', window.isMaximized() || window.isFullScreen())
}

function toggleMaximize() {
  if (window.isMaximized()) window.unmaximize()
  else window.maximize()
}

function write<T>(action: () => Promise<T>) {
  const operation = writeQueue.then(action)
  writeQueue = operation.then(() => undefined, () => undefined)
  return operation
}

async function command(program: string, args: string[], timeout = 120_000, acceptedExitCode?: number) {
  try {
    const { stdout, stderr } = await execute(program, args, { cwd: root, timeout, windowsHide: true, maxBuffer: 8 * 1024 * 1024 })
    return { stdout, stderr }
  } catch (error) {
    const failure = error as Error & { stderr?: string; stdout?: string; code?: string | number }
    if (acceptedExitCode !== undefined && failure.code === acceptedExitCode) return { stdout: failure.stdout ?? '', stderr: failure.stderr ?? '' }
    if (failure.code === 'ENOENT') throw new Error(`找不到 ${program}。请确认它已安装并加入 PATH。`)
    throw new Error(failure.stderr?.trim() || failure.stdout?.trim() || failure.message)
  }
}

function filename(name: string) {
  if (typeof name !== 'string' || !name.trim() || /[<>:"/\\|?*\u0000-\u001f]|[. ]$/.test(name) ||
    /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) throw new Error('文件名无效。')
  return name
}

async function photoFile(name: string) {
  if (!imageExtensions.test(name)) throw new Error('请选择受支持的图片。')
  return inside(photosDir, filename(name))
}

async function articleFile(name: string) {
  if (!/\.md$/i.test(name)) throw new Error('请选择 Markdown 文章。')
  return inside(postsDir, name)
}

async function gitState(): Promise<GitState> {
  const [{ stdout }, remotes] = await Promise.all([
    command('git', ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all', '--no-renames']),
    command('git', ['remote']),
  ])
  const state: GitState = { branch: '', tracking: '', ahead: 0, behind: 0, remote: remotes.stdout.split(/\r?\n/).includes('origin'), unborn: false, changes: [] }
  const changes = new Map<string, GitChange>()
  for (const entry of stdout.split('\0')) {
    if (entry === '# branch.oid (initial)') state.unborn = true
    if (entry.startsWith('# branch.head ')) state.branch = entry.slice(14)
    if (entry.startsWith('# branch.upstream ')) state.tracking = entry.slice(18)
    const counts = /^# branch\.ab \+(\d+) -(\d+)/.exec(entry)
    if (counts) [state.ahead, state.behind] = [Number(counts[1]), Number(counts[2])]
    if (entry.startsWith('? ')) {
      const file = entry.slice(2)
      const tracked = changes.get(file)
      changes.set(file, tracked ? { ...tracked, code: tracked.code[0] + '?' } : { path: file, code: '??' })
    }
    const tracked = /^1 (\S+) (\S+) (\S+) (\S+) (?:\S+ ){3}([\s\S]+)$/.exec(entry)
    const conflict = /^u (\S+) (?:\S+ ){8}([\s\S]+)$/.exec(entry)
    if (tracked) {
      const [, code, flags, headMode, indexMode, file] = tracked
      changes.set(file, { code, path: file, submodule: flags.startsWith('S') || headMode === '160000' || indexMode === '160000' })
    }
    if (conflict) changes.set(conflict[2], { code: 'UU', path: conflict[2] })
  }
  state.changes = [...changes.values()]
  return state
}

function selectedGitChanges(state: GitState, paths: string[]) {
  if (!Array.isArray(paths) || !paths.length) throw new Error('请先选择文件。')
  const changes = new Map(state.changes.map(change => [change.path, change]))
  return [...new Set(paths)].map(file => {
    const change = changes.get(file)
    if (!change) throw new Error('文件状态已变化，请刷新 Git 状态。')
    return change
  })
}

function gitOutput(result: { stdout: string; stderr: string }) {
  return [result.stdout.trim(), result.stderr.trim()].filter(Boolean).join('\n')
}

function appendLog(message: string) {
  preview = { ...preview, log: (preview.log + message).slice(-18_000) }
}

async function freePort() {
  const server = createServer()
  return new Promise<number>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      server.close(error => error ? reject(error) : resolve(typeof address === 'object' && address ? address.port : 1313))
    })
  })
}

async function startPreview() {
  if (cleaningHugo) throw new Error('请先等待 Hugo 临时产物清理完成。')
  if (preview.phase === 'starting' || preview.phase === 'running') return preview
  const generation = ++pendingPreview
  preview = { phase: 'starting', log: '' }
  try {
    const port = await freePort()
    if (generation !== pendingPreview) return preview
    const url = `http://127.0.0.1:${port}/`
    const child = spawn('hugo', ['server', '--bind', '127.0.0.1', '--port', String(port), '--buildDrafts', '--disableFastRender', '--renderToMemory'], { cwd: root, windowsHide: true })
    siteProcess = child
    child.stdout.on('data', data => { if (siteProcess === child) appendLog(String(data)) })
    child.stderr.on('data', data => { if (siteProcess === child) appendLog(String(data)) })
    child.once('error', error => {
      if (siteProcess !== child) return
      appendLog(`\n${error.message}`)
      preview = { phase: 'failed', log: preview.log }
      siteProcess = undefined
    })
    child.once('close', code => {
      if (siteProcess !== child) return
      appendLog(`\nHugo 已退出（${code ?? '信号终止'}）。`)
      preview = { phase: 'failed', log: preview.log }
      siteProcess = undefined
    })
    for (let attempt = 0; attempt < 180 && siteProcess === child && preview.phase === 'starting'; attempt++) {
      const ready = await fetch(url, { signal: AbortSignal.timeout(1000) }).then(response => response.ok, () => false)
      if (siteProcess !== child) break
      if (ready) {
        preview = { phase: 'running', url, log: preview.log }
        return preview
      }
      await pause(400)
    }
    if (siteProcess === child) {
      siteProcess = undefined
      child.kill()
      appendLog('\n等待 Hugo 启动超时。')
      preview = { phase: 'failed', log: preview.log }
    }
  } catch (error) {
    if (generation === pendingPreview) preview = { phase: 'failed', log: String(error) }
  }
  return preview
}

function stopPreview() {
  pendingPreview++
  const child = siteProcess
  siteProcess = undefined
  child?.kill()
  preview = { phase: 'stopped', log: preview.log }
  return preview
}

async function typoraLocation() {
  const result = await command(windows ? 'where.exe' : 'which', ['typora']).catch(() => null)
  if (result?.stdout.trim()) return result.stdout.trim().split(/\r?\n/)[0]
  if (!windows) return undefined
  const locations = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
    .filter((folder): folder is string => Boolean(folder))
    .flatMap(folder => [path.join(folder, 'Typora', 'Typora.exe'), path.join(folder, 'Programs', 'Typora', 'Typora.exe')])
  for (const file of locations) if (await exists(file)) return file
}

const handlers: Studio = {
  checkStudioUpdate,
  applyStudioUpdate,
  setAppearance: async appearance => {
    if (appearance !== 'light' && appearance !== 'dark' && appearance !== 'system') throw new Error('未知的外观设置。')
    nativeTheme.themeSource = appearance
  },
  windowAction: async action => {
    if (!smoothWindow) throw new Error('此窗口由系统管理。')
    switch (action) {
      case 'minimize': window.minimize(); break
      case 'toggleMaximize': toggleMaximize(); break
      case 'close': setImmediate(() => { if (!window.isDestroyed()) window.close() }); break
      default: throw new Error('未知的窗口操作。')
    }
  },
  info: async () => ({ root, typora: Boolean(await typoraLocation()) }),
  photos: async () => {
    const files = (await readdir(photosDir, { withFileTypes: true })).filter(entry => entry.isFile() && imageExtensions.test(entry.name))
    return Promise.all(files.sort((a, b) => b.name.localeCompare(a.name, 'zh-CN', { numeric: true })).map(async entry => ({ name: entry.name, size: (await stat(path.join(photosDir, entry.name))).size })))
  },
  importPhotos: () => write(async () => {
    const result = await dialog.showOpenDialog(window, { properties: ['openFile', 'multiSelections'], filters: [{ name: '图片', extensions: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'bmp', 'tif', 'tiff'] }] })
    const report: Awaited<ReturnType<Studio['importPhotos']>> = { imported: 0, skipped: [] }
    for (const file of result.filePaths) {
      const name = path.basename(file)
      try {
        if (!imageExtensions.test(name)) throw new Error('不支持的图片格式')
        await copyFile(file, path.join(photosDir, filename(name)), constants.COPYFILE_EXCL)
        report.imported++
      } catch (error) {
        const failure = error as NodeJS.ErrnoException
        report.skipped.push(`${name}（${failure.code === 'EEXIST' ? '同名文件已存在' : failure.message}）`)
      }
    }
    if (report.imported) {
      try {
        const { program, prefix } = await findPython()
        const script = path.join(root, 'desktop', 'scripts', 'update-timecapsule.py')
        const { stdout } = await command(program, [...prefix, '-X', 'utf8', script])
        report.newDates = JSON.parse(stdout).newDates
      } catch (error) {
        report.footprintError = error instanceof Error ? error.message.split(/\r?\n/).at(-1) || error.message : String(error)
      }
    }
    return report
  }),
  renamePhoto: (name, nextName) => write(async () => {
    const source = await photoFile(name)
    if (name === nextName) return
    if (path.extname(name).toLowerCase() !== path.extname(nextName).toLowerCase()) throw new Error('请保留原图片扩展名。')
    const target = path.join(photosDir, filename(nextName))
    await link(source, target).catch(error => {
      if (error.code === 'EEXIST') throw new Error('已有同名图片。')
      throw error
    })
    try { await unlink(source) } catch (error) { await unlink(target); throw error }
  }),
  trashPhoto: name => write(async () => shell.trashItem(await photoFile(name))),
  posts: () => allPosts(postsDir),
  createPost: (title, slug) => write(async () => {
    if (!title.trim() || /[\r\n]/.test(title)) throw new Error('请填写有效的文章标题。')
    if (!/^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u.test(slug) || slug.length > 100) throw new Error('目录名可使用中英文、数字和连字符，长度不超过 100 个字符。')
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format()
    const relative = `${today.slice(0, 4)}/${today}-${slug}/index.md`
    if (await exists(path.dirname(path.join(postsDir, relative)))) throw new Error('对应的文章目录已存在。')
    await command('hugo', ['new', 'content', `content/posts/${relative}`, '-k', 'post'])
    await updatePost(await articleFile(relative), { title: title.trim(), draft: true })
    return postInfo(postsDir, relative)
  }),
  setDraft: (name, draft) => write(async () => updatePost(await articleFile(name), { draft: draft === true })),
  openPost: async name => {
    const [file, typora] = await Promise.all([articleFile(name), typoraLocation()])
    if (!typora) throw new Error('找不到 Typora。请安装 Typora 或将它加入 PATH。')
    await new Promise<void>((resolve, reject) => {
      const child = spawn(typora, [file], { detached: true, stdio: 'ignore' })
      child.once('error', reject)
      child.once('spawn', () => { child.unref(); resolve() })
    })
  },
  showPost: async name => { shell.showItemInFolder(await articleFile(name)) },
  preview: async () => preview,
  startPreview,
  stopPreview: async () => stopPreview(),
  scanHugoArtifacts: async () => {
    if (cleaningHugo) throw new Error('清理正在进行，请稍后重试。')
    hugoScan = undefined
    hugoScan = await scanHugoArtifacts(tmpdir())
    return hugoScan
  },
  cleanHugoArtifacts: async () => {
    if (cleaningHugo || siteProcess || preview.phase === 'starting') throw new Error('请先停止预览并等待其他 Hugo 操作完成。')
    if (!hugoScan) throw new Error('请先扫描临时构建目录。')
    const scan = hugoScan
    hugoScan = undefined
    cleaningHugo = true
    try { return await removeHugoArtifacts(tmpdir(), scan) }
    finally { cleaningHugo = false }
  },
  openPreview: async (route = '/') => {
    if (preview.phase !== 'running' || !preview.url) throw new Error('请先启动本地预览。')
    const url = new URL(route, preview.url)
    if (url.origin !== new URL(preview.url).origin) throw new Error('预览路径必须指向本机 Hugo。')
    await shell.openExternal(url.href)
  },
  git: gitState,
  gitFetch: () => write(async () => {
    if (!(await gitState()).remote) throw new Error('请先配置 origin 远程仓库。')
    return gitOutput(await command('git', ['fetch', 'origin'])) || '远程引用已是最新。'
  }),
  gitPull: () => write(async () => {
    const state = await gitState()
    if (!state.tracking) throw new Error('请先为当前分支设置跟踪分支。')
    if (state.changes.some(change => change.code !== '??')) throw new Error('请先处理已跟踪文件的改动，再拉取远程更新。')
    return gitOutput(await command('git', ['pull', '--ff-only', '--no-rebase', '--no-autostash']))
  }),
  gitHistory: async () => {
    if ((await gitState()).unborn) return []
    const { stdout } = await command('git', ['log', '-25', '--no-show-signature', '--date=short', '-z', '--format=%h%x00%ad%x00%an%x00%s', 'HEAD', '--'])
    const fields = stdout.split('\0')
    const commits = []
    for (let index = 0; index + 3 < fields.length; index += 4) {
      const [hash, date, author, subject] = fields.slice(index, index + 4)
      commits.push({ hash, date, author, subject })
    }
    return commits
  },
  gitDiff: async file => {
    const state = await gitState()
    const [{ code }] = selectedGitChanges(state, [file])
    const diffArgs = ['--no-ext-diff', '--no-textconv', '--no-color']
    const [staged, unstaged] = await Promise.all([
      isStaged({ code, path: file }) ? command('git', ['--literal-pathspecs', 'diff', '--cached', ...diffArgs, '--', file]) : undefined,
      code[1] === '?' ? command('git', ['diff', '--no-index', ...diffArgs, '--', '/dev/null', path.resolve(root, file)], 120_000, 1)
        : code[1] !== '.' ? command('git', ['--literal-pathspecs', 'diff', ...diffArgs, '--', file]) : undefined,
    ])
    return { staged: staged?.stdout ?? '', unstaged: unstaged?.stdout ?? '' }
  },
  gitStage: (paths, stage) => write(async () => {
    if (typeof stage !== 'boolean') throw new Error('无效的暂存操作。')
    const state = await gitState()
    const changes = selectedGitChanges(state, paths)
    if (!changes.every(stage ? canStage : isStaged)) throw new Error('暂存状态已变化，请刷新 Git 状态。')
    const files = changes.map(change => change.path)
    const args = stage ? ['add'] : state.unborn ? ['rm', '--cached', '-f'] : ['restore', '--staged']
    await command('git', ['--literal-pathspecs', ...args, '--', ...files])
    return stage ? `已暂存 ${files.length} 个文件。` : `已取消暂存 ${files.length} 个文件。`
  }),
  gitDiscard: requested => write(async () => {
    if (!Array.isArray(requested)) throw new Error('请先选择文件。')
    const expected = new Map(requested.map(change => [change.path, change.code]))
    const changes = selectedGitChanges(await gitState(), [...expected.keys()])
    if (!changes.every(change => canDiscard(change) && change.code === expected.get(change.path))) {
      throw new Error('文件状态已变化，请刷新后重新确认。')
    }
    const tracked: string[] = []
    const untracked: { file: string; local: string }[] = []
    for (const { path: file, code } of changes) {
      const local = path.resolve(root, file)
      const info = await lstat(local).catch(error => {
        if (error.code === 'ENOENT') return undefined
        throw error
      })
      if (info?.isDirectory()) throw new Error(`路径现在是目录，请先手动处理：${file}`)
      if (code[1] === '?') {
        if (!info) throw new Error(`文件已移动或删除：${file}`)
        const parent = path.dirname(file)
        const directory = parent === '.' ? root : await inside(root, parent)
        untracked.push({ file, local: path.join(directory, path.basename(file)) })
      } else tracked.push(file)
    }
    if (tracked.length) await command('git', ['--literal-pathspecs', 'restore', '--worktree', '--no-recurse-submodules', '--', ...tracked])
    let discarded = tracked.length
    for (const { file, local } of untracked) {
      try { await shell.trashItem(local) }
      catch (failure) { throw new Error(`已丢弃 ${discarded} 个文件的改动，无法将 ${file} 移到回收站：${(failure as Error).message}`) }
      discarded++
    }
    return `已丢弃 ${discarded} 个文件的工作区改动。`
  }),
  commitStaged: message => write(async () => {
    const state = await gitState()
    if (state.changes.some(change => change.code === 'UU')) throw new Error('请先解决合并冲突。')
    if (!state.changes.some(isStaged)) throw new Error('暂存区没有待提交的改动。')
    return gitOutput(await command('git', ['commit', '-m', message.trim() || defaultCommitMessage()]))
  }),
  commit: (paths, message) => write(async () => {
    const state = await gitState()
    if (state.changes.some(change => change.code === 'UU')) throw new Error('请先解决合并冲突。')
    const changes = selectedGitChanges(state, paths)
    const selected = changes.map(change => change.path)
    const newFiles = changes.filter(change => change.code[1] === '?').map(change => change.path)
    if (newFiles.length) await command('git', ['--literal-pathspecs', 'add', '--', ...newFiles])
    const result = await command('git', ['--literal-pathspecs', 'commit', '--only', '-m', message.trim() || defaultCommitMessage(), '--', ...selected])
    return result.stdout.trim()
  }),
  push: () => write(async () => {
    const state = await gitState()
    if (state.branch !== 'main' || !state.remote) throw new Error('发布需要当前分支为 main，并配置 origin 远程仓库。')
    const result = await command('git', ['push', 'origin', 'refs/heads/main:refs/heads/main'])
    return `${result.stdout}${result.stderr}`.trim()
  }),
  openSite: async destination => {
    if (destination === 'actions') await shell.openExternal('https://github.com/chen-huaneng/chen-huaneng.github.io/actions/workflows/hugo.yaml')
    if (destination === 'live') await shell.openExternal('https://chen-huaneng.github.io/')
  },
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => { if (window?.isMinimized()) window.restore(); window?.focus() })
  app.whenReady().then(async () => {
    protocol.handle('studio', async request => {
      try {
        const url = new URL(request.url)
        const file = url.searchParams.get('file') ?? ''
        if (url.hostname !== 'asset' || url.pathname !== '/photos' || !imageExtensions.test(file)) return new Response(null, { status: 404 })
        const local = await photoFile(file)
        const large = url.searchParams.has('large')
        const image = await nativeImage.createThumbnailFromPath(local, { width: large ? 1440 : 400, height: large ? 1080 : 300 })
        return new Response(new Uint8Array(image.toJPEG(85)), { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=60' } })
      } catch {
        return new Response(null, { status: 404 })
      }
    })
    for (const [channel, action] of Object.entries(handlers)) {
      ipcMain.handle(channel, (event, ...args) => {
        if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) throw new Error('无效的请求来源。')
        return Reflect.apply(action, undefined, args)
      })
    }
    const area = screen.getPrimaryDisplay().workArea
    const width = Math.min(1240, Math.floor(area.width * 0.90))
    const height = Math.min(800, Math.floor(area.height * 0.86))
    window = new BrowserWindow({
      title: 'Blog Studio', width, height,
      icon: path.join(__dirname, 'studio-icon.png'),
      ...(windows ? { roundedCorners: true, titleBarStyle: 'hidden' } : {}),
      ...(windows && !smoothWindow ? { titleBarOverlay: { ...titleBarColors(), height: titleBarHeight } } : {}),
      x: area.x + Math.floor((area.width - width) / 2),
      y: area.y + Math.floor((area.height - height) / 2),
      minWidth: Math.min(900, width), minHeight: Math.min(540, height),
      transparent: smoothWindow, backgroundColor: smoothWindow ? '#00000000' : windowBackground(),
      autoHideMenuBar: true, webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false,
        additionalArguments: smoothWindow ? ['--studio-smooth-corners'] : [],
      },
    })
    window.on('close', event => { if (updatingStudio) event.preventDefault() })
    if (smoothWindow) {
      window.on('maximize', syncWindowEdge)
      window.on('unmaximize', syncWindowEdge)
      window.on('enter-full-screen', syncWindowEdge)
      window.on('leave-full-screen', syncWindowEdge)
      window.webContents.on('did-finish-load', syncWindowEdge)
    }
    nativeTheme.on('updated', syncWindowAppearance)
    window.once('closed', () => nativeTheme.off('updated', syncWindowAppearance))
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    window.webContents.on('will-navigate', event => event.preventDefault())
    await window.loadFile(path.join(__dirname, 'index.html'))
  })
  app.on('before-quit', () => { stopPreview() })
  app.on('window-all-closed', () => app.quit())
}
