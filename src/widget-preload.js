const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('widget', {
  get: () => ipcRenderer.invoke('widget:get'),
  toggle: id => ipcRenderer.invoke('widget:toggle', id),
  open: () => ipcRenderer.invoke('widget:open'),
  hide: () => ipcRenderer.invoke('widget:hide'),
  pin: () => ipcRenderer.invoke('widget:pin'),
  onUpdate: fn => ipcRenderer.on('widget:update', (_e, s) => fn(s)),
  onLocked: fn => ipcRenderer.on('auth:locked', () => fn())
});
