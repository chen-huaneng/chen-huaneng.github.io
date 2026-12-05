const { spawn, spawnSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { createReadStream, existsSync, readFileSync } = require('node:fs')
const { mkdir, mkdtemp, rename, rm } = require('node:fs/promises')
const path = require('node:path')

const root = path.resolve(__dirname, '..')
const packageFile = require.resolve('electron/package.json')
const { version } = require(packageFile)
const electronDir = path.dirname(packageFile)
const asset = `electron-v${version}-win32-${process.arch}.zip`
const cache = path.join(root, '.cache', 'electron')

function isReady(directory) {
  try {
    return readFileSync(path.join(directory, 'version'), 'utf8').trim().replace(/^v/, '') === version &&
      existsSync(path.join(directory, 'electron.exe'))
  } catch {
    return false
  }
}

function execute(command, args) {
  const result = spawnSync(command, args, { windowsHide: true, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`${command} 退出，状态为 ${result.status ?? result.signal}。`)
}

async function verify(file, expected) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  if (hash.digest('hex') !== expected.toLowerCase()) throw new Error('Electron 下载文件的 SHA-256 校验失败。')
}

async function installWindows() {
  const bundled = path.join(electronDir, 'dist')
  if (isReady(bundled)) return path.join(bundled, 'electron.exe')

  const installed = path.join(cache, `v${version}-${process.arch}`)
  if (isReady(installed)) return path.join(installed, 'electron.exe')

  const expected = require(path.join(electronDir, 'checksums.json'))[asset]
  if (!expected) throw new Error(`Electron ${version} 没有提供当前 Windows 架构的下载。`)

  await mkdir(cache, { recursive: true })
  const staging = await mkdtemp(path.join(cache, 'download-'))
  try {
    const archive = path.join(staging, asset)
    const sources = [
      ['官方', `https://github.com/electron/electron/releases/download/v${version}/${asset}`],
      ['镜像', `https://npmmirror.com/mirrors/electron/v${version}/${asset}`],
    ]
    for (const [label, url] of sources) {
      console.log(`正在从${label}下载 Electron ${version}（${process.arch}）…`)
      try {
        execute('curl.exe', ['--fail', '--location', '--silent', '--show-error', '--max-time', '120', '--speed-time', '15', '--speed-limit', '32768', '--output', archive, url])
        await verify(archive, expected)
        break
      } catch (error) {
        if (label === '镜像') throw new Error(`无法下载 Electron ${version}。请检查网络后重试。\n${error.message}`)
        console.error(error.message)
      }
    }

    const extracted = path.join(staging, 'runtime')
    await mkdir(extracted)
    execute('tar.exe', ['-xf', archive, '-C', extracted])
    if (!isReady(extracted)) throw new Error('Electron 运行时缺少可执行文件或版本信息。')
    try {
      await rename(extracted, installed)
    } catch (error) {
      if (!isReady(installed)) throw error
    }
    return path.join(installed, 'electron.exe')
  } finally {
    await rm(staging, { recursive: true, force: true })
  }
}

async function main() {
  const executable = process.platform === 'win32' ? await installWindows() : require('electron')
  const args = process.argv.slice(2)
  if (args.includes('--install-only')) {
    console.log(`Electron ${version} 已就绪。`)
    return
  }

  const child = spawn(executable, [...args, root], { cwd: root, stdio: 'inherit' })
  child.on('error', error => { console.error(error.message); process.exitCode = 1 })
  child.on('exit', (code, signal) => { process.exitCode = code ?? (signal === 'SIGINT' ? 130 : 1) })
}

main().catch(error => { console.error(error.message); process.exitCode = 1 })
