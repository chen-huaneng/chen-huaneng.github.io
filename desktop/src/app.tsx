import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowRight, ArrowUpRight, Camera, CheckCircle2, ChevronRight, CircleAlert, Copy, Download, FilePenLine, GitBranch, Images, LayoutDashboard, Minus, Monitor, Moon, NotebookPen, PanelLeftClose, PanelLeftOpen, Play, Plus, RefreshCw, Search, Square, Sun, Trash2, X } from 'lucide-react'
import type { Appearance, GitState, HugoScan, Photo, Post, Preview, Studio, StudioUpdate } from './shared'
import { PhotosView, PostsView, GitView } from './views'
import { photoAsset, Empty, errorText, Modal, OutputDetails, Picture } from './ui'
import './style.css'

declare global { interface Window { studio: Studio } }

const api = window.studio
const windowOverlay = (navigator as Navigator & { windowControlsOverlay?: { visible: boolean } }).windowControlsOverlay
const sections = {
  home: { label: '概览', icon: LayoutDashboard }, posts: { label: '文章', icon: NotebookPen },
  photos: { label: '时光胶囊', icon: Images }, git: { label: 'Git 与发布', icon: GitBranch },
}
type Page = keyof typeof sections
const appearances = {
  light: { label: '浅色', icon: Sun },
  dark: { label: '深色', icon: Moon },
  system: { label: '跟随系统', icon: Monitor },
}
const appearanceOptions: Appearance[] = ['light', 'dark', 'system']
const appearanceKey = 'blog-studio.appearance'

function savedAppearance(): Appearance {
  try {
    const saved = localStorage.getItem(appearanceKey)
    if (saved === 'light' || saved === 'dark') return saved
  } catch { /* Storage may be unavailable. */ }
  return 'system'
}

function moveTitleSpotlight(event: PointerEvent<HTMLHeadingElement>) {
  if (event.pointerType === 'touch') return
  const title = event.currentTarget
  const bounds = title.getBoundingClientRect()
  title.style.setProperty('--spotlight-x', `${event.clientX - bounds.left}px`)
  title.style.setProperty('--spotlight-y', `${event.clientY - bounds.top}px`)
  title.dataset.spotlight = 'visible'
}

function hideTitleSpotlight(event: PointerEvent<HTMLHeadingElement>) {
  delete event.currentTarget.dataset.spotlight
}

