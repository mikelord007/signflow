export type CaretState='off'|'available'|'lost'|'waiting'|'ready'|'canceled'
export type Platform={
  caret?:{
    state:()=>CaretState
    subscribe:(fn:()=>void)=>()=>void
    place:()=>void
    cancel:()=>void
  }
  localLive?:boolean,
  name:'Chrome'|'Windows', version:string, target:()=>Promise<string>,insert:(text:string)=>Promise<boolean>,
  scope?:()=>string,selection?:()=>Promise<{source:string,quote:string,identity?:string,
    verify?:()=>Promise<boolean>,verifySource?:()=>Promise<boolean>}>,
  clearSources?:()=>void,reset:()=>void,cameraHelp?:()=>void,
  shortcut?:(keys:string)=>Promise<boolean>,currentShortcut?:()=>Promise<string>,onTarget?:(cb:()=>void)=>void,
  onChange?:(cb:()=>void)=>()=>void
}
declare global {interface Window {platform?:Platform}}
