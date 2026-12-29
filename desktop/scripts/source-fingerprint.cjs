const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')

// Only build inputs count; blog content and generated files never trigger an update.
function sourceFingerprint(desktop) {
  const files = []
  function walk(relative) {
    const absolute = path.join(desktop, relative)
    const info = fs.lstatSync(absolute)
    if (info.isDirectory()) {
      for (const name of fs.readdirSync(absolute).sort()) {
        if (name === '__pycache__' || name.endsWith('.pyc')) continue
        walk(path.join(relative, name))
      }
    } else if (info.isFile()) files.push(relative)
    else throw new Error('不支持的构建输入：' + relative)
  }
  for (const relative of ['src', 'public', 'scripts', 'package.json', 'package-lock.json', 'index.html', 'tsconfig.json']) {
    walk(relative)
  }
  const hash = createHash('sha256')
  for (const relative of files.sort()) {
    const content = fs.readFileSync(path.join(desktop, relative))
    hash.update(JSON.stringify([relative.replaceAll('\\', '/'), content.length]) + '\n')
    hash.update(content)
  }
  return hash.digest('hex')
}
function lockFingerprint(desktop) {
  return createHash('sha256').update(fs.readFileSync(path.join(desktop, 'package-lock.json'))).digest('hex')
}
module.exports = { sourceFingerprint, lockFingerprint }
