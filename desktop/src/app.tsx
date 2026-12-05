import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowDownRight, ArrowRight, ArrowUpRight, BookOpen, Camera, Clapperboard, FilePenLine, Gamepad2, GitBranch, LayoutGrid, Play, RefreshCw, Square, X } from 'lucide-react'
import { collectionNames, RecordsView } from './collections'
import { collections, type Collection, type GitState, type Photo, type Post, type Preview, type RecordSnapshot, type ScriptKind, type ScriptRequest, type ScriptTasks, type Studio } from './shared'
import { ScriptDialog } from './script-dialog'
import { PhotosView, PostsView, GitView } from './views'
import { asset, Empty, errorText, Modal, Picture } from './ui'
import './style.css'

declare global { interface Window { studio: Studio } }

const api = window.studio
const sections = {
  home: { label: '概览', icon: LayoutGrid }, posts: { label: '文章', icon: FilePenLine },
  books: { label: '书架', icon: BookOpen }, movies: { label: '影视', icon: Clapperboard }, games: { label: '游戏', icon: Gamepad2 },
  photos: { label: '时光胶囊', icon: Camera }, git: { label: 'Git 与发布', icon: GitBranch },
}
type Page = keyof typeof sections
const mediaNames: Collection[] = ['books', 'movies', 'games']
const tones = { books: 'sage', movies: 'lilac', games: 'clay' }

