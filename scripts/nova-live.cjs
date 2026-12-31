'use strict'
// Run Nova's real loop from a terminal and print what crosses each boundary:
// the native helper, the SignFlow service and the model's proposed steps.
//
//   node scripts/nova-live.cjs "open settings"          observe and plan only
//   node scripts/nova-live.cjs --act "open settings"    also send the input
//
// Both modes upload a screenshot of the active display through the SignFlow
// service and use its allowance. --act moves the pointer and types on this
// PC. Click the window you want Nova to start from during the countdown.
// Ctrl+C stops. A step that needs confirmation in the app ends the run here.
const {execFile}=require('node:child_process')
const {existsSync}=require('node:fs')
const {join}=require('node:path')
const nova=require('../apps/desktop/nova.cjs')

const args=process.argv.slice(2)
const act=args.includes('--act')
const at=args.indexOf('--helper')
const helper=at<0?[join(__dirname,'../apps/desktop/SignFlowLocate.exe'),
  join(process.env.LOCALAPPDATA||'','Programs/SignFlow/resources/app/SignFlowLocate.exe')].find(existsSync):args[at+1]
const goal=args.filter((value,index)=>!value.startsWith('--')&&(at<0||index!==at+1)).join(' ').trim()
if(!goal||!helper){
  console.error(goal?'SignFlowLocate.exe not found. Install SignFlow or pass --helper <path>.':'Usage: node scripts/nova-live.cjs [--act] [--helper <SignFlowLocate.exe>] "goal"')
  process.exit(2)
}
const started=Date.now()
const log=(...parts)=>console.log(((Date.now()-started)/1000).toFixed(1).padStart(6)+'s',...parts)
function run(data,signal){
  const begun=Date.now()
  return new Promise((resolve,reject)=>{
    const child=execFile(helper,['--nova',String(process.pid)],{signal,windowsHide:true,timeout:5500,maxBuffer:1500000},(error,out)=>{
      const ms=Date.now()-begun
      const what=[data.op,data.kind,data.value,Number.isInteger(data.x)?data.x+','+data.y:''].filter(Boolean).join(' ')
      let result
      try{if(!error)result=JSON.parse(out)}catch{ /* An empty reply is a refusal. */ }
      if(!result){
        log('helper',what,'→ refused'+(error?.killed?' (timed out)':''),ms+'ms')
        return reject(Object.assign(Error('Desktop unavailable'),{desktopNotice:'The helper refused '+data.op+'.'}))
      }
      log('helper',what,'→',JSON.stringify({...result,image:result.image?'<'+result.image.length+' chars>':undefined,stamp:result.stamp?'…':undefined}),ms+'ms')
      resolve(result)
    })
    child.stdin.on('error',()=>{})
    child.stdin.end(Buffer.from(JSON.stringify(data)).toString('base64')+'\n')
  })
}
async function request(url,options){
  const body=JSON.parse(options.body||'{}')
  const begun=Date.now()
  const res=await fetch(url,options)
  log('service',body.op,'→ HTTP',res.status,(Date.now()-begun)+'ms',body.history?'history='+JSON.stringify(body.history):'')
  return res
}
async function main(){
  const control=new AbortController()
  process.on('SIGINT',()=>control.abort())
  const signal=control.signal
  if(!await nova.available(signal))throw Object.assign(Error(),{notice:'The SignFlow service does not report Nova as available.'})
  log(act?'ACTING on this PC.':'Observe and plan only. Add --act to send input.','Goal:',goal)
  for(let n=3;n>0;n--){log('starting in',n);await new Promise(done=>setTimeout(done,1000))}
  const task=nova.createTask(goal)
  const options={signal,run,request,show:async()=>{},
    model:async(...values)=>{
      const next=await nova.suggest(...values,request)
      log('model',next.done?'answer: '+next.done:'steps: '+JSON.stringify(next.steps.map(({window,...step})=>step)))
      return next
    }}
  for(;;){
    const result=await nova.advance(task,options)
    if(result.done)return log(result.completed?'DONE:':'STOPPED:',result.done)
    log('proposal',result.label,JSON.stringify({control:result.target.control,role:result.target.roleName}))
    const effect=await nova.assess(task,result,options)
    if(effect)return log('NEEDS CONFIRMATION in the app:',effect)
    if(!act)return log('Planned only. History so far:',JSON.stringify(task.history))
  }
}
main().catch(error=>{
  log('FAILED:',error.notice||error.desktopNotice||error.message)
  process.exitCode=1
})
