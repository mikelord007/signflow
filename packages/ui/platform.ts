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
  sounds?:(enabled?:boolean)=>Promise<boolean>,
  dismissSeconds?:(value?:number)=>Promise<number>,
  setCapturing?:(active:boolean)=>void,
  localLive?:boolean,
  liveSetup?:(config?:{key:string,takes:string,confirmed:boolean}|null|'legacy')=>
    Promise<'practice'|'legacy'|'legacy-disabled'|'configured'|'unavailable'|'saved'|'failed'>,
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
  ready:()=>Promise<{label:string,autoStart:boolean,dismissSeconds?:number,preview?:'once'|'always'|'off'}>
  preview:(action:'seen'|'hide')=>Promise<boolean>
  dismiss:()=>Promise<boolean>
  sounds:()=>Promise<boolean>
  destination:()=>Promise<string>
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
