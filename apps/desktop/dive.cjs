'use strict'

// OpenAI selects tools. Only registered local applications and destinations
// registered here can be opened. The model supplies no command line or URL.
const {win32:path}=require('node:path')
const {statSync}=require('node:fs')
const {spawn}=require('node:child_process')

const mac=process.platform==='darwin'?require('./mac.cjs'):null
const destinations=new Map()
function add(name,action){destinations.set(name,{name,...action})}
function site(name,url){add(name,{url})}
function browser(name,program){add(name,{program,browser:true})}
browser('Chrome','Google/Chrome/Application/chrome.exe')
browser('Edge','Microsoft/Edge/Application/msedge.exe')
browser('Comet','Perplexity/Comet/Application/comet.exe')
browser('Firefox','Mozilla Firefox/firefox.exe')
browser('Brave','BraveSoftware/Brave-Browser/Application/brave.exe')
add('Notepad',{program:'System32/notepad.exe'})
add('Calculator',{program:'System32/calc.exe'})
add('Paint',{program:'System32/mspaint.exe'})
add('File Explorer',{program:'explorer.exe'})
add('Snipping Tool',{program:'System32/SnippingTool.exe'})

const gmail='https://mail.google.com/mail/u/0/'
site('Gmail',gmail)
site('Gmail drafts',gmail+'#drafts')
site('Gmail sent mail',gmail+'#sent')
site('Gmail starred',gmail+'#starred')
site('a blank Gmail draft',gmail+'?view=cm&fs=1')
site('Outlook','https://outlook.live.com/mail/0/')
site('Google Calendar','https://calendar.google.com/')
site('Google Maps','https://www.google.com/maps/')
site('Google Drive','https://drive.google.com/')
site('Google Docs','https://docs.google.com/document/')
site('Google Sheets','https://docs.google.com/spreadsheets/')
site('Google Slides','https://docs.google.com/presentation/')
site('Google Meet','https://meet.google.com/')
site('Google Photos','https://photos.google.com/')
site('Google Translate','https://translate.google.com/')
site('Google','https://www.google.com/')
site('Bing','https://www.bing.com/')
site('YouTube','https://www.youtube.com/')
site('ChatGPT','https://chatgpt.com/')
site('Perplexity','https://www.perplexity.ai/')
site('GitHub','https://github.com/')
site('Wikipedia','https://www.wikipedia.org/')
site('LinkedIn','https://www.linkedin.com/')
site('WhatsApp','https://web.whatsapp.com/')
site('Microsoft Teams','https://teams.microsoft.com/')
site('Slack','https://app.slack.com/')
site('Zoom','https://zoom.us/')
site('Facebook','https://www.facebook.com/')
site('Instagram','https://www.instagram.com/')
site('Reddit','https://www.reddit.com/')

const engines=new Map([
  ['google',['Google','https://www.google.com/search?q=']],
  ['youtube',['YouTube','https://www.youtube.com/results?search_query=']],
  ['maps',['Google Maps','https://www.google.com/maps/search/?api=1&query=']],
  ['gmail',['Gmail',gmail+'#search/']],
  ['bing',['Bing','https://www.bing.com/search?q=']]
])
function clean(text,max){
  // Reject controls, malformed Unicode and hidden direction overrides before
  // whitespace normalization. The review label must match the visible query.
  if(typeof text!=='string'||text.length>max||/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(text))return ''
  return text.trim().replace(/\s+/gu,' ')
}
function search(engine,text){
  const query=clean(text,200)
  const target=engines.get(engine)
  if(!target||!query)return null
  return {name:target[0],query,url:target[1]+encodeURIComponent(query)}
}

const actions=new WeakMap()
const client=require('node:crypto').randomUUID()
async function interpret(text,mode,context,signal,request=fetch,origin){
  const {sharedOrigin}=require('./local-proxy.cjs')
  const endpoint=sharedOrigin(origin??require('node:fs').readFileSync(require('node:path').join(__dirname,'signing-origin.txt'),'utf8').trim())
  if(!endpoint)throw failure('unconfigured')
  const body=JSON.stringify({text,mode,context})
  const res=await request(endpoint+'/desktop/dive',{method:'POST',redirect:'error',
    signal:AbortSignal.any([signal,AbortSignal.timeout(52000)]),body,
    headers:{Origin:'app://signflow','Content-Type':'application/json','X-SignFlow-Client':client,...(mac?{'X-SignFlow-Platform':'macOS'}:{})}})
  if(!res.ok)throw failure([403,404,503].includes(res.status)?'unconfigured':res.status===429?'limit':'unavailable')
  if(Number(res.headers.get('content-length'))>64000)throw failure('invalid')
  const data=await res.text()
  if(data.length>64000)throw failure('invalid')
  return JSON.parse(data)
}
function contextFor(step){
  const action=actions.get(step)
  if(!action)return
  const {item,preferred}=action
  if(item.query||(!item.url&&!item.browser))return
  return {site:item.url?item.name:'',browser:item.browser?item.name:preferred?.name??''}
}
function canonical(name){
  if(typeof name!=='string')return
  const dest=destinations.get(name)
  return dest&&dest.name===name?dest:undefined
}
function validDrawing(strokes){
  let points=0
  return Array.isArray(strokes)&&strokes.length>0&&strokes.length<=120&&strokes.every(line=>
    Array.isArray(line)&&line.length>=2&&(points+=line.length)<=1600&&line.every(point=>
      Array.isArray(point)&&point.length===2&&point.every((v,i)=>Number.isInteger(v)&&v>=0&&v<=(i?400:600))))
}
// Only offer a review for names the native adapter can invoke. It also
// requires a unique, visible Button and a fresh match to the reviewed target.
const clickable=new Set(['help','settings','preferences','back','forward','next page','previous page',
  'zoom in','zoom out','view','menu','more options'])
