import type { Collection, RecordData } from './shared'

export type Field = { key: string; label: string; kind?: 'numeric' | 'numberOrText' | 'long' | 'list' | 'select'; options?: [string, string][]; required?: boolean }
const status: Record<Collection, [string, string][]> = {
  books: [['read', '已读'], ['reading', '在读'], ['want', '想读']],
  movies: [['watched', '看过'], ['watching', '在看'], ['want', '想看']],
  games: [['游玩中', '游玩中'], ['心愿单', '心愿单'], ['已完结', '已完结'], ['已全成就', '已全成就']],
}

const name: Field = { key: 'title', label: '名称', required: true }
const ratings: Field[] = [
  { key: 'rating', label: '个人评分', kind: 'numeric' },
  { key: 'douban_rating', label: '豆瓣评分', kind: 'numeric' },
  { key: 'douban_rating_count', label: '豆瓣评分人数', kind: 'numeric' },
  { key: 'douban', label: '豆瓣链接' },
  { key: 'cover', label: '封面路径或 HTTPS 地址' },
]
const statusField = (collection: Collection): Field => ({ key: 'status', label: '状态', kind: 'select', options: status[collection] })
const year: Field = { key: 'year', label: '记录年份', kind: 'numeric', required: true }

export const fields: Record<Collection, Field[]> = {
  books: [name, year, statusField('books'), { key: 'author', label: '作者' }, { key: 'translator', label: '译者' }, { key: 'publisher', label: '出版社' },
    { key: 'isbn', label: 'ISBN' }, { key: 'original_title', label: '原名' }, ...ratings,
    { key: 'purchased', label: '购入实体书', kind: 'select', options: [['true', '已购'], ['false', '未购']] }, { key: 'review', label: '读书笔记链接' }, { key: 'note', label: '短评', kind: 'long' }],
  movies: [name, year, statusField('movies'), ...ratings, { key: 'summary', label: '简介', kind: 'long' }, { key: 'note', label: '短评', kind: 'long' }],
  games: [name, statusField('games'), { key: 'platform', label: '平台', kind: 'select', options: ['Steam', 'PC', '手游', '战网', 'R星', 'Switch', 'PlayStation', 'Xbox'].map(platform => [platform, platform]) },
    { key: 'supported_platforms', label: '支持的平台（逗号分隔）', kind: 'list' }, { key: 'hours', label: '游玩小时数', kind: 'numberOrText' }, { key: 'years', label: '游玩年数', kind: 'numberOrText' },
    { key: 'achievements.unlocked', label: '已解锁成就数', kind: 'numeric' }, { key: 'achievements.total', label: '成就总数', kind: 'numeric' },
    { key: 'performance.label', label: '表现指标（如段位）' }, { key: 'performance.value', label: '表现数值' }, { key: 'performance.icon', label: '表现图标类名' },
    { key: 'poster', label: '海报路径（如 covers/example.jpg）' }, { key: 'steam_app_id', label: 'Steam App ID', kind: 'numeric' }, { key: 'url', label: '相关链接' }, { key: 'note', label: '游玩感想', kind: 'long' }],
}

export function fieldValues(collection: Collection, item?: RecordData) {
  return Object.fromEntries(fields[collection].map(({ key }) => {
    const [group, child] = key.split('.')
    const value = child ? (item?.[group] as Record<string, unknown> | undefined)?.[child] : item?.[group]
    return [key, Array.isArray(value) ? value.join(', ') : String(value ?? '')]
  }))
}

export function changedFields(collection: Collection, baseline: Record<string, string>, values: Record<string, string>) {
  const changes: Record<string, unknown> = {}
  function valueFor(field: Field) {
    const raw = values[field.key].trim()
    if (!raw) return null
    if (field.kind === 'numeric') return Number(raw)
    if (field.kind === 'numberOrText' && /^\d+(?:\.\d+)?$/.test(raw)) return Number(raw)
    if (field.kind === 'list') return raw.split(/[,，]/).map(value => value.trim()).filter(Boolean)
    if (field.key === 'purchased') return raw === 'true'
    return raw
  }
  const schema = fields[collection]
  for (const field of schema) {
    if (!field.key.includes('.') && baseline[field.key] !== values[field.key]) changes[field.key] = valueFor(field)
  }
  for (const group of ['achievements', 'performance']) {
    const nested = schema.filter(field => field.key.startsWith(`${group}.`))
    if (!nested.some(field => baseline[field.key] !== values[field.key])) continue
    const pairs = nested.map(field => [field.key.split('.')[1], valueFor(field)])
    changes[group] = pairs.every(([, value]) => value === null) ? null : Object.fromEntries(pairs)
  }
  return changes
}

export function recordStatus(collection: Collection, item: RecordData) {
  const value = String(item.status ?? (collection === 'games' ? '' : status[collection][0][0]))
  return status[collection].find(([key]) => key === value)?.[1] ?? (value || '未标记')
}
