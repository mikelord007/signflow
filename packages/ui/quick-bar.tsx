import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {Hand,Camera,Check,Copy,EyeOff,SquarePen,X} from 'lucide-react'
import {Live} from '../media/live'
import {useQuickSounds} from './quick-sounds'
import {checkOutput,Provisional,restarts} from '../core/review'

declare const API_ORIGIN:string
type Phase='opening'|'setup'|'starting'|'signing'|'finishing'|'inserting'|'review'|'error'

// Show motion across the video, not a simulated microphone level. Only a
// small, in-memory sample of the previous frame is needed. Holding still is
// valid signing, so detect stalled video separately using decoded frames.
function Motion({stream,live,video}:{stream?:MediaStream,live?:Live,video:React.RefObject<HTMLVideoElement>}){
  const hand=useRef<HTMLSpanElement>(null)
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
    let frames=-1,last=performance.now(),amount=0
    const timer=setInterval(()=>{
      const n=el.getVideoPlaybackQuality?.().totalVideoFrames
      if(n!==frames){frames=n;last=performance.now()}
      if(n!==undefined&&performance.now()-last>8000){
        clearInterval(timer)
        live.stalled(stream)
        return
      }
      if(!ctx||!hand.current||el.readyState<2)return
      ctx.drawImage(el,0,0,count,12)
      const data=ctx.getImageData(0,0,count,12).data
      if(previous){
        // Use the fraction of the image that changed, ignoring small
        // brightness variations. This is feedback, never a signing gate.
        let moved=0
        for(let i=1;i<data.length;i+=4)if(Math.abs(previous[i]-data[i])>12)moved++
        // Fast attack and gentle decay keep short movements visible even
        // when the preview is hidden or the compositor misses a frame.
        amount=Math.max(amount*.62,Math.min(1,moved/(count*12*.18)))
        if(amount<.025)amount=0
        hand.current.style.setProperty('--movement',String(amount))
      }
      previous=data
    },110)
    return ()=>{clearInterval(timer);el.srcObject=null}
  },[stream,live])
  return <span className="quickHand" ref={hand} aria-hidden="true">
    <Hand size={18} strokeWidth={2.1}/>
    <svg className="quickMarks" viewBox="0 0 28 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round">
      <path d="M4 4Q1 7 2 11M24 13Q25 17 21 21"/>
    </svg>
  </span>
}

async function localIssue(){
  try{
    const response=await fetch('app://signflow/api/local/status',{method:'POST',redirect:'error',
      cache:'no-store',signal:AbortSignal.timeout(4000)})
    if(response.ok){
      const info=await response.json()
      if(info.remaining===0)return 'You’ve reached your live signing limit.'
      if(info.retryAt>Date.now())return info.waiting==='rate'?
        'Update your local SignFlow service or try again later.':'Another signing session is still active.'
      if(info.expires>Date.now())return ''
    }
  }catch{ /* Never display a raw response or exception. */ }
  return 'Quit SignFlow from the tray and reopen it from Start to renew your session.'
}

const animateBar=()=>!document.hidden&&matchMedia('(prefers-reduced-motion: no-preference)').matches

