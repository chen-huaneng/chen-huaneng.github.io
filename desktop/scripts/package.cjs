const fs = require('node:fs')
const path = require('node:path')
const { spawn, spawnSync } = require('node:child_process')
const { randomUUID } = require('node:crypto')
const { sourceFingerprint, lockFingerprint } = require('./source-fingerprint.cjs')

const desktop = path.resolve(__dirname, '..')
const release = path.join(desktop, 'release')
const target = path.join(release, 'Blog Studio')
const executable = 'Blog Studio.exe'
const manifestPath = folder => path.join(folder, 'resources', 'app', 'build-info.json')
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
function run(command, args, env = process.env) {
  const result = spawnSync(command, args, { cwd: desktop, stdio: 'inherit', windowsHide: true, env })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(command + ' 执行失败（' + result.status + '）。')
}
function manifest(folder) {
  try { return JSON.parse(fs.readFileSync(manifestPath(folder), 'utf8')) } catch { return null }
}
function embedWindowsIcon(staging, appDir) {
  const framework = path.join(process.env.SystemRoot || 'C:\\Windows', 'Microsoft.NET')
  const compiler = ['Framework64', 'Framework'].map(name =>
    path.join(framework, name, 'v4.0.30319', 'csc.exe')).find(file => fs.existsSync(file))
  if (!compiler) throw new Error('找不到 Windows .NET Framework 4 编译器，无法生成应用图标。')
  const helper = path.join(staging, '.windows-icon-helper.exe')
  try {
    run(compiler, ['/nologo', '/target:exe', '/reference:System.Drawing.dll',
      '/out:' + helper, path.join(__dirname, 'WindowsIcon.cs')])
    run(helper, [path.join(staging, executable), path.join(appDir, 'dist', 'studio-icon.png'),
      path.join(appDir, 'dist', 'studio-icon.ico')])
  } finally {
    if (fs.existsSync(helper)) fs.unlinkSync(helper)
  }
}
function stagePackage() {
  fs.mkdirSync(release, { recursive: true })
  const lock = path.join(release, '.build-lock')
  const fd = fs.openSync(lock, 'wx')
  const staging = path.join(release, '.stage-' + randomUUID())
  try {
    const fingerprint = sourceFingerprint(desktop)
    const lockHash = lockFingerprint(desktop)
    const previous = manifest(target)
    if (!fs.existsSync(path.join(desktop, 'node_modules', 'vite', 'package.json')) ||
        !fs.existsSync(path.join(desktop, 'node_modules', 'electron', 'package.json')) ||
        (previous && previous.lockHash !== lockHash)) {
      run('cmd.exe', ['/d', '/s', '/c', 'npm.cmd ci'], { ...process.env, ELECTRON_SKIP_BINARY_DOWNLOAD: '1' })
    }
    run('cmd.exe', ['/d', '/s', '/c', 'npm.cmd run build'])
    run(process.execPath, [path.join(__dirname, 'electron.cjs'), '--install-only'])
    const electronPackage = require.resolve('electron/package.json', { paths: [desktop] })
    const version = JSON.parse(fs.readFileSync(electronPackage, 'utf8')).version
    const runtime = [path.join(path.dirname(electronPackage), 'dist'),
      path.join(desktop, '.cache', 'electron', 'v' + version + '-' + process.arch)]
      .find(dir => fs.existsSync(path.join(dir, 'electron.exe')) &&
        fs.existsSync(path.join(dir, 'version')) &&
        fs.readFileSync(path.join(dir, 'version'), 'utf8').trim().replace(/^v/, '') === version)
    if (!runtime) throw new Error('没有可用的 Electron 运行时。')
    fs.cpSync(runtime, staging, { recursive: true, errorOnExist: true, force: false })
    fs.renameSync(path.join(staging, 'electron.exe'), path.join(staging, executable))
    const appDir = path.join(staging, 'resources', 'app')
    fs.mkdirSync(appDir, { recursive: true })
    fs.cpSync(path.join(desktop, 'dist'), path.join(appDir, 'dist'), { recursive: true })
    // Keep the executable's Windows shell icon aligned with the image used in the app.
    embedWindowsIcon(staging, appDir)
    const pkg = JSON.parse(fs.readFileSync(path.join(desktop, 'package.json'), 'utf8'))
    fs.writeFileSync(path.join(appDir, 'package.json'), JSON.stringify({
      name: pkg.name, productName: 'Blog Studio', version: pkg.version, main: pkg.main,
    }, null, 2))
    if (sourceFingerprint(desktop) !== fingerprint) throw new Error('构建期间源码发生变化，请重新检查更新。')
    fs.writeFileSync(manifestPath(staging), JSON.stringify({
      fingerprint, lockHash, version: pkg.version, electron: version, builtAt: new Date().toISOString(),
    }, null, 2))
    return staging
  } catch (error) {
    fs.rmSync(staging, { recursive: true, force: true })
    throw error
  } finally {
    fs.closeSync(fd)
    fs.unlinkSync(lock)
  }
}
function verifiedStage(name) {
  if (!/^\.stage-[0-9a-f-]{36}$/.test(name)) throw new Error('无效的应用暂存目录。')
  const staging = path.join(release, name)
  if (!manifest(staging) || !fs.existsSync(path.join(staging, executable))) throw new Error('暂存包不完整。')
  return staging
}
async function moveWithRetry(from, to) {
  for (let attempt = 0; ; attempt++) {
    try { fs.renameSync(from, to); return }
    catch (error) {
      if (attempt >= 39 || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error
      await sleep(250)
    }
  }
}
async function install(staging) {
  const backup = path.join(release, '.backup-' + randomUUID())
  const existed = fs.existsSync(target)
  if (existed) await moveWithRetry(target, backup)
  try { await moveWithRetry(staging, target) }
  catch (error) {
    if (existed) await moveWithRetry(backup, target)
    throw error
  }
  if (existed) {
    try { fs.rmSync(backup, { recursive: true, force: true }) }
    catch (error) { console.warn('旧版本备份未清理：' + backup + '：' + error.message) }
  }
}
async function waitForExit(pid) {
  for (let attempt = 0; attempt < 120; attempt++) {
    try { process.kill(pid, 0) }
    catch (error) { if (error.code === 'ESRCH') return; throw error }
    await sleep(250)
  }
  throw new Error('旧版本仍在运行，未替换应用。')
}
function launch() {
  const child = spawn(path.join(target, executable), [], { cwd: target, detached: true, stdio: 'ignore', windowsHide: false })
  child.on('error', error => fs.appendFileSync(path.join(release, 'update.log'), error.message + '\n'))
  child.unref()
}
async function main() {
  if (process.platform !== 'win32') throw new Error('当前打包脚本仅支持 Windows。')
  const [mode, name, pidText] = process.argv.slice(2)
  if (mode === '--apply') {
    const pid = Number(pidText)
    if (!Number.isSafeInteger(pid) || pid <= 0) throw new Error('无效的旧版本进程。')
    const staging = verifiedStage(name)
    await waitForExit(pid)
    try {
      await install(staging)
      fs.writeFileSync(path.join(release, 'update.log'), new Date().toISOString() + ' 更新完成。\n')
    } catch (error) {
      fs.writeFileSync(path.join(release, 'update.log'), new Date().toISOString() + ' 更新失败：' + error.message + '\n')
    }
    if (fs.existsSync(path.join(target, executable))) launch()
    return
  }
  if (mode && mode !== '--stage') throw new Error('未知打包参数。')
  const staging = stagePackage()
  if (mode === '--stage') console.log('STUDIO_STAGE=' + path.basename(staging))
  else {
    await install(staging)
    console.log('应用已打包：' + path.join(target, executable))
  }
}
main().catch(error => {
  console.error(error.message)
  if (process.argv.includes('--apply')) fs.appendFileSync(path.join(release, 'update.log'), error.message + '\n')
  process.exitCode = 1
})
