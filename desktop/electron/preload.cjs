'use strict'

const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('mirofishDesktop', {
  platform: process.platform,
  loadSettings: () => ipcRenderer.invoke('settings:load'),
  saveSettings: (values) => ipcRenderer.invoke('settings:save', values),
  cancelSettings: () => ipcRenderer.invoke('settings:cancel'),
  openExternal: (url) => ipcRenderer.invoke('app:open-external', url),
  openPath: (which) => ipcRenderer.invoke('app:open-path', which)
})
