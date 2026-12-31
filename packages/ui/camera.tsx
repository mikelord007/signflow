import {useRef,useEffect,useState} from 'react'
import {Camera, Square, FlipHorizontal, Video, SlidersHorizontal, VideoOff, Circle, Pause, Play, Timer} from 'lucide-react'
import {Live} from '../media/live'
import {desktopLiveError,signingStatus} from './platform'
import {PhoneWriter} from './phone'
import {KeepTake,type ReviewController} from './review'
import {framing} from '../core/writing'
import type {FormCapture} from './form'
declare const API_ORIGIN:string
const localLive=!!window.platform?.localLive
export const hosted=!!API_ORIGIN&&!localLive&&window.platform?.name!=='Windows'
export const enabled=hosted||localLive
type Props=FormCapture & {
  review?:ReviewController,piece?:{a:number,b:number,revision:number},
  onCaptureStart?:(append:boolean)=>void,onFinal?:()=>void,allowContinuation?:boolean,recordingCues?:boolean,draftRevision?:number,inhibit?:boolean,
  tour?:'camera'|'phone',mobileToken?:string,onDelta?:(s:string)=>void,onStatus?:(s:string)=>void,finishRequested?:boolean
}
function release(s?:MediaStream){s?.getTracks().forEach(t=>t.stop())}
export function CameraPanel({busy,setBusy,onText,replacing,abort,help,review,piece,tour,mobileToken,onDelta,onStatus,finishRequested,onCaptureStart,onFinal,allowContinuation,recordingCues,draftRevision,inhibit}:Props){
  const video=useRef<HTMLVideoElement>(null)
  const live=useRef<Live>()
  const local=useRef<MediaStream>()
  const sequence=useRef(0)
  const [status,setStatus]=useState('Camera off')
  const [interim,setInterim]=useState('')
  const [code,setCode]=useState('')
  const [mirror,setMirror]=useState(true)
  const [options,showOptions]=useState(false)
  const [confirm,ask]=useState(false)
  const timer=useRef<ReturnType<typeof setInterval>>()
  const [countdown,setCountdown]=useState(false)
  const [seconds,setSeconds]=useState(0)
  const pausing=useRef(false)
  const [paused,setPaused]=useState(false)
  const pausedAt=useRef<number>()
  const [stable,setStable]=useState(false)
  const [stream,setStream]=useState<MediaStream|null>(null)
  const [checking,check]=useState(false)
  const [canContinue,offerContinuation]=useState(false)
  const [cue,guide]=useState('')
  const [waiting,setWaiting]=useState('')
  const [remaining,setRemaining]=useState<number|null>()
  useEffect(()=>{
    if(!localLive||busy)return
    let request=0,failures=0
    let timer:ReturnType<typeof setTimeout>
    const refresh=async()=>{
      const current=++request
      clearTimeout(timer)
      try{
        const info=await signingStatus()
        if(current!==request)return
        failures=0
        const now=Date.now()
        setRemaining(info.remaining)
        const delay=info.retryAt-now
        const blocked=delay>0&&info.remaining!==0
        const legacy=info.waiting==='rate'
        setWaiting(!blocked?'':legacy?'Update your local SignFlow service or try again later.':
          'Another signing session is still active.')
        const recheck=legacy?delay+100:Math.min(1500,delay+100)
        const lifetime=info.expires-now
        timer=setTimeout(recheckVisible,Math.min(2147483647,lifetime,blocked?recheck:lifetime))
      }catch{
        if(current!==request)return
        setWaiting('')
        setRemaining(-1)
        // Recover after a transient timeout or wake. Only retry the free
        // status check, never start the camera or repeat a session request.
        const delay=[1000,4000,15000][failures++]
        if(delay)timer=setTimeout(recheckVisible,delay)
      }
    }
    function recheckVisible(){if(!document.hidden)void refresh()}
    function resume(){failures=0;recheckVisible()}
    void refresh()
    const events=['focus','online','pageshow','signflow:allowance']
    events.forEach(event=>window.addEventListener(event,resume))
    document.addEventListener('visibilitychange',resume)
    return ()=>{
      request++
      clearTimeout(timer)
      events.forEach(event=>window.removeEventListener(event,resume))
      document.removeEventListener('visibilitychange',resume)
    }
  },[busy])
  useEffect(()=>{
    if(!busy&&!checking)return
    window.platform?.setCapturing?.(true)
    return ()=>window.platform?.setCapturing?.(false)
  },[busy,checking])
  const locked=localLive&&(!!waiting||remaining===undefined||(remaining!==null&&remaining<=0))
  const credential=localLive?'local':mobileToken||code.trim()
  const blocked=inhibit||review?.blocked&&!review.replacing
  const dictation=allowContinuation&&!piece&&!replacing&&!review?.replacing
  const resume=paused&&dictation
  // Snapshot the committed revision after any required reading review.
  // A different draft must never silently inherit continuation mode.
  useEffect(()=>{
    if(!paused){pausedAt.current=undefined;return}
    if(review?.blocked)return
    if(pausedAt.current===undefined)pausedAt.current=draftRevision
    else if(pausedAt.current!==draftRevision)setPaused(false)
  },[paused,draftRevision,review?.blocked])
  function stopCountdown(){
    clearInterval(timer.current)
    timer.current=undefined
  }
  function end(message:string){
    stopCountdown()
    setSeconds(0)
    pausing.current=false
    sequence.current++
    release(local.current)
    local.current=undefined
    check(false)
    offerContinuation(false)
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
    const hide=()=>{if(document.hidden&&(live.current||local.current||timer.current!==undefined))cancel()}
    document.addEventListener('visibilitychange',hide)
    return ()=>{sequence.current++;stopCountdown();release(local.current);live.current?.cancel();review?.cancel();document.removeEventListener('visibilitychange',hide)}
  },[])
  useEffect(()=>{onStatus?.(status)},[status])
  useEffect(()=>{if(finishRequested)live.current?.stop()},[finishRequested])
  useEffect(()=>{
    const el=video.current
    if(!el||!stream)return
    el.srcObject=stream
    // Check decoded frames, not motion. A signer who holds still is fine.
    // The preview frame count also works when the video scrolls out of view.
    if(!el.getVideoPlaybackQuality)return
    let frames=-1,last=performance.now()
    const timer=setInterval(()=>{
      const now=performance.now(),n=el.getVideoPlaybackQuality().totalVideoFrames
      if(n!==frames){last=now;frames=n;return}
      if(now-last<8000||document.hidden)return
      clearInterval(timer)
      if(live.current)live.current.stalled(stream)
      else if(local.current===stream)end('Video stopped arriving. Check the camera and try again.')
    },1000)
    return ()=>clearInterval(timer)
  },[stream])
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
  function requestStart(){
    if(localLive){
      try{if(localStorage.getItem('signflow:camera:1')==='allowed')return start()}catch{}
      ask(true)
    }else start()
  }
  function start(){
    if(!enabled||live.current||timer.current!==undefined||!credential||blocked||locked)return
    ask(false)
    if(localLive){try{localStorage.setItem('signflow:camera:1','allowed')}catch{}}
    setBusy(true)
    if(!countdown)return openCamera()
    // Delay the device request as well as the recognition session. If a
    // local preview is already open it stays local until the countdown ends.
    let left=3
    setSeconds(left)
    const id=++sequence.current
    timer.current=setInterval(()=>{
      if(sequence.current!==id)return
      if(document.hidden)return cancel()
      setSeconds(--left)
      if(left===0){
        stopCountdown()
        openCamera()
      }
    },1000)
  }
  function openCamera(){
    onCaptureStart?.(!!resume)
    const camera=local.current
    local.current=undefined;check(false)
    let continued=false
    let input:MediaStream|undefined
    const take=new Live({
      continuation:dictation?available=>offerContinuation(available&&!pausing.current):undefined,
      nextTurn:s=>{continued=true;review?.nextTurn(s);setInterim('')},
      status:s=>{
        if(s.startsWith('Signing')&&!continued)review?.begin(input)
        if(s.includes('finalizing'))review?.stop()
        setStatus(s)
      },
      preview:s=>{if(s)input=s;setStream(s)},
      delta:(s,id)=>{review?.delta(s,id);setInterim(s);onDelta?.(s)},
      final:(s,id,segments,turns,notice)=>{
        onFinal?.()
        const value=review?review.finish(s,id,segments,piece,turns):s
        setPaused(pausing.current&&!!(value||review?.pending))
        pausedAt.current=undefined
        end(localLive&&notice?desktopLiveError(notice):notice||'Translation ready')
        if(value)onText(value)
      },failed:message=>fail(localLive?desktopLiveError(message):message)})
    live.current=take
    void take.start(localLive?'app://signflow':API_ORIGIN,credential,camera)
  }
  function pause(){
    // Sign-Speak has a stop boundary, not an indefinite transport pause.
    // Wait for a real final, then resume in a fresh turn.
    pausing.current=true
    live.current?.stop()
  }
  const signing=status.startsWith('Signing')
  const camera=stream?'Camera on':'Camera off'
  const StatusIcon=seconds?Timer:signing?Circle:resume&&!busy?Pause:stream?Video:VideoOff
  const label=seconds?camera+' · '+(checking?'Local preview · ':'')+'Starting in '+seconds:
    status.startsWith('Camera off')?status:camera+' · '+status
  return <div className="capture" data-active={busy||checking}>
    {localLive&&!busy&&locked&&remaining!==undefined&&<p role="status">
      {remaining===-1?<>Couldn’t check live signing. <button className="link"
        onClick={()=>window.dispatchEvent(new Event('signflow:allowance'))}>Check again</button></>:waiting||'You’ve reached your live signing limit. You can still preview your camera.'}
    </p>}
    {confirm&&<div className="cameraConsent" role="group" aria-label="Camera privacy">
      <strong>Sign with your camera?</strong>
      <p>SignFlow sends camera video to Sign-Speak for translation and possible training. Your microphone stays off.</p>
      <div className="row"><button className="primary" onClick={start}>Continue</button><button onClick={()=>ask(false)}>Cancel</button></div>
    </div>}
    {hosted&&!busy&&<p className="cameraPrivacy">Sign-Speak translates your video and may use it for training. No audio.</p>}
    {hosted&&!busy&&!mobileToken&&<input type="password" autoComplete="off" aria-label="SignFlow access code" placeholder="SignFlow access code" value={code} onChange={e=>setCode(e.target.value)}/>}
    {hosted&&tour!=='camera'&&!mobileToken&&<PhoneWriter code={checking||blocked?'':code} busy={busy} setBusy={setBusy}
      abort={()=>{review?.cancel();abort()}} onBegin={()=>{setPaused(false);onCaptureStart?.(false);review?.begin()}} onDelta={s=>review?.delta(s,'phone')}
      onText={s=>{const value=review?review.finish(s,'phone',[],piece):s;if(value)onText(value)}}/>}
    {tour!=='phone'&&<div className="localCamera">
    {tour==='camera'&&!stream&&!busy&&<div className="framingGuide" aria-hidden="true">
      <svg viewBox="0 0 112 82" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round">
        <path d="M5 19V6H20M92 6h15v13M107 63v13H92M20 76H5V63" stroke="#de672f"/>
        <circle cx="56" cy="28" r="13"/><path d="M32 70v-7q0-15 24-15t24 15v7M18 55l4 8 10 4m62-12-4 8-10 4"/>
        <path d="M14 48v-8m5 8V36m5 12v-9m74 9v-8m-5 8V36m-5 12v-9"/>
      </svg>
      <span>Keep your face, hands and upper body in view.</span>
    </div>}
    {stream&&<div className="frame"><video autoPlay muted playsInline ref={video} style={{transform:mirror?'scaleX(-1)':'none'}}/></div>}
    <div className="cameraState">
    {recordingCues?<p role="status">
      <StatusIcon aria-hidden size={15} fill={signing?'currentColor':'none'} style={{verticalAlign:'middle',marginRight:6}}/>{signing?status+' · Camera on':label}
      {pausing.current&&' · Pausing after this turn'}
    </p>:status!=='Camera off'&&<p role="status">{status}</p>}
    {resume&&!busy&&<p><strong>Paused.</strong> {blocked?'Review this turn before resuming.':'Resume starts a new turn and adds it to your draft.'}</p>}
    {checking&&<p>{cue||'Keep your face, hands and upper body in view.'}</p>}
    {interim&&!stable&&<p className="latest">Provisional · {interim.slice(-180)}</p>}
    {busy&&canContinue&&<p>You can start another line while this one finishes.</p>}
    {!confirm&&<div className="row cameraActions">
      {busy&&canContinue&&<button className="primary" onClick={()=>void live.current?.continueSigning()}><Camera/>Continue signing</button>}
      {seconds>0?<button className="primary" onClick={cancel}>Cancel countdown</button>:busy?<><button className="primary" disabled={!signing} onClick={()=>live.current?.stop()}><Square/>Finish</button>
        {recordingCues&&dictation&&signing&&<button onClick={pause}><Pause/>Pause</button>}
        <button onClick={cancel}>Cancel</button></>:
        <>{enabled&&<button className="primary" disabled={!credential||blocked||checking&&!stream||locked} onClick={requestStart}>{resume?<><Play/>Resume</>:<><Camera/>{replacing||review?.replacing?'Sign replacement':'Start signing'}</>}</button>}
        {resume&&<button onClick={()=>setPaused(false)}>End pause</button>}
        {checking?<button onClick={()=>end('Preview closed')}>Close preview</button>:<button className={enabled?'':'primary'} disabled={blocked} onClick={preview} title="Preview camera" aria-label="Preview camera"><Video/>Preview camera</button>}</>}
      <button className="cameraOptionsButton" aria-label="Camera options" title="Camera options" aria-expanded={options} onClick={()=>showOptions(!options)}><SlidersHorizontal/></button>
    </div>}
    {options&&!confirm&&<div className="cameraOptions">
      <div className="row">
        <button onClick={()=>setMirror(!mirror)} aria-pressed={mirror}><FlipHorizontal/>Mirror</button>
        {recordingCues&&enabled&&<label><input type="checkbox" disabled={busy} checked={countdown} onChange={e=>setCountdown(e.target.checked)}/>3-second countdown</label>}
        {enabled&&!tour&&<label><input type="checkbox" checked={stable} onChange={()=>setStable(!stable)}/>Show final text only</label>}
      </div>
      {review&&enabled&&<KeepTake review={review} disabled={busy}/>}
      <small>Camera previews stay on this device.</small>
    </div>}
    </div>
    {help&&!busy&&(options||status.includes('denied'))&&<button className="link" onClick={help}>Camera permission help</button>}
    </div>}
  </div>
}
