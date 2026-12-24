// Client lifecycle regressions, including in-flight requests that ignore abort.
import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as yieldTurn} from 'node:timers/promises'
import {PhonePair} from '../packages/media/phone.ts'

const site='https://writer.invalid'
function browser(t,fetch){
  const window=new EventTarget(), document=new EventTarget()
  const timers=new Map()
  let serial=0
  window.setTimeout=(run,ms)=>{timers.set(++serial,{run,ms});return serial}
  window.clearTimeout=id=>timers.delete(id)
  function tick(ms){
    const [id,task]=Array.from(timers.entries()).find(([,task])=>task.ms===ms)||[]
    assert.ok(task,'No timer with duration '+ms)
    timers.delete(id)
    return task.run()
  }
  for(const [name,value] of Object.entries({API_ORIGIN:site,document,window,navigator:{onLine:true},fetch})){
    const old=Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{value,configurable:true})
    t.after(()=>old?Object.defineProperty(globalThis,name,old):delete globalThis[name])
  }
  const events=[]
  const pair=new PhonePair({
    state:view=>events.push({view}),began:()=>events.push('begin'),
    delta:text=>events.push(text),ended:(message,final)=>events.push({message,final})
  })
  return {tick,pair,events,document,window,timers}
}
test('backgrounding rejects a late writer poll even when transport ignores abort',async t=>{
  const pending=Promise.withResolvers()
  const actions=[]
  const {tick,pair,events,document,timers}=browser(t,async(url,options)=>{
    assert.equal(url,site+'/api/phone')
    assert.equal(options.redirect,'error')
    assert.equal(options.credentials,'omit')
    const {action}=JSON.parse(options.body)
    actions.push(action)
    if(action==='poll')return pending.promise
    return Response.json(action==='create'?{name:'Web 001',token:'token',code:'12345678'}:{closed:true})
  })
  await pair.open('Web',{access:'test'})
  const poll=tick(350)
  document.hidden=true
  document.dispatchEvent(new Event('visibilitychange'))
  pending.resolve(Response.json({active:true,events:[{kind:'final',text:'Stale result'}]}))
  await poll
  assert.deepEqual(actions,['create','poll','close'])
  assert.equal(events.length,2)
  assert.match(events[1].message,/Disconnected/)
  assert.equal(events[1].final,undefined)
  assert.equal(timers.size,0)
})
test('mobile disconnect stops queued updates and never resumes after reconnection',async t=>{
  const pending=Promise.withResolvers(), updates=[]
  const {pair,events,window,timers}=browser(t,async(url,options)=>{
    const body=JSON.parse(options.body)
    if(body.action==='update'){updates.push(body);return pending.promise}
    return Response.json(body.action==='join'?{name:'Android 123',token:'phone'}:{closed:true})
  })
  await pair.open('Android',{code:'12345678'})
  pair.update({kind:'delta',text:'First reading'})
  pair.update({kind:'final',text:'Final result'})
  await yieldTurn()
  window.dispatchEvent(new Event('offline'))
  pending.resolve(Response.json({accepted:true}))
  await yieldTurn()
  assert.deepEqual(updates,[{action:'update',kind:'delta',seq:1,text:'First reading'}])
  assert.match(events.at(-1).message,/Connection lost/)
  assert.equal(timers.size,0)
})
test('writer receives ordered interim and one final event then detaches',async t=>{
  const {pair,events,tick,timers}=browser(t,async(url,options)=>{
    const {action}=JSON.parse(options.body)
    if(action==='create')return Response.json({token:'test'})
    return Response.json({active:true,status:'signing',events:[
      {kind:'delta',text:'Earlier'},{kind:'delta',text:'Next'},
      {kind:'final',text:'Review this'},{kind:'final',text:'Duplicate'}
    ]})
  })
  await pair.open('Chrome',{access:'fixture'})
  await tick(350)
  assert.deepEqual(events.slice(2,5),['begin','Earlier','Next'])
  assert.equal(events.at(-1).final,'Review this')
  assert.equal(events.length,6)
  assert.equal(timers.size,0)
})