function App() {
  const [page, setPage] = useState<Page>('home')
  const [info, setInfo] = useState<{ root: string; typora: boolean }>()
  const [library, setLibrary] = useState<Partial<Record<Collection, RecordSnapshot>>>({})
  const [posts, setPosts] = useState<Post[]>([])
  const [photos, setPhotos] = useState<Photo[]>([])
  const [git, setGit] = useState<GitState>()
  const [preview, setPreview] = useState<Preview>({ phase: 'stopped', log: '' })
  const [previewOpen, showPreview] = useState(false)
  const [scriptOpen, showScript] = useState<ScriptKind | null>(null)
  const [scriptTasks, setScriptTasks] = useState<ScriptTasks>({})
  const handledScripts = useRef<Partial<Record<ScriptKind, number>>>({})
  const [booting, setBooting] = useState(true)
  const [notice, setNotice] = useState<{ message: string; error: boolean } | null>(null)

  const notify = (message: string, error = false) => setNotice({ message, error })
  async function run(action: () => Promise<unknown>, success?: string) {
    try { await action(); if (success) notify(success) }
    catch (failure) { notify(errorText(failure), true) }
  }
  const reloadPosts = async () => setPosts(await api.posts())
  const reloadPhotos = async () => setPhotos(await api.photos())
  const reloadGit = async () => setGit(await api.git())
  const reloadRecords = async (collection: Collection) => {
    const snapshot = await api.records(collection)
    setLibrary(current => ({ ...current, [collection]: snapshot }))
  }
  async function refresh() {
    const results = await Promise.allSettled([
      api.info().then(setInfo), reloadPosts(), reloadPhotos(), reloadGit(), ...collections.map(reloadRecords),
    ])
    const errors = results.filter(result => result.status === 'rejected').map(result => errorText(result.reason))
    if (errors.length) notify(errors.join('\n'), true)
    setBooting(false)
  }

  useEffect(() => { void refresh() }, [])
  useEffect(() => {
    function poll() {
      void api.preview().then(setPreview).catch(() => undefined)
      void api.scriptTasks().then(setScriptTasks).catch(() => undefined)
    }
    poll()
    const timer = window.setInterval(poll, 800)
    return () => window.clearInterval(timer)
  }, [])
  useEffect(() => {
    const task = scriptTasks.games
    if (!task || task.phase === 'running' || handledScripts.current.games === task.id) return
    handledScripts.current.games = task.id
    void run(async () => { await Promise.all([reloadRecords('games'), reloadGit()]) })
    if (task.phase === 'failed') notify('Steam 任务有未完成的操作，请查看任务输出。', true)
    else notify('Steam 图片任务完成')
  }, [scriptTasks])
  useEffect(() => {
    if (!notice || notice.error) return
    const timer = window.setTimeout(() => setNotice(null), 6500)
    return () => window.clearTimeout(timer)
  }, [notice])

  function navigate(next: Page) {
    setPage(next)
    if (next === 'posts') void run(reloadPosts)
    if (next === 'photos') void run(reloadPhotos)
    if (next === 'git') void run(reloadGit)
    if (next === 'books' || next === 'movies' || next === 'games') void run(() => reloadRecords(next))
  }

  async function startScript(request: ScriptRequest) {
    const task = await api.startScript(request)
    setScriptTasks(current => ({ ...current, [request.kind]: task }))
  }

  async function openPreview(route = '/') {
    showPreview(true)
    if (preview.phase === 'starting') return
    await run(async () => {
      const state = preview.phase === 'running' ? preview : await api.startPreview()
      setPreview(state)
      if (state.phase === 'running') await api.openPreview(route)
    })
  }

  const sidebarLink = (key: Page) => {
    const { icon: Icon, label } = sections[key]
    const count = key === 'posts' ? posts.length : key === 'books' || key === 'movies' || key === 'games' ? library[key]?.items.length : null
    return <button className={`side-link${page === key ? ' active' : ''}`} aria-current={page === key ? 'page' : undefined} key={key} onClick={() => navigate(key)}><Icon size={18} /> <span>{label}</span>{count != null && <small>{count}</small>}</button>
  }

  return <div className="workspace">
    <aside className="sidebar">
      <button className="brand" onClick={() => navigate('home')}><span className="brand-mark"><span /><span /><span /></span><span><strong>Blog Studio</strong><small>博客工作台</small></span></button>
      <nav aria-label="工作区">{sidebarLink('home')}{sidebarLink('posts')}<div className="nav-heading">内容管理</div>{mediaNames.map(sidebarLink)}{sidebarLink('photos')}<div className="nav-heading">站点</div>{sidebarLink('git')}</nav>
      <div className="sidebar-bottom"><span className="branch-icon"><GitBranch size={17} /></span><div><strong>Blog</strong><small title={info?.root}>{git?.branch || '本地工作区'}</small></div><span className="online" /></div>
    </aside>
    <div className="right">
      <header className="topbar"><span className="breadcrumb">工作区 <span>/</span> <strong>{sections[page].label}</strong></span>
        <div className="top-actions"><button className="icon-button" aria-label="刷新工作区" title="刷新工作区" onClick={() => void refresh()}><RefreshCw size={17} /></button>
          <button className="secondary small" onClick={() => preview.phase === 'stopped' ? void openPreview() : showPreview(true)}>{preview.phase === 'running' ? <span className="online" /> : <Play size={15} />}{preview.phase === 'running' ? '预览运行中' : '本地预览'}</button></div>
      </header>
      <main className="main" key={page}>
        {page === 'home' && <>
          <div className="page-heading home-heading"><div><h1>博客工作台</h1><p>管理文章、收藏与照片。</p></div><span className="today">{new Intl.DateTimeFormat('zh-CN', { dateStyle: 'long', timeZone: 'Asia/Shanghai' }).format()}</span></div>
          <section className="hero">
            <div className="hero-copy"><h2>开始写作</h2><p>新建 Hugo 草稿，在 Typora 里编辑。</p><button onClick={() => navigate('posts')} className="hero-button">打开文章 <ArrowRight size={17} /></button></div>
            {photos.length > 0 && <button className="hero-photo" onClick={() => navigate('photos')} aria-label="打开时光胶囊"><Picture src={asset('photos', photos[0].name, true)} eager /><span><Camera size={15} /> 时光胶囊 <ArrowUpRight size={15} /></span></button>}
          </section>
          <div className="section-heading"><h2>内容收藏</h2></div>
          <div className="stats">{mediaNames.map(key => {
            const Icon = sections[key].icon
            return <button className="stat-card" onClick={() => navigate(key)} key={key}><span className={`stat-icon ${tones[key]}`}><Icon size={22} /></span><span className="stat-text"><strong>{library[key]?.items.length ?? '—'}</strong><span>{collectionNames[key]}</span></span><ArrowUpRight className="stat-arrow" size={17} /></button>
          })}</div>
          <div className="home-bottom">
            <section className="panel recent"><div className="panel-heading"><h2>最近文章</h2><button className="text-button" onClick={() => navigate('posts')}>查看全部 <ArrowRight size={15} /></button></div>
              {posts.slice(0, 4).map(post => <button className="recent-row" key={post.path} onClick={() => navigate('posts')}><span className="article-icon"><FilePenLine size={17} /></span><strong>{post.title}</strong><span>{post.date}</span></button>)}
              {posts.length === 0 && <Empty>{booting ? '正在读取文章。' : '暂无文章。'}</Empty>}
            </section>
            <section className="panel site-card"><div className="panel-heading"><h2>发布状态</h2><span className="pill"><GitBranch size={14} /> {git?.branch || '—'}</span></div>
              <dl><div><dt>待提交文件</dt><dd>{git?.changes.length ?? '—'}</dd></div><div><dt>待推送提交</dt><dd>{git?.ahead ?? '—'}</dd></div></dl>
              <button className="secondary" onClick={() => navigate('git')}>查看 Git 与发布 <ArrowDownRight size={16} /></button>
            </section>
          </div>
        </>}
        {(page === 'books' || page === 'movies' || page === 'games') && <RecordsView api={api} collection={page} snapshot={library[page]}
          openScript={() => showScript('games')}
          scriptRunning={page === 'games' && scriptTasks.games?.phase === 'running'}
          assetVersion={page === 'games' && scriptTasks.games?.phase !== 'running' ? scriptTasks.games?.id : undefined}
          onUpdate={(snapshot, message) => {
            setLibrary(current => ({ ...current, [page]: snapshot })); notify(message); void run(reloadGit)
          }} />}
        {page === 'posts' && <PostsView api={api} posts={posts} reload={async () => { await Promise.all([reloadPosts(), reloadGit()]) }} run={run} openPreview={route => void openPreview(route)} typora={info?.typora ?? false} />}
        {page === 'photos' && <PhotosView api={api} photos={photos} reload={async () => { await Promise.all([reloadPhotos(), reloadGit()]) }} notify={notify} />}
        {page === 'git' && <GitView api={api} git={git} reload={reloadGit} />}
      </main>
    </div>
    {scriptOpen && <ScriptDialog key={scriptOpen} kind={scriptOpen} task={scriptTasks[scriptOpen]} start={startScript} close={() => showScript(null)} />}
    {previewOpen && <Modal title="本地预览" wide close={() => showPreview(false)}>
      <p className="modal-copy">{{ stopped: '预览已停止', starting: 'Hugo 正在构建站点…', running: preview.url, failed: 'Hugo 启动失败，请查看日志。' }[preview.phase]}</p>
      {preview.log && <pre className="output preview-log">{preview.log}</pre>}
      <footer className="dialog-actions">
        {(preview.phase === 'running' || preview.phase === 'starting') && <button className="secondary left" onClick={() => void run(async () => setPreview(await api.stopPreview()))}><Square size={15} /> 停止预览</button>}
        {preview.phase === 'running' ? <button className="primary" onClick={() => void run(() => api.openPreview())}>在浏览器打开 <ArrowUpRight size={16} /></button> : <button className="primary" disabled={preview.phase === 'starting'} onClick={() => void openPreview()}><Play size={16} /> 启动预览</button>}
      </footer>
    </Modal>}
    {notice && <div role={notice.error ? 'alert' : 'status'} className={`toast${notice.error ? ' toast-error' : ''}`}><span>{notice.message}</span><button className="icon-button" aria-label="关闭提示" onClick={() => setNotice(null)}><X size={16} /></button></div>}
  </div>
}

createRoot(document.getElementById('root')!).render(<App />)
