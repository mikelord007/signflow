// Standalone, consent-gated packaged extension diagnostic. See docs/chrome-iris.md.
// No release imports this file. Default execution uses local recognition stubs.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdirSync,mkdtempSync,rmSync} from 'node:fs'
import {once} from 'node:events'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {server} from '../apps/api/broker.mjs'
import {packageTestBuild} from './packaged-fixture.mjs'
import {firstSecond,tornadoMarkers} from './chrome-iris-stats.mjs'

const live=process.argv.includes('--live')
const key=live?process.env.SIGN_SPEAK_BENCHMARK_KEY?.trim():null
delete process.env.SIGN_SPEAK_BENCHMARK_KEY
const origin='https://packaged-camera.invalid'
const calls='https://api.sign-speak.com/v1/realtime/calls'

// Runs inside a clean extension profile. Only draw to a test canvas.
// The UI sends both starts and stops. The observer does not alter its offer,
// track settings, selected codec, encoder parameters or recognition events.
async function observe({clip,leadMs,mock}){
  const clock=()=>performance.now()
  const f=window.probe={turns:[],tracks:[],admitted:null,closed:false}
  let camera
  navigator.mediaDevices.getUserMedia=async opts=>{
    if(!opts.video||opts.audio!==false||f.tracks.length>=2)throw Error('Capture limit')
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')
    canvas.width=640;canvas.height=480
    const video=document.createElement('video')
    if(clip){
      video.muted=true
      const data=Uint8Array.from(atob(clip),c=>c.charCodeAt(0))
      await new Promise((resolve,reject)=>{
        video.onloadeddata=resolve
        video.onerror=()=>reject(Error('Decode failed'))
        video.src=URL.createObjectURL(new Blob([data],{type:'video/webm'}))
      })
    }
    const stream=canvas.captureStream(24)
    const [track]=stream.getVideoTracks()
    f.tracks.push(track)
    const source=camera={turn:null}
    const timer=setInterval(()=>{
      if(track.readyState==='ended'){
        clearInterval(timer)
        if(clip){video.pause();URL.revokeObjectURL(video.src)}
        return
      }
      const t=source.turn
      const elapsed=t?.clipStart==null?0:clock()-t.clipStart
      ctx.fillStyle='#ddd';ctx.fillRect(0,0,640,480)
      if(clip){
        const scale=Math.min(640/video.videoWidth,480/video.videoHeight)
        const w=video.videoWidth*scale,h=video.videoHeight*scale
        ctx.drawImage(video,(640-w)/2,(480-h)/2,w,h)
      }else{
        ctx.fillStyle='#154338'
        ctx.fillRect(Math.floor(elapsed/42)*8%540,200,90,70)
      }
      if(t?.clipStart!=null&&(clip?video.ended:elapsed>=1800))t.played=true
    },1000/24)
    source.play=async t=>{
      source.turn=t
      // No playback while waiting for session admission or the next turn.
      while(track.readyState==='live'&&!document.querySelector('.capture [role=status]')?.textContent?.startsWith('Signing')){
        await new Promise(r=>setTimeout(r,10))
      }
      if(track.readyState!=='live')return
      t.ready=clock()
      if(leadMs)await new Promise(r=>setTimeout(r,leadMs))
      if(track.readyState!=='live')return
      if(clip)await video.play()
      t.clipStart=clock()
    }
    return stream
  }

  const known=new Map()
  const old=RTCPeerConnection.prototype.createDataChannel
  RTCPeerConnection.prototype.createDataChannel=function(...args){
    const dc=old.apply(this,args),pc=this,send=dc.send
    const close=pc.close.bind(pc)
    pc.close=()=>{close();f.closed=pc.connectionState==='closed'}
    async function sample(t){
      try{
        const stats=await pc.getStats()
        for(const s of stats.values()){
          if(s.type!=='outbound-rtp'||s.kind!=='video')continue
          const mime=stats.get(s.codecId)?.mimeType
          t.samples.push({at:clock(),timestamp:s.timestamp,id:s.id,bytes:s.bytesSent,
            frames:s.framesSent,codec:/^video\/[a-z0-9.-]+$/i.test(mime)?mime:null})
        }
      }catch{ /* Missing stats are unknown */ }
    }
    dc.send=function(body){
      const msg=JSON.parse(body)
      if(msg.type==='slr.start'){
        if(f.turns.length>=2)throw Error('Too many turns')
        const turn={start:clock(),event:msg.event_id,samples:[]}
        f.turns.push(turn)
        void sample(turn)
        const timer=setInterval(()=>{
          if(f.closed||clock()-turn.start>2400)clearInterval(timer)
          else void sample(turn)
        },45)
        void camera.play(turn)
      }
      if(msg.type==='slr.stop')f.turns.at(-1).stop=clock()
      return send.call(this,body)
    }
    dc.addEventListener('message',e=>{
      const m=JSON.parse(e.data)
      if(m.type==='session.admitted'||m.type==='session.created'&&m.session?.status==='active')f.admitted??=clock()
      if(m.type==='slr.started'){
        const t=f.turns.find(row=>m.client_event_id?row.event===m.client_event_id:row.ack==null)
        if(t)t.ack??=clock()
      }
      if(!['slr.transcript.delta','slr.transcript.done'].includes(m.type)||!m.item_id)return
      const t=known.get(m.item_id)??f.turns.find(row=>!row.assigned)
      if(!t)return
      known.set(m.item_id,t)
      t.assigned=true
      if(m.type==='slr.transcript.delta')t.interim??=clock()
      else if(!t.final){
        t.final=clock()
        // No transcript leaves the page. The lexical proxy returns booleans only.
        t.markers=window.referenceMarkers(m.text??m.transcript??m.delta)
      }
    })
    return dc
  }
  if(mock)f.accept=async sdp=>{
    const peer=f.remote=new RTCPeerConnection({iceServers:[]})
    peer.ontrack=({track})=>{
      const sink=document.createElement('video')
      sink.srcObject=new MediaStream([track]);sink.muted=true
      f.sink=sink;void sink.play()
    }
    peer.ondatachannel=({channel})=>{
      const send=msg=>channel.send(JSON.stringify(msg))
      let n=0
      const admit=()=>send({type:'session.admitted'})
      if(channel.readyState==='open')admit()
      else channel.onopen=admit
      channel.onmessage=e=>{
        const msg=JSON.parse(e.data)
        if(msg.type==='slr.start'){
          const item_id='turn'+(++n)
          send({type:'slr.started',client_event_id:msg.event_id})
          setTimeout(()=>send({type:'slr.transcript.delta',item_id,text:'Test'}),350)
        }else if(msg.type==='slr.stop'){
          const item_id='turn'+n
          send({type:'slr.stopped',client_event_id:msg.event_id})
          setTimeout(()=>send({type:'slr.transcript.done',item_id,text:'Test fixture.'}),750)
        }
      }
    }
    await peer.setRemoteDescription({type:'offer',sdp})
    await peer.setLocalDescription(await peer.createAnswer())
    if(peer.iceGatheringState!=='complete')await new Promise(r=>{
      peer.onicegatheringstatechange=()=>{if(peer.iceGatheringState==='complete')r()}
    })
    return peer.localDescription.sdp
  }
}

