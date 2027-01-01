import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {Nova} from './pip'
import {GripHorizontal,Hand,Check,Copy,EyeOff,X,MousePointer2,Video,TriangleAlert,FileText} from 'lucide-react'
import {ContextReview,type SourceReview,type Scope} from './screen-context'
import {direct,replace,type Draft,type Evidence} from '../core/draft'
import {Live} from '../media/live'
import {useQuickSounds} from './quick-sounds'
import {MissingDetail} from './detail'
import {checkOutput,Provisional,restarts,sentences,type Phrase} from '../core/review'
import {suggest} from '../core/my-signs/suggest.ts'
import type {SavedSign} from '../core/my-signs/match.ts'
import {watchSigns} from './my-signs-client'
import {desktopLiveError,signingStatus,recoveryShortcut,formatShortcut,type ActionKeys,type DiveMode,type DivePlan} from './platform'

type Phase='opening'|'typing'|'starting'|'signing'|'finishing'|'inserting'|'review'|'error'|'done'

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

async function localIssue(canceled:()=>boolean){
  // A suspended renderer can resume with a stale local response. Recheck
  // readiness once before giving up, without retrying a camera or paid call.
  for(let attempt=0;attempt<2&&!canceled();attempt++)try{
    const info=await signingStatus()
    if(info.remaining===0)return 'You’ve reached your live signing limit.'
    if(info.retryAt>Date.now())return info.waiting==='rate'?
      'Update your local SignFlow service or try again later.':'Another signing session is still active.'
    return ''
  }catch{ /* Never display a raw response or exception. */ }
  return 'SignFlow couldn’t check live signing. Try again or open the editor.'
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
  const [keys,setKeys]=useState<Partial<ActionKeys>>({})
  const recoverKeys=keys.recover?formatShortcut(keys.recover):recoveryShortcut(bar.name)
  const confirmKeys=keys.confirm?formatShortcut(keys.confirm):bar.name==='macOS'?'Control + Option + Enter':'Ctrl + Alt + Enter'
  const [phase,renderPhase]=useState<Phase>('opening')
  const closeSound=useQuickSounds(phase)
  // Shortcut events arrive outside React and can repeat before the next paint.
  const current=useRef<Phase>('opening')
  function setPhase(next:Phase){
    current.current=next
    renderPhase(next)
  }
  const mode=useRef<DiveMode>()
  const typed=useRef(false)
  const session=useRef(false)
  const working=useRef(false)
  const [turns,setTurns]=useState<{who:'you'|'nova',text:string}[]>([])
  const [caption,setCaption]=useState('')
  const [plan,setPlan]=useState<DivePlan|null>(null)
  const [reply,setReply]=useState(false)
  const [planning,planBusy]=useState(false)
  const [receipt,setReceipt]=useState<string[]>([])
  const checked=useRef(0)
  const [target,setTarget]=useState('')
  const [message,setMessage]=useState('')
  const [text,renderText]=useState('')
  const latest=useRef('')
  function setText(value:string){
    latest.current=value
    renderText(value)
  }
  const scope=useRef<Scope>('off')
  const [snapshot,source]=useState<SourceReview>()
  const [accepted,accept]=useState('')
  const [resolved,result]=useState<{draft:Draft,evidence:Evidence[]}>()
  const [revision,revise]=useState(0)
  const [checking,check]=useState(false)
  const [lost,lose]=useState(false)
  const [editingSource,openSource]=useState(true)
  const previous=useRef<typeof resolved>()
  const patch=useRef<{start:number,end:number}>()
  const area=useRef<HTMLTextAreaElement>(null)
  const [details,showDetails]=useState<Phrase[]>([])
  const [editing,editReading]=useState(false)
  const [backup,remember]=useState('')
  const reviewLock=useRef(false)
  const retry=useRef(false)
  const framing=useRef(true)
  const provisional=useRef<Provisional>()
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
  // Saved personal signs are matched locally on the same camera stream.
  const [savedSigns,loadSigns]=useState<SavedSign[]>([])
  const signed=useRef<string[]>([])
  const signWatch=useRef<ReturnType<typeof watchSigns>>()
  const signSeen=useRef<(text:string)=>void>()
  const [personalSign,offerSign]=useState('')
  const [signHint,hintSign]=useState('')
  useEffect(()=>{
    if(!stream||!savedSigns.length)return
    const watch=signWatch.current=watchSigns(stream,savedSigns,text=>{
      // A result from a closed bar or an earlier stream is stale.
      if(closed.current||signWatch.current!==watch)return
      signed.current.push(text)
      if(text)signSeen.current?.(text)
    })
    return ()=>{
      watch.finish()
      watch.close()
      if(signWatch.current===watch)signWatch.current=undefined
    }
  },[stream,savedSigns])
  // End a gesture in progress, then take every saved sign seen in this take.
  function signsSeen(){
    signWatch.current?.finish()
    return signed.current.splice(0)
  }
  // Flow Dive: a saved sign becomes the request only when nothing else was
  // read. Otherwise the translation stays and the sign is shown beside it.
  function withSigns(heard:string){
    const sign=suggest(heard,signsSeen())
    hintSign(sign.kind==='correction'?sign.text:'')
    return sign.kind==='offer'||sign.kind==='replace'?sign.text:heard
  }
  const dive=mode.current
  const awaiting=useRef(false)
  const contextual=scope.current!=='off'
  const blocked=contextual&&(checking||editingSource)
  awaiting.current=blocked
  useEffect(()=>{
    if(!contextual||phase!=='review'||snapshot||reviewLock.current)return
    let alive=true
    const fallback={scope:scope.current,pins:[]}
    void bar.source!().catch(()=>undefined).then(s=>{if(alive)source(s||fallback)})
    return ()=>{alive=false}
  },[phase,details,contextual])
  useEffect(()=>{
    if(dive&&!closed.current)bar.divePhase?.(phase)
  },[dive,phase])
  useEffect(()=>{
    if(phase==='review'&&plan?.confirmKey&&(plan.click||plan.computer))return bar.onConfirmClick?.(()=>void runDive(plan))
  },[phase,plan])
  const expanded=phase==='typing'||phase==='review'||phase==='error'||phase==='done'
  const capturing=!!stream&&(phase==='starting'||phase==='signing')
  const visible=capturing&&preview
  const hint=capturing&&hiddenNote
  const nova=!!dive&&bar.name!=='macOS'
  const [draftTarget,setDraftTarget]=useState(false)
  const plainPaste=!contextual&&!dive&&bar.name!=='macOS'
  const height=(visible?170:hint?86:44)+(nova?32:0)
  const panel=session.current&&nova
  useLayoutEffect(()=>{
    const node=root.current
    if(panel&&node){
      const fit=()=>{void bar.resize(308,Math.min(470,node.offsetHeight+4),true).catch(()=>{})}
      const watch=new ResizeObserver(fit)
      watch.observe(node)
      fit()
      return ()=>watch.disconnect()
    }
    if(!node||!expanded){
      if(phase!=='opening'&&(nova||phase!=='inserting')&&!(typed.current&&phase==='finishing'))void bar.resize(164,height).catch(()=>{})
      return
    }
    const resize=()=>{void bar.resize(contextual?404:356,Math.min(contextual?590:358,node.offsetHeight+4)).catch(()=>{})}
    const observer=new ResizeObserver(resize)
    observer.observe(node)
    resize()
    return ()=>observer.disconnect()
  },[expanded,phase,height,panel])
  // Live recognition uses credits. Close a session nobody is signing to.
  useEffect(()=>{
    if(!panel||phase!=='signing')return
    const timer=window.setTimeout(()=>cancel(),150000)
    return ()=>window.clearTimeout(timer)
  },[panel,phase,caption,turns.length])

  useLayoutEffect(()=>{
    if(contextual&&phase==='review')root.current?.scrollTo(0,0)
  },[contextual,editingSource,phase])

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
    if(draftTarget||dive||phase!=='review'||reviewLock.current||recovery.checking||closed.current)return
    let active=true
    setHotkey('loading')
    void bar.pending(hasText&&!blocked).catch(()=>false).then(ok=>{
      if(active&&!closed.current)setHotkey(ok?'ready':'unavailable')
    })
    return ()=>{active=false}
  },[phase,recovery,hasText,details,blocked,draftTarget])

  // Never time out the only copy of a translation. After explicit Copy,
  // an ordinary no-field prompt can hide and retain its recovery shortcut.
  const noField=!contextual&&!reviewLock.current&&!dive&&phase==='review'&&dismissSeconds>0&&!target&&!message&&hasText&&
    hotkey==='ready'&&!recovery.checking&&confirmed.current&&commit.current==='ready'
  const parkable=noField&&copied
  const replyOnly=!!dive&&phase==='review'&&reply&&!planning&&!plan
  const autoDismiss=dismissSeconds>0&&!copying&&(replyOnly||phase==='error'||phase==='done'||parkable)
  useEffect(()=>{
    const card=root.current
    if(!card||!autoDismiss)return
    // A spoken-style answer from Nova needs reading time. Five seconds hid
    // a paragraph before anyone could finish it.
    const reading=dive&&message?Math.max(dismissSeconds,Math.min(90,Math.ceil(message.length/12))):dismissSeconds
    idle.current=countdown(card,reading,()=>{
      if(closed.current||current.current!==phase||document.hidden||commit.current!=='ready')return
      if(replyOnly||phase==='error'||phase==='done')return cancel()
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
  },[phase,autoDismiss,dismissSeconds,message])

  // A partial translation keeps the task open without suspending any steps.
  // Only a completed utterance can change the plan.
  const monitor=useRef<Live>()
  const pauseTimer=useRef<number>()
  const handsFree=useRef(false)
  const followUps=useRef(false)
  const [watchStatus,setWatchStatus]=useState('')
  // A live session is one continuous conversation: the camera stays on, each
  // finished utterance gets an answer or starts work, and signing during the
  // work can redirect or stop it.
  function say(who:'you'|'nova',value?:string){
    const line=(value||'').trim()
    if(line)setTurns(list=>[...list,{who,text:line}].slice(-8))
  }
  function listen(){
    working.current=false
    commit.current='ready'
    setPlan(null)
    setReceipt([])
    setReply(false)
    setMessage('')
    planBusy(false)
    setPhase('signing')
  }
  function newTurn(value:string){
    working.current=false
    commit.current='ready'
    setPlan(null)
    setReceipt([])
    setReply(false)
    setMessage('')
    say('you',value)
    setText(value)
    setPhase('finishing')
    void prepareDive(value,true)
  }
  function endWatch(){
    window.clearTimeout(pauseTimer.current)
    const live=monitor.current
    monitor.current=undefined
    live?.cancel()
    setWatchStatus('')
  }
  // The initial command and subsequent turns share one camera and lease.
  async function beginNova(){
    let first=true,last=''
    // For finding where the time goes: signing, the pause that ends a
    // sentence, and Sign-Speak finishing the translation.
    let began=0,heard=0,asked=0
    const active=()=>!closed.current&&(take.current===live||monitor.current===live)
    const live:Live=new Live({
      followUps:followUps.current,manualFinish:true,
      status:s=>{
        if(!active())return
        if(s.startsWith('Signing'))setPhase('signing')
        if(s.includes('finalizing')){
          if(first)setPhase('finishing')
          else setWatchStatus('Camera on · Translating')
        }
      },
      preview:s=>{if((first||session.current)&&!closed.current)setStream(s||undefined)},
      delta:value=>{
        if(!active()||!value.trim()||value===last)return
        if(!first&&!last&&working.current)void bar.novaFollow?.(null).catch(()=>{})
        last=value
        if(!began)began=performance.now()
        heard=performance.now()
        if(session.current)setCaption(value)
        if(!first)setWatchStatus('Camera on · Signing')
        window.clearTimeout(pauseTimer.current)
        pauseTimer.current=window.setTimeout(()=>{
          if(!active())return
          asked=performance.now()
          if(first)finish()
          else live.stop()
        },1800)
      },
      final:async read=>{
        if(!active())return
        const value=withSigns(read)
        window.clearTimeout(pauseTimer.current)
        last=''
        if(began){
          const now=performance.now()
          void bar.novaTiming?.({signing:Math.round(heard-began),pause:Math.round((asked||now)-heard),translate:Math.round(now-(asked||heard))}).catch(()=>{})
        }
        began=heard=asked=0
        setCaption('')
        if(session.current&&!value.trim()){
          // Nothing was recognised. Keep the camera and wait for more.
          if(first){confirmed.current=false;setPhase('signing')}
          return
        }
        if(first){
          first=false
          take.current=undefined
          if(!session.current)setStream(undefined)
          if(!confirmed.current||!value.trim()){
            live.cancel()
            return failed('No complete request. Try signing again.')
          }
          if(followUps.current){
            monitor.current=live
            setWatchStatus('Camera on')
          }
          await destination.current
          if(closed.current)return
          setText(value)
          if(session.current)say('you',value)
          return void prepareDive(value,true)
        }
        if(session.current&&!working.current)return newTurn(value.trim())
        setWatchStatus('Camera on · Checking')
        const intent=await bar.novaFollow?.(value.trim()).catch(()=>'gone')
        if(!active())return
        if(!intent||intent==='gone')return session.current?newTurn(value.trim()):endWatch()
        if(session.current)say('you',value)
        if(intent!=='stop'&&intent!=='replace'){
          if(session.current)say('nova',intent==='append'?'I’ll do that next.':intent==='continue'?'':
            intent==='full'?'My list is full. Tell me again when I finish.':'I didn’t catch that. Could you sign it again?')
          if(!last)setWatchStatus(intent==='append'?'Camera on · Queued':intent==='continue'?'Camera on':
            intent==='full'?'Camera on · Queue full':'Camera on · Sign again')
          return
        }
        checked.current++
        commit.current='ready'
        setPlan(null)
        setReceipt([])
        planBusy(false)
        setReply(false)
        if(intent==='stop'){
          if(session.current){say('nova','Stopped.');return listen()}
          endWatch()
          setMessage('Stopped.')
          return setPhase('done')
        }
        working.current=false
        setPhase('finishing')
        setWatchStatus('Camera on')
        setText(value)
        setMessage('')
        void prepareDive(value,true)
      },
      failed:reason=>{
        if(!active())return
        if(first){
          const sign=suggest('',signsSeen())
          if(sign.kind==='offer'&&/^No translation received/.test(reason)){first=false;return void offerSaved(sign.text)}
          return failed(desktopLiveError(reason))
        }
        endWatch()
        void bar.novaWatch?.(null).catch(()=>{})
        setWatchStatus('Camera off · Esc stops')
        if(session.current){
          setStream(undefined)
          say('nova','The camera stopped. Open Flow Dive again to keep talking.')
          if(!working.current){setMessage('The camera stopped.');setPhase('error')}
        }
      }
    })
    // A saved sign on its own ends the request after the usual pause.
    signed.current=[]
    signSeen.current=text=>{
      if(!active())return
      if(session.current)hintSign(text)
      if(last)return
      window.clearTimeout(pauseTimer.current)
      pauseTimer.current=window.setTimeout(()=>{
        if(!active()||last)return
        if(first)finish()
        else live.stop()
      },1800)
    }
    take.current=live
    await live.start('app://signflow','local',undefined,false,false)
  }

  function stop(){
    endWatch()
    idle.current?.()
    if(scope.current!=='off')void bar.cancelResolution?.().catch(()=>{})
    closeSound()
    closed.current=true
    provisional.current?.cancel()
    take.current?.cancel()
    take.current=undefined
    signWatch.current?.close()
  }
  function close(action:()=>void){
    stop()
    if(root.current)root.current.style.pointerEvents='none'
    retreat(root.current?.parentElement??null,action)
  }
  function cancel(){
    if(closed.current)return
    if(commit.current==='writing'){
      if(mode.current){stop();bar.close()}
      return
    }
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
    if(patch.current){patch.current=undefined;reviewLock.current=false}
    setMessage(reason)
    setPhase(retry.current&&latest.current?'review':'error')
  }
  // A saved sign is only ever offered. Using it takes the same explicit
  // step, and the same single commit, as any reviewed translation.
  async function offerSaved(value:string,finished=false){
    take.current=undefined
    setStream(undefined)
    if(mode.current){
      if(!confirmed.current)return failed('Signing ended before you finished. No command ran.')
      setText(value)
      return void prepareDive(value)
    }
    setPhase('finishing')
    const label=await destination.current
    if(closed.current)return
    if(scope.current!=='off'){accept(value);revise(n=>n+1)}
    // The user already pressed Finish, as for any Windows dictation.
    if(finished&&bar.name!=='macOS'&&scope.current==='off'&&label&&confirmed.current)return void insert(value)
    setTarget(label)
    setText(value)
    setMessage('SignFlow recognized your saved sign. Check it before inserting.')
    setPhase('review')
  }
  async function insert(value:string,recover=false){
    if(reviewLock.current||mode.current||closed.current||commit.current==='writing'||commit.current==='recovering')return
    if(recover){
      if(current.current!=='review'||awaiting.current)return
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
    setMessage(draftTarget?'Check your draft before copying the translation.':
      plainPaste?'Paste may have failed. Check the field first to avoid inserting twice.':
      'SignFlow couldn’t verify the insertion. Check the field first to avoid inserting twice.')
    setText(value)
    setPhase('review')
  }
  async function runDive(action:DivePlan){
    if(closed.current||commit.current!=='ready')return
    commit.current='writing'
    const seq=checked.current
    try{
      if(action.visual&&monitor.current&&!await bar.novaWatch?.(action.id)&&!session.current)endWatch()
      if(closed.current||seq!==checked.current)return
      working.current=true
      const pending=bar.diveRun(action.id)
      setPhase('inserting')
      const result=await pending
      if(closed.current||seq!==checked.current)return
      if(result.superseded)return
      if(result.next){
        if(result.next.goal)setText(result.next.goal)
        setPlan(result.next)
        setMessage('Confirm before Nova continues.')
        return setPhase('review')
      }
      if(session.current){
        say('nova',result.error||result.message||(result.count?'Done: '+action.labels.slice(0,result.count).join(', ')+'.':'Done.'))
        return listen()
      }
      endWatch()
      setReceipt(action.labels.slice(0,result.count))
      setMessage(result.error||result.message||'')
      setPhase(result.error?'error':'done')
    }catch{if(!closed.current&&seq===checked.current){
      if(session.current){say('nova','I couldn’t confirm that. Check your apps before trying again.');commit.current='ready';return listen()}
      endWatch();failed('Couldn’t confirm the action. Check your apps before trying again.')
    }}
    finally{if(seq===checked.current)commit.current='ready'}
  }
  async function prepareDive(value:string,automatic=false){
    const seq=++checked.current
    setReply(false)
    planBusy(true)
    try{
      if(typed.current){
        await bar.resize(164,bar.name==='macOS'?44:76)
        if(closed.current||seq!==checked.current)return
      }
      const action=await bar.divePlan(value)
      if(closed.current||seq!==checked.current)return
      if(session.current){
        if(action&&'message' in action){say('nova',action.message);return listen()}
        if(!action){say('nova','I’m not sure what to do with that. Could you sign it another way?');return listen()}
        say('nova',action.ack)
      }else if(!action||'message' in action||!action.visual)endWatch()
      if(action&&'message' in action){
        setPlan(null)
        setReply(true)
        setMessage(action.message)
        setPhase('review')
        return
      }
      if(automatic&&action&&!action.review)return void runDive(action)
      setPlan(action)
      setMessage(!action?'I couldn’t match that instruction. Edit it below, then check again.':
        action.computer?'Confirm before Nova continues.':action.labels[0]?.startsWith('Search ')?'Check the search before sharing these words.':'Review the action before running it.')
      setPhase('review')
    }catch{if(!closed.current&&seq===checked.current){
      if(session.current){say('nova','I couldn’t check that just now. Try again.');return listen()}
      endWatch();failed('Flow Dive couldn’t check this command.')
    }}
    finally{if(seq===checked.current)planBusy(false)}
  }
  function submitDive(){
    if(reviewLock.current||closed.current||planning||!hasText||!['typing','review'].includes(current.current))return
    if(plan)return void runDive(plan)
    if(typed.current){
      // Collapse before inspection to return focus to the app
      // underneath. A second Enter must never approve the resulting plan.
      setPhase('finishing')
      return void prepareDive(text.trim().replace(/\s+/g,' '),phase==='typing')
    }
    void prepareDive(text)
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
    framing.current=autoFrame
    setPhase('starting')
    const issue=await localIssue(()=>closed.current)
    if(issue)return failed(issue)
    if(closed.current)return
    if(document.hidden)return cancel()
    if(handsFree.current)return beginNova()
    const review=provisional.current=new Provisional()
    signed.current=[]
    signSeen.current=undefined
    offerSign('')
    let began=0,duration:number|undefined
    const elapsed=()=>(performance.now()-began)/1000
    const live=new Live({
      manualFinish:bar.name!=='macOS',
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
      delta:(value,id)=>{if(!closed.current&&take.current===live)review.delta(value,id,elapsed())},
      final:async(value,id,_segments,_turns,notice)=>{
        if(closed.current||take.current!==live)return
        take.current=undefined
        // A conflicting saved sign is offered in review, never inserted.
        const sign=suggest(value,signsSeen())
        // The whole take was a saved sign: its text is the result.
        if(sign.kind==='replace'&&!retry.current&&!patch.current){review.cancel();return void offerSaved(sign.text,true)}
        const fix=sign.kind==='correction'||sign.kind==='replace'?sign.text:''
        offerSign(fix)
        const rows=review.finish('quick',value,id,elapsed())
        // A Windows dictation Finish accepts the final wording. Keep incomplete
        // captures, context, re-signs and commands on their review paths.
        const directFinish=bar.name!=='macOS'&&confirmed.current&&!mode.current&&
          scope.current==='off'&&!retry.current&&!notice&&!fix
        const flagged=!directFinish&&(!!notice||checkOutput(value,duration)||restarts(rows).length||rows.some(row=>row.earlier))
        // Only publish a destination once the user has finished or the
        // provider has stopped. An opening lookup can finish out of order.
        setPhase('finishing')
        const label=await destination.current
        if(closed.current)return
        // Command sessions have no captured destination. Never execute an
        // interim hypothesis, an automatic timeout or a flagged translation.
        const missing=directFinish?[]:rows.filter(row=>row.detail)
        if(scope.current!=='off'&&!mode.current){
          if(!patch.current)accept(value)
          revise(n=>n+1)
          if(patch.current&&!missing.length&&!flagged){
            return applyPatch(value,label)
          }
        }
        if(missing.length||retry.current){
          if(mode.current&&!confirmed.current)return failed('Signing ended before you finished. No command ran.')
          reviewLock.current=!!missing.length||!!patch.current
          showDetails(missing)
          editReading(false)
          setMessage(notice||(!reviewLock.current?'Review your new take.':''))
          setTarget(label)
          setText(value)
          setPhase('review')
          return
        }
        if(mode.current){
          if(!confirmed.current)return failed('Signing ended before you finished. No command ran.')
          setText(value)
          return void prepareDive(value,!flagged)
        }
        // A time limit or early provider final is never a requested insert.
        if(scope.current==='off'&&label&&confirmed.current&&!flagged&&!fix)return void insert(value)
        setTarget(label)
        setText(value)
        setMessage(notice||(flagged?'Check the wording before inserting.':confirmed.current?'':'Your camera stopped. Review the text before inserting.'))
        setPhase('review')
      },
      failed:reason=>{
        review.cancel()
        if(take.current!==live)return
        // Nothing was translated, but a saved sign was recognized locally.
        const sign=suggest('',signsSeen())
        if(sign.kind==='offer'&&!retry.current&&!patch.current&&/^No translation received/.test(reason))return void offerSaved(sign.text)
        failed(desktopLiveError(reason))
      }
    })
    take.current=live
    await live.start('app://signflow','local',undefined,true,autoFrame)
  }
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape')cancel()}
    const hide=()=>{if(document.hidden&&current.current!=='opening'&&current.current!=='review'&&commit.current==='ready')cancel()}
    const offBlur=bar.onContextBlur?.(()=>{
      if(scope.current==='off')return
      setTarget('');lose(true);revise(n=>n+1)
    })
    const off=bar.onCancel(cancel)
    const offDestination=bar.onDestination(()=>{void insert(latest.current,true)})
    const offRepeat=bar.onRepeat(()=>{
      if(current.current==='signing')finish()
      else if(current.current==='done')cancel()
      else if(current.current!=='finishing'&&current.current!=='inserting'&&current.current!=='review')cancel()
    })
    window.addEventListener('keydown',key)
    document.addEventListener('visibilitychange',hide)
    void bar.ready().then(({draft,actionKeys,autoStart,dismissSeconds=5,preview='always',autoFrame=true,dive,handsFree:auto,followUps:listen,live:talk,typed:keyboard,scope:setting})=>{
      scope.current=dive?'off':setting||'off'
      mode.current=dive
      handsFree.current=!!auto&&dive==='command'&&!keyboard
      followUps.current=!!listen&&handsFree.current
      session.current=!!talk&&followUps.current
      if(closed.current)return
      if(draft)setDraftTarget(true)
      if(actionKeys)setKeys(actionKeys)
      void bar.mySigns?.().then(list=>{if(!closed.current&&Array.isArray(list))loadSigns(list)}).catch(()=>{})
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
      if(keyboard&&dive==='command'){
        typed.current=true
        return setPhase('typing')
      }
      if(!dive)destination.current=bar.destination().catch(()=>'')
      start(autoFrame)
    }).catch(()=>failed('Couldn’t connect to SignFlow. Reopen the bar to try again.'))
    return ()=>{
      off()
      offBlur?.()
      offRepeat()
      offDestination()
      window.removeEventListener('keydown',key)
      document.removeEventListener('visibilitychange',hide)
      stop()
    }
  },[])

  function finish(){
    if(session.current&&!take.current&&monitor.current&&!closed.current)return monitor.current.stop()
    if(current.current!=='signing'||confirmed.current||closed.current||!take.current)return
    confirmed.current=true
    // Ordinary dictation snapshots at Finish. Context takes instead retain
    // the original destination helper and recheck the frozen source.
    destination.current=bar.destination('finish').catch(()=>'')
    setPhase('finishing')
    take.current.stop()
  }
  function applyPatch(value:string,label:string){
    const range=patch.current!
    patch.current=undefined
    const base=previous.current!
    const draft=replace(base.draft,range.start,range.end,value.trim())
    result({...base,draft});setText(draft.text);setTarget(label)
    reviewLock.current=false
    setMessage('Review the revised sentence.');showDetails([]);setPhase('review')
    setCopied(false);retry.current=false
  }
  function resignPart(){
    if(!resolved||retaking.current)return
    const el=area.current!
    const last=sentences(text).at(-1)
    const p=el.selectionStart!==el.selectionEnd?{start:el.selectionStart,end:el.selectionEnd}:last
    if(!p)return
    if(resolved.draft.spans.some(s=>s.start<p.end&&s.end>p.start)){
      setMessage('Select only the words to replace, leaving the highlighted detail intact.');return
    }
    patch.current={start:p.start,end:p.end}
    previous.current=resolved
    reviewLock.current=true
    void signAgain()
  }
  function chooseReading(value:string){
    if(patch.current&&reviewLock.current&&value.trim()&&!closed.current&&!retaking.current)return applyPatch(value,target)
    if(retaking.current||!reviewLock.current||!value.trim()||closed.current)return
    if(scope.current!=='off')accept(value)
    if(value!==text)remember(text)
    setText(value)
    showDetails([])
    editReading(false)
    reviewLock.current=false
    setMessage('Check the text before using it.')
  }
  const retaking=useRef(false)
  async function signAgain(){
    if(!reviewLock.current||closed.current||take.current||retaking.current)return
    retaking.current=true
    const ok=await bar.retake().catch(()=>false)
    retaking.current=false
    if(closed.current||!reviewLock.current)return
    if(!ok){
      if(patch.current){patch.current=undefined;reviewLock.current=false}
      return setMessage('Unable to start a new take. Your translation is still here.')
    }
    if(!patch.current&&scope.current!=='off'){source(undefined);openSource(true);result(undefined)}
    setTarget('')
    destination.current=Promise.resolve('')
    started.current=false
    confirmed.current=false
    retry.current=true
    remember(text)
    setMessage('')
    start(framing.current)
  }
  async function copy(){
    idle.current?.()
    setCopying(true)
    try{await navigator.clipboard.writeText(text);setCopied(latest.current===text)}
    catch{setMessage('Select your translation and press '+(bar.name==='macOS'?'Command+C':'Ctrl+C')+' to copy.')}
    finally{setCopying(false)}
  }
  const diveTitle=dive&&({command:'Flow Dive',google:'Google',maps:'Maps',youtube:'YouTube',gmail:'Gmail'})[dive]
  const action=draftTarget?'Finish and insert into your draft':contextual?'Finish and review with context':dive?'Finish signing a Flow Dive command':'Finish and insert into the active text box'
  const waiting=phase==='starting'||phase==='opening'
  const processing=phase==='finishing'||phase==='inserting'
  const status=phase==='signing'?'Sign now':phase==='finishing'?(planning?'Thinking…':'Translating…'):
    phase==='inserting'?(dive?(plan?.click?'Clicking…':'Working…'):'Inserting…'):message==='Waiting for camera permission'?'Camera…':'Loading…'
  const description=dive?diveTitle+'. '+status:waiting?status+' Wait for “Sign now”.':
    phase==='signing'?status+'. Select a text box before finishing.':status
  const cross=<button type="button" className="quickCancel" disabled={phase==='inserting'&&!dive} onClick={cancel}
    aria-label="Cancel" title="Cancel (Esc)"><X/></button>
  if(panel){
    const sensing=take.current||monitor.current
    const talking=phase==='signing'&&!!caption
    const state=phase==='starting'||phase==='opening'?'Starting the camera…':phase==='inserting'?'Working · sign to change or stop':
      phase==='finishing'?(planning?'Thinking…':'Translating…'):phase==='review'?'Waiting for you':phase==='error'?'Stopped':
      talking?'Watching you sign…':stream?'Listening · sign to me':'Starting the camera…'
    return <main data-nova data-live data-dive={dive} data-phase={phase} className="quickBar novaLive" ref={root} aria-label="SignFlow">
      {autoDismiss&&<Countdown/>}
      <div className="quickHead">
        <button type="button" className="novaFace" aria-label="Finish with Nova" title="I’m done signing" disabled={phase!=='signing'} onClick={finish}>
          <Nova state={talking?'signing':processing?'thinking':'waiting'}/>
        </button>
        <strong>Nova</strong><GripHorizontal className="novaGrip" aria-hidden="true"/>
        <button type="button" className="quickFinish" disabled={phase!=='signing'} title={action} aria-label={action} onClick={finish}><Check/></button>
        {cross}
      </div>
      <div className={stream&&preview?'novaCamera':'novaCamera novaCameraOff'}>
        <video autoPlay muted playsInline ref={video} aria-hidden="true"/>
        <span className={'novaStatus'+(stream?' on':'')} role="status">{state}</span>
        <span hidden><Motion stream={stream} live={sensing} video={video}/></span>
      </div>
      {turns.length>0?<ol className="novaTurns" aria-live="polite">{turns.slice(caption?-1:-2).map((turn,i)=>
        <li key={i+turn.text} data-who={turn.who}><b>{turn.who==='you'?'You':'Nova'}</b>{turn.text}</li>)}</ol>:
        !caption&&phase!=='error'&&<p className="novaHint">Sign to me. Say hi, ask something, or tell me what to do on this PC. Pause when you finish. Esc closes me.</p>}
      {phase==='error'&&message&&<p role="status">{message}</p>}
      {phase==='review'&&plan&&<div className="novaConfirm">
        <p role="status">{message}</p>
        <ol aria-label="Proposed action">{plan.labels.map((label,i)=><li key={i}>{label}</li>)}</ol>
        {plan.confirmKey&&<p>Confirm with {confirmKeys}, or Esc to close.</p>}
        <div className="quickActions">
          <button type="button" onClick={()=>{say('nova','Okay, I left that alone.');listen()}}>Skip</button>
          <button type="button" className="quickPrimary" disabled={planning} onClick={()=>void runDive(plan)}>{plan.computer?'Confirm':'Run'}</button>
        </div>
      </div>}
      {caption&&<p className="novaCaption" aria-live="off"><b>Reading your signs<i/><i/><i/></b>{caption}</p>}
      {signHint&&<p className="novaCaption" role="status"><b>Your saved sign</b>{signHint}</p>}
    </main>
  }
  return <><main data-nova={nova||undefined} data-context={contextual||undefined} data-dive={dive} data-phase={phase} className={'quickBar '+(expanded?'quickDetail':'quickPill')} ref={root} aria-label="SignFlow">
    {autoDismiss&&<Countdown/>}
    {expanded?<><div className="quickHead">
      {nova?<Nova state={phase==='done'?'done':'review'}/>:dive?<MousePointer2/>:phase==='error'?<TriangleAlert/>:<FileText/>}
      <strong>{nova?'Nova':dive?'Flow Dive':phase==='review'?'Your translation':'SignFlow'}</strong>
      {nova&&<GripHorizontal className="novaGrip" aria-hidden="true"/>}
      {cross}
    </div>
      {receipt.length>0&&<div role="status" className="diveReceipt">
        <b>{/^(Draw |Point to |Click )/.test(receipt[0])?'Flow Dive action':'Sent to '+(bar.name||'Windows')}</b>{receipt.map((label,i)=><span key={i}><Check/>{label}</span>)}
      </div>}
      {dive&&phase==='review'&&!reviewLock.current&&(plan?.click||plan?.computer)&&
        <div className="diveRequest"><b>Your request</b><p>{text}</p></div>}
      {message&&<p role="status" className={replyOnly?'pipAnswer':undefined}>{replyOnly&&!nova&&<b>Nova</b>}{message}</p>}
      {personalSign&&phase==='review'&&!dive&&!reviewLock.current&&!recovery.checking&&<p className="quickSign" role="status">Your saved sign: <b>{personalSign}</b>
        <button onClick={()=>{
          if(!backup){remember(text);previous.current=resolved}
          if(contextual){result({draft:direct(personalSign),evidence:[]});revise(n=>n+1)}
          setText(personalSign);offerSign('');setCopied(false)
        }}>Use my sign</button></p>}
      {!blocked&&backup&&phase==='review'&&!reviewLock.current&&!plan&&!planning&&!recovery.checking&&<button onClick={()=>{
        if(contextual){result(previous.current||{draft:direct(backup),evidence:[]});previous.current=undefined;revise(n=>n+1)}
        setText(backup);remember('')
        setCopied(false)
      }}>Undo</button>}
      {phase==='review'&&reviewLock.current?<div className="quickReading">

        {details.map(row=><MissingDetail key={row.id} row={row}/>)}
        {!details.length&&!editing&&<p>{text}</p>}
        {editing?<ReadingEdit initial={text} save={chooseReading} cancel={()=>editReading(false)}/>:<>
          <div className="quickActions">
            <button className="quickPrimary" onClick={()=>chooseReading(text)}>Keep final</button>
            {!!details.length&&<button onClick={()=>{
              let offset=0
              const parts=sentences(text)
              let result=''
              for(const row of details){
                const part=parts[Number(row.id.split('/').at(-1))]
                if(!part||part.text!==row.final)return
                result+=text.slice(offset,part.start)+row.earlier
                offset=part.end
              }
              chooseReading(result+text.slice(offset))
            }}>Use earlier</button>}
          </div>
          <div className="quickActions"><button onClick={()=>editReading(true)}>Edit</button>
          <button onClick={signAgain}>Re-sign</button></div>
        </>}
      </div>:phase==='done'?null:(phase==='typing'||phase==='review')&&dive?<form className="diveReview" onSubmit={e=>{
        e.preventDefault()
        submitDive()
      }}>
        {plan?.computer?<>{plan.confirmKey&&<p>Confirm with {confirmKeys} or cancel with Esc.</p>}{watchStatus&&<p className="novaListening" role="status">{watchStatus}</p>}
          {monitor.current&&!planning&&<button type="button" onClick={()=>{
            endWatch()
            void bar.novaWatch?.(null).catch(()=>{})
          }}>Turn off camera</button>}</>:plan?.click?<p>{plan.confirmKey?'Choose Run or press '+confirmKeys+'.':'Choose Run to confirm the highlighted button.'}</p>:
        <><label htmlFor="instruction">Your request</label><textarea id="instruction" aria-label="Flow Dive instruction" rows={2} maxLength={384} value={text}
          autoFocus={phase==='typing'} spellCheck={false} placeholder={typed.current?'What would you like me to do?':undefined}
          onKeyDown={e=>{
            if(!typed.current||e.key!=='Enter'||e.shiftKey||e.nativeEvent.isComposing)return
            e.preventDefault()
            if(!plan&&!e.repeat)submitDive()
          }} onChange={e=>{
          checked.current++
          setReply(false)
          setText(e.target.value)
          setPlan(null)
          setMessage('')
          planBusy(false)
        }}/></> }
        {phase==='typing'&&<p>Enter sends your request to OpenAI. Apps may open right away.</p>}
        {plan&&<ol aria-label="Proposed action">{plan.labels.map((label,i)=><li key={i}>{label}</li>)}</ol>}
        <div className="quickActions">
          <button type="button" onClick={cancel}>Cancel</button>
          <button type="submit" className="quickPrimary" disabled={!text.trim()||planning}>
            {planning?'Checking…':plan?.computer?'Confirm':plan?'Run':phase==='typing'?'Send':'Check command'}
          </button>
        </div>
      </form>:phase==='review'?<>
        <textarea ref={area} aria-label="Translation" rows={3} value={text} readOnly={recovery.checking} onChange={e=>{
          if(contextual){
            if(!backup){remember(text);previous.current=resolved}
            result({draft:direct(e.target.value),evidence:[]});revise(n=>n+1)
          }
          setText(e.target.value);setCopied(false)
        }}/>
        {contextual&&lost&&<p role="status">Destination changed. Retarget with {recoverKeys} after review, or copy.</p>}
        {contextual&&editingSource&&(snapshot?<ContextReview bridge={bar} snapshot={snapshot} text={text}
          revision={revision} pending={check} apply={answer=>{
            previous.current=resolved;remember(text);setText(answer.draft.text);result(answer)
            openSource(false);setCopied(false);setMessage('Check the highlighted detail before inserting.')
          }} original={()=>{
            previous.current=resolved
            if(text!==accepted)remember(text)
            setText(accepted);result({draft:direct(accepted),evidence:[]});openSource(false);setMessage('')
          }}/>:<p role="status">Reading local text…</p>)}
        {contextual&&editingSource&&text!==accepted&&!checking&&<button onClick={()=>{
          result({draft:direct(text),evidence:[]});openSource(false);setMessage('')
        }}>Keep my edit</button>}
        {contextual&&!blocked&&<>
          {resolved?.draft.spans.map((s,i)=>{
            const evidence=resolved.evidence.find(e=>e.id===s.id)
            return <details key={i}><summary>Source · <mark>{text.slice(s.start,s.end)}</mark></summary>
              <p>{evidence?.source} · {evidence?.quote}</p></details>
          })}
          <details><summary>Original</summary><p>{accepted}</p></details>
          <div className="contextButtons">
            <button onClick={()=>{openSource(true);setMessage('')}}>Review source</button>
            <button onClick={()=>area.current?.focus()}>Edit</button>
            <button onClick={resignPart}>Re-sign last sentence or selection</button>
          </div>
        </>}
        {!blocked&&<p className="quickTarget" role="status">
          {target&&!recovery.checking&&<>{plainPaste?'Destination':'Selected field'} · {target}<br/></>}
          {recovery.checking?(plainPaste?'Pasting…':'Checking the selected text box…'):!hasText?'Enter text to insert.':
            draftTarget?(target?'Review before inserting.':'Copy the translation to keep it.'):
            contextual&&target?'Check the recipient before inserting.':hotkey==='unavailable'?recoverKeys+' is unavailable. Choose Copy text and paste it yourself.':
            hotkey==='loading'?'Preparing shortcut…':<>
              {!target&&commit.current!=='failed'&&(plainPaste?'No active window for paste. ':'SignFlow couldn’t confirm a text box. ')}
              Click a text box, then press <b className="recoveryKeys">{recoverKeys}</b> to insert your text.
            </>}
        </p>}
        {noField&&!copied&&<p>Your draft stays here until you insert, copy or cancel.</p>}
        {parkable&&<p>After this prompt hides, you have up to 2 minutes to insert your text. A new take clears it.</p>}
        <div className="quickActions">
          <button disabled={!hasText||recovery.checking||copying} onClick={copy}>{copied?<Check/>:<Copy/>}{copied?'Copied':'Copy text'}</button>
          {!blocked&&target&&commit.current==='ready'&&<button className="quickPrimary" disabled={!text.trim()} onClick={()=>void insert(text)}>
            <Check/>Insert text</button>}
        </div>
      </>:<button className="quickPrimary" onClick={editor}>Open editor</button>}
    </>:<>
      {cross}
      <span role="status" aria-label={description} title={description} className={'quickState'+(phase==='signing'?' quickLive':'')}>
        {nova&&<button className="novaFace" aria-label="Finish with Nova" disabled={phase!=='signing'} onClick={finish}>
          {phase==='inserting'?<MousePointer2 className="novaPointer"/>:<Nova state={phase==='signing'?'signing':processing?'thinking':'waiting'}/>}
        </button>}
        {waiting&&!dive&&<Video className="prepareCamera" aria-hidden="true"/>}
        {processing&&!nova&&<svg className="quickSpiral" viewBox="0 0 20 20" aria-hidden="true">
          {Array.from({length:10},(_,i)=><path key={i} d="M10 1.7v3.8"
            transform={`rotate(${i*36} 10 10)`} opacity={.19+i*.09}/>)}
        </svg>}
        <span key={status} className="quickLabel">{nova&&watchStatus&&phase==='inserting'&&<small className="novaListening">{watchStatus}</small>}{dive&&!processing&&(!nova||dive!=='command')&&<small>{diveTitle}</small>}{status}</span>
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
      title="Hide camera preview" onClick={hidePreview}><EyeOff/>Hide preview</button>}
    {hint&&!visible&&dismissSeconds>0&&<Countdown note/>}
    {hint&&<p role="status">{previewError?'Preview hidden for now. Check Settings.':
      'Preview hidden. Turn it back on in Settings.'}</p>}
  </div>}</>
}

function ReadingEdit({initial,save,cancel}:{initial:string,save:(s:string)=>void,cancel:()=>void}){
  const [value,change]=useState(initial)
  return <><textarea aria-label="Edit translation" autoFocus value={value} onChange={e=>change(e.target.value)}/>
    <div className="quickActions"><button onClick={cancel}>Cancel edit</button>
      <button className="quickPrimary" disabled={!value.trim()} onClick={()=>save(value)}>Apply edit</button></div></>
}
