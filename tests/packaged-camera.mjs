// Offline integration test. Run on Windows with PowerShell 7, Chrome and npm ci.
// Optional --synthetic-avatar uses ONLY .work/test-avatar.mp4, a locally
// authorized synthetic signing fixture. No secret, real webcam or live endpoint.
import {aslSample} from './asl-sample.mjs'
import assert from 'node:assert/strict'
import {packageTestBuild} from './packaged-fixture.mjs'
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,statSync} from 'node:fs'
import {dirname,resolve} from 'node:path'
import {chromium} from 'playwright'

const avatar=process.argv.includes('--synthetic-avatar')
const clip=resolve('.work/test-avatar.mp4')
if(avatar)assert(statSync(clip).size<=20*1024*1024,'Supply an authorized synthetic .work/test-avatar.mp4 up to 20 MiB.')
const asl=!!aslSample
const bytes=aslSample||(avatar?readFileSync(clip,'base64'):null)
const origin='https://packaged-camera.invalid'
const calls='https://api.sign-speak.com/v1/realtime/calls'
const temp=resolve('.work')
mkdirSync(temp,{recursive:true})
const root=mkdtempSync(resolve(temp,'packaged-camera-'))
const at=path=>resolve(root,path)
const chrome='C:/Program Files/Google/Chrome/Application/chrome.exe'

