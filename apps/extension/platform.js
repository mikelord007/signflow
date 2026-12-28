let target,sourceTab,notify,sourceDoc
let revision=0
let generation=0, caretState='off', checking, writing=false
const listeners=new Set()
function signal(next){
  clearTimeout(checking)
  caretState=next
  for(const listener of listeners)listener()
}
const active=async()=> (await chrome.tabs.query({active:true,currentWindow:true}))[0]
async function reset(next='off'){
  const old=target
  target=null
  signal(next)
  if(old)await run(old,'forget').catch(()=>{})
}
function clearSources(){
  const old=sourceDoc
  sourceDoc=sourceTab=null
  if(old)void run(old,'clearSources').catch(()=>{})
}
function changed(){
  revision++
  generation++
  clearSources()
  reset()
  notify?.()
}
chrome.tabs.onActivated.addListener(changed)
chrome.tabs.onUpdated.addListener((id,change)=>{
  if((id===target?.tabId||id===sourceTab) && (change.status==='loading'||change.url))changed()
})
window.addEventListener('pagehide',()=>{clearSources();reset()})
async function run({tabId,documentId,id},action,text=''){
  const [answer]=await chrome.scripting.executeScript({
    target:{tabId,documentIds:[documentId]},args:[action,id,text],
    func:(...args)=>globalThis.signflowTarget(...args)
  })
  return answer?.frameId===0&&answer.documentId===documentId?answer.result:undefined
}
async function find(){
  const tab=await active()
  if(!tab?.url?.startsWith('https://')&&!tab?.url?.startsWith('http://'))throw Error()
  const [doc]=await chrome.scripting.executeScript({target:{tabId:tab.id},files:['target.js']})
  if(!doc?.documentId||doc.frameId!==0)throw Error()
  return {tabId:tab.id,documentId:doc.documentId,id:crypto.randomUUID(),host:new URL(tab.url).hostname,origin:new URL(tab.url).origin}
}
// Only poll the isolated world's placement state while the user has opted in.
// Never transfer composer contents or keyboard events across this boundary.
function cancel(){
  if(!writing&&(caretState==='waiting'||caretState==='ready'))void reset('canceled')
}
async function check(t,initial=false){
  if(t!==target||writing)return
  try{
    if((await active())?.id!==t.tabId||t!==target)throw Error()
    if(initial&&!await run(t,'place'))throw Error()
    const state=await run(t,'caret')
    if(target!==t||writing)return
    if(state!=='ready'&&state!=='waiting')throw Error()
    if(state!==caretState)signal(state)
    checking=setTimeout(()=>check(t),200)
  }catch{if(target===t&&!writing)cancel()}
}
const caret={
  state:()=>caretState,
  subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn)},
  cancel,
  place(){
    if(!target||writing||!['available','lost'].includes(caretState))return
    signal('waiting')
    void check(target,true)
  }
}
window.platform={
  name:'Chrome',version:chrome.runtime.getManifest().version,reset,clearSources,caret,
  onChange(fn){notify=fn;return ()=>{notify=null}},
  async target(){
    const v=++revision
    await reset()
    const t=await find()
    const info=await run(t,'target')
    if(!info||v!==revision||t.tabId!==(await active())?.id)throw Error()
    target=t
    if(!['input','textarea'].includes(info.kind))signal('available')
    return t.host+' · '+info.kind+(info.replacing?' · replace '+info.replacing+' characters':'')
  },
  scope(){return target?.origin||''},
  async selection(){
    const v=revision,g=generation
    const t=await find()
    const quote=await run(t,'selection')
    const thread=quote&&await run(t,'identity')
    if(v!==revision)throw Error()
    sourceTab=t.tabId
    sourceDoc=t
    return {source:t.host,identity:[t.tabId,t.documentId,thread].join('/'),quote,
      verify:async()=>v===revision&&(await active()).id===t.tabId&&await run(t,'verify')===true,
      async verifySource(){
        const dest=target
        try{
          if(g!==generation||dest&&(dest.tabId!==t.tabId||dest.documentId!==t.documentId)||
            (await active())?.id!==t.tabId)return false
          return await run(t,'source',dest?.id)===true&&g===generation&&target===dest
        }catch{return false}
      }}
  },
  async insert(text){
    const t=target
    if(!t||writing||['waiting','lost','canceled'].includes(caretState))return false
    writing=true
    clearTimeout(checking)
    try{
      if((await active())?.id!==t.tabId||t!==target)return false
      const ok=await run(t,'insert',text)
      if(!ok&&target===t&&caretState==='available'&&await run(t,'caret')==='lost'&&target===t)signal('lost')
      return ok===true
    }catch{return false}
    finally{
      writing=false
      if(target===t&&caretState!=='lost')await reset()
    }
  },
  cameraHelp(){chrome.tabs.create({url:chrome.runtime.getURL('camera.html')})}
}
