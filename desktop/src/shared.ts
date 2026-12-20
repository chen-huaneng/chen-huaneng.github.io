export type Photo = { name: string; size: number }
export type Post = { path: string; title: string; date: string; draft: boolean | null; previewPath?: string }
export type Preview = { phase: 'stopped' | 'starting' | 'running' | 'failed'; url?: string; log: string }
export type HugoArtifact = { name: string; path: string; bytes: number; latest: number }
export type HugoScan = { root: string; candidates: HugoArtifact[]; recent: number; skipped: number }
export type HugoCleanupResult = { removed: number; bytes: number; errors: string[] }
export type GitChange = { path: string; code: string; submodule?: boolean }
export type GitState = { branch: string; tracking: string; ahead: number; behind: number; remote: boolean; unborn: boolean; changes: GitChange[] }
export type GitDiff = { staged: string; unstaged: string }
export type GitCommit = { hash: string; date: string; author: string; subject: string }

export function isStaged({ code }: GitChange) {
  return code !== '??' && code !== 'UU' && code[0] !== '.'
}

export function canStage({ code }: GitChange) {
  return code !== 'UU' && code[1] !== '.'
}

export function canDiscard(change: GitChange) {
  return canStage(change) && !change.submodule && !change.path.endsWith('/')
}

const commitTime = new Intl.DateTimeFormat('en', {
  timeZone: 'Asia/Shanghai', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
})

export function defaultCommitMessage(date = new Date()) {
  const { year, month, day, hour, minute, second } = Object.fromEntries(commitTime.formatToParts(date).map(part => [part.type, part.value]))
  return `Auto commit at ${year}-${month}-${day} ${hour}:${minute}:${second}`
}
export type DependencyRow = {
  id: string
  name: string
  group: string
  source: string
  path?: string
  usage?: string
  method: 'local' | 'cdn' | 'go' | 'theme' | 'pin' | 'manual' | 'bundled' | 'workflow' | 'service'
  status: 'unchecked' | 'update' | 'manual-update' | 'current' | 'unavailable' | 'check-failed' | 'unknown' | 'bundled' | 'unversioned'
  current?: string
  latest?: string | null
  target?: string | null
  crossTarget?: string | null
  note?: string
  error?: string
}
export type DependencyUpdate =
  | { kind: 'sync' }
  | { kind: 'version'; id: string; current: string; target: string; allowMajor?: boolean }
export type DependencyTask = DependencyUpdate & { run: number; phase: 'running' | 'finished' | 'failed'; log: string }
export type Appearance = 'light' | 'dark' | 'system'
export type WindowAction = 'minimize' | 'toggleMaximize' | 'close'

export interface Studio {
  setAppearance(appearance: Appearance): Promise<void>
  windowAction(action: WindowAction): Promise<void>
  info(): Promise<{ root: string; typora: boolean }>
  dependencies(online: boolean): Promise<DependencyRow[]>
  dependencyTask(): Promise<DependencyTask | null>
  updateDependency(request: DependencyUpdate): Promise<DependencyTask>
  openDependencySource(url: string): Promise<void>
  photos(): Promise<Photo[]>
  importPhotos(): Promise<{ imported: number; skipped: string[]; newDates?: number; footprintError?: string }>
  renamePhoto(name: string, nextName: string): Promise<void>
  trashPhoto(name: string): Promise<void>
  posts(): Promise<Post[]>
  createPost(title: string, slug: string): Promise<Post>
  setDraft(path: string, draft: boolean): Promise<void>
  openPost(path: string): Promise<void>
  showPost(path: string): Promise<void>
  preview(): Promise<Preview>
  startPreview(): Promise<Preview>
  stopPreview(): Promise<Preview>
  openPreview(path?: string): Promise<void>
  scanHugoArtifacts(): Promise<HugoScan>
  cleanHugoArtifacts(): Promise<HugoCleanupResult>
  git(): Promise<GitState>
  gitFetch(): Promise<string>
  gitPull(): Promise<string>
  gitHistory(): Promise<GitCommit[]>
  gitDiff(path: string): Promise<GitDiff>
  gitStage(paths: string[], stage: boolean): Promise<string>
  gitDiscard(changes: GitChange[]): Promise<string>
  commitStaged(message: string): Promise<string>
  commit(paths: string[], message: string): Promise<string>
  push(): Promise<string>
  openSite(destination: 'live' | 'actions'): Promise<void>
}
