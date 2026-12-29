// Isolated Electron boundary tests. No OS shortcuts, camera, profiles or native UI.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {EventEmitter} from 'node:events'
import {PassThrough} from 'node:stream'
import children from 'node:child_process'
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'

const require=createRequire(import.meta.url)
const label='Sample - text field'
function fixture(t,proxy,initial) {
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
    async loadURL(){this.loading=true}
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
        protocol:{handle(_,fn){this.request=fn}},setPermissionCheckHandler(fn){this.check=fn},
        setPermissionRequestHandler(fn){this.permission=fn}
      }))
      return sessions.get(key)
    }},
    globalShortcut:{register(key,fn){if(keys.has(key))return false;keys.set(key,fn);return true},unregister:key=>keys.delete(key)},
    screen:{
      getPrimaryDisplay:()=>({workArea:{x:0,y:0,width:1280,height:800}}),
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
  if(initial)writeFileSync(resolve(profile,'quick-sign.txt'),initial)
  const {panel,pickTarget}=require(entry).configure(proxy)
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
  return {open,close,invoke,pickTarget,panel,keys,events,windows,helpers,preference,permit,sessions,profile}
}

test('shortcut waits for first paint, keeps 150% display caret focus, commits once',async t=>{
  const {open,close,invoke,panel,keys,events,permit,pickTarget,helpers}=fixture(t)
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
  pickTarget()
  assert.equal(events.at(-1),'signflow:repeat')
  assert.equal(helpers.length,1)
  assert(!child.killed&&!child.stdin.readableLength)
  const first=invoke(win,'bar-insert','sample')
  pickTarget()
  assert.equal(events.filter(key=>key==='signflow:repeat').length,1)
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
  const {keys,windows,helpers,open,pickTarget,invoke,close,permit,events}=fixture(t)
  pickTarget()
  const preparing=windows.at(-1)
  const pending=invoke(preparing,'bar-ready')
  preparing.emit('ready-to-show')
  pickTarget()
  helpers[0].stdout.write(label+'\n')
  await assert.rejects(pending,/Unavailable/)
  assert(helpers[0].killed&&!preparing.visible&&windows.length===2&&keys.size===0)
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
    keys.get('Escape')()
    pickTarget()
    assert.equal(events.at(-1),'signflow:cancel')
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

test('camera may start after paint while field discovery still gates insertion',async t=>{
  const {pickTarget,helpers,windows,invoke,close,permit}=fixture(t)
  pickTarget()
  const win=windows.at(-1)
  assert(win.loading)
  const ready=invoke(win,'bar-ready')
  win.emit('ready-to-show')
  assert.deepEqual(await ready,{label:'',autoStart:true})
  assert(win.isVisible())
  assert.equal(await permit(win,'video'),true)
  const destination=invoke(win,'bar-destination')
  assert.equal(await invoke(win,'bar-insert','premature'),false)
  helpers.at(-1).stdout.write(label+'\t-1200,60,600,60\n')
  assert.equal(await destination,label)
  assert.deepEqual([win.x,win.y],[-723,616])
  assert(win.isVisible()&&!win.isFocused())
  close(win)
})

test('failed field discovery resolves the loading bar once with no automatic destination',async t=>{
  const {pickTarget,helpers,windows,invoke,close}=fixture(t)
  pickTarget()
  const win=windows.at(-1)
  const ready=invoke(win,'bar-ready')
  win.emit('ready-to-show')
  helpers[0].emit('exit',1)
  helpers[0].stdout.write(label+'\n')
  assert.equal((await ready).label,'')
  assert(win.isVisible()&&windows.length===2)
  assert.equal(await invoke(win,'bar-insert','no target'),false)
  close(win)
})

test('slow field capture gets five seconds and timeout cannot retarget the bar',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {pickTarget,helpers,windows,invoke,close}=fixture(t)
  for(const delay of [4999,5000]){
    pickTarget()
    const win=windows.at(-1)
    const ready=invoke(win,'bar-ready')
    win.emit('ready-to-show')
    t.mock.timers.tick(delay)
    const child=helpers.at(-1)
    child.stdout.write(label+'\n')
    const result=await ready
    assert.equal(result.label,delay<5000?label:'')
    if(delay===5000){
      assert(child.killed)
      assert.equal(await invoke(win,'bar-insert','late'),false)
    }
    close(win)
  }
})

test('repeat and cancellation subscriptions isolate IPC and detach stale callbacks',()=>{
  const id=require.resolve('electron'),entry=require.resolve('../apps/desktop/preload.cjs')
  const saved=require.cache[id],ipcRenderer=new EventEmitter()
  const bridge={}
  const contextBridge={exposeInMainWorld:(key,value)=>{bridge[key]=value}}
  require.cache[id]={exports:{ipcRenderer,contextBridge},loaded:true}
  process.argv.push('--signflow-bar')
  try {
    require(entry)
    const seen=[]
    const offRepeat=bridge.quickBar.onRepeat((...args)=>seen.push(['repeat',...args]))
    const offCancel=bridge.quickBar.onCancel((...args)=>seen.push(['cancel',...args]))
    const offDestination=bridge.quickBar.onDestination((...args)=>seen.push(['destination',...args]))
    ipcRenderer.emit('signflow:destination',{sender:ipcRenderer})
    assert.equal(offDestination(),undefined)
    ipcRenderer.emit('signflow:destination',{sender:ipcRenderer})
    ipcRenderer.emit('signflow:repeat',{sender:ipcRenderer})
    assert.equal(offRepeat(),undefined)
    ipcRenderer.emit('signflow:repeat',{sender:ipcRenderer})
    ipcRenderer.emit('signflow:cancel',{sender:ipcRenderer})
    assert.equal(offCancel(),undefined)
    ipcRenderer.emit('signflow:cancel',{sender:ipcRenderer})
    assert.deepEqual(seen,[['destination'],['repeat'],['cancel']])
  } finally {
    process.argv.pop()
    delete require.cache[entry]
    if(saved)require.cache[id]=saved
    else delete require.cache[id]
  }
})

const destinationKey='Alt+Shift+Z'
async function review(t){
  const f=fixture(t)
  f.pickTarget()
  const win=f.windows.at(-1)
  const ready=f.invoke(win,'bar-ready')
  win.emit('ready-to-show')
  assert.deepEqual(await ready,{label:'',autoStart:true})
  f.helpers[0].emit('exit',1)
  assert.equal(await f.invoke(win,'bar-destination'),'')
  assert.equal(await f.invoke(win,'bar-pending',true),false)
  await f.invoke(win,'bar-resize',{width:356,height:200})
  return {...f,win}
}

test('temporary destination hotkey captures a fresh field and consumes one edited draft',async t=>{
  const {keys,helpers,events,invoke,win,close}=await review(t)
  assert.equal(await invoke(win,'bar-recover','unrequested'),false)
  assert.equal(await invoke(win,'bar-pending',true),true)
  win.focused=false
  win.emit('blur')
  const press=keys.get(destinationKey)
  press()
  press()
  assert(!keys.has(destinationKey))
  assert.equal(events.filter(v=>v==='signflow:destination').length,1)
  assert.equal(helpers.length,2)
  const destination=helpers[1]
  const write=invoke(win,'bar-recover','Updated draft')
  assert.equal(await invoke(win,'bar-recover','duplicate'),false)
  destination.stdout.write(label+'\n')
  await new Promise(done=>setImmediate(done))
  assert.equal(await invoke(win,'bar-insert','duplicate'),false)
  assert.equal(destination.stdin.read().toString(),Buffer.from('Updated draft').toString('base64')+'\n')
  close(win) // Already dispatched, dispose when helper finishes.
  destination.emit('exit',0)
  assert.equal(await write,true)
  assert.equal(keys.size,0)
  assert(!win.visible)
  press()
  assert.equal(helpers.length,2)
})

test('an unavailable shortcut or declined target leaves the draft window open without retries',async t=>{
  const {keys,helpers,invoke,win,close}=await review(t)
  const foreign=()=>{}
  keys.set(destinationKey,foreign)
  assert.equal(await invoke(win,'bar-pending',true),false)
  assert.equal(keys.get(destinationKey),foreign)
  keys.delete(destinationKey)
  assert(await invoke(win,'bar-pending',true))
  const stale=keys.get(destinationKey)
  stale()
  const write=invoke(win,'bar-recover','Draft')
  helpers[1].emit('exit',1)
  assert.equal(await write,false)
  assert(!helpers[1].stdin.readableLength&&win.visible)
  assert(await invoke(win,'bar-pending',true))
  stale()
  assert.equal(helpers.length,2)
  assert.equal(await invoke(win,'bar-pending',false),false)
  assert(!keys.has(destinationKey))
  assert(await invoke(win,'bar-pending',true))
  close(win)
  assert.equal(keys.size,0)
})

test('close or Escape cancels pending destination capture before any late insertion',async t=>{
  const {keys,helpers,invoke,win,close}=await review(t)
  assert(await invoke(win,'bar-pending',true))
  keys.get(destinationKey)()
  const write=invoke(win,'bar-recover','Canceled draft')
  keys.get('Escape')()
  helpers[1].stdout.write(label+'\n')
  assert.equal(await write,false)
  assert(helpers[1].killed&&!helpers[1].stdin.readableLength)
  close(win)
  assert.equal(keys.size,0)
})

test('a shortcut from the editor cannot target the field revealed after hiding it',async t=>{
  const {panel,pickTarget,windows,helpers,invoke,close}=fixture(t)
  panel.visible=panel.focused=true
  pickTarget()
  const win=windows.at(-1)
  const ready=invoke(win,'bar-ready')
  win.emit('ready-to-show')
  assert.deepEqual(await ready,{label:'',autoStart:true})
  assert.equal(await invoke(win,'bar-destination'),'')
  assert(!panel.isVisible()&&win.isVisible()&&!helpers.length)
  close(win)
})

test('disarming an empty draft revokes an unconsumed recovery gesture',async t=>{
  const {keys,helpers,invoke,win,close}=await review(t)
  assert(await invoke(win,'bar-pending',true))
  keys.get(destinationKey)()
  assert.equal(await invoke(win,'bar-pending',false),false)
  helpers[1].stdout.write(label+'\n')
  assert.equal(await invoke(win,'bar-recover','late'),false)
  assert(helpers[1].killed&&!helpers[1].stdin.readableLength)
  assert(await invoke(win,'bar-pending',true))
  close(win)
})

test('live standby has no camera, broker, shortcut or target authority and is used exactly once',async t=>{
  const requests=[]
  const {windows,keys,helpers,permit,invoke,pickTarget,close,sessions}=fixture(t,req=>requests.push(req))
  const [,warm]=windows
  const ready=invoke(warm,'bar-ready')
  warm.emit('ready-to-show')
  await new Promise(done=>setImmediate(done))
  assert(warm.loading&&!warm.isVisible()&&!warm.isFocused())
  assert(!keys.size&&!helpers.length)
  assert.equal(await permit(warm,'video'),false)
  for(const path of ['local/status','session']){
    const response=await sessions.get('signflow-bar').protocol.request({method:'POST',url:'app://signflow/api/'+path})
    assert.equal(response.status,403)
  }
  assert.equal(requests.length,0)
  await assert.rejects(invoke(warm,'bar-insert','unrequested'),/Unavailable/)
  await assert.rejects(invoke(warm,'bar-ready'),/Unavailable/)
  pickTarget()
  assert.deepEqual(await ready,{autoStart:true,label:''})
  assert.equal(windows.length,2)
  assert(warm.isVisible()&&!warm.isFocused())
  assert.equal(warm.x,877)
  assert.equal(helpers.length,1)
  assert.equal(await permit(warm,'video'),true)
  close(warm)
  const next=windows.at(-1)
  assert(windows.length===3&&next!==warm&&!next.isVisible()&&!warm.isVisible())
  assert.equal(await permit(warm,'video'),false)
  await assert.rejects(invoke(warm,'bar-insert','stale'),/Unavailable/)
  assert(!keys.size&&helpers[0].killed)
})

test('opt-out removes standby and a crashed preload falls back cold without retry loops',async t=>{
  const {panel,windows,invoke,helpers,pickTarget,close}=fixture(t,()=>{},'no')
  assert.equal(windows.length,1)
  await invoke(panel,'auto-sign',true)
  const warm=windows.at(-1)
  const ready=invoke(warm,'bar-ready')
  warm.emit('ready-to-show')
  await new Promise(done=>setImmediate(done))
  await invoke(panel,'auto-sign',false)
  await assert.rejects(ready,/Unavailable/)
  assert(warm.isDestroyed()&&!helpers.length)
  await invoke(panel,'auto-sign',true)
  const broken=windows.at(-1)
  broken.webContents.emit('render-process-gone')
  assert(broken.isDestroyed()&&windows.length===3)
  pickTarget()
  const cold=windows.at(-1)
  assert(cold!==broken&&cold.loading&&!cold.isVisible())
  const pending=invoke(cold,'bar-ready')
  cold.emit('ready-to-show')
  assert.equal((await pending).autoStart,true)
  close(cold)
})

test('sound preference defaults on, persists separately and is read-only for each active bar',async t=>{
  const {panel,profile,invoke,close,open}=fixture(t)
  assert.equal(await invoke(panel,'sounds'),true)
  for(const enabled of [false,true]){
    assert.equal(await invoke(panel,'sounds',enabled),enabled)
    assert.equal(readFileSync(resolve(profile,'quick-sounds.txt'),'utf8'),enabled?'yes':'no')
    assert.equal(await invoke(panel,'auto-sign'),true)
    const {win,ready}=open()
    win.emit('ready-to-show')
    await ready
    assert.equal(await invoke(win,'bar-sounds',!enabled),enabled)
    await assert.rejects(invoke(win,'sounds',!enabled),/Unavailable/)
    assert.equal(await invoke(panel,'sounds'),enabled)
    close(win)
    await assert.rejects(invoke(win,'bar-sounds'),/Unavailable/)
  }
})

test('a preloaded bar reads the sound preference at activation',async t=>{
  const {panel,windows,invoke,pickTarget,close}=fixture(t,()=>{})
  const warm=windows.at(-1)
  const ready=invoke(warm,'bar-ready')
  warm.emit('ready-to-show')
  await invoke(panel,'sounds',false)
  await assert.rejects(invoke(warm,'bar-sounds'),/Unavailable/)
  pickTarget()
  await ready
  assert.equal(await invoke(warm,'bar-sounds'),false)
  close(warm)
})
