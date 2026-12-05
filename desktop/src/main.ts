import { app, BrowserWindow, dialog, ipcMain, nativeImage, nativeTheme, protocol, screen, shell } from 'electron'
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { copyFile, link, readdir, stat, unlink } from 'node:fs/promises'
import { createServer } from 'node:net'
import path from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { promisify } from 'node:util'
import { allPosts, syncRecords, exists, imageExtensions, inside, postInfo, records, updatePost } from './content'
import { compareDouban, doubanInterests } from './douban'
import { RepositoryScripts } from './scripts'
import { collections, defaultCommitMessage, type DoubanCollection, type DoubanPreview, type GitState, type Preview, type Studio } from './shared'

protocol.registerSchemesAsPrivileged([{ scheme: 'studio', privileges: { standard: true, secure: true } }])
const root = path.resolve(app.getAppPath(), '..')
const scripts = new RepositoryScripts(root)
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
const pendingDouban = new Set<DoubanCollection>()
const doubanPlans = new Map<DoubanCollection, { preview: DoubanPreview; revision: string }>()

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

async function command(program: string, args: string[], timeout = 120_000) {
  try {
    const { stdout, stderr } = await execute(program, args, { cwd: root, timeout, windowsHide: true, maxBuffer: 8 * 1024 * 1024 })
    return { stdout, stderr }
  } catch (error) {
    const failure = error as Error & { stderr?: string; stdout?: string; code?: string }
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
  const state: GitState = { branch: '', tracking: '', ahead: 0, behind: 0, remote: remotes.stdout.split(/\r?\n/).includes('origin'), changes: [] }
  for (const entry of stdout.split('\0')) {
    if (entry.startsWith('# branch.head ')) state.branch = entry.slice(14)
    if (entry.startsWith('# branch.upstream ')) state.tracking = entry.slice(18)
    const counts = /^# branch\.ab \+(\d+) -(\d+)/.exec(entry)
    if (counts) [state.ahead, state.behind] = [Number(counts[1]), Number(counts[2])]
    if (entry.startsWith('? ')) state.changes.push({ path: entry.slice(2), code: '??' })
    const tracked = /^1 (\S+) (?:\S+ ){6}([\s\S]+)$/.exec(entry)
    const conflict = /^u (\S+) (?:\S+ ){8}([\s\S]+)$/.exec(entry)
    if (tracked) state.changes.push({ code: tracked[1], path: tracked[2] })
    if (conflict) state.changes.push({ code: 'UU', path: conflict[2] })
  }
  return state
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
  records: collection => records(root, collection),
  editRecord: (collection, edit) => write(() => records(root, collection, edit)),
  scriptTasks: async () => scripts.tasks,
  startScript: async request => scripts.start(request, writeQueue),
  previewDouban: async (collection, cookie) => {
    if (collection !== 'books' && collection !== 'movies') throw new Error('未知的豆瓣记录分类。')
    if (pendingDouban.has(collection)) throw new Error('正在读取此分类的豆瓣标记。')
    pendingDouban.add(collection)
    doubanPlans.delete(collection)
    try {
      const result = await doubanInterests(collection, cookie)
      const snapshot = await records(root, collection)
      const preview = { token: randomUUID(), ...compareDouban(collection, snapshot.items, result) }
      doubanPlans.set(collection, { preview, revision: snapshot.revision })
      return preview
    } finally {
      pendingDouban.delete(collection)
    }
  },
  importDouban: (collection, token, removals) => write(async () => {
    const plan = doubanPlans.get(collection)
    if (!plan || plan.preview.token !== token) throw new Error('请重新获取导入预览。')
    if (!Array.isArray(removals) || removals.some(index => !plan.preview.missing.some(row => row.index === index))) throw new Error('请选择预览中列出的待移除记录。')
    const snapshot = await syncRecords(root, collection, plan.revision, plan.preview.items, plan.preview.updates, [...new Set(removals)])
    doubanPlans.delete(collection)
    return snapshot
  }),
  photos: async () => {
    const files = (await readdir(photosDir, { withFileTypes: true })).filter(entry => entry.isFile() && imageExtensions.test(entry.name))
    return Promise.all(files.sort((a, b) => b.name.localeCompare(a.name, 'zh-CN', { numeric: true })).map(async entry => ({ name: entry.name, size: (await stat(path.join(photosDir, entry.name))).size })))
  },
  importPhotos: () => write(async () => {
    const result = await dialog.showOpenDialog(window, { properties: ['openFile', 'multiSelections'], filters: [{ name: '图片', extensions: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'bmp', 'tif', 'tiff'] }] })
    const report = { imported: 0, skipped: [] as string[] }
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
  openPreview: async (route = '/') => {
    if (preview.phase !== 'running' || !preview.url) throw new Error('请先启动本地预览。')
    const url = new URL(route, preview.url)
    if (url.origin !== new URL(preview.url).origin) throw new Error('预览路径必须指向本机 Hugo。')
    await shell.openExternal(url.href)
  },
  git: gitState,
  commit: (paths, message) => write(async () => {
    const state = await gitState()
    const selected = [...new Set(paths)]
    if (!selected.length) throw new Error('请选择要提交的文件。')
    if (state.changes.some(change => change.code === 'UU')) throw new Error('请先解决合并冲突。')
    if (selected.some(file => !state.changes.some(change => change.path === file))) throw new Error('文件状态已变化，请刷新 Git 状态。')
    const newFiles = selected.filter(file => state.changes.some(change => change.path === file && change.code === '??'))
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
        const [, section] = url.pathname.split('/')
        const file = url.searchParams.get('file') ?? ''
        if (url.hostname !== 'asset' || !imageExtensions.test(file)) return new Response(null, { status: 404 })
        const local = section === 'photos' ? await photoFile(file) :
          collections.find(collection => collection === section) ? await inside(path.join(content, section), file) : null
        if (!local) return new Response(null, { status: 404 })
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
  app.on('before-quit', () => { stopPreview(); scripts.stop() })
  app.on('window-all-closed', () => app.quit())
}
