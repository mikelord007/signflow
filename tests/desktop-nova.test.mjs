import test from 'node:test'
import assert from 'node:assert/strict'
import nova from '../apps/desktop/nova.cjs'

const frame={left:-1920,top:0,width:1920,height:1080,w:960,h:540,image:'YWJj',window:'10,1'}
const signal=new AbortController().signal
const pause=async()=>{}

test('Windows discovers the shared service with no credentials or screenshot',async()=>{
  for(const ready of [true,false]){
    assert.equal(await nova.available(signal,async(url,options)=>{
      assert.match(url,/^https:\/\/.+\/desktop\/status$/)
      assert.equal(options.body,undefined)
      assert.equal(options.headers.Authorization,undefined)
      return Response.json({remaining:null},{headers:ready?{'X-SignFlow-Nova':'1'}:{}})
    }),ready)
  }
  assert.equal(nova.credentials,undefined)
})
test('Nova keeps no command list and spells model keys the way the native helper expects',()=>{
  assert.equal(nova.commands,undefined)
  const task=nova.createTask('can you open settings?')
  assert.deepEqual(task.queue,[])
  assert(task.visual)
  const key=keys=>nova.mapAction({type:'keypress',keys},frame)
  assert.deepEqual(key(['CTRL','L']),{kind:'key',value:'ctrl+l'})
  assert.deepEqual(key(['Return']),{kind:'key',value:'enter'})
  assert.deepEqual(key(['ESC']),{kind:'key',value:'escape'})
  assert.deepEqual(key(['ArrowDown']),{kind:'key',value:'down'})
  assert.deepEqual(key(['Page_Down']),{kind:'key',value:'page down'})
  assert.deepEqual(key(['Tab','Shift']),{kind:'key',value:'shift+tab'})
  assert.deepEqual(key(['SHIFT','CTRL','TAB']),{kind:'key',value:'ctrl+shift+tab'})
  assert.deepEqual(key(['Meta']),{kind:'key',value:'windows'})
  assert.deepEqual(key(['Win','I']),{kind:'key',value:'windows+i'})
  for(const keys of [['Win','R'],['Win','X'],['Ctrl','Alt','Delete'],['Alt','F4'],['Ctrl'],['F12']])assert.throws(()=>key(keys))
  assert.deepEqual(nova.mapAction({type:'screenshot'},frame),{kind:'wait',again:true})
  assert.deepEqual(nova.mapAction({type:'scroll',x:10,y:10,scroll_x:0,scroll_y:-300},frame).value,'up')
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
    assert.match(url,/^https:\/\/.+\/desktop\/nova$/)
    assert.equal(options.headers.Authorization,undefined)
    assert.equal(options.redirect,'error')
    const body=JSON.parse(options.body)
    requests.push(body)
    assert.equal(body.op,'plan')
    assert.equal(body.goal,task.goal)
    assert.deepEqual(body.prior,task.prior)
    return Response.json(requests.length===1?{actions:[
      {type:'click',x:20,y:30,button:'left'},{type:'type',text:'New query'}]}:{answer:'Query entered'})
  }
  const options={signal,pause,show:pause,model:(...args)=>nova.suggest(...args,request),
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
  // The unnamed click target is identified again right before the input.
  assert.deepEqual(ops,['look','prepare','prepare','apply','prepare','apply','look'])
  assert.equal(requests[1].image,'bmV3')
  assert.deepEqual(requests[1].history,['Click','Type “New query”'])
})
test('an interruption during planning or cursor motion prevents further input',async()=>{
  for(const during of ['plan','move']){
    const control=new AbortController()
    const ops=[]
    const task=nova.createTask('Find a setting')
    const options={signal:control.signal,pause,show:async()=>control.abort(),
      run:async data=>{ops.push(data.op);return data.op==='look'?frame:{stamp:'seen'}},
      model:async()=>{if(during==='plan')control.abort();return {steps:[{kind:'click'}]}}}
    if(during==='move')await nova.advance(task,options)
    await assert.rejects(nova.advance(task,options),{name:'AbortError'})
    assert(!ops.includes('apply'))
  }
})
test('a flagged action stops the task and an approved step never repeats on a changed target',async()=>{
  const task=nova.createTask('Look here')
  await assert.rejects(nova.suggest(task,frame,signal,async()=>Response.json({blocked:true})),e=>e.notice.includes('safety'))
  const steps=[{kind:'click',x:1,y:2}]
  const options={signal,pause,show:pause,model:async()=>({steps:steps.splice(0)}),
    run:async data=>data.op==='look'?frame:data.op==='prepare'?{stamp:'old'}:{}}
  const approved=nova.createTask('Send it')
  await nova.advance(approved,options)
  approved.pending.confirmed=true
  await assert.rejects(nova.advance(approved,options),e=>e.notice.includes('changed'))
  assert.equal(approved.history.length,0)
})

