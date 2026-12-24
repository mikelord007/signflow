'use strict'
const { contextBridge, ipcRenderer } = require('electron')
const invoke = (method, arg) => ipcRenderer.invoke('signflow:' + method, arg)
contextBridge.exposeInMainWorld('platform', {
  name: 'Windows',
  version: '0.1.0',
  target: () => invoke('target'),
  insert: text => invoke('insert', text),
  reset: () => { void invoke('reset') },
  shortcut: keys => invoke('shortcut', keys),
  currentShortcut: () => invoke('currentShortcut'),
  onTarget(callback) {
    if (typeof callback !== 'function') return
    const notify = () => callback()
    ipcRenderer.on('signflow:ready', notify)
    return () => ipcRenderer.removeListener('signflow:ready', notify)
  }
})
