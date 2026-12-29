import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {Camera,Check,Copy,SquarePen,X} from 'lucide-react'
import {Live} from '../media/live'
import {useQuickSounds} from './quick-sounds'
import {checkOutput,Provisional,restarts} from '../core/review'

declare const API_ORIGIN:string
type Phase='opening'|'setup'|'starting'|'signing'|'finishing'|'inserting'|'review'|'error'

// Show motion across the video, not a simulated microphone level. Only a
// small, in-memory sample of the previous frame is needed. Holding still is
// valid signing, so detect stalled video separately using decoded frames.
function Motion({stream,live}:{stream?:MediaStream,live?:Live}){
  const video=useRef<HTMLVideoElement>(null)
  const wave=useRef<HTMLSpanElement>(null)
  const count=11
  useEffect(()=>{
    const el=video.current
    if(!el||!stream||!live)return
    el.srcObject=stream
    // Chromium can defer autoplay for an invisible video. Start the muted
    // motion sampler explicitly, including on the first shortcut.
    void el.play().catch(()=>{if(el.srcObject===stream)live.stalled(stream)})
    const canvas=document.createElement('canvas')
    canvas.width=count
    canvas.height=12
    const ctx=canvas.getContext('2d',{willReadFrequently:true})
    let previous:Uint8ClampedArray|undefined
    let frames=-1,last=performance.now()
    const timer=setInterval(()=>{
      const n=el.getVideoPlaybackQuality?.().totalVideoFrames
      if(n!==frames){frames=n;last=performance.now()}
      if(n!==undefined&&performance.now()-last>8000){
        clearInterval(timer)
        live.stalled(stream)
        return
      }
      if(!ctx||!wave.current||el.readyState<2)return
      ctx.drawImage(el,0,0,count,12)
      const data=ctx.getImageData(0,0,count,12).data
      for(let x=0;previous&&x<count;x++){
        let change=0
        for(let i=x*4+1;i<data.length;i+=4*count)change+=Math.abs(previous[i]-data[i])
        const bar=wave.current.children[count-1-x] as HTMLElement
        const baseline=4+Math.round((5-Math.abs(x-5))*.7)
        bar.style.height=Math.min(15,baseline+Math.round(change/11))+'px'
      }
      previous=data
    },110)
    return ()=>{clearInterval(timer);el.srcObject=null}
  },[stream,live])
  return <>
    <video autoPlay muted playsInline ref={video} aria-hidden="true"/>
    <span className="quickWave" ref={wave} aria-hidden="true">
      {Array.from({length:count},(_,i)=><i key={i}/>)}
    </span>
  </>
}

// Show elapsed time, never a predicted wait. A queue position is available
// only when Sign-Speak supplies it and may change during the same session.
function WaitTime(){
  const [seconds,setSeconds]=useState(0)
  useEffect(()=>{
    const start=performance.now()
    const timer=setInterval(()=>setSeconds(Math.floor((performance.now()-start)/1000)),1000)
    return ()=>clearInterval(timer)
  },[])
  return <span aria-hidden="true" className="quickWait">Wait · {seconds}s</span>
}

function stage(status:string){
  if(status.startsWith('Waiting in queue')){
    const position=/^Waiting in queue (\d{1,5})$/.exec(status)?.[1]
    return position?'Queue #'+position:'In queue'
  }
  if(status==='Waiting for camera permission')return 'Camera…'
  if(status==='Starting live signing')return 'Session…'
  if(status==='Preparing video')return 'Video setup…'
  if(status==='Connecting to Sign-Speak')return 'Sign-Speak…'
  return 'Starting…'
}

async function localIssue(){
  try{
    const response=await fetch('app://signflow/api/local/status',{method:'POST',redirect:'error',
      cache:'no-store',signal:AbortSignal.timeout(4000)})
    if(response.ok){
      const info=await response.json()
      if(info.remaining===0)return 'You’ve reached your live signing limit.'
      if(info.retryAt>Date.now())return info.waiting==='busy'?'Another signing session is still active.':
        'Try again in '+Math.ceil((info.retryAt-Date.now())/1000)+' seconds.'
      if(info.expires>Date.now())return ''
    }
  }catch{ /* Never display a raw response or exception. */ }
  return 'Quit SignFlow from the tray and reopen it from Start to renew your session.'
}

