import { useEffect, useState, type FormEvent } from 'react'
import { CalendarDays, ChevronRight, Download, Film, Gamepad2, LibraryBig, ListFilter, Plus, Star, Trash2, Trophy, type LucideIcon } from 'lucide-react'
import type { Collection, RecordData, RecordSnapshot } from './shared'
import { changedFields, fields, fieldValues, recordStatus } from './fields'
import { scriptNames } from './script-dialog'
import { DoubanDialog } from './douban-dialog'
import { asset, Empty, errorText, Modal, Picture, SearchField } from './ui'

export const collectionNames = { books: '书架', movies: '影视', games: '游戏' }
export const collectionIcons = { books: LibraryBig, movies: Film, games: Gamepad2 }

function CollectionFilter({ icon: Icon, label, all, value, options, onChange }: {
  icon: LucideIcon; label: string; all: string; value: string; options: string[]; onChange: (value: string) => void
}) {
  return <div className="filter-field">
    <Icon size={15} aria-hidden="true" />
    <select className="collection-filter" aria-label={label} value={value} onChange={event => onChange(event.target.value)}>
      <option value="">{all}</option>
      {options.map(option => <option key={option} value={option}>{option}</option>)}
    </select>
  </div>
}

export function RecordsView({ api, collection, snapshot, onUpdate, openScript, scriptRunning, assetVersion }: {
  api: Window['studio']; collection: Collection; snapshot?: RecordSnapshot; onUpdate: (snapshot: RecordSnapshot, message: string) => void
  openScript: () => void; scriptRunning: boolean; assetVersion?: number
}) {
  const [query, search] = useState('')
  const [status, filter] = useState('')
  const [editing, edit] = useState<number | null | undefined>(undefined)
  const [year, setYear] = useState('')
  const [doubanOpen, showDouban] = useState(false)
  const items = snapshot?.items ?? []
  const statuses = [...new Set(items.map(item => recordStatus(collection, item)))]
  const years = [...new Set(items.map(item => String(item.year ?? '')).filter(Boolean))].sort().reverse()
  const filtered = items.map((item, index) => ({ item, index })).filter(({ item }) =>
    [item.title, item.author, item.platform, item.summary, item.isbn].some(value => String(value ?? '').toLowerCase().includes(query.trim().toLowerCase())) &&
    (!status || recordStatus(collection, item) === status) && (!year || String(item.year) === year))
  const Icon = collectionIcons[collection]
  return <>
    <div className="page-heading"><div><h1>{collectionNames[collection]}</h1><p>{items.length} 条记录</p></div><div className="page-actions">
      {collection === 'games' && <button className="secondary" onClick={openScript}><Download size={17} />{scriptRunning ? '查看运行中的任务' : scriptNames.games}</button>}
      {collection !== 'games' && <button className="secondary" onClick={() => showDouban(true)}><Download size={17} /> 同步豆瓣标记</button>}
      <button className="primary" data-new-item aria-keyshortcuts="Control+N Meta+N" disabled={!snapshot} onClick={() => edit(null)}><Plus size={18} /> 新建记录</button>
    </div></div>
    <div className="toolbar">
      <SearchField label={`搜索${collectionNames[collection]}`} value={query} onChange={search} />
      <CollectionFilter icon={ListFilter} label="筛选状态" all="所有状态" value={status} options={statuses} onChange={filter} />
      {collection !== 'games' && <CollectionFilter icon={CalendarDays} label="筛选年份" all="所有年份" value={year} options={years} onChange={setYear} />}
    </div>
    {filtered.length ? <div className="records">
      {filtered.map(({ item, index }) => {
        const steamId = String(item.steam_app_id ?? '')
        const cover = String((collection === 'games' ? item.poster || item.cover || (/^\d+$/.test(steamId) ? `covers/${steamId}-poster.jpg` : '') : item.cover) ?? '')
        const achievements = item.achievements as { unlocked?: number; total?: number } | undefined
        const detail = collection === 'games' ? [item.platform, item.hours == null ? '' : `${item.hours} 小时`, item.years == null ? '' : `${item.years} 年`] : [item.year, item.author || item.summary]
        return <button className="record" key={index} onClick={() => edit(index)}>
          <div className="record-cover">{cover ? <Picture src={asset(collection, cover, false, assetVersion)} /> : <Icon size={23} />}</div>
          <div className="record-text"><strong>{item.title}</strong><span>{detail.filter(Boolean).join(' · ') || '—'}</span></div>
          <div className="record-metric">
            {item.rating != null && <span title="个人评分"><Star size={15} /> {String(item.rating)}</span>}
            {achievements?.total != null && <span title="成就进度"><Trophy size={15} /> {achievements.unlocked}/{achievements.total}</span>}
          </div>
          <span className="pill">{recordStatus(collection, item)}</span><ChevronRight className="record-chevron" size={16} />
        </button>
      })}
    </div> : <Empty>{snapshot ? '没有符合条件的记录。' : '正在读取记录。'}</Empty>}
    {editing !== undefined && snapshot && <RecordEditor api={api} collection={collection} index={editing} snapshot={snapshot} close={() => edit(undefined)} onUpdate={onUpdate} />}
    {doubanOpen && collection !== 'games' && <DoubanDialog api={api} collection={collection} close={() => showDouban(false)} onUpdate={onUpdate} />}
  </>
}

