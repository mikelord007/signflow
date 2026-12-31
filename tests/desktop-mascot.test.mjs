import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {EventEmitter} from 'node:events'
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'

const require=createRequire(import.meta.url)
const {createMascot}=require('../apps/desktop/mascot.cjs')
const page='app://signflow/index.html'
const prefix='signflow:mascot-'
function fixture(t){
  mkdirSync('.work',{recursive:true})
  const profile=mkdtempSync(resolve('.work/test-mascot-'))
  const f={file:resolve(profile,'mascot-position.json'),starts:0,left:true,enabled:true}
  const primary={workArea:{x:0,y:0,width:1280,height:720}},left={workArea:{x:-1024,y:0,width:1024,height:768}}
  f.screen=Object.assign(new EventEmitter(),{
    getDisplayNearestPoint:p=>p.x<0&&f.left?left:primary,getPrimaryDisplay:()=>primary,
    getCursorScreenPoint:()=>f.cursor
  })
  f.ipc=Object.assign(new EventEmitter(),{
    handle(key,fn){assert.equal(key,prefix+'ready');f.ready=fn},
    removeHandler(key){assert.equal(key,prefix+'ready');delete f.ready}
  })
  class Window extends EventEmitter {
    constructor(options){
      super()
      this.options=options
      this.setBounds(options)
      this.webContents=Object.assign(new EventEmitter(),{
        mainFrame:{},getURL:()=>this.url,setWindowOpenHandler:fn=>{f.open=fn},
        send:(key,view)=>{assert.equal(key,prefix+'update');f.view=view}
      })
      f.win=this
      f.event={sender:this.webContents,senderFrame:this.webContents.mainFrame}
    }
    isVisible(){return !!this.visible}
    showInactive(){this.visible=true}
    hide(){this.visible=false}
    setMenu(){}
    setBounds({x,y,width,height}){f.bounds={x,y,width,height}}
    async loadURL(url){this.url=url}
    isDestroyed(){return !!this.closed}
    destroy(){this.closed=true;this.emit('closed')}
  }
  const id=require.resolve('electron'),saved=require.cache[id]
  require.cache[id]={exports:{app:{getPath:()=>profile},BrowserWindow:Window,ipcMain:f.ipc,screen:f.screen}}
  f.create=()=>f.mascot=createMascot({
    panel:{isVisible:()=>false},page,start:()=>++f.starts,cancel:()=>{f.canceled=true},active:()=>f.active,
    enabled(value){if(value!==undefined)f.enabled=value;return f.enabled},
    preferences:()=>({session:{
      setPermissionCheckHandler:fn=>{f.check=fn},setPermissionRequestHandler:fn=>{f.permission=fn},
      webRequest:{onBeforeRequest:(_,fn)=>{f.request=fn}}
    }})
  })
  f.start=()=>{
    f.create().show()
    f.win.emit('ready-to-show')
    assert.equal(f.mascot.visible(),false)
    f.view=f.ready(f.event)
    assert.equal(f.mascot.visible(),true)
  }
  f.send=(name,value,event=f.event)=>f.ipc.emit(prefix+name,event,value)
  f.circle=()=>({x:f.bounds.x+(f.view.side==='left'?f.bounds.width-56:0),y:f.bounds.y+f.view.offsetY})
  f.move=(action,x,y)=>{f.cursor={x:x+7,y:y+11};f.send('move',action)}
  t.after(()=>{
    f.mascot?.destroy()
    if(saved)require.cache[id]=saved
    else delete require.cache[id]
    rmSync(profile,{recursive:true,force:true})
  })
  return f
}