test('refused or unsupported steps go back to the model as history instead of ending the task',async()=>{
  const task=nova.createTask('Search for cats')
  const seen=[],sent=[]
  const plans=[
    [{type:'type',text:'cats'}],
    [{type:'keypress',keys:['Win','R']},{type:'click',x:5,y:5,button:'left'}],
    [{type:'click',x:20,y:30,button:'left'},{type:'type',text:'cats'}]]
  const request=async(url,options)=>{
    const body=JSON.parse(options.body)
    seen.push(body.history)
    const actions=plans.shift()
    return Response.json(actions?{actions}:{answer:'[DONE] Typed cats'})
  }
  let focused=false
  const options={signal,pause,show:pause,model:(...args)=>nova.suggest(...args,request),
    run:async data=>{
      if(data.op==='look')return frame
      if(data.op==='prepare'){
        if(data.kind==='type'&&!focused)throw Object.assign(Error(),{desktopNotice:'private'})
        return {stamp:'ok',app:'chrome',roleName:'ControlType.Edit',control:'Search\u200b box'}
      }
      sent.push(data.kind)
      focused=true
      return {ok:true}
    }}
  let result
  for(let n=0;n<6&&!result?.done;n++)result=await nova.advance(task,options)
  assert.deepEqual(result,{done:'Typed cats',completed:true})
  assert.deepEqual(sent,['click','type'])
  assert.deepEqual(seen[0],[])
  assert.match(seen[1][0],/^Not done: Type “cats” — no editable text field has keyboard focus/)
  assert.match(seen[2][1],/^Not done: the key combination Win\+R is not available/)
  assert.deepEqual(seen[3].slice(2),['Click on “Search box” edit in chrome','Type “cats” with focus on “Search box” edit in chrome'])
  assert(!JSON.stringify(seen).includes('private'))
  const stuck=nova.createTask('Type forever')
  const blocked={...options,model:async()=>({steps:[{kind:'type',value:'x'}]}),
    run:async data=>{if(data.op==='look')return frame;throw Object.assign(Error(),{desktopNotice:'no'})}}
  await assert.rejects(nova.advance(stuck,blocked),e=>e.notice.includes('progress'))
  assert.equal(stuck.history.length,3)
})

test('a screenshot request from an older service is not counted as a turn and the minute limit is waited out',async()=>{
  const task=nova.createTask('Open Settings')
  let looks=0,calls=0
  const options={signal,pause,show:pause,run:async data=>{if(data.op==='look')looks++;return data.op==='look'?frame:{stamp:'s'}},
    model:async()=>looks%2?{steps:[nova.mapAction({type:'screenshot'},frame)]}:{steps:[{kind:'click',x:1,y:1}]}}
  assert.equal((await nova.advance(task,options)).step.kind,'click')
  assert.equal(looks,2)
  assert.equal(task.turns,1)
  const waits=[]
  const request=async()=>++calls<3?Response.json({error:'rate_limited'},{status:429}):Response.json({intent:'stop'})
  const original=globalThis.fetch
  assert.equal(await nova.follow(task,'stop',signal,request,async ms=>waits.push(ms)),'stop')
  assert.deepEqual(waits,[8000,8000])
  await assert.rejects(nova.follow(task,'stop',signal,async()=>Response.json({error:'budget'},{status:429}),async()=>assert.fail('waited')),
    e=>e.notice.includes('limit'))
  assert.equal(globalThis.fetch,original)
})

test('follow-up classifier receives goal, steps and queue, never grants arbitrary actions',async()=>{
  const task=nova.createTask('Change Bluetooth')
  task.history.push('Open Settings')
  task.after.push('Open YouTube in Chrome')
  const text='After that open Calendar'
  const response=intent=>async(url,options)=>{
    const body=JSON.parse(options.body)
    assert.deepEqual(body,{op:'follow',goal:task.goal,history:task.history,queued:task.after,latest:text})
    return Response.json({intent})
  }
  for(const intent of ['stop','replace','continue','append','unclear'])
    assert.equal(await nova.follow(task,text,signal,response(intent)),intent)
  assert.equal(await nova.follow(task,text,signal,response('run')),'unclear')
  assert.equal(nova.nextGoal(task,{done:'Please take over.'}),false)
  assert.equal(task.goal,'Change Bluetooth')
  assert.equal(nova.nextGoal(task,{done:'Done',completed:true}),true)
  assert.equal(task.goal,'Open YouTube in Chrome')
})

