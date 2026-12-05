import { createHash, randomUUID } from 'node:crypto'
import { access, readFile, realpath, readdir, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { isMap, isSeq, parseDocument, stringify, type YAMLMap } from 'yaml'
import { collections, type Collection, type Post, type RecordData, type RecordEdit } from './shared'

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

function hash(text: string) {
  return createHash('sha256').update(text).digest('hex')
}

function blockRange(source: string, node: { range?: number[] } | undefined) {
  if (!node?.range) return null
  const [start, , end] = node.range
  const lineStart = source.lastIndexOf('\n', start - 1) + 1
  return /^-[ \t]+$/.test(source.slice(lineStart, start)) ? { start: lineStart, end } : null
}

function checkRecord(data: RecordData, collection: Collection) {
  if (typeof data.title !== 'string' || !data.title.trim()) throw new Error('请填写名称。')
  if (collection !== 'games' && (!Number.isInteger(data.year) || Number(data.year) < 1 || Number(data.year) > 9999)) {
    throw new Error('请填写有效的年份。')
  }
  for (const value of [data.rating, data.douban_rating]) {
    if (value != null && (typeof value !== 'number' || value < 0 || value > 10)) throw new Error('评分须在 0 到 10 之间。')
  }
  const achievements = data.achievements as { unlocked?: number; total?: number } | undefined
  if (achievements && (!Number.isInteger(achievements.unlocked) || !Number.isInteger(achievements.total) ||
    achievements.unlocked! < 0 || achievements.total! < 1 || achievements.unlocked! > achievements.total!)) {
    throw new Error('成就总数须大于 0，已解锁数须在 0 和成就总数之间。')
  }
}

export async function records(root: string, collection: Collection, edit?: RecordEdit) {
  if (!collections.includes(collection)) throw new Error('未知的内容分类。')
  const file = await inside(path.join(root, 'data'), `${collection}.yaml`)
  const source = await readFile(file, 'utf8')
  const revision = hash(source)
  const doc = yamlDocument(source)
  const list = doc.contents
  if (!isSeq(list) || list.items.some(item => !isMap(item))) throw new Error('数据文件必须包含 YAML 记录列表。')
  if (!edit) return { revision, items: doc.toJS() as RecordData[] }
  if (revision !== edit.revision) throw new Error('记录已更新，请刷新列表后再编辑。')
  const original = edit.index === null ? null : blockRange(source, list.items[edit.index] ?? undefined)
  const last = edit.index === null ? blockRange(source, list.items.at(-1) ?? undefined) : null
  const newline = source.includes('\r\n') ? '\r\n' : '\n'
  if (edit.changes === null) {
    if (edit.index === null || !isMap(list.items[edit.index])) throw new Error('找不到要移除的记录。')
    list.delete(edit.index)
  } else {
    if (edit.index === null) doc.add(doc.createNode({}))
    const index = edit.index ?? list.items.length - 1
    const node = list.items[index]
    if (!isMap(node)) throw new Error('找不到这条记录。')
    const item: YAMLMap<unknown, unknown> = node
    for (const [key, value] of Object.entries(edit.changes)) {
      if (!/^[a-z][a-z0-9_]*$/.test(key)) throw new Error('字段名称无效。')
      if (value === null) item.delete(key)
      else if ((key === 'achievements' || key === 'performance') && typeof value === 'object' && isMap(item.get(key))) {
        for (const [field, part] of Object.entries(value as object)) {
          if (part === null) item.deleteIn([key, field])
          else item.setIn([key, field], part)
        }
      } else item.set(key, value)
    }
    checkRecord(doc.toJS()[index], collection)
  }
  const items = doc.toJS() as RecordData[]
  const generated = doc.toString({ lineWidth: 0 }).replace(/\r?\n/g, newline)
  const rendered = yamlDocument(generated).contents
  let next = generated
  if (isSeq(rendered) && edit.changes !== null) {
    const replacement = blockRange(generated, rendered.items[edit.index ?? items.length - 1] ?? undefined)
    if (replacement) {
      const block = generated.slice(replacement.start, replacement.end)
      if (original) next = source.slice(0, original.start) + block + source.slice(original.end)
      if (last && !source.slice(last.end).trim()) {
        next = source + (source.endsWith(newline) ? newline : newline + newline) + block
      }
    }
  } else if (original && items.length) {
    next = source.slice(0, original.start) + source.slice(original.end)
  }
  await replaceText(file, next, source)
  return { revision: hash(next), items }
}

export async function syncRecords(root: string, collection: Collection, revision: string, additions: RecordData[], updates: { index: number; status: string }[], removals: number[]) {
  const file = await inside(path.join(root, 'data'), `${collection}.yaml`)
  const source = await readFile(file, 'utf8')
  if (hash(source) !== revision) throw new Error('列表已有改动，请重新获取导入预览。')
  const doc = yamlDocument(source)
  if (!isSeq(doc.contents) || doc.contents.items.some(item => !isMap(item))) throw new Error('数据文件必须包含 YAML 记录列表。')
  if (!additions.length && !updates.length && !removals.length) return { revision, items: doc.toJS() as RecordData[] }
  for (const item of additions) checkRecord(item, collection)
  for (const { index, status } of updates) {
    const item = doc.contents.items[index]
    if (!isMap(item)) throw new Error('找不到要同步的记录。')
    const map: YAMLMap<unknown, unknown> = item
    map.set('status', status)
  }
  for (const index of [...removals].sort((a, b) => b - a)) doc.contents.delete(index)
  const last = blockRange(source, doc.contents.items.at(-1) ?? undefined)
  const newline = source.includes('\r\n') ? '\r\n' : '\n'
  let output: string
  if (!updates.length && !removals.length && last && !source.slice(last.end).trim()) {
    output = source + (source.endsWith(newline) ? newline : newline + newline) + stringify(additions, { lineWidth: 0 }).replace(/\n/g, newline)
  } else {
    for (const item of additions) doc.add(doc.createNode(item))
    output = doc.toString({ lineWidth: 0 }).replace(/\r?\n/g, newline)
  }
  const items = yamlDocument(output).toJS() as RecordData[]
  await replaceText(file, output, source)
  return { revision: hash(output), items }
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
