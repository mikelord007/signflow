// Browser-only simulation. No native shortcuts, targeting, signing or network.
const flag = (initial=true) => async value => initial=value??initial
const binding = flag('Double Caps Lock')
let setting={scope:'off'}
window.platform={
  name:'Windows',version:'0.7.0 · Browser preview',localLive:false,liveSetup:async()=>'practice',
  shortcut:async value=>{await binding(value);return true},currentShortcut:binding,
  preview:flag(),autoSign:flag(),autoFrame:flag(),diveMascot:flag(false),sounds:flag(),dismissSeconds:flag(5),
  diveStart:async()=>false,diveKey:async()=>false,signingModel:flag('iris.5.view'),
  context:async value=>{
    if(value)setting=value==='clear'?{scope:'off'}:value
    return {setting,base:'off',once:!!setting.once,pins:[],displays:[]}
  },
  target:async()=>'',reset(){},onTarget:()=>()=>{},insert:async()=>false
}
