import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import nova from '../apps/desktop/nova.cjs'

const frame={left:-1920,top:0,width:1920,height:1080,w:960,h:540,image:'YWJj',window:'10,1'}
const signal=new AbortController().signal
const pause=async()=>{}

test('Windows stores only the protected key and deletion clears it',t=>{
  const dir=mkdtempSync(join(tmpdir(),'nova-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const value='sk-'+'a'.repeat(30)
  const storage={isEncryptionAvailable:()=>false,encryptString:s=>Buffer.from(s).reverse(),decryptString:b=>b.reverse().toString()}
  const keys=nova.credentials(dir,storage)
  assert.throws(()=>keys.set(value))
  storage.isEncryptionAvailable=()=>true
  assert.throws(()=>keys.set('Bearer '+value))
  assert.equal(keys.has(),false)
  keys.set(value)
  assert.equal(keys.has(),true)
  assert(!readFileSync(join(dir,'nova-openai.bin')).includes(value))
  assert.equal(keys.read(),value)
  assert.equal(keys.set(null),false)
  assert.equal(keys.has(),false)
})
test('local commands cover the reported Settings question and named apps without arbitrary paths',()=>{
  assert.equal(nova.commands('can you open settings?')[0].kind,'settings')
  assert.deepEqual(nova.commands('Nova, open Photo Editor, then type “Hi!”'),[
    {kind:'open',value:'Photo Editor'},{kind:'type',value:'Hi!'}])
  for(const text of ['Do not open settings','open c:\\Temp','open https://example.org','press Win+R','type one\ntwo'])
    assert.equal(nova.commands(text),undefined)
})
test('coordinates respect display offsets, scaling and hard input limits',()=>{
  const click={type:'click',button:'left',x:80,y:400}
  assert.deepEqual(nova.mapAction(click,frame),{kind:'click',x:-1759,y:801})
  for(const action of [{...click,x:960},{...click,y:-1},{...click,x:0.3},{...click,keys:['Ctrl']},
      {type:'keypress',keys:['Win','R']},{type:'type',text:'Hi\r'},{type:'shell'}])
    assert.throws(()=>nova.mapAction(action,frame))
  assert(nova.routine({step:{kind:'click'},target:{navigation:true}}))
  for(const step of [{kind:'click'},{kind:'key',value:'enter'},{kind:'type',value:'test'},{kind:'drag'}])
    assert(!nova.routine({step,target:{}}))
})
test('redirect uses the new words, shares a fresh display after the batch and verifies before acting',async()=>{
  const task=nova.createTask('Actually show me something different')
  task.prior={goal:'Find Bluetooth',steps:['Press windows']}
  const requests=[],ops=[]
  const request=async(url,options)=>{
    assert.equal(url,'https://api.openai.com/v1/responses')
    const body=JSON.parse(options.body)
    requests.push(body)
    assert.equal(body.store,false)
    assert.deepEqual(body.tools,[{type:'computer'}])
    assert.match(body.input[0].content,/Actually show me something different/)
    assert.match(body.input[0].content,/Find Bluetooth/)
    const output=requests.length===1?[{type:'reasoning',encrypted_content:'hidden'},
      {type:'computer_call',status:'completed',call_id:'call1',actions:[
        {type:'click',x:20,y:30,button:'left'},{type:'type',text:'New query'}]}]:
      [{type:'message',content:[{text:'Query entered'}]}]
    return {ok:true,json:async()=>({status:'completed',output})}
  }
  const options={signal,pause,show:pause,getKey:()=>'',model:(...args)=>nova.suggest(...args,request),
    run:async data=>{
      ops.push(data.op)
      if(data.op==='look')return {...frame,image:requests.length?'bmV3':frame.image}
      assert.equal(data.window,frame.window)
      if(data.op==='prepare')return {stamp:'seen-'+data.kind}
      assert.equal(data.stamp,'seen-'+data.kind)
      return {ok:true}
    }}
  assert.equal((await nova.advance(task,options)).step.kind,'click')
  assert.deepEqual(ops,['look','prepare'])
  assert.equal((await nova.advance(task,options)).step.kind,'type')
  assert.deepEqual(await nova.advance(task,options),{done:'Query entered',completed:false})
  assert.deepEqual(ops,['look','prepare','apply','prepare','apply','look'])
  const feedback=requests[1].input.at(-1)
  assert.equal(feedback.call_id,'call1')
  assert.equal(feedback.output.image_url,'data:image/jpeg;base64,bmV3')
})
test('an interruption during planning or cursor motion prevents further input',async()=>{
  for(const during of ['plan','move']){
    const control=new AbortController()
    const ops=[]
    const task=nova.createTask('Find a setting')
    const options={signal:control.signal,pause,getKey:()=>'',show:async()=>control.abort(),
      run:async data=>{ops.push(data.op);return data.op==='look'?frame:{stamp:'seen'}},
      model:async()=>{if(during==='plan')control.abort();return {steps:[{kind:'click'}]}}}
    if(during==='move')await nova.advance(task,options)
    await assert.rejects(nova.advance(task,options),{name:'AbortError'})
    assert(!ops.includes('apply'))
  }
})
test('a flagged action or changed target cannot run the rest of the task',async()=>{
  const task=nova.createTask('Look here')
  await assert.rejects(nova.suggest(task,frame,'',signal,async()=>({ok:true,json:async()=>({
    status:'completed',output:[{type:'computer_call',pending_safety_checks:[{}],call_id:'x',status:'completed',actions:[{type:'wait'}]}]
  })})),e=>e.notice.includes('safety'))
  const local=nova.createTask('type Hello then press Enter',nova.commands('type Hello then press Enter'))
  const options={signal,pause,show:pause,run:async()=>({stamp:'old'})}
  await nova.advance(local,options)
  await assert.rejects(nova.advance(local,options),e=>e.notice.includes('changed'))
  assert.equal(local.history.length,0)
})

test('follow-up classifier receives goal, steps and queue, never grants arbitrary actions',async()=>{
  const task=nova.createTask('Change Bluetooth')
  task.history.push('Open Settings')
  task.after.push('Open YouTube in Chrome')
  const text='After that open Calendar'
  const response=intent=>async(url,options)=>{
    const body=JSON.parse(options.body)
    assert.equal(body.store,false)
    assert.equal(body.tools,undefined)
    assert.deepEqual(JSON.parse(body.input),{current:task.goal,steps:task.history,queued:task.after,latest:text})
    assert(body.text.format.strict)
    return {ok:true,json:async()=>({status:'completed',output:[{type:'message',
      content:[{type:'output_text',text:JSON.stringify({intent})}]}]})}
  }
  for(const intent of ['stop','replace','continue','append','unclear'])
    assert.equal(await nova.follow(task,text,()=>'',signal,response(intent)),intent)
  assert.equal(await nova.follow(task,text,()=>'',signal,response('run')),'unclear')
  assert.equal(nova.nextGoal(task,{done:'Please take over.'}),false)
  assert.equal(task.goal,'Change Bluetooth')
  assert.equal(nova.nextGoal(task,{done:'Done',completed:true}),true)
  assert.equal(task.goal,'Open YouTube in Chrome')
})

test('routine actions use local UI identity and explicit intent',()=>{
  const step={kind:'click'}
  const target={app:'SystemSettings',control:'Bluetooth',roleName:'ControlType.Button'}
  assert(nova.routine({step,target},'Turn off Bluetooth'))
  assert(!nova.routine({step,target},'Turn off Wi-Fi'))
  assert(!nova.routine({step,target:{...target,app:'browser'}},'Turn off Bluetooth'))
  assert(nova.routine({step:{kind:'type',value:'Hello'},target:{app:'Notepad'}},'Type hello'))
  assert(!nova.routine({step:{kind:'type',value:'Hello'},target:{app:'WindowsTerminal'}},'Type hello'))
})
