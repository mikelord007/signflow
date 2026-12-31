'use strict'
const {execFile}=require('node:child_process')
const {join}=require('node:path')
const fs=require('node:fs')
const {setTimeout:delay}=require('node:timers/promises')

function fail(message){throw Object.assign(Error('Nova stopped'),{notice:message})}
// Keep helper failures separate from service and launcher errors. Never
// include a screenshot, target title, command text or raw OS error in a notice.
function desktopError(data){
  const message=data.op==='look'?'Nova couldn’t capture the screen. Focus a window without a protected field and try again.':
    data.op==='apply'?'Windows didn’t confirm the action. Check the result before trying again.':
    data.kind==='open'?'Nova couldn’t find that installed app.':
    'Nova couldn’t identify the target for this step. Check the active window and try again.'
  return Object.assign(Error('Desktop unavailable'),{desktopNotice:message})
}
function native(data,signal){
  signal.throwIfAborted()
  return new Promise((resolve,reject)=>{
    const child=execFile(join(__dirname,'SignFlowLocate.exe'),['--nova',String(process.pid)],
      {signal,shell:false,windowsHide:true,timeout:5500,maxBuffer:1500000},(error,result)=>{
        if(error||!result||signal.aborted)return reject(desktopError(data))
        try{resolve(JSON.parse(result))}catch{reject(desktopError(data))}
      })
    child.stdin.on('error',()=>{})
    child.stdin.end(Buffer.from(JSON.stringify(data)).toString('base64')+'\n')
  })
}

// Both routes are fixed system actions. Never turn a transcript or a model
// response into a protocol URL. A successful handoff must never be repeated.
async function launchSettings(signal,run=native,open=uri=>require('electron').shell.openExternal(uri)){
  signal.throwIfAborted()
  try{await open('ms-settings:');return}
  catch{signal.throwIfAborted()}
  try{
    const result=await run({op:'settings'},signal)
    if(result?.ok)return
  }catch{signal.throwIfAborted()}
  fail('Windows couldn’t open Settings. Try pressing Win + I on your keyboard.')
}

const allowedKeys=new Set(['enter','tab','space','up','down','left','right','home','end','page up','page down',
  'windows','shift+tab','alt+tab','ctrl+a','ctrl+f','ctrl+l','ctrl+t','ctrl+s','ctrl+z','backspace','delete'])
const plain=(value,max)=>typeof value==='string'&&value.trim()&&value.length<=max&&!/[\p{Cc}\p{Cf}\p{Cs}]/u.test(value)
const normalizeKey=s=>s.toLowerCase().replace(/control/g,'ctrl').replace(/^(win|super|meta)$/,'windows')
  .replace(/arrow/,'').replace(/\s*\+\s*/g,'+').replace(/^(ctrl|shift|alt) /,'$1+')

// Match a whole system launch, never an app's Settings button or an
// instruction embedded in a quote, negative request or text to type.
function instruction(text){
  return text.trim().replace(/^(?:(?:can|could|would|will) you |please,? |nova[, ]+)+/i,'').replace(/[.?!]+$/,'')
}
function settingsRequest(text){
  text=text.replace(/ +/g,' ').replace(/^actually,? /i,'').replace(/ instead$/i,'')
  return /^(?:(?:open(?: up)?|launch|go to|bring up|show(?: me)?|take me to|pull up) )?(?:(?:my|the) )?(?:(?:windows|system|pc|computer) )?settings(?: app)?(?: for me)?(?:,? please)?$/i.test(text)
}
function firstSteps(goal){
  // For a compound task use the local launch first, then let the model
  // see the new screen and the full goal before proposing further input.
  if(!plain(goal,384))return []
  const [first,rest]=instruction(goal).split(/(?:,? (?:and then|then|and) |[,;.] )/i,2)
  if(rest&&/^(?:open|launch|go to|bring up|show|take me to|pull up) /i.test(first)&&settingsRequest(first)&&
     /^(?:turn|change|enable|disable|switch|toggle|set|find|go|click|select|open|check|show|search|scroll|type|press)\b/i.test(rest))
    return [{kind:'settings'}]
  return []
}

