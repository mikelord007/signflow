'use strict'
const path=require('node:path')
const {execFile,execFileSync}=require('node:child_process')
const {createHash}=require('node:crypto')
const helper=name=>path.join(process.resourcesPath,'..','MacOS',name)
const trusted=()=>require('electron').systemPreferences.isTrustedAccessibilityClient(false)

async function permissions(action,{systemPreferences:p,shell}=require('electron')){
  const open=pane=>shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_'+pane)
  switch(action){
    case undefined:break
    case 'camera':await p.askForMediaAccess('camera');break
    case 'accessibility':p.isTrustedAccessibilityClient(true);break
    case 'open-camera':await open('Camera');break
    case 'open-accessibility':await open('Accessibility');break
    case 'open-screen':
      if(p.getMediaAccessStatus('screen')!=='granted'){
        await new Promise(resolve=>execFile(helper('SignFlowVision'),['--request'],{timeout:30000},resolve))
      }
      await open('ScreenCapture')
      break
    default:throw Error('Unknown permission')
  }
  return {accessibility:p.isTrustedAccessibilityClient(false),camera:p.getMediaAccessStatus('camera'),
    screen:p.getMediaAccessStatus('screen')}
}

function float(win){
  win.setVisibleOnAllWorkspaces(true,{visibleOnFullScreen:true,skipTransformProcessType:true})
  win.setAlwaysOnTop(true,'floating')
}
function promptFocus(previous){
  try{
    const result=execFileSync(helper('SignFlowLocate'),previous?['--return',previous]:['--foreground',String(process.pid)],
      {timeout:750,maxBuffer:128,encoding:'utf8'}).trim()
    return /^\d+,\d+$/.test(result)?result:''
  }catch{return ''}
}

function intersect(rect,crop,window){
  const [x,y,w,h]=rect.split(',').map(Number)
  const [a,b,c,d]=crop.split(',').map(Number)
  const [l,t,width,height]=window.split(',').map(Number)
  const left=Math.max(l,Math.ceil(x+w*a)),top=Math.max(t,Math.ceil(y+h*b))
  const right=Math.min(l+width,Math.floor(x+w*(a+c))),bottom=Math.min(t+height,Math.floor(y+h*(b+d)))
  if(!(right>left&&bottom>top))return
  return [left,top,right-left,bottom-top].join(',')
}

// AX enumerates only eligible windows and the masks that must be applied
// before recognition. Never give Vision an unbounded screen or fallback source.
async function source(args,signal,run=execFile,electron=require('electron')){
  const [pid,scope,monitor,crop,method,previous]=args
  const p=electron.systemPreferences
  if(!p.isTrustedAccessibilityClient(false)||signal?.aborted)return null
  const deadline=AbortSignal.timeout(7500)
  const stop=signal?AbortSignal.any([signal,deadline]):deadline
  const call=(name,argv)=>new Promise(resolve=>{
    run(helper(name),argv,{shell:false,signal:stop,timeout:7000,maxBuffer:196608,encoding:'utf8'},
      (err,out)=>resolve(err?null:out))
  })
  const display=scope==='display'
  let anchor=previous
  if(!display&&method==='auto'){
    const result=await call('SignFlowAX',args)
    if(!result||stop.aborted)return null
    const snapshot=JSON.parse(result)
    if(scope==='selection'||snapshot.lines.length)return result
    // Only retry an eligible but empty source. An AX error, tab change or
    // permission denial cannot authorize OCR of a newly focused window.
    if(!snapshot.identity||previous!=='-'&&snapshot.identity!==previous)return null
    anchor=snapshot.identity
  }
  if(scope==='selection'||p.getMediaAccessStatus('screen')!=='granted')return null
  const geometry=async()=>{
    const data=JSON.parse(await call('SignFlowAX',display?[pid,'--display',monitor]:[pid,'--bounds',anchor]))
    if(!data)return []
    return display?data:[data]
  }
  const before=await geometry()
  if(!before.length||before.length>12)return null
  const [x,,width,height]=monitor.split(',')
  const digest=createHash('sha256').update(JSON.stringify([monitor,before.map(w=>w.identity)])).digest('hex').toUpperCase()
  const identity=display?[x,width,height,digest].join(','):before[0].identity
  if(anchor!=='-'&&anchor!==identity)return null
  const lines=[]
  for(const w of before){
    if(!Array.isArray(w.blocked)||!Number.isSafeInteger(w.windowID)||w.windowID<1||stop.aborted)return null
    const region=intersect(display?monitor:w.rect,crop,w.rect)
    if(!region)continue
    const result=await call('SignFlowVision',[region,String(w.windowID),JSON.stringify(w.blocked)])
    if(result)lines.push(...JSON.parse(result).lines)
  }
  // Swift JSONEncoder does not guarantee object property order.
  if(!lines.length||!require('node:util').isDeepStrictEqual(before,await geometry()))return null
  lines.sort((a,b)=>a.y-b.y||a.x-b.x)
  return JSON.stringify({identity,app:display?'Display':before[0].app,method:'ocr',lines})
}

// Keep the existing broker vocabulary usable. Resolve to fixed native
// application paths, never a program name, flag or path supplied by a model.
const catalog=new Map([
  ['Chrome',['Google Chrome','/Applications/Google Chrome.app']],
  ['Comet',['Comet','/Applications/Comet.app']],
  ['Edge',['Microsoft Edge','/Applications/Microsoft Edge.app']],
  ['Brave',['Brave','/Applications/Brave Browser.app']],
  ['Firefox',['Firefox','/Applications/Firefox.app']],
  ['Notepad',['TextEdit','/System/Applications/TextEdit.app']],
  ['Calculator',['Calculator','/System/Applications/Calculator.app']],
  ['Paint',['Preview','/System/Applications/Preview.app']],
  ['File Explorer',['Finder','/System/Library/CoreServices/Finder.app']],
  ['Snipping Tool',['Screenshot','/System/Applications/Utilities/Screenshot.app']]
])
function label(name){return catalog.get(name)?.[0]||name}
async function launch(app,url,run=execFile){
  const file=catalog.get(app.name)?.[1]
  if(!file||url&&!app.browser)throw Error('Unavailable')
  await new Promise((resolve,reject)=>{
    run('/usr/bin/open',['-a',file,...(url?[url]:[])],{shell:false,timeout:5000},error=>{
      if(error)reject(Object.assign(Error(),{code:app.browser?'browser_missing':'app_missing'}))
      else resolve()
    })
  })
}
module.exports={trusted,permissions,helper,float,promptFocus,source,intersect,launch,label}
