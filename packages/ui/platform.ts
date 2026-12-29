export type CaretState='off'|'available'|'lost'|'waiting'|'ready'|'canceled'
export type Platform={
  caret?:{
    state:()=>CaretState
    subscribe:(fn:()=>void)=>()=>void
    place:()=>void
    cancel:()=>void
  }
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
declare global {interface Window {platform?:Platform,quickBar?:QuickBarBridge}}

type QuickBarBridge={
  localLive:boolean
  ready:()=>Promise<{label:string,autoStart:boolean,dismissSeconds?:number,preview?:'always'|'off',autoFrame?:boolean}>
  preview:(action:'hide')=>Promise<boolean>
  dismiss:()=>Promise<boolean>
  sounds:()=>Promise<boolean>
  destination:(when?:'finish')=>Promise<string>
  pending:(enabled:boolean)=>Promise<boolean>
  recover:(text:string)=>Promise<boolean>
  onDestination:(callback:()=>void)=>()=>void
  resize:(width:number,height:number)=>Promise<void>
  insert:(text:string)=>Promise<boolean>
  close:()=>void
  editor:()=>void
  onCancel:(callback:()=>void)=>()=>void
  onRepeat:(callback:()=>void)=>()=>void
}

// The web client can ask the person signing to fix credentials or billing.
// Windows signs through its own service and never collects those details.
export function desktopLiveError(message:string){
  const kept=' Your completed translation is still here.'
  const suffix=message.endsWith(kept)?kept:''
  if(/access code|account access|renew your session/i.test(message))
    return 'SignFlow couldn’t connect to live signing. Check your connection and try again.'+suffix
  if(/Sign-Speak (credits|usage limit)|live signing limit/i.test(message))
    return 'The signing service has reached its usage limit. Try again later.'+suffix
  return message
}