// This path needs no model or display capture. Parse complete instructions only.
// An unrecognized clause invalidates the whole sequence.
function commands(text){
  if(!plain(text,384))return
  const request=instruction(text)
  if(settingsRequest(request))return [{kind:'settings',value:'Settings'}]
  const pieces=request.split(/(?:,?\s+(?:and then|then|and)\s+|,\s*)(?=(?:open|launch|click|scroll|type|press)\s)/i)
  if(pieces.length>12||pieces.length===1&&firstSteps(text).length)return
  const list=[]
  for(const piece of pieces){
    const m=/^(open|launch|click|scroll|type|press)\s+(.+)$/i.exec(piece)
    if(!m)return
    let value=m[2].trim().replace(/^["“](.*)["”]$/,'$1')
    if(!value)return
    switch(m[1].toLowerCase()){
      case 'launch': case 'open':
        value=value.replace(/^(?:the |my )/i,'').replace(/ app$/i,'')
        if(/(?:,|\b(?:and|then))\s*(?:turn|change|enable|disable|switch|toggle|set|find|send|delete|buy|go)\b/i.test(value))return
        if(!plain(value,80)||/[\\/:]/.test(value))return
        list.push({kind:/^(?:(?:windows|system|pc) )?settings$/i.test(value)?'settings':'open',value})
        break
      case 'type': list.push({kind:'type',value});break
      case 'press':{
        const code=normalizeKey(value)
        if(!allowedKeys.has(code))return
        list.push({kind:'key',value:code});break
      }
      case 'scroll':
        if(!/^(up|down)$/i.test(value))return
        list.push({kind:'scroll',value:value.toLowerCase()});break
      case 'click':
        value=value.replace(/^(?:on |the )+/i,'').replace(/ button$/i,'')
        if(!plain(value,80))return
        list.push({kind:'label',value});break
    }
  }
  return list
}
function mapAction(action,frame){
  const bad=()=>fail('Nova couldn’t safely translate this step into Windows input.')
  if(!action||typeof action!=='object'||action.keys?.length&&action.type!=='keypress')return bad()
  function point(p){
    if(!Number.isInteger(p?.x)||!Number.isInteger(p?.y)||p.x<0||p.y<0||p.x>=frame.w||p.y>=frame.h)return bad()
    return {x:frame.left+Math.floor((p.x+.5)*frame.width/frame.w),y:frame.top+Math.floor((p.y+.5)*frame.height/frame.h)}
  }
  switch(action.type){
    case 'screenshot':case 'wait':return {kind:'wait'}
    case 'click':
      if(!['left','right'].includes(action.button))return bad()
      return {kind:action.button==='left'?'click':'right_click',...point(action)}
    case 'double_click':case 'move':return {kind:action.type,...point(action)}
    case 'scroll':
      if(!Number.isFinite(action.scroll_y)||!action.scroll_y||action.scroll_x)return bad()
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
      const value=normalizeKey(action.keys.join('+'))
      if(/^(?:win|windows|super|meta)\+i$/.test(value))return {kind:'settings'}
      if(!allowedKeys.has(value))return bad()
      return {kind:'key',value}
    }
    default:return bad()
  }
}
function label(step,target){
  const what={type:'Type “'+step.value+'”',key:'Press '+step.value,scroll:'Scroll '+step.value,label:'Click “'+step.value+'”',
    open:'Open '+step.value,settings:'Open Windows Settings',click:'Click',double_click:'Double-click',right_click:'Right-click',
    move:'Point',drag:'Drag',wait:'Wait'}[step.kind]
  return what+(target?.app?' · '+target.app:'')
}
// The same fixed, packaged HTTPS service as Flow Dive. Only the Worker
// authenticates with OpenAI. No app preference or IPC can change the host.
const client=require('node:crypto').randomUUID()
const headers={Origin:'app://signflow','X-SignFlow-Client':client}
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
async function shared(input,signal,request){
  signal.throwIfAborted()
  const res=await request(endpoint()+'nova',{method:'POST',redirect:'error',
    signal:AbortSignal.any([signal,AbortSignal.timeout(input.op==='plan'?52000:20000)]),
    headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(input)})
  signal.throwIfAborted()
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
async function follow(task,text,signal,request=fetch){
  if(!plain(text,384))return 'unclear'
  const result=await shared({op:'follow',goal:task.goal,history:task.history.slice(-6),
    queued:task.after,latest:text},signal,request)
  return ['continue','append','replace','stop','unclear'].includes(result?.intent)?result.intent:'unclear'
}
function nextGoal(task,result){
  if(!task.after.length||!result.completed)return false
  task.previous={goal:task.goal,outcome:result.done.replace(/\s+/g,' ')}
  task.goal=task.after.shift()
  const queued=instruction(task.goal).replace(/^(?:after that|when you(?:'re|’re| are) done|then),? /i,'')
  task.queue=settingsRequest(queued)?[{kind:'settings'}]:firstSteps(queued)
  task.prior=undefined
  return true
}
async function suggest(task,frame,signal,request=fetch){
  const data=await shared({op:'plan',image:frame.image,goal:task.goal,history:task.history.slice(-12),
    prior:task.prior,previous:task.previous},signal,request)
  if(typeof data?.answer==='string'&&data.answer.trim()){
    const answer=data.answer.trim()
    return {done:answer.replace(/^\[DONE\]\s*/,'').slice(0,600)||'Finished.',completed:answer.startsWith('[DONE]')}
  }
  if(!Array.isArray(data?.actions)||!data.actions.length||data.actions.length>8)
    fail('Nova couldn’t verify the next steps.')
  return {steps:data.actions.map(action=>({...mapAction(action,frame),window:frame.window}))}
}
// Check the effect of the next input, not the eventual goal. Navigating to
// a draft or selecting a file is separate from sending or deleting it.
function directEffect({step,target={}}){
  const {app='',control='',roleName=''}=target
  const key=step.kind==='key'?step.value:''
  if(key==='delete'&&!(/^(?:Notepad|Wordpad)$/i.test(app)&&/\.(Edit|Document)$/.test(roleName)))return 'Delete the selection'
  const activate=['click','label','double_click'].includes(step.kind)||['enter','space'].includes(key)
  if(!activate)return
  const edit=/\.(Edit|Document|ComboBox)$/.test(roleName)
  if(key==='enter'&&(edit&&!/\bsearch\b/i.test(control)&&/^(?:Slack|Discord|WhatsApp|Telegram|ms-teams|Teams)$/i.test(app)||
     /\b(?:message|chat|reply|comment|compose)\b/i.test(control)))return 'Send or post the current message'
  if(edit&&key!=='enter'&&step.kind!=='label')return
  const name=(step.kind==='label'?step.value:control).normalize('NFKC').replace(/[&\p{Cf}]/gu,'').trim()
  if(/\b(?:delete|remove|trash|erase|discard|uninstall|overwrite|wipe|reset|empty recycle bin|move to (?:the )?recycle bin)\b/i.test(name))return 'Delete or change data'
  if(/\b(?:send|post|publish|share|submit|invite|upload|forward message)\b/i.test(name))return 'Send or share information'
  if(/\b(?:buy|pay|purchase|order now|place (?:your )?order|checkout|check out|subscribe|donate|transfer funds)\b/i.test(name))return 'Make a purchase or payment'
  if(/\b(?:grant access|allow access|install|shut down|restart now|sign out|disconnect|forget device)\b/i.test(name))return 'Change access or interrupt a service'
}
function routine({step,target={}},goal=''){
  if(!step||directEffect({step,target}))return false
  if(['open','settings','move','scroll'].includes(step.kind))return true
  const {app='',control='',roleName='',navigation}=target
  const key=step.kind==='key'?step.value:''
  if(['windows','tab','shift+tab','ctrl+f','ctrl+l','ctrl+t','alt+tab','page up','page down'].includes(key))return true
  const shell=/^(?:StartMenuExperienceHost|SearchHost|SearchApp)$/i.test(app)
  const settings=/^SystemSettings$/i.test(app)
  const editor=/^(?:Notepad|Wordpad)$/i.test(app)
  const search=/\.(Edit|ComboBox)$/.test(roleName)&&/\bsearch\b/i.test(control)
  const requested=value=>value.length>=3&&goal.toLowerCase().includes(value.toLowerCase())
  if(step.kind==='type'){
    if(editor)return true
    return (shell||search)&&/^[\p{L}\p{N} .,'’!?-]{1,120}$/u.test(step.value)
  }
  if(key&&editor&&/\.(Edit|Document)$/.test(roleName)&&key!=='ctrl+s')return true
  if(key==='enter'&&search&&settings)return true
  if(!['click','label'].includes(step.kind)&&!['enter','space'].includes(key))return false
  if(!key&&navigation===true)return true
  if(app.toLowerCase()==='explorer'&&control==='Start')return true
  if(shell)return control==='Settings'||requested(control)&&/\.(ListItem|Button)$/.test(roleName)
  if(!settings||!control||/connect|pair|security|permission|password|account|firewall|privacy/i.test(control))return false
  if(/\.(?:ListItem|TreeItem|Hyperlink|TabItem)$/.test(roleName))return true
  const label=control.replace(/(?:[, ]+(?:on|off|toggle switch))+$/i,'')
  return requested(label)&&/\b(?:turn|enable|disable|toggle|switch|change|open|show)\b/i.test(goal)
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
  if(/^(?:cmd|powershell|pwsh|WindowsTerminal|conhost|regedit|wscript)$/i.test(app)&&
     !['move','scroll'].includes(step.kind))fail('Nova stopped at a system tool. Please take over.')
  const explicit=directEffect(proposal)
  if(explicit)return explicit+(control?' · '+control:'')+(app?' · '+app:'')
  if(routine(proposal,task.goal))return
  if(!task.visual){
    // Local commands never upload a display. Limit these to a verified
    // edit field or an identified navigation control when intent is clear.
    if(step.kind==='type'&&/\.(Edit|Document)$/.test(roleName))return
    if(step.kind==='label'&&/^(?:back|forward|settings|help|menu|preferences|zoom in|zoom out|more options)$/i.test(step.value))return
    throw Object.assign(Error('Needs screen context'),{needsScreen:true,
      notice:'Nova needs screen control for this task. The SignFlow service is unavailable.'})
  }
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
    if(effect==='routine'&&typeof detail==='string')return
    if(typeof effect!=='string'||!Object.hasOwn(effects,effect)||!plain(detail,180))return uncertain()
    return effects[effect]+' · '+detail
  }catch{
    signal.throwIfAborted()
    return uncertain()
  }
}
function createTask(goal,local){
  return {goal,after:[],queue:local?.slice()||firstSteps(goal),visual:!local,history:[],turns:0}
}
// One in-memory task per bar. A reviewed target is single-use. The screen
// and the executable instructions never cross into the renderer.
async function advance(task,{signal,run=native,show,openSettings,model=suggest,pause=delay}){
  const active=()=>signal.throwIfAborted()
  active()
  let continuingBatch=false
  if(task.pending){
    const {step,target}=task.pending
    task.pending=null
    if(step.kind==='settings'){
      await launchSettings(signal,run,openSettings)
    }else{
      await show(target,step)
      active()
      const result=await run({...step,op:'apply',stamp:target.stamp},signal)
      if(!result?.ok)fail('The target changed. Check the active app before trying again.')
    }
    // Opening Start or switching windows invalidates the remaining
    // coordinates and keyboard focus in this batch.
    if(task.visual&&(step.kind==='settings'||step.kind==='key'&&['windows','alt+tab'].includes(step.value)))task.queue=[]
    if(!task.visual&&['open','settings'].includes(step.kind))
      task.opened=step.kind==='settings'?'SystemSettings':step.value
    continuingBatch=task.visual&&task.queue.length>0
    task.history.push(label(step))
    await pause(step.kind==='open'||step.kind==='settings'?950:380,undefined,{signal})
    active()
  }
  while(true){
    active()
    if(!task.queue.length){
      continuingBatch=false
      if(!task.visual)return {done:'Finished '+task.history.length+' step'+(task.history.length===1?'':'s')+'.'}
      if(++task.turns>16)fail('Nova reached the task limit. Check your screen before continuing.')
      let frame
      try{frame=await run({op:'look'},signal)}
      catch(error){
        // Windows can briefly have no foreground window during an app switch.
        // Only repeat the observation, never a click, key or launch.
        active()
        if(!error.desktopNotice)throw error
        await pause(350,undefined,{signal})
        active()
        frame=await run({op:'look'},signal)
      }
      active()
      const display=[frame.left,frame.top,frame.width,frame.height].join(',')
      if(task.display&&task.display!==display)fail('The active display changed. Start again on that display.')
      task.display=display
      const next=await model(task,frame,signal)
      active()
      if(next.done)return next
      task.queue=next.steps
    }
    const step=task.queue.shift()
    if(step.kind==='wait'){await pause(700,undefined,{signal});continue}
    if(task.history.length>=32)fail('Nova reached the action limit. Please check your screen.')
    const target=step.kind==='settings'?{}:await run({...step,op:'prepare'},signal)
    active()
    // A click can open a new window (for example Start). Discard all
    // remaining actions planned against the old screenshot before observing.
    if(continuingBatch&&target?.windowChanged){task.queue=[];continue}
    if(step.kind!=='settings'&&!target?.stamp)fail('Nova couldn’t verify this target.')
    if(task.opened&&!['open','settings'].includes(step.kind)){
      // Don't type into the old app if a local launch hasn't taken focus.
      const name=value=>value.toLowerCase().replace(/\s/g,'')
      if(!target.app||name(target.app)!==name(task.opened))
        fail('Nova couldn’t verify the app that opened. Check the active window.')
    }
    task.pending={step,target}
    return {label:label(step,target),target,step}
  }
}
module.exports={available,commands,mapAction,native,createTask,advance,suggest,label,routine,assess,follow,nextGoal}
