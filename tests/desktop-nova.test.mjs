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

test('actions are checked for consequences independently of the overall goal',async()=>{
  const task=nova.createTask('Find the file and delete it')
  const options={signal,run:async()=>assert.fail('unnecessary screenshot')}
  const check=(step,control,app='explorer',roleName='ControlType.Button')=>
    nova.assess(task,{step,target:{app,control,roleName}},options)
  assert.equal(nova.commands('Open Settings and turn on Bluetooth'),undefined)
  assert.equal(await check({kind:'key',value:'tab'},'Delete'),undefined)
  assert.equal(await check({kind:'type',value:'Delete this message'},'Editor','Notepad'),undefined)
  assert.equal(await check({kind:'key',value:'delete'},'Editor','Notepad','ControlType.Edit'),undefined)
  assert.match(await check({kind:'key',value:'delete'},'report.pdf'),/Delete.*report.pdf/)
  assert.match(await check({kind:'click'},'Move to Recycle Bin'),/Delete/)
  assert.match(await check({kind:'key',value:'space'},'Place your order'),/purchase/)
  assert.match(await check({kind:'key',value:'enter'},'Message Sam','Chrome','ControlType.Edit'),/Send/)
  assert.match(await check({kind:'label',value:'Buy now'},''),/payment/)
  assert.match(await check({kind:'double_click'},'Publish'),/share/)
  assert.match(await check({kind:'click'},'Send','Chrome','ControlType.TabItem'),/Send/)
  await assert.rejects(check({kind:'type',value:'hello'},'Search','powershell'),e=>e.notice.includes('system tool'))
})

test('ambiguous screen actions use a read-only effect check and fail closed on a missing decision',async()=>{
  const task=nova.createTask('Send Sam my reply')
  const proposal={step:{kind:'click',x:-1759,y:801},target:{app:'Chrome',window:frame.window,stamp:'private'}}
  const options={signal,getKey:()=>'fake',run:async data=>{
    assert.deepEqual(data,{op:'look',window:frame.window})
    return frame
  }}
  const captured=[]
  const response=effect=>async(url,config)=>{
    captured.push(JSON.parse(config.body))
    return {ok:true,json:async()=>({status:'completed',output:[{type:'message',content:[
      {type:'output_text',text:JSON.stringify({effect,detail:'Message to Sam'})}]}]})}
  }
  const check=effect=>nova.assess(task,proposal,{...options,request:response(effect)})
  assert.equal(await check('routine'),undefined)
  assert.match(await check('send'),/Send.*Sam/)
  assert.match(await check('purchase'),/purchase/)
  assert.match(await check('delete'),/Delete/)
  for(const effect of ['stop','click','constructor',null])await assert.rejects(check(effect),e=>e.notice.includes('take over'))
  assert.equal(captured.length,8)
  for(const body of captured){
    assert.equal(body.store,false)
    assert.equal(body.tools,undefined)
    assert.equal(body.text.format.strict,true)
    const [context,screen]=body.input[0].content
    assert.equal(screen.image_url,'data:image/jpeg;base64,'+frame.image)
    assert.deepEqual(JSON.parse(context.text).action.at,[80,400])
    assert(!context.text.includes('private'))
  }
  const cancel=new AbortController()
  await assert.rejects(nova.assess(task,proposal,{...options,signal:cancel.signal,request:async(...args)=>{
    cancel.abort()
    return response('routine')(...args)
  }}),{name:'AbortError'})
  await assert.rejects(nova.assess(task,proposal,{...options,run:async()=>({...frame,window:'new'})}),
    e=>e.notice.includes('take over'))
  await assert.rejects(nova.assess(nova.createTask('click here',[]),proposal,options),e=>e.needsScreen)
})

test('a local sequence never types into the previous app when the launch does not take focus',async()=>{
  const goal='Open Notepad then type Hello'
  const task=nova.createTask(goal,nova.commands(goal))
  const inputs=[]
  const options={signal,pause,show:pause,run:async data=>{
    if(data.op==='prepare')return {app:'Chrome',roleName:'ControlType.Edit',stamp:'target'}
    inputs.push(data.kind)
    return {ok:true}
  }}
  await nova.advance(task,options)
  await assert.rejects(nova.advance(task,options),e=>e.notice.includes('active window'))
  assert.deepEqual(inputs,['open'])
})

test('Nova rechecks the display after opening Start before taking another input',async()=>{
  const task=nova.createTask('Open Settings')
  const inputs=[]
  const options={signal,pause,show:pause,getKey:()=>'',run:async data=>{
    if(data.op==='look')return frame
    if(data.op==='prepare')return {stamp:'target'}
    inputs.push(data.kind)
    return {ok:true}
  },model:async()=>inputs.length?{done:'Start is open'}:{steps:[{kind:'key',value:'windows'},{kind:'click'}]}}
  await nova.advance(task,options)
  assert.equal((await nova.advance(task,options)).done,'Start is open')
  assert.deepEqual(inputs,['key'])
})
