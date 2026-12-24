let target,sourceTab,notify
let revision=0
const active=async()=> (await chrome.tabs.query({active:true,currentWindow:true}))[0]
async function reset(){
  const old=target
  target=null
  if(old)await run(old,'forget').catch(()=>{})
}
function changed(){
  revision++
  sourceTab=null
  reset()
  notify?.()
}
chrome.tabs.onActivated.addListener(changed)
chrome.tabs.onUpdated.addListener((id,change)=>{
  if((id===target?.tabId||id===sourceTab) && (change.status==='loading'||change.url))changed()
})
window.addEventListener('pagehide',reset)
async function run({tabId,documentId,id},action,text=''){
  const [answer]=await chrome.scripting.executeScript({
    target:{tabId,documentIds:[documentId]},args:[action,id,text],
    func:(...args)=>globalThis.signflowTarget(...args)
  })
  return answer?.result
}
async function find(){
  const tab=await active()
  if(!tab?.url?.startsWith('https://')&&!tab?.url?.startsWith('http://'))throw Error()
  const [doc]=await chrome.scripting.executeScript({target:{tabId:tab.id},files:['target.js']})
  return {tabId:tab.id,documentId:doc.documentId,id:crypto.randomUUID(),host:new URL(tab.url).hostname,origin:new URL(tab.url).origin}
}
window.platform={
  name:'Chrome',version:chrome.runtime.getManifest().version,reset,
  onChange(fn){notify=fn;return ()=>{notify=null}},
  async target(){
    const v=++revision
    await reset()
    const t=await find()
    const info=await run(t,'target')
    if(!info||v!==revision)throw Error()
    target=t
    return t.host+' · '+info.kind+(info.replacing?' · replace '+info.replacing+' characters':'')
  },
  scope(){return target?.origin||''},
  async selection(){
    const v=revision
    const t=await find()
    const quote=await run(t,'selection')
    if(v!==revision)throw Error()
    sourceTab=t.tabId
    return {source:t.host,quote,verify:async()=>v===revision&&(await active()).id===t.tabId&&await run(t,'verify')===true}
  },
  async insert(text){
    const t=target
    if(!t || (await active()).id!==t.tabId || t!==target)return false
    target=null
    return await run(t,'insert',text)
  },
  cameraHelp(){chrome.tabs.create({url:chrome.runtime.getURL('camera.html')})}
}
