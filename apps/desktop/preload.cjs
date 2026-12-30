'use strict'
const { contextBridge, ipcRenderer } = require('electron')
const invoke = (method, arg) => ipcRenderer.invoke('signflow:' + method, arg)
function subscribe(channel,callback) {
  // Never expose the IPC event or its sender to the renderer.
  const notify = () => callback()
  ipcRenderer.on(channel,notify)
  return () => { ipcRenderer.removeListener(channel,notify) }
}
if (process.argv.includes('--signflow-bar')) {
  contextBridge.exposeInMainWorld('quickBar', {
    localLive: process.argv.includes('--signflow-local-mode'),
    ready: () => invoke('bar-ready'),
    sounds: () => invoke('bar-sounds'),
    destination: action => invoke('bar-destination',action),
    preview: action => invoke('bar-preview',action),
    dismiss: () => invoke('bar-dismiss'),
    pending: enabled => invoke('bar-pending',enabled),
    recover: text => invoke('bar-recover',text),
    onDestination: callback => subscribe('signflow:destination',callback),
    resize: (width,height) => invoke('bar-resize',{width,height}),
    insert: text => invoke('bar-insert',text),
    close: () => ipcRenderer.send('signflow:bar-close'),
    editor: () => ipcRenderer.send('signflow:bar-editor'),
    onCancel: callback => subscribe('signflow:cancel',callback),
    onRepeat: callback => subscribe('signflow:repeat',callback)
  })
} else contextBridge.exposeInMainWorld('platform', {
  liveSetup: input => [undefined,null,'legacy','shared'].includes(input)?
    invoke('live-setup',input):Promise.resolve('failed'),
  restart: () => invoke('restart'),
  autoSign: value => invoke('auto-sign',value),
  preview: enabled => invoke('preview',enabled),
  autoFrame: enabled => invoke('auto-frame',enabled),
  signingModel: value => invoke('signing-model',value),
  effectiveModel: () => invoke('effective-model'),
  dismissSeconds: value => invoke('dismiss-seconds',value),
  sounds: value => invoke('sounds',value),
  setCapturing: active => ipcRenderer.send('signflow:capturing',active),
  name: 'Windows',
  localLive: process.argv.includes('--signflow-local-mode'),
  version: '0.5.10',
  target: () => invoke('target'),
  insert: text => invoke('insert', text),
  reset: () => { void invoke('reset') },
  shortcut: keys => invoke('shortcut', keys),
  currentShortcut: () => invoke('currentShortcut'),
  onTarget(callback) {
    if (typeof callback !== 'function') return
    return subscribe('signflow:ready',callback)
  }
})