function artifactSize(bytes: number) {
  return bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(2)} GiB` : `${(bytes / 1024 ** 2).toFixed(1)} MiB`
}

function App() {
  const [page, setPage] = useState<Page>('home')
  const [appearance, setAppearance] = useState(savedAppearance)
  const [scrolled, setScrolled] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const sidebarToggle = useRef<HTMLButtonElement>(null)
  const contentScroll = useRef<HTMLElement>(null)
  const [creatingPost, setCreatingPost] = useState(false)
  const [info, setInfo] = useState<{ root: string; typora: boolean }>()
  const [posts, setPosts] = useState<Post[]>([])
  const [photos, setPhotos] = useState<Photo[]>([])
  const [git, setGit] = useState<GitState>()
  const [preview, setPreview] = useState<Preview>({ phase: 'stopped', log: '' })
  const [previewOpen, showPreview] = useState(false)
  const [cleanupOpen, showCleanup] = useState(false)
  const [cleanupBusy, setCleanupBusy] = useState(false)
  const [scan, setScan] = useState<HugoScan>()
  const [cleanupResult, setCleanupResult] = useState('')
  const [updateOpen, showUpdate] = useState(false)
  const [updateBusy, setUpdateBusy] = useState(false)
  const [update, setUpdate] = useState<StudioUpdate>()
  const [updateError, setUpdateError] = useState('')
  const [booting, setBooting] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [notice, setNotice] = useState<{ message: string; error: boolean } | null>(null)

  useLayoutEffect(() => {
    document.documentElement.dataset.appearance = appearance
    void api.setAppearance(appearance).catch(error => console.error('无法同步窗口外观', error))
  }, [appearance])
  function changeAppearance(next: Appearance) {
    setAppearance(next)
    try { localStorage.setItem(appearanceKey, next) }
    catch { /* Keep the active appearance for this session. */ }
  }

  const notify = (message: string, error = false) => setNotice({ message, error })
  async function run(action: () => Promise<unknown>, success?: string) {
    try { await action(); if (success) notify(success) }
    catch (failure) { notify(errorText(failure), true) }
  }
  const reloadPosts = async () => setPosts(await api.posts())
  const reloadPhotos = async () => setPhotos(await api.photos())
  const reloadGit = async () => setGit(await api.git())
  async function refresh() {
    setRefreshing(true)
    const results = await Promise.allSettled([
      api.info().then(setInfo), reloadPosts(), reloadPhotos(), reloadGit(),
    ])
    const errors = results.filter(result => result.status === 'rejected').map(result => errorText(result.reason))
    if (errors.length) notify(errors.join('\n'), true)
    setBooting(false)
    setRefreshing(false)
  }

  useEffect(() => { void refresh() }, [])
  useEffect(() => {
    function poll() {
      void api.preview().then(setPreview).catch(() => undefined)
    }
    poll()
    const timer = window.setInterval(poll, 800)
    return () => window.clearInterval(timer)
  }, [])
  useEffect(() => {
    if (!notice || notice.error) return
    const timer = window.setTimeout(() => setNotice(null), 6500)
    return () => window.clearTimeout(timer)
  }, [notice])

  function navigate(next: Page) {
    if (next === page) return
    setCreatingPost(false)
    setPage(next)
    contentScroll.current?.scrollTo(0, 0)
    setScrolled(false)
    if (next === 'posts') void run(reloadPosts)
    if (next === 'photos') void run(reloadPhotos)
    if (next === 'git') void run(reloadGit)
  }

  function newPost() {
    navigate('posts')
    setCreatingPost(true)
  }

  function focusSearch() {
    const field = document.querySelector<HTMLInputElement>('main input[type="search"]')
    field?.focus()
    field?.select()
  }

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || !(event.ctrlKey || event.metaKey) ||
          event.altKey || event.shiftKey || document.querySelector('dialog[open]')) return
      if (event.repeat) return
      const key = event.key.toLowerCase()
      const newItem = document.querySelector<HTMLButtonElement>('main [data-new-item]:enabled')
      if ((event.target as HTMLElement | null)?.matches('input, textarea, select, [contenteditable]') && key === 'b') return
      if (key === 'b') {
        if (document.activeElement?.closest('.sidebar')) sidebarToggle.current?.focus()
        setSidebarOpen(open => !open)
      }
      else if (key === 'f' && document.querySelector('main input[type="search"]')) focusSearch()
      else if (key === 'n' && page === 'home') newPost()
      else if (key === 'n' && newItem) newItem.click()
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [page])

  async function openPreview(route = '/') {
    showPreview(true)
    if (preview.phase === 'starting') return
    await run(async () => {
      const state = preview.phase === 'running' ? preview : await api.startPreview()
      setPreview(state)
      if (state.phase === 'running') await api.openPreview(route)
    })
  }

  async function scanArtifacts() {
    showCleanup(true)
    setScan(undefined)
    setCleanupResult('')
    setCleanupBusy(true)
    try { setScan(await api.scanHugoArtifacts()) }
    catch (error) { setCleanupResult(errorText(error)) }
    finally { setCleanupBusy(false) }
  }

  async function cleanArtifacts() {
    setCleanupBusy(true)
    try {
      const result = await api.cleanHugoArtifacts()
      setScan(undefined)
      setCleanupResult(`已删除 ${result.removed} 个临时构建目录，文件逻辑大小 ${artifactSize(result.bytes)}。${result.errors.length ? '\n以下目录未完成清理：\n' + result.errors.join('\n') : ''}`)
    } catch (error) { setCleanupResult(errorText(error)) }
    finally { setCleanupBusy(false) }
  }

  async function checkUpdate() {
    showUpdate(true)
    setUpdateBusy(true)
    setUpdate(undefined)
    setUpdateError('')
    try { setUpdate(await api.checkStudioUpdate()) }
    catch (error) { setUpdateError(errorText(error)) }
    finally { setUpdateBusy(false) }
  }

  async function applyUpdate() {
    setUpdateBusy(true)
    setUpdateError('')
    try { await api.applyStudioUpdate() }
    catch (error) { setUpdateError(errorText(error)); setUpdateBusy(false) }
  }

  const sidebarLink = (key: Page) => {
    const { icon: Icon, label } = sections[key]
    const count = key === 'posts' ? posts.length : null
    return <button className={`side-link${page === key ? ' active' : ''}`} aria-current={page === key ? 'page' : undefined} key={key} onClick={() => navigate(key)}><span className="nav-icon"><Icon size={17} aria-hidden="true" /></span><span>{label}</span>{count != null && <small>{count}</small>}</button>
  }

  return <div className={`workspace${sidebarOpen ? '' : ' sidebar-hidden'}${windowOverlay?.visible ? ' window-overlay' : ''}`}>
    <aside className="sidebar" id="studio-sidebar" hidden={!sidebarOpen}>
      <div className="sidebar-header"><button className="brand" onClick={() => navigate('home')}><img className="brand-mark" src="./studio-icon.png" alt="" /><strong>Blog Studio</strong></button></div>
      <div className="sidebar-content">
        <nav aria-label="工作区"><div className="nav-heading">工作区</div>{sidebarLink('home')}{sidebarLink('posts')}{sidebarLink('photos')}<div className="nav-heading">站点</div>{sidebarLink('git')}</nav>
      </div>
      <div className="sidebar-bottom"><span className="branch-icon"><GitBranch size={16} /></span><div><strong>Blog</strong><small title={info?.root}>{git?.branch || '本地工作区'}</small></div></div>
    </aside>
    <div className="right">
      <header className={scrolled ? 'topbar is-scrolled' : 'topbar'}>
        <div className="top-actions">
          <button ref={sidebarToggle} className="icon-button" aria-label={sidebarOpen ? '隐藏侧边栏' : '显示侧边栏'} title={sidebarOpen ? '隐藏侧边栏' : '显示侧边栏'} aria-expanded={sidebarOpen} aria-controls="studio-sidebar" aria-keyshortcuts="Control+B Meta+B" onClick={() => setSidebarOpen(open => !open)}>{sidebarOpen ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}</button>
          <span className="toolbar-title">{sections[page].label}</span>
        </div>
        <div className="top-actions">
          {page !== 'home' && page !== 'git' && <button className="icon-button" aria-label="搜索当前页面" title="搜索当前页面" aria-keyshortcuts="Control+F Meta+F" onClick={focusSearch}><Search size={18} /></button>}
          <button className="icon-button" aria-label={refreshing ? '正在刷新工作区' : '刷新工作区'} title="刷新工作区" disabled={refreshing} onClick={() => void refresh()}><RefreshCw className={refreshing ? 'spinning' : undefined} size={17} /></button>
          <div className="appearance-control" role="group" aria-label="外观">
            {appearanceOptions.map(option => {
              const { label, icon: Icon } = appearances[option]
              return <button type="button" key={option} aria-label={label} title={label} aria-pressed={appearance === option} onClick={() => changeAppearance(option)}><Icon size={15} aria-hidden="true" /></button>
            })}
          </div>
          <button className="icon-button" title="清理 Hugo 临时构建产物" aria-label="清理 Hugo 临时构建产物" onClick={() => void scanArtifacts()}><Trash2 size={17} /></button>
          <button className="secondary small update-button" title="检查应用更新" aria-label="检查应用更新" disabled={updateBusy} onClick={() => void checkUpdate()}><Download size={15} /><span>检查更新</span></button>
          <button className="secondary small preview-button" onClick={() => preview.phase === 'stopped' ? void openPreview() : showPreview(true)}>{preview.phase === 'running' ? <span className="online" /> : <Play size={14} />}{preview.phase === 'running' ? '预览运行中' : preview.phase === 'starting' ? '正在启动预览' : '本地预览'}</button>
          <div className="window-buttons" role="group" aria-label="窗口操作">
            <button type="button" aria-label="最小化窗口" title="最小化" onClick={() => void run(() => api.windowAction('minimize'))}><Minus size={15} /></button>
            <button type="button" aria-label="最大化或还原窗口" title="最大化或还原" onClick={() => void run(() => api.windowAction('toggleMaximize'))}><Square size={13} /><Copy size={13} className="restore-window-icon" /></button>
            <button type="button" className="close-window" aria-label="关闭窗口" title="关闭" onClick={() => void run(() => api.windowAction('close'))}><X size={17} /></button>
          </div>
        </div>
      </header>
      <main className="content-scroll" ref={contentScroll} tabIndex={0} aria-label={sections[page].label} onScroll={event => setScrolled(event.currentTarget.scrollTop > 0)}>
        <div className={page === 'home' ? 'main overview' : 'main'} key={page}>
        {page === 'home' && <>
          <section className="writing-card">
            <div className="writing-copy">
              <h1 className="writing-title" onPointerEnter={moveTitleSpotlight} onPointerMove={moveTitleSpotlight}
                onPointerLeave={hideTitleSpotlight} onPointerCancel={hideTitleSpotlight}>
                <span>博客工作台</span>
              </h1>
              <p>写文章、管理照片、预览博客。</p>
              <button onClick={newPost} className="primary" aria-keyshortcuts="Control+N Meta+N"><Plus size={17} /> 新建文章</button>
            </div>
          </section>
          <button className="stat-card" onClick={() => navigate('photos')}>
            <span className="stat-icon">{photos.length > 0 ? <Picture src={photoAsset(photos[0].name)} eager /> : <Camera size={19} />}</span>
            <span className="stat-text"><strong>时光胶囊</strong><span>{booting ? '正在读取' : `${photos.length} 张图片`}</span></span><ChevronRight className="stat-arrow" size={15} />
          </button>
          <div className="home-bottom">
            <section className="panel recent"><div className="panel-heading"><h2>最近文章</h2><button className="text-button" onClick={() => navigate('posts')}>查看全部 <ArrowRight size={15} /></button></div>
              {posts.slice(0, 4).map(post => <button className="recent-row" key={post.path} onClick={() => navigate('posts')}><span className="article-icon"><FilePenLine size={17} /></span><strong>{post.title}</strong><span>{post.date}</span></button>)}
              {posts.length === 0 && <Empty>{booting ? '正在读取文章。' : '暂无文章。'}</Empty>}
            </section>
            <section className="panel site-card"><div className="panel-heading"><h2>发布状态</h2><span className="pill"><GitBranch size={14} /> {git?.branch || '—'}</span></div>
              <dl><div><dt>待提交文件</dt><dd>{git?.changes.length ?? '—'}</dd></div><div><dt>待推送提交</dt><dd>{git?.ahead ?? '—'}</dd></div></dl>
              <button className="secondary" onClick={() => navigate('git')}>查看 Git 与发布 <ChevronRight size={16} /></button>
            </section>
          </div>
        </>}
        {page === 'posts' && <PostsView api={api} posts={posts} reload={async () => { await Promise.all([reloadPosts(), reloadGit()]) }} run={run} openPreview={route => void openPreview(route)} typora={info?.typora ?? false} creating={creatingPost} setCreating={setCreatingPost} />}
        {page === 'photos' && <PhotosView api={api} photos={photos} reload={async () => { await Promise.all([reloadPhotos(), reloadGit()]) }} notify={notify} />}
        {page === 'git' && <GitView api={api} git={git} reload={reloadGit} reloadWorkspace={refresh} />}
        </div>
      </main>
    </div>
    {previewOpen && <Modal title="本地预览" wide close={() => showPreview(false)}>
      <p className="modal-copy">{{ stopped: '预览已停止', starting: 'Hugo 正在构建站点…', running: preview.url, failed: 'Hugo 启动失败，请查看日志。' }[preview.phase]}</p>
      {preview.log && <div className="script-output"><OutputDetails title="Hugo 构建日志"><pre className="output">{preview.log}</pre></OutputDetails></div>}
      <footer className="dialog-actions">
        {(preview.phase === 'running' || preview.phase === 'starting') && <button className="secondary left" onClick={() => void run(async () => setPreview(await api.stopPreview()))}><Square size={15} /> 停止预览</button>}
        {preview.phase === 'running' ? <button className="primary" onClick={() => void run(() => api.openPreview())}>在浏览器打开 <ArrowUpRight size={16} /></button> : <button className="primary" disabled={preview.phase === 'starting'} onClick={() => void openPreview()}><Play size={16} /> 启动预览</button>}
      </footer>
    </Modal>}
    {cleanupOpen && <Modal title="清理 Hugo 临时构建产物" wide busy={cleanupBusy} close={() => showCleanup(false)}>
      <p className="modal-copy">仅清理系统 TEMP 内超过 7 天、确认属于本博客的完整静态构建副本。不清理博客仓库、共享缓存、测试源数据或近期构建。请先停止所有外部 Hugo 预览和测试。</p>
      {cleanupBusy && <p className="modal-copy"><RefreshCw size={14} className="spinning" /> 正在处理，请稍候…</p>}
      {scan && <div className="artifact-list">
        <p className="artifact-root">{scan.root}</p>
        <strong>{scan.candidates.length} 个可清理目录 · {artifactSize(scan.candidates.reduce((sum, item) => sum + item.bytes, 0))}</strong>
        <p className="artifact-root">近期构建保留 {scan.recent} 个，其他未通过核验的目录保留 {scan.skipped} 个。</p>
        {scan.candidates.map(item => <div key={item.path} className="artifact-row"><div><strong>{item.name}</strong><small title={item.path}>{item.path}</small><small>{new Date(item.latest).toLocaleString('zh-CN')}</small></div><span>{artifactSize(item.bytes)}</span></div>)}
        {!scan.candidates.length && <Empty>没有符合清理条件的目录。</Empty>}
      </div>}
      {cleanupResult && <div className="script-output"><pre className="output">{cleanupResult}</pre></div>}
      <footer className="dialog-actions">
        <button className="secondary" disabled={cleanupBusy} onClick={() => void scanArtifacts()}><RefreshCw size={15} /> 重新扫描</button>
        <button className="danger" disabled={cleanupBusy || !scan?.candidates.length || preview.phase === 'running' || preview.phase === 'starting'} onClick={() => void cleanArtifacts()}><Trash2 size={15} /> 永久清理 {scan?.candidates.length || 0} 个目录</button>
      </footer>
    </Modal>}
    {updateOpen && <Modal title="检查应用更新" wide busy={updateBusy} close={() => showUpdate(false)}>
      <p className="modal-copy">检查本地博客管理器的源码和构建配置。如果有变化，将自动重新打包，不会修改博客内容或拉取远程 Git 更新。</p>
      {updateBusy && <p className="modal-copy"><RefreshCw size={15} className="spinning" /> 正在处理，请勿关闭应用…</p>}
      {update && <div className="artifact-list">
        <strong>{update.message}</strong>
        <p className="artifact-root">版本 {update.version}{update.builtAt ? ' · ' + new Date(update.builtAt).toLocaleString('zh-CN') : ''}</p>
        <p className="artifact-root">{update.executable}</p>
      </div>}
      {updateError && <div className="script-output"><pre className="output">{updateError}</pre></div>}
      <footer className="dialog-actions">
        <button className="secondary" disabled={updateBusy} onClick={() => void checkUpdate()}><RefreshCw size={15} /> 重新检查</button>
        {update?.state === 'ready' ? <button className="primary" disabled={updateBusy} onClick={() => void applyUpdate()}>重启并应用 <ArrowRight size={16} /></button> : <button className="primary" disabled={updateBusy} onClick={() => showUpdate(false)}>完成</button>}
      </footer>
    </Modal>}
    {notice && <div role={notice.error ? 'alert' : 'status'} className={`toast${notice.error ? ' toast-error' : ''}`}>{notice.error ? <CircleAlert size={19} /> : <CheckCircle2 size={19} />}<span>{notice.message}</span><button className="icon-button" aria-label="关闭提示" onClick={() => setNotice(null)}><X size={16} /></button></div>}
  </div>
}

createRoot(document.getElementById('root')!).render(<App />)
