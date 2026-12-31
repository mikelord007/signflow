export type InkScene={kind:'draw',subject:string,strokes:number[][][]} |
  {kind:'mark'|'click',control:string,style:'circle'|'arrow',rect:{x:number,y:number,width:number,height:number}}
export type MascotStatus={text:string,state:'idle'|'waiting'|'signing'|'working'|'done'|'error'|'review',
  side:'left'|'right',offsetY?:number}
type MascotBridge={
  ready:()=>Promise<MascotStatus>
  onUpdate:(fn:(value:MascotStatus)=>void)=>()=>void
  move:(phase:'begin'|'move'|'end')=>void
  press:()=>void
  hide:()=>void
}
export type DiveMode='command'|'google'|'maps'|'youtube'|'gmail'
export type DivePlan={id:string,labels:string[],review:boolean,click?:boolean,confirmKey?:boolean}
export type CaretState='off'|'available'|'lost'|'waiting'|'ready'|'canceled'
export type Platform={
  caret?:{
    state:()=>CaretState
    subscribe:(fn:()=>void)=>()=>void
    place:()=>void
    cancel:()=>void
  }
  diveStart?:(mode:DiveMode)=>Promise<boolean>,
  diveMascot?:(value?:boolean)=>Promise<boolean>,
  diveKey?:()=>Promise<boolean>,
  autoSign?:(value?:boolean)=>Promise<boolean>,
  preview?:(enabled?:boolean)=>Promise<boolean>,
  autoFrame?:(enabled?:boolean)=>Promise<boolean>,
  sounds?:(enabled?:boolean)=>Promise<boolean>,
  dismissSeconds?:(value?:number)=>Promise<number>,
  setCapturing?:(active:boolean)=>void,
  localLive?:boolean,
  signingModel?:(value?:string)=>Promise<string>,
  effectiveModel?:()=>Promise<string>,
  liveSetup?:(mode?:'shared'|'legacy'|null)=>
    Promise<'practice'|'shared'|'shared-disabled'|'legacy'|'legacy-disabled'|'configured'|'unavailable'|'saved'|'failed'>,
  restart?:()=>Promise<void>,
  name:'Chrome'|'Windows', version:string, target:()=>Promise<string>,insert:(text:string)=>Promise<boolean>,
  scope?:()=>string,selection?:()=>Promise<{source:string,quote:string,identity?:string,
    verify?:()=>Promise<boolean>,verifySource?:()=>Promise<boolean>}>,
  clearSources?:()=>void,reset:()=>void,cameraHelp?:()=>void,
  shortcut?:(keys:string)=>Promise<boolean>,currentShortcut?:()=>Promise<string>,onTarget?:(cb:()=>void)=>void,
  onChange?:(cb:()=>void)=>()=>void
}
declare global {interface Window {platform?:Platform,quickBar?:QuickBarBridge,mascot?:MascotBridge,ink?:{ready:()=>Promise<InkScene>}}}

type QuickBarBridge={
  localLive:boolean
  divePhase?:(value:string)=>void
  divePlan:(text:string)=>Promise<DivePlan|{message:string}|null>
  diveRun:(id:string)=>Promise<{count:number,error?:string}>
  ready:()=>Promise<{dive?:DiveMode,typed?:boolean,label:string,autoStart:boolean,dismissSeconds?:number,preview?:'always'|'off',autoFrame?:boolean}>
  preview:(action:'hide')=>Promise<boolean>
  dismiss:()=>Promise<boolean>
  sounds:()=>Promise<boolean>
  retake:()=>Promise<boolean>
  destination:(when?:'finish')=>Promise<string>
  pending:(enabled:boolean)=>Promise<boolean>
  recover:(text:string)=>Promise<boolean>
  onDestination:(callback:()=>void)=>()=>void
  resize:(width:number,height:number)=>Promise<void>
  insert:(text:string)=>Promise<boolean>
  close:()=>void
  editor:()=>void
  onCancel:(callback:()=>void)=>()=>void
  onConfirmClick?:(callback:()=>void)=>()=>void
  onRepeat:(callback:()=>void)=>()=>void
}

// The web client can ask the person signing to fix credentials or billing.
// Windows signs through its own service and never collects those details.
export function desktopLiveError(message:string){
  const kept=' Your completed translation is still here.'
  const suffix=message.endsWith(kept)?kept:''
  if(/access code|account access|renew your session/i.test(message))
    return 'SignFlow couldn’t connect to live signing. Try again in a moment.'+suffix
  if(/Sign-Speak (credits|usage limit)|live signing limit/i.test(message))
    return 'The signing service has reached its usage limit. Try again later.'+suffix
  return message
}


// Both Windows paths check local readiness before opening the camera. This
// endpoint never starts a session, including on shared installations.
export async function signingStatus(){
  const response=await fetch('app://signflow/api/local/status',{method:'POST',redirect:'error',
    cache:'no-store',signal:AbortSignal.timeout(4000)})
  if(!response.ok)throw Error()
  const info=await response.json()
  if(!Number.isSafeInteger(info?.expires)||info.expires<=Date.now()||
    info.remaining!==null&&(!Number.isSafeInteger(info.remaining)||info.remaining<0))throw Error()
  return info
}
