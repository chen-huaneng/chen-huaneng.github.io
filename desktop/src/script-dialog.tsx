import { useState, type FormEvent } from 'react'
import { Download } from 'lucide-react'
import type { ScriptKind, ScriptRequest, ScriptTask } from './shared'
import { errorText, Modal, OutputDetails } from './ui'

export const scriptNames = { games: '下载 Steam 图片' }

export function ScriptDialog({ kind, task, start, close }: {
  kind: ScriptKind; task?: ScriptTask; start: (request: ScriptRequest) => Promise<void>; close: () => void
}) {
  const [selection, setSelection] = useState('')
  const [bulk, setBulk] = useState(true)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const busy = sending || task?.phase === 'running'
  const identifiers = selection.split(/[\s,，]+/u).filter(Boolean)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || (!bulk && !identifiers.length)) return
    setSending(true)
    setError('')
    try {
      await start({ kind, ids: bulk ? [] : identifiers })
    } catch (failure) { setError(errorText(failure)) }
    finally { setSending(false) }
  }

  return <Modal title={scriptNames[kind]} wide close={close}>
    <form onSubmit={submit}>
      <fieldset className="fields script-fields" disabled={busy}>
        <label className="full">范围<select value={bulk ? 'all' : 'selected'} onChange={event => setBulk(event.target.value === 'all')}>
          <option value="all">游戏列表中的所有 Steam 游戏</option>
          <option value="selected">指定 Steam App ID</option>
        </select></label>
        {!bulk && <label className="full">Steam App ID
          <textarea required value={selection} rows={3} onChange={event => setSelection(event.target.value)} placeholder="例如 620, 646570" />
        </label>}
      </fieldset>
      {error && <p role="alert" className="error">{error}</p>}
      {task && <section aria-label="任务输出" className="script-output">
        <p role="status">{task.phase === 'running' ? '任务正在运行，关闭窗口后仍可在这里查看结果。' : task.phase === 'finished' ? '任务已完成。' : '任务结束，部分操作可能未成功，请查看输出。'}</p>
        {task.log.trim() && <OutputDetails title="运行日志"><pre className="output">{task.log.trim()}</pre></OutputDetails>}
        {task.output.trim() && <OutputDetails title="下载结果"><pre className="output">{task.output.trim()}</pre></OutputDetails>}
      </section>}
      <footer className="dialog-actions">
        <button type="button" className="secondary" onClick={close}>关闭</button>
        <button className="primary" disabled={busy || (!bulk && !identifiers.length)}><Download size={17} />{busy ? '正在运行…' : '下载图片'}</button>
      </footer>
    </form>
  </Modal>
}
