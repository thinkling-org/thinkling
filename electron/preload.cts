import type { DesktopUpdates, DesktopUpdateState } from '../src/lib/desktop-updates.ts'
import type { DesktopProjectPreview } from '../src/lib/project-preview.ts'

const { contextBridge, ipcRenderer } = require('electron') as typeof import('electron')

// Sandboxed preloads must be CommonJS and cannot require local modules at runtime.
const updates: DesktopUpdates = {
  getState: () => ipcRenderer.invoke('updates:state'),
  check: () => ipcRenderer.invoke('updates:check'),
  download: () => ipcRenderer.invoke('updates:download'),
  install: () => ipcRenderer.invoke('updates:install'),
  dismissPrompt: () => ipcRenderer.invoke('updates:dismiss-prompt'),
  onState(listener) {
    const receive = (_event: Electron.IpcRendererEvent, state: DesktopUpdateState) => listener(state)
    ipcRenderer.on('updates:changed', receive)
    return () => ipcRenderer.removeListener('updates:changed', receive)
  },
}

contextBridge.exposeInMainWorld('thinklingUpdates', updates)

const projectPreview: DesktopProjectPreview = {
  open: (workspace) => ipcRenderer.invoke('project-preview:open', workspace),
  resize: (id, bounds) => ipcRenderer.invoke('project-preview:resize', id, bounds),
  run: (id, checks) => ipcRenderer.invoke('project-preview:run', id, checks),
  verify: (files, checks, environment) => ipcRenderer.invoke('project-preview:verify', files, checks, environment),
  devTools: (id) => ipcRenderer.invoke('project-preview:devTools', id),
  close: (id) => ipcRenderer.invoke('project-preview:close', id),
}

contextBridge.exposeInMainWorld('thinklingProjectPreview', projectPreview)
