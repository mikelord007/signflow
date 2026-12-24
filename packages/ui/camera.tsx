import {useRef,useEffect,useState} from 'react'
import {Camera, Square, FlipHorizontal} from 'lucide-react'
import {Live} from '../media/live'
import {PhoneWriter} from './phone'
import {KeepTake,type ReviewController} from './review'
import {framing} from '../core/writing'
import type {FormCapture} from './form'
declare const API_ORIGIN:string
export const enabled=!!API_ORIGIN
type Props=FormCapture & {
  review?:ReviewController,piece?:{a:number,b:number,revision:number},
  mobileToken?:string,onDelta?:(s:string)=>void,onStatus?:(s:string)=>void,finishRequested?:boolean
}
function release(s?:MediaStream){s?.getTracks().forEach(t=>t.stop())}
export function CameraPanel({busy,setBusy,onText,replacing,abort,help,review,piece,mobileToken,onDelta,onStatus,finishRequested}:Props){
  const video=useRef<HTMLVideoElement>(null)
  const live=useRef<Live>()
  const local=useRef<MediaStream>()
  const sequence=useRef(0)
  const [status,setStatus]=useState('Camera off')
  const [interim,setInterim]=useState('')
  const [code,setCode]=useState('')
  const [mirror,setMirror]=useState(true)
  const [stable,setStable]=useState(false)
  const [stream,setStream]=useState<MediaStream|null>(null)
  const [checking,check]=useState(false)
  const [cue,guide]=useState('')
  const credential=mobileToken||code.trim()
  const blocked=review?.blocked&&!review.replacing
  function end(message:string){
    sequence.current++
    release(local.current)
    local.current=undefined
    check(false)
    live.current?.cancel()
    live.current=undefined
    setStream(null)
    setStatus('Camera off · '+message)
    setInterim('')
    setBusy(false)
  }
  function fail(message:string){review?.cancel();end(message)}
  function cancel(){fail('Canceled');abort()}
  useEffect(()=>{
    const hide=()=>{if(document.hidden&&(live.current||local.current))cancel()}
    document.addEventListener('visibilitychange',hide)
    return ()=>{sequence.current++;release(local.current);live.current?.cancel();review?.cancel();document.removeEventListener('visibilitychange',hide)}
  },[])
  useEffect(()=>{onStatus?.(status)},[status])
  useEffect(()=>{if(finishRequested)live.current?.stop()},[finishRequested])
  useEffect(()=>{if(video.current)video.current.srcObject=stream},[stream])
  useEffect(()=>{
    if(!checking||!stream)return
    const canvas=document.createElement('canvas')
    canvas.width=32;canvas.height=24
    const ctx=canvas.getContext('2d',{willReadFrequently:true})
    let last:number[]|undefined
    const timer=setInterval(()=>{
      if(!ctx||!video.current||video.current.readyState<2)return
      try{
        ctx.drawImage(video.current,0,0,32,24)
        const rgba=ctx.getImageData(0,0,32,24).data
        const gray=[]
        for(let i=0;i<rgba.length;i+=4)gray.push((rgba[i]+2*rgba[i+1]+rgba[i+2])/4)
        guide(framing(gray,32,last));last=gray
      }catch{clearInterval(timer)}
    },500)
    return ()=>clearInterval(timer)
  },[checking,stream])
  async function preview(){
    const id=++sequence.current
    check(true);guide('');setStatus('Local only · waiting for permission')
    try{
      const s=await navigator.mediaDevices.getUserMedia({audio:false,video:{width:640,height:480,frameRate:30}})
      if(id!==sequence.current||document.hidden){release(s);if(id===sequence.current)end('Preview closed');return}
      local.current=s;setStream(s);setStatus('Local only · move your hands naturally')
    }catch{if(id===sequence.current)end('Preview unavailable. Check camera access.')}
  }
  function start(){
    if(live.current||!credential||blocked)return
    const camera=local.current
    local.current=undefined;check(false)
    setBusy(true)
    let input:MediaStream|undefined
    const take=new Live({
      status:s=>{
        if(s.startsWith('Signing'))review?.begin(input)
        if(s.includes('finalizing'))review?.stop()
        setStatus(s)
      },
      preview:s=>{if(s)input=s;setStream(s)},
      delta:(s,id)=>{review?.delta(s,id);setInterim(s);onDelta?.(s)},
      final:(s,id,segments)=>{
        const value=review?review.finish(s,id,segments,piece):s
        end('Translation ready')
        if(value)onText(value)
      },failed:fail})
    live.current=take
    void take.start(API_ORIGIN,credential,camera)
  }
  return <div className="capture">
    <b>Live camera → IRIS</b>
    <p>With everyone’s permission, start a take to share camera video with Sign-Speak for translation. No microphone. Their terms allow training. Keep your face, hands and torso visible.</p>
    {!busy&&!mobileToken&&<input type="password" autoComplete="off" aria-label="SignFlow access code" placeholder="SignFlow access code" value={code} onChange={e=>setCode(e.target.value)}/>}
    {!mobileToken&&<PhoneWriter code={checking||blocked?'':code} busy={busy} setBusy={setBusy}
      abort={()=>{review?.cancel();abort()}} onBegin={()=>review?.begin()} onDelta={s=>review?.delta(s,'phone')}
      onText={s=>{const value=review?review.finish(s,'phone',[],piece):s;if(value)onText(value)}}/>}
    <div className="localCamera">
    {review&&<KeepTake review={review} disabled={busy}/>}
    {stream&&<div className="frame"><video autoPlay muted playsInline ref={video} style={{transform:mirror?'scaleX(-1)':'none'}}/></div>}
    <div className="cameraState">
    <p role="status">{status}</p>
    {checking&&<p>{cue||'Keep your face, hands and upper body in view.'}</p>}
    {interim&&!stable&&<p className="latest">Provisional · {interim.slice(-180)}</p>}
    <div className="row">
      {busy?<><button className="primary" disabled={!status.startsWith('Signing')} onClick={()=>live.current?.stop()}><Square/>Finish</button><button onClick={cancel}>Cancel</button></>:
        <><button className="primary" disabled={!credential||blocked||checking&&!stream} onClick={start}><Camera/>{replacing||review?.replacing?'Sign replacement':'Start take'}</button>
        {checking?<button onClick={()=>end('Preview closed')}>Close preview</button>:<button disabled={blocked} onClick={preview}>Check framing locally</button>}</>}
      <button onClick={()=>setMirror(!mirror)} aria-pressed={mirror}><FlipHorizontal/>Mirror</button>
      <label><input type="checkbox" checked={stable} onChange={()=>setStable(!stable)}/>Final only</label>
    </div></div>
    {help&&!busy&&<button className="link" onClick={help}>Camera permission help</button>}
    </div>
  </div>
}
