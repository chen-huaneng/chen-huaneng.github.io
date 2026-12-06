import { contextBridge, ipcRenderer } from 'electron'
import type { Studio } from './shared'

const api: Studio = {
  setAppearance: appearance => ipcRenderer.invoke('setAppearance', appearance),
  windowAction: action => ipcRenderer.invoke('windowAction', action),
  info: () => ipcRenderer.invoke('info'),
  records: collection => ipcRenderer.invoke('records', collection),
  editRecord: (collection, edit) => ipcRenderer.invoke('editRecord', collection, edit),
  scriptTasks: () => ipcRenderer.invoke('scriptTasks'),
  startScript: request => ipcRenderer.invoke('startScript', request),
  dependencies: online => ipcRenderer.invoke('dependencies', online),
  dependencyTask: () => ipcRenderer.invoke('dependencyTask'),
  updateDependency: request => ipcRenderer.invoke('updateDependency', request),
  openDependencySource: url => ipcRenderer.invoke('openDependencySource', url),
  previewDouban: (collection, cookie) => ipcRenderer.invoke('previewDouban', collection, cookie),
  importDouban: (collection, token, removals) => ipcRenderer.invoke('importDouban', collection, token, removals),
  photos: () => ipcRenderer.invoke('photos'),
  importPhotos: () => ipcRenderer.invoke('importPhotos'),
  renamePhoto: (name, nextName) => ipcRenderer.invoke('renamePhoto', name, nextName),
  trashPhoto: name => ipcRenderer.invoke('trashPhoto', name),
  posts: () => ipcRenderer.invoke('posts'),
  createPost: (title, slug) => ipcRenderer.invoke('createPost', title, slug),
  setDraft: (path, draft) => ipcRenderer.invoke('setDraft', path, draft),
  openPost: path => ipcRenderer.invoke('openPost', path),
  showPost: path => ipcRenderer.invoke('showPost', path),
  preview: () => ipcRenderer.invoke('preview'),
  startPreview: () => ipcRenderer.invoke('startPreview'),
  stopPreview: () => ipcRenderer.invoke('stopPreview'),
  openPreview: path => ipcRenderer.invoke('openPreview', path),
  git: () => ipcRenderer.invoke('git'),
  gitFetch: () => ipcRenderer.invoke('gitFetch'),
  gitPull: () => ipcRenderer.invoke('gitPull'),
  gitHistory: () => ipcRenderer.invoke('gitHistory'),
  gitDiff: path => ipcRenderer.invoke('gitDiff', path),
  gitStage: (paths, stage) => ipcRenderer.invoke('gitStage', paths, stage),
  gitDiscard: changes => ipcRenderer.invoke('gitDiscard', changes),
  commitStaged: message => ipcRenderer.invoke('commitStaged', message),
  commit: (paths, message) => ipcRenderer.invoke('commit', paths, message),
  push: () => ipcRenderer.invoke('push'),
  openSite: destination => ipcRenderer.invoke('openSite', destination),
}

contextBridge.exposeInMainWorld('studio', api)

if (process.argv.includes('--studio-smooth-corners')) {
  document.addEventListener('DOMContentLoaded', () => {
    document.documentElement.classList.add('smooth-window')
  })
  ipcRenderer.on('studio:flat-window-edge', (_event, flat: boolean) => {
    document.documentElement.classList.toggle('flat-window-edge', flat)
  })
}
