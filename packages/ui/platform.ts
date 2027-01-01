import type {ScreenBridge,TextBridge,Scope,SourceReview} from './screen-context'
import type {SavedSign} from '../core/my-signs/match.ts'
import type {SignsRequest,SignsState} from './my-signs-client'
export type InkScene={kind:'draw',subject:string,strokes:number[][][]} |
  {kind:'mark'|'click',control:string,style:'circle'|'arrow',rect:{x:number,y:number,width:number,height:number}}
export type MascotStatus={text:string,state:'idle'|'waiting'|'signing'|'working'|'done'|'error'|'review',
  side:'left'|'right',offsetY?:number,
  stage?:'idle'|'waiting'|'signing'|'working'|'done'|'error'|'review'|'typing'|'thinking'|'response'|'proposal'|'confirmation'|'executing'|'canceled'}
type MascotBridge={
  ready:()=>Promise<MascotStatus>
  onUpdate:(fn:(value:MascotStatus)=>void)=>()=>void
  move:(phase:'begin'|'move'|'end')=>void
  press:()=>void
  close?:()=>void
  hide:()=>void
}
export type DiveMode='command'|'google'|'maps'|'youtube'|'gmail'
export type DivePlan={id:string,labels:string[],review:boolean,computer?:boolean,visual?:boolean,goal?:string,click?:boolean,confirmKey?:boolean,ack?:string}
type DesktopName='Windows'|'macOS'
export type MacPermissions=(action?:'accessibility'|'camera'|'open-camera'|'open-accessibility'|'open-screen')=>
  Promise<{accessibility:boolean,camera:string,screen:string}>
export function signingShortcut(name:DesktopName){
  return name==='macOS'?'Command + Shift + Space':'Ctrl + Shift + Space'
}
export type ActionKeys={dive:string,recover:string,confirm:string}
export function formatShortcut(keys:string,name=window.platform?.name??window.quickBar?.name){
  const label=name==='macOS'?keys.replace(/^Ctrl\+/,'Control+'):keys
  return label.replaceAll('+',' + ')
}
export function diveShortcut(name:DesktopName,keys?:ActionKeys){
  return formatShortcut(keys?.dive||(name==='macOS'?'Ctrl+Option+Space':'Ctrl+Alt+Space'),name)
}
export function recoveryShortcut(name?:DesktopName){
  return name==='macOS'?'Command + Option + Z':'Alt + Shift + Z'
}
export type Platform=ScreenBridge & {
  macPermissions?:MacPermissions,
  mySigns?:(request:SignsRequest)=>Promise<SignsState|{error:string}>,
  draftFocus?:(active:boolean)=>Promise<void>,
  startDraft?:()=>Promise<boolean>,
  onDraft?:(cb:(event:{id:number,phase:'start'|'end'|'insert',text?:string})=>boolean)=>()=>void,
  diveStart?:(mode:DiveMode)=>Promise<boolean>,
  diveMascot?:(value?:boolean)=>Promise<boolean>,
  novaFollowUps?:(value?:boolean)=>Promise<boolean>,
  diveKey?:()=>Promise<boolean>,
  recordShortcut?:(callback:(key:string)=>void)=>()=>void,
  actionKeys?:()=>Promise<ActionKeys>,
  setActionKey?:(id:keyof ActionKeys,value:string|null)=>Promise<ActionKeys|false>,
  autoSign?:(value?:boolean)=>Promise<boolean>,
  preview?:(enabled?:boolean)=>Promise<boolean>,
  autoFrame?:(enabled?:boolean)=>Promise<boolean>,
  sounds?:(enabled?:boolean)=>Promise<boolean>,
  dismissSeconds?:(value?:number)=>Promise<number>,
  onFinishSigning?:(callback:()=>void)=>()=>void,
  setCapturing?:(active:boolean)=>void,
  localLive?:boolean,
  signingModel?:(value?:string)=>Promise<string>,
  effectiveModel?:()=>Promise<string>,
  liveSetup?:(mode?:'shared'|'legacy'|null)=>
    Promise<'practice'|'shared'|'shared-disabled'|'legacy'|'legacy-disabled'|'configured'|'unavailable'|'saved'|'failed'>,
  restart?:()=>Promise<void>,
  name:DesktopName, version:string, target:()=>Promise<string>,insert:(text:string)=>Promise<boolean>,
  reset:()=>void,
  shortcut?:(keys:string)=>Promise<boolean>,currentShortcut?:()=>Promise<string>,onTarget?:(cb:()=>void)=>void
}
declare global {interface Window {platform?:Platform,quickBar?:QuickBarBridge,mascot?:MascotBridge,ink?:{ready:()=>Promise<InkScene>}}}

type QuickBarBridge=TextBridge & {
  name?:DesktopName
  source?:()=>Promise<SourceReview>
  mySigns?:()=>Promise<SavedSign[]>
  onContextBlur?:(cb:()=>void)=>()=>void
  localLive:boolean
  divePhase?:(value:string)=>void
  divePlan:(text:string)=>Promise<DivePlan|{message:string}|null>
  novaWatch?:(id:string|null)=>Promise<boolean>
  novaTiming?:(value:Record<string,number>)=>Promise<void>,
  novaFollow?:(value:string|null)=>Promise<'listening'|'continue'|'append'|'replace'|'stop'|'unclear'|'gone'|'full'>
  diveRun:(id:string)=>Promise<{count:number,error?:string,superseded?:boolean,next?:DivePlan,message?:string}>
  ready:()=>Promise<{draft?:boolean,handsFree?:boolean,followUps?:boolean,live?:boolean,actionKeys?:Partial<ActionKeys>,scope?:Scope,dive?:DiveMode,typed?:boolean,label:string,autoStart:boolean,dismissSeconds?:number,preview?:'always'|'off',autoFrame?:boolean}>
  preview:(action:'hide')=>Promise<boolean>
  dismiss:()=>Promise<boolean>
  sounds:()=>Promise<boolean>
  retake:()=>Promise<boolean>
  destination:(when?:'finish')=>Promise<string>
  pending:(enabled:boolean)=>Promise<boolean>
  recover:(text:string)=>Promise<boolean>
  onDestination:(callback:()=>void)=>()=>void
  resize:(width:number,height:number,live?:boolean)=>Promise<void>
  insert:(text:string)=>Promise<boolean>
  close:()=>void
  editor:()=>void
  onCancel:(callback:()=>void)=>()=>void
  onConfirmClick?:(callback:()=>void)=>()=>void
  onRepeat:(callback:()=>void)=>()=>void
}

// The web client can ask the person signing to fix credentials or billing.
// The desktop app signs through its own service and never collects those details.
export function desktopLiveError(message:string){
  const kept=' Your completed translation is still here.'
  const suffix=message.endsWith(kept)?kept:''
  if(/access code|account access|renew your session/i.test(message))
    return 'SignFlow couldn’t connect to live signing. Try again in a moment.'+suffix
  if(/Sign-Speak (credits|usage limit)|live signing limit/i.test(message))
    return 'The signing service has reached its usage limit. Try again later.'+suffix
  return message
}


// Both desktop paths check local readiness before opening the camera. This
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
