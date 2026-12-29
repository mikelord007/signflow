// Isolated Electron boundary tests. No OS shortcuts, camera, profiles or native UI.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {EventEmitter} from 'node:events'
import {PassThrough} from 'node:stream'
import children from 'node:child_process'
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'

const require=createRequire(import.meta.url)
const label='Sample - text field'
function fixture(t) {
  mkdirSync('.work',{recursive:true})
  const profile=mkdtempSync(resolve('.work/test-bar-'))
  const windows=[],helpers=[],keys=new Map(),handlers=new Map(),sessions=new Map(),events=[]
  const ipcMain=Object.assign(new EventEmitter(),{handle:(key,fn)=>handlers.set(key,fn)})
  const message=win=>({sender:win.webContents,senderFrame:win.webContents.mainFrame})
  const invoke=async (win,key,value)=>handlers.get('signflow:'+key)(message(win),value)
  const close=win=>ipcMain.emit('signflow:bar-close',message(win))
  class Window extends EventEmitter {
    constructor(options) {
      super()
      Object.assign(this,options)
      this.webContents=Object.assign(new EventEmitter(),{
        getURL:()=>'app://signflow/index.html',mainFrame:{},setWindowOpenHandler(){},
        invalidate:()=>events.push('invalidate'),send:key=>events.push(key)
      })
      windows.push(this)
    }
    setMenu(){}
    isDestroyed(){return !!this.destroyed}
    destroy(){this.destroyed=true;this.emit('closed')}
    async loadURL(){}
    setBounds(bounds){Object.assign(this,bounds)}
    isVisible(){return !!this.visible}
    hide(){this.visible=false;events.push('hide')}
    showInactive(){this.visible=true;events.push('showInactive')}
    isFocused(){return !!this.focused}
    setFocusable(enabled){this.focusable=enabled}
    focus(){assert(this.focusable);this.focused=true}
  }
  const electron={
    protocol:{registerSchemesAsPrivileged(){}},
    app:{getPath:()=>profile,enableSandbox(){},setAppUserModelId(){}},
    ipcMain,BrowserWindow:Window,
    session:{fromPartition(key){
      if(!sessions.has(key))sessions.set(key,Object.assign(new EventEmitter(),{
        protocol:{handle(){}},setPermissionCheckHandler(fn){this.check=fn},
        setPermissionRequestHandler(fn){this.permission=fn}
      }))
      return sessions.get(key)
    }},
    globalShortcut:{register(key,fn){keys.set(key,fn);return true},unregister:key=>keys.delete(key)},
    screen:{
      getCursorScreenPoint:()=>({x:0,y:0}),
      getDisplayNearestPoint:()=>({workArea:{x:0,y:0,width:1920,height:1040}}),
      screenToDipRect:(_,r)=>({x:r.x/1.5,y:r.y/1.5,width:r.width/1.5,height:r.height/1.5}),
      getDisplayMatching:r=>{
        assert.equal(r.x,-800)
        return {workArea:{x:-1280,y:0,width:1280,height:680}}
      }
    }
  }
  t.mock.method(children,'spawn',()=>{
    const child=Object.assign(new EventEmitter(),{
      stdin:new PassThrough(),stdout:new PassThrough(),
      kill(){this.killed=true}
    })
    helpers.push(child)
    return child
  })
  const entry=require.resolve('../apps/desktop/main.cjs'),id=require.resolve('electron')
  const saved=require.cache[id]
  require.cache[id]={exports:electron,loaded:true}
  t.after(()=>{
    for(const win of windows)win.destroy()
    delete require.cache[entry]
    if(saved)require.cache[id]=saved
    else delete require.cache[id]
    rmSync(profile,{recursive:true,force:true})
  })
  const {panel,pickTarget}=require(entry).configure()
  function open(){
    pickTarget()
    const child=helpers.at(-1)
    child.stdout.write(label+'\t-1200,60,600,60\n')
    const win=windows.at(-1)
    const ready=invoke(win,'bar-ready')
    return {child,win,ready}
  }
  const preference=value=>writeFileSync(resolve(profile,'quick-sign.txt'),value)
  const permit=(win,...mediaTypes)=>new Promise(done=>sessions.get('signflow-bar')
    .permission(win.webContents,'media',done,{isMainFrame:true,mediaTypes}))
  return {open,close,invoke,pickTarget,panel,keys,events,windows,helpers,preference,permit}
}

