import { useEffect, useRef, useState } from 'react'
import { Download, ExternalLink, RefreshCw } from 'lucide-react'
import type { DependencyRow, DependencyTask, DependencyUpdate, Studio } from './shared'
import { errorText, Modal, OutputDetails } from './ui'

export function DependenciesView({ api, reloadGit }: { api: Studio; reloadGit: () => Promise<void> }) {
  const [rows, setRows] = useState<DependencyRow[]>([])
  const [task, setTask] = useState<DependencyTask | null>(null)
  const [checking, setChecking] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [confirmation, setConfirmation] = useState<DependencyUpdate | null>(null)
  const handled = useRef(0)
  const busy = task?.phase === 'running'
  const groups = [...new Set(rows.map(row => row.group))]

  useEffect(() => {
    let active = true
    void api.dependencies(false).then(local => {
      if (active) setRows(local)
    }).catch(failure => {
      if (active) setError(errorText(failure))
    }).finally(() => {
      if (active) setLoading(false)
    })
    async function poll() {
      try {
        const next = await api.dependencyTask()
        if (!active) return
        setTask(next)
        if (!next || next.phase !== 'finished' || handled.current === next.run) return
        handled.current = next.run
        const fresh = await api.dependencies(false)
        if (!active) return
        setRows(previous => fresh.map(row => {
          const prior = previous.find(item => item.id === row.id)
          return next.kind === 'version' && prior?.current === row.current ? { ...prior, ...row } : row
        }))
        void reloadGit().catch(() => undefined)
      } catch (failure) {
        if (active) setError(errorText(failure))
      }
    }
    void poll()
    const timer = window.setInterval(() => void poll(), 900)
    return () => { active = false; window.clearInterval(timer) }
  }, [api])

  async function check() {
    setError('')
    setChecking(true)
    try { setRows(await api.dependencies(true)) }
    catch (failure) { setError(errorText(failure)) }
    finally { setChecking(false) }
  }

  async function update(request: DependencyUpdate) {
    setConfirmation(null)
    setError('')
    setChecking(true)
    try { setTask(await api.updateDependency(request)) }
    catch (failure) { setError(errorText(failure)) }
    finally { setChecking(false) }
  }

  return <>
    <div className="page-heading">
      <div><h1>依赖更新</h1><p>检查博客使用的版本。更新后会运行 Hugo 构建，改动可到「Git 与发布」查看。</p></div>
      <div className="dependency-actions"><button className="secondary" disabled={loading || checking || busy}
        onClick={() => setConfirmation({ kind: 'sync' })}>同步主题与模块</button>
      <button className="primary" disabled={loading || checking || busy} onClick={() => void check()}>
        <RefreshCw size={17} aria-hidden="true" />{checking ? '正在检查…' : '检查更新'}
      </button></div>
    </div>
    {loading && <p className="muted" role="status">正在读取本地依赖…</p>}
    {error && <p className="dependency-error" role="alert">{error}</p>}
    {task && <section className="panel dependency-task" aria-label="更新任务">
      <p role="status">{task.kind === 'sync' ? '同步主题与模块' :
        `${rows.find(row => row.id === task.id)?.name ?? task.id} ${task.target}`} · {
        task.phase === 'running' ? '正在更新和验证…' : task.phase === 'finished' ? '更新完成，Hugo 构建通过' : '更新失败，请查看任务输出'
      }</p>
      {task.log.trim() && <OutputDetails title="任务输出"><pre>{task.log.trim()}</pre></OutputDetails>}
    </section>}
    {groups.map(group => <section className="panel dependency-group" key={group} aria-label={group}>
      <div className="panel-heading"><h2>{group}</h2></div>
      {rows.filter(row => row.group === group).map(row => <div className="dependency-row" key={row.id}>
        <div className="dependency-name">
          <strong>{row.name}</strong>
          {row.error && <span className="dependency-error">{row.error}</span>}
          {row.note && <span className="muted">{row.note}</span>}
        </div>
        <div className="dependency-version"><span className="muted">当前</span><span>{row.current ?? '—'}</span></div>
        <div className="dependency-version"><span className="muted">上游</span><span>{row.latest ?? '—'}</span></div>
        <div className="dependency-actions">
          {row.current && row.target && <button className="secondary small" disabled={busy || checking}
            onClick={() => void update({ kind: 'version', id: row.id, current: row.current!, target: row.target! })}>
            <Download size={14} aria-hidden="true" />更新至 {row.target}
          </button>}
          {row.current && row.crossTarget && <button className="secondary small" disabled={busy || checking}
            onClick={() => setConfirmation({ kind: 'version', id: row.id, current: row.current!, target: row.crossTarget!, allowMajor: true })}>
            跨版本至 {row.crossTarget}
          </button>}
          {row.source && <button className="icon-button" title="查看上游" aria-label={'查看上游：' + row.name}
            onClick={() => void api.openDependencySource(row.source).catch(failure => setError(errorText(failure)))}>
            <ExternalLink size={15} aria-hidden="true" />
          </button>}
        </div>
      </div>)}
    </section>)}
    {confirmation && <Modal title={confirmation.kind === 'sync' ? '同步主题与模块' : '确认跨主版本更新'}
      close={() => setConfirmation(null)}>
      {confirmation.kind === 'sync'
        ? <p>更新所有直接 Hugo 模块，并将 Git 子模块配置的远程分支合并到当前检出版本。完成后会验证本地构建。</p>
        : <p>{rows.find(row => row.id === confirmation.id)?.name} 将从 {confirmation.current} 更新至 {confirmation.target}。{confirmation.id === 'fancybox' && '请先确认新版 Fancybox 的授权条款适用于本站。'}构建通过后，还应在本地预览检查相关页面的交互。</p>}
      <div className="dialog-actions">
        <button className="secondary" data-initial-focus onClick={() => setConfirmation(null)}>取消</button>
        <button className="primary" onClick={() => void update(confirmation)}>确认更新</button>
      </div>
    </Modal>}
  </>
}
