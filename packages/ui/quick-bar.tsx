import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {Hand,Check,Copy,EyeOff,X} from 'lucide-react'
import {Live} from '../media/live'
import {useQuickSounds} from './quick-sounds'
import {checkOutput,Provisional,restarts} from '../core/review'
import {desktopLiveError} from './platform'

type Phase='opening'|'starting'|'signing'|'finishing'|'inserting'|'review'|'error'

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
  return 'SignFlow couldn’t connect to live signing. Check your connection and try again.'
}

const animateBar=()=>!document.hidden&&matchMedia('(prefers-reduced-motion: no-preference)').matches

// Bound the visual handoff even if a hidden window stops painting. Capture
// and cancellation never wait for an animation frame.
function retreat(node:HTMLElement|null,done:()=>void,collapse?:'preview'|'note'){
  if(!node||!animateBar()){done();return}
  const animation=node.animate(collapse?[
    {clipPath:'inset(0 round 20px)',opacity:1},
    collapse==='preview'?{clipPath:'inset(calc(100% - 36px) 0 0 round 20px)',opacity:1}:
      {clipPath:'inset(99% 9% 0 round 20px)',opacity:0}
  ]:[
    {transform:'translateY(0) scale(1)',opacity:1},
    {transform:'translateY(9px) scale(.85)',opacity:0}
  ],{duration:140,easing:'cubic-bezier(.45,0,.7,.45)',fill:'forwards'})
  const timer=window.setTimeout(done,140)
  return ()=>{window.clearTimeout(timer);animation.cancel()}
}

function Countdown({note=false}){
  return <svg className="quickCountdown" aria-hidden="true">
    <rect width="100%" height="100%" rx={note?16:20} pathLength="1"/>
  </svg>
}

