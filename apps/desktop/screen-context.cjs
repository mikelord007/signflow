'use strict'
// Process memory only. The renderer gets the text preview, never a window
// handle, bitmap or destination snapshot. No timer polls the foreground.
function createContext({displays,read,resolve}){
  let base={scope:'off'},once,pins=[],panel={}
  const scopes=['selection','window','display','pins','off']
  function configure(value){
    if(value==='clear'){
      base={scope:'off'};once=undefined;pins=[];cancel(panel)
    }else if(value!==undefined){
      if(!scopes.includes(value?.scope))throw Error('Unknown source')
      const {scope,display,crop,ocr}=value
      if(scope==='display'&&!displays().some(d=>d.id===display))throw Error('Display unavailable')
      if(crop&&(![crop.x,crop.y,crop.width,crop.height].every(n=>Number.isFinite(n)&&n>=0&&n<=1)||
        !crop.width||!crop.height||crop.x+crop.width>1||crop.y+crop.height>1))throw Error('Invalid crop')
      const setting={scope,display,crop,ocr:ocr===true}
      if(value.once)once=setting
      else {base=setting;once=undefined}
    }
    return {setting:once||base,once:!!once,base:base.scope,displays:displays(),pins}
  }
  function pin(item,value){
    if(!value?.quote?.trim()||value.quote.length>1200||pins.length>=6)return false
    pins=[...pins,{quote:value.quote,source:'Pin '+(pins.length+1)}]
    return true
  }
  const preview=s=>s&&({source:s.source,quote:s.quote,method:s.method,id:s.id,lines:s.lines})
  function begin(item){
    const setting=once||base
    once=undefined
    if(setting.scope==='off')return
    item.sourceAbort=new AbortController()
    item.setting=setting
    item.original=setting.scope==='pins'?Promise.resolve(null):
      read(setting,item.sourceAbort.signal).catch(()=>null)
    item.pins=pins
    item.strict=true
  }
  function finish(item){
    if(!item.setting||item.updated)return
    item.updated=item.original.then(s=>s&&item.setting.scope!=='selection'?
      read(item.setting,item.sourceAbort.signal,s).catch(()=>null):s)
  }
  async function inspect(item){
    if(!item.setting)return
    const [a,b]=await Promise.all([item.original,item.updated])
    return {scope:item.setting.scope,original:preview(a),changed:a&&b&&a.quote!==b.quote?preview(b):null,
      lost:!!a&&!b,pins:item.pins}
  }
  function cancel(item){item.request?.abort();item.request=undefined}
  async function ask(item,input){
    cancel(item)
    const request=item.request=new AbortController()
    try{
      const answer=await resolve(input,request.signal)
      if(!request.signal.aborted)return answer
    }finally{if(item.request===request)item.request=undefined}
  }
  return {configure,begin,finish,inspect,pin,cancel,ask,panel,
    active:()=> (once||base).scope!=='off'}
}
module.exports={createContext}
