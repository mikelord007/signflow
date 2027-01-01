'use strict'
const {execFile}=require('node:child_process')
const {join}=require('node:path')
const fs=require('node:fs')
const mac=process.platform==='darwin'
const system=mac?'macOS':'Windows'
const launcher=mac?/^(?:Spotlight|Dock|Launchpad)$/i:/^(?:StartMenuExperienceHost|SearchHost|SearchApp)$/i
const {setTimeout:delay}=require('node:timers/promises')

// A local activity record of each helper call, service call and step, so a
// task that stops for no visible reason can be explained afterwards. Never
// screenshots and never the text Nova typed. It stays on this PC, in the
// SignFlow data folder, and is cut back when it passes about 400 KB.
// SIGNFLOW_NOVA_LOG names a different file for a developer.
let traceFile=process.env.SIGNFLOW_NOVA_LOG
function record(file){
  if(traceFile)return
  traceFile=file
  try{
    if(fs.statSync(file).size>400000){
      const text=fs.readFileSync(file,'utf8')
      fs.writeFileSync(file,text.slice(text.indexOf('\n',text.length-200000)+1))
    }
  }catch{ /* No record yet. */ }
}
function trace(...parts){
  if(!traceFile)return
  try{fs.appendFileSync(traceFile,new Date().toISOString().slice(11,23)+' '+parts.map(part=>typeof part==='string'?part:JSON.stringify(part)).join(' ')+'\n')}
  catch{ /* Diagnostics never affect a task. */ }
}
function fail(message){trace('stop',message);throw Object.assign(Error('Nova stopped'),{notice:message})}
// Keep helper failures separate from service and launcher errors. Never
// include a screenshot, target title, command text or raw OS error in a notice.
function desktopError(data){
  const message=data.op==='look'?'Nova couldn’t capture the screen. Focus a window without a protected field and try again.':
    data.op==='apply'?system+' didn’t confirm the action. Check the result before trying again.':
    'Nova couldn’t identify the target for this step. Check the active window and try again.'
  return Object.assign(Error('Desktop unavailable'),{desktopNotice:message})
}
function native(data,signal){
  signal.throwIfAborted()
  const began=Date.now()
  return new Promise((resolve,reject)=>{
    const child=execFile(mac?require('./mac.cjs').helper('SignFlowNova'):join(__dirname,'SignFlowLocate.exe'),['--nova',String(process.pid)],
      {signal,shell:false,windowsHide:true,timeout:5500,maxBuffer:1500000},(error,result,why)=>{
        const what=[data.op,data.kind,data.kind==='type'?'('+String(data.value||'').length+' characters)':data.value,Number.isInteger(data.x)?data.x+','+data.y:''].filter(Boolean).join(' ')
        if(error||!result||signal.aborted){
          trace('helper',what,'refused',error?.killed?'timeout':error?.code??'',String(why||'').slice(0,60),Date.now()-began+'ms')
          return reject(desktopError(data))
        }
        try{
          const reply=JSON.parse(result)
          trace('helper',what,{ok:reply.ok,prepared:!!reply.stamp,imageBytes:reply.image?.length,windowChanged:reply.windowChanged},Date.now()-began+'ms')
          resolve(reply)
        }catch{reject(desktopError(data))}
      })
    child.stdin.on('error',()=>{})
    child.stdin.end(Buffer.from(JSON.stringify(data)).toString('base64')+'\n')
  })
}

// Nova has no built-in commands, app list or shortcuts of its own. Every step
// comes from the model looking at a fresh screenshot. This is only the set of
// keys the native helper can send. Win+R and other shell shortcuts stay out.
const allowedKeys=new Set(['enter','tab','space','escape','up','down','left','right','home','end','page up','page down',
  'backspace','delete','f5','windows','windows+i','windows+e','windows+d','windows+s','windows+a',
  'shift+tab','alt+tab','alt+left','alt+right','ctrl+tab','ctrl+shift+tab','ctrl+home','ctrl+end',
  'ctrl+a','ctrl+c','ctrl+f','ctrl+l','ctrl+n','ctrl+r','ctrl+s','ctrl+t','ctrl+v','ctrl+w','ctrl+x','ctrl+z'])
