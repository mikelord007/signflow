// Exercise the real desktop capture code and a loopback-only peer. Hold
// admission until the entire take has been recorded and stopped. By default
// use a numbered synthetic sequence. --asl-sample opts in to a licensed clip.
import {aslSample} from './asl-sample.mjs'
import {framingWorker} from '../scripts/bundle.mjs'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
const script=(await build({entryPoints:['packages/media/live.ts'],bundle:true,write:false,format:'iife',globalName:'S'})).outputFiles[0].text
const worker=await framingWorker()
const chrome='C:/Program Files/Google/Chrome/Application/chrome.exe'
const executablePath=process.env.CHROME_PATH||[chrome,chromium.executablePath()].find(path=>existsSync(path))
const browser=await chromium.launch({executablePath,args:['--disable-background-networking','--disable-gpu','--host-resolver-rules=MAP api.sign-speak.com ~NOTFOUND','--use-fake-device-for-media-stream','--disable-features=WebRtcHideLocalIpsWithMdns']})
try {
  const p=await browser.newPage()
  const unexpected=[]
  p.on('pageerror',e=>unexpected.push(e.name))
  await p.route('**/*',r=>{
    if(r.request().url()==='https://signflow.invalid/')return r.fulfill({contentType:'text/html',body:'<!doctype html><title>Isolated local peer</title>'})
    if(r.request().url()==='https://signflow.invalid/framing.js')return r.fulfill({contentType:'text/javascript',body:Buffer.from(worker)})
    unexpected.push('network');return r.abort()
  })
  await p.goto('https://signflow.invalid/')
  await p.addScriptTag({content:script})
  const result=await p.evaluate(async bytes=>{
    const video=document.createElement('video')
    if(bytes){
      video.src=URL.createObjectURL(new Blob([Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))],{type:'video/webm'}))
      video.muted=true
      await video.play()
      video.pause()
    }
    const pause=ms=>new Promise(done=>setTimeout(done,ms))
    let cut,readyFrame=0,index=0
    addEventListener('test-boundary',e=>cut=e.detail)
    const log=[],status=[],sent=[]
    const peer=new RTCPeerConnection({iceServers:[]})
    let frames=0,patches=0,stream,peak=1
    const markers=[],outgoing=[]
    const pixels=document.createElement('canvas').getContext('2d',{willReadFrequently:true})
    const frame=(sink,list)=>{
      if(list===markers)frames++
      if(bytes){
        pixels.drawImage(sink,304,224,32,32,0,0,32,32)
        const [r,g,b]=pixels.getImageData(16,16,1,1).data
        const color=r>160&&g<80&&b<80?'start':b>160&&r<80&&g<80?'end':g>160&&r<80&&b<80?'middle':null
        if(color&&markers.at(-1)!==color)markers.push(color)
      }else{
        // Read a frame number from the position of the one bright column.
        // Video can be downscaled in transit, so use normalized coordinates.
        pixels.drawImage(sink,0,0,sink.displayWidth,40,0,0,160,1)
        const row=pixels.getImageData(0,0,160,1).data
        for(let i=0;i<160;i++)if(row[4*i]>160){list.push(i);break}
      }
    }
    let stopped,finish,reject
    const ready=new Promise((yes,no)=>{finish=yes;reject=no})
    const cameraOff=new Promise(done=>{stopped=done})
    const observe=(track,list)=>{
      if(track.kind!=='video')throw Error('unexpected media')
      // Inspect received frames before any display scheduling can skip them.
      const {readable}=new MediaStreamTrackProcessor({track,maxBufferSize:16})
      void readable.pipeTo(new WritableStream({write(value){
        try{frame(value,list)}finally{value.close()}
      }})).catch(reject)
    }
    peer.ontrack=({track})=>observe(track,markers)
    if(!bytes){
      const addTrack=RTCPeerConnection.prototype.addTrack
      RTCPeerConnection.prototype.addTrack=function(track,...streams){
        observe(track,outgoing)
        return addTrack.call(this,track,...streams)
      }
    }
    peer.ondatachannel=({channel})=>{
      const send=(type,data={})=>channel.send(JSON.stringify({type,...data}))
      const admit=async()=>{
        send('session.waiting',{queue_position:1})
        await cameraOff
        await pause(200)
        if(stream.active||markers.length||outgoing.length)return reject(Error('Incorrect capture or early transmission'))
        log.push('admit')
        send('session.admitted')
      }
      if(channel.readyState==='open')admit()
      else channel.onopen=admit
      channel.onmessage=e=>{
        const {type}=JSON.parse(e.data)
        sent.push(type);log.push(type)
        if(type==='slr.stop'){
          const n=sent.length/2
          send('slr.stopped',{client_event_id:JSON.parse(e.data).event_id})
          setTimeout(()=>send('slr.transcript.done',{item_id:String(n),text:'Part '+n}),100)
        }
      }
    }
    const append=document.head.append.bind(document.head)
    document.head.append=(...nodes)=>{if(nodes.some(n=>n.rel==='preconnect'))log.push('hint');else append(...nodes)}
    navigator.mediaDevices.getUserMedia=async opts=>{
      if(opts.audio!==false)throw Error('audio requested')
      log.push('camera requested')
      await pause(100)
      if(bytes)video.currentTime=0
      const canvas=document.createElement('canvas')
      canvas.width=640;canvas.height=480
      const ctx=canvas.getContext('2d')
      stream=canvas.captureStream(bytes?24:0)

      const timer=setInterval(()=>{
        if(!stream.active)return clearInterval(timer)
        if(!bytes){
          if(index===148)return stop()
          ctx.fillStyle='black'
          ctx.fillRect(0,0,640,480)
          ctx.fillStyle='white'
          // Advance on every draw including the very first frame. Holding
          // marker zero through setup would conceal an initial frame drop.
          ctx.fillRect(index*4,0,4,40)
          if((index<73||index>=85)&&index%2)ctx.fillRect(100,120,120,70)
          index++
          stream.getVideoTracks()[0].requestFrame()
          return
        }
        ctx.drawImage(video,0,0,640,480)
        // Mark the center so we can verify the beginning and end survived
        // reconnect, compression and transmission without storing frames.
        ctx.fillStyle=video.currentTime<1.3?'#f00':video.currentTime>4.3?'#00f':'#0f0'
        ctx.fillRect(304,224,32,32)
      },bytes?41:34)
      log.push('camera opened')
      return stream
    }
    window.fetch=async (url,o)=>{
      if(url==='app://signflow/api/session'){
        log.push('mint')
        await pause(1200)
        return Response.json({lease:'local',secret:'mock',ice:[]})
      }
      if(o.method==='POST'&&url.endsWith('/realtime/calls')){
        log.push('offer')
        await peer.setRemoteDescription({type:'offer',sdp:o.body})
        await peer.setLocalDescription(await peer.createAnswer())
        if(peer.iceGatheringState!=='complete')await new Promise(done=>{
          peer.onicegatheringstatechange=()=>{if(peer.iceGatheringState==='complete')done()}
        })
        return new Response(peer.localDescription.sdp,{status:201,headers:{Location:'/v1/realtime/calls/fixture'}})
      }
      if(o.method==='PATCH'){
        let sdpMid
        for(const line of o.body.split(/\r?\n/)){
          if(line.startsWith('a=mid:'))sdpMid=line.slice(6)
          if(line.startsWith('a=candidate:')){
            await peer.addIceCandidate({candidate:line.slice(2),sdpMid});patches++
          }
        }
      }else if(o.method==='DELETE')log.push('delete')
      else if(url.endsWith('/release'))log.push('release')
      else reject(Error('unexpected operation'))
      return new Response(null,{status:204})
    }
    function stop(){
      live.stop()
      if(stream.active)reject(Error('Camera stayed on after finish'))
      log.push('stopped')
      stopped()
    }
    const live=new S.Live({framing:crop=>{peak=Math.max(peak,1/crop.span)},preview(){},status:m=>{
      status.push(m)
      if(m.startsWith('Signing')){
        log.push('ready')
        readyFrame=index
        if(bytes){
          video.currentTime=0
          video.onended=stop
          void video.play()
        }
      }
    },final:finish,failed:m=>reject(Error(m)),delta(){}})
    const timeout=setTimeout(()=>reject(Error(JSON.stringify({log,status,sent,frames,patches,state:peer.connectionState}))),35000)
    await live.start('app://signflow','local',undefined,true,!!bytes)
    const text=await ready
    clearTimeout(timeout)
    peer.close()
    if(bytes){video.pause();URL.revokeObjectURL(video.src)}
    return {text,readyFrame,cut,peak,log,status,sent,frames,patches,markers,outgoing,camera:stream.active}
  },aslSample)
  console.log(result.cut?'Split at '+Math.round(result.cut)+' ms':'No eligible boundary')
  if(!aslSample)console.log('Ready on input marker',result.readyFrame)
  assert.equal(result.text,result.cut?'Part 1 Part 2':'Part 1')
  if(!aslSample)assert(result.readyFrame<10)
  if(!aslSample)assert(result.cut>2300&&result.cut<3100)
  assert.deepEqual(unexpected,[])
  // Gathering ICE candidates can outlast a short take. Still require one
  // offer, readiness before it, and admission after capture has stopped.
  const {log}=result
  assert.deepEqual(log.filter(m=>m!=='offer'),['camera requested','mint','hint','camera opened','ready','stopped','admit','slr.start','slr.stop',...(result.cut?['slr.start','slr.stop']:[]),'delete','release'])
  assert.equal(log.filter(m=>m==='offer').length,1)
  assert(log.indexOf('ready')<log.indexOf('offer')&&log.indexOf('offer')<log.indexOf('admit'))
  assert.equal(result.status.filter(s=>s.startsWith('Signing')).length,1)
  assert(!result.camera)
  if(aslSample){
    assert.deepEqual(result.markers,['start','middle','end'])
    assert(result.peak>1.1&&result.peak<=1.48,JSON.stringify(result))
    assert(result.frames>40)
    console.log('Windows shortcut · licensed ASL captured before admission · '+result.frames+' frames received, peak zoom '+result.peak.toFixed(2)+'x, in order after camera shutdown · simulated recognition')
  }else{
    const {outgoing,markers}=result
    const detail=JSON.stringify({outgoing,markers})
    assert.equal(outgoing[0],0,detail)
    // RTP is lossy. Allow a few frames of jitter, but reject a missing
    // opening phrase, more than five consecutive skips or a truncated tail.
    for(const list of [outgoing,markers]){
      assert(list[0]<=4&&list.at(-1)>=143,detail)
      assert(list.every((m,i)=>!i||m>=list[i-1]&&m-list[i-1]<=6),detail)
    }
    console.log('Delayed admission · first outgoing marker '+outgoing[0]+', first received '+markers[0]+
      ', last received '+markers.at(-1)+' of 147 · '+new Set(markers).size+' distinct frames received')
  }
}finally{await browser.close()}
