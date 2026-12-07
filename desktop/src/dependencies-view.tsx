import { useEffect, useRef, useState } from 'react'
import { Download, ExternalLink, RefreshCw } from 'lucide-react'
import type { DependencyRow, DependencyTask, DependencyUpdate, Studio } from './shared'
import { errorText, Modal, OutputDetails } from './ui'

const methods: Record<DependencyRow['method'], string> = {
  local: '本地资源', cdn: 'CDN', go: 'Hugo Module', theme: 'Git 子模块', pin: '部署版本',
  manual: '手动替换', bundled: '主题内置', workflow: '工作流引用', service: '外部服务',
}

const statuses: Record<DependencyRow['status'], string> = {
  unchecked: '待检查', update: '可更新', 'manual-update': '有新版，需手动更新',
  current: '暂无更新', unavailable: '本地读取失败', 'check-failed': '检查失败',
  unknown: '版本待确认', bundled: '随主题更新', unversioned: '无固定版本',
}

export function DependenciesView({ api, reloadGit }: { api: Studio; reloadGit: () => Promise<void> }) {
  const [rows, setRows] = useState<DependencyRow[]>([])
  const [task, setTask] = useState<DependencyTask | null>(null)
  const [checking, setChecking] = useState(false)
  const [starting, setStarting] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [confirmation, setConfirmation] = useState<DependencyUpdate | null>(null)
  const handled = useRef(0)
  const busy = task?.phase === 'running'
  const blocked = loading || checking || starting || busy
  const groups = [...new Set(rows.map(row => row.group))]
  const updates = rows.filter(row => row.status === 'update').length
  const manual = rows.filter(row => row.status === 'manual-update').length
  const failed = rows.filter(row => row.error).length

  useEffect(() => {
    let active = true
    let timer: number
    const initial = api.dependencies(false).then(local => {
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
        if (next && next.phase !== 'running' && handled.current !== next.run) {
          await initial
          const fresh = await api.dependencies(false)
          if (!active) return
          handled.current = next.run
          setRows(previous => {
            const priorById = new Map(previous.map(row => [row.id, row]))
            return fresh.map(row => {
              const prior = priorById.get(row.id)
              return prior && prior.status !== 'unavailable' && !row.error && prior.current === row.current && next.kind === 'version'
                ? { ...row, latest: prior.latest, target: prior.target, crossTarget: prior.crossTarget,
                    status: prior.status, note: prior.note, error: prior.error }
                : row
            })
          })
          void reloadGit().catch(() => undefined)
        }
        setTask(next)
      } catch (failure) {
        if (active) {
          setError(errorText(failure))
          setTask(current => current?.phase === 'running' ? null : current)
        }
      } finally {
        if (active) timer = window.setTimeout(() => void poll(), 900)
      }
    }
    void poll()
    return () => { active = false; window.clearTimeout(timer) }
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
    setStarting(true)
    try { setTask(await api.updateDependency(request)) }
    catch (failure) { setError(errorText(failure)) }
    finally { setStarting(false) }
  }

  return <>
    <div className="page-heading">
      <div><h1>依赖更新</h1><p>查看博客使用的依赖和版本。自动更新后会运行本机 Hugo 构建。</p></div>
      <button className="primary" disabled={blocked} onClick={() => void check()}>
        <RefreshCw size={17} aria-hidden="true" />{checking ? '正在检查…' : '检查上游版本'}
      </button>
    </div>
    {loading && <p className="muted" role="status">正在读取本地依赖…</p>}
    {rows.length > 0 && <p className="dependency-summary muted" role="status">
      {rows.length} 项依赖{updates > 0 && ` · ${updates} 项可更新`}{manual > 0 && ` · ${manual} 项需手动更新`}
      {failed > 0 && ` · ${failed} 项读取或检查失败`}
    </p>}
    {error && <p className="dependency-error" role="alert">{error}</p>}
    {task && <section className="panel dependency-task" aria-label="更新任务">
      <p role="status">{task.kind === 'sync' ? '同步主题与模块' :
        `${rows.find(row => row.id === task.id)?.name ?? task.id} ${task.target}`} · {
        task.phase === 'running' ? '正在更新和验证…' : task.phase === 'finished' ? '更新完成，Hugo 构建通过' : '更新失败，请查看任务输出'
      }</p>
      {task.log.trim() && <OutputDetails title="任务输出"><pre>{task.log.trim()}</pre></OutputDetails>}
    </section>}
    {groups.map(group => <section className="panel dependency-group" key={group} aria-label={group}>
      <div className="panel-heading">
        <h2>{group}</h2>
        {group === '主题与模块' && <button className="secondary small" disabled={blocked}
          onClick={() => setConfirmation({ kind: 'sync' })}>同步主题与模块</button>}
      </div>
      {rows.filter(row => row.group === group).map(row => <div
        className={row.method === 'service' ? 'dependency-row dependency-service' : 'dependency-row'} key={row.id}>
        <div className="dependency-name">
          <strong>{row.name}</strong>
          <span className="muted">{methods[row.method]}{row.usage && ` · ${row.usage}`}</span>
          {row.path && <code className="dependency-path muted">{row.path}</code>}
          {row.error && <span className="dependency-error">{row.error}</span>}
          {row.note && <span className="muted">{row.note}</span>}
        </div>
        {row.method !== 'service' && <div className="dependency-version"><span className="muted">当前</span><span>{row.current ?? '—'}</span></div>}
        {row.method !== 'service' && <div className="dependency-version"><span className="muted">上游</span><span>{row.latest ?? '—'}</span></div>}
        <div className="dependency-actions">
          <span className={row.status === 'update' ? 'pill' : row.status === 'manual-update' ? 'pill amber' : 'muted'}>
            {statuses[row.status]}
          </span>
          {row.current && row.target && <button className="secondary small" disabled={blocked}
            onClick={() => void update({ kind: 'version', id: row.id, current: row.current!, target: row.target! })}>
            <Download size={14} aria-hidden="true" />更新至 {row.target}
          </button>}
          {row.current && row.crossTarget && <button className="secondary small" disabled={blocked}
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
        <button className="primary" disabled={blocked} onClick={() => void update(confirmation)}>确认更新</button>
      </div>
    </Modal>}
  </>
}
