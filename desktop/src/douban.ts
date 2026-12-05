import { setTimeout as pause } from 'node:timers/promises'
import type { DoubanCollection, DoubanPreview, RecordData } from './shared'

const statuses = { books: ['want', 'reading', 'read'], movies: ['want', 'watching', 'watched'] }
const segments = ['mark', 'doing', 'done']

export function doubanSubject(value: unknown, collection: DoubanCollection) {
  const host = collection === 'books' ? 'book' : 'movie'
  const link = /^https?:\/\/([a-z]+)\.douban\.com\/subject\/(\d+)\/?(?:[?#].*)?$/i.exec(String(value ?? '').trim())
  return link?.[1].toLowerCase() === host ? link[2] : undefined
}

type Interest = {
  is_private?: boolean | number; create_time?: string; comment?: string; rating?: { value?: number }
  subject?: { id?: string | number; title?: string; url?: string; card_subtitle?: string; rating?: { value?: number } }
}

function score(value: unknown, max: number) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= max ? value : undefined
}

export async function doubanInterests(collection: DoubanCollection, raw: string, request = fetch, delay = pause) {
  if (!Object.hasOwn(statuses, collection) || typeof raw !== 'string' || raw.length > 16000 || /[\r\n]/.test(raw.trim())) throw new Error('请输入有效的豆瓣 Cookie。')
  const cookie = raw.trim().replace(/^Cookie:\s*/i, '')
  const uid = /(?:^|;\s*)dbcl2="?(\d+):/.exec(cookie)?.[1]
  const ck = /(?:^|;\s*)ck="?([\w-]+)"?(?=;|$)/.exec(cookie)?.[1]
  if (!uid || !ck) throw new Error('Cookie 缺少 dbcl2 或 ck，请使用当前登录的豆瓣账号 Cookie。')
  const type = collection === 'books' ? 'book' : 'movie'
  const seen = new Map<string, { date: string; record: RecordData }>()
  const presentIds = new Set<string>()
  let canDetectMissing = true
  let privateCount = 0
  let incomplete = 0
  for (const [index, status] of segments.entries()) {
    let total: number | undefined
    for (let start = 0; ; start += 50) {
      if (start || index) await delay(1000)
      const url = new URL(`https://m.douban.com/rexxar/api/v2/user/${uid}/interests`)
      url.search = new URLSearchParams({ type, status, start: String(start), count: '50', ck, for_mobile: '1' }).toString()
      let data: { interests: Interest[]; total: number }
      try {
        const response = await request(url, {
          headers: { Cookie: cookie, Accept: 'application/json', Referer: `https://m.douban.com/mine/${type}`, 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 Version/16.6 Mobile/15E148 Safari/604.1' },
          redirect: 'manual', signal: AbortSignal.timeout(20000),
        })
        if (!response.ok) throw new Error(`豆瓣返回 HTTP ${response.status}。请检查登录状态后重试。`)
        data = await response.json()
      } catch (error) {
        if (error instanceof Error && error.message.startsWith('豆瓣返回 HTTP ')) throw error
        throw new Error('无法读取豆瓣标记。请检查网络与登录状态后重试。')
      }
      if (!Array.isArray(data?.interests) || !Number.isInteger(data.total) || data.total < 0 || (!data.interests.length && start < data.total)) throw new Error('豆瓣返回不完整的列表，请重新获取。')
      total ??= data.total
      if (data.total !== total || data.interests.length !== Math.min(50, Math.max(0, total - start))) canDetectMissing = false
      for (const item of data.interests) {
        const subject = item?.subject
        const id = doubanSubject(subject?.url, collection) ?? String(subject?.id ?? '')
        if (!/^\d+$/.test(id) || presentIds.has(id)) canDetectMissing = false
        if (/^\d+$/.test(id)) presentIds.add(id)
        if (item?.is_private) { privateCount++; continue }
        const date = String(item?.create_time ?? '')
        const year = /^([1-9]\d{3})-\d\d-\d\d/.exec(date)?.[1]
        const title = typeof subject?.title === 'string' ? subject.title.trim() : ''
        if (!/^\d+$/.test(id) || !year || !title) { incomplete++; continue }
        if ((seen.get(id)?.date ?? '') > date) continue
        const record: RecordData = { title, year: Number(year), status: statuses[collection][index], douban: `https://${type}.douban.com/subject/${id}/` }
        const rating = score(item.rating?.value, 5)
        const siteRating = score(subject?.rating?.value, 10)
        if (rating !== undefined) record.rating = rating * 2
        if (siteRating !== undefined) record.douban_rating = siteRating
        if (typeof item.comment === 'string' && item.comment.trim()) record.note = item.comment.trim()
        if (collection === 'movies' && typeof subject?.card_subtitle === 'string' && subject.card_subtitle.trim()) record.summary = subject.card_subtitle.trim()
        seen.set(id, { date, record })
      }
      if (start + 50 >= data.total) break
    }
  }
  return { items: [...seen.values()].sort((a, b) => b.date.localeCompare(a.date)).map(value => value.record), presentIds, canDetectMissing, privateCount, incomplete }
}

export function compareDouban(collection: DoubanCollection, local: RecordData[], remote: Awaited<ReturnType<typeof doubanInterests>>): Omit<DoubanPreview, 'token'> {
  const byId = new Map(remote.items.map(item => [doubanSubject(item.douban, collection), item]))
  const existing = new Set<string>()
  const updates: DoubanPreview['updates'] = []
  const missing: DoubanPreview['missing'] = []
  local.forEach((item, index) => {
    const id = doubanSubject(item.douban, collection)
    if (!id) return
    existing.add(id)
    const match = byId.get(id)
    const status = item.status || statuses[collection][2]
    if (typeof match?.status === 'string' && match.status !== status) updates.push({ index, item, status: match.status })
    if (remote.canDetectMissing && !remote.presentIds.has(id)) missing.push({ index, item })
  })
  const items = remote.items.filter(item => !existing.has(doubanSubject(item.douban, collection)!))
  return { items, updates, missing, canDetectMissing: remote.canDetectMissing, privateCount: remote.privateCount, incomplete: remote.incomplete }
}