export function QuickBar(){
  const bar=window.quickBar!
  const [phase,renderPhase]=useState<Phase>('opening')
  const closeSound=useQuickSounds(phase)
  // Shortcut events arrive outside React and can repeat before the next paint.
  const current=useRef<Phase>('opening')
  function setPhase(next:Phase){
    current.current=next
    renderPhase(next)
  }
  const [target,setTarget]=useState('')
  const [code,setCode]=useState('')
  const [message,setMessage]=useState('')
  const [text,renderText]=useState('')
  const latest=useRef('')
  function setText(value:string){
    latest.current=value
    renderText(value)
  }
  const destination=useRef(Promise.resolve(''))
  const [hotkey,setHotkey]=useState<'loading'|'ready'|'unavailable'>('loading')
  const [recovery,setRecovery]=useState({checking:false})
  const [stream,setStream]=useState<MediaStream>()
  const [copied,setCopied]=useState(false)
  const root=useRef<HTMLElement>(null)
  const take=useRef<Live>()
  // One window per shortcut. Synchronous guards also cover two activations
  // in a single React render, cancellation during setup and late finals.
  const closed=useRef(false)
  const started=useRef(false)
  const confirmed=useRef(false)
  const commit=useRef<'ready'|'writing'|'recovering'|'failed'>('ready')
  const expanded=phase==='setup'||phase==='review'||phase==='error'
  useLayoutEffect(()=>{
    const node=root.current
    if(!node||!expanded){
      if(phase!=='opening'&&phase!=='inserting')void bar.resize(164,44).catch(()=>{})
      return
    }
    const resize=()=>{void bar.resize(356,Math.min(358,node.offsetHeight+4)).catch(()=>{})}
    const observer=new ResizeObserver(resize)
    observer.observe(node)
    resize()
    return ()=>observer.disconnect()
  },[expanded,phase])

  // The expanded card must be visible before the shell grants the temporary
  // shortcut. A failed attempt needs a fresh keypress, never a timed retry.
  const hasText=!!text.trim()
  useEffect(()=>{
    if(phase!=='review'||recovery.checking||closed.current)return
    let active=true
    setHotkey('loading')
    void bar.pending(hasText).catch(()=>false).then(ok=>{
      if(active&&!closed.current)setHotkey(ok?'ready':'unavailable')
    })
    return ()=>{active=false}
  },[phase,recovery,hasText])

  function stop(){
    closeSound()
    closed.current=true
    take.current?.cancel()
    take.current=undefined
  }
  function cancel(){
    if(closed.current||commit.current==='writing')return
    stop()
    bar.close()
  }
  function editor(){
    if(closed.current)return
    stop()
    bar.editor()
  }
  function failed(reason:string){
    if(closed.current)return
    take.current=undefined
    setStream(undefined)
    setMessage(reason)
    setPhase('error')
  }
  async function insert(value:string,recover=false){
    if(closed.current||commit.current==='writing'||commit.current==='recovering')return
    if(recover){
      if(current.current!=='review')return
      // A key event may already be in flight as the last character is erased.
      // Consume the shell's one-shot grant with an invalid, unwritable value.
      if(!value.trim()){void bar.recover('').catch(()=>{});return}
      commit.current='recovering'
      setRecovery({checking:true})
    }else{
      if(commit.current!=='ready'||!value.trim())return
      commit.current='writing'
      setPhase('inserting')
    }
    let ok=false
    try{ok=await (recover?bar.recover(value):bar.insert(value))}catch{ /* No automatic retry. */ }
    if(closed.current)return
    if(ok){stop();bar.close();return}
    commit.current='failed'
    setRecovery({checking:false})
    setTarget('')
    setMessage('SignFlow couldn’t verify the insertion. Check the field first to avoid inserting twice.')
    setText(value)
    setPhase('review')
  }
  async function start(){
    if(started.current||closed.current)return
    started.current=true
    setPhase('starting')
    if(bar.localLive){
      const issue=await localIssue()
      if(issue)return failed(issue)
    }
    if(closed.current)return
    if(document.hidden)return cancel()
    const review=new Provisional()
    let began=0,duration:number|undefined
    const elapsed=()=>(performance.now()-began)/1000
    const live=new Live({
      status:s=>{
        if(closed.current||take.current!==live)return
        if(s.startsWith('Signing')){
          began=performance.now()
          setPhase('signing')
        }else if(s.includes('finalizing')){
          duration=elapsed()
          setPhase('finishing')
        }else setMessage(s)
      },
      preview:s=>{if(!closed.current)setStream(s||undefined)},
      delta:(value,id)=>review.delta(value,id,elapsed()),
      final:async(value,id)=>{
        if(closed.current||take.current!==live)return
        take.current=undefined
        const rows=review.finish('quick',value,id,elapsed())
        const flagged=checkOutput(value,duration)||restarts(rows).length||rows.some(row=>row.earlier)
        // Field discovery runs alongside camera setup. Only its original
        // snapshot can authorize insertion, even if the final arrived first.
        setPhase('finishing')
        const label=await destination.current
        if(closed.current)return
        // A time limit or early provider final is never a requested insert.
        if(label&&confirmed.current&&!flagged)return void insert(value)
        setText(value)
        setMessage(flagged?'Check the wording before inserting.':confirmed.current?'':'Your camera stopped. Review the text before inserting.')
        setPhase('review')
      },
      failed:reason=>{if(take.current===live)failed(reason)}
    })
    take.current=live
    void live.start(bar.localLive?'app://signflow':API_ORIGIN,bar.localLive?'local':code.trim(),undefined,bar.localLive)
    setCode('')
  }
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape')cancel()}
    const hide=()=>{if(document.hidden&&current.current!=='opening'&&current.current!=='review'&&commit.current==='ready')cancel()}
    const off=bar.onCancel(cancel)
    const offDestination=bar.onDestination(()=>{void insert(latest.current,true)})
    const offRepeat=bar.onRepeat(()=>{
      if(current.current==='signing')finish()
      else if(current.current!=='finishing'&&current.current!=='inserting'&&current.current!=='review')cancel()
    })
    window.addEventListener('keydown',key)
    document.addEventListener('visibilitychange',hide)
    void bar.ready().then(({label,autoStart})=>{
      if(closed.current)return
      setTarget(label)
      if(!bar.localLive&&!API_ORIGIN)return failed('Live signing isn’t connected. Open the editor to type your reply.')
      if(!autoStart)return failed('The shortcut won’t start your camera. You can turn it on in Settings & privacy.')
      destination.current=bar.destination().catch(()=>'')
      void destination.current.then(value=>{if(!closed.current)setTarget(value)})
      if(bar.localLive)void start()
      else setPhase('setup')
    }).catch(()=>failed('Couldn’t connect to SignFlow. Reopen the bar to try again.'))
    return ()=>{
      off()
      offRepeat()
      offDestination()
      window.removeEventListener('keydown',key)
      document.removeEventListener('visibilitychange',hide)
      stop()
    }
  },[])

  function finish(){
    if(current.current!=='signing'||confirmed.current||closed.current||!take.current)return
    confirmed.current=true
    setPhase('finishing')
    take.current.stop()
  }
  async function copy(){
    try{await navigator.clipboard.writeText(text);setCopied(true)}
    catch{setMessage('Select your translation and press Ctrl+C to copy.')}
  }
  const action=target?'Finish and insert':'Finish'
  const waiting=phase==='starting'||phase==='opening'
  const processing=phase==='finishing'||phase==='inserting'
  const status=phase==='signing'?'Sign now':phase==='finishing'?'Translating…':
    phase==='inserting'?'Inserting…':stage(message)
  const description=waiting?(message||status)+'. Wait for “Sign now”.':
    phase==='signing'&&target?status+' · '+target:status
  const cross=<button type="button" className="quickCancel" disabled={phase==='inserting'} onClick={cancel}
    aria-label="Cancel" title="Cancel (Esc)"><X/></button>
  return <main data-phase={phase} className={'quickBar '+(expanded?'quickDetail':'quickPill')} ref={root} aria-label="SignFlow">
    {expanded?<><div className="quickHead">
      <strong>{phase==='setup'?'Sign with your camera':phase==='review'?'Your translation':'SignFlow'}</strong>
      {phase==='setup'&&<button className="quickEditor" aria-label="Open editor" title="Open editor" onClick={editor}><SquarePen/></button>}
      {cross}
    </div>
    {phase==='setup'?<>
      {target&&<p className="quickTarget">Insert into {target.replace(' - text field','').replace(' - replace ',' · Replace ')}</p>}
      <p>Sign-Speak receives video only and may use it for training. Even canceled sessions can use credits.</p>
      <input type="password" aria-label="SignFlow access code" autoComplete="off" placeholder="SignFlow access code"
          value={code} onChange={e=>setCode(e.target.value)}/>
      <button className="quickPrimary" disabled={!code.trim()} onClick={()=>void start()}>
        <Camera/>Sign with code</button>
    </>:<>
      {message&&<p role="status">{message}</p>}
      {phase==='review'?<>
        <textarea aria-label="Translation" rows={3} value={text} readOnly={recovery.checking} onChange={e=>{setText(e.target.value);setCopied(false)}}/>
        <p className="quickTarget" role="status">
          {recovery.checking?'Checking the selected text box…':!hasText?'Enter text to insert.':
            hotkey==='unavailable'?'Alt + Shift + Z is unavailable. Choose Copy text and paste it yourself.':
            hotkey==='loading'?'Preparing shortcut…':<>
              {!target&&commit.current!=='failed'&&'You forgot to select the input box. '}
              Click a text box, then press <b>Alt + Shift + Z</b> to insert your text.
            </>}
        </p>
        <div className="quickActions">
          <button disabled={!hasText||recovery.checking} onClick={copy}>{copied?<Check/>:<Copy/>}{copied?'Copied':'Copy text'}</button>
          {target&&commit.current==='ready'&&<button className="quickPrimary" disabled={!text.trim()} onClick={()=>void insert(text)}>
            <Check/>Insert text</button>}
        </div>
      </>:<button className="quickPrimary" onClick={editor}>Open editor</button>}
    </>}</>:<>
      {cross}
      <span role="status" aria-label={description} title={description} className={'quickState'+(phase==='signing'?' quickLive':'')}>
        {processing&&<svg className="quickSpiral" viewBox="0 0 20 20" aria-hidden="true">
          {Array.from({length:10},(_,i)=><path key={i} d="M10 1.7v3.8"
            transform={`rotate(${i*36} 10 10)`} opacity={.19+i*.09}/>)}
        </svg>}
        <span>{status}</span>
        {phase==='starting'&&<WaitTime/>}
        <Motion stream={stream} live={take.current}/>
      </span>
      <button className="quickFinish" disabled={phase!=='signing'} title={action} aria-label={action} onClick={finish}>
        <Check/>
      </button>
    </>}
  </main>
}
