import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {compileFunction} from 'node:vm'
import {createRequire} from 'node:module'

// Run both platform branches on each host. All desktop and model calls are fixtures.
const src=new URL('../apps/desktop/nova.cjs',import.meta.url)
const code=readFileSync(src,'utf8')
const load=platform=>{
  const m={exports:{}}
  compileFunction(code,['module','require','process'])(m,createRequire(src),{platform,env:{}})
  return m.exports
}
async function outline(opts={}){
  const nova=load(opts.platform||'darwin')
  const signal=new AbortController().signal
  const task=nova.createTask(opts.goal||'show me bluetooth in settings')
  const frame={window:'prefs',left:0,top:0,width:1440,height:900,w:1440,h:900,...opts.frame}
  const target={app:'System Settings',roleName:'ControlType.Row',window:'prefs',control:'Bluetooth',x:436,y:350,stamp:'one',...opts.target}
  const step={kind:'click',x:target.x,y:target.y}
  const actions=[]
  task.pending={target,step,confirmed:true}
  const run=async req=>{
    actions.push(req.op)
    if(req.op==='apply')return {ok:true}
    if(req.op==='look')return frame
    assert.deepEqual(req,{op:'prepare',kind:'click',window:'prefs',x:436,y:350})
    if(opts.refused)throw Error('changed focus')
    return {...target,stamp:'new',...opts.fresh}
  }
  const answer=await nova.advance(task,{signal,run,show:async()=>{},pause:async()=>{},model:async()=>({done:'complete',...opts.answer})})
  task.early={frame,verdict:Promise.resolve({show:true,found:true,complete:true,x:368,y:362,w:185,h:38,...opts.verdict})}
  await nova.review(task,answer,signal,run)
  assert.deepEqual(actions,opts.read?['apply','look','prepare']:['apply','look'])
  assert.equal(answer.point?.y,opts.expected??362)
}
test('a nearby outline can follow a freshly verified named row without another click',async()=>{
  await outline({read:true,expected:331})
  await outline({read:true,expected:331,goal:'show me downloads',target:{app:'Example',control:'Downloads'}})
  await outline({read:true,expected:331,answer:{point:{x:368,y:362,width:185,height:38}}})
  await outline({read:true,refused:true})
  await outline({read:true,fresh:{control:'Network'}})
  await outline({read:true,fresh:{app:'Other'}})
  await outline({read:true,fresh:{roleName:'ControlType.Group'}})
  await outline({frame:{window:'new'}})
  await outline({target:{control:''}})
  await outline({goal:'show me bluetoothle'})
  await outline({verdict:{y:331},expected:331})
  await outline({verdict:{x:620,y:143},expected:143})
  await outline({platform:'win32'})
  await outline({read:true,frame:{w:720,h:450},verdict:{x:184,y:181,w:92,h:19},expected:331})
})

const nova=load('darwin')
async function check(dock,failures,expected,abort=false){
  const task=nova.createTask('open example')
  task.leaving={dock,until:Date.now()+3200,window:'old'}
  const control=new AbortController()
  let looks=0,plans=0
  const job=nova.advance(task,{signal:control.signal,
    run:async data=>{
      assert.deepEqual(data,{op:'look'})
      if(++looks<=failures)throw Object.assign(Error('not ready'),{desktopNotice:'refused'})
      return {window:'new',left:0,top:0,width:960,height:640}
    },
    pause:async()=>{if(abort)control.abort()},
    model:async()=>{plans++;return {done:'complete'}}
  })
  if(abort||failures>=expected)await assert.rejects(job,abort?/abort/i:/not ready/)
  else assert.equal((await job).done,'complete')
  assert.equal(looks,expected)
  assert.equal(plans,Number(!abort&&failures<expected))
}
test('only Dock launches wait through transient observation failures',async()=>{
  await check(true,3,4)
  await check(true,12,9)
  await check(false,5,2)
  await check(true,0,1)
  await check(true,1,1,true)
})
