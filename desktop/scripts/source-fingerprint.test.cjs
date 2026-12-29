const test = require('node:test')
const assert = require('node:assert/strict')
const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const path = require('node:path')
const { sourceFingerprint, lockFingerprint } = require('./source-fingerprint.cjs')

test('detect manager build input changes without comparing blog or generated files', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'studio-fingerprint-'))
  try {
    const desktop = path.join(root, 'desktop')
    const write = (relative, content) => {
      const file = path.join(desktop, relative)
      mkdirSync(path.dirname(file), { recursive: true })
      writeFileSync(file, content)
    }
    for (const file of ['src/main.ts', 'public/icon.png', 'scripts/package.cjs', 'package.json', 'package-lock.json', 'index.html', 'tsconfig.json']) write(file, file)
    const initial = sourceFingerprint(desktop)
    const initialLock = lockFingerprint(desktop)
    write('../content/posts/article.md', 'new blog article')
    write('dist/index.html', 'generated build')
    write('release/Blog Studio/Blog Studio.exe', 'generated app')
    write('scripts/__pycache__/script.pyc', 'python cache')
    assert.equal(sourceFingerprint(desktop), initial)
    write('src/main.ts', 'updated main')
    assert.notEqual(sourceFingerprint(desktop), initial)
    assert.equal(lockFingerprint(desktop), initialLock)
    write('src/main.ts', 'src/main.ts')
    assert.equal(sourceFingerprint(desktop), initial)
    write('package-lock.json', 'updated dependencies')
    assert.notEqual(sourceFingerprint(desktop), initial)
    assert.notEqual(lockFingerprint(desktop), initialLock)
  } finally { rmSync(root, { recursive: true, force: true }) }
})
