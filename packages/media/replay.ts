import {measure,type Sample} from '../core/review.ts'

type Clip={
  chunks:Blob[],bytes:number,expires:number,url?:string,recorder?:MediaRecorder,
  ttl?:ReturnType<typeof setTimeout>,limit?:ReturnType<typeof setTimeout>
}
const maxBytes=12*1024*1024
const ttl=5*60*1000

// No persistence, network access or acquisition. Borrow only the stream
// already owned by the take. Deleting a clip never stops a camera track.
export class ReplayStore {
  private clips=new Map<string,Clip>()
  private notify:()=>void
  constructor(notify:()=>void=()=>{}){this.notify=notify}
  get ids(){return Array.from(this.clips.keys())}
  get(take:string){
    const clip=this.clips.get(take)
    return clip&&clip.expires>Date.now()?clip.url:undefined
  }
  start(take:string,stream:MediaStream,consent:boolean){
    if(!consent||!stream.getVideoTracks().length||typeof MediaRecorder==='undefined')return false
    try{
      const recorder=new MediaRecorder(new MediaStream(stream.getVideoTracks()),{videoBitsPerSecond:1100000})
      const clip:Clip={chunks:[],bytes:0,expires:Date.now()+ttl,recorder}
      const current=()=>this.clips.get(take)===clip
      recorder.ondataavailable=e=>{
        if(!current()||!e.data.size)return
        clip.bytes+=e.data.size
        if(clip.bytes>maxBytes){this.remove(take);return}
        clip.chunks.push(e.data)
      }
      recorder.onerror=()=>{if(current())this.remove(take)}
      recorder.onstop=()=>{
        if(!current())return
        if(!clip.bytes||Date.now()>=clip.expires){this.remove(take);return}
        const blob=new Blob(clip.chunks,{type:recorder.mimeType})
        clip.chunks=[]
        clip.recorder=undefined
        clearTimeout(clip.limit)
        clip.url=URL.createObjectURL(blob)
        this.notify()
      }
      this.remove(take)
      while(this.clips.size>=3)this.remove(this.ids[0])
      this.clips.set(take,clip)
      clip.ttl=setTimeout(()=>{if(current())this.remove(take)},ttl)
      clip.limit=setTimeout(()=>{if(current())this.stop(take)},48000)
      recorder.start(500)
      return true
    }catch{this.remove(take);return false}
  }
  stop(take:string){
    const recorder=this.clips.get(take)?.recorder
    if(recorder&&recorder.state!=='inactive')recorder.stop()
  }
  remove(take:string){
    const clip=this.clips.get(take)
    if(!clip)return
    this.clips.delete(take)
    clearTimeout(clip.ttl)
    clearTimeout(clip.limit)
    clip.chunks=[]
    if(clip.recorder&&clip.recorder.state!=='inactive')clip.recorder.stop()
    if(clip.url)URL.revokeObjectURL(clip.url)
    this.notify()
  }
  clear(){for(const key of this.ids)this.remove(key)}
}

// Keep two 32×24 luminance grids while sampling. The caller only receives
// movement flags and elapsed seconds. Video is never written to a file here.
export function observeMotion(stream:MediaStream,start:number,samples:Sample[]){
  const video=document.createElement('video')
  video.muted=true
  video.playsInline=true
  video.srcObject=stream
  const canvas=document.createElement('canvas')
  canvas.width=32
  canvas.height=24
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  let prev:Uint8Array|undefined
  const timer=setInterval(()=>{
    if(!ctx||video.readyState<2||samples.length>=260)return
    ctx.drawImage(video,0,0,32,24)
    const pixels=ctx.getImageData(0,0,32,24).data
    const next=new Uint8Array(32*24)
    for(let i=0;i<next.length;i++){
      const j=i*4
      next[i]=(pixels[j]+2*pixels[j+1]+pixels[j+2])/4
    }
    if(prev)samples.push(measure(prev,next,(performance.now()-start)/1000))
    prev=next
  },200)
  const stop=()=>{
    clearInterval(timer)
    prev=undefined
    video.pause()
    video.srcObject=null
    canvas.width=0
  }
  void video.play().catch(stop)
  return stop
}
