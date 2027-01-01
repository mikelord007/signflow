// Exercise the real Darwin branch in an isolated Node test process. Native
// focus, input and capture are checked separately by the macOS workflow.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
const require=createRequire(import.meta.url)
const platform=Object.getOwnPropertyDescriptor(process,'platform')
function loadDarwin(){
  try{
    Object.defineProperty(process,'platform',{value:'darwin'})
    return [require('../apps/desktop/nova.cjs'),require('../apps/desktop/shortcuts.cjs')]
  }finally{Object.defineProperty(process,'platform',platform)}
}
const [nova,{createActionKeys}]=loadDarwin()

test('Mac shortcut recorder persists only valid actions, checks collisions and restores defaults',t=>{
  const profile=mkdtempSync(join(tmpdir(),'signflow-bindings-'))
  t.after(()=>rmSync(profile,{recursive:true,force:true}))
  const held=new Set()
  const shortcuts={register(key){if(held.has(key))return false;held.add(key);return true},unregister:key=>held.delete(key)}
  const bindings=()=>createActionKeys(shortcuts,profile,()=>{},'Ctrl+Shift+Option+Space')
  const keys=bindings()
  keys.start()
  assert.deepEqual(keys.keys,{dive:'Ctrl+Option+Space',recover:'Command+Option+Z',confirm:'Ctrl+Option+Enter'})
  for(const invalid of ['Cmd+Shift+Space','Ctrl+Shift+Alt+Space','Ctrl+Option+Space','Cmd+Z','Command+Alt+Z','Control+Option+Option+X'])
    assert.equal(keys.change('confirm',invalid),false)
  assert(keys.change('dive','Control+Option+G'))
  assert(keys.change('confirm','Command+Shift+Enter'))
  assert(keys.change('recover','Cmd+Alt+J'))
  assert.deepEqual([...held],['Ctrl+Option+G'])
  assert.deepEqual(bindings().overrides,{dive:'Ctrl+Option+G',confirm:'Command+Shift+Enter',recover:'Command+Option+J'})
  for(const id of Object.keys(keys.keys))assert(keys.change(id,null))
  assert.deepEqual(bindings().overrides,{})
})

test('Mac planning uses native keys, assesses launchers and binds approvals to the same action',async()=>{
  const signal=new AbortController().signal
  const frame={image:'/9j/AAAA',left:-1728,top:40,width:1728,height:1116,w:864,h:558,window:'mac'}
  const key=(...keys)=>nova.mapAction({type:'keypress',keys},frame).value
  assert.equal(key('Command','Space'),'cmd+space')
  assert.equal(key('Meta+L'),'cmd+l')
  assert.equal(key('CTRL','SHIFT','Tab'),'ctrl+shift+tab')
  for(const value of ['Win+R','Cmd+Q','Windows+I','Command+Option+Escape','Ctrl+Alt+Delete'])assert.throws(()=>key(value))
  const task=nova.createTask('Find my draft')
  const requests=[]
  const request=async(_,opts)=>{
    assert.equal(opts.headers['X-SignFlow-Platform'],'macOS')
    requests.push(JSON.parse(opts.body))
    return Response.json({answer:'[DONE] Found it. POINT 11 15 40 10'})
  }
  const result=await nova.suggest(task,frame,signal,request)
  assert.deepEqual(result.point,{x:-1706,y:70,width:80,height:20})
  assert.equal(result.done,'Found it.')
  assert.equal(requests.length,1)
  for(const app of ['Spotlight','Dock','Launchpad']){
    const target={app,control:'App',window:frame.window,roleName:'ControlType.Button'}
    assert(!nova.routine({target,step:{kind:'click'}}))
  }
  const target={app:'Messages',control:'Message',roleName:'ControlType.Edit'}
  const step={kind:'key',value:'enter'}
  assert.match(await nova.assess(task,{target,step},{signal}),/^Send/)
  const attempts=[]
  task.pending={target:{...target,stamp:'original'},step,confirmed:true}
  await assert.rejects(nova.advance(task,{signal,show:async()=>{},run:async input=>{
    attempts.push(input)
    return {ok:false}
  }}),e=>e.notice?.includes('target changed'))
  assert.deepEqual(attempts,[{op:'apply',...step,stamp:'original'}])
  assert.equal(task.pending,null)
})
