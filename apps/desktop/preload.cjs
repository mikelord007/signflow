'use strict'
const { contextBridge, ipcRenderer } = require('electron')
const invoke = (method, arg) => ipcRenderer.invoke('signflow:' + method, arg)
if (process.argv.includes('--signflow-bar')) {
  contextBridge.exposeInMainWorld('quickBar', {
    localLive: process.argv.includes('--signflow-local-mode'),
    ready: () => invoke('bar-ready'),
    remember: value => invoke('bar-remember',value),
    resize: (width,height) => invoke('bar-resize',{width,height}),
    insert: text => invoke('bar-insert',text),
    close: () => ipcRenderer.send('signflow:bar-close'),
    editor: () => ipcRenderer.send('signflow:bar-editor'),
    onCancel(callback) {
      const notify = () => callback()
      ipcRenderer.on('signflow:cancel',notify)
      return () => ipcRenderer.removeListener('signflow:cancel',notify)
    }
  })
} else contextBridge.exposeInMainWorld('platform', {
  autoSign: value => invoke('auto-sign',value),
  setCapturing: active => ipcRenderer.send('signflow:capturing',active),
  name: 'Windows',
  localLive: process.argv.includes('--signflow-local-mode'),
  version: '0.5.0',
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