let browser
try{
  const path=packageTestBuild(root,origin)
  browser=await chromium.launchPersistentContext(at('profile'),{
    executablePath:process.env.CHROME_PATH||(existsSync(chrome)?chrome:undefined),
    headless:true,ignoreDefaultArgs:['--disable-extensions'],viewport:{width:380,height:840},
    args:['--enable-unsafe-extension-debugging','--disable-background-networking','--use-fake-device-for-media-stream',
      '--host-resolver-rules=MAP * ~NOTFOUND','--autoplay-policy=no-user-gesture-required']})
  const cdp=await browser.browser().newBrowserCDPSession()
  const {id}=await cdp.send('Extensions.loadUnpacked',{path})
  const p=browser.pages()[0]
  p.setDefaultTimeout(asl?20000:12000)
  const extension='chrome-extension://'+id
  let leases=0,releases=0,offers=0,deletes=0,unrecognized=0,errors=0
  p.on('pageerror',()=>errors++)
  await p.route('**/*',async route=>{
    const req=route.request(),url=req.url(),method=req.method()
    if(url.startsWith(extension+'/'))return route.continue()
    const headers={'Access-Control-Allow-Origin':extension,'Access-Control-Expose-Headers':'Location',
      'Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Allow-Methods':'POST, PATCH, DELETE'}
    if(method==='OPTIONS')return route.fulfill({status:204,headers})
    if(url===origin+'/api/session'&&method==='POST'){
      leases++
      return route.fulfill({headers,json:{secret:'test-'+leases,ice:[],lease:'lease-'+leases}})
    }
    if(url===origin+'/api/session/release'&&method==='POST'){
      releases++
      return route.fulfill({status:204,headers})
    }
    if(url===calls&&method==='POST'){
      const answer=await p.evaluate(sdp=>window.fixture.accept(sdp),req.postData())
      return route.fulfill({status:201,headers:{...headers,Location:calls+'/stub_'+(++offers)},
        contentType:'application/sdp',body:answer})
    }
    if(url.startsWith(calls+'/stub_')&&['DELETE','PATCH'].includes(method)){
      if(method==='DELETE')deletes++
      return route.fulfill({status:204,headers})
    }
    unrecognized++
    return route.abort()
  })
  await p.goto(extension+'/index.html')
  await p.evaluate(async ({bytes,asl})=>{
    const label=document.createElement('div')
    label.textContent=asl?'TEST · 2M-Flores ASL · Simulated results':bytes?'TEST · Synthetic signing clip · Simulated results':'TEST · Moving canvas · Simulated results'
    document.body.prepend(label)
    const f=window.fixture={tracks:[],events:[],frames:0,stall:false}
    f.writes=0
    window.platform.insert=async()=>{f.writes++;return false}
    f.actions=0
    chrome.scripting.executeScript=async()=>{f.actions++;return []}
    let video
    if(bytes){
      video=document.createElement('video')
      video.loop=true;video.muted=true
      video.src=URL.createObjectURL(new Blob([Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))],{type:asl?'video/webm':'video/mp4'}))
      await video.play()
      if(asl)f.playSentence=async()=>{
        const before=f.frames
        video.loop=false
        video.currentTime=0
        await new Promise((done,fail)=>{
          const timer=setTimeout(()=>fail(Error('Clip did not finish')),15000)
          video.onended=()=>{clearTimeout(timer);done()}
          video.play().catch(fail)
        })
        const seconds=video.currentTime
        video.loop=true
        await video.play()
        return {seconds,frames:f.frames-before}
      }
    }
    // No permission requests. Simulated tracks originate in this page.
    navigator.mediaDevices.getUserMedia=async options=>{
      if(options.audio!==false||!options.video)throw Error('Unexpected request')
      const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')
      canvas.width=640;canvas.height=480
      const stream=canvas.captureStream(24)
      const [track]=stream.getVideoTracks()
      f.tracks.push(track)
      let n=0
      const paint=setInterval(()=>{
        if(track.readyState==='ended')return clearInterval(paint)
        if(f.stall)return
        ctx.fillStyle='white';ctx.fillRect(0,0,640,480)
        if(f.quiet){
          // Deliberate low-motion phases in a healthy stream. Keep painting
          // even during a hold. The receiver counts decoded frames.
          const tick=f.painted++
          const bump=f.quiet==='bump'&&tick<4?8:0
          ctx.fillStyle='#808080'
          ctx.fillRect(210+bump,64,220,342)
          ctx.fillStyle='black'
          if(f.quiet!=='blink'||tick>=3)ctx.fillRect(262+bump,135,116,8)
          const tail=f.quiet==='tail'?Math.max(0,50-7*tick):0
          ctx.fillRect(242+bump+tail,310,50,55)
          ctx.fillStyle=tick%2?'#ffffff':'#dddddd'
          ctx.fillRect(1,1,4,4)
        }else if(video){
          const scale=Math.min(640/video.videoWidth,480/video.videoHeight)
          const w=video.videoWidth*scale,h=video.videoHeight*scale
          ctx.drawImage(video,(640-w)/2,(480-h)/2,w,h)
        }else{ctx.fillStyle='blue';ctx.fillRect(n++%560,120,60,60)}
      },40)
      return stream
    }
    // Actual local peer, SDP, ICE, DTLS, video transport and ordered data
    // channel. Only the service's HTTP lifecycle and recognition are fixtures.
    f.accept=async sdp=>{
      f.peer?.close()
      const peer=f.peer=new RTCPeerConnection({iceServers:[]})
      peer.ontrack=({track})=>{
        if(track.kind!=='video')throw Error('Unexpected audio track')
        const sink=document.createElement('video')
        sink.srcObject=new MediaStream([track])
        sink.muted=true
        const frame=()=>{if(f.peer===peer){f.frames++;sink.requestVideoFrameCallback(frame)}}
        sink.requestVideoFrameCallback(frame)
        void sink.play()
      }
      peer.ondatachannel=({channel})=>{
        if(channel.label!=='sign-speak-events')throw Error('Unexpected channel')
        f.send=data=>channel.send(JSON.stringify(data))
        channel.onmessage=e=>{
          const message=JSON.parse(e.data)
          f.events.push(message.type)
          if(message.type==='slr.stop')f.send({type:'slr.stopped',client_event_id:message.event_id})
        }
        const admit=()=>f.send({type:'session.admitted'})
        if(channel.readyState==='open')admit()
        else channel.onopen=admit
      }
      await peer.setRemoteDescription({type:'offer',sdp})
      await peer.setLocalDescription(await peer.createAnswer())
      if(peer.iceGatheringState!=='complete')await new Promise(resolve=>{
        peer.onicegatheringstatechange=()=>{if(peer.iceGatheringState==='complete')resolve()}
      })
      return peer.localDescription.sdp
    }
  },{bytes,asl})
  const click=name=>p.getByRole('button',{name,exact:true}).click()
  const status=s=>p.locator('.capture [role=status]').filter({hasText:s}).waitFor()
  const send=(item_id,text,final=false)=>p.evaluate(msg=>fixture.send(msg),
    {type:'slr.transcript.'+(final?'done':'delta'),item_id,text})
  const active=()=>p.evaluate(()=>fixture.tracks.filter(t=>t.readyState==='live').length)
  const moreFrames=async()=>{
    const before=await p.evaluate(()=>fixture.frames)
    await p.waitForFunction(n=>fixture.frames>=n+6,before)
  }
  const begin=async()=>{
    await click('Start signing')
    await status('Signing')
    assert.equal(await active(),1)
    await moreFrames()
  }
  const finish=async()=>{
    await click('Finish')
    await status('finalizing')
    assert.equal(await active(),0)
  }
  await click('Skip tour')
  await p.locator('dialog.tour').waitFor({state:'detached'})
  assert.equal(await p.locator('.editor > .capture').count(),1)
  await p.getByLabel('SignFlow access code',{exact:true}).fill('fixture')
  await begin()
  if(asl){
    const {seconds,frames}=await p.evaluate(()=>fixture.playSentence())
    assert(seconds>5.7&&frames>=24,'Expected a complete sentence and sustained remote video')
    console.log('2M-Flores ASL dev 903 · '+seconds.toFixed(2)+' s · '+frames+' frames at local receiver')
  }
  await send('first','Thank you.')
  await finish()
  await send('inactive','Unexpected.')
  assert.equal(await active(),0)
  await click('Continue signing')
  await status('Signing · second turn')
  await send('inactive','Unexpected.',true)
  for(const scene of ['tail','neutral','blink','bump']){
    await p.evaluate(scene=>{fixture.painted=0;fixture.quiet=scene},scene)
    await moreFrames()
    await p.waitForFunction(()=>fixture.painted>=10)
    assert.equal(await active(),1)
    assert.equal(await p.getByText(/Unexpected\./).count(),0)
    assert.equal(await p.getByLabel('Your draft').inputValue(),'')
    assert.deepEqual(await p.evaluate(()=>fixture.events),['slr.start','slr.stop','slr.start'])
  }
  await p.evaluate(()=>{fixture.quiet=null})
  await moreFrames()
  await send('second','See you soon.')
  await finish()
  await send('second','See you soon.',true)
  await send('second','Duplicate.',true)
  await send('first','Thank you.',true)
  await status('Translation ready')
  const draft=p.getByLabel('Your draft')
  assert.equal(await draft.inputValue(),'Thank you. See you soon.')
  assert.deepEqual(await p.evaluate(()=>fixture.events),['slr.start','slr.stop','slr.start','slr.stop'])
  assert.equal(leases,1)
  assert.equal(await active(),0)
  assert.deepEqual(await p.evaluate(()=>[fixture.writes,fixture.actions]),[0,0])
  console.log('Quiet interval passed · neutral, blink, camera bump, trailing motion, stale item, no page writes or actions')
  await draft.fill('Edited locally.')
  await begin()
  await click('Cancel')
  await status('Canceled')
  assert.equal(await active(),0)
  await begin()
  await p.evaluate(()=>{fixture.stall=true})
  await status('Video stopped arriving')
  assert.equal(await active(),0)
  assert.equal(await draft.inputValue(),'Edited locally.')
  for(let i=0;i<40&&(releases<3||deletes<3);i++)await p.waitForTimeout(50)
  assert.deepEqual({leases,releases,offers,deletes,unrecognized,errors},
    {leases:3,releases:3,offers:3,deletes:3,unrecognized:0,errors:0})
  console.log('Packaged Chrome '+browser.browser().version()+' · '+(asl?'licensed ASL sample':avatar?'authorized synthetic signing clip':'moving canvas fixture'))
  console.log('Transport passed · local WebRTC video, ordered channel, one lease across both turns, teardown')
  console.log('UI passed · out-of-order and duplicate finals, editable draft, cancel, stalled track, camera shutdown')
  console.log('Mock recognition · no provider requests or signer accuracy measurements')
}finally{
  await browser?.close()
  if(dirname(root)===temp)rmSync(root,{recursive:true,force:true,maxRetries:3})
}
