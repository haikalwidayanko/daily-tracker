const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('store', {
  status: () => ipcRenderer.invoke('auth:status'),
  setup: pw => ipcRenderer.invoke('auth:setup', pw),
  unlock: pw => ipcRenderer.invoke('auth:unlock', pw),
  changePassword: (a, b) => ipcRenderer.invoke('auth:change', a, b),
  lock: () => ipcRenderer.invoke('auth:lock'),
  load: () => ipcRenderer.invoke('data:load'),
  save: data => ipcRenderer.invoke('data:save', data),
  saveSync: data => ipcRenderer.sendSync('data:saveSync', data),
  openFolder: () => ipcRenderer.invoke('data:openFolder'),
  settings: () => ipcRenderer.invoke('app:settings'),
  setSetting: (k, v) => ipcRenderer.invoke('app:setSetting', k, v),
  exportPdf: () => ipcRenderer.invoke('export:pdf'),
  onLocked: fn => ipcRenderer.on('auth:locked', () => fn()),
  onExternal: fn => ipcRenderer.on('data:external', (_e, d) => fn(d)),
  onFlush: fn => ipcRenderer.on('app:flush', () => fn()),
  updateGet: () => ipcRenderer.invoke('update:get'),
  updateCheck: () => ipcRenderer.invoke('update:check'),
  updateInstall: () => ipcRenderer.invoke('update:install'),
  onUpdate: fn => ipcRenderer.on('update:state', (_e, s) => fn(s))
});