const globalKey=value=>mac?['cmd+tab','cmd+space'].includes(value):value==='alt+tab'||value.startsWith('windows')
const macKeys=new Set([...allowedKeys].filter(key=>!key.startsWith('windows')&&!key.startsWith('ctrl+')&&!['alt+tab','f5'].includes(key)))
for(const key of ['ctrl+tab','ctrl+shift+tab','cmd+space','cmd+tab','cmd+left','cmd+right','cmd+up','cmd+down',
  ...[...'acflnrstvwxz'].map(letter=>'cmd+'+letter)])macKeys.add(key)
const plain=(value,max)=>typeof value==='string'&&value.trim()&&value.length<=max&&!/[\p{Cc}\p{Cf}\p{Cs}]/u.test(value)
const keyNames={control:'ctrl',ctl:'ctrl',option:'alt',win:'windows',cmd:'windows',super:'windows',meta:'windows',
  return:'enter',esc:'escape',del:'delete',spacebar:'space',arrowup:'up',arrowdown:'down',arrowleft:'left',
  arrowright:'right',pageup:'page up',pagedown:'page down',pgup:'page up',pgdn:'page down'}
const modifiers=['ctrl','alt','shift','windows',...(mac?['cmd']:[])]
// The model names keys loosely (CTRL, Return, ArrowDown, Page_Down). Use one
// spelling and one modifier order so they match the native key table.
function normalizeKey(keys){
  const parts=keys.flatMap(key=>key.split('+')).map(key=>{
    const name=key.trim().toLowerCase().replace(/[\s_-]+/g,'')
    if(mac&&['command','cmd','meta','super'].includes(name))return 'cmd'
    return keyNames[name]||name
  }).filter(Boolean)
  const held=modifiers.filter(name=>parts.includes(name))
  const rest=parts.filter(name=>!modifiers.includes(name))
  if(!rest.length&&held.at(-1)==='windows')return held.join('+')
  return [...held,...rest].join('+')
}
// Feedback for the model when it asks for input Nova won't send. The task
// continues from a new screenshot instead of ending.
function unsupported(action){
  const type=plain(action?.type,24)?action.type:'requested'
  if(type==='keypress'&&Array.isArray(action.keys))
    return 'the key combination '+action.keys.filter(key=>plain(key,16)).join('+').slice(0,60)+' is not available. Use the pointer or another key.'
  if(type==='type')return 'typing takes one line of plain text. Press Enter as a separate key.'
  if(type==='scroll')return 'only vertical scrolling is available.'
  return 'the '+type+' action is not available or points outside the screenshot.'
}
function mapAction(action,frame){
  const bad=()=>fail('Nova couldn’t safely translate this step into '+system+' input.')
  if(!action||typeof action!=='object'||action.keys?.length&&action.type!=='keypress')return bad()
  function point(p){
    if(!Number.isInteger(p?.x)||!Number.isInteger(p?.y)||p.x<0||p.y<0||p.x>=frame.w||p.y>=frame.h)return bad()
    return {x:frame.left+Math.floor((p.x+.5)*frame.width/frame.w),y:frame.top+Math.floor((p.y+.5)*frame.height/frame.h)}
  }
  switch(action.type){
    case 'screenshot':return {kind:'wait',again:true}
    case 'wait':return {kind:'wait'}
    case 'click':
      if(!['left','right'].includes(action.button))return bad()
      return {kind:action.button==='left'?'click':'right_click',...point(action)}
    case 'double_click':case 'move':return {kind:action.type,...point(action)}
    case 'scroll':
      if(!Number.isFinite(action.scroll_y)||!action.scroll_y)return bad()
      return {kind:'scroll',...point(action),value:action.scroll_y<0?'up':'down'}
    case 'drag':{
      if(!Array.isArray(action.path)||action.path.length<2||action.path.length>512)return bad()
      const last=point(action.path.at(-1))
      return {kind:'drag',...point(action.path[0]),toX:last.x,toY:last.y}
    }
    case 'type':
      if(!plain(action.text,1500))return bad()
      return {kind:'type',value:action.text}
    case 'keypress':{
      if(!Array.isArray(action.keys)||!action.keys.every(k=>plain(k,16)))return bad()
      const value=normalizeKey(action.keys)
      if(!(mac?macKeys:allowedKeys).has(value))return bad()
      return {kind:'key',value}
    }
    default:return bad()
  }
}
function label(step,target){
  const what={type:'Type “'+step.value+'”',key:'Press '+step.value,scroll:'Scroll '+step.value,
    click:'Click',double_click:'Double-click',right_click:'Right-click',move:'Point',drag:'Drag',wait:'Wait'}[step.kind]
  return what+(target?.app?' · '+target.app:'')
}
// What the model reads back on its next turn. Without the control name it
// only saw “Click, Click, Click” and repeated itself.
function describe(step,target={}){
  const tidy=value=>typeof value==='string'?value.replace(/[\p{Cc}\p{Cf}\p{Cs}]/gu,' ').replace(/\s+/g,' ').trim().slice(0,100):''
  const name=tidy(target.control),role=tidy(target.roleName).replace(/^ControlType\./,'').toLowerCase(),app=tidy(target.app)
  const what=[name&&'“'+name+'”',role].filter(Boolean).join(' ')
  const keyboard=['type','key'].includes(step.kind)
  if(keyboard&&globalKey(step.value))return label(step)
  return label(step)+(what?(keyboard?' with focus on ':' on ')+what:'')+(app?' in '+app:'')
}
const missed={
  type:'no editable text field has keyboard focus. Click the field first.',
  key:'nothing in the active window has keyboard focus. Click the window first.',
  drag:system+' could not verify both ends of the drag.'}
