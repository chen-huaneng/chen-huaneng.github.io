import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, utimes, readdir, lstat, rm, symlink } from 'node:fs/promises'
import path from 'node:path'
import { scanHugoArtifacts, removeHugoArtifacts } from '../src/hugo-artifacts.ts'

test('scan and remove only old, verified blog output copies', async () => {
  const workspace = path.resolve('.cache')
  await mkdir(workspace, { recursive: true })
  const root = await mkdtemp(path.join(workspace, 'artifact-test-'))
  const old = new Date(Date.now() - 8 * 86400000)
  const make = async (name, body = '<title>Abel</title>https://chen-huaneng.github.io/') => {
    const dir = path.join(root, name)
    for (const child of ['assets', 'posts']) await mkdir(path.join(dir, child), { recursive: true })
    for (const file of ['index.html', '404.html', 'sitemap.xml']) await writeFile(path.join(dir, file), body)
    await writeFile(path.join(dir, 'posts', 'index.html'), body)
    return dir
  }
  const age = async dir => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const item = path.join(dir, entry.name)
      if (entry.isDirectory()) await age(item)
      else await utimes(item, old, old)
    }
    await utimes(dir, old, old)
  }
  try {
    const direct = await make('blog-old')
    const nested = await make('blog-wrapper/public')
    await mkdir(path.join(root, 'blog-wrapper', 'cache'))
    const changed = await make('abel-changed')
    const mixed = await make('abel-fixture')
    await writeFile(path.join(mixed, 'fixture.json'), 'valuable source')
    const foreign = await make('hugo-other', '<title>Other website</title>')
    const recent = await make('blog-recent')
    const linked = await make('blog-linked')
    for (const item of [direct, nested, changed, mixed, foreign, linked]) await age(item)
    await symlink(mixed, path.join(linked, 'images'), process.platform === 'win32' ? 'junction' : 'dir')
    const scan = await scanHugoArtifacts(root)
    assert.deepEqual(scan.candidates.map(item => item.name).sort(), ['abel-changed', 'blog-old', 'blog-wrapper'])
    assert.equal(scan.recent, 1)
    await writeFile(path.join(changed, 'posts', 'index.html'), 'changed since scan')
    const result = await removeHugoArtifacts(root, scan)
    assert.equal(result.removed, 2)
    assert.equal(result.errors.length, 1)
    await assert.rejects(lstat(direct), { code: 'ENOENT' })
    await assert.rejects(lstat(nested), { code: 'ENOENT' })
    assert.ok((await lstat(path.join(root, 'blog-wrapper/cache'))).isDirectory())
    for (const kept of [changed, mixed, foreign, recent, linked]) assert.ok((await lstat(kept)).isDirectory())
    assert.equal(await readFile(path.join(mixed, 'fixture.json'), 'utf8'), 'valuable source')
  } finally { await rm(root, { recursive: true, force: true }) }
})