function report(t,start,admitted){
  const delta=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)?Math.round(a-b):null
  return {
    admissionMs:delta(admitted,start),startAckMs:delta(t.ack,t.start),
    playbackAfterReadyMs:delta(t.clipStart,t.ready),played:t.played===true,
    recognitionFirstSecond:firstSecond(t.samples,t.start),
    videoFirstSecond:firstSecond(t.samples,t.clipStart),
    firstInterimFromStartMs:delta(t.interim,t.start),
    finalFromStartMs:delta(t.final,t.start),finalFromStopMs:delta(t.final,t.stop),
    meaningMarkers:live&&t.played?t.markers??null:null
  }
}

async function runConnection(root,path,clip,leadMs){
  const browser=await chromium.launchPersistentContext(resolve(root,'profile-'+leadMs),{
    executablePath:process.env.CHROME_PATH,headless:true,ignoreDefaultArgs:['--disable-extensions'],
    viewport:{width:380,height:840},
    args:['--enable-unsafe-extension-debugging','--disable-background-networking',
      '--use-fake-device-for-media-stream','--autoplay-policy=no-user-gesture-required',
      ...live?[]:['--host-resolver-rules=MAP * ~NOTFOUND']]})
  let broker
  try{
    const cdp=await browser.browser().newBrowserCDPSession()
    const {id}=await cdp.send('Extensions.loadUnpacked',{path})
    const extension='chrome-extension://'+id
    const p=browser.pages()[0]
    let pageError=false
    p.on('pageerror',()=>{pageError=true})
    p.setDefaultTimeout(20000)
    // One installation-scoped broker, a single confirmed provider allowance,
    // one credential request, no retry, one release. The key stays in Node.
    const code=randomUUID()
    broker=server({SIGNFLOW_ALLOWED_ORIGINS:extension,SIGNFLOW_ACCESS_CODE:code,
      SIGNFLOW_PROVIDER_CAP_CONFIRMED:'yes',SIGNFLOW_TAKES:'1',SIGNFLOW_LEDGER:':memory:',
      SIGN_SPEAK_API_KEY:live?key:'offline'},live?fetch:async()=>Response.json({
        client_secret:{value:'fixture'},ice_servers:[]
      }))
    broker.listen(0,'127.0.0.1')
    await once(broker,'listening')
    const local='http://127.0.0.1:'+broker.address().port
    let releases=0,leases=0,offers=0,deleted=null
    p.on('response',response=>{
      if(response.url().startsWith(calls+'/')&&response.request().method()==='DELETE')deleted=response.status()
    })
    await p.route('**/*',async route=>{
      const req=route.request(),url=req.url(),method=req.method()
      if(url.startsWith(extension+'/'))return route.continue()
      const headers={'Access-Control-Allow-Origin':extension,'Access-Control-Expose-Headers':'Location',
        'Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Allow-Methods':'POST, PATCH, DELETE'}
      if(method==='OPTIONS')return route.fulfill({status:204,headers})
      if(method==='POST'&&(url===origin+'/api/session'||url===origin+'/api/session/release')){
        const endpoint=url.slice(origin.length)
        if(endpoint==='/api/session'&&++leases>1)return route.abort()
        const r=await fetch(local+endpoint,{method,headers:{Origin:extension,Authorization:req.headers().authorization},
          redirect:'error',signal:AbortSignal.timeout(15000)})
        if(endpoint.endsWith('/release')&&r.status===204)releases++
        return route.fulfill({status:r.status,headers:{...headers,'content-type':'application/json'},body:await r.text()})
      }
      if(url===calls&&method==='POST'){
        if(++offers>1)return route.abort()
        if(live)return route.continue()
        const answer=await p.evaluate(sdp=>window.probe.accept(sdp),req.postData())
        return route.fulfill({status:201,headers:{...headers,Location:calls+'/offline'},body:answer})
      }
      if(url.startsWith(calls+'/')&&['PATCH','DELETE'].includes(method)){
        if(live)return route.continue()
        return route.fulfill({status:204,headers})
      }
      return route.abort()
    })
    await p.goto(extension+'/index.html')
    await p.evaluate('window.referenceMarkers=('+tornadoMarkers.toString()+');void 0')
    await p.evaluate(observe,{clip,leadMs,mock:!live})
    const click=name=>p.getByRole('button',{name,exact:true}).click()
    await click('Skip tour')
    await p.locator('dialog.tour').waitFor({state:'detached'})
    await p.getByLabel('SignFlow access code',{exact:true}).fill(code)
    const start=await p.evaluate(()=>performance.now())
    await click('Start signing')
    try{
      await p.waitForFunction(()=>probe.turns[0]?.played||probe.closed,null,{timeout:65000})
      if(!leadMs){
        // The ordinary continuation control is available only between the
        // matching stop acknowledgement and the final for a known first item.
        await p.evaluate(()=>{
          const auto=setInterval(()=>{
            const next=[...document.querySelectorAll('.capture button')].find(b=>b.textContent.trim()==='Continue signing')
            if(probe.closed||next){clearInterval(auto);next?.click()}
          },10)
        })
      }
      if(await p.evaluate(()=>!probe.closed))await click('Finish')
      if(!leadMs){
        await p.waitForFunction(()=>probe.turns[1]?.played||probe.closed)
        if(await p.evaluate(()=>!probe.closed))await click('Finish')
      }
      await p.waitForFunction(()=>probe.closed)
    }finally{
      await p.getByRole('button',{name:'Cancel',exact:true}).first().click({timeout:500}).catch(()=>{})
    }
    for(let i=0;i<50&&(!releases||!deleted);i++)await p.waitForTimeout(100)
    const result=await p.evaluate(()=>{
      probe.remote?.close()
      return {admitted:probe.admitted,closed:probe.closed,ended:probe.tracks.every(t=>t.readyState==='ended'),
        turns:probe.turns.map(({event,...publicStats})=>publicStats)}
    })
    const conditions=leadMs?['coldWithLead']:['fresh','established']
    const runs=Object.fromEntries(conditions.map((condition,i)=>[condition,
      result.turns[i]?report(result.turns[i],start,i?null:result.admitted):null]))
    console.log(JSON.stringify({platform:process.platform,chrome:browser.browser().version(),
      recognition:live?'live IRIS':'simulated',clip:clip?'2M-Flores dev_903_0':'synthetic',
      activityDetection:'N/A (manual)',runs,teardown:{leases,offers,releases,deleteStatus:deleted,
        cameraEnded:result.ended,peerClosed:result.closed}}))
    assert(!pageError&&result.closed&&result.ended&&leases===1&&offers===1&&releases===1)
    if(live){
      // Keep partial measurements visible and flag incomplete comparisons.
      // Never retry a missing turn or start a second call after failed cleanup.
      assert(deleted>=200&&deleted<300)
      if(Object.values(runs).some(r=>!r?.played||r.finalFromStopMs===null||!r.meaningMarkers)){
        console.error('Incomplete live comparison. Missing data is unknown.')
        process.exitCode=1
      }
    }
    if(!live){
      assert.equal(deleted,204)
      assert.equal(result.turns.length,conditions.length)
      for(const r of Object.values(runs)){
        assert(r.played&&r.startAckMs!==null&&r.firstInterimFromStartMs!==null&&r.finalFromStopMs!==null)
        assert(r.videoFirstSecond?.kbps>0&&r.videoFirstSecond.frames>0&&r.videoFirstSecond.codec)
        assert(r.playbackAfterReadyMs>=leadMs-10)
      }
    }
  }finally{
    await browser.close()
    if(broker?.listening)broker.close()
  }
}

async function run(){
  const args=process.argv.slice(2)
  if(!args.every(s=>['--live','--asl-sample','--confirm-capped-key'].includes(s)))throw Error()
  if(live&&(!key||!args.includes('--confirm-capped-key')||!args.includes('--asl-sample')||
    process.env.CI||process.env.GITHUB_ACTIONS||process.env.DEBUG||process.env.NODE_DEBUG||process.env.PWDEBUG))throw Error()
  const {aslSample}=await import('./asl-sample.mjs')
  if(live&&!aslSample)throw Error()
  mkdirSync('.work',{recursive:true})
  const root=mkdtempSync(resolve('.work','chrome-iris-'))
  try{
    const path=packageTestBuild(root,origin)
    for(const leadMs of [0,600])await runConnection(root,path,aslSample,leadMs)
  }finally{rmSync(root,{recursive:true,force:true,maxRetries:3})}
}
run().catch(error=>{
  if(!live)console.error(error)
  else console.error('Live diagnostic unavailable or incomplete. Check the prerequisites before another paid run.')
  process.exitCode=1
})
