import { lstat, readdir, readFile, realpath, rm } from 'node:fs/promises'
import path from 'node:path'
import type { HugoArtifact, HugoScan, HugoCleanupResult } from './shared'

const sevenDays = 7 * 24 * 60 * 60 * 1000
const candidateName = /^(?:abel|blog|hugo)[-_][a-z0-9_-]+$/i
const outputDirectories = new Set(['archives', 'assets', 'books', 'categories', 'fonts', 'games', 'images', 'js', 'links', 'movies', 'page', 'pdf', 'posts', 'search', 'shortcode-gallery', 'tags', 'timecapsule'])
const outputFiles = new Set(['404.html', 'index.html', 'index.json', 'index.xml', 'robots.txt', 'sitemap.xml'])

async function ordinaryDirectory(directory: string) {
  const entry = await lstat(directory)
  return entry.isDirectory() && !entry.isSymbolicLink() && path.relative(directory, await realpath(directory)) === ''
}

// Do not follow symlinks/junctions or inspect unrelated temp directories.
async function measure(directory: string): Promise<{ bytes: number; latest: number } | null> {
  if (!await ordinaryDirectory(directory)) return null
  let bytes = 0
  let latest = (await lstat(directory)).mtimeMs
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name)
    const info = await lstat(file)
    if (info.isSymbolicLink()) return null
    if (info.isDirectory()) {
      const nested = await measure(file)
      if (!nested) return null
      bytes += nested.bytes
      latest = Math.max(latest, nested.latest)
    } else if (info.isFile()) {
      bytes += info.size
      latest = Math.max(latest, info.mtimeMs)
    } else return null
  }
  return { bytes, latest }
}

async function inspect(base: string, name: string): Promise<HugoArtifact | null> {
  if (!candidateName.test(name)) return null
  const wrapper = path.join(base, name)
  if (!await ordinaryDirectory(wrapper)) return null
  const entries = await readdir(wrapper, { withFileTypes: true })
  let directory = wrapper
  // A nested public directory is eligible only in a pure build wrapper, never a fixture/source project.
  if (entries.some(entry => entry.name === 'public')) {
    if (!entries.every(entry => ['public', 'cache'].includes(entry.name) && entry.isDirectory() && !entry.isSymbolicLink())) return null
    directory = path.join(wrapper, 'public')
    if (!await ordinaryDirectory(directory)) return null
  }
  const output = await readdir(directory, { withFileTypes: true })
  if (!output.every(entry => !entry.isSymbolicLink() && (entry.isDirectory() ? outputDirectories.has(entry.name) : entry.isFile() && outputFiles.has(entry.name)))) return null
  if (!['index.html', 'sitemap.xml', '404.html'].every(name => output.some(entry => entry.name === name && entry.isFile()))) return null
  if (!['posts', 'assets'].every(name => output.some(entry => entry.name === name && entry.isDirectory()))) return null
  const index = path.join(directory, 'index.html')
  if ((await lstat(index)).size > 2 * 1024 * 1024) return null
  const html = await readFile(index, 'utf8')
  if (!/chen-huaneng\.github\.io/i.test(html) || !/Abel(?:'|&#39;|&apos;|’)?s Blog|<title>Abel<\/title>/i.test(html)) return null
  const statistics = await measure(directory)
  if (!statistics) return null
  return { name, path: directory, ...statistics }
}

export async function scanHugoArtifacts(tempRoot: string, now = Date.now()): Promise<HugoScan> {
  const base = await realpath(tempRoot)
  const candidates: HugoArtifact[] = []
  let recent = 0
  let skipped = 0
  for (const entry of await readdir(base, { withFileTypes: true })) {
    if (!entry.isDirectory() || !candidateName.test(entry.name)) continue
    try {
      const item = await inspect(base, entry.name)
      if (!item) { skipped++; continue }
      if (item.latest > now - sevenDays) { recent++; continue }
      candidates.push(item)
    } catch { skipped++ }
  }
  return { root: base, candidates: candidates.sort((a, b) => b.bytes - a.bytes), recent, skipped }
}

export async function removeHugoArtifacts(tempRoot: string, scan: HugoScan, now = Date.now()): Promise<HugoCleanupResult> {
  const base = await realpath(tempRoot)
  if (path.relative(base, scan.root)) throw new Error('TEMP 路径已变化，请重新扫描。')
  const result: HugoCleanupResult = { removed: 0, bytes: 0, errors: [] }
  for (const original of scan.candidates) {
    try {
      const current = await inspect(base, original.name)
      if (!current || current.path !== original.path || current.latest > now - sevenDays || current.latest !== original.latest || current.bytes !== original.bytes) {
        throw new Error('目录内容或状态已变化，已保留')
      }
      const relative = path.relative(base, current.path)
      if (!relative || relative.startsWith('..') || path.isAbsolute(relative) || !await ordinaryDirectory(current.path)) throw new Error('目录不在 TEMP 内')
      await rm(current.path, { recursive: true, force: false, maxRetries: 2, retryDelay: 100 })
      result.removed++
      result.bytes += current.bytes
    } catch (error) { result.errors.push(`${original.path}：${(error as Error).message}`) }
  }
  return result
}
