import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {PassThrough} from 'node:stream'
import shortcuts from '../apps/desktop/shortcuts.cjs'
import guard from '../apps/desktop/guard.cjs'

const caps='Double Caps Lock', fallback='Ctrl+Shift+Space'

function fixture(blocked=[]) {
  const keys=new Map(), children=[], fired=[], tips=[]
  const system={
    register(key,callback) {
      if(blocked.includes(key))return false
      keys.set(key,callback)
      return true
    },
    unregister:key=>keys.delete(key)
  }
  const manager=shortcuts.createShortcuts(system,()=>fired.push(1),tip=>tips.push(tip),(exe,args,options)=>{
    assert.ok(exe.endsWith('SignFlowCaps.exe'))
    assert.deepEqual(args,[String(process.pid)])
    assert.ok(options.windowsHide&&!options.shell)
    const child=new EventEmitter()
    child.stdout=new PassThrough()
    child.kill=()=>{child.killed=true;child.emit('exit')}
    children.push(child)
    return child
  })
  return {manager,keys,children,fired,tips}
}

test('double Caps Lock runs alongside fallback and remapping disables the gesture',async()=>{
  assert.equal(guard.shortcutName(' double CAPS lock '),caps)
  assert.equal(guard.shortcutName('Caps Lock'),'')
  const {manager,keys,children,fired,tips}=fixture()
  const registering=manager.register(caps)
  const current=manager.current()
  const [child]=children
  child.stdout.write('tap\n')
  assert.equal(fired.length,0)
  child.stdout.write('ready\ntap\n')
  assert.ok(await registering)
  assert.equal(await current,caps)
  assert.equal(tips.at(-1),caps+' or '+fallback)
  const previous=keys.get(fallback)
  previous()
  assert.equal(fired.length,2)
  assert.ok(await manager.register(fallback))
  assert.ok(child.killed)
  assert.equal(await manager.current(),fallback)
  assert.ok(await manager.register('Ctrl+Alt+F7'))
  child.stdout.write('tap\n')
  previous()
  assert.equal(fired.length,2)
  keys.get('Ctrl+Alt+F7')()
  assert.equal(fired.length,3)
  manager.close()
  assert.equal(keys.size,0)
})

test('a second profile reports only shortcuts it acquired and accepts customization',async()=>{
  const {manager,children,tips,fired}=fixture([fallback])
  const registering=manager.register(caps)
  children[0].emit('exit',2)
  assert.equal(await registering,false)
  children[0].stdout.write('ready\ntap\n')
  assert.equal(fired.length,0)
  assert.equal(await manager.current(),'')
  assert.equal(tips.at(-1),'Shortcut unavailable')
  assert.ok(await manager.register('Ctrl+Alt+F1'))
  const retry=manager.register(caps)
  children[1].emit('error',new Error('unavailable'))
  assert.equal(await retry,false)
  assert.equal(await manager.current(),'Ctrl+Alt+F1')
  manager.close()
})

test('failed rebind preserves Caps, unexpected exit retains the fallback, quit cancels startup',async()=>{
  const {manager,keys,children}=fixture(['Ctrl+Alt+F2'])
  const registering=manager.register(caps)
  children[0].stdout.write('ready\n')
  await registering
  assert.equal(await manager.register('Ctrl+Alt+F2'),false)
  assert.equal(await manager.current(),caps)
  children[0].emit('exit')
  assert.equal(await manager.current(),fallback)
  const retry=manager.register(caps)
  manager.close()
  assert.ok(children[1].killed)
  assert.equal(await retry,false)
  assert.equal(keys.size,0)
  assert.equal(await manager.current(),'')
})

test('a failed Windows launch and disconnected readline pipe preserve the fallback',async()=>{
  const {manager,children,fired}=fixture()
  const registering=manager.register(caps)
  children[0].emit('error',new Error('spawn ENOENT'))
  children[0].stdout.emit('error',new Error('read ENOTCONN'))
  assert.equal(await registering,false)
  assert.equal(await manager.current(),fallback)
  const retry=manager.register(caps)
  const child=children[1]
  child.pid=123
  child.exitCode=null
  child.stdout.write('ready\n')
  assert.ok(await retry)
  child.stdout.emit('error',new Error('read ENOTCONN'))
  assert.ok(child.killed)
  assert.equal(await manager.current(),fallback)
  child.stdout.write('tap\n')
  assert.equal(fired.length,0)
  manager.close()
})

test('the field helper handles errors on the process and both pipes',()=>{
  const child=new EventEmitter()
  child.stdin=new PassThrough()
  child.stdout=new PassThrough()
  const errors=[]
  const reader=shortcuts.helperLines(child,error=>errors.push(error.message))
  child.emit('error',new Error('spawn ENOENT'))
  child.stdout.emit('error',new Error('read ENOTCONN'))
  child.stdin.emit('error',new Error('write EPIPE'))
  assert.deepEqual(errors,['spawn ENOENT','read ENOTCONN','write EPIPE'])
  reader.close()
})

test('action remaps survive restart, avoid collisions, and do not keep temporary keys registered',async t=>{
  const fs=await import('node:fs')
  fs.mkdirSync('.work',{recursive:true})
  const profile=fs.mkdtempSync('.work/actions-')
  t.after(()=>fs.rmSync(profile,{recursive:true,force:true}))
  const keys=new Map()
  const system={
    register(key,callback){
      if(keys.has(key)||key==='Ctrl+Shift+J')return false
      keys.set(key,callback)
      return true
    },
    unregister:key=>keys.delete(key)
  }
  let count=0
  function open(){
    const manager=shortcuts.createActionKeys(system,profile,()=>count++,'Ctrl+Shift+Alt+Space')
    manager.start()
    return manager
  }
  const first=open()
  const old=keys.get('Ctrl+Alt+Space')
  for(const conflict of ['Ctrl+Shift+J','Ctrl+Shift+Space','Ctrl+Alt+Shift+Space','Alt+Shift+Z','Ctrl+Alt+Enter','Escape','Double Caps Lock','Ctrl+K','Ctrl+Alt+R']){
    assert.equal(first.change('dive',conflict,'Ctrl+Alt+R'),false)
    assert.equal(keys.get('Ctrl+Alt+Space'),old)
  }
  assert(first.change('dive','alt+ctrl+G'))
  assert(!keys.has('Ctrl+Alt+Space'))
  old()
  assert.equal(count,0)
  keys.get('Ctrl+Alt+G')()
  assert.equal(count,1)
  assert(first.change('confirm','shift+alt+enter'))
  assert(first.change('recover','Ctrl+Shift+P'))
  assert.deepEqual([...keys.keys()],['Ctrl+Alt+G'])
  keys.clear()
  const next=open()
  assert.deepEqual(next.keys,{dive:'Ctrl+Alt+G',recover:'Ctrl+Shift+P',confirm:'Alt+Shift+Enter'})
  assert(keys.has('Ctrl+Alt+G'))
  for(const id of ['confirm','recover','dive'])assert(next.change(id,null))
  assert.deepEqual(next.overrides,{})
  assert.deepEqual([...keys.keys()],['Ctrl+Alt+Space'])
})