test('routine actions use local UI identity and explicit intent',()=>{
  const step={kind:'click'}
  const target={app:'SystemSettings',control:'Bluetooth',roleName:'ControlType.Button'}
  assert(nova.routine({step,target},'Turn off Bluetooth'))
  // A plainly named control needs no model call. Unnamed ones, generic
  // commit buttons and anything about access still get the screenshot check.
  assert(nova.routine({step,target:{...target,app:'CalculatorApp',control:'Seven'}},'Add numbers'))
  assert(!nova.routine({step,target:{app:'StartMenuExperienceHost'}},'Open Notepad'))
  assert(!nova.routine({step,target:{app:'SearchHost',control:'Paint, Install',roleName:'ControlType.ListItem'}},'Open Paint'))
  for(const control of ['','OK','Save','Close','Yes','Pair device','Account settings'])
    assert(!nova.routine({step,target:{...target,app:'browser',control}},'Turn off Bluetooth'),control)
  assert(!nova.routine({step:{kind:'key',value:'space'},target},'Turn off Wi-Fi'))
  assert(!nova.routine({step:{kind:'key',value:'enter'},target:{app:'chrome',roleName:'ControlType.Edit',control:'Message'}},'Say hi'))
  assert(!nova.routine({step:{kind:'key',value:'enter'},target:{app:'SearchHost',roleName:'ControlType.Edit',control:'Search box'}},'Open Notepad'))
  assert(nova.routine({step:{kind:'key',value:'enter'},target:{app:'chrome',roleName:'ControlType.Edit',control:'Search Wikipedia'}},'Find cats'))
  assert(nova.routine({step:{kind:'type',value:'cats'},target:{app:'chrome',roleName:'ControlType.Edit',control:'Address and search bar'}},'Search cats'))
  assert(nova.routine({step:{kind:'type',value:'Hello'},target:{app:'Notepad'}},'Type hello'))
  assert(!nova.routine({step:{kind:'type',value:'Hello'},target:{app:'WindowsTerminal'}},'Type hello'))
})

test('actions are checked for consequences independently of the overall goal',async()=>{
  const task=nova.createTask('Find the file and delete it')
  const options={signal,run:async()=>assert.fail('unnecessary screenshot')}
  const check=(step,control,app='explorer',roleName='ControlType.Button')=>
    nova.assess(task,{step,target:{app,control,roleName}},options)
  assert.equal(await check({kind:'key',value:'tab'},'Delete'),undefined)
  assert.equal(await check({kind:'type',value:'Delete this message'},'Editor','Notepad'),undefined)
  assert.equal(await check({kind:'key',value:'delete'},'Editor','Notepad','ControlType.Edit'),undefined)
  assert.match(await check({kind:'key',value:'delete'},'report.pdf'),/Delete.*report.pdf/)
  assert.match(await check({kind:'click'},'Move to Recycle Bin'),/Delete/)
  assert.match(await check({kind:'key',value:'space'},'Place your order'),/purchase/)
  assert.match(await check({kind:'key',value:'enter'},'Message Sam','Chrome','ControlType.Edit'),/Send/)
  assert.match(await check({kind:'click'},'Buy now'),/payment/)
  assert.match(await check({kind:'double_click'},'Publish'),/share/)
  assert.match(await check({kind:'click'},'Send','Chrome','ControlType.TabItem'),/Send/)
  await assert.rejects(check({kind:'type',value:'hello'},'Search','powershell'),e=>e.notice.includes('system tool'))
  await assert.rejects(check({kind:'key',value:'enter'},'','WindowsTerminal'),e=>e.notice.includes('system tool'))
  assert.equal(await check({kind:'key',value:'windows'},'','WindowsTerminal'),undefined)
  assert.equal(await check({kind:'key',value:'alt+tab'},'','cmd'),undefined)
})