test('shortcut waits for first paint, keeps 150% display caret focus, commits once',async t=>{
  const {open,close,invoke,panel,keys,events,permit}=fixture(t)
  panel.visible=true
  const {child,win,ready}=open()
  await Promise.resolve()
  assert(!win.visible&&panel.visible&&!win.focusable)
  assert.equal(await permit(win,'video'),false)
  win.emit('ready-to-show')
  assert.deepEqual(await ready,{label,autoStart:true})
  assert.deepEqual(events,['showInactive','hide','invalidate'])
  assert(!win.isFocused()&&!panel.visible)
  assert.equal(await permit(win,'video'),true)
  assert.equal(await permit(win,'video','audio'),false)
  await invoke(win,'bar-resize',{width:164,height:44})
  assert.deepEqual([win.x,win.y,win.width,win.height],[-722,618,164,44])
  const first=invoke(win,'bar-insert','sample')
  assert.equal(await invoke(win,'bar-insert','duplicate'),false)
  assert.equal(child.stdin.read().toString(),Buffer.from('sample').toString('base64')+'\n')
  child.emit('exit',0)
  assert.equal(await first,true)
  assert.equal(await invoke(win,'bar-insert','duplicate'),false)
  close(win)
  assert.equal(keys.size,0)
})

test('legacy disabled and reset profiles stay off across repeated shortcuts',async t=>{
  const {open,close,invoke,panel,preference,permit}=fixture(t)
  for(const value of ['no','ask','unknown','yes']){
    preference(value)
    const {win,ready}=open()
    win.emit('ready-to-show')
    assert.equal((await ready).autoStart,value==='yes')
    assert.equal(await permit(win,'video'),value==='yes')
    close(win)
  }
  assert.equal(await invoke(panel,'auto-sign',false),false)
  assert.equal(await invoke(panel,'auto-sign'),false)
  assert.equal(await invoke(panel,'auto-sign',true),true)
})

test('Escape and shortcut repeats discard pending capture and reject late IPC',async t=>{
  const {keys,windows,helpers,open,pickTarget,invoke,close,permit}=fixture(t)
  pickTarget()
  pickTarget()
  helpers[0].stdout.write(label+'\n')
  assert(helpers[0].killed&&windows.length===1&&keys.size===0)
  const waiting=open()
  keys.get('Escape')()
  waiting.win.emit('ready-to-show')
  await assert.rejects(waiting.ready,/Unavailable/)
  assert(!waiting.win.visible&&waiting.child.killed)
  for(const repeat of [true,false]){
    const {child,win,ready}=open()
    win.emit('ready-to-show')
    await ready
    if(repeat)pickTarget()
    else keys.get('Escape')()
    assert.equal(await permit(win,'video'),false)
    await assert.rejects(invoke(win,'bar-insert','late'),/Unavailable/)
    assert(child.killed&&!child.stdin.readableLength)
    close(win)
    assert.equal(keys.size,0)
  }
})

test('review can receive focus but a subsequent focus change discards insertion',async t=>{
  const {open,invoke,close}=fixture(t)
  const {child,win,ready}=open()
  win.emit('ready-to-show')
  await ready
  await invoke(win,'bar-resize',{width:356,height:180})
  assert(win.isFocused())
  win.emit('blur')
  assert(child.killed)
  assert.equal(await invoke(win,'bar-insert','changed'),false)
  assert(!child.stdin.readableLength&&win.isVisible())
  close(win)
})