// Bound the visual handoff even if a hidden window stops painting. Capture
// and cancellation never wait for an animation frame.
function retreat(node:HTMLElement|null,done:()=>void,collapse?:'preview'|'note'){
  if(!node||!animateBar()){done();return}
  const animation=node.animate(collapse?[
    {clipPath:'inset(0 round 17px)',opacity:1},
    collapse==='preview'?{clipPath:'inset(calc(100% - 36px) 0 0 round 17px)',opacity:1}:
      {clipPath:'inset(99% 9% 0 round 17px)',opacity:0}
  ]:[
    {transform:'translateY(0) scale(1)',opacity:1},
    {transform:'translateY(9px) scale(.85)',opacity:0}
  ],{duration:140,easing:'cubic-bezier(.45,0,.7,.45)',fill:'forwards'})
  const timer=window.setTimeout(done,140)
  return ()=>{window.clearTimeout(timer);animation.cancel()}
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
  const video=useRef<HTMLVideoElement>(null)
  const [preview,setPreview]=useState<'once'|'always'|'off'>('off')
  const [previewError,setPreviewError]=useState(false)
  const seen=useRef(false)
  const hiding=useRef(false)
  const previewCard=useRef<HTMLDivElement>(null)
  const [hiddenNote,setHiddenNote]=useState(false)
  const [copied,setCopied]=useState(false)
  const [copying,setCopying]=useState(false)
  const [dismissSeconds,setDismissSeconds]=useState(5)
  const idle=useRef<number>()
  const hovered=useRef(false)
  const root=useRef<HTMLElement>(null)
  const take=useRef<Live>()
  // One window per shortcut. Synchronous guards also cover two activations
  // in a single React render, cancellation during setup and late finals.
  const closed=useRef(false)
  const started=useRef(false)
  const confirmed=useRef(false)
  const commit=useRef<'ready'|'writing'|'recovering'|'failed'>('ready')
  const expanded=phase==='setup'||phase==='review'||phase==='error'
  const capturing=!!stream&&(phase==='starting'||phase==='signing')
  const visible=capturing&&preview!=='off'
  const hint=capturing&&(preview==='once'||hiddenNote)
  const height=44+(visible||hint?6:0)+(visible?120:0)+(hint&&preview!=='always'?36:0)
  useLayoutEffect(()=>{
    const node=root.current
    if(!node||!expanded){
      if(phase!=='opening'&&phase!=='inserting')void bar.resize(164,height).catch(()=>{})
      return
    }
    const resize=()=>{void bar.resize(356,Math.min(358,node.offsetHeight+4)).catch(()=>{})}
    const observer=new ResizeObserver(resize)
    observer.observe(node)
    resize()
    return ()=>observer.disconnect()
  },[expanded,phase,height])

  // The motion indicator already decodes this stream. Consume the one-time
  // preview only when Chromium submits a real frame for presentation.
  useEffect(()=>{
    const el=video.current
    if(!visible||preview!=='once'||seen.current||!el)return
    let active=true
    const frame=el.requestVideoFrameCallback(()=>{
      if(!active||seen.current||closed.current||document.hidden||el.srcObject!==stream||!stream?.active)return
      seen.current=true
      void bar.preview('seen').catch(()=>false).then(ok=>{
        if(active&&!hiding.current&&!ok)setPreviewError(true)
      })
    })
    return ()=>{active=false;el.cancelVideoFrameCallback(frame)}
  },[visible,preview,stream])

  function hidePreview(){
    if(hiding.current||closed.current)return
    hiding.current=true
    seen.current=true
    setPreviewError(false)
    setHiddenNote(true)
    const saved=bar.preview('hide').catch(()=>false)
    let reset:(()=>void)|undefined
    reset=retreat(previewCard.current,()=>{
      reset?.()
      if(closed.current)return
      setPreview('off')
      void saved.then(ok=>{if(!closed.current&&!ok)setPreviewError(true)})
    },'preview')
  }
  useEffect(()=>{
    if(!hiddenNote||visible||!capturing||!dismissSeconds)return
    let reset:(()=>void)|undefined
    const timer=window.setTimeout(()=>{
      reset=retreat(previewCard.current,()=>setHiddenNote(false),'note')
    },dismissSeconds*1000)
    return ()=>{window.clearTimeout(timer);reset?.()}
  },[hiddenNote,visible,capturing,dismissSeconds])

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

  // Hide only an ordinary no-destination prompt. A warning, an early
  // final or an unverified write always needs explicit review.
  const parkable=phase==='review'&&dismissSeconds>0&&!target&&!message&&hasText&&
    hotkey==='ready'&&!recovery.checking&&confirmed.current&&commit.current==='ready'
  useEffect(()=>{
    const card=root.current
    if(!card||!dismissSeconds||copying||!(phase==='error'||parkable))return
    let sent=false
    let restore:(()=>void)|undefined
    const reset=()=>{
      window.clearTimeout(idle.current)
      if(sent||closed.current)return
      restore?.()
      idle.current=window.setTimeout(()=>{
        if(closed.current||current.current!==phase||document.hidden||commit.current!=='ready'||
          card.matches(':focus-within')||hovered.current&&card.matches(':hover'))return
        if(phase==='error')return cancel()
        if(!latest.current.trim())return
        // Keep the draft and shortcut alive. Undo the fade if the shell
        // cannot park the window or the destination key interrupts it.
        restore=retreat(card,()=>{
          if(closed.current||commit.current!=='ready')return
          sent=true
          void bar.dismiss().catch(()=>false).then(ok=>{
            restore?.()
            if(!ok&&!closed.current)setDismissSeconds(0)
          })
        })
      },dismissSeconds*1000)
    }
    reset()
    const events=['pointerenter','pointerleave','pointerdown','focusin','focusout','keydown','input']
    events.forEach(event=>card.addEventListener(event,reset))
    return ()=>{
      window.clearTimeout(idle.current)
      restore?.()
      events.forEach(event=>card.removeEventListener(event,reset))
    }
  },[phase,parkable,dismissSeconds,copying])

  function stop(){
    window.clearTimeout(idle.current)
    closeSound()
    closed.current=true
    take.current?.cancel()
    take.current=undefined
  }
  function close(action:()=>void){
    stop()
    if(root.current)root.current.style.pointerEvents='none'
    retreat(root.current?.parentElement??null,action)
  }
  function cancel(){
    if(closed.current||commit.current==='writing')return
    // An in-flight recovery needs the shell's abort immediately.
    if(commit.current==='recovering'){stop();bar.close();return}
    close(bar.close)
  }
  function editor(){
    if(!closed.current)close(bar.editor)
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
      window.clearTimeout(idle.current)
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
    if(ok){close(bar.close);return}
    commit.current='failed'
    setRecovery({checking:false})
    setTarget('')
    setMessage('SignFlow couldn’t verify the insertion. Check the field first to avoid inserting twice.')
    setText(value)
    setPhase('review')
  }
  function start(){
    // Live normally reports setup failures through its hooks. Also handle a
    // rejected startup promise without exposing exception or session data.
    void begin().catch(()=>{
      if(closed.current||current.current!=='starting')return
      const active=take.current
      failed('Live signing couldn’t start. Reopen the bar to try again.')
      active?.cancel()
    })
  }
  async function begin(){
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
      final:async(value,id,_segments,_turns,notice)=>{
        if(closed.current||take.current!==live)return
        take.current=undefined
        const rows=review.finish('quick',value,id,elapsed())
        const flagged=!!notice||checkOutput(value,duration)||restarts(rows).length||rows.some(row=>row.earlier)
        // Field discovery runs alongside camera setup. Only its original
        // snapshot can authorize insertion, even if the final arrived first.
        setPhase('finishing')
        const label=await destination.current
        if(closed.current)return
        // A time limit or early provider final is never a requested insert.
        if(label&&confirmed.current&&!flagged)return void insert(value)
        setText(value)
        setMessage(notice||(flagged?'Check the wording before inserting.':confirmed.current?'':'Your camera stopped. Review the text before inserting.'))
        setPhase('review')
      },
      failed:reason=>{if(take.current===live)failed(reason)}
    })
    take.current=live
    const credential=bar.localLive?'local':code.trim()
    setCode('')
    await live.start(bar.localLive?'app://signflow':API_ORIGIN,credential,undefined,bar.localLive)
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
    void bar.ready().then(({label,autoStart,dismissSeconds=5,preview='once'})=>{
      if(closed.current)return
      // Standby windows can wait offscreen for hours. Open only on activation.
      if(animateBar())root.current?.animate([
        {clipPath:'inset(15px 75px round 40px)'},
        {clipPath:'inset(4px 55px round 40px)',offset:.26},
        {clipPath:'inset(-2px round 40px)'}
      ],{duration:230,easing:'cubic-bezier(.22,.76,.23,1)'})
      setPreview(preview)
      setDismissSeconds(dismissSeconds)
      setTarget(label)
      if(!bar.localLive&&!API_ORIGIN)return failed('To set up live signing, open the editor and choose Settings & privacy.')
      if(!autoStart)return failed('The shortcut won’t start your camera. You can turn it on in Settings & privacy.')
      destination.current=bar.destination().catch(()=>'')
      void destination.current.then(value=>{if(!closed.current)setTarget(value)})
      if(bar.localLive)start()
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
    window.clearTimeout(idle.current)
    setCopying(true)
    try{await navigator.clipboard.writeText(text);setCopied(true)}
    catch{setMessage('Select your translation and press Ctrl+C to copy.')}
    finally{setCopying(false)}
  }
  const action=target?'Finish and insert':'Finish'
  const waiting=phase==='starting'||phase==='opening'
  const processing=phase==='finishing'||phase==='inserting'
  const status=phase==='signing'?'Sign now':phase==='finishing'?'Translating…':
    phase==='inserting'?'Inserting…':message==='Waiting for camera permission'?'Camera…':'Loading…'
  const description=waiting?status+' Wait for “Sign now”.':
    phase==='signing'&&target?status+' · '+target:status
  const cross=<button type="button" className="quickCancel" disabled={phase==='inserting'} onClick={cancel}
    aria-label="Cancel" title="Cancel (Esc)"><X/></button>
  // A stationary pointer left on Finish can be over the expanded card.
  // Pause only after the user moves over or interacts with the card itself.
  return <><main data-phase={phase} className={'quickBar '+(expanded?'quickDetail':'quickPill')} ref={root} aria-label="SignFlow"
    onPointerMove={e=>{if(expanded&&(e.movementX||e.movementY))hovered.current=true}}
    onPointerDown={()=>{hovered.current=expanded}} onPointerLeave={()=>{hovered.current=false}}>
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
      <button className="quickPrimary" disabled={!code.trim()} onClick={start}>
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
        {parkable&&<p>After this prompt hides, you have up to 2 minutes to insert your text.</p>}
        <div className="quickActions">
          <button disabled={!hasText||recovery.checking||copying} onClick={copy}>{copied?<Check/>:<Copy/>}{copied?'Copied':'Copy text'}</button>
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
        <span key={status} className="quickLabel">{status}</span>
        <Motion stream={stream} live={take.current} video={video}/>
      </span>
      <button className="quickFinish" disabled={phase!=='signing'} title={action} aria-label={action} onClick={finish}>
        <Check/>
      </button>
    </>}
  </main>
  {!expanded&&<div ref={previewCard} className={visible?'quickPreview':hint?'quickPreviewNote':'quickSensor'}>
    <video autoPlay muted playsInline ref={video} aria-hidden="true"/>
    {visible&&<button type="button" className="quickHide" aria-label="Hide camera preview"
      title="Hide camera preview" onClick={hidePreview}><EyeOff/>Hide</button>}
    {hint&&<p role="note" key={hiddenNote?'hidden':'once'} className={preview==='always'?'quickOverlay':''}>{previewError?'Couldn’t save this preference. Check Settings.':
      hiddenNote?'Preview hidden. Turn it back on in Settings.':'Off next time. Turn it back on in Settings.'}</p>}
  </div>}</>
}
