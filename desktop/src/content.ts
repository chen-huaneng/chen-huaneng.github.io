import { randomUUID } from 'node:crypto'
import { access, readFile, realpath, readdir, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { parseDocument } from 'yaml'
import type { Post } from './shared'

export const imageExtensions = /\.(?:jpe?g|png|gif|webp|avif|bmp|tiff?)$/i

export async function exists(file: string) {
  return access(file).then(() => true, () => false)
}

export async function inside(directory: string, relative: string) {
  const base = await realpath(directory)
  const file = await realpath(path.resolve(base, relative))
  const offset = path.relative(base, file)
  if (!offset || offset === '..' || offset.startsWith(`..${path.sep}`) || path.isAbsolute(offset)) {
    throw new Error('路径超出了内容目录。')
  }
  return file
}

export async function replaceText(file: string, content: string, original: string) {
  const temp = `${file}.${randomUUID()}.tmp`
  await writeFile(temp, content, { flag: 'wx' })
  try {
    if (await readFile(file, 'utf8') !== original) throw new Error('文件已在外部更新，请刷新后重试。')
    await rename(temp, file)
  } finally {
    await rm(temp, { force: true })
  }
}

function yamlDocument(source: string) {
  const doc = parseDocument(source)
  if (doc.errors.length) throw new Error(doc.errors[0].message)
  return doc
}

function metadata(source: string) {
  const match = /^(\uFEFF?)(---)(\r?\n)([\s\S]*?)^---[ \t]*(?=\r?$)/m.exec(source)
  if (match?.index !== 0) return null
  return { match, doc: yamlDocument(match[4]) }
}

export async function postInfo(postsDir: string, pathName: string): Promise<Post> {
  const file = await inside(postsDir, pathName)
  const source = await readFile(file, 'utf8')
  const yaml = metadata(source)
  const doc = yaml?.doc
  const stem = pathName.replace(/(?:\/index)?\.md$/i, '')
  const date = String(doc?.get('date') ?? stem.match(/\d{4}-\d\d-\d\d/)?.[0] ?? '').slice(0, 10)
  const derivedUrl = `/posts/${stem.toLowerCase().split('/').map(encodeURIComponent).join('/')}/`
  const customUrl = doc?.get('url')
  return {
    path: pathName,
    title: String(doc?.get('title') || stem.split('/').at(-1)),
    date,
    draft: yaml ? doc?.get('draft') === true : null,
    previewPath: typeof customUrl === 'string' && /^\/(?!\/)/.test(customUrl) ? customUrl : derivedUrl,
  }
}

export async function allPosts(postsDir: string) {
  const entries = await readdir(postsDir, { recursive: true, withFileTypes: true })
  const paths = entries.filter(entry => entry.isFile() && /\.md$/i.test(entry.name) && entry.name !== '_index.md')
    .map(entry => path.relative(postsDir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
  const articles = await Promise.all(paths.map(async file => {
    try {
      return await postInfo(postsDir, file)
    } catch {
      return { path: file, title: file, date: '', draft: null } satisfies Post
    }
  }))
  return articles.sort((a, b) => b.date.localeCompare(a.date) || a.path.localeCompare(b.path))
}

export async function updatePost(file: string, fields: { draft: boolean; title?: string }) {
  const source = await readFile(file, 'utf8')
  const yaml = metadata(source)
  if (!yaml) throw new Error('此文章的前置元数据需在 Typora 中修改。')
  const { match, doc } = yaml
  const end = match[0].length
  for (const [key, value] of Object.entries(fields)) doc.set(key, value)
  const newline = match[3]
  const body = doc.toString({ lineWidth: 0 }).replace(/\r?\n/g, newline)
  await replaceText(file, `${match[1]}---${newline}${body}---${source.slice(end)}`, source)
}
