export type Platform={
  name:'Chrome'|'Windows', version:string, target:()=>Promise<string>,insert:(text:string)=>Promise<boolean>,
  selection?:()=>Promise<{source:string,quote:string}>,reset:()=>void,cameraHelp?:()=>void,
  shortcut?:(keys:string)=>Promise<boolean>,currentShortcut?:()=>Promise<string>,onTarget?:(cb:()=>void)=>void,
  onChange?:(cb:()=>void)=>()=>void
}
declare global {interface Window {platform?:Platform}}
