import { useState, type FormEvent } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight, Download, ExternalLink, FileDiff, FilePenLine, FolderOpen, GitBranch, GitCommitHorizontal, History, Images, Pencil, Plus, RefreshCw, Trash2, Upload } from 'lucide-react'
import { canDiscard, canStage, defaultCommitMessage, isStaged, type GitChange, type GitCommit, type GitDiff, type GitState, type Photo, type Post } from './shared'
import { asset, Empty, errorText, Modal, OutputDetails, Picture, SearchField } from './ui'

type Api = Window['studio']
type Run = (action: () => Promise<unknown>, success?: string) => Promise<void>

export function PostsView({ api, posts, reload, run, openPreview, typora, creating, setCreating }: {
  api: Api; posts: Post[]; reload: () => Promise<void>; run: Run; openPreview: (path: string) => void; typora: boolean
  creating: boolean; setCreating: (value: boolean) => void
}) {
  const [query, search] = useState('')
  const [drafts, setDrafts] = useState(false)
  const filtered = posts.filter(post => (!drafts || post.draft) && `${post.title} ${post.path}`.toLowerCase().includes(query.trim().toLowerCase()))

  return <>
    <div className="page-heading"><div><h1>文章</h1><p>{posts.length} 篇文章 · {posts.filter(post => post.draft).length} 篇草稿</p></div><button className="primary" data-new-item aria-keyshortcuts="Control+N Meta+N" onClick={() => setCreating(true)}><Plus size={18} /> 新建文章</button></div>
    <div className="toolbar">
      <SearchField label="搜索文章" value={query} onChange={search} />
      <div className="segments" role="radiogroup" aria-label="筛选文章">
        <label><input name="post-filter" type="radio" checked={!drafts} onChange={() => setDrafts(false)} /><span>全部文章</span></label>
        <label><input name="post-filter" type="radio" checked={drafts} onChange={() => setDrafts(true)} /><span>仅看草稿</span></label>
      </div>
    </div>
    {!typora && <p className="inline-note">当前未检测到 Typora。安装并加入 PATH 后，重新打开 Blog Studio。</p>}
    <div className="records">
      {filtered.map(post => <div className="record article" key={post.path}>
        <div className="article-icon"><FilePenLine size={21} /></div>
        <div className="record-text"><strong>{post.title}</strong><span>{post.date || post.path}</span></div>
        <div className="record-actions">
          {post.draft !== null && <button className={`pill ${post.draft ? 'amber' : ''}`} title={post.draft ? '设为可发布' : '设为草稿'} onClick={() => void run(async () => { await api.setDraft(post.path, !post.draft); await reload() }, post.draft ? '已设为可发布' : '已设为草稿')}>{post.draft ? '草稿' : '可发布'}</button>}
          <button className="icon-button" title="预览文章" aria-label={`预览 ${post.title}`} disabled={!post.previewPath} onClick={() => openPreview(post.previewPath!)}><ArrowUpRight size={17} /></button>
          <button className="icon-button" title="在文件夹中显示" aria-label={`在文件夹中显示 ${post.title}`} onClick={() => void run(() => api.showPost(post.path))}><FolderOpen size={17} /></button>
          <button className="secondary small" disabled={!typora} onClick={() => void run(() => api.openPost(post.path))}><Pencil size={14} /> Typora</button>
        </div>
      </div>)}
      {!filtered.length && <Empty>暂无符合条件的文章。</Empty>}
    </div>
    {creating && <NewPost api={api} typora={typora} close={() => setCreating(false)} onCreated={post => {
      setCreating(false)
      return run(async () => { await reload(); if (typora) await api.openPost(post.path) }, '草稿已创建')
    }} />}
  </>
}

