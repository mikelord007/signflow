import {CameraPause} from '../../experiments/phrase-split/pause.ts'
import {startFraming,full,type Crop} from './framing.ts'

// The caller owns the camera. This borrows only its video track and keeps
// an ordered VP8 queue in memory until the admitted call can consume it.
export interface QuickCapture {
  stream:MediaStream
  play():void
  finish():Promise<void>
  cancel():void
}

// Chromium exposes this API on the renderer thread. Other implementations
// may expose it only inside workers, in which case use ordinary live video.
type Processor=new (options:{track:MediaStreamTrack,maxBufferSize:number})=>{
  readable:ReadableStream<VideoFrame>
}
const maxBytes=32*1024*1024
const fps=30
const seconds=45

export function quickCapture(stream:MediaStream,ready:()=>void,fail:()=>void,showCrop?:(crop:Crop)=>void,boundary?:(at:number,resume:()=>void)=>void):QuickCapture|undefined {
  const Processor=(globalThis as {MediaStreamTrackProcessor?:Processor}).MediaStreamTrackProcessor
  if(!Processor||typeof VideoEncoder==='undefined'||typeof VideoDecoder==='undefined'||
    typeof document==='undefined')return
  const [camera]=stream.getVideoTracks()
  if(!camera||camera.readyState!=='live')return

  const detector=boundary?new CameraPause():undefined
  let split=false
  let reader:ReadableStreamDefaultReader<VideoFrame>|undefined
  let encoder:VideoEncoder|undefined,decoder:VideoDecoder|undefined
  let output:CanvasCaptureMediaStreamTrack|undefined
  const canvas=document.createElement('canvas')
  let ctx:CanvasRenderingContext2D
  let framing:ReturnType<typeof startFraming>
  let scaled:CanvasRenderingContext2D|null=null
  const chunks:EncodedVideoChunk[]=[]
  const pending:number[]=[]
  let bytes=0,frames=0,first=0,next=0
  let stopped=false,finishing=false,flushed=false,playing=false,busy=false
  let start:number|undefined,last=-Infinity
  let frame:VideoFrame|undefined
  let paintTimer:number|undefined,inputTimer:number|undefined,decodeTimer:number|undefined
  let resolve!:()=>void
  const delivered=new Promise<void>(done=>{resolve=done})

  function stopInput(){
    clearTimeout(inputTimer)
    detector?.close()
    framing?.close()
    framing=undefined
    if(scaled)scaled.canvas.width=0
    scaled=null
    void reader?.cancel().catch(()=>{})
    reader=undefined
  }
  function cancel(){
    if(stopped)return
    stopped=true
    stopInput()
    clearTimeout(paintTimer)
    clearTimeout(decodeTimer)
    frame?.close()
    frame=undefined
    chunks.length=pending.length=0
    if(encoder&&encoder.state!=='closed')encoder.close()
    if(decoder&&decoder.state!=='closed')decoder.close()
    output?.stop()
    canvas.width=0
    resolve()
  }
  function failed(){
    if(stopped)return
    cancel()
    fail()
  }
  function finish(){
    if(!finishing&&!stopped){
      finishing=true
      stopInput()
      inputTimer=window.setTimeout(failed,4000)
      // drain the last submitted frames even when admission is still pending
      void encoder!.flush().then(()=>{
        if(stopped)return
        clearTimeout(inputTimer)
        if(!frames||pending.length)return failed()
        encoder!.close()
        flushed=true
        pump()
      }).catch(failed)
    }
    return delivered
  }
  // Hold at most one decoded frame. Pace against capture timestamps, not
  // accumulated timer delays or the speed at which the decoder runs.
  function pump(){
    if(stopped||!playing||busy)return
    if(chunks.length){
      const at=(chunks[0].timestamp-first)/1000
      if(!split&&boundary&&detector?.cut!==undefined&&at>=detector.cut){
        split=busy=true
        const pause=performance.now()
        // Allow the outgoing tail to leave, then hold playback only.
        paintTimer=window.setTimeout(()=>{
          if(stopped)return
          boundary(at,()=>{
            if(stopped)return
            start!+=performance.now()-pause
            busy=false
            pump()
          })
        },150)
        return
      }
      detector?.consume(at)
      busy=true
      decodeTimer=window.setTimeout(failed,4000)
      try{decoder!.decode(chunks[0])}catch{failed()}
    }else if(flushed){
      busy=true
      decoder!.close()
      // Give WebRTC time to send the last frame before the stop event.
      paintTimer=window.setTimeout(resolve,200)
    }
  }
  function decoded(value:VideoFrame){
    if(stopped){value.close();return}
    clearTimeout(decodeTimer)
    if(frame||value.timestamp!==chunks[0]?.timestamp){value.close();return failed()}
    frame=value
    const now=performance.now()
    start??=now
    const due=start+(value.timestamp-first)/1000
    // A late timer must not collapse several images into a single paint.
    paintTimer=window.setTimeout(()=>{
      if(stopped)return
      try{
        ctx.drawImage(value,0,0,canvas.width,canvas.height)
        output!.requestFrame()
        last=performance.now()
      }catch{return failed()}
      value.close()
      frame=undefined
      bytes-=chunks.shift()!.byteLength
      busy=false
      pump()
    },Math.max(due,last+20)-now)
  }
  function encoded(chunk:EncodedVideoChunk){
    if(stopped)return
    // Never silently lose the beginning of a take or overwrite an older
    // chunk. A missing or reordered frame invalidates the buffered take.
    bytes+=chunk.byteLength
    if(bytes>maxBytes||chunk.timestamp!==pending.shift())return failed()
    chunks.push(chunk)
    if(chunk.timestamp===first)ready()
    pump()
  }
  // Reframe the camera pixels before the 640 x 480 buffer. The queued
  // frames then retain the signing space as it was at capture time.
  function encode(value:VideoFrame){
    let cropped:VideoFrame|undefined
    if(framing&&scaled){
      try{
        const {x,y,span}=framing.measure(value)
        if(span<1){
          const {displayWidth:w,displayHeight:h}=value
          scaled.drawImage(value,x*w,y*h,span*w,span*h,0,0,canvas.width,canvas.height)
          cropped=new VideoFrame(scaled.canvas,{timestamp:value.timestamp})
        }
      }catch{
        framing.close()
        framing=undefined
        showCrop?.(full)
      }
    }
    try{encoder!.encode(cropped??value,{keyFrame:frames%60===0})}
    finally{cropped?.close()}
  }
  async function intake(){
    while(!stopped&&!finishing){
      const {value,done}=await reader!.read()
      if(done||!value){
        if(!stopped&&!finishing)failed()
        return
      }
      try{
        if(stopped||finishing)return
        if(!frames)first=value.timestamp
        const elapsed=value.timestamp-first
        if(elapsed>=seconds*1e6){finish();return}
        // Sample faster sources at 30 Hz and tolerate camera clock jitter.
        if(elapsed<next-4000)continue
        next=Math.max(next+1e6/fps,elapsed+25000)
        if(pending.length>=12)return failed()
        pending.push(value.timestamp)
        encode(value)
        // Never sample before the bar can turn green.
        if(frames&&!split)detector?.observe(value,elapsed/1000)
        frames++
        clearTimeout(inputTimer)
        inputTimer=window.setTimeout(failed,8000)
        if(frames>=seconds*fps)finish()
      }finally{value.close()}
    }
  }
  try{
    const {width=640,height=480}=camera.getSettings()
    const scale=Math.min(1,640/width,480/height)
    canvas.width=2*Math.floor(width*scale/2)
    canvas.height=2*Math.floor(height*scale/2)
    const context=canvas.getContext('2d',{alpha:false})
    if(!context||!canvas.width||!canvas.height)return
    ctx=context
    const outgoing=canvas.captureStream(0)
    output=outgoing.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack
    if(!output?.requestFrame){cancel();return}
    encoder=new VideoEncoder({output:encoded,error:failed})
    encoder.configure({codec:'vp8',width:canvas.width,height:canvas.height,
      framerate:fps,bitrate:3500000,latencyMode:'realtime'})
    decoder=new VideoDecoder({output:decoded,error:failed})
    decoder.configure({codec:'vp8',optimizeForLatency:true})
    if(showCrop){
      try{
        const surface=document.createElement('canvas')
        surface.width=canvas.width;surface.height=canvas.height
        scaled=surface.getContext('2d',{alpha:false})
        if(scaled)framing=startFraming(canvas.width,canvas.height,showCrop)
      }catch{ /* Keep using the original frame when a worker is unavailable. */ }
    }
    reader=new Processor({track:camera,maxBufferSize:4}).readable.getReader()
    inputTimer=window.setTimeout(failed,8000)
    void intake().catch(failed)
    return {stream:outgoing,play(){playing=true;pump()},finish,cancel}
  }catch{cancel();return}
}