function RecordEditor({ api, collection, index, snapshot, close, onUpdate }: {
  api: Window['studio']; collection: Collection; index: number | null; snapshot: RecordSnapshot; close: () => void
  onUpdate: (snapshot: RecordSnapshot, message: string) => void
}) {
  const [revision] = useState(snapshot.revision)
  const [baseline] = useState(() => fieldValues(collection, index === null ? undefined : snapshot.items[index]))
  const [values, setValues] = useState<Record<string, string>>(() => ({ ...baseline, ...(index === null && collection !== 'games' ? { year: new Intl.DateTimeFormat('zh-CN', { year: 'numeric', timeZone: 'Asia/Shanghai' }).format().match(/\d+/)?.[0] ?? '' } : {}) }))
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  useEffect(() => { if (revision !== snapshot.revision) setError('记录已更新，请关闭后重新打开。') }, [revision, snapshot.revision])

  async function save(event?: FormEvent, remove = false) {
    event?.preventDefault()
    setWorking(true)
    setError('')
    try {
      const changes = remove ? null : changedFields(collection, baseline, values)
      if (index !== null && changes && !Object.keys(changes).length) { close(); return }
      const result = await api.editRecord(collection, { index, revision, changes })
      onUpdate(result, remove ? '记录已移除' : '记录已保存')
      close()
    } catch (failure) { setError(errorText(failure)) }
    finally { setWorking(false) }
  }

  return <Modal title={index === null ? '新建记录' : '编辑记录'} close={close} busy={working}>
    <form onSubmit={save}>
      <div className="fields">
        {fields[collection].map(field => {
          const value = values[field.key]
          const change = (next: string) => setValues(previous => ({ ...previous, [field.key]: next }))
          return <label key={field.key} className={field.kind === 'long' ? 'full' : undefined}>{field.label}
            {field.kind === 'long' ? <textarea value={value} onChange={event => change(event.target.value)} rows={3} /> :
              field.kind === 'select' ? <select value={value} onChange={event => change(event.target.value)}>
                <option value="">未填写</option>{field.options?.map(([key, label]) => <option value={key} key={key}>{label}</option>)}
                {value && !field.options?.some(([key]) => key === value) && <option value={value}>{value}</option>}
              </select> : <input data-initial-focus={field.key === 'title' ? '' : undefined} required={field.required} type={field.kind === 'numeric' ? 'number' : 'text'} step={field.kind === 'numeric' ? 'any' : undefined} value={value} onChange={event => change(event.target.value)} />}
          </label>
        })}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {confirmDelete && <p className="error" role="alert">确定移除「{baseline.title}」这条记录？</p>}
      <footer className="dialog-actions">
        {index !== null && <button type="button" className="danger left" disabled={working} onClick={() => confirmDelete ? void save(undefined, true) : setConfirmDelete(true)}><Trash2 size={16} />{confirmDelete ? '确认移除' : '移除记录'}</button>}
        <button type="button" className="secondary" disabled={working} onClick={close}>取消</button>
        <button className="primary" disabled={working}>{working ? '正在保存…' : '保存记录'}</button>
      </footer>
    </form>
  </Modal>
}