test('only the visible, isolated mascot can start or hide, without taking focus',t=>{
  const f=fixture(t)
  f.start()
  const {focusable,alwaysOnTop,transparent,webPreferences}=f.win.options
  assert.deepEqual([focusable,alwaysOnTop,transparent],[false,true,true])
  assert.equal(webPreferences.sandbox,true)
  assert.equal(webPreferences.nodeIntegration,false)
  assert.equal(f.check(),false)
  f.permission(null,'media',v=>assert.equal(v,false))
  f.request({},v=>assert.deepEqual(v,{cancel:true}))
  assert.equal(f.open().action,'deny')
  for(const event of [{...f.event,sender:{}},{...f.event,senderFrame:{}}]){
    assert.throws(()=>f.ready(event))
    f.send('press',null,event)
    f.send('hide',null,event)
  }
  assert.equal(f.starts,0)
  f.send('close')
  assert(!f.mascot.visible()&&f.enabled&&!f.canceled)
  assert(f.mascot.show())
  f.send('press')
  f.active=true
  f.send('close')
  assert(!f.mascot.visible()&&f.enabled&&f.canceled)
  assert(f.mascot.show())
  f.send('hide')
  assert.equal(f.mascot.visible(),true)
  f.active=false
  f.send('hide')
  f.send('press')
  assert.equal(f.starts,1)
  assert.equal(f.enabled,false)
  assert.equal(f.mascot.show(),false)
  assert.equal(f.mascot.visible(),false)
  f.mascot.destroy()
  assert.equal(f.ready,undefined)
  assert.equal(f.ipc.listenerCount(prefix+'move'),0)
  assert.equal(f.screen.listenerCount('display-removed'),0)
})

test('programmatic hide wins during startup and clears stale captions without opting out',t=>{
  const f=fixture(t)
  f.enabled=false
  const m=f.create()
  assert.equal(m.show(),false)
  assert.equal(f.win,undefined)
  f.enabled=true
  m.show()
  m.say('Wait','waiting')
  m.hide()
  f.win.emit('ready-to-show')
  assert.equal(f.ready(f.event).text,'')
  assert.equal(m.visible(),false)
  m.show()
  assert.equal(m.visible(),true)
})

test('expansion and drag keep the circle anchored, including at opposite monitor edges',t=>{
  const f=fixture(t)
  f.start()
  const origin=f.circle()
  f.mascot.say('🟢'.repeat(150),'signing')
  assert.equal(f.view.text,'🟢'.repeat(140))
  assert.equal(f.view.side,'left')
  assert.equal(f.view.state,'signing')
  assert.equal(f.bounds.width,304)
  assert.equal(f.bounds.height,136)
  assert.deepEqual(f.circle(),origin)
  f.move('begin',origin.x,origin.y)
  f.send('press')
  f.move('move',-1040,0)
  assert.equal(f.view.side,'right')
  assert.deepEqual(f.circle(),{x:-1024,y:0})
  f.move('end',-950,800)
  f.send('press')
  assert.equal(f.starts,0)
  const bottom={x:-950,y:712}
  assert.equal(f.view.offsetY,80)
  assert.deepEqual(f.circle(),bottom)
  assert.deepEqual(JSON.parse(readFileSync(f.file,'utf8')),bottom)
  f.mascot.say('')
  assert.deepEqual(f.bounds,{...bottom,width:56,height:56})
  f.mascot.destroy()
  f.start()
  assert.deepEqual(f.circle(),bottom)
  f.left=false
  f.screen.emit('display-removed')
  assert.deepEqual(f.circle(),{x:0,y:664})
  f.mascot.destroy()
  writeFileSync(f.file,'malformed')
  f.start()
  assert.deepEqual(f.circle(),origin)
})

test('Nova only confirms a pre-execution cancellation and never clears a newer request',t=>{
  const f=fixture(t)
  t.mock.timers.enable({apis:['setTimeout']})
  f.start()
  const m=f.mascot
  m.say('Check the button.','review','confirmation')
  assert.equal(f.view.stage,'confirmation')
  m.settle(true)
  assert.equal(f.view.stage,'canceled')
  assert.equal(f.view.text,'Canceled.')
  t.mock.timers.tick(4999)
  assert.equal(f.view.stage,'canceled')
  t.mock.timers.tick(1)
  assert.equal(f.view.text,'')
  assert.equal(f.bounds.width,56)

  m.say('Thinking…','working','thinking')
  m.settle(true,3)
  t.mock.timers.tick(2500)
  m.say('Sign now.','signing')
  t.mock.timers.tick(500)
  assert.equal(f.view.stage,'signing')
  assert.equal(f.view.text,'Sign now.')

  m.settle(true,0)
  t.mock.timers.tick(60000)
  assert.equal(f.view.stage,'canceled')
  m.say('Check the Flowbar.','error')
  m.settle(true)
  assert.equal(f.view.stage,'idle')
  m.say('Working…','working','executing')
  m.settle(false)
  assert.equal(f.view.stage,'idle')
  assert.equal(f.view.text,'')
})