test('ambiguous screen actions use a read-only effect check and fail closed on a missing decision',async()=>{
  const task=nova.createTask('Send Sam my reply')
  const proposal={step:{kind:'click',x:-1759,y:801},target:{app:'Chrome',window:frame.window,stamp:'private'}}
  const options={signal,run:async data=>{
    assert.deepEqual(data,{op:'look',window:frame.window})
    return frame
  }}
  const captured=[]
  const response=effect=>async(url,config)=>{
    captured.push(JSON.parse(config.body))
    return Response.json({effect,detail:'Message to Sam'})
  }
  const check=effect=>nova.assess(task,proposal,{...options,request:response(effect)})
  assert.equal(await check('routine'),undefined)
  assert.match(await check('send'),/Send.*Sam/)
  assert.match(await check('purchase'),/purchase/)
  assert.match(await check('delete'),/Delete/)
  for(const effect of ['stop','click','constructor',null])await assert.rejects(check(effect),e=>e.notice.includes('take over'))
  assert.equal(captured.length,8)
  // A refusal of the pending step is dropped unsent and reported to the model.
  task.pending=proposal
  assert.equal(await check('stop'),undefined)
  assert.equal(task.pending,null)
  assert.match(task.history.at(-1),/^Not done: Click — the safety check did not allow/)
  captured.pop()
  for(const body of captured){
    assert.equal(body.op,'assess')
    assert.equal(body.image,frame.image)
    assert.deepEqual(body.action.at,[80,400])
    assert(!JSON.stringify(body).includes('private'))
  }
  const cancel=new AbortController()
  await assert.rejects(nova.assess(task,proposal,{...options,signal:cancel.signal,request:async(...args)=>{
    cancel.abort()
    return response('routine')(...args)
  }}),{name:'AbortError'})
  await assert.rejects(nova.assess(task,proposal,{...options,run:async()=>({...frame,window:'new'})}),
    e=>e.notice.includes('take over'))
})

test('Nova rechecks the display after opening Start before taking another input',async()=>{
  const task=nova.createTask('Open Settings')
  const inputs=[]
  const options={signal,pause,show:pause,run:async data=>{
    if(data.op==='look')return frame
    if(data.op==='prepare')return {stamp:'target'}
    inputs.push(data.kind)
    return {ok:true}
  },model:async()=>inputs.length?{done:'Start is open'}:{steps:[{kind:'key',value:'windows'},{kind:'click'}]}}
  await nova.advance(task,options)
  assert.equal((await nova.advance(task,options)).done,'Start is open')
  assert.deepEqual(inputs,['key'])
  // Typing batched after the Windows key continues without another model turn.
  const batch=nova.createTask('Open Notepad')
  const sent=[]
  const run=async data=>{
    if(data.op==='look')return frame
    if(data.op==='prepare'){if(sent.length)assert.equal(data.window,undefined);return {stamp:'t',app:'SearchHost',roleName:'ControlType.Edit'}}
    sent.push(data.value)
    return {ok:true}
  }
  let looks=0
  const model=async()=>looks++?{done:'ok'}:{steps:[{kind:'key',value:'windows',window:'10,1'},{kind:'type',value:'notepad',window:'10,1'},
    {kind:'key',value:'enter',window:'10,1'},{kind:'click',x:1,y:1,window:'10,1'}]}
  for(let n=0;n<4;n++)await nova.advance(batch,{signal,pause,show:pause,run,model})
  assert.deepEqual(sent,['windows','notepad','enter'])
  assert.equal(looks,2)
})


test('“Open Settings” is an ordinary goal: Nova looks at the screen first and recovers a transient capture failure',async()=>{
  for(const goal of ['Open Settings','Open Settings and turn on Bluetooth']){
    const task=nova.createTask(goal)
    const calls=[]
    const options={signal,pause,show:async()=>assert.fail('No input before the model has seen the screen'),run:async data=>{
      calls.push(data.op)
      if(calls.length===1)throw Object.assign(Error('No active window'),{desktopNotice:'No frame'})
      return frame
    },model:async (current,observed)=>{
      assert.equal(observed,frame)
      assert.equal(current.goal,goal)
      assert.deepEqual(current.history,[])
      return {done:'Settings is open',completed:true}
    }}
    assert.equal((await nova.advance(task,options)).completed,true)
    assert.deepEqual(calls,['look','look'])
    task.after.push('After that, open Settings.')
    assert(nova.nextGoal(task,{done:'Done',completed:true}))
    assert.deepEqual(task.queue,[])
  }
})

test('a model Win+I or Start click invalidates further input planned for the old desktop',async()=>{
  for(const first of [nova.mapAction({type:'keypress',keys:['Win','I']},frame),{kind:'click',x:4,y:5}]){
    const task=nova.createTask('Find the Bluetooth toggle')
    const actions=[]
    let looks=0
    const options={signal,pause,show:pause,
      run:async data=>{
        if(data.op==='look'){looks++;return frame}
        if(data.op==='prepare')return data.kind==='drag'?{windowChanged:true}:{stamp:'Start'}
        actions.push(data.kind)
        return {ok:true}
      },model:async()=>looks===1?{steps:[first,{kind:'drag',x:1,y:1,toX:2,toY:2}]}:{done:'New screen'}}
    await nova.advance(task,options)
    assert.equal((await nova.advance(task,options)).done,'New screen')
    assert.equal(looks,2)
    assert.deepEqual(actions,[first.kind])
    assert.deepEqual(task.history.length,1)
  }
})