// Model output is a proposal, never executable input. Bind only typed and
// validated arguments to each opaque step. The renderer receives labels.
function plan(value,mode='command',literal){
  if(!value||typeof value!=='object'||Array.isArray(value))return null
  const {kind,browser}=value
  if(kind==='answer'){
    const message=clean(value.message,140)
    return message?{message}:null
  }
  if(mode!=='command'&&(kind!=='search'||value.engine!==mode||browser!==''))return null
  const preferred=browser?canonical(browser):undefined
  if(browser!==undefined&&browser!==''&&!preferred?.browser)return null
  let items,review=false
  if(kind==='open'){
    if(!Array.isArray(value.destinations)||value.destinations.length<1||value.destinations.length>3)return null
    items=value.destinations.map(canonical)
    if(items.some(item=>!item||(preferred&&!item.url))||new Set(items).size!==items.length)return null
  }else if(kind==='search'){
    const item=search(value.engine,value.query)
    if(!item||mode!=='command'&&clean(literal,200)!==item.query)return null
    items=[item]
    review=true
  }else if(kind==='draw'){
    const subject=clean(value.subject,80)
    if(!subject||!validDrawing(value.strokes))return null
    items=[{visual:{kind,subject,strokes:structuredClone(value.strokes)},label:'Draw '+subject}]
  }else if(kind==='mark'||kind==='click'){
    const control=clean(value.control,64)
    if(!control||preferred||!['circle','arrow'].includes(value.style))return null
    if(kind==='click'&&!clickable.has(control.toLowerCase()))return null
    items=[{visual:{kind,control,style:value.style},label:(kind==='click'?'Click ':'Point to ')+control}]
    review=kind==='click'
  }else return null
  const steps=items.map(item=>{
    const label=item.label??(item.query?'Search '+item.name+' for “'+item.query+'”':'Open '+(mac?mac.label(item.name):item.name))
    const step=Object.freeze({label:label+(preferred?' in '+preferred.name:'')})
    actions.set(step,{item,preferred})
    return step
  })
  return {steps,review}
}
function visualFor(step){return actions.get(step)?.item.visual}

function failure(code,message){
  return Object.assign(new Error(message),{code})
}
function isFile(file){
  return statSync(file,{throwIfNoEntry:false})?.isFile()
}
function installed(app,env,exists){
  // ProgramW6432 resolves native programs from a 32-bit process. Also
  // check machine-wide 32-bit and per-user browser installations.
  const roots=app.browser?[env.ProgramW6432,env.ProgramFiles,env['ProgramFiles(x86)'],env.LOCALAPPDATA]:
    [env.SystemRoot,env.WINDIR]
  for(const root of new Set(roots)){
    if(typeof root!=='string'||!/^[a-z]:\\/i.test(root)||/(?:^|[\\/])\.\.?(?:[\\/]|$)/.test(root))continue
    const file=path.join(root,app.program)
    try{if(exists(file))return file}catch{ /* Try the next known install location. */ }
  }
  if(app.browser)throw failure('browser_missing',app.name+' wasn’t found on this PC. Try again without naming a browser.')
  throw failure('app_missing',app.name+' wasn’t found on this PC.')
}
async function launch(step,{env=process.env,isFile:exists=isFile,spawn:start=spawn,
  openExternal=url=>require('electron').shell.openExternal(url)}={}){
  const action=actions.get(step)
  if(!action)throw failure('invalid_step','Choose a new command and try again.')
  const {item,preferred}=action
  if(item.visual)throw failure('invalid_step')
  const app=preferred??item
  if(mac&&app.program)return mac.launch(app,item.url)
  const file=app.program&&installed(app,env,exists)
  try{
    if(!file){
      await openExternal(item.url)
      return
    }
    await new Promise((resolve,reject)=>{
      const child=start(file,item.url?[item.url]:[],{
        shell:false,cwd:path.dirname(file),detached:true,stdio:'ignore'
      })
      child.once('error',reject)
      child.once('spawn',()=>{child.unref();resolve()})
    })
  }catch{
    throw failure('launch_failed','Couldn’t open '+app.name+'. Try again.')
  }
}
module.exports={interpret,plan,contextFor,visualFor,launch,known:name=>[...destinations.keys()].some(v=>v.toLowerCase()===name.toLowerCase())}