function NewPost({ api, typora, close, onCreated }: { api: Api; typora: boolean; close: () => void; onCreated: (post: Post) => Promise<void> }) {
  const [title, setTitle] = useState('')
  const [slug, setSlug] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const effectiveSlug = slug ?? title.trim().toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 100).replace(/-+$/, '')
  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try { await onCreated(await api.createPost(title, effectiveSlug)) }
    catch (failure) { setError(errorText(failure)) }
    finally { setBusy(false) }
  }
  return <Modal title="新建文章" close={close} busy={busy}>
    <form onSubmit={submit}>
      <div className="fields"><label className="full">标题<input data-initial-focus required value={title} onChange={event => setTitle(event.target.value)} placeholder="输入文章标题" /></label>
        <label className="full">目录名<input required maxLength={100} value={effectiveSlug} onChange={event => setSlug(event.target.value)} placeholder="article-title" /></label></div>
      {error && <p className="error" role="alert">{error}</p>}
      <footer className="dialog-actions"><button className="secondary" type="button" disabled={busy} onClick={close}>取消</button><button className="primary" disabled={busy}>{busy ? '正在创建…' : typora ? '创建草稿并打开 Typora' : '创建草稿'}</button></footer>
    </form>
  </Modal>
}

export function PhotosView({ api, photos, reload, notify }: { api: Api; photos: Photo[]; reload: () => Promise<void>; notify: (message: string, error?: boolean) => void }) {
  const [query, search] = useState('')
  const [selected, select] = useState<Photo | null>(null)
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [mode, setMode] = useState<'rename' | 'trash' | null>(null)
  const [busy, setBusy] = useState(false)
  const filtered = photos.filter(photo => photo.name.toLowerCase().includes(query.trim().toLowerCase()))
  const selectedIndex = selected ? filtered.findIndex(photo => photo.name === selected.name) : -1
  const previous = selectedIndex > 0 ? filtered[selectedIndex - 1] : undefined
  const next = selectedIndex >= 0 ? filtered[selectedIndex + 1] : undefined

  function viewPhoto(photo: Photo) {
    select(photo)
    setName(photo.name)
    setMode(null)
    setError('')
  }

  async function importPhotos() {
    setBusy(true)
    try {
      const result = await api.importPhotos()
      if (result.imported || result.skipped.length) {
        await reload()
        const imported = `已导入 ${result.imported} 张${result.skipped.length ? `，跳过 ${result.skipped.length} 张：${result.skipped.join('、')}` : ''}`
        if (result.footprintError) {
          notify(`${imported}。城市足迹同步失败：${result.footprintError}`, true)
        } else {
          notify(result.newDates === undefined ? imported : `${imported}，城市足迹新增 ${result.newDates} 条到访日期`)
        }
      }
    } catch (failure) { notify(errorText(failure), true) }
    finally { setBusy(false) }
  }

  async function update(event: FormEvent) {
    event.preventDefault()
    if (!selected || !mode) return
    setBusy(true)
    setError('')
    try {
      if (mode === 'rename') await api.renamePhoto(selected.name, name)
      else await api.trashPhoto(selected.name)
      await reload()
      select(null)
      notify(mode === 'rename' ? '图片已重命名' : '图片已移到回收站')
    } catch (failure) { setError(errorText(failure)) }
    finally { setBusy(false) }
  }

  return <>
    <div className="page-heading"><div><h1>时光胶囊</h1><p>{photos.length} 张图片</p></div><button className="primary" disabled={busy} onClick={() => void importPhotos()}><Upload size={17} /> 导入图片</button></div>
    <div className="toolbar"><SearchField label="搜索图片文件名" value={query} onChange={search} /></div>
    {filtered.length ? <div className="gallery">{filtered.map(photo => <button className="photo-tile" key={photo.name} onClick={() => viewPhoto(photo)}>
      <Picture src={asset('photos', photo.name)} label={photo.name} /><span title={photo.name}>{photo.name}</span>
    </button>)}</div> : <Empty><Images size={24} /> 暂无符合条件的图片。</Empty>}
    {selected && <Modal title="查看图片" wide busy={busy} close={() => select(null)} onKeyDown={event => {
      if (mode || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      const target = event.key === 'ArrowLeft' ? previous : event.key === 'ArrowRight' ? next : undefined
      if (target) { event.preventDefault(); viewPhoto(target) }
    }}>
      <div className="photo-preview"><Picture src={asset('photos', selected.name, true)} label={selected.name} eager /></div>
      <div className="photo-caption">
        <div className="photo-info" aria-live="polite"><strong>{selected.name}</strong><span>{(selected.size / (1024 * 1024)).toFixed(2)} MB</span></div>
        {!mode && filtered.length > 1 && <div className="photo-nav">
          <button className="icon-button" aria-disabled={!previous} aria-label="上一张" title="上一张（←）" onClick={() => previous && viewPhoto(previous)}><ChevronLeft size={18} /></button>
          <span>{selectedIndex + 1} / {filtered.length}</span>
          <button className="icon-button" aria-disabled={!next} aria-label="下一张" title="下一张（→）" onClick={() => next && viewPhoto(next)}><ChevronRight size={18} /></button>
        </div>}
      </div>
      <form onSubmit={update}>
        {mode === 'rename' && <div className="fields"><label className="full">新文件名<input autoFocus value={name} required onChange={event => setName(event.target.value)} /></label></div>}
        {mode === 'trash' && <p className="error">将这张图片移到回收站，并从时光胶囊移除？</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <footer className="dialog-actions">
          {mode ? <><button type="button" className="secondary" disabled={busy} onClick={() => { setMode(null); setError('') }}>取消</button><button className={mode === 'trash' ? 'danger' : 'primary'} disabled={busy}>{mode === 'trash' ? '确认移到回收站' : '保存文件名'}</button></> :
            <><button type="button" className="danger left" onClick={() => setMode('trash')}><Trash2 size={17} /> 移到回收站</button><button type="button" className="secondary" onClick={() => setMode('rename')}><Pencil size={16} /> 重命名</button></>}
        </footer>
      </form>
    </Modal>}
  </>
}

export function GitView({ api, git, reload, reloadWorkspace }: { api: Api; git?: GitState; reload: () => Promise<void>; reloadWorkspace: () => Promise<void> }) {
  const [selected, select] = useState<string[]>([])
  const [message, setMessage] = useState('')
  const [output, setOutput] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmPush, setConfirmPush] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState<GitChange[] | null>(null)
  const [history, setHistory] = useState<GitCommit[] | null>(null)
  const [diff, setDiff] = useState<{ file: string; changes: GitDiff } | null>(null)
  const changes = git?.changes ?? []
  const checked = changes.filter(change => selected.includes(change.path))
  const stageable = checked.filter(canStage)
  const discardable = checked.filter(canDiscard)
  const staged = checked.filter(isStaged)
  const stagedCount = changes.filter(isStaged).length
  const conflicts = changes.some(change => change.code === 'UU')
  const hasTrackedChanges = changes.some(change => change.code !== '??')
  const canPush = git?.branch === 'main' && git.remote

  async function perform(operation: () => Promise<string | void>) {
    setBusy(true)
    setError('')
    setOutput('')
    try { const result = await operation(); if (result) setOutput(result) }
    catch (failure) { setError(errorText(failure)) }
    finally { setBusy(false) }
  }

  async function updateGit(operation: () => Promise<string>, refresh = reload) {
    return perform(async () => {
      try {
        const result = await operation()
        await refresh()
        return result
      } catch (failure) {
        await refresh().catch(() => undefined)
        throw failure
      }
    })
  }

  function commit(staged: boolean) {
    void updateGit(async () => {
      const result = staged ? await api.commitStaged(message) : await api.commit(checked.map(change => change.path), message)
      select([]); setMessage('')
      return result
    })
  }

  return <>
    <div className="page-heading"><div><h1>Git 与发布</h1><p>提交博客改动，通过 GitHub Pages 发布。</p></div><button className="primary" disabled={!canPush || busy} onClick={() => setConfirmPush(true)}><Upload size={17} /> 推送并发布</button></div>
    <div className="git-summary">
      <div className="panel"><span className="muted"><GitBranch size={16} /> 当前分支</span><strong>{git?.branch || '—'}</strong><span className="muted">{git?.tracking || '未设置跟踪分支'}</span></div>
      <div className="panel"><span className="muted">待推送提交</span><strong>{git?.ahead ?? '—'}</strong><span className="muted">落后远程 {git?.behind ?? 0} 个提交</span></div>
      <div className="panel git-links"><button className="secondary" onClick={() => void perform(() => api.openSite('actions'))}>部署记录 <ExternalLink size={15} /></button><button className="secondary" onClick={() => void perform(() => api.openSite('live'))}>打开博客 <ExternalLink size={15} /></button></div>
    </div>
    <div className="git-toolbar" aria-label="仓库操作">
      <button className="secondary" disabled={!git?.remote || busy} onClick={() => void updateGit(api.gitFetch)}><RefreshCw size={16} /> 获取远程更新</button>
      <button className="secondary" disabled={!git?.tracking || hasTrackedChanges || busy} title={hasTrackedChanges ? '处理已跟踪文件的改动后可拉取' : git?.tracking ? `从 ${git.tracking} 快进拉取` : '当前分支未设置跟踪分支'} onClick={() => void updateGit(api.gitPull, reloadWorkspace)}><Download size={16} /> 拉取（仅快进）</button>
      <button className="secondary" disabled={!git || busy} onClick={() => void perform(async () => setHistory(await api.gitHistory()))}><History size={16} /> 提交历史</button>
      {busy && <span role="status">Git 操作进行中…</span>}
    </div>
    <div className="panel git-files">
      <div className="panel-heading"><h2>工作区改动</h2><button className="secondary small" disabled={busy} onClick={() => void perform(reload)}>刷新状态</button></div>
      {changes.length > 0 ? <>
        <div className="git-toolbar git-selection">
          <button className="secondary small" disabled={!stageable.length || busy} onClick={() => void updateGit(() => api.gitStage(stageable.map(change => change.path), true))}>暂存所选{stageable.length > 0 && `（${stageable.length}）`}</button>
          <button className="secondary small" disabled={!staged.length || busy} onClick={() => void updateGit(() => api.gitStage(staged.map(change => change.path), false))}>取消暂存{staged.length > 0 && `（${staged.length}）`}</button>
          <button className="danger small" disabled={!discardable.length || busy} title="丢弃选中文件的未暂存改动" onClick={() => setConfirmDiscard(discardable)}><Trash2 size={15} /> 丢弃修改{discardable.length > 0 && `（${discardable.length}）`}</button>
          <span>已暂存 {stagedCount} 个文件</span>
        </div>
        <label className="file-row select-all"><input type="checkbox" disabled={busy} checked={checked.length === changes.length} onChange={event => select(event.target.checked ? changes.map(change => change.path) : [])} />选择全部 <span>{checked.length} / {changes.length}</span></label>
        <div className="file-list">{changes.map(change => <div className="file-row" key={change.path}>
          <label>
            <input type="checkbox" disabled={busy} checked={selected.includes(change.path)} onChange={event => select(event.target.checked ? [...checked.map(file => file.path), change.path] : selected.filter(file => file !== change.path))} />
            <span className="file-path">{change.path}</span>
          </label>
          <code title={change.code === 'UU' ? '合并冲突' : change.code === '??' ? '未跟踪' : '左列表示暂存区，右列表示工作区'}>{change.code}</code>
          <button className="icon-button" type="button" aria-label={`查看 ${change.path} 的差异`} title="查看差异" disabled={busy} onClick={() => void perform(async () => setDiff({ file: change.path, changes: await api.gitDiff(change.path) }))}><FileDiff size={16} /></button>
        </div>)}</div>
      </> : <Empty>{git ? '工作区没有待提交的改动。' : '正在读取 Git 状态。'}</Empty>}
      <form className="commit-form" onSubmit={event => {
        event.preventDefault()
        if (checked.length && !busy && !conflicts) commit(false)
      }}>
        <input aria-label="提交说明（留空使用默认格式）" placeholder={defaultCommitMessage()} value={message} disabled={busy} onChange={event => setMessage(event.target.value)} />
        <button className="secondary" disabled={!checked.length || busy || conflicts} title="提交所选文件在工作区中的当前版本"><GitCommitHorizontal size={18} /> 提交所选文件</button>
        <button type="button" className="secondary" disabled={!stagedCount || busy || conflicts} title="提交暂存区中的全部改动" onClick={() => commit(true)}>提交暂存区</button>
      </form>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    {output && <div className="git-output"><OutputDetails title="Git 操作输出"><pre className="output">{output}</pre></OutputDetails></div>}
    {history && <Modal title="当前分支的最近 25 条提交" close={() => setHistory(null)} wide>
      {history.length ? <ol className="git-history">{history.map(entry => <li key={entry.hash}>
        <strong>{entry.subject || '（无提交说明）'}</strong><span><code>{entry.hash}</code> · {entry.author} · {entry.date}</span>
      </li>)}</ol> : <Empty>当前分支还没有提交。</Empty>}
    </Modal>}
    {diff && <Modal title="文件差异" close={() => setDiff(null)} wide>
      <div className="git-diff">
        <p className="git-diff-path">{diff.file}</p>
        {diff.changes.staged && <section><h3>已暂存</h3><DiffPatch patch={diff.changes.staged} /></section>}
        {diff.changes.unstaged && <section><h3>未暂存</h3><DiffPatch patch={diff.changes.unstaged} /></section>}
        {!diff.changes.staged && !diff.changes.unstaged && <Empty>该文件暂无可显示的差异。</Empty>}
      </div>
    </Modal>}
    {confirmDiscard && <Modal title="丢弃工作区修改" close={() => setConfirmDiscard(null)}>
      {confirmDiscard.some(change => change.code[1] !== '?') && <p className="modal-copy">所选已跟踪文件将恢复为 Git 暂存区中的版本，未暂存的修改将丢弃。</p>}
      {confirmDiscard.some(change => change.code[1] === '?') && <p className="modal-copy">所选未跟踪文件将移到回收站。</p>}
      <ul className="git-discard-files">{confirmDiscard.map(change => <li key={change.path}>{change.path}</li>)}</ul>
      <footer className="dialog-actions">
        <button className="secondary" data-initial-focus onClick={() => setConfirmDiscard(null)}>取消</button>
        <button className="danger" onClick={() => {
          setConfirmDiscard(null)
          void updateGit(() => api.gitDiscard(confirmDiscard), reloadWorkspace)
        }}>确认丢弃</button>
      </footer>
    </Modal>}
    {confirmPush && <Modal title="推送到 origin/main" close={() => setConfirmPush(false)}>
      <p className="modal-copy">已提交的改动会推送到 GitHub，随后由现有工作流构建并发布网站。</p>
      <footer className="dialog-actions"><button className="secondary" data-initial-focus onClick={() => setConfirmPush(false)}>取消</button><button className="primary" onClick={() => {
        setConfirmPush(false)
        void perform(async () => { const result = await api.push(); await reload(); return `${result}\n\n推送命令已完成，可打开部署记录查看发布结果。` })
      }}>确认推送</button></footer>
    </Modal>}
  </>
}

function DiffPatch({ patch }: { patch: string }) {
  return <pre className="output diff-patch">{patch.replace(/\r?\n$/, '').split(/\r?\n/).map((line, index) => {
    const added = line.startsWith('+') && !line.startsWith('+++ ')
    const removed = line.startsWith('-') && !line.startsWith('--- ')
    return <span className={added ? 'diff-added' : removed ? 'diff-removed' : undefined} key={index}>{line}</span>
  })}</pre>
}
