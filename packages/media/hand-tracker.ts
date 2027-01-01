// Track hands on a camera stream that is already open. This never starts or
// stops a camera. The caller owns the stream and may share it with a take.
import type {RawFrame} from '../core/my-signs/template.ts'

export type HandHooks={frame:(frame:RawFrame,aspect:number)=>void,failed:()=>void}
export function trackHands(stream:MediaStream,hooks:HandHooks){
  const video=document.createElement('video')
  video.muted=true
  video.playsInline=true
  video.srcObject=stream
  void video.play().catch(()=>{})
  let worker:Worker|undefined
  let busy=0,closed=false,last=0
  function stop(){
    if(closed)return
    closed=true
    clearInterval(timer)
    worker?.terminate()
    video.srcObject=null
  }
  function fail(){
    if(closed)return
    stop()
    hooks.failed()
  }
  // About 20 frames a second. A frame is skipped while the worker is busy,
  // so results are never stale.
  const timer=setInterval(()=>{
    const now=performance.now()
    if(busy){
      if(now-busy>20000)fail()
      return
    }
    if(video.readyState<2||!video.videoWidth||now<=last)return
    busy=last=now
    const aspect=video.videoWidth/video.videoHeight
    const width=Math.min(480,video.videoWidth)
    void createImageBitmap(video,{resizeWidth:width,resizeHeight:Math.round(width/aspect)}).then(image=>{
      if(closed)return image.close()
      if(!worker){
        worker=new Worker('./hands.js')
        worker.onerror=fail
        worker.onmessage=({data})=>{
          if(closed)return
          if(data.failed||!Array.isArray(data.hands))return fail()
          busy=0
          hooks.frame({t:data.t,hands:data.hands},aspect)
        }
      }
      worker.postMessage({image,t:now},[image])
    }).catch(()=>{busy=0})
  },50)
  return stop
}