// The stroke and the action share one deadline. Reset both on interaction,
// including when an intentional hover or keyboard focus ends.
function countdown(card:HTMLElement,seconds:number,expire:()=>void|(()=>void)){
  const line=card.querySelector<SVGRectElement>('.quickCountdown rect')!
  let timer:number,paint:number,hover=false
  let restore:(()=>void)|undefined
  const stop=()=>{
    window.clearTimeout(timer)
    window.clearInterval(paint)
    restore?.()
    restore=undefined
  }
  const reset=()=>{
    stop()
    line.style.strokeDashoffset='0'
    if(hover||card.matches(':focus-within'))return
    const start=performance.now(),duration=seconds*1000
    const smooth=animateBar()
    paint=window.setInterval(()=>{
      const elapsed=performance.now()-start
      const progress=(smooth?elapsed:Math.floor(elapsed/1000)*1000)/duration
      line.style.strokeDashoffset=String(Math.min(1,progress))
    },smooth?33:1000)
    timer=window.setTimeout(()=>{
      window.clearInterval(paint)
      line.style.strokeDashoffset='1'
      restore=expire()||undefined
    },duration)
  }
  // A stationary pointer left over Finish can be inside the newly expanded
  // card. Only actual movement or a press there counts as hovering.
  const enter=(e:PointerEvent)=>{
    if(!hover&&(e.type==='pointerdown'||e.movementX||e.movementY)){hover=true;reset()}
  }
  const leave=()=>{if(hover){hover=false;reset()}}
  card.addEventListener('pointermove',enter)
  card.addEventListener('pointerdown',enter)
  card.addEventListener('pointerleave',leave)
  const events=['focusin','focusout','keydown','input']
  events.forEach(event=>card.addEventListener(event,reset))
  reset()
  return ()=>{
    stop()
    card.removeEventListener('pointermove',enter)
    card.removeEventListener('pointerdown',enter)
    card.removeEventListener('pointerleave',leave)
    events.forEach(event=>card.removeEventListener(event,reset))
  }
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
  const [preview,setPreview]=useState(true)
  const [previewError,setPreviewError]=useState(false)
  const hiding=useRef(false)
  const previewCard=useRef<HTMLDivElement>(null)
  const [hiddenNote,setHiddenNote]=useState(false)
  const [copied,setCopied]=useState(false)
  const [copying,setCopying]=useState(false)
  const [dismissSeconds,setDismissSeconds]=useState(5)
  const idle=useRef<()=>void>()
  const root=useRef<HTMLElement>(null)
  const take=useRef<Live>()
  // One window per shortcut. Synchronous guards also cover two activations
  // in a single React render, cancellation during setup and late finals.
  const closed=useRef(false)
  const started=useRef(false)
  const confirmed=useRef(false)
  const commit=useRef<'ready'|'writing'|'recovering'|'failed'>('ready')
  const expanded=phase==='review'||phase==='error'
  const capturing=!!stream&&(phase==='starting'||phase==='signing')
  const visible=capturing&&preview
  const hint=capturing&&hiddenNote
  const height=visible?170:hint?86:44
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

  function hidePreview(){
    if(hiding.current||closed.current)return
    hiding.current=true
    setHiddenNote(true)
    const saved=bar.preview('hide').catch(()=>false)
    let reset:(()=>void)|undefined
    reset=retreat(previewCard.current,()=>{
      reset?.()
      if(closed.current)return
      setPreview(false)
      void saved.then(ok=>{if(!closed.current&&!ok)setPreviewError(true)})
    },'preview')
  }
  useEffect(()=>{
    const card=previewCard.current
    if(!card||!hiddenNote||visible||!capturing||!dismissSeconds)return
    return countdown(card,dismissSeconds,()=>retreat(card,()=>setHiddenNote(false),'note'))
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
  const autoDismiss=dismissSeconds>0&&!copying&&(phase==='error'||parkable)
  useEffect(()=>{
    const card=root.current
    if(!card||!autoDismiss)return
    idle.current=countdown(card,dismissSeconds,()=>{
      if(closed.current||current.current!==phase||document.hidden||commit.current!=='ready')return
      if(phase==='error')return cancel()
      if(!latest.current.trim())return
      // Keep the draft and shortcut alive. Undo the fade if the shell
      // cannot park the window or the destination key interrupts it.
      let sent=false
      const restore=retreat(card,()=>{
        if(closed.current||commit.current!=='ready')return
        sent=true
        idle.current?.()
        void bar.dismiss().catch(()=>false).then(ok=>{
          restore?.()
          if(!ok&&!closed.current)setDismissSeconds(0)
        })
      })
      return ()=>{if(!sent)restore?.()}
    })
    return ()=>{idle.current?.();idle.current=undefined}
  },[phase,autoDismiss,dismissSeconds])

  function stop(){
    idle.current?.()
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
      idle.current?.()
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
  function start(autoFrame:boolean){
    // Live normally reports setup failures through its hooks. Also handle a
    // rejected startup promise without exposing exception or session data.
    void begin(autoFrame).catch(()=>{
      if(closed.current||current.current!=='starting')return
      const active=take.current
      failed('Live signing couldn’t start. Reopen the bar to try again.')
      active?.cancel()
    })
  }
  async function begin(autoFrame:boolean){
    if(started.current||closed.current)return
    started.current=true
    setPhase('starting')
    const issue=await localIssue()
    if(issue)return failed(issue)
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
      framing:({x,y,span})=>{
        const el=video.current
        if(!el||closed.current)return
        // Mirror only the local view. Account for letterboxing inside
        // the fixed preview, with the same crop as the outgoing video.
        const ratio=(el.videoWidth||4)/(el.videoHeight||3)
        const dx=(x+span/2-.5)*Math.min(1,ratio*.75)/span
        const dy=(.5-y-span/2)*Math.min(1,4/3/ratio)/span
        el.style.transform=span===1?'':`translate(${dx*100}%,${dy*100}%) scale(${-1/span},${1/span})`
        el.dataset.zoom=(1/span).toFixed(3)
      },
      delta:(value,id)=>review.delta(value,id,elapsed()),
      final:async(value,id,_segments,_turns,notice)=>{
        if(closed.current||take.current!==live)return
        take.current=undefined
        const rows=review.finish('quick',value,id,elapsed())
        const flagged=!!notice||checkOutput(value,duration)||restarts(rows).length||rows.some(row=>row.earlier)
        // Only publish a destination once the user has finished or the
        // provider has stopped. An opening lookup can finish out of order.
        setPhase('finishing')
        const label=await destination.current
        if(closed.current)return
        // A time limit or early provider final is never a requested insert.
        if(label&&confirmed.current&&!flagged)return void insert(value)
        setTarget(label)
        setText(value)
        setMessage(notice||(flagged?'Check the wording before inserting.':confirmed.current?'':'Your camera stopped. Review the text before inserting.'))
        setPhase('review')
      },
      failed:reason=>{if(take.current===live)failed(desktopLiveError(reason))}
    })
    take.current=live
    await live.start('app://signflow','local',undefined,true,autoFrame)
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
    void bar.ready().then(({autoStart,dismissSeconds=5,preview='always',autoFrame=true})=>{
      if(closed.current)return
      // Standby windows can wait offscreen for hours. Open only on activation.
      if(animateBar())root.current?.animate([
        {clipPath:'inset(15px 75px round 40px)'},
        {clipPath:'inset(4px 55px round 40px)',offset:.26},
        {clipPath:'inset(-2px round 40px)'}
      ],{duration:230,easing:'cubic-bezier(.22,.76,.23,1)'})
      setPreview(preview==='always')
      setDismissSeconds(dismissSeconds)
      if(!bar.localLive)return failed('Live signing is off. Open Settings & privacy to check availability.')
      if(!autoStart)return failed('The shortcut won’t start your camera. You can turn it on in Settings & privacy.')
      destination.current=bar.destination().catch(()=>'')
      start(autoFrame)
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
    // Snapshot the field on the finish gesture, before stopping the camera.
    // Never fall back to the opening field if the new lookup fails.
    destination.current=bar.destination('finish').catch(()=>'')
    setPhase('finishing')
    take.current.stop()
  }
  async function copy(){
    idle.current?.()
    setCopying(true)
    try{await navigator.clipboard.writeText(text);setCopied(true)}
    catch{setMessage('Select your translation and press Ctrl+C to copy.')}
    finally{setCopying(false)}
  }
  const action='Finish and insert into the active text box'
  const waiting=phase==='starting'||phase==='opening'
  const processing=phase==='finishing'||phase==='inserting'
  const status=phase==='signing'?'Sign now':phase==='finishing'?'Translating…':
    phase==='inserting'?'Inserting…':message==='Waiting for camera permission'?'Camera…':'Loading…'
  const description=waiting?status+' Wait for “Sign now”.':
    phase==='signing'?status+'. Select a text box before finishing.':status
  const cross=<button type="button" className="quickCancel" disabled={phase==='inserting'} onClick={cancel}
    aria-label="Cancel" title="Cancel (Esc)"><X/></button>
  return <><main data-phase={phase} className={'quickBar '+(expanded?'quickDetail':'quickPill')} ref={root} aria-label="SignFlow">
    {autoDismiss&&<Countdown/>}
    {expanded?<><div className="quickHead">
      <strong>{phase==='review'?'Your translation':'SignFlow'}</strong>
      {cross}
    </div>
      {message&&<p role="status">{message}</p>}
      {phase==='review'?<>
        <textarea aria-label="Translation" rows={3} value={text} readOnly={recovery.checking} onChange={e=>{setText(e.target.value);setCopied(false)}}/>
        <p className="quickTarget" role="status">
          {target&&!recovery.checking&&<>Selected field · {target}<br/></>}
          {recovery.checking?'Checking the selected text box…':!hasText?'Enter text to insert.':
            hotkey==='unavailable'?'Alt + Shift + Z is unavailable. Choose Copy text and paste it yourself.':
            hotkey==='loading'?'Preparing shortcut…':<>
              {!target&&commit.current!=='failed'&&'SignFlow couldn’t confirm a text box. '}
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
    </>:<>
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
    {hint&&!visible&&dismissSeconds>0&&<Countdown note/>}
    {hint&&<p role="status">{previewError?'Preview hidden for now. Check Settings.':
      'Preview hidden. Turn it back on in Settings.'}</p>}
  </div>}</>
}
