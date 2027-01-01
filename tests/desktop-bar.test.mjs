// Isolated Electron boundary tests. No OS shortcuts, camera, profiles or native UI.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {EventEmitter} from 'node:events'
import {PassThrough} from 'node:stream'
import children from 'node:child_process'
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'

const require=createRequire(import.meta.url)
const label='Sample - text field'
function fixture(t,proxy,initial,mac=false) {
  const screenService=t.mock.method(require('../apps/desktop/nova.cjs'),'available',async()=>false)
  const talk=t.mock.method(require('../apps/desktop/nova.cjs'),'talk',async()=>undefined)
  t.mock.method(require('../apps/desktop/nova.cjs'),'review',async()=>false)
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
    setVisibleOnAllWorkspaces(enabled){this.allSpaces=enabled}
    setAlwaysOnTop(enabled,level){this.floating=enabled&&level==='floating'}
    isDestroyed(){return !!this.destroyed}
    destroy(){this.destroyed=true;this.emit('closed')}
    async loadURL(){this.loading=true}
    setBounds(bounds){Object.assign(this,bounds)}
    isVisible(){return !!this.visible}
    isMinimized(){return false}
    getBounds(){return {x:-800,y:0,width:464,height:640}}
    hide(){this.visible=false;this.focused=false;events.push('hide')}
    showInactive(){this.visible=true;events.push('showInactive')}
    isFocused(){return !!this.focused}
    blur(){this.focused=false;this.emit('blur')}
    setFocusable(enabled){this.focusable=enabled}
    focus(){assert(this.focusable);this.focused=true}
  }
  const electron={
    protocol:{registerSchemesAsPrivileged(){}},
    app:{getPath:()=>profile,enableSandbox(){},setAppUserModelId(){}},
    ipcMain,BrowserWindow:Window,
    session:{fromPartition(key){
      if(!sessions.has(key))sessions.set(key,Object.assign(new EventEmitter(),{
        webRequest:{onBeforeRequest(){}},protocol:{handle(_,fn){this.request=fn}},setPermissionCheckHandler(fn){this.check=fn},
        setPermissionRequestHandler(fn){this.permission=fn}
      }))
      return sessions.get(key)
    }},
    globalShortcut:{register(key,fn){if(keys.has(key))return false;keys.set(key,fn);return true},unregister:key=>keys.delete(key)},
    screen:{
      getAllDisplays:()=>[],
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
  t.mock.method(children,'spawn',(file,args)=>{
    const child=Object.assign(new EventEmitter(),{
      args,stdin:new PassThrough(),stdout:new PassThrough(),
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
  const original=Object.getOwnPropertyDescriptor(process,'platform')
  let shell
  try{
    if(mac)Object.defineProperty(process,'platform',{value:'darwin'})
    shell=require(entry)
  }finally{Object.defineProperty(process,'platform',original)}
  const {panel,pickTarget,syncTypedShortcut}=shell.configure(proxy)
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
  return {open,close,invoke,pickTarget,panel,keys,events,windows,helpers,preference,permit,sessions,profile,syncTypedShortcut,screenService,talk}
}

test('Windows dictation pastes without a field snapshot, while screen context still requests one',async t=>{
  const {pickTarget,windows,helpers,invoke,close,panel}=fixture(t)
  for(const context of [false,true]){
    if(context)await invoke(panel,'context',{once:true,scope:'pins'})
    pickTarget()
    const win=windows.at(-1),opening=helpers.at(-1)
    assert.deepEqual(opening.args,[String(process.pid),context?'--context':'--paste'])
    const initial=context?label:'Active window'
    opening.stdout.write(initial+'\n')
    const ready=invoke(win,'bar-ready')
    win.emit('ready-to-show')
    await ready
    const target=invoke(win,'bar-destination','finish')
    const helper=helpers.at(-1)
    if(context)assert.equal(helper,opening)
    else{
      assert(opening.killed)
      assert.deepEqual(helper.args,[String(process.pid),'--paste'])
      helper.stdout.write('Active window\n')
    }
    assert.equal(await target,initial)
    if(!context){
      const write=invoke(win,'bar-insert','signed text')
      assert.equal(helper.stdin.read().toString(),Buffer.from('signed text').toString('base64')+'\n')
      helper.emit('exit',0)
      assert(await write)
      assert.equal(await invoke(win,'bar-insert','duplicate'),false)
    }
    close(win)
  }
})

test('shortcut waits for first paint, keeps 150% display caret focus, commits once',async t=>{
  const {open,close,invoke,panel,keys,events,permit,pickTarget,helpers}=fixture(t)
  panel.visible=true
  const {child,win,ready}=open()
  await Promise.resolve()
  assert(!win.visible&&panel.visible&&!win.focusable)
  assert.equal(await permit(win,'video'),false)
  win.emit('ready-to-show')
  assert.deepEqual(await ready,{label,autoStart:true,dismissSeconds:5,preview:'always',autoFrame:true})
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
  assert.deepEqual(await ready,{label:'',autoStart:true,dismissSeconds:5,preview:'always',autoFrame:true})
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

for(const [scenario,finalLabel] of [
  ['a changed selection in the same field',label],
  ['a different field','Other - replace 4 characters'],
  ['switching tabs and coming back',label]
]){
  test('Finish captures once after '+scenario+' and writes only to that snapshot',async t=>{
    const {open,pickTarget,invoke,helpers,close}=fixture(t)
    const {child,win,ready}=open()
    win.emit('ready-to-show')
    await ready
    assert.equal(await invoke(win,'bar-destination'),label)
    if(scenario==='switching tabs and coming back')child.emit('exit',1)
    pickTarget() // A repeat alone is not authorization until the renderer confirms Finish.
    assert.equal(helpers.length,1)
    const first=invoke(win,'bar-destination','finish')
    const duplicate=invoke(win,'bar-destination','finish')
    assert(child.killed)
    assert.equal(helpers.length,2)
    assert.equal(await invoke(win,'bar-insert','premature'),false)
    child.emit('exit',1)
    const selected=helpers[1]
    selected.stdout.write(finalLabel+'\n')
    assert.equal(await first,finalLabel)
    assert.equal(await duplicate,finalLabel)
    assert.equal(await invoke(win,'bar-destination','finish'),finalLabel)
    const write=invoke(win,'bar-insert','translated')
    assert.equal(await invoke(win,'bar-destination','finish'),'')
    assert.equal(selected.stdin.read().toString(),Buffer.from('translated').toString('base64')+'\n')
    selected.emit('exit',0)
    assert.equal(await write,true)
    assert.equal(await invoke(win,'bar-insert','duplicate'),false)
    assert.equal(await invoke(win,'bar-destination','finish'),'')
    assert.equal(helpers.length,2)
    assert(!child.stdin.readableLength)
    close(win)
  })
}

for(const late of [false,true]){
  test('Finish supersedes '+(late?'a still-pending opening lookup':'an absent opening field'),async t=>{
    const {pickTarget,windows,helpers,invoke,close}=fixture(t)
    pickTarget()
    const win=windows.at(-1)
    const ready=invoke(win,'bar-ready')
    win.emit('ready-to-show')
    assert.equal((await ready).label,'')
    const hint=invoke(win,'bar-destination')
    if(!late)helpers[0].emit('exit',1)
    const current=invoke(win,'bar-destination','finish')
    helpers[0].stdout.write(label+'\t-1200,60,600,60\n')
    helpers[1].stdout.write('New field\n')
    assert.equal(await hint,'')
    assert.equal(await current,'New field')
    assert.equal(win.x,877,'late opening bounds must not move the bar')
    const write=invoke(win,'bar-insert','completed')
    assert(helpers[1].stdin.readableLength&&!helpers[0].stdin.readableLength)
    helpers[1].emit('exit',0)
    assert.equal(await write,true)
    close(win)
  })
}

test('missing field at Finish never falls back or retries, and an explicit recovery can still insert',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {open,helpers,invoke,keys,close}=fixture(t)
  const {child,win,ready}=open()
  win.emit('ready-to-show')
  await ready
  const lookup=invoke(win,'bar-destination','finish')
  t.mock.timers.tick(5000)
  assert.equal(await lookup,'')
  helpers[1].stdout.write('Stale\n')
  assert.equal(await invoke(win,'bar-destination','finish'),'')
  assert.equal(await invoke(win,'bar-destination'),'')
  assert.equal(await invoke(win,'bar-insert','late result'),false)
  assert(child.killed&&helpers[1].killed&&!child.stdin.readableLength&&!helpers[1].stdin.readableLength)
  await invoke(win,'bar-resize',{width:356,height:180})
  assert.equal(await invoke(win,'bar-destination','finish'),'')
  assert(await invoke(win,'bar-pending',true))
  assert(await invoke(win,'bar-dismiss'))
  assert.equal(await invoke(win,'bar-destination','finish'),'')
  assert.equal(helpers.length,2)
  keys.get(destinationKey)()
  const recovery=helpers[2]
  assert.deepEqual(recovery.args,[String(process.pid),'--paste'])
  assert.equal(await invoke(win,'bar-destination','finish'),'')
  const write=invoke(win,'bar-recover','edited')
  recovery.stdout.write('Fresh\n')
  await new Promise(done=>setImmediate(done))
  assert.equal(recovery.stdin.read().toString(),Buffer.from('edited').toString('base64')+'\n')
  recovery.emit('exit',0)
  assert.equal(await write,true)
  close(win)
})

test('cancel revokes an in-flight Finish capture and its renderer cannot touch a new take',async t=>{
  const {open,invoke,keys,helpers,close}=fixture(t)
  const first=open()
  assert.equal(await invoke(first.win,'bar-destination','finish'),'')
  first.win.emit('ready-to-show')
  await first.ready
  first.win.hide()
  assert.equal(await invoke(first.win,'bar-destination','finish'),'')
  first.win.showInactive()
  assert.equal(await invoke(first.win,'bar-destination','unexpected'),'')
  assert.equal(helpers.length,1)
  const pending=invoke(first.win,'bar-destination','finish')
  keys.get('Escape')()
  close(first.win)
  const next=open()
  next.win.emit('ready-to-show')
  await next.ready
  helpers[1].stdout.write('Late\n')
  assert.equal(await pending,'')
  await assert.rejects(invoke(first.win,'bar-destination','finish'),/Unavailable/)
  await assert.rejects(invoke(first.win,'bar-insert','stale'),/Unavailable/)
  assert(helpers[1].killed&&!helpers[1].stdin.readableLength)
  assert.equal(await invoke(next.win,'bar-destination'),label)
  assert.equal(helpers.length,3)
  assert(!next.child.killed&&!next.child.stdin.readableLength)
  close(next.win)
})

test('losing the field after Finish cannot authorize a new lookup on translation arrival',async t=>{
  const {open,helpers,invoke,close}=fixture(t)
  const {win,ready}=open()
  win.emit('ready-to-show')
  await ready
  const selected=invoke(win,'bar-destination','finish')
  helpers[1].stdout.write(label+'\n')
  assert.equal(await selected,label)
  helpers[1].emit('exit',1)
  assert.equal(await invoke(win,'bar-destination','finish'),'')
  assert.equal(await invoke(win,'bar-insert','late result'),false)
  assert.equal(helpers.length,2)
  assert(helpers.every(child=>!child.stdin.readableLength))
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
    ipcRenderer.invoke=(...args)=>args
    assert.deepEqual(bridge.quickBar.dismiss(),['signflow:bar-dismiss',undefined])
    assert.deepEqual(bridge.quickBar.destination(),['signflow:bar-destination',undefined])
    assert.deepEqual(bridge.quickBar.destination('finish'),['signflow:bar-destination','finish'])
    assert.deepEqual(bridge.quickBar.preview('hide'),['signflow:bar-preview','hide'])
    assert.equal(bridge.quickBar.dismissSeconds,undefined)
    assert.equal(bridge.quickBar.autoFrame,undefined)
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
  assert.deepEqual(await ready,{label:'',autoStart:true,dismissSeconds:5,preview:'always',autoFrame:true})
  f.helpers[0].emit('exit',1)
  assert.equal(await f.invoke(win,'bar-destination'),'')
  assert.equal(await f.invoke(win,'bar-pending',true),false)
  await f.invoke(win,'bar-resize',{width:356,height:200})
  return {...f,win}
}

test('automatic framing defaults on for upgrades and stays independent of camera preview',async t=>{
  const {panel,open,close,invoke,profile}=fixture(t,undefined,'yes')
  const file=resolve(profile,'quick-frame.txt')
  await invoke(panel,'preview',false)
  assert.equal(await invoke(panel,'auto-frame'),true)
  assert.equal(await invoke(panel,'auto-frame','no'),true)
  assert(!existsSync(file))
  for(const enabled of [false,true]){
    assert.equal(await invoke(panel,'auto-frame',enabled),enabled)
    assert.equal(readFileSync(file,'utf8'),enabled?'yes':'no')
    const {win,ready}=open()
    win.emit('ready-to-show')
    const prefs=await ready
    assert.equal(prefs.autoFrame,enabled)
    assert.equal(prefs.preview,'off')
    await assert.rejects(invoke(win,'auto-frame',!enabled),/Unavailable/)
    assert.equal(await invoke(panel,'auto-frame'),enabled)
    close(win)
  }
})

test('a standby bar picks up a framing opt-out at activation',async t=>{
  const {panel,windows,invoke,pickTarget,close}=fixture(t,()=>{})
  const warm=windows.at(-1)
  const ready=invoke(warm,'bar-ready')
  warm.emit('ready-to-show')
  await invoke(panel,'auto-frame',false)
  pickTarget()
  assert.equal((await ready).autoFrame,false)
  close(warm)
})

test('the compact camera preview stays on across shortcuts until Hide is clicked',async t=>{
  const {panel,profile,open,close,invoke}=fixture(t,undefined,'yes')
  const file=resolve(profile,'quick-preview.txt')
  assert.equal(await invoke(panel,'preview'),true)
  const first=open()
  first.win.emit('ready-to-show')
  assert.equal((await first.ready).preview,'always')
  close(first.win)
  await assert.rejects(invoke(first.win,'bar-preview','hide'),/Unavailable/)
  const {win,ready}=open()
  assert.equal(await invoke(win,'bar-preview','hide'),false)
  win.emit('ready-to-show')
  assert.equal((await ready).preview,'always')
  await invoke(win,'bar-resize',{width:164,height:170})
  assert.deepEqual([win.x,win.y,win.width,win.height],[-722,492,164,170])
  assert(!win.isFocused()&&!win.focusable)
  assert.equal(await invoke(win,'bar-pending',true),false)
  for(const action of [true,undefined,'yes','show','seen'])assert.equal(await invoke(win,'bar-preview',action),false)
  await assert.rejects(invoke(win,'preview',true),/Unavailable/)
  await assert.rejects(invoke(panel,'bar-preview','hide'),/Unavailable/)
  assert(!existsSync(file))
  assert.equal(await invoke(win,'bar-preview','hide'),true)
  assert.equal(readFileSync(file,'utf8'),'no')
  assert.equal(await invoke(panel,'preview'),false)
  close(win)
  const next=open()
  next.win.emit('ready-to-show')
  assert.equal((await next.ready).preview,'off')
  close(next.win)
})

test('existing opt-outs survive upgrade and only the editor can turn preview back on',async t=>{
  const {panel,profile,open,close,invoke}=fixture(t)
  const file=resolve(profile,'quick-preview.txt')
  writeFileSync(file,'no')
  const first=open()
  first.win.emit('ready-to-show')
  assert.equal((await first.ready).preview,'off')
  assert.equal(await invoke(panel,'preview'),false)
  assert.equal(await invoke(panel,'preview',true),true)
  assert.equal(await invoke(first.win,'bar-preview','hide'),false)
  assert.equal(readFileSync(file,'utf8'),'yes')
  close(first.win)
  const next=open()
  next.win.emit('ready-to-show')
  assert.equal((await next.ready).preview,'always')
  assert.equal(await invoke(next.win,'bar-preview','hide'),true)
  assert.equal(readFileSync(file,'utf8'),'no')
  close(next.win)
  assert.equal(await invoke(panel,'preview',true),true)
  assert.equal(await invoke(panel,'preview',false),false)
  assert.equal(readFileSync(file,'utf8'),'no')
})

test('malformed and unreadable preview settings fail closed instead of offering preview again',async t=>{
  const {panel,profile,open,close,invoke}=fixture(t)
  const file=resolve(profile,'quick-preview.txt')
  for(const raw of ['','once','true','unknown',null]){
    if(raw===null){rmSync(file);mkdirSync(file)}
    else writeFileSync(file,raw)
    assert.equal(await invoke(panel,'preview'),false)
    const {win,ready}=open()
    win.emit('ready-to-show')
    assert.equal((await ready).preview,'off')
    close(win)
  }
})

test('standby, invisible and expanded bars cannot update preview preferences',async t=>{
  const {panel,windows,invoke,pickTarget,close}=fixture(t,()=>{})
  const win=windows.at(-1)
  const ready=invoke(win,'bar-ready')
  win.emit('ready-to-show')
  await invoke(panel,'preview',true)
  await assert.rejects(invoke(win,'bar-preview','hide'),/Unavailable/)
  pickTarget()
  assert.equal((await ready).preview,'always')
  win.hide()
  assert.equal(await invoke(win,'bar-preview','hide'),false)
  win.showInactive()
  await invoke(win,'bar-resize',{width:356,height:200})
  assert.equal(await invoke(win,'bar-preview','hide'),false)
  assert.equal(await invoke(panel,'preview'),true)
  close(win)
})

test('only the editor can persist a supported dismissal delay, including never',async t=>{
  const {panel,profile,open,close,invoke}=fixture(t)
  const file=resolve(profile,'quick-dismiss.txt')
  assert.equal(await invoke(panel,'dismiss-seconds'),5)
  for(const invalid of ['','n/a','7','10x','-1']){
    writeFileSync(file,invalid)
    assert.equal(await invoke(panel,'dismiss-seconds'),5)
  }
  for(const value of [0,3,5,10,15,30,60]){
    assert.equal(await invoke(panel,'dismiss-seconds',value),value)
    assert.equal(readFileSync(file,'utf8'),String(value))
    assert.equal(await invoke(panel,'dismiss-seconds'),value)
  }
  for(const invalid of [false,null,'3',2,4.9,61,NaN,Infinity]){
    await invoke(panel,'dismiss-seconds',invalid)
    assert.equal(readFileSync(file,'utf8'),'60')
  }
  const {win,ready}=open()
  win.emit('ready-to-show')
  assert.equal((await ready).dismissSeconds,60)
  await assert.rejects(invoke(win,'dismiss-seconds',3),/Unavailable/)
  await assert.rejects(invoke(panel,'bar-dismiss'),/Unavailable/)
  assert.equal(await invoke(panel,'dismiss-seconds'),60)
  close(win)
})

test('the never setting reaches a preloaded bar at activation and blocks even an armed review',async t=>{
  const {panel,windows,invoke,pickTarget,close,helpers}=fixture(t,()=>{})
  const win=windows.at(-1)
  const ready=invoke(win,'bar-ready')
  win.emit('ready-to-show')
  await invoke(panel,'dismiss-seconds',0)
  await assert.rejects(invoke(win,'bar-dismiss'),/Unavailable/)
  pickTarget()
  assert.equal((await ready).dismissSeconds,0)
  helpers[0].emit('exit',1)
  await invoke(win,'bar-resize',{width:356,height:200})
  assert(await invoke(win,'bar-pending',true))
  assert.equal(await invoke(win,'bar-dismiss'),false)
  assert(win.isVisible())
  close(win)
})

test('dismissal requires a review with a hotkey and no usable original target',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {open,invoke,keys,close}=fixture(t)
  const {win,child,ready}=open()
  win.emit('ready-to-show')
  await ready
  assert.equal(await invoke(win,'bar-dismiss'),false)
  await invoke(win,'bar-resize',{width:356,height:200})
  assert.equal(await invoke(win,'bar-dismiss'),false)
  assert(await invoke(win,'bar-pending',true))
  assert.equal(await invoke(win,'bar-dismiss'),false)
  assert(win.isVisible()&&keys.has('Escape')&&keys.has(destinationKey))
  t.mock.timers.tick(5*60*1000)
  assert(child.killed&&!child.stdin.readableLength)
  assert(await invoke(win,'bar-dismiss'))
  assert(!win.isVisible()&&!keys.has('Escape')&&keys.has(destinationKey))
  close(win)
})

test('a hidden review resumes without stealing focus and consumes exactly one fresh destination',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {keys,helpers,events,invoke,win,close,permit,sessions}=await review(t)
  const escape=keys.get('Escape')
  assert(await invoke(win,'bar-pending',true))
  assert(await invoke(win,'bar-dismiss'))
  assert(!win.isVisible()&&!keys.has('Escape'))
  assert.equal(await invoke(win,'bar-dismiss'),false)
  assert.equal(await permit(win,'video'),false)
  assert.equal(sessions.get('signflow-bar').check(win.webContents,'media','app://signflow',
    {isMainFrame:true,mediaType:'video'}),false)
  win.emit('blur')
  escape()
  assert.equal(await invoke(win,'bar-recover','unsolicited'),false)
  assert.equal(helpers.length,1)
  const restore=keys.get(destinationKey)
  t.mock.timers.tick(119999)
  events.length=0
  restore()
  restore()
  assert(!keys.has(destinationKey)&&keys.has('Escape'))
  assert(win.isVisible()&&!win.isFocused()&&events.includes('showInactive'))
  assert.equal(events.filter(k=>k==='signflow:destination').length,1)
  assert.equal(helpers.length,2)
  const destination=helpers[1]
  assert.equal(await invoke(win,'bar-dismiss'),false)
  const write=invoke(win,'bar-recover','Kept draft')
  assert.equal(await invoke(win,'bar-recover','duplicate'),false)
  t.mock.timers.tick(1)
  assert(win.isVisible()&&!destination.killed)
  destination.stdout.write(label+'\n')
  await new Promise(done=>setImmediate(done))
  assert.equal(destination.stdin.read().toString(),Buffer.from('Kept draft').toString('base64')+'\n')
  destination.emit('exit',0)
  assert.equal(await write,true)
  close(win)
  restore()
  assert.equal(helpers.length,2)
  assert.equal(keys.size,0)
})

test('a dismissed draft expires in two minutes and stale gestures cannot revive it',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {keys,helpers,events,invoke,win}=await review(t)
  assert(await invoke(win,'bar-pending',true))
  const stale=keys.get(destinationKey)
  assert(await invoke(win,'bar-dismiss'))
  t.mock.timers.tick(119999)
  assert.equal(keys.get(destinationKey),stale)
  t.mock.timers.tick(1)
  assert.equal(keys.size,0)
  stale()
  await assert.rejects(invoke(win,'bar-recover','expired'),/Unavailable/)
  assert(!win.isVisible()&&!events.includes('signflow:destination'))
  assert.equal(helpers.length,1)
  t.mock.timers.tick(600)
  assert(win.isDestroyed())
})

test('starting a new take supersedes the hidden review and revokes its shortcuts and timer',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {keys,events,helpers,invoke,win,open,close}=await review(t)
  assert(await invoke(win,'bar-pending',true))
  const stale=keys.get(destinationKey)
  assert(await invoke(win,'bar-dismiss'))
  const next=open()
  assert.notEqual(next.win,win)
  next.win.emit('ready-to-show')
  assert.equal((await next.ready).label,label)
  assert(next.win.isVisible()&&!keys.has(destinationKey)&&keys.has('Escape'))
  stale()
  await assert.rejects(invoke(win,'bar-recover','stale'),/Unavailable/)
  t.mock.timers.tick(120000)
  assert(win.isDestroyed()&&next.win.isVisible()&&!events.includes('signflow:repeat'))
  assert.equal(helpers.length,2)
  assert(!next.child.killed&&!next.child.stdin.readableLength)
  close(next.win)
})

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
  assert.equal(await invoke(win,'bar-dismiss'),false)
  assert(win.isVisible())
  keys.delete(destinationKey)
  assert(await invoke(win,'bar-pending',true))
  const stale=keys.get(destinationKey)
  assert(await invoke(win,'bar-dismiss'))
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

for(const mac of [false,true])for(const manual of [false,true])test((mac?'Mac':'Windows')+' draft '+(manual?'button':'shortcut')+' keeps the panel visible and commits once without a paste helper',async t=>{
  const {panel,windows,pickTarget,invoke,helpers,close,events,keys,permit}=fixture(t,()=>{},manual?'no':undefined,mac)
  const sent=[]
  panel.webContents.send=(channel,value)=>sent.push([channel,value])
  panel.visible=panel.focused=true
  assert.equal(await invoke(panel,'draft-start'),false)
  await invoke(panel,'draft-focus',true)
  if(manual)assert(await invoke(panel,'draft-start'))
  else pickTarget()
  const win=windows.at(-1)
  assert.notEqual(win,panel)
  assert.deepEqual(sent,[['signflow:draft',{id:1,phase:'start'}]])
  const ready=invoke(win,'bar-ready')
  win.emit('ready-to-show')
  const options=await ready
  assert(options.draft&&options.autoStart)
  assert(await permit(win,'video'))
  assert(!await permit(win,'audio'))
  if(mac)assert(win.type==='panel'&&win.floating&&win.allSpaces&&win.acceptFirstMouse)
  assert(win.x<0,'Use the display containing the editor, even with the pointer elsewhere')
  assert(panel.isVisible()&&panel.isFocused()&&win.isVisible()&&!win.isFocused())
  assert.equal(await invoke(win,'bar-destination'),'Your draft')
  assert.equal(await invoke(win,'bar-insert','Early'),false)
  pickTarget()
  assert(events.includes('signflow:repeat'))
  assert.equal(await invoke(win,'bar-destination','finish'),'Your draft')
  assert.equal(await invoke(win,'bar-insert',''),false)
  assert.equal(await invoke(win,'bar-pending',true),false)
  assert.equal(await invoke(win,'bar-recover','wrong'),false)
  const inserted=invoke(win,'bar-insert','At the caret')
  assert.deepEqual(sent.at(-1),['signflow:draft',{id:1,phase:'insert',text:'At the caret'}])
  await assert.rejects(invoke(win,'draft-received',{id:1,ok:true}),/Unavailable/)
  await invoke(panel,'draft-received',{id:0,ok:false})
  await invoke(panel,'draft-received',{id:1,ok:true})
  assert(await inserted)
  assert.equal(await invoke(win,'bar-insert','duplicate'),false)
  close(win)
  assert.deepEqual(sent.at(-1),['signflow:draft',{id:1,phase:'end'}])
  assert(!helpers.length&&!keys.has(destinationKey)&&panel.isVisible())
})

test('a canceled draft take cannot be reused or redirected into another app',async t=>{
  const {panel,windows,pickTarget,invoke,helpers,close}=fixture(t,()=>{})
  panel.visible=panel.focused=true
  await invoke(panel,'draft-focus',true)
  pickTarget()
  const win=windows.at(-1)
  const ready=invoke(win,'bar-ready')
  win.emit('ready-to-show')
  await ready
  panel.emit('minimize')
  await assert.rejects(invoke(win,'bar-insert','Late'),/Unavailable/)
  close(win)
  assert(!helpers.length)
})

test('a shortcut from the editor cannot target the field revealed after hiding it',async t=>{
  const {panel,pickTarget,windows,helpers,invoke,close}=fixture(t)
  panel.visible=panel.focused=true
  pickTarget()
  const win=windows.at(-1)
  const ready=invoke(win,'bar-ready')
  win.emit('ready-to-show')
  assert.deepEqual(await ready,{label:'',autoStart:true,dismissSeconds:5,preview:'always',autoFrame:true})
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
  assert.deepEqual(await ready,{autoStart:true,label:'',dismissSeconds:5,preview:'always',autoFrame:true})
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

test('a parked shortcut picks up the next saved model and the panel reports the issued model',async t=>{
  const requests=[]
  const proxy=async(req,visible,signal,model,report)=>{
    assert(visible)
    requests.push(model)
    report('iris.5.glance')
    return new Response(null,{status:200})
  }
  const {open,panel,invoke,profile,sessions}=fixture(t,proxy)
  assert.equal(await invoke(panel,'signing-model'),'iris.5.view')
  assert.equal(await invoke(panel,'effective-model'),'')
  const file=resolve(profile,'signing-model.txt')
  writeFileSync(file,'other')
  assert.equal(await invoke(panel,'signing-model'),'iris.5.view')
  await assert.rejects(invoke(panel,'signing-model','other'),/Unsupported/)
  assert.equal(await invoke(panel,'signing-model','iris.5.gaze'),'iris.5.gaze')
  assert.equal(readFileSync(file,'utf8'),'iris.5.gaze')
  panel.visible=true
  const session={url:'app://signflow/api/session',method:'POST'}
  await sessions.get('persist:signflow').protocol.request(session)
  assert.equal(await invoke(panel,'effective-model'),'iris.5.glance')
  await invoke(panel,'signing-model','iris.5.glimpse')
  const {win,ready}=open()
  win.emit('ready-to-show')
  await ready
  await assert.rejects(invoke(win,'signing-model','iris.5.glance'),/Unavailable/)
  await sessions.get('signflow-bar').protocol.request(session)
  assert.deepEqual(requests,['iris.5.gaze','iris.5.glimpse'])
})

// Canned model responses keep ASL text, planner requests and launches fully
// offline. Validation, cancellation, context and the Electron gates stay real.
const openModel=(destinations,browser='')=>({kind:'open',destinations,browser})
const replies=new Map([
  ['Open Notepad',openModel(['Notepad'])],['Open Calculator',openModel(['Calculator'])],
  ['Open Notepad and Calculator',openModel(['Notepad','Calculator'])],
  ['Open Notepad, Calculator and Paint',openModel(['Notepad','Calculator','Paint'])],
  ['Go to Chrome, open Gmail',openModel(['Gmail'],'Chrome')],
  ['Go to Chrome, open Gmail.',openModel(['Gmail'],'Chrome')],
  ['Search Gmail for flights',{kind:'search',engine:'gmail',query:'flights',browser:''}],
  ['What can I do?',{kind:'answer',message:'Try asking for a drawing.'}],
  ['Click Exit',{kind:'click',control:'Exit',style:'circle'}],
  ['Choose settings',{kind:'click',control:'Settings',style:'circle'}]
])
async function model(text,mode,context){
  if(mode!=='command')return {kind:'search',engine:mode,query:text,browser:''}
  if(text==='Open Calendar there'&&context?.browser)return openModel(['Google Calendar'],context.browser)
  if(text==='Offline')throw Error('sensitive error')
  return replies.get(text)??{kind:'unsupported'}
}
async function commandBar(t,mode='command',onLaunch=async()=>{},live=false,mac=false){
  const context=fixture(t,()=>{},undefined,mac)
  // Most of these tests cover the one-request bar. A live session, which
  // stays open for further requests, has its own test.
  if(!live)writeFileSync(resolve(context.profile,'nova-follow-ups.txt'),'no')
  const {panel,windows,invoke}=context
  const launched=[],requests=[]
  const planner={reply:model}
  t.mock.method(require('../apps/desktop/dive.cjs'),'interpret',async(text,mode,context,signal)=>{
    requests.push({text,mode,context,signal})
    return planner.reply(text,mode,context,signal)
  })
  t.mock.method(require('../apps/desktop/dive.cjs'),'launch',async step=>{
    launched.push(step.label)
    await onLaunch(step)
  })
  const win=windows.at(-1)
  const ready=invoke(win,'bar-ready')
  win.emit('ready-to-show')
  await new Promise(done=>setImmediate(done))
  await assert.rejects(invoke(win,'bar-dive-plan','Open Gmail'),/Unavailable/)
  assert.equal(await invoke(panel,'dive-start',mode),false)
  panel.visible=panel.focused=true
  assert.equal(await invoke(panel,'dive-start','unknown'),false)
  assert.equal(await invoke(panel,'dive-start',mode),true)
  assert.equal((await ready).dive,mode)
  assert(!panel.isVisible()&&win.isVisible()&&!win.isFocused())
  assert.equal(await invoke(win,'bar-dive-plan','Open Gmail'),null)
  assert.equal(await invoke(win,'bar-destination','finish'),'')
  assert.deepEqual(requests,[])
  return {...context,win,launched,requests,planner}
}

test('Hidden keyboard entry cannot open the camera, mint a signing session or bypass planner approval',async t=>{
  const f=fixture(t,()=>assert.fail('Unexpected signing request'))
  const {windows,invoke,keys,permit,helpers,sessions,syncTypedShortcut}=f
  const typedKey='Ctrl+Shift+Alt+Space'
  f.preference('no')
  syncTypedShortcut()
  assert(!keys.has(typedKey))
  f.preference('yes')
  syncTypedShortcut()
  const enter=keys.get(typedKey)
  const win=windows.at(-1)
  win.emit('ready-to-show')
  const ready=invoke(win,'bar-ready')
  await new Promise(resolve=>setImmediate(resolve))
  assert(enter())
  assert(!enter(),'A repeated shortcut cannot replace the active session')
  assert.deepEqual(await ready,{dive:'command',typed:true,label:'',autoStart:true,dismissSeconds:5,preview:'always',autoFrame:true})
  assert.equal(await permit(win,'video'),false)
  const session=sessions.get('signflow-bar')
  for(const url of ['/api/session','/api/local/status']){
    const response=await session.protocol.request({url:'app://signflow'+url,method:'POST'})
    assert.equal(response.status,403)
  }
  const planner=require('../apps/desktop/dive.cjs')
  const interpret=t.mock.method(planner,'interpret',model)
  const launch=t.mock.method(planner,'launch',async()=>{})
  const plan=()=>invoke(win,'bar-dive-plan','Search Gmail for flights')
  assert.equal(await plan(),null)
  await invoke(win,'bar-resize',{width:356,height:220})
  assert(win.focusable&&win.isFocused())
  assert.equal(await invoke(win,'bar-insert','Hi'),false)
  assert.equal(helpers.length,0)
  assert.equal(interpret.mock.callCount(),0)
  await invoke(win,'bar-resize',{width:164,height:44})
  assert(!win.focusable&&!win.isFocused())
  const action=await plan()
  assert(action.review)
  assert.deepEqual(interpret.mock.calls[0].arguments.slice(0,2),['Search Gmail for flights','command'])
  const run=()=>invoke(win,'bar-dive-run',action.id)
  await assert.rejects(run(),/Unavailable/)
  assert.equal(launch.mock.callCount(),0)
  await invoke(win,'bar-resize',{width:356,height:220})
  assert.deepEqual(await run(),{count:1})
  await assert.rejects(run(),/Unavailable/)
  assert.equal(launch.mock.callCount(),1)
  f.close(win)
  f.preference('no')
  syncTypedShortcut()
  assert(!keys.has(typedKey))
  assert(!enter())
})

test('Nova routes signed searches to query review without screen control or a separate mode',async t=>{
  const {invoke,win,planner,launched,screenService,talk,close}=await commandBar(t,'command',undefined,true)
  screenService.mock.mockImplementation(async()=>true)
  for(const text of ['Search YouTube for cooking videos','Please search YouTube for cooking videos','Find cooking videos on YouTube']){
    planner.reply=()=>({kind:'search',engine:'youtube',query:'cooking videos',browser:''})
    const result=await invoke(win,'bar-dive-plan',text)
    assert(result.review)
    assert.deepEqual(result.labels,['Search YouTube for “cooking videos”'])
  }
  assert.equal(talk.mock.callCount(),0)
  assert.deepEqual(launched,[])
  planner.reply=()=>openModel(['Notepad'])
  assert.equal(await invoke(win,'bar-dive-plan','Search for Notepad'),null)
  close(win)
})

test('Flow Dive uses only the latest validated plan from this finished bar and runs it once',async t=>{
  const {invoke,panel,win,helpers,launched,close}=await commandBar(t)
  const plan=text=>invoke(win,'bar-dive-plan',text)
  const run=id=>invoke(win,'bar-dive-run',id)
  const first=await plan('Open Notepad')
  assert.equal(await plan({steps:[{label:'Open Gmail'}]}),null)
  await assert.rejects(run(first.id),/Unavailable/)
  const stale=await plan('Open Calculator')
  const current=await plan('Go to Chrome, open Gmail')
  assert.deepEqual(current,{id:current.id,labels:['Open Gmail in Chrome'],review:false})
  assert.notEqual(stale.id,current.id)
  for(const forged of [stale.id,undefined,'forged',{id:current.id,url:'https://example.invalid'}]){
    await assert.rejects(run(forged),/Unavailable/)
  }
  await assert.rejects(invoke(panel,'bar-dive-run',current.id),/Unavailable/)
  assert.deepEqual(launched,[])
  const pending=run(current.id)
  await assert.rejects(run(current.id),/Unavailable/)
  assert.deepEqual(await pending,{count:1})
  assert.equal(await plan('Open Notepad'),null)
  await assert.rejects(run(current.id),/Unavailable/)
  await invoke(win,'bar-resize',{width:356,height:150})
  assert(!win.isFocused()&&!win.focusable,'Receipt must not steal focus from the launched app')
  close(win)
  await assert.rejects(run(current.id),/Unavailable/)
  assert.deepEqual(launched,['Open Gmail in Chrome'])
  assert.equal(helpers.length,0)
})

for(const [mode,query,expected] of [
  ['command','Search Gmail for flights','Search Gmail for “flights”'],
  ['youtube','Open Gmail','Search YouTube for “Open Gmail”']
]){
  test('Flow Dive '+mode+' keeps query text in review and cannot claim an insertion shortcut',async t=>{
    const {win,keys,helpers,invoke,launched,close}=await commandBar(t,mode)
    const action=await invoke(win,'bar-dive-plan',query)
    assert(action.review)
    assert.deepEqual(action.labels,[expected])
    await assert.rejects(invoke(win,'bar-dive-run',action.id),/Unavailable/)
    assert.deepEqual(launched,[])
    await invoke(win,'bar-resize',{width:356,height:200})
    assert(win.isFocused())
    assert.equal(await invoke(win,'bar-pending',true),false)
    assert.equal(await invoke(win,'bar-dismiss'),false)
    assert.equal(await invoke(win,'bar-insert',query),false)
    assert.equal(await invoke(win,'bar-recover',query),false)
    assert(!keys.has(destinationKey)&&!helpers.length)
    assert.deepEqual(await invoke(win,'bar-dive-run',action.id),{count:1})
    assert.deepEqual(launched,[expected])
    close(win)
  })
}

test('Escape prevents launches before a handoff and stops the remaining steps during one',async t=>{
  const gate=Promise.withResolvers()
  const {invoke,keys,win,launched,close}=await commandBar(t,'command',()=>gate.promise)
  const action=await invoke(win,'bar-dive-plan','Open Notepad and Calculator')
  const run=invoke(win,'bar-dive-run',action.id)
  assert.deepEqual(launched,['Open Notepad'])
  keys.get('Escape')()
  gate.resolve()
  assert.deepEqual(await run,{count:1})
  assert.deepEqual(launched,['Open Notepad'])
  await assert.rejects(invoke(win,'bar-dive-run',action.id),/Unavailable/)
  close(win)
})

test('A canceled Flow Dive plan cannot run in the canceled bar or a later dictation bar',async t=>{
  const {invoke,keys,win,launched,close,open}=await commandBar(t)
  const action=await invoke(win,'bar-dive-plan','Open Notepad')
  keys.get('Escape')()
  await assert.rejects(invoke(win,'bar-dive-run',action.id),/Unavailable/)
  close(win)
  const ordinary=open()
  ordinary.win.emit('ready-to-show')
  assert.equal((await ordinary.ready).dive,undefined)
  assert.equal(await invoke(ordinary.win,'bar-dive-plan','Open Notepad'),null)
  await assert.rejects(invoke(ordinary.win,'bar-dive-run',action.id),/Unavailable/)
  const inserted=invoke(ordinary.win,'bar-insert','Open Notepad')
  assert.equal(ordinary.child.stdin.read().toString(),Buffer.from('Open Notepad').toString('base64')+'\n')
  ordinary.child.emit('exit',0)
  assert.equal(await inserted,true)
  assert.deepEqual(launched,[])
  close(ordinary.win)
})

test('Flow Dive reports partial handoff counts without exposing local errors or retrying',async t=>{
  const {invoke,win,launched,close}=await commandBar(t,'command',async step=>{
    if(step.label==='Open Calculator')throw Object.assign(Error('Private path'),{code:'app_missing'})
  })
  const action=await invoke(win,'bar-dive-plan','Open Notepad, Calculator and Paint')
  const result=await invoke(win,'bar-dive-run',action.id)
  assert.equal(result.count,1)
  assert.match(result.error,/app/i)
  assert.doesNotMatch(result.error,/Private path/)
  await assert.rejects(invoke(win,'bar-dive-run',action.id),/Unavailable/)
  assert.deepEqual(launched,['Open Notepad','Open Calculator'])
  close(win)
})

test('Flow Dive honors disabled shortcuts even when the editor is foreground',async t=>{
  const {panel,windows,invoke,helpers,keys}=fixture(t,()=>{},'no')
  panel.visible=panel.focused=true
  assert.equal(await invoke(panel,'dive-start','command'),false)
  assert.equal(await invoke(panel,'dive-start','google'),false)
  assert.equal(windows.length,1)
  assert(!helpers.length&&!keys.size)
})

test('A signed follow-up resolves one recent destination and expires without carrying queries',async t=>{
  const {win,invoke,panel,windows,launched,requests}=await commandBar(t)
  const first=await invoke(win,'bar-dive-plan','Go to Chrome, open Gmail.')
  t.mock.timers.enable({apis:['setTimeout']})
  await invoke(win,'bar-dive-run',first.id)
  panel.visible=panel.focused=true
  assert.equal(await invoke(panel,'dive-start','command'),true)
  const next=windows.at(-1)
  const ready=invoke(next,'bar-ready')
  next.emit('ready-to-show')
  await ready
  await invoke(next,'bar-destination','finish')
  const follow=await invoke(next,'bar-dive-plan','Open Calendar there')
  assert.deepEqual(requests[1].context,{site:'Gmail',browser:'Chrome'})
  assert.deepEqual(follow.labels,['Open Google Calendar in Chrome'])
  assert.equal(follow.review,false)
  t.mock.timers.tick(60001)
  assert.equal(await invoke(next,'bar-dive-plan','Open Calendar there'),null)
  assert.equal(requests[2].context,undefined)
  assert.deepEqual(launched,['Open Gmail in Chrome'])
})

test('A model reply, invalid tool or unavailable planner revokes earlier plans and never runs',async t=>{
  const {win,invoke,launched,close}=await commandBar(t)
  const plan=text=>invoke(win,'bar-dive-plan',text)
  const first=await plan('Open Notepad')
  assert.deepEqual(await plan('What can I do?'),{message:'Try asking for a drawing.'})
  await assert.rejects(invoke(win,'bar-dive-run',first.id),/Unavailable/)
  assert.equal(await plan('Unsupported'),null)
  const offline=await plan('Offline')
  assert.deepEqual(Object.keys(offline),['message'])
  assert.doesNotMatch(offline.message,/sensitive/)
  await assert.rejects(invoke(win,'bar-dive-run',undefined),/Unavailable/)
  assert.deepEqual(launched,[])
  close(win)
})

test('Replacement and cancellation abort pending models even when a late reply ignores the signal',async t=>{
  const {win,invoke,keys,requests,planner,launched,close}=await commandBar(t)
  const delayed=Promise.withResolvers()
  planner.reply=text=>text==='Delayed'?delayed.promise:replies.get(text)
  const old=invoke(win,'bar-dive-plan','Delayed')
  await new Promise(resolve=>setImmediate(resolve))
  const current=await invoke(win,'bar-dive-plan','Open Calculator')
  assert(requests[0].signal.aborted)
  const pending=invoke(win,'bar-dive-plan','Delayed')
  await new Promise(resolve=>setImmediate(resolve))
  keys.get('Escape')()
  assert(requests[2].signal.aborted)
  delayed.resolve(openModel(['Gmail']))
  assert.equal(await old,null)
  assert.equal(await pending,null)
  await assert.rejects(invoke(win,'bar-dive-run',current.id),/Unavailable/)
  assert.deepEqual(launched,[])
  close(win)
})

test('An automatic Windows navigation click rechecks its original native identity exactly once and never launches an app',async t=>{
  const {win,invoke,launched,close}=await commandBar(t)
  const ink=require('../apps/desktop/ink.cjs')
  const snapshot='12,20,100,45,150,1000,42.10',events=[]
  t.mock.method(ink,'locate',async(label,signal,verify)=>{
    events.push([label,verify])
    return snapshot
  })
  t.mock.method(ink,'createInk',()=>({
    show:async(v,rect)=>events.push([v.kind,rect]),clear:()=>events.push('clear')
  }))
  assert.equal(await invoke(win,'bar-dive-plan','Click Exit'),null)
  assert.deepEqual(events,[])
  const proposal=await invoke(win,'bar-dive-plan','Choose settings')
  assert.deepEqual(proposal,{id:proposal.id,labels:['Click Settings'],review:false,click:true,confirmKey:false})
  assert.deepEqual(events,[['Settings',undefined],['click',snapshot]])
  assert.deepEqual(await invoke(win,'bar-dive-run',proposal.id),{count:1})
  assert.deepEqual(events.slice(2),['clear',['Settings',snapshot]])
  await assert.rejects(invoke(win,'bar-dive-run',proposal.id),/Unavailable/)
  assert.deepEqual(launched,[])
  close(win)
})

test('Windows editor uses normal window stacking while only overlays float',async t=>{
  const {panel,open,close}=fixture(t)
  assert.equal(panel.alwaysOnTop,false)
  const {win,ready}=open()
  win.emit('ready-to-show')
  await ready
  assert.equal(win.alwaysOnTop,true)
  close(win)
})

test('custom recovery is advertised on activation and only registered for pending drafts',async t=>{
  const {panel,invoke,open,keys,close}=fixture(t)
  panel.focused=true
  const key='Ctrl+Shift+F8'
  const change=value=>invoke(panel,'action-keys',{id:'recover',value})
  assert.equal(await change('Ctrl+Alt+Space'),false)
  assert.equal((await change(key)).recover,key)
  assert(!keys.has(key))
  panel.blur()
  const {win,ready}=open()
  win.emit('ready-to-show')
  assert.deepEqual((await ready).actionKeys,{recover:key})
  assert.equal(await change('Ctrl+Shift+F9'),false)
  await invoke(win,'bar-resize',{width:356,height:200})
  assert(await invoke(win,'bar-pending',true))
  assert(keys.has(key)&&!keys.has(destinationKey))
  close(win)
  assert(!keys.has(key))
})

test('recording a Windows shortcut never starts a live command in the focused editor',async t=>{
  const {panel,invoke,keys,events,windows}=fixture(t,()=>assert.fail('Unexpected live request'))
  panel.visible=panel.focused=true
  const windowsBefore=windows.length
  await invoke(panel,'record-shortcut',true)
  assert(await invoke(panel,'action-keys',{id:'dive',value:'Ctrl+Alt+J'}))
  keys.get('Ctrl+Alt+J')()
  assert.equal(events.at(-1),'signflow:recorded')
  assert.equal(windows.length,windowsBefore)
  assert.equal(await invoke(panel,'action-keys',{id:'recover',value:'Ctrl+Alt+J'}),false)
  await invoke(panel,'record-shortcut',false)
})

test('the Windows Flow Dive shortcut summons Nova for one command when idle display is off',async t=>{
  const {panel,invoke,keys,windows,close}=fixture(t,()=>assert.fail('Unexpected live request'))
  let options,visible=false
  t.mock.method(require('../apps/desktop/mascot.cjs'),'createMascot',config=>{
    options=config
    return {anchor:()=>({x:400,y:520}),show(){visible=config.enabled()},hide(){visible=false},say(){}}
  })
  require('../apps/desktop/main.cjs').initMascot()
  panel.visible=panel.focused=true
  await invoke(panel,'dive-mascot',false)
  assert.equal(options.enabled(),false)
  assert(await invoke(panel,'action-keys',{id:'dive',value:'Ctrl+Alt+J'}))
  keys.get('Ctrl+Alt+J')()
  assert(options.active())
  const win=windows.at(-1)
  assert.notEqual(win,panel)
  win.emit('ready-to-show')
  assert.equal((await invoke(win,'bar-ready')).dive,'command')
  assert(win.isVisible()&&!visible)
  await invoke(win,'bar-resize',{width:164,height:202})
  assert.equal(win.x+win.width/2,400)
  assert.equal(win.y+win.height-47,520)
  close(win)
  assert.equal(visible,false)
  assert.equal(options.enabled(),false)
})

test('“Open Settings” has no local shortcut: Nova takes it as a goal and observes the screen before any input',async t=>{
  const {win,invoke,requests,close,screenService}=await commandBar(t)
  screenService.mock.mockImplementation(async()=>true)
  const opened=[]
  require('electron').shell={openExternal:async uri=>opened.push(uri)}
  const nova=require('../apps/desktop/nova.cjs')
  const tasks=[]
  t.mock.method(nova,'advance',async task=>{tasks.push({...task});return {done:'Settings is open',completed:true}})
  for(const text of ['can you open settings?','Open Notepad then type Hello','Press Delete']){
    const action=await invoke(win,'bar-dive-plan',text)
    assert.deepEqual({...action,id:0},{id:0,labels:['Start computer control'],review:false,computer:true,visual:true,goal:text})
    assert.equal(tasks.length,0)
  }
  const action=await invoke(win,'bar-dive-plan','can you open settings?')
  assert.equal((await invoke(win,'bar-dive-run',action.id)).message,'Settings is open')
  assert.deepEqual(tasks[0].queue,[])
  assert.deepEqual(opened,[])
  assert.deepEqual(requests,[])
  await assert.rejects(invoke(win,'bar-dive-run',action.id),/Unavailable/)
  close(win)
})

for(const mac of [false,true])test('Dragging Nova to another display on '+(mac?'Mac':'Windows')+' keeps the header in place as the conversation grows',async t=>{
  const {win,invoke,close}=await commandBar(t,'command',async()=>{},true,mac)
  if(mac)assert(win.floating&&win.allSpaces&&win.acceptFirstMouse)
  const resize=height=>invoke(win,'bar-resize',{width:308,height,live:true})
  await resize(240)
  win.getBounds=()=>({x:-800,y:300,width:308,height:240})
  win.emit('will-move',{},win.getBounds())
  win.emit('moved')
  await resize(310)
  assert.deepEqual([win.x,win.y],[-800,300])
  await resize(420)
  assert.deepEqual([win.x,win.y],[-800,260])
  // A programmatic resize can emit moved, without a user will-move.
  win.getBounds=()=>({x:-800,y:260,width:308,height:420})
  win.emit('moved')
  await resize(240)
  assert.deepEqual([win.x,win.y,win.focusable],[-800,300,false])
  close(win)
})

test('A live session answers conversation without the screen and takes another request after a task',async t=>{
  const f=await commandBar(t,'command',async()=>{},true)
  const {win,invoke,close,talk}=f
  f.screenService.mock.mockImplementation(async()=>true)
  const nova=require('../apps/desktop/nova.cjs')
  const advance=t.mock.method(nova,'advance',async()=>({done:'Settings is open',completed:true}))
  talk.mock.mockImplementation(async text=>text==='Hi'?{kind:'reply',reply:'Hello!'}:{kind:'task',reply:'Looking.'})
  assert.deepEqual(await invoke(win,'bar-dive-plan','Hi'),{message:'Hello!'})
  assert.equal(advance.mock.callCount(),0)
  const first=await invoke(win,'bar-dive-plan','Is Bluetooth on?')
  assert(first.computer&&first.ack==='Looking.')
  assert.deepEqual(talk.mock.calls[1].arguments[1],['User: Hi','Nova: Hello!'])
  assert.equal((await invoke(win,'bar-dive-run',first.id)).message,'Settings is open')
  // A plain action skips the conversation check and the same bar carries on.
  const second=await invoke(win,'bar-dive-plan','Open Notepad')
  assert(second.computer&&!second.ack)
  assert.equal(talk.mock.callCount(),2)
  assert.equal((await invoke(win,'bar-dive-run',second.id)).message,'Settings is open')
  assert.deepEqual(await invoke(win,'bar-dive-plan','Hi'),{message:'Hello!'})
  close(win)
})

async function computerBar(t){
  const f=await commandBar(t,'command',async()=>{},true)
  const {win,invoke}=f
  f.screenService.mock.mockImplementation(async()=>true)
  const plan=await invoke(win,'bar-dive-plan','Find the Bluetooth switch')
  assert(plan.visual&&!plan.review)
  assert.equal(await invoke(win,'bar-nova-watch','wrong-id'),false)
  assert.equal(await invoke(win,'bar-nova-watch',plan.id),true)
  return {...f,plan,follow:value=>invoke(win,'bar-nova-follow',value)}
}
test('Nova only revokes the live task after a replacement is understood',async t=>{
  const {win,invoke,plan,close,follow}=await computerBar(t)
  const gate=Promise.withResolvers()
  const nova=require('../apps/desktop/nova.cjs')
  let interrupted
  const blocked=t.mock.method(nova,'advance',async(task,{signal})=>{
    interrupted=signal
    return gate.promise
  })
  const classify=t.mock.method(nova,'follow',async()=>'replace')
  const pending=invoke(win,'bar-dive-run',plan.id)
  assert.equal(await follow(null),'listening')
  assert(!interrupted.aborted)
  assert.equal(classify.mock.callCount(),0)
  assert.equal(await follow('Actually open Settings instead'),'replace')
  assert(interrupted.aborted)
  blocked.mock.restore()
  const replacement=await invoke(win,'bar-dive-plan','Actually open Settings instead')
  assert(!replacement.review&&replacement.visual)
  assert.deepEqual(replacement.labels,['Start computer control'])
  gate.resolve({done:'Late result'})
  assert.deepEqual(await pending,{count:0,superseded:true})
  await assert.rejects(invoke(win,'bar-dive-run',plan.id),/Unavailable/)
  close(win)
})

test('Nova keeps navigating during signing and starts YouTube only after completing Bluetooth',async t=>{
  const {win,invoke,plan,close,follow}=await computerBar(t)
  const gate=Promise.withResolvers()
  const lastStep=Promise.withResolvers()
  const classify=Promise.withResolvers()
  const nova=require('../apps/desktop/nova.cjs')
  const goals=[]
  const youtube='After you’re done, open YouTube in Chrome'
  t.mock.method(nova,'advance',async(task,{signal})=>{
    assert(!signal.aborted)
    goals.push(task.goal)
    if(goals.length===1){
      await gate.promise
      return {step:{kind:'key',value:'tab'},label:'Press tab',target:{}}
    }
    if(goals.length===2)lastStep.resolve()
    return {done:task.goal,completed:true}
  })
  t.mock.method(nova,'follow',async(task,text)=>text===youtube?classify.promise:'continue')
  const pending=invoke(win,'bar-dive-run',plan.id)
  assert.equal(await follow('Yes keep going'),'continue')
  await follow(null)
  gate.resolve()
  await lastStep.promise
  const intent=follow(youtube)
  assert.deepEqual(goals,[plan.goal,plan.goal])
  classify.resolve('append')
  assert.equal(await intent,'append')
  assert.equal((await pending).message,youtube)
  assert.deepEqual(goals,[plan.goal,plan.goal,youtube])
  close(win)
})

test('Windows shortcut finishes an active editor take without opening another camera',t=>{
  const {panel,events,pickTarget,helpers,windows}=fixture(t)
  panel.visible=true
  const before=windows.length
  require('electron').ipcMain.emit('signflow:capturing',{
    sender:panel.webContents,senderFrame:panel.webContents.mainFrame
  },true)
  pickTarget()
  assert.equal(events.at(-1),'signflow:finish-signing')
  assert.equal(windows.length,before)
  assert.equal(helpers.length,0)
})

test('Nova waits for service support and never needs customer credentials',async t=>{
  const {win,invoke,screenService,requests,close}=await commandBar(t)
  const goal='Open Settings and turn on Bluetooth'
  // An older service without Nova still gets the catalog's answer.
  await invoke(win,'bar-dive-plan',goal)
  assert.equal(requests.splice(0)[0].text,goal)
  screenService.mock.mockImplementation(async()=>true)
  const plan=await invoke(win,'bar-dive-plan',goal)
  assert(plan.visual&&!plan.review)
  assert.equal(plan.goal,goal)
  assert.deepEqual(requests,[])
  close(win)
})

test('Settings navigation runs through Enter and Space, then pauses only at a commitment',async t=>{
  const {win,invoke,plan,close,keys}=await computerBar(t)
  const nova=require('../apps/desktop/nova.cjs')
  const target={app:'SystemSettings',control:'Bluetooth',roleName:'ControlType.Button'}
  const steps=[
    {step:{kind:'key',value:'windows'},target:{}},
    {step:{kind:'click'},target:{app:'StartMenuExperienceHost',control:'Settings'}},
    {step:{kind:'key',value:'enter'},target:{...target,roleName:'ControlType.ListItem',control:'Bluetooth & devices'}},
    {step:{kind:'key',value:'space'},target},
    {step:{kind:'click'},target:{app:'Mail',control:'Send',roleName:'ControlType.Button'}},
    {done:'Finished',completed:true}]
  const advance=t.mock.method(nova,'advance',async task=>{
    task.goal='Turn on Bluetooth and send Sam a message'
    return steps.shift()
  })
  const {next}=await invoke(win,'bar-dive-run',plan.id)
  assert(next.review&&next.confirmKey&&keys.has('Ctrl+Alt+Enter'))
  assert.match(next.labels[0],/Send.*Mail/)
  assert.equal(advance.mock.callCount(),5)
  await assert.rejects(invoke(win,'bar-dive-run',plan.id),/Unavailable/)
  // The live panel shows the confirmation without taking the keyboard.
  await invoke(win,'bar-resize',{width:308,height:300,live:true})
  assert(!win.focusable)
  assert.equal((await invoke(win,'bar-dive-run',next.id)).message,'Finished')
  assert(!keys.has('Ctrl+Alt+Enter'))
  assert.equal(advance.mock.callCount(),6)
  await assert.rejects(invoke(win,'bar-dive-run',next.id),/Unavailable/)
  close(win)
})

