// Two isolated browser contexts, real local broker and session route, canvas
// camera and fake RTC. No external network or microphone permissions.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {existsSync,mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {server} from '../apps/api/server.mjs'
import {bundle} from '../scripts/bundle.mjs'

const site='https://writer.invalid'
const rtc='https://api.sign-speak.com/v1/realtime/calls'
const script=Buffer.from(await bundle(true,site))
const chrome='C:/Program Files/Google/Chrome/Application/chrome.exe'
mkdirSync('.work',{recursive:true})
process.env.TMP=process.env.TEMP=process.env.TMPDIR=resolve('.work')
const browser=await chromium.launch({headless:true,
  executablePath:process.env.CHROME_PATH||(existsSync(chrome)?chrome:undefined),
  args:['--disable-background-networking','--no-first-run']})
const access='test-writer-private-fixture'
const key='private-backend-fixture'
const env={SIGNFLOW_ORIGIN:site,SIGNFLOW_ACCESS_CODE:access,SIGNFLOW_LEDGER:':memory:',
  SIGNFLOW_PROVIDER_CAP_CONFIRMED:'yes',SIGN_SPEAK_API_KEY:key,SIGNFLOW_TAKES:'3'}
let calls=0
const service=server(env,async(url,options)=>{
  assert.equal(url,'https://api.sign-speak.com/v1/realtime/client_secrets')
  assert.equal(options.headers.Authorization,'Bearer '+key)
  return Response.json({client_secret:{value:'fixture-call-'+(++calls)},ice_servers:[]})
})
service.listen(0,'127.0.0.1')
await once(service,'listening')
const upstream='http://127.0.0.1:'+service.address().port
const errors=[]
async function open(phone){
  const page=await browser.newPage({serviceWorkers:'block',viewport:phone?{width:375,height:812}:{width:1240,height:860}})
  page.setDefaultTimeout(7000)
  page.on('pageerror',err=>errors.push(err.message))
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url()),method=req.method()
    const cors={'access-control-allow-origin':site,'access-control-expose-headers':'Location',
      'access-control-allow-headers':'Authorization, Content-Type','access-control-allow-methods':'POST, DELETE'}
    assert.equal(url.search,'')
    if(method==='OPTIONS')return route.fulfill({status:204,headers:cors})
    if(url.origin===site){
      if(url.pathname==='/app.js')return route.fulfill({contentType:'text/javascript',body:script})
      if(url.pathname.startsWith('/api/')){
        const token=req.headers().authorization
        if(phone)assert.notEqual(token,'Bearer '+access)
        assert.ok(!req.postData()?.includes('Keep my draft'))
        const r=await fetch(upstream+url.pathname,{method,headers:{origin:site,...token?{authorization:token}:{},
          ...req.postData()?{'content-type':'application/json'}:{}},body:req.postData()})
        const body=await r.text()
        assert.ok(!body.includes(key))
        return route.fulfill({status:r.status,contentType:'application/json',body})
      }
      if(['/phone','/try'].includes(url.pathname))return route.fulfill({path:'dist/web/index.html'})
      if(['/icon32.png','/style.css','/inter.woff2'].includes(url.pathname))return route.fulfill({path:'dist/web'+url.pathname})
    }
    if(phone&&req.url()===rtc&&method==='POST')return route.fulfill({status:201,headers:{...cors,Location:rtc+'/phone'},
      contentType:'application/sdp',body:'answer'})
    if(phone&&req.url()===rtc+'/phone'&&method==='DELETE')return route.fulfill({status:204,headers:cors})
    errors.push('Unknown request '+url.pathname)
    return route.abort()
  })
  await page.addInitScript(()=>{
    const f=window.fixture={tracks:[],peers:[]}
    navigator.mediaDevices.getUserMedia=async options=>{
      if(options.audio||!options.video)throw Error('Unexpected media')
      const canvas=document.createElement('canvas')
      canvas.width=640
      canvas.height=480
      const stream=canvas.captureStream(8)
      canvas.getContext('2d').fillRect(0,0,640,480)
      f.tracks.push(...stream.getTracks())
      return stream
    }
    window.RTCPeerConnection=class{
      iceGatheringState='complete'
      constructor(){f.peers.push(this)}
      createDataChannel(){return this.channel={readyState:'open',send:()=>{},close:()=>{}}}
      addTransceiver(){}
      addTrack(){}
      async createOffer(){return {type:'offer',sdp:'offer'}}
      async setLocalDescription(s){this.localDescription=s}
      async setRemoteDescription(){this.emit({type:'session.admitted'})}
      emit(data){this.channel.onmessage({data:JSON.stringify(data)})}
      close(){this.closed=true}
    }
  })
  await page.goto(site+(phone?'/phone':'/try'))
  return page
}
const click=(p,name)=>p.getByRole('button',{name,exact:true}).click()
try{
  const writer=await open(false),phone=await open(true)
  const emit=(type,text)=>phone.evaluate(e=>fixture.peers.at(-1).emit(e),{type,text,item_id:'sample'})
  const end=()=>phone.waitForFunction(()=>fixture.tracks.at(-1).readyState==='ended')
  await click(writer,'Skip tour')
  await click(writer,'Live signing')
  await writer.getByLabel('SignFlow access code').fill(access)
  const draft=writer.getByLabel('Your draft')
  await draft.fill('Keep my draft')
  async function connect(){
    const before=calls
    await click(writer,'Use phone camera')
    const digits=await writer.getByLabel('Pairing code',{exact:true}).textContent()
    await phone.getByLabel('Pairing code',{exact:true}).fill(digits)
    await click(phone,'Pair devices')
    const verify=page=>page.getByLabel('Verification number').textContent()
    assert.equal(await verify(writer),await verify(phone))
    await click(phone,'Numbers match')
    assert.equal(await phone.getByRole('button',{name:'Start signing'}).count(),0)
    await click(writer,'Numbers match')
    await phone.getByRole('button',{name:'Start signing'}).waitFor()
    assert.equal(calls,before)
    if(!before){
      await click(phone,'Preview camera')
      await writer.getByText('Phone camera on · local preview',{exact:true}).waitFor()
      await click(phone,'Close preview')
      await end()
      await writer.getByText('Ready · start a take on your phone',{exact:true}).waitFor()
      assert.equal(calls,0)
    }
    await click(phone,'Start signing')
    await writer.getByText('Signing on phone',{exact:true}).waitFor()
    assert.equal(calls,before+1)
  }
  await connect()
  await emit('slr.transcript.delta','An earlier version')
  await writer.getByText('Provisional · An earlier version',{exact:true}).waitFor()
  await click(writer,'Disconnect')
  await end()
  await emit('slr.transcript.done','Obsolete')
  assert.equal(await draft.inputValue(),'Keep my draft')
  await connect()
  await click(writer,'Finish on phone')
  await end()
  await emit('slr.transcript.done','Updated by phone.')
  await writer.waitForFunction(()=>document.querySelector('textarea[aria-label="Your draft"]')?.value==='Updated by phone.')
  await connect()
  await phone.evaluate(()=>window.dispatchEvent(new Event('offline')))
  await end()
  await writer.getByRole('button',{name:'Use phone camera'}).waitFor()
  assert.equal(await draft.inputValue(),'Updated by phone.')
  assert.equal(await writer.evaluate(()=>fixture.tracks.length),0)
  assert.equal(await phone.evaluate(()=>fixture.tracks.every(t=>t.readyState==='ended')&&
    fixture.peers.every(pc=>pc.closed)),true)
  assert.deepEqual(errors,[])
  console.log('Simulated two-device pairing, one-time authorization, interim, finish, disconnect and offline recovery passed.')
}finally{await browser.close();service.close()}