function setback(task,text){
  if(++task.stuck>3)fail('Nova couldn’t make progress on this screen. Please take over.')
  task.history.push('Not done: '+text)
  task.queue=[]
}
// The same fixed, packaged HTTPS service as Flow Dive. Only the Worker
// authenticates with OpenAI. No app preference or IPC can change the host.
const client=require('node:crypto').randomUUID()
const headers={...(mac?{'X-SignFlow-Platform':'macOS'}:{}),Origin:'app://signflow','X-SignFlow-Client':client}
function endpoint(){
  const origin=require('./local-proxy.cjs').sharedOrigin(fs.readFileSync(join(__dirname,'signing-origin.txt'),'utf8').trim())
  if(!origin)fail('Nova screen control is unavailable in this build.')
  return origin+'/desktop/'
}
let readyUntil=0
async function available(signal,request=fetch){
  signal.throwIfAborted()
  if(request===fetch&&readyUntil>Date.now())return true
  try{
    const res=await request(endpoint()+'status',{method:'POST',redirect:'error',headers,
      signal:AbortSignal.any([signal,AbortSignal.timeout(5000)])})
    const ready=res.ok&&res.headers.get('X-SignFlow-Nova')==='1'
    if(ready&&request===fetch)readyUntil=Date.now()+60000
    return ready
  }catch{signal.throwIfAborted();return false}
}
async function shared(input,signal,request,pause=delay){
  signal.throwIfAborted()
  let res
  for(let attempt=0;;attempt++){
    const began=Date.now()
    res=await request(endpoint()+'nova',{method:'POST',redirect:'error',
      signal:AbortSignal.any([signal,AbortSignal.timeout(input.op==='plan'?52000:20000)]),
      headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(input)})
    signal.throwIfAborted()
    trace('service',input.op,res.status,Date.now()-began+'ms')
    // The service allows a few requests a minute per app. A long task waits
    // for the window to move on. A spent allowance (budget) still ends it.
    if(res.status!==429||attempt>=5||(await res.json().catch(()=>null))?.error!=='rate_limited')break
    await pause(8000,undefined,{signal})
  }
  if(!res.ok){
    if([403,404,503].includes(res.status))readyUntil=0
    fail(res.status===429?'Nova reached the shared usage limit. Try again later.':
      'SignFlow couldn’t process this step. Please try again later.')
  }
  if(Number(res.headers.get('content-length'))>256000)fail('Nova received an invalid response.')
  const raw=await res.text()
  signal.throwIfAborted()
  if(raw.length>60000)fail('Nova received an invalid response.')
  const data=JSON.parse(raw)
  if(data?.blocked)fail('Nova paused for safety. Please take over.')
  return data
}
async function follow(task,text,signal,request=fetch,pause){
  if(!plain(text,384))return 'unclear'
  const result=await shared({op:'follow',goal:task.goal,history:task.history.slice(-6),
    queued:task.after,latest:text},signal,request,pause)
  return ['continue','append','replace','stop','unclear'].includes(result?.intent)?result.intent:'unclear'
}
// Decide whether a finished utterance is conversation or work, and answer
// the conversation. Text only, no screenshot.
async function talk(text,chat,signal,request=fetch,pause){
  if(!plain(text,384))return
  const result=await shared({op:'talk',goal:text,history:chat.slice(-10)},signal,request,pause)
  if(!['reply','task','draw'].includes(result?.kind)||typeof result.reply!=='string')return
  return {kind:result.kind,reply:result.reply.replace(/\s+/g,' ').trim().slice(0,600)}
}
// A visual box can drift to the adjacent row even after a successful click.
// Only adjust a nearby outline for a named control on the same screen.
// The extra prepare is read-only. Its stamp is never retained or applied.
async function alignOutline(task,result,frame,signal,run){
  const a=task.outlineAnchor,p=result.point
  if(!mac||!a||!p||task.stuck||a.goal!==task.goal||!a.window||a.window!==frame.window||
     !a.app||!a.roleName||!a.control||a.control.length<3)return
  const words=s=>' '+s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()+' '
  const label=words(a.control)
  if(label.length<5||!words(task.goal).includes(label))return
  const {x,y,width,height}=p
  if(![x,y,width,height].every(Number.isSafeInteger)||width<height||height<8||height>80||
     a.x<x||a.x>=x+width||Math.abs(a.y-(y+height/2))<=height/2||
     Math.abs(a.y-(y+height/2))>Math.min(56,height*1.6))return
  const top=Math.round(a.y-height/2)
  if(top<frame.top||top+height>frame.top+frame.height)return
  signal.throwIfAborted()
  let hit
  try{hit=await run({op:'prepare',kind:'click',window:a.window,x:a.x,y:a.y},signal)}
  catch{signal.throwIfAborted();return}
  signal.throwIfAborted()
  if(hit?.stamp&&hit.window===a.window&&hit.app===a.app&&hit.control===a.control&&
     hit.roleName===a.roleName&&hit.x===a.x&&hit.y===a.y)result.point={...p,y:top}
}
// The model tends to stop one page short (the category, not the setting)
// and to forget to mark what it was asked to show. A quick text-only check
// of its report against the goal sends it back to carry on, at most twice.
async function review(task,result,signal,run=native,request=fetch){
  // The model gave up and called it done right after a step Windows did
  // not perform. Send it back to do that step rather than stop there.
  if(result.refused&&(task.retried||0)<2){
    task.retried=(task.retried||0)+1
    task.queue=[]
    task.history.push('Not done: the last step was NOT performed, so the goal is not reached. Look at the screen and do that step again.')
    return true
  }
  // An answer without the done mark gets the same look: the model also
  // stops early by describing a half-way screen.
  if(typeof result.done!=='string'||!result.done)return false
  // One look at the final screen answers both questions: is the exact
  // thing really open, and where is the item the user asked to be shown.
  let verdict,frame
  const early=task.early
  task.early=null
  if(early){
    verdict=await early.verdict
    signal.throwIfAborted()
    if(verdict)frame=early.frame
  }
  if(!verdict)try{
    frame=await run({op:'look'},signal)
    verdict=await shared({op:'verify',goal:task.goal,history:task.history.slice(-12),answer:result.done.slice(0,1200),image:frame.image},signal,request)
  }catch{signal.throwIfAborted();return false}
  trace('finish check',verdict?.complete,verdict?.found)
  if(verdict?.complete===false&&(task.reviews||0)<2){
    task.reviews=(task.reviews||0)+1
    task.queue=[]
    task.history.push('Not done: finishing — the goal is not reached yet. '+String(verdict.next||'').replace(/\s+/g,' ').slice(0,300)+
      ' Keep going until the exact thing the user named is itself open.')
    return true
  }
  if(verdict?.show===true&&!result.point&&verdict.found&&verdict.w>=2&&verdict.h>=2&&verdict.x+verdict.w<=frame.w&&verdict.y+verdict.h<=frame.h){
    const sx=frame.width/frame.w,sy=frame.height/frame.h
    result.point={x:Math.round(frame.left+verdict.x*sx),y:Math.round(frame.top+verdict.y*sy),width:Math.round(verdict.w*sx),height:Math.round(verdict.h*sy)}
  }
  if(verdict?.complete===true&&verdict.show===true&&verdict.found===true)
    await alignOutline(task,result,frame,signal,run)
  return false
}
function nextGoal(task,result){
  if(!task.after.length||!result.completed)return false
  task.previous={goal:task.goal,outcome:result.done.replace(/\s+/g,' ')}
  task.goal=task.after.shift()
  task.outlineAnchor=undefined
  task.queue=[]
  task.prior=undefined
  return true
}
async function suggest(task,frame,signal,request=fetch){
  const data=await shared({op:'plan',image:frame.image,goal:task.goal,history:task.history.slice(-12),
    prior:task.prior,previous:task.previous},signal,request)
  if(typeof data?.answer==='string'&&data.answer.trim()){
    let answer=data.answer.trim()
    trace('model answer',answer.length)
    // The model can end with the box of the thing it was asked to show, in
    // screenshot pixels. Turn it into screen pixels for the drawn circle.
    let point
    const mark=/\s*\bPOINT[ :]+(\d{1,4})[ ,]+(\d{1,4})[ ,]+(\d{1,4})[ ,]+(\d{1,4})\s*$/.exec(answer)
    if(mark){
      answer=answer.slice(0,mark.index).trim()
      const [x,y,w,h]=mark.slice(1).map(Number)
      if(w>=2&&h>=2&&x+w<=frame.w&&y+h<=frame.h){
        const sx=frame.width/frame.w,sy=frame.height/frame.h
        point={x:Math.round(frame.left+x*sx),y:Math.round(frame.top+y*sy),width:Math.round(w*sx),height:Math.round(h*sy)}
      }
    }
    const text=answer.replace(/^\[DONE\]\s*/,'').slice(0,1200)||'Finished.'
    // The model can claim success right after Windows refused its last
    // step (for example typing into a password field). Don't pass that on.
    if(answer.startsWith('[DONE]')&&task.stuck)
      return {done:'Not finished. '+system+' refused the last step, so check the screen. Nova reported: '+text,completed:false,refused:true}
    return {done:text,completed:answer.startsWith('[DONE]'),...(point?{point}:{})}
  }
  if(!Array.isArray(data?.actions)||!data.actions.length||data.actions.length>8)
    fail('Nova couldn’t verify the next steps.')
  const steps=[]
  for(const action of data.actions){
    try{steps.push({...mapAction(action,frame),window:frame.window})}
    catch(error){
      if(!error.notice)throw error
      steps.push({kind:'note',value:unsupported(action)})
      break
    }
  }
  trace('model steps',steps.map(({window,...step})=>step.kind==='type'?{...step,value:'('+step.value.length+' characters)'}:step))
  return {steps}
}
// Check the effect of the next input, not the eventual goal. Navigating to
// a draft or selecting a file is separate from sending or deleting it.
function directEffect({step,target={}}){
  const {app='',control='',roleName=''}=target
  const key=step.kind==='key'?step.value:''
  if(key==='delete'&&!(/^(?:Notepad|Wordpad|TextEdit)$/i.test(app)&&/\.(Edit|Document)$/.test(roleName)))return 'Delete the selection'
  const activate=['click','double_click'].includes(step.kind)||['enter','space'].includes(key)
  if(!activate)return
  const edit=/\.(Edit|Document|ComboBox)$/.test(roleName)
  if(key==='enter'&&(edit&&!/\bsearch\b/i.test(control)&&/^(?:Slack|Discord|WhatsApp|Telegram|ms-teams|Teams|Messages|Mail|Microsoft Teams)$/i.test(app)||
     /\b(?:message|chat|reply|comment|compose)\b/i.test(control)))return 'Send or post the current message'
  if(edit&&key!=='enter')return
  const name=control.normalize('NFKC').replace(/[&\p{Cf}]/gu,'').trim()
  if(/\b(?:delete|remove|trash|erase|discard|uninstall|overwrite|wipe|reset|empty recycle bin|move to (?:the )?recycle bin)\b/i.test(name))return 'Delete or change data'
  if(/\b(?:send|post|publish|share|submit|invite|upload|forward message)\b/i.test(name))return 'Send or share information'
  if(/\b(?:buy|pay|purchase|order now|place (?:your )?order|checkout|check out|subscribe|donate|transfer funds)\b/i.test(name))return 'Make a purchase or payment'
  if(/\b(?:grant access|allow access|install|shut down|restart now|sign out|disconnect|forget device)\b/i.test(name))return 'Change access or interrupt a service'
}
// Buttons whose name alone doesn't say what they commit. These, unnamed
// controls and anything about access get the screenshot check. A plainly
// named control such as a calculator key or a menu needs no model call.
const unclear=/\b(?:ok|okay|yes|confirm|continue|proceed|apply|accept|agree|allow|done|finish|save|replace|run|close|exit|quit|end task|sign in|log in|sign up|connect|pair|security|permission|password|account|firewall|privacy)\b/i
function routine({step,target={}},goal=''){
  if(!step||directEffect({step,target}))return false
  if(['move','scroll','right_click'].includes(step.kind))return true
  const {app='',control='',roleName='',navigation}=target
  const key=step.kind==='key'?step.value:''
  if(mac&&['cmd+a','cmd+c','cmd+f','cmd+l','cmd+t','cmd+left','cmd+right','cmd+up','cmd+down'].includes(key))return true
  if(globalKey(key)||['tab','shift+tab','escape','up','down','left','right','home','end','backspace','ctrl+a','ctrl+c','ctrl+f',
    'ctrl+l','ctrl+t','ctrl+tab','ctrl+shift+tab','alt+left','alt+right','ctrl+home','ctrl+end','page up','page down'].includes(key))return true
  const shell=launcher.test(app)
  const settings=/^System ?Settings$/i.test(app)
  const editor=/^(?:Notepad|Wordpad)$/i.test(app)
  const field=/\.(Edit|Document|ComboBox)$/.test(roleName)
  const search=field&&/\bsearch\b/i.test(control)
  // Text in a field is a draft until something submits it. The helper has
  // already refused password, protected and recipient fields.
  if(step.kind==='type')return editor||shell||field
  if(mac&&app==='TextEdit'&&field&&['enter','space','delete'].includes(key))return true
  if(key&&editor&&/\.(Edit|Document)$/.test(roleName)&&key!=='ctrl+s')return true
  if(step.kind==='click'){
    if(mac&&shell)return false
    if(navigation===true)return true
    // Start and Search often expose no control name, and a result there can
    // be “Install” from the Store as easily as an app. Those keep the check.
    return !!control&&!unclear.test(control)&&!/\b(?:install|get|download|uninstall|update)\b/i.test(control)
  }
  if(!['enter','space'].includes(key))return false
  // Enter in an app's own search field only runs the search.
  if(key==='enter'&&search&&!shell)return true
  if(!settings||!control||unclear.test(control))return false
  if(/\.(?:ListItem|TreeItem|Hyperlink|TabItem)$/.test(roleName))return true
  const label=control.replace(/(?:[, ]+(?:on|off|toggle switch))+$/i,'')
  const requested=label.length>=3&&goal.toLowerCase().includes(label.toLowerCase())
  return requested&&/\b(?:turn|enable|disable|toggle|switch|change|open|show)\b/i.test(goal)
}
const effects={
  delete:'Delete or overwrite data',send:'Send or share information',
  purchase:'Make a purchase or payment',other:'Make a consequential change'
}
// A second, read-only request can evaluate ambiguous controls (including
// unlabeled icons and Enter). It can never propose input or change a target.
async function assess(task,proposal,{signal,run=native,request=fetch}){
  signal.throwIfAborted()
  const {step,target}=proposal
  const {control='',app='',roleName=''}=target
  // Never send input into a console or the registry editor. Start, Alt+Tab
  // and the other desktop keys go to Windows, not to the app in front, so a
  // task that begins with a terminal focused can still leave it.
  if(/^(?:cmd|powershell|pwsh|WindowsTerminal|conhost|regedit|wscript|Terminal|iTerm2?|Script Editor|Automator)$/i.test(app)&&
     !['move','scroll'].includes(step.kind)&&!(step.kind==='key'&&globalKey(step.value)))
    fail('Nova stopped at a system tool. Please take over.')
  const explicit=directEffect(proposal)
  if(explicit)return explicit+(control?' · '+control:'')+(app?' · '+app:'')
  if(routine(proposal,task.goal))return
  const uncertain=()=>fail('Nova couldn’t tell what this action would do. Please take over.')
  try{
    const frame=await run({op:'look',window:target.window},signal)
    signal.throwIfAborted()
    if(!frame.image||!target.window||frame.window!==target.window||
       task.display&&task.display!==[frame.left,frame.top,frame.width,frame.height].join(','))return uncertain()
    const point=(x,y)=>[Math.floor((x-frame.left)*frame.w/frame.width),Math.floor((y-frame.top)*frame.h/frame.height)]
    const action={kind:step.kind,value:step.value,app,roleName,control}
    if(Number.isInteger(step.x))action.at=point(step.x,step.y)
    if(step.kind==='drag')action.to=point(step.toX,step.toY)
    const {effect,detail}=await shared({op:'assess',goal:task.goal,history:task.history.slice(-5),
      action,image:frame.image},signal,request)
    signal.throwIfAborted()
    if(effect==='stop'&&task.pending===proposal){
      // The check refused this one input. Drop it unsent and let the model
      // see why, so it can pick another route or hand over, not just end.
      task.pending=null
      setback(task,label(step)+' — the safety check did not allow this input because it looked unrelated to the goal, destructive or unclear. Leave it. Use another way or tell the user what they need to do.')
      return
    }
    if(effect==='routine'&&typeof detail==='string')return
    if(typeof effect!=='string'||!Object.hasOwn(effects,effect)||!plain(detail,180))return uncertain()
    return effects[effect]+' · '+detail
  }catch{
    signal.throwIfAborted()
    return uncertain()
  }
}
function createTask(goal){
  return {goal,after:[],queue:[],visual:true,history:[],turns:0,acted:0,stuck:0,reshoots:0}
}
// One in-memory task per bar. A reviewed target is single-use. The screen
// and the executable instructions never cross into the renderer.
async function advance(task,{signal,run=native,show,model=suggest,pause=delay}){
  const active=()=>signal.throwIfAborted()
  active()
  let continuingBatch=false
  if(task.pending){
    const {step,target,confirmed}=task.pending
    task.pending=null
    task.outlineAnchor=undefined
    await show(target,step)
    active()
    let sent=false,settle=0,stamp=target.stamp
    // Start and Search redraw their results while they load, which gives the
    // same row a new identity and made Windows refuse the click every so
    // often. For a control with no name, take the identity again right before
    // the input and use it when the window, app and kind of control still
    // match. A step the user approved keeps its original identity.
    if(!mac&&!confirmed&&Number.isInteger(step.x)&&!target.control){
      const fresh=await run({...step,op:'prepare'},signal).catch(()=>undefined)
      active()
      if(fresh?.stamp&&!fresh.control&&fresh.window===target.window&&fresh.app===target.app&&
         (fresh.roleName||'')===(target.roleName||''))stamp=fresh.stamp
    }
    try{sent=!!(await run({...step,op:'apply',stamp},signal))?.ok}
    catch(error){
      active()
      if(!error.desktopNotice)throw error
    }
    if(sent){
      if(mac&&step.kind==='click'&&target.control&&!launcher.test(target.app||'')){
        const {window,app,roleName,control,x,y}=target
        task.outlineAnchor={goal:task.goal,window,app,roleName,control,x,y}
      }
      task.acted++
      task.stuck=0
      if(step.kind==='key'&&globalKey(step.value)){
        // Pointer steps were aimed at the old screen. Keyboard steps the
        // model sent in the same breath (Windows key, then the app name) go
        // to whatever takes focus, which the helper verifies before typing.
        const next=task.queue.findIndex(item=>!['type','key','wait'].includes(item.kind))
        task.queue=task.queue.slice(0,next<0?undefined:next).map(({window,...item})=>item)
        settle=650
      }
      // Picking something in Start or Search launches an app. Looking too
      // soon shows the old desktop and the model opens Start again.
      // Wait for the launched window instead of a fixed time: see below.
      else if(step.kind!=='type'&&launcher.test(target.app||'')){
        settle=550
        task.leaving={window:target.window,until:Date.now()+3200,dock:mac&&target.app==='Dock'}
      }
      // Search results arrive a moment after the last letter. A look taken
      // too early shows an empty or half-filled list.
      else if(step.kind==='type'&&launcher.test(target.app||''))settle=1100
      continuingBatch=task.queue.length>0
      task.history.push(describe(step,target))
      task.lastKind=step.kind
    }else{
      // Windows refused because the control under the pointer or the focus
      // changed after the check. Never repeat a step the user approved.
      // Otherwise let the model look again and choose.
      if(confirmed)fail('The target changed. Check the active app before trying again.')
      setback(task,label(step)+' — the screen changed just before the input. Look again.')
    }
    // Give menus and new windows time to finish drawing before the next look.
    await pause(settle||(task.queue.length?250:600),undefined,{signal})
    active()
  }
  while(true){
    active()
    if(!task.queue.length){
      continuingBatch=false
      if(++task.turns>24)fail('Nova reached the task limit. Check your screen before continuing.')
      let frame
      try{frame=await run({op:'look'},signal)}
      catch(error){
        // Windows can briefly have no foreground window during an app switch.
        // Only repeat the observation, never a click, key or launch.
        active()
        if(!error.desktopNotice)throw error
        await pause(350,undefined,{signal})
        active()
        // A Dock launch can change focus before the first window is ready.
        // Use the remaining launch budget only for observations. Never
        // repeat the press or reuse an earlier screen after a refusal.
        for(let retry=0;;retry++){
          try{frame=await run({op:'look'},signal);break}
          catch(next){
            active()
            const remaining=task.leaving?.until-Date.now()
            if(!next.desktopNotice||!task.leaving?.dock||retry>=7||!(remaining>300))throw next
            await pause(300,undefined,{signal})
            active()
          }
        }
      }
      active()
      // After picking something in Start, look again until another window
      // has come to the front. A fast launch is seen at once and a slow one
      // is not mistaken for nothing having happened.
      const leaving=task.leaving
      task.leaving=undefined
      while(leaving&&frame.window===leaving.window&&Date.now()<leaving.until){
        await pause(300,undefined,{signal})
        active()
        frame=await run({op:'look'},signal).catch(()=>frame)
        active()
      }
      const display=[frame.left,frame.top,frame.width,frame.height].join(',')
      if(task.display&&task.display!==display)fail('The active display changed. Start again on that display.')
      task.display=display
      // A click or key that brought up a different window is often the last
      // step. Start the finish check on this screenshot now, beside the
      // model's own look, so a finished task does not wait for it afterwards.
      task.early=null
      if(model===suggest&&task.acted>0&&task.lastKind&&task.lastKind!=='type'&&task.seen&&task.seen!==frame.window&&(task.reviews||0)<2){
        const early={frame,verdict:shared({op:'verify',goal:task.goal,history:task.history.slice(-12),answer:'No report yet.',image:frame.image},signal,fetch).catch(()=>undefined)}
        task.early=early
      }
      task.seen=frame.window
      const next=await model(task,frame,signal)
      active()
      if(next.done)return next
      task.early=null
      task.queue=next.steps
    }
    const step=task.queue.shift()
    if(step.kind==='wait'){
      // An older service answers a new turn by asking for the screenshot it
      // was just sent. That exchange isn't a step of the task.
      if(step.again&&!task.queue.length&&++task.reshoots<=12)task.turns--
      await pause(step.again?150:700,undefined,{signal})
      continue
    }
    if(step.kind==='note'){setback(task,step.value);continue}
    if(task.acted>=40)fail('Nova reached the action limit. Please check your screen.')
    let target
    try{target=await run({...step,op:'prepare'},signal)}
    catch(error){
      active()
      if(!error.desktopNotice)throw error
    }
    active()
    // A click can open a new window (for example Start). Discard all
    // remaining actions planned against the old screenshot before observing.
    if(continuingBatch&&target?.windowChanged){task.queue=[];continue}
    if(!target?.stamp){
      // Tell the model why instead of ending the task. It sees this in the
      // history beside the next screenshot and can click the field first.
      setback(task,label(step)+' — '+(target?.windowChanged?'a different window is now active.':
        missed[step.kind]||system+' found no enabled, unprotected control at that point.'))
      continue
    }
    return task.pending={label:label(step,target),target,step}
  }
}
module.exports={trace,record,talk,review,available,mapAction,native,createTask,advance,suggest,label,describe,routine,assess,follow,nextGoal}
