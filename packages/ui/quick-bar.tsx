import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {Camera,Check,Copy,SquarePen,X} from 'lucide-react'
import {Live} from '../media/live'
import {checkOutput,Provisional,restarts} from '../core/review'

declare const API_ORIGIN:string
type Phase='opening'|'idle'|'consent'|'starting'|'signing'|'finishing'|'inserting'|'review'|'error'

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
        bar.style.height=Math.min(26,baseline+Math.round(change/11))+'px'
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
  const [phase,setPhase]=useState<Phase>('opening')
  const [target,setTarget]=useState('')
  const [consented,setConsented]=useState(false)
  const [remember,setRemember]=useState(false)
  const [code,setCode]=useState('')
  const [message,setMessage]=useState('')
  const [text,setText]=useState('')
  const [stream,setStream]=useState<MediaStream>()
  const [copied,setCopied]=useState(false)
  const root=useRef<HTMLElement>(null)
  const take=useRef<Live>()
  // One window per shortcut. Synchronous guards also cover two activations
  // in a single React render, cancellation during setup and late finals.
  const closed=useRef(false)
  const started=useRef(false)
  const confirmed=useRef(false)
  const commit=useRef<'ready'|'writing'|'failed'>('ready')
  const expanded=phase==='consent'||phase==='review'||phase==='error'
  useLayoutEffect(()=>{
    const node=root.current
    if(!node||!expanded){
      if(phase!=='opening'&&phase!=='inserting')void bar.resize(204,58).catch(()=>{})
      return
    }
    const resize=()=>{void bar.resize(356,Math.min(358,node.offsetHeight+4)).catch(()=>{})}
    const observer=new ResizeObserver(resize)
    observer.observe(node)
    resize()
    return ()=>observer.disconnect()
  },[expanded,phase])

  function stop(){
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
  async function insert(value:string){
    if(closed.current||commit.current!=='ready'||!value.trim())return
    commit.current='writing'
    setPhase('inserting')
    let ok=false
    try{ok=await bar.insert(value)}catch{ /* No automatic retry. */ }
    if(closed.current)return
    if(ok){stop();bar.close();return}
    commit.current='failed'
    setMessage('Check the original field before pasting. SignFlow couldn’t verify the insertion.')
    setText(value)
    setPhase('review')
  }
  async function start(label:string){
    if(started.current||closed.current)return
    started.current=true
    setPhase('starting')
    if(bar.localLive){
      const issue=await localIssue()
      if(issue)return failed(issue)
      if(closed.current)return
      if(phase==='consent'&&label){
        try{await bar.remember(remember)}
        catch{return failed('Couldn’t save your choice. Reopen the bar to try again.')}
      }
    }
    if(closed.current)return
    if(document.hidden)return cancel()
    const review=new Provisional()
    let began=0,duration:number|undefined
    const elapsed=()=>(performance.now()-began)/1000
    const live=new Live({
      status:s=>{
        if(closed.current)return
        if(s.startsWith('Signing')){
          began=performance.now()
          setPhase('signing')
        }else if(s.includes('finalizing')){
          duration=elapsed()
          setPhase('finishing')
        }else setMessage(s.startsWith('Waiting in queue')?'In queue':s.includes('camera')?'Camera…':'Connecting…')
      },
      preview:s=>{if(!closed.current)setStream(s||undefined)},
      delta:(value,id)=>review.delta(value,id,elapsed()),
      final:(value,id)=>{
        if(closed.current||take.current!==live)return
        take.current=undefined
        const rows=review.finish('quick',value,id,elapsed())
        const flagged=checkOutput(value,duration)||restarts(rows).length||rows.some(row=>row.earlier)
        // A time limit or early provider final is never a requested insert.
        if(label&&confirmed.current&&!flagged)return void insert(value)
        setText(value)
        setMessage(!label?'Copy your translation to paste it where you need it.':
          flagged?'Check the wording before inserting.':'Your camera stopped. Review the text before inserting.')
        setPhase('review')
      },
      failed
    })
    take.current=live
    void live.start(bar.localLive?'app://signflow':API_ORIGIN,bar.localLive?'local':code.trim())
    setCode('')
  }
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape')cancel()}
    const hide=()=>{if(document.hidden&&commit.current==='ready')cancel()}
    const off=bar.onCancel(cancel)
    window.addEventListener('keydown',key)
    document.addEventListener('visibilitychange',hide)
    void bar.ready().then(({label,autoStart,consented})=>{
      if(closed.current)return
      setTarget(label)
      if(!bar.localLive&&!API_ORIGIN)return failed('Live signing isn’t connected. Open the editor to type your reply.')
      setConsented(!!consented)
      if(label&&autoStart&&bar.localLive)void start(label)
      else setPhase('idle')
    }).catch(()=>failed('Couldn’t connect to SignFlow. Reopen the bar to try again.'))
    return ()=>{
      off()
      window.removeEventListener('keydown',key)
      document.removeEventListener('visibilitychange',hide)
      stop()
    }
  },[])

  function finish(){
    if(phase!=='signing'||confirmed.current||closed.current||!take.current)return
    confirmed.current=true
    take.current.stop()
  }
  async function copy(){
    try{await navigator.clipboard.writeText(text);setCopied(true)}
    catch{setMessage('Select your translation and press Ctrl+C to copy.')}
  }
  const action=target?'Finish and insert':'Finish'
  const status=phase==='signing'?'Signing':phase==='finishing'?'Translating…':
    phase==='inserting'?'Inserting…':message||'Starting…'
  const cross=<button type="button" className="quickCancel" disabled={phase==='inserting'} onClick={cancel}
    aria-label="Cancel" title="Cancel (Esc)"><X/></button>
  return <main className={'quickBar '+(expanded?'quickDetail':'quickPill')} ref={root} aria-label="SignFlow">
    {phase==='idle'?<>
      {cross}
      <button className="quickStart" onClick={()=>consented&&bar.localLive&&target?void start(target):setPhase('consent')}>
        {target?'Start signing':'Sign for copy'}<span><Camera/></span>
      </button>
    </>:expanded?<><div className="quickHead">
      <strong>{phase==='consent'?'Sign with your camera':phase==='review'?'Your translation':'SignFlow'}</strong>
      {phase==='consent'&&<button className="quickEditor" aria-label="Open editor" title="Open editor" onClick={editor}><SquarePen/></button>}
      {cross}
    </div>
    {phase==='consent'?<>
      <p className="quickTarget">{target?'Insert into '+target.replace(' - text field','').replace(' - replace ',' · Replace '):
        'Can’t insert here. You can sign and copy the text.'}</p>
      <p>Sign-Speak translates video only and may use it for training. Signing uses credits.</p>
      {bar.localLive?target&&<label><input type="checkbox" checked={remember} onChange={e=>setRemember(e.target.checked)}/>
        Start automatically on future shortcuts</label>:
        <input type="password" aria-label="SignFlow access code" autoComplete="off" placeholder="SignFlow access code"
          value={code} onChange={e=>setCode(e.target.value)}/>}
      <button className="quickPrimary" disabled={!bar.localLive&&!code.trim()} onClick={()=>void start(target)}>
        <Camera/>{target?'Start signing':'Sign for copy'}</button>
    </>:<>
      <p role="status">{message}</p>
      {phase==='review'?<>
        <textarea aria-label="Translation" rows={3} value={text} onChange={e=>{setText(e.target.value);setCopied(false)}}/>
        <div className="quickActions">
          <button disabled={!text.trim()} onClick={copy}>{copied?<Check/>:<Copy/>}{copied?'Copied':'Copy text'}</button>
          {target&&commit.current==='ready'&&<button className="quickPrimary" disabled={!text.trim()} onClick={()=>void insert(text)}>
            <Check/>Insert text</button>}
        </div>
      </>:<button className="quickPrimary" onClick={editor}>Open editor</button>}
    </>}</>:<>
      {cross}
      <span role="status" aria-label={phase==='signing'?'Signing · '+target:status} className="quickState">
        <span className={phase==='signing'?'quickHidden':''}>{status}</span>
        <Motion stream={stream} live={take.current}/>
      </span>
      <button className="quickFinish" disabled={phase!=='signing'} title={action} aria-label={action} onClick={finish}>
        <Check/>
      </button>
    </>}
  </main>
}
