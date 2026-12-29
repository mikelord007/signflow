// Exercise the real desktop capture code and a loopback-only peer. Hold
// admission until the complete licensed clip has been signed and stopped.
import {aslSample} from './asl-sample.mjs'
import {framingWorker} from '../scripts/bundle.mjs'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
assert(aslSample)
const script=(await build({entryPoints:['packages/media/live.ts'],bundle:true,write:false,format:'iife',globalName:'S'})).outputFiles[0].text
const worker=await framingWorker()
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--disable-background-networking','--disable-gpu','--host-resolver-rules=MAP api.sign-speak.com ~NOTFOUND','--use-fake-device-for-media-stream','--disable-features=WebRtcHideLocalIpsWithMdns']})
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
    video.src=URL.createObjectURL(new Blob([Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))],{type:'video/webm'}))
    video.muted=true
    await video.play()
    video.pause()
    const pause=ms=>new Promise(done=>setTimeout(done,ms))
    const log=[],status=[],sent=[]
    const peer=new RTCPeerConnection({iceServers:[]})
    const sink=document.createElement('video')
    let frames=0,patches=0,stream,peak=1
    const markers=[]
    const pixels=document.createElement('canvas').getContext('2d',{willReadFrequently:true})
    const frame=()=>{
      frames++
      pixels.drawImage(sink,304,224,32,32,0,0,32,32)
      const [r,g,b]=pixels.getImageData(16,16,1,1).data
      const color=r>160&&g<80&&b<80?'start':b>160&&r<80&&g<80?'end':g>160&&r<80&&b<80?'middle':null
      if(color&&markers.at(-1)!==color)markers.push(color)
      sink.requestVideoFrameCallback(frame)
    }
    let stopped
    const cameraOff=new Promise(done=>{stopped=done})
    peer.ontrack=({track})=>{
      if(track.kind!=='video')throw Error('unexpected media')
      sink.srcObject=new MediaStream([track]);sink.muted=true;sink.requestVideoFrameCallback(frame)
      void sink.play()
    }
    let finish,reject
    const ready=new Promise((yes,no)=>{finish=yes;reject=no})
    peer.ondatachannel=({channel})=>{
      const send=(type,data={})=>channel.send(JSON.stringify({type,...data}))
      const admit=async()=>{
        send('session.waiting',{queue_position:1})
        await cameraOff
        if(stream.active||markers.length)return reject(Error('Incorrect capture or early transmission'))
        await pause(200)
        log.push('admit')
        send('session.admitted')
      }
      if(channel.readyState==='open')admit()
      else channel.onopen=admit
      channel.onmessage=e=>{
        const {type}=JSON.parse(e.data)
        sent.push(type);log.push(type)
        if(type==='slr.stop')send('slr.transcript.done',{item_id:'one',text:'fixture'})
      }
    }
    const append=document.head.append.bind(document.head)
    document.head.append=(...nodes)=>{if(nodes.some(n=>n.rel==='preconnect'))log.push('hint');else append(...nodes)}
    navigator.mediaDevices.getUserMedia=async opts=>{
      if(opts.audio!==false)throw Error('audio requested')
      log.push('camera requested')
      await pause(100)
      video.currentTime=0
      const canvas=document.createElement('canvas')
      canvas.width=640;canvas.height=480
      const ctx=canvas.getContext('2d')
      stream=canvas.captureStream(24)
      const timer=setInterval(()=>{
        if(!stream.active)return clearInterval(timer)
        ctx.drawImage(video,0,0,640,480)
        // Mark the center so we can verify the beginning and end survived
        // reconnect, compression and transmission without storing frames.
        ctx.fillStyle=video.currentTime<1.3?'#f00':video.currentTime>4.3?'#00f':'#0f0'
        ctx.fillRect(304,224,32,32)
      },41)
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
    const live=new S.Live({framing:crop=>{peak=Math.max(peak,1/crop.span)},preview(){},status:m=>{
      status.push(m)
      if(m.startsWith('Signing')){
        video.currentTime=0
        log.push('ready')
        video.onended=()=>{
          live.stop()
          if(stream.active)reject(Error('Camera stayed on after finish'))
          log.push('stopped')
          stopped()
        }
        void video.play()
      }
    },final:finish,failed:m=>reject(Error(m)),delta(){}})
    const timeout=setTimeout(()=>reject(Error(JSON.stringify({log,status,sent,frames,patches,state:peer.connectionState}))),35000)
    await live.start('app://signflow','local',undefined,true,true)
    await ready
    clearTimeout(timeout)
    peer.close();video.pause();URL.revokeObjectURL(video.src)
    return {peak,log,status,sent,frames,patches,markers,camera:stream.active}
  },aslSample)
  assert.deepEqual(unexpected,[])
  assert.deepEqual(result.log,['camera requested','mint','hint','camera opened','ready','offer','stopped','admit','slr.start','slr.stop','delete','release'])
  assert.deepEqual(result.markers,['start','middle','end'])
  assert.equal(result.status.filter(s=>s.startsWith('Signing')).length,1)
  assert(result.peak>1.1&&result.peak<=1.48,JSON.stringify(result))
  assert(result.frames>40&&!result.camera)
  console.log('Windows shortcut · licensed ASL captured before admission · '+result.frames+' frames received, peak zoom '+result.peak.toFixed(2)+'x, in order after camera shutdown · simulated recognition')
}finally{await browser.close()}
