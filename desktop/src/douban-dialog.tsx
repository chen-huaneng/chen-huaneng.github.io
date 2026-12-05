import { useState, type FormEvent } from 'react'
import type { DoubanCollection, DoubanPreview, RecordSnapshot } from './shared'
import { recordStatus } from './fields'
import { errorText, Modal } from './ui'

export function DoubanDialog({ api, collection, close, onUpdate }: {
  api: Window['studio']; collection: DoubanCollection; close: () => void; onUpdate: (snapshot: RecordSnapshot, message: string) => void
}) {
  const [cookie, setCookie] = useState('')
  const [preview, setPreview] = useState<DoubanPreview>()
  const [removals, setRemovals] = useState<number[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      if (preview) {
        const result = await api.importDouban(collection, preview.token, removals)
        onUpdate(result, `已新增 ${preview.items.length} 条，更新状态 ${preview.updates.length} 条，移除 ${removals.length} 条`)
        close()
      } else {
        const pending = api.previewDouban(collection, cookie)
        setCookie('')
        setPreview(await pending)
      }
    } catch (failure) { setError(errorText(failure)) }
    finally { setBusy(false) }
  }

  return <Modal title={`同步豆瓣${collection === 'books' ? '图书' : '影视'}标记`} wide close={close} busy={busy}>
    <form onSubmit={submit}>
      {preview ? <section className="script-output">
        <p>新增 {preview.items.length} 条，状态变化 {preview.updates.length} 条。跳过私密标记 {preview.privateCount} 条、资料不完整 {preview.incomplete} 条。</p>
        <div className="file-list">
          {preview.items.map(item => <div className="file-row" key={String(item.douban)}>
            <span className="file-path">{item.title}</span><span>新增 · {recordStatus(collection, item)}</span>
          </div>)}
          {preview.updates.map(({ index, item, status }) => <div className="file-row" key={index}>
            <span className="file-path">{item.title}</span><span>{recordStatus(collection, item)} → {recordStatus(collection, { ...item, status })}</span>
          </div>)}
        </div>
        {!preview.canDetectMissing && <p>本次豆瓣列表在查询期间发生变化或资料不完整，暂无法判断哪些记录已移除。</p>}
        {!!preview.missing.length && <>
          <p>当前豆瓣账号未找到以下 {preview.missing.length} 条标记。勾选后将从博客的本地列表移除。</p>
          <div className="file-list">{preview.missing.map(({ index, item }) => <label className="file-row" key={index}>
            <input type="checkbox" checked={removals.includes(index)} disabled={busy} onChange={event => {
              const checked = event.currentTarget.checked
              setRemovals(current => checked ? [...current, index] : current.filter(value => value !== index))
            }} />
            <span className="file-path">{item.title}</span><span>{recordStatus(collection, item)}</span>
          </label>)}</div>
        </>}
      </section> : <>
        <p className="modal-copy">在已登录豆瓣的浏览器里，打开开发者工具的「网络」，从豆瓣请求头复制 Cookie。它只用于本次查询。</p>
        <div className="fields"><label className="full">豆瓣 Cookie<input data-initial-focus type="password" autoComplete="off" required disabled={busy} value={cookie} onChange={event => setCookie(event.target.value)} /></label></div>
      </>}
      {error && <p className="error" role="alert">{error}</p>}
      <footer className="dialog-actions">
        {preview && <button type="button" className="secondary left" disabled={busy} onClick={() => { setPreview(undefined); setRemovals([]); setError('') }}>重新查询</button>}
        <button type="button" className="secondary" disabled={busy} onClick={close}>关闭</button>
        <button className="primary" disabled={busy || (preview ? !preview.items.length && !preview.updates.length && !removals.length : !cookie.trim())}>{busy ? (preview ? '正在同步…' : '正在读取豆瓣标记…') : preview ? '应用所示变更' : '获取同步预览'}</button>
      </footer>
    </form>
  </Modal>
}
