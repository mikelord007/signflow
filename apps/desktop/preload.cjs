'use strict'
const { contextBridge, ipcRenderer } = require('electron')
const invoke = (method, arg) => ipcRenderer.invoke('signflow:' + method, arg)
function subscribe(channel,callback) {
  // Never expose the IPC event or its sender to the renderer.
  const notify = () => callback()
  ipcRenderer.on(channel,notify)
  return () => { ipcRenderer.removeListener(channel,notify) }
}
if(process.argv.includes('--signflow-ink')){
  contextBridge.exposeInMainWorld('ink',{ready:()=>invoke('ink-ready')})
}else if (process.argv.includes('--signflow-mascot')) {
  contextBridge.exposeInMainWorld('mascot',{
    ready:()=>invoke('mascot-ready'),
    onUpdate(callback){
      const handler=(_,value)=>callback(value)
      ipcRenderer.on('signflow:mascot-update',handler)
      return ()=>ipcRenderer.removeListener('signflow:mascot-update',handler)
    },
    move:phase=>ipcRenderer.send('signflow:mascot-move',phase),
    press:()=>ipcRenderer.send('signflow:mascot-press'),
    ...(process.platform==='win32'?{close:()=>ipcRenderer.send('signflow:mascot-close')}:{}),
    hide:()=>ipcRenderer.send('signflow:mascot-hide')
  })
} else if (process.argv.includes('--signflow-bar')) {
  contextBridge.exposeInMainWorld('quickBar', {
    ...(process.platform==='darwin'?{name:'macOS'}:{}),
    localLive: process.argv.includes('--signflow-local-mode'),
    divePhase: phase => ipcRenderer.send('signflow:bar-dive-phase',phase),
    divePlan: text => invoke('bar-dive-plan',text),
    novaWatch: id=>invoke('bar-nova-watch',id),
    novaFollow: value=>invoke('bar-nova-follow',value),
    novaTiming: value=>invoke('bar-nova-timing',value),
    diveRun: id => invoke('bar-dive-run',id),
    ready: () => invoke('bar-ready'),
    source:()=>invoke('bar-source'),
    mySigns:()=>invoke('bar-my-signs'),
    pin:value=>invoke('bar-pin',value),
    resolve:input=>invoke('bar-resolve',input),
    cancelResolution:()=>invoke('bar-cancel-resolution'),
    onContextBlur:cb=>subscribe('signflow:context-blur',cb),
    sounds: () => invoke('bar-sounds'),
    retake: () => invoke('bar-retake'),
    destination: action => invoke('bar-destination',action),
    preview: action => invoke('bar-preview',action),
    dismiss: () => invoke('bar-dismiss'),
    pending: enabled => invoke('bar-pending',enabled),
    recover: text => invoke('bar-recover',text),
    onDestination: callback => subscribe('signflow:destination',callback),
    resize: (width,height,live) => invoke('bar-resize',{width,height,live:live===true}),
    insert: text => invoke('bar-insert',text),
    close: () => ipcRenderer.send('signflow:bar-close'),
    editor: () => ipcRenderer.send('signflow:bar-editor'),
    onCancel: callback => subscribe('signflow:cancel',callback),
    onConfirmClick: callback=>subscribe('signflow:confirm-click',callback),
    onRepeat: callback => subscribe('signflow:repeat',callback)
  })
} else contextBridge.exposeInMainWorld('platform', {
  context:value=>invoke('context',value),
  mySigns:request=>invoke('my-signs',request),
  pin:value=>invoke('pin',value),
  resolve:input=>invoke('resolve',input),
  cancelResolution:()=>invoke('cancel-resolution'),
  liveSetup: input => [undefined,null,'legacy','shared'].includes(input)?
    invoke('live-setup',input):Promise.resolve('failed'),
  restart: () => invoke('restart'),
  diveStart: mode => invoke('dive-start',mode),
  diveMascot: enabled => invoke('dive-mascot',enabled),
  diveKey: () => invoke('dive-key'),
  ...(process.platform==='win32'?{
    draftFocus:active=>invoke('draft-focus',active),
    startDraft:()=>invoke('draft-start'),
    onDraft(callback){
      const handler=(_,event)=>{
        const ok=callback(event)
        if(event.phase==='insert')void invoke('draft-received',{id:event.id,ok})
      }
      ipcRenderer.on('signflow:draft',handler)
      return ()=>ipcRenderer.removeListener('signflow:draft',handler)
    },
    novaFollowUps:value=>invoke('nova-follow-ups',value),
    recordShortcut(callback){
      const handler=(_,key)=>callback(key)
      ipcRenderer.on('signflow:recorded',handler)
      void invoke('record-shortcut',true)
      return ()=>{
        ipcRenderer.removeListener('signflow:recorded',handler)
        void invoke('record-shortcut',false)
      }
    },
    actionKeys: () => invoke('action-keys'),
    setActionKey: (id,value) => invoke('action-keys',{id,value})
  }:{}),
  autoSign: value => invoke('auto-sign',value),
  preview: enabled => invoke('preview',enabled),
  autoFrame: enabled => invoke('auto-frame',enabled),
  signingModel: value => invoke('signing-model',value),
  effectiveModel: () => invoke('effective-model'),
  dismissSeconds: value => invoke('dismiss-seconds',value),
  sounds: value => invoke('sounds',value),
  ...(process.platform==='win32'?{onFinishSigning:callback=>subscribe('signflow:finish-signing',callback)}:{}),
  setCapturing: active => ipcRenderer.send('signflow:capturing',active),
  ...(process.platform==='darwin'?{name:'macOS',macPermissions:action=>invoke('mac-permissions',action)}:{name:'Windows'}),
  localLive: process.argv.includes('--signflow-local-mode'),
  version: '0.7.0',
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
