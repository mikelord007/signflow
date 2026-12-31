import {useTakeReport} from './take-report'
import {useState,useRef,useEffect} from 'react'
import {Undo2,Redo2,RotateCcw,ArrowRight,Mail,MessagesSquare,Check,Copy,Link2,Pin,Reply,ArrowDownLeft,ScanText,ChevronDown,Pencil,Hand,Trash2,MousePointer2,Eye,Video,RefreshCw,Monitor,Settings2,Keyboard,X,BookOpen} from 'lucide-react'
import {compose,direct,History,times,pin,replace,changes,removedLocks,comparison,invitation,correction,type Draft,type Evidence} from '../core/draft'
import {weekdayConflicts} from '../core/calendar'
import {SelectionEdit,DateWarning,LockDecision} from './selection'
import {question,differs,opening,updateText,edited,rebind,type Question,type Origin} from '../core/conversation'
import {Quote,QuestionChange,WrittenAlternative} from './conversation'
import {policy} from '../core/find'
import {Find} from './find'
import {useCaret} from './caret'
import {Tour,firstVisit} from './tour'
import {Brand,Mark,Avatar,IconButton} from './brand'
import {CameraPanel,enabled} from './camera'
import {ReviewPanel,useReview} from './review'
import {AvatarReader} from './avatar'
import {WritingTools} from './writing'
import {FlowDive} from './flow-dive'
import {SupportForm} from './form'
import type {Platform} from './platform'

const mailbox=[
  ['Tuesday at 10 AM','Thursday at 3 PM'],
  ['Monday at 1 PM','Friday at 11 AM'],
  ['Wednesday at 9 AM','Friday at 4 PM']
]
const products=['Pine Headphones · $129.99','Cove Headphones · $159.00']
type Interval={a:number,b:number,revision:number}
type SetupNotice={pending:string,saved:(notice:string)=>void}
type SetupStatus=Awaited<ReturnType<NonNullable<Platform['liveSetup']>>>
function LiveSetup({app,pending,saved}:{app:Platform}&SetupNotice){
  const [status,setStatus]=useState<SetupStatus>()
  const [confirm,setConfirm]=useState(false)
  const [working,setWorking]=useState(false)
  const [error,setError]=useState('')
  useEffect(()=>{
    if(pending)return
    let active=true
    void app.liveSetup!().then(value=>{if(active)setStatus(value)}).catch(()=>{if(active)setStatus('failed')})
    return ()=>{active=false}
  },[pending])
  async function apply(mode:'legacy'|'shared'|null){
    if(working||pending)return
    setWorking(true)
    setError('')
    try{
      if(await app.liveSetup!(mode)!=='saved')throw Error()
      saved(mode?'Restart to enable live signing.':'Restart to switch to practice mode.')
    }catch{setError('Couldn’t change live signing. Try again.')}
    finally{setWorking(false)}
  }
  async function restart(){
    setWorking(true)
    try{await app.restart!()}
    catch{setError('Quit SignFlow from the tray and open it again from Start.')}
    finally{setWorking(false)}
  }
  const canDisable=status==='configured'||status==='legacy'||status==='shared'||status==='unavailable'
  const disabled=status==='legacy-disabled'||status==='shared-disabled'
  return <section className="liveSetup" aria-labelledby="liveTitle">
    <h3 id="liveTitle">Live signing</h3>
    {pending?<div className="setupNotice">
      <p role="status"><strong>{pending}</strong> Copy any draft you want to keep before restarting.</p>
      {app.restart?<button className="primary" disabled={working} onClick={restart}><RefreshCw/>Restart SignFlow</button>:
        <p>Quit SignFlow from the tray and open it again from Start.</p>}
    </div>:!status?<p role="status">Checking your setup…</p>:status==='failed'?
      <p role="status">Couldn’t read your setup. Reopen Settings to try again.</p>:
    confirm?<>
      <p>{status==='configured'||status==='unavailable'?
        'Disabling removes any connection saved in SignFlow on this device. You’ll still be able to type and practice.':
        'You’ll still be able to type and practice. You can turn live signing back on here.'}</p>
      <div className="row">
        <button disabled={working} onClick={()=>apply(null)}>Confirm disable</button>
        <button className="link" disabled={working} onClick={()=>{setConfirm(false);setError('')}}>Cancel</button>
      </div>
    </>:<>
      {status==='shared'&&<p>Live signing is on. SignFlow connects automatically. No sign-in or access code needed.</p>}
      {status==='practice'&&<p>This installation is offline. You can type a draft or practice with sample replies.</p>}
      {(status==='configured'||status==='legacy')&&<p>Live signing uses your existing connection. Canceled sessions can still count toward its usage limit.</p>}
      {disabled&&<>
        <p>Live signing is off. Turn it on to sign with your camera in the editor and signing bar.</p>
        <button className="primary" disabled={working}
          onClick={()=>apply(status==='shared-disabled'?'shared':'legacy')}>Re-enable live signing</button>
      </>}
      {status==='unavailable'&&<p>SignFlow couldn’t load live signing. Quit from the tray and reopen SignFlow from Start. You can still type and practice.</p>}
      {canDisable&&<button className="link" disabled={working} onClick={()=>setConfirm(true)}>Disable live signing</button>}
    </>}
    {error&&<p role="alert">{error}</p>}
  </section>
}

const signingModels=[
  {id:'iris.5.glimpse',name:'Glimpse',benefit:'fastest'},
  {id:'iris.5.glance',name:'Glance',benefit:'balanced'},
  {id:'iris.5.view',name:'View',benefit:'short messages (default)'},
  {id:'iris.5.gaze',name:'Gaze',benefit:'long clips'}
]
function SigningModel({app}:{app:Platform}){
  const [saved,setSaved]=useState('')
  const [last,setLast]=useState('')
  const [pending,setPending]=useState('')
  const [error,setError]=useState('')
  const requested=useRef('')
  useEffect(()=>{
    let active=true
    void app.signingModel!().then(id=>{
      if(!signingModels.some(model=>model.id===id))throw Error()
      if(active)setSaved(id)
    }).catch(()=>{if(active)setError('Couldn’t load your signing model. Reopen Settings to try again.')})
    void app.effectiveModel?.().then(id=>{if(active)setLast(id)}).catch(()=>{})
    return ()=>{active=false}
  },[app])
  async function choose(id:string){
    setError('')
    setPending(id)
    // Keep keyboard navigation responsive while a preference is being saved.
    // Only the most recent choice needs to follow an in-flight write.
    if(requested.current){requested.current=id;return}
    requested.current=id
    while(requested.current){
      const choice=requested.current
      try{
        if(await app.signingModel!(choice)!==choice)throw Error()
        setSaved(choice)
      }catch{
        if(choice===requested.current)setError('Couldn’t save this model. Try again.')
      }
      if(choice===requested.current)requested.current=''
    }
    setPending('')
  }
  const previous=signingModels.find(model=>model.id===last)
  return <section className="signingModel" aria-labelledby="modelTitle">
    <h3 id="modelTitle">Signing model</h3>
    {saved&&<>
      <select aria-labelledby="modelTitle" aria-describedby="modelHint modelStatus" value={pending||saved}
        onChange={e=>void choose(e.target.value)}>
        {signingModels.map(model=><option key={model.id} value={model.id}>{model.name} · {model.benefit}</option>)}
      </select>
      <p id="modelHint">In tests, View scored best on short messages and Gaze on long clips.
        Your choice applies to the next session in the editor or signing bar.</p>
    </>}
    <p id="modelStatus" role="status">{error||(!saved?'Loading models…':pending?'Saving…':
      last&&last!==saved?'Last session used '+(previous?.name||'a different model')+'.':'')}</p>
  </section>
}

function Settings({app,current,update,close,pending,saved}:{app:Platform,current:string,update:(v:string)=>void,close:()=>void}&SetupNotice){
  const [keys,setKeys]=useState('')
  const [automatic,setAuto]=useState<boolean>()
  const [preview,setPreview]=useState<boolean>()
  const [mascot,setMascot]=useState<boolean>()
  const [autoFrame,setAutoFrame]=useState<boolean>()
  const [sounds,setSounds]=useState<boolean>()
  const [dismissSeconds,setDismissSeconds]=useState<number>()
  const [usage,setUsage]=useState('')
  const sheet=useRef<HTMLDialogElement>(null)
  async function showSettings(){
    notify('')
    sheet.current?.showModal()
    if(app.diveMascot)void app.diveMascot().then(setMascot).catch(()=>notify('Couldn’t read the mascot setting.'))
    if(app.preview){
      setPreview(undefined)
      void app.preview().then(setPreview).catch(()=>notify('Couldn’t read your preview setting.'))
    }
    if(app.autoFrame){
      setAutoFrame(undefined)
      void app.autoFrame().then(setAutoFrame).catch(()=>notify('Couldn’t read your framing setting.'))
    }
    if(app.dismissSeconds){
      setDismissSeconds(undefined)
      void app.dismissSeconds().then(setDismissSeconds).catch(()=>notify('Couldn’t read the auto-hide setting.'))
    }
    if(app.sounds){
      setSounds(undefined)
      void app.sounds().then(setSounds).catch(()=>notify('Couldn’t read your sound setting.'))
    }
    if(app.autoSign){
      setAuto(undefined)
      try{setAuto(await app.autoSign())}catch{notify('Couldn’t read your shortcut setting.')}
    }
    if(app.localLive&&!pending)try{
      const res=await fetch('app://signflow/api/local/status',{method:'POST',signal:AbortSignal.timeout(4000)})
      if(res.ok){
        const {remaining}=await res.json()
        setUsage(remaining===null?'':remaining+' live sessions remaining.')
      }else setUsage('Couldn’t check live signing. Try again in the editor.')
    }catch{setUsage('Couldn’t check live signing.')}
  }
  useEffect(()=>{void showSettings()},[])
  useEffect(()=>{if(pending)sheet.current?.scrollTo(0,0)},[pending])
  useEffect(()=>{setKeys(current)},[current])
  const [info,notify]=useState('')
  async function save(value:string){
    if(!await app.shortcut?.(value)){notify('Unavailable. Try another shortcut.');return}
    const active=await app.currentShortcut?.()||value
    setKeys(active);update(active);notify('Saved.')
  }
  return <dialog ref={sheet} className="settingsSheet" aria-labelledby="settingsTitle" onClose={close}>
      <div className="sectionTitle"><h2 id="settingsTitle">Settings &amp; privacy</h2>
        <IconButton label="Close settings" onClick={()=>sheet.current?.close()}><X/></IconButton></div>
      {app.liveSetup&&<LiveSetup app={app} pending={pending} saved={saved}/>}
      {app.name==='Windows'&&app.signingModel&&!pending&&<SigningModel app={app}/>}
      {app.shortcut&&<section><h3>Quick signing</h3>
        <p>{current==='Double Caps Lock'?'Tap Caps Lock twice or press Ctrl + Shift + Space':current?'Press '+current:'Use your shortcut'} to open the signing bar. Wait for “Sign now” before signing. Repeat the shortcut or choose ✓ to finish and insert. Repeating while you wait cancels. You can also cancel with × or Escape.</p>
        <p>Sign when the bar turns green. While connecting, SignFlow holds video in memory and sends it in order once connected.</p>
        {app.autoSign&&<label className="autoChoice">
          <input type="checkbox" disabled={automatic===undefined} checked={!!automatic} onChange={async e=>{
            try{setAuto(await app.autoSign!(e.target.checked))}catch{notify('Couldn’t save your choice.')}
          }}/>Start live signing with the shortcut when connected</label>}
        {app.diveMascot&&<>
          <label className="autoChoice">
            <input type="checkbox" aria-describedby="mascotHint" disabled={mascot===undefined} checked={!!mascot}
              onChange={async e=>{
                try{setMascot(await app.diveMascot!(e.target.checked))}
                catch{notify('Couldn’t save your mascot setting.')}
              }}/>Show the floating Flow Dive mascot</label>
          <p id="mascotHint">With live shortcuts enabled, click the mascot to sign a command. Drag to move it or right-click to hide. Flow Dive sends the translation and recent destination to OpenAI via Cloudflare. Your screen stays on this PC.</p>
        </>}
        {app.preview&&<>
          <label className="autoChoice">
            <input type="checkbox" aria-describedby="previewHint" disabled={preview===undefined} checked={!!preview}
              onChange={async e=>{
                try{setPreview(await app.preview!(e.target.checked))}
                catch{notify('Couldn’t save your preview setting.')}
              }}/>Show my camera preview while signing</label>
          <p id="previewHint">The preview stays on until you choose Hide. Turn it back on here.</p>
        </>}
        {app.autoFrame&&<>
          <label className="autoChoice">
            <input type="checkbox" aria-describedby="framingHint" disabled={autoFrame===undefined} checked={!!autoFrame}
              onChange={async e=>{
                try{setAutoFrame(await app.autoFrame!(e.target.checked))}
                catch{notify('Couldn’t save your framing setting.')}
              }}/>Automatically frame me while signing</label>
          <p id="framingHint">When SignFlow detects a signer, it adjusts the view to keep their face and hands in frame.</p>
        </>}
        {app.sounds&&<label className="autoChoice">
          <input type="checkbox" disabled={sounds===undefined} checked={!!sounds} onChange={async e=>{
            try{setSounds(await app.sounds!(e.target.checked))}catch{notify('Couldn’t save your sound setting.')}
          }}/>Play sounds for the signing bar</label>}
        {app.dismissSeconds&&<label className="dismissChoice">Hide idle prompts and errors after
          <select value={dismissSeconds??5} disabled={dismissSeconds===undefined} aria-describedby="dismissHint"
            onChange={async e=>{
              try{setDismissSeconds(await app.dismissSeconds!(Number(e.target.value)))}
              catch{notify('Couldn’t save the auto-hide setting.')}
            }}>
            {[0,3,5,10,15,30,60].map(n=><option key={n} value={n}>{n?n+' seconds':'Never'}</option>)}
          </select>
        </label>}
        <p id="dismissHint">If you signed without selecting a field, click a text box and press Alt + Shift + Z to insert your translation.
          {app.dismissSeconds&&' After the bar hides, you have up to two minutes. Opening SignFlow or using the signing shortcut again clears the hidden translation.'}</p>
        <details><summary>Change shortcut</summary>
          <p>Use Ctrl + Shift + Space or choose a combination with Ctrl and a second modifier.</p>
          <div className="row"><input value={keys} aria-label="Global shortcut" onChange={e=>setKeys(e.target.value)}/>
            <button onClick={()=>save(keys)}>Save</button></div>
          <button className="link" onClick={()=>save('Double Caps Lock')}>Restore double Caps Lock</button>
          <p>With the default shortcut, SignFlow checks only the Caps Lock key.</p>
        </details>
        {info&&<p role="status">{info}</p>}</section>}
      {(enabled||app.name==='Windows')&&<section><h3>Camera &amp; usage</h3>
        <p>Live signing sends camera video to Sign-Speak for translation and possible training. Ask everyone in view first. Your microphone stays off.</p>
        {!app.localLive&&enabled&&<p>Live signing can use credits, even if you cancel.</p>}
        {usage&&!pending&&<p>{usage}</p>}
        {app.localLive&&<button className="link" onClick={async()=>{
          try{
            if(app.autoSign)setAuto(await app.autoSign(false))
            localStorage.removeItem('signflow:camera:1')
            notify('The shortcut won’t start your camera. The editor will ask before signing again.')
          }catch{notify('Couldn’t reset camera settings.')}
        }}>Disable camera shortcuts and ask before signing in the editor</button>}
      </section>}
      <section><h3>Your data</h3><p>Drafts stay in memory. Your saved spellings and preferences stay on this device.</p>
        {enabled&&<p>Previews and replay clips stay on this device. Clearing a draft can’t delete video already shared with Sign-Speak.</p>}
        {enabled&&!app.localLive&&<p>Phone pairing relays text through SignFlow. Viewing a passage in ASL shares the previewed text with Sign-Speak.</p>}
      </section>
      <small>SignFlow {app.version}</small>
    </dialog>
}

function Snapshot({choose}:{choose:(quote:string)=>void}){
  const [photo,setPhoto]=useState('')
  const [notice,setNotice]=useState('')
  const [value,setValue]=useState('')
  const canvas=useRef<HTMLCanvasElement>(null)
  const start=useRef<[number,number]>()
  async function capture(){
    let media:MediaStream|undefined
    try{
      media=await navigator.mediaDevices.getDisplayMedia({video:true,audio:false})
      const video=document.createElement('video')
      video.srcObject=media
      video.muted=true
      await video.play()
      const frame=document.createElement('canvas')
      frame.width=video.videoWidth
      frame.height=video.videoHeight
      frame.getContext('2d')!.drawImage(video,0,0)
      setPhoto(frame.toDataURL())
      setNotice('')
    }catch{setNotice('No snapshot taken. You can still write or sign.')}
    finally{media?.getTracks().forEach(track=>track.stop())}
  }
  useEffect(()=>{
    if(!photo)return
    const img=new Image()
    img.onload=()=>{if(canvas.current){canvas.current.width=img.width;canvas.current.height=img.height;canvas.current.getContext('2d')!.drawImage(img,0,0)}}
    img.src=photo
  },[photo])
  return <>{!photo?<button onClick={capture}><Monitor/>Local snapshot</button>:<div>
    <p>Drag to cover private details. Only text you enter below can become context. The image stays here.</p>
    <canvas ref={canvas} aria-label="Local reference image" onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);start.current=[e.nativeEvent.offsetX,e.nativeEvent.offsetY]}}
      onPointerUp={e=>{
        if(!start.current)return
        const el=e.currentTarget,[x,y]=start.current,s=el.width/el.clientWidth
        el.getContext('2d')!.fillRect(x*s,y*s,(e.nativeEvent.offsetX-x)*s,(e.nativeEvent.offsetY-y)*s)
        start.current=undefined
      }}/>
    <textarea aria-label="Exact details" value={value} onChange={e=>setValue(e.target.value)} placeholder="Type the details to keep"/>
    <button disabled={!value.trim()} onClick={()=>{choose(value);setPhoto('');setValue('')}}>Use these details</button>
    <button onClick={()=>{setPhoto('');setValue('')}}>Discard</button>
  </div>}<small role="status">{notice}</small></>
}

const webScope=location.protocol==='file:'?'SignFlow practice':location.origin
function FormSession({app,live}:{app?:Platform,live:boolean}){
  const review=useReview()
  return <SupportForm app={app} live={live} reviewBlocked={review.blocked} onReset={review.clear} camera={props=><>
    <CameraPanel {...props} review={review}/>
    <ReviewPanel review={review} text={props.text||''} busy={props.busy} live practice={false} onChange={props.onText} onResolved={props.onText}/>
  </>} extras={p=>{
    const scope=app?p.scope:webScope
    return <WritingTools key={scope} scope={scope} text={p.text} change={p.setText} applyPreference={p.applyPreference}
      disabled={p.disabled} sources={p.pin?[{quote:p.pin,source:'Pinned order'}]:[]}/>
  }}/>
}
export function Workspace(){
  const [form,setForm]=useState(false)
  const [compare,setCompare]=useState(false)
  const [reset,setReset]=useState(0)
  const [live,setLive]=useState(!window.platform?false:enabled)
  const app=window.platform
  const [tour,open]=useState(firstVisit)
  const [dive,setDive]=useState(false)
  const [settings,setSettings]=useState(false)
  const [pendingRestart,setPendingRestart]=useState('')
  const [shortcut,update]=useState('')
  const [warning,warn]=useState('')
  const take=useRef<(s:string)=>boolean>()
  useEffect(()=>{
    const refresh=()=>app?.currentShortcut?.().then(update).catch(()=>update(''))
    refresh()
    window.addEventListener('focus',refresh)
    return ()=>window.removeEventListener('focus',refresh)
  },[app])
  function launchTour(){
    if(document.querySelector('.capture[data-active=true], .phoneWriter.isActive')){
      warn('Close the preview or finish your take before starting the tour.');return
    }
    warn('');open(true)
  }
  const tourButton=<button className="link tourButton" onClick={launchTour}>{app&&<BookOpen/>}Quick tour</button>
  return <div id="workspace" className={'workspace '+(app?'panel '+app.name.toLowerCase():'demo')}>
    {app?<><header className="panelHeader"><Brand/><span className="row">{tourButton}<IconButton label="Settings & privacy" onClick={()=>setSettings(true)}><Settings2/></IconButton></span></header>
      {dive&&<FlowDive app={app} pending={pendingRestart} close={()=>setDive(false)}/>}
      {settings&&<Settings app={app} current={shortcut} update={update} close={()=>setSettings(false)} pending={pendingRestart} saved={setPendingRestart}/>}
      {app.liveSetup&&!tour&&(!enabled||pendingRestart)&&<div className="setupPrompt">
        <span>{pendingRestart?'Restart needed':'Practice mode'}</span>
        <button className="link" onClick={()=>setSettings(true)}>{pendingRestart?'Review changes':'Live signing settings'}<ArrowRight/></button>
      </div>}
      <div className="tabs"><button aria-pressed={!form} onClick={()=>setForm(false)}>Dictation</button>
        {app.diveStart&&<button className="openDive" aria-haspopup="dialog" onClick={()=>setDive(true)}>Flow Dive</button>}
        <button aria-pressed={form} onClick={()=>setForm(true)}>Support form</button></div></>:
    <div className="bar">
      <span className="mode"><span/>{live?'Signing':'Scripted practice'}</span>
      <div className="tabs">
        <button aria-pressed={!compare&&!form} onClick={()=>{setForm(false);setCompare(false)}}><Mail/>Email reply</button>
        <button aria-pressed={compare&&!form} onClick={()=>{setForm(false);setCompare(true)}}><MessagesSquare/>AI prompt</button>
        <button aria-pressed={form} onClick={()=>setForm(true)}>Support form</button>
      </div>
      <div className="row">
      {tourButton}
      {enabled&&<button className="link" onClick={()=>setLive(!live)}><Video/>{live?'Practice':'Live signing'}</button>}
      <button className="link" onClick={()=>setReset(reset+1)}><RotateCcw/>Reset</button>
      </div>
    </div>}
    {warning&&<p role="status" className="notice">{warning}</p>}
    {form?<FormSession key={String(live)+reset} app={app} live={live&&!pendingRestart}/>:
      <Session key={String(compare)+live+reset} {...{app,compare,shortcut,take}} live={live&&!pendingRestart}/>}
    {tour&&<Tour shortcut={shortcut} close={()=>{open(false);window.dispatchEvent(new Event('signflow:allowance'))}}
      acceptDraft={live&&!form?s=>take.current?.(s)??false:undefined}/>}
  </div>
}

function Session({app,compare,live,shortcut,take}:{app?:Platform,compare:boolean,live:boolean,shortcut:string,take:{current?: (s:string)=>boolean}}){
  const review=useReview()
  const sample=!app&&!live
  const report=useTakeReport()
  const appendTo=useRef<Draft>()
  const [history]=useState(()=>{const h=new History();if(sample)h.reset(direct(compare?comparison:invitation));return h})
  const [epoch,setEpoch]=useState(0)
  const [,render]=useState(0)
  const [original,setOriginal]=useState(history.current.text)
  const [corrected,setCorrected]=useState('')
  const [context,setContext]=useState<Evidence[]>([])
  const [scene,setScene]=useState(0)
  const [who,setWho]=useState('Maya')
  const [showSource,inspect]=useState('')
  const [notice,notify]=useState('')
  const [destination,setDestination]=useState('')
  const [busy,setBusy]=useState(false)
  const [writing,setWriting]=useState(false)
  const [done,setDone]=useState(false)
  const [selection,select]=useState<Interval>()
  const [piece,setPiece]=useState<Interval>()
  const instructionReview=useReview()
  const [editing,setEditing]=useState<Interval>()
  const [instruction,setInstruction]=useState('')
  const [keptDate,keepDate]=useState(-1)
  const [proposal,setProposal]=useState<{revision:number,next:Draft,before:string[],diff?:string[],source?:string}>()
  const [diff,setDiff]=useState<string[]>()
  const [manual,setManual]=useState('')
  const [passage,setPassage]=useState<Origin & {verify?:()=>Promise<boolean>}>({})
  const [approved,approveSource]=useState<Question>()
  const threadBound=useRef(false)
  const [incoming,share]=useState('')
  const [searching,search]=useState(false)
  const [prompt,askAbout]=useState('')
  const [incomingSource,setIncomingSource]=useState<Origin>()
  const [arrived,arrive]=useState(false)
  const [latest,ask]=useState<Question>()
  const [binding,bind]=useState<'original'|'updated'|'copy'>()
  const [approval,approve]=useState(-1)
  const [scriptPending,wait]=useState(false)
  const generation=useRef(0)
  const capture=useRef<Evidence[]>()
  const pending=!!latest&&!!approved
  const held=pending||scriptPending
  const needsApproval=!!binding&&(binding==='copy'||approval!==history.revision)
  const switched=approved&&latest?rebind(history.current,approved,latest):undefined
  function forgetQuestion(keepCopyOnly=false){
    generation.current++
    capture.current=undefined
    // Keep the safeguard across repeated tab changes until the draft is
    // cleared or deliberately replaced. Dropping the source is not approval.
    threadBound.current=keepCopyOnly
    wait(false);approveSource(undefined);ask(undefined);bind(keepCopyOnly?'copy':undefined);approve(-1)
    share('');setPassage({});search(false);askAbout('');setIncomingSource(undefined);app?.clearSources?.()
  }
  useEffect(()=>()=>{generation.current++},[])
  function signReply(){
    notify(app?'Check your destination before inserting your signed reply.':'Sign your reply, then review the destination.')
    document.querySelector<HTMLInputElement>('.capture input[type=password]')?.focus()
  }
  const [reference,setReference]=useState('Pasted text')
  const [typing,setTyping]=useState(!sample)
  const box=useRef<HTMLTextAreaElement>(null)
  const reply=useRef<HTMLTextAreaElement>(null)
  const lock=useRef(false)
  const target=useRef({a:0,b:0,value:''})
  const draft=history.current
  const {text,choices}=draft
  const author=compare?'assistant':who
  const used=context.length>0
  const label=app?destination:compare?'AI prompt':author+'’s reply'
  // Compare an applied edit to the actual preceding draft (which may
  // include approved context), and group consecutive keystrokes together.
  const [baselines]=useState(()=>new WeakMap<Draft,{text:string,typing:boolean}>())
  const baseline=baselines.get(draft)?.text
  const changed=baseline&&baseline!==text?changes(baseline,text):[]
  const dates=keptDate===history.revision?[]:weekdayConflicts(text)
  const blockedDraft=!!proposal||!!editing||dates.length>0
  const active=!!selection&&selection.revision===history.revision&&selection.a<selection.b
  const editable=!(busy||writing||review.blocked||piece||held||proposal||editing)
  const canPlace=editable&&!blockedDraft&&!done&&!!text.trim()&&!choices.length&&!piece&&!needsApproval&&!!destination
  const caret=useCaret(app,history.revision,()=>{
    setDestination('');notify('Placement canceled. Your draft is still here. Retarget or copy it.')
  },canPlace||writing)
  const scope=app?app.name==='Chrome'?app.scope?.()||'':destination.split(' - text field')[0]:webScope
  function closeSelection(){
    instructionReview.clear()
    setInstruction('')
    setEditing(undefined)
  }
  function receive(s:string){
    report.finish()
    const prefix=appendTo.current
    appendTo.current=undefined
    if(prefix){
      capture.current=undefined
      if(history.current!==prefix)return
      const n=prefix.text.length
      const joined=replace(prefix,n,n,(n?' ':'')+s)
      setOriginal(joined.text);setCorrected('');commit(joined);setDone(false)
      return
    }
    if(searching){
      capture.current=undefined
      askAbout(s)
      return
    }
    if(piece){capture.current=undefined;revise(piece,s)}
    else{
      const evidence=(capture.current??context).filter(e=>e.id!=='incoming'&&e.id!=='vocab')
      capture.current=undefined
      const next=compose(s,evidence)
      if(removedLocks(history.current,next).length){
        propose(next,{source:s})
      }else{
        setCorrected('');setOriginal(s)
        if(review.last?.raw&&s!==review.last.raw)report.correct(next)
        commit(next)
      }
    }
    setDone(false)
  }
  useEffect(()=>{
    take.current=s=>{
      if(!editable||done||searching||history.current.text.trim())return false
      receive(s);return true
    }
    return ()=>{take.current=undefined}
  })
  const slots=(number:number)=>mailbox[number].map((t,i)=>(i+1)+'. '+t).join('\n')
  const sources=(n:number)=>[...times('Maya',slots(n===2?0:n)),...(n===2?times('Kai',slots(2)):[])]
  function practiceQuestion(n:number,updated=false){
    return question('Maya',updated?updateText:opening+'\n'+slots(n),{identity:'practice:maya-workshop'})
  }
  function shareQuestion(next:Question){
    if(approved&&!differs(approved,next)){
      approveSource(next)
      notify('The invitation is unchanged. Your draft is still here.')
      return
    }
    if(approved&&(busy||scriptPending||text.trim())){
      ask(next);approve(-1);notify('')
      if(app){setDestination('');app.reset()}
    }else if(!busy){
      useContext(next.options,undefined,next)
    }
  }
  function newMessage(){
    arrive(true)
    if(approved)shareQuestion(practiceQuestion(0,true))
    if(scriptPending){
      const stamp=generation.current
      setTimeout(()=>{if(generation.current===stamp)finishScript()},750)
    }
  }
  function startScript(){
    const source=practiceQuestion(0)
    generation.current++
    useContext(source.options,undefined,source)
    report.begin('script',source.options.length)
    capture.current=source.options
    wait(true)
  }
  function finishScript(){
    generation.current++
    wait(false)
    receive(invitation)
  }
  function resolveQuestion(updated:boolean){
    if(!approved||!latest||busy||review.blocked||scriptPending||writing)return
    const chosen=updated?latest:approved
    if(updated&&!switched)return
    report.choose(updated)
    history.reset(switched&&updated?switched:draft)
    approveSource(chosen);setContext(chosen.options);share(chosen.body);setIncomingSource(undefined);search(false);askAbout('')
    ask(undefined);approve(-1);redraw();setTyping(!history.current.spans.length)
    if(app){setDestination('');app.reset()}
    bind(app&&!updated&&!chosen.verifySource?'copy':updated?'updated':'original')
  }
  function redraw(){
    setProposal(undefined)
    if(editing)closeSelection()
    select(undefined);inspect('');notify('');setDiff(undefined);setPiece(undefined);setTyping(true)
    render(n=>n+1)
  }
  // Keep the original history entry and its source links until explicit approval.
  function propose(next:Draft,options:{typing?:boolean,diff?:string[],approved?:boolean,source?:string}={}){
    const lost=removedLocks(history.current,next)
    if(lost.length&&!options.approved){
      const before=lost.map(s=>history.current.text.slice(s.start,s.end))
      setPiece(undefined)
      if(editing)closeSelection()
      setProposal({revision:history.revision,next,before,diff:options.diff,source:options.source})
      return
    }
    if(next.text!==history.current.text)report.correct(next)
    const prior=baselines.get(history.current)
    const text=options.typing&&prior?.typing&&prior.text?prior.text:history.current.text
    baselines.set(next,{text,typing:!!options.typing})
    if(options.source!==undefined){setOriginal(options.source);setCorrected('')}
    else if(corrected||!options.typing)setCorrected(next.text)
    if(options.typing){history.push(next);redraw()}
    else commit(next)
    if(options.diff)setDiff(options.diff)
  }
  function commit(d:Draft){
    history.push(d)
    redraw()
    setTyping(!d.spans.length)
  }
  function useContext(items:Evidence[],chosen?:string,q?:Question){
    search(false);askAbout('');setIncomingSource(undefined)
    if(!items.length)forgetQuestion(binding==='copy'&&!!text.trim())
    else{
      threadBound.current=!!q
      approveSource(q);share(q?.body||'');ask(undefined);bind(undefined);approve(-1)
    }
    const preserve=!items.length&&!!approved&&text!==compose(original,approved.options).text
    const raw=preserve?text:corrected||original||text
    if(!original)setOriginal(raw)
    setContext(items)
    const next=compose(raw,items.filter(e=>e.id!=='vocab'),chosen)
    if(!app)setWho(items.find(item=>next.spans.some(s=>s.id===item.id))?.source==='Kai'?'Kai':'Maya')
    history.reset(next)
    redraw()
    setTyping(!next.spans.length)
    if(items.length&&!next.spans.length&&!next.choices.length&&!compare)notify('Context ready. Only matching requests use these details.')
  }
  async function aim(){
    setDestination('')
    try{
      const name=await app!.target()
      setDestination(name)
      setDone(false)
      notify(app?.name==='Windows'?'':'Destination ready. Review before inserting.')
    }catch{notify('No supported field. Focus a plain text box and retarget, or use Copy.')}
  }
  useEffect(()=>app?.onTarget?.(aim),[])
  useEffect(()=>app?.onChange?.(()=>{
    review.clear()
    report.clear();appendTo.current=undefined
    const protect=threadBound.current&&!!history.current.text.trim()
    forgetQuestion(protect)
    setBusy(false)
    setProposal(undefined)
    closeSelection()
    setPiece(undefined)
    setDestination('')
    setContext(items=>items.filter(e=>e.id==='A'||e.id==='B'))
    setManual('')
    setReference('Pasted text')
    setEpoch(n=>n+1)
    inspect('')
    notify(protect?'Tab changed. The original conversation can no longer be verified.':'Tab changed. Review your draft and target a field on the new page.')
  }),[])
  function clear(){
    review.clear()
    report.clear();appendTo.current=undefined
    forgetQuestion()
    app?.reset()
    setEpoch(n=>n+1)
    history.reset(direct(''))
    setDestination('');setOriginal('');setCorrected('');setContext([]);setManual('');setReference('Pasted text');setDone(false)
    redraw()
    notify('Draft and context cleared.')
  }
  function revise(range:Interval,value:string){
    if(range.revision!==history.revision)return
    const next=replace(history.current,range.a,range.b,value)
    propose(next,{diff:[history.current.text.slice(range.a,range.b),value]})
  }
  function fix(){
    if(!text)return
    const a=Math.max(0,text.lastIndexOf('. ')+2)
    const range=active?selection!:{a:a===1?0:a,b:text.length,revision:history.revision}
    if(sample)revise(range,correction)
    else setPiece(range)
  }
  async function copyDraft(){
    try{await navigator.clipboard.writeText(text);notify('Copied to clipboard.')}
    catch{notify('Clipboard unavailable. Select your draft to copy manually.')}
  }
  async function insert(){
    if(!editable||blockedDraft||lock.current||done||!text.trim()||choices.length||needsApproval||caret.blocked)return
    lock.current=true
    setWriting(true)
    try{
      if(app){
        const proofs=[approved?.verifySource,incomingSource?.verifySource].filter(Boolean)
        if(proofs.length&&!(await Promise.all(proofs.map(verify=>verify!().catch(()=>false)))).every(Boolean)){
          bind('copy');setDestination('');app.reset();return
        }
        const ok=await app.insert(text)
        if(!ok&&app.caret?.state()==='lost'){
          notify('The cursor moved. Place it again in the original draft or use Copy.');return
        }
        setDestination('')
        if(!ok)throw Error()
      }else{
        const el=reply.current!,t=target.current
        if(el.value!==t.value||el.selectionStart!==t.a||el.selectionEnd!==t.b)throw Error()
        el.setRangeText(text,t.a,t.b,'end')
        el.focus({preventScroll:true})
      }
      review.clear()
      setDone(true)
      forgetQuestion()
      setContext([])
      notify('Inserted once. Nothing was sent.')
    }catch{notify('Destination changed or unavailable. Check the field before retargeting or copying.')}
    finally{lock.current=false;setWriting(false)}
  }
  function setPin(id:string,source:string,quote:string){
    useContext([...context.filter(x=>x.id!==id&&['A','B'].includes(x.id)),pin(id,source,quote)])
    setManual('')
  }
  async function selected(){
    try{
      const {source,quote,verify,identity,verifySource}=await app!.selection!()
      if(!quote)throw Error()
      setPassage({verify,identity,verifySource});setManual(quote);setReference(source);notify('Check the selection before using it.')
    }catch{notify('Select ordinary page text and click the extension icon on that tab, or paste details here.')}
  }
  function findIn(body:string){
    share(body);search(true);askAbout('')
    if(!app)setContext([pin('incoming','Practice policy',body)])
  }
  function includeLine(line:string){
    if(!editable||done||!line.trim()||text.includes(line))return
    const next=replace(draft,text.length,text.length,(text?(text.endsWith(' ')?'':' '):'')+line)
    commit(next)
    notify('Added to your draft. Undo removes it.')
  }
  const info=context.find(x=>x.id===showSource)
  const spans=draft.spans.filter(s=>context.some(e=>e.id===s.id))
  const slotsView=(n:number,name:string)=><div key={name}>
    {name!=='Maya'&&<b>Kai · Another invitation</b>}
    <div className="times">{mailbox[n].map((t,i)=><div key={t} className={spans.some(s=>context.find(c=>c.id===s.id)?.lock===t)?'chosen':''}><span>{i+1}</span>{t}</div>)}</div>
  </div>
  return <div className="columns">
    {!app&&<section className="source" aria-label="Practice destination">
      <div className="sectionTitle">
        <div className="eyebrow">{compare?<Pin/>:<Mail/>}{compare?'Product tabs':'Inbox'}</div>
        {!compare&&<label className="picker"><RefreshCw/> {['Change times','New times','Two invitations','Returns policy'][scene]} <ChevronDown/>
          <select aria-label="Invitation" value={scene} disabled={!editable} onChange={e=>{
            const n=Number(e.target.value);setScene(n)
            arrive(false);share('')
            if(n===3||scene===3){
              forgetQuestion();setContext([]);setCorrected('');setWho(n===3?'Support':'Maya')
              const raw=n===3||live?'':invitation
              setOriginal(raw);history.reset(direct(raw));redraw();review.clear()
            }else if(used){
              const next=n!==2?practiceQuestion(n):undefined
              useContext(next?.options??sources(n),undefined,next)
            }
            else setWho('Maya')
            setDone(false);target.current={a:0,b:0,value:''}
            if(reply.current)reply.current.value=''
          }}><option value="0">Original times</option><option value="1">Change times</option><option value="2">Two invitations</option><option value="3">Returns policy</option></select>
        </label>}
      </div>
      {compare?<><h3>Compare two products</h3><p>Pin the exact names and prices to include in your prompt.</p>
        {products.map((quote,i)=>{
          const id=i?'B':'A', on=context.some(x=>x.id===id)
          return <div className="product" key={id}><div><small>Tab {i+1}</small><strong>{quote}</strong></div><button disabled={done||!editable} aria-pressed={on} onClick={()=>on?useContext(context.filter(e=>e.id!==id)):setPin(id,'Tab '+(i+1),quote)}>{on?<Check/>:<Pin/>}{on?'Pinned':'Pin'} {id}</button></div>
        })}</>:scene===3?<div className="policyIntro">
          <h3>Returns policy</h3><small>Practice passage · Customer support</small><p>{policy}</p>
          {!used&&!done&&<button onClick={()=>findIn(policy)} disabled={!editable}><ScanText/>Use this passage</button>}
        </div>:<>
        <h3>Workshop planning</h3>
        <div className="sender"><Avatar/><div><b>Maya Chen</b><small>to me</small></div><time>10:24 AM</time></div>
        <p>Hey! Which of these times works for you?</p>
        {slotsView(scene===2?0:scene,'Maya')}
        {live&&!busy&&<AvatarReader key={scene} text={'Hey! Which of these times works for you?\n'+slots(scene===2?0:scene)} onReply={signReply}/>}
        {scene===2&&slotsView(2,'Kai')}
        {arrived&&<div className="followUp"><small>Maya Chen · Just now</small><p>{updateText}</p></div>}
        {scene===0&&!done&&!arrived&&<div className="messageDemo">
          {sample&&<small>Scripted walkthrough · No camera</small>}
          {sample&&!scriptPending&&text===invitation&&!used&&<button className="link" onClick={startScript} disabled={!editable}>
            <Hand/>Start scripted take</button>}
          {scriptPending&&<p role="status">Waiting for the scripted result. Add Maya’s message now.</p>}
          <button disabled={writing||!!piece||review.blocked||!!proposal||!!editing} onClick={newMessage}><Mail/>New message arrives</button>
          {scriptPending&&<button className="link" onClick={finishScript}>Finish without update</button>}
        </div>}
        {sample&&used&&!held&&!done&&!arrived&&scene===0&&<button className="link shareCall" disabled={!editable}
          onClick={()=>share('Call us to confirm.')}>Share “Call us to confirm”</button>}
      </>}
      <div className="destination">
        <Reply/><textarea ref={reply} rows={2} aria-label={'Reply to '+author} placeholder={compare?'Ask the assistant…':'Reply to '+author+'…'} onInput={()=>{if(!done)notify('Reply changed. Retarget before inserting.')}}/>
      </div>
      {notice.includes('etarget')&&<button onClick={()=>{const el=reply.current!;target.current={a:el.selectionStart,b:el.selectionEnd,value:el.value};notify('Reply retargeted.')}}>Retarget reply</button>}
    </section>}
    <section className="editor" aria-label="SignFlow editor">
      {app?<>{app.name==='Chrome'?<div className="target">
          <b><MousePointer2/>{destination||'Choose a text field'}</b>
          <button onClick={aim} disabled={!editable}>{destination?'Retarget field':'Target field'}</button>
          {!destination&&<p>Click where you want to write, then choose Target field.</p>}
        </div>:(live||!app.liveSetup||destination)&&<div className="quickHint">
          <Keyboard/><span>{destination||'Sign in another app'}</span>
          {!destination&&(shortcut==='Double Caps Lock'?<span className="chord"><kbd>Caps Lock</kbd> × 2</span>:
            <kbd>{shortcut||'Set a shortcut'}</kbd>)}
        </div>}
        <details><summary>Context {used?'· '+context.length+' selected':''}</summary>
          <fieldset disabled={done||writing||held||!!piece||review.blocked||!!proposal||!!editing||(busy&&!approved)}>
          <p>{approved?'Share a changed invitation here to compare it.':'Paste a message or reference to use in this draft.'}</p>
          <div className="row">{app.selection&&<button onClick={selected}><ScanText/>Preview selection</button>}
          {app.selection&&typeof navigator.mediaDevices?.getDisplayMedia==='function'&&<Snapshot key={epoch} choose={q=>{setPassage({});setManual(q);setReference('Local reference')}}/>}</div>
          <textarea rows={3} value={manual} onChange={e=>{setPassage({});setManual(e.target.value);setReference('Pasted text')}} aria-label="Context" placeholder="Paste a product or two times like Friday at 3 PM"/>
          {live&&<AvatarReader text={manual} verify={passage.verify} onReply={signReply}/>}
          <div className="row"><button disabled={times(reference,manual).length!==2} onClick={()=>{shareQuestion(question(reference,manual,passage));setManual('')}}>{approved?'Refresh invitation':'Use two times'}</button>
          {!busy&&<button disabled={!manual.trim()} onClick={()=>{
            share(manual);setIncomingSource(passage);threadBound.current=true;askAbout('');setManual('')
            setContext([...context.filter(e=>e.id!=='incoming'),pin('incoming',reference,manual)])
          }}>Use incoming text</button>}
          {['A','B'].map(id=><button key={id} disabled={busy||!manual.trim()} onClick={()=>setPin(id,reference,manual.trim())}>Pin {id}</button>)}
          <button disabled={busy||!manual.trim()} onClick={()=>{setContext([...context.filter(c=>c.id!=='vocab'),pin('vocab',reference,manual.trim())]);setManual('')}}>Use spelling source</button>
          <button disabled={busy} onClick={()=>{setManual('');setReference('Pasted text');useContext([]);setEpoch(n=>n+1)}}>Off</button></div>
          {context.map(e=><p key={e.id}>{e.id} · {e.source} · {e.lock}</p>)}
          </fieldset>
        </details>
      </>:<div className="sectionTitle">
        <div className="editorBrand"><Mark size={25}/>SignFlow</div>
        {!compare&&<button className="toggle" role="switch" aria-checked={used} disabled={!editable||done} onClick={()=>{
          if(scene===3){
            if(used){forgetQuestion();setContext([])}
            else findIn(policy)
          }else if(used)useContext([])
          else if(scene===2)useContext(sources(scene))
          else shareQuestion(practiceQuestion(scene,arrived))
        }}>Use context<span/></button>}
      </div>}
      {app&&used&&incoming&&!done&&!pending&&<button className="link" disabled={!editable}
        onClick={()=>{search(!searching);askAbout('')}}>{searching?'Back to dictation':'Sign to find'}</button>}
      {searching&&incoming&&!held&&!done&&<Find body={incoming} prompt={prompt} ask={askAbout}
        disabled={!editable||!!choices.length} live={live} practice={sample} apply={line=>{includeLine(line);search(false);askAbout('')}}/>}
      {scene===3&&used&&!searching&&!done&&<button className="link" disabled={!editable} onClick={()=>findIn(policy)}>Find another answer</button>}
      {editing&&<div className="notice" role="status">Edit selection · {live?'Sign or type an editing request.':'Type an editing request.'} You’ll review the change before applying it.</div>}
      {live&&(!held||busy||review.blocked)&&<CameraPanel inhibit={!!proposal} key={'camera-'+epoch} allowContinuation={!searching&&!editing} recordingCues draftRevision={history.revision} onFinal={report.finish}
        onCaptureStart={append=>{
          appendTo.current=append?history.current:undefined
          capture.current=editing?undefined:context.map(e=>({...e}))
          report.begin('live',capture.current?.length??0)
        }} busy={busy} setBusy={setBusy} help={app?.cameraHelp} replacing={!!piece} review={editing?instructionReview:review} piece={piece} abort={()=>{report.clear();appendTo.current=undefined;capture.current=undefined;setPiece(undefined)}} onText={editing?setInstruction:receive}/>}
      {editing&&<ReviewPanel review={instructionReview} text={instruction} busy={busy} live={live} practice={false} onChange={setInstruction} onResolved={setInstruction}/>}
      {!proposal&&!editing&&(!done||review.pending)&&<ReviewPanel review={review} text={text} revision={history.revision} busy={busy||writing||!!piece&&!review.pending||held&&!review.pending}
        live={live} practice={sample&&!compare&&scene!==3} onExample={()=>report.begin('script',context.length,true)} onChange={s=>propose(edited(draft,s))} onResolved={receive}/>}
      {piece&&!review.blocked&&<div className="notice">Replace “{text.slice(piece.a,piece.b)}” with your next take. <button className="link" disabled={busy} onClick={()=>setPiece(undefined)}>Cancel edit</button></div>}
      {app&&!live&&<div className="hint"><p>Type a draft or start with an example.</p>
        {!text&&<button className="link" onClick={()=>{const s=context.some(e=>e.id==='A')?comparison:invitation;setOriginal(s);commit(compose(s,context))}}>Use an example</button>}
      </div>}
      {report.panel(draft,done)}
      {scriptPending&&<div className="notice" role="status">Scripted take · Final text pending…</div>}
      {original&&!scriptPending&&(!app||text!==original||!!choices.length)&&<div className="transcript">
        <div className="sectionTitle"><div className="eyebrow">{sample?<Hand/>:<Video/>}{review.last?.raw&&review.last.raw!==original?'Reviewed text':sample?'Sample translation':live?'Translation':'Original text'}</div>
          {text!==original&&!choices.length&&<button className="link" disabled={!editable||done} onClick={()=>{setCorrected('');commit(direct(original))}}>Restore</button>}</div>
        <p>“{original}”</p>
      </div>}
      {pending&&<QuestionChange from={approved} to={latest} canSwitch={!!switched} choose={resolveQuestion}
        disabled={scriptPending||busy||review.blocked||writing||!!proposal} cancel={()=>{ask(undefined);bind('copy');notify('')}}/>}
      {!held&&!done&&used&&incoming&&!searching&&<WrittenAlternative key={'written-'+incoming} incoming={incoming} text={text}
        disabled={!editable||!!choices.length} add={includeLine}/>}
      {choices.length>0&&<div className="notice"><b>Which invitation?</b>{choices.map(c=><button disabled={!editable} key={c.id} onClick={()=>useContext(context,c.id)}>{c.source} · {c.lock}</button>)}</div>}
      <div className="draftTitle">
        <strong>Your draft</strong>
        <div className="row">
          <IconButton label="Undo" disabled={!editable||!history.past.length||done} onClick={()=>{history.undo();if(corrected)setCorrected(history.current.text);redraw();setTyping(false)}}><Undo2/></IconButton>
          <IconButton label="Redo" disabled={!editable||!history.future.length||done} onClick={()=>{history.redo();if(corrected)setCorrected(history.current.text);redraw();setTyping(false)}}><Redo2/></IconButton>
          {app&&<IconButton label="Clear draft" onClick={clear} disabled={!editable}><Trash2/></IconButton>}
        </div>
      </div>
      <div className="editbox" aria-busy={scriptPending}>
        {scriptPending?<p>Waiting for the final translation…</p>:!typing&&spans.length?<div className="preview">
          {spans.map((span,i)=><span key={span.id}>{text.slice(spans[i-1]?.end||0,span.start)}<button className="sourced" onClick={()=>inspect(showSource===span.id?'':span.id)}>{text.slice(span.start,span.end)}</button></span>)}
          {text.slice(spans.at(-1)!.end)}
        </div>:<textarea ref={box} rows={3} aria-label="Your draft" placeholder="Review or type your text here…" readOnly={!editable||!!piece||!!choices.length||done}
          value={text} onChange={e=>propose(edited(draft,e.target.value),{typing:true})} onSelect={e=>select({a:e.currentTarget.selectionStart,b:e.currentTarget.selectionEnd,revision:history.revision})}/>}
        <div className="editTools">
          {!!spans.length&&<button className="link" disabled={!editable} onClick={()=>{setTyping(!typing);requestAnimationFrame(()=>box.current?.focus())}}>{typing?<><Eye/>Sources</>:<><Pencil/>Edit</>}</button>}
          {!searching&&active&&editable&&!done&&!choices.length&&<button className="link" onClick={()=>{
            instructionReview.clear()
            setInstruction('')
            setEditing(selection)
          }}><Pencil/>Edit selection</button>}
          {(!compare&&!searching&&(sample&&scene!==3||live&&!!text))&&<button className="link" onClick={fix} disabled={!editable||done||!!choices.length||!!piece||!text||!active&&!sample}><RefreshCw/>{active?'Re-sign selection':sample?'Re-sign last sentence':'Re-sign selection'}</button>}
          {app&&!live&&text&&used&&<button className="link" disabled={!editable||done} onClick={()=>{setOriginal(text);commit(compose(text,context))}}>Apply context</button>}
        </div>
      </div>
      {editing&&<SelectionEdit selected={text.slice(editing.a,editing.b)} instruction={instruction} change={setInstruction}
        blocked={busy||instructionReview.blocked} cancel={closeSelection} apply={value=>revise(editing,value)}/>}
      {proposal&&<LockDecision before={proposal.before} after={proposal.next.text} keep={()=>setProposal(undefined)}
        apply={()=>{
          if(history.revision===proposal.revision)propose(proposal.next,{diff:proposal.diff,approved:true,source:proposal.source})
          else setProposal(undefined)
        }}/>}
      {!!dates.length&&!done&&!proposal&&!editing&&!review.blocked&&!scriptPending&&<DateWarning dates={dates} disabled={!editable}
        keep={()=>keepDate(history.revision)} edit={date=>{
          setTyping(true)
          requestAnimationFrame(()=>{box.current?.focus();box.current?.setSelectionRange(date.start,date.end)})
        }}/>}
      {info&&<div className="notice"><Link2/> {info.source} · {info.quote}</div>}
      {diff&&<div className="notice"><del>{diff[0]}</del> <ins>{diff[1]}</ins></div>}
      {!!changed.length&&!done&&<small>Review changes · {changed.join(', ')}</small>}
      {sample&&!compare&&!used&&!done&&!diff&&text===invitation&&<button disabled={!editable} className="suggest" onClick={()=>scene===2?useContext(sources(scene)):shareQuestion(practiceQuestion(scene,arrived))}><Link2/>Use the invitation to resolve “the second one”<ArrowRight/></button>}
      {compare&&!done&&<small>{context.length===2?'Inspect either highlighted product before inserting.':'Pin both products to include their details.'}</small>}
      {notice&&<div className="notice" role="status">{notice}</div>}
      {binding&&!pending&&!done&&(binding==='copy'?<div className="notice" role="status">
        Insertion paused. Check the conversation and use Copy draft. Your text is still here.
      </div>:<div className="questionDecision">
        <small>{binding==='updated'?'New message':'Original message'} · {approved?.source}</small>
        {approved&&<Quote value={approved}/>}
        {needsApproval?<button disabled={!editable||blockedDraft||!text.trim()} onClick={()=>approve(history.revision)}>Approve reply</button>:<strong>Reply approved</strong>}
        {app&&!destination&&<small>Target the destination again before inserting.</small>}
      </div>)}
      {canPlace&&caret.controls}
      {(app?.name!=='Windows'||!!text||!!destination)&&<div className="actions">
        {app?.name==='Windows'&&!destination&&!done?<button className="primary" disabled={blockedDraft||held||!text.trim()||!!choices.length||busy||review.blocked||!!piece}
          onClick={copyDraft}><Copy/>Copy draft</button>:<>
        <button className="primary" disabled={!editable||blockedDraft||needsApproval||caret.blocked||done||!text.trim()||!!choices.length||!!piece||!!app&&!destination} onClick={insert}>{done?<Check/>:<ArrowDownLeft/>}{done?'Inserted':caret.ready?'Insert here':app?'Insert at cursor':'Insert into '+label}</button>
        <IconButton label="Copy draft" disabled={blockedDraft||held||!text||!!choices.length||busy||review.blocked||!!piece} onClick={copyDraft}><Copy/></IconButton></>}
      </div>}
      {!done&&<WritingTools key={'words-'+epoch+'-'+scope} scope={scope} text={text} sources={context} practice={sample&&!compare}
        disabled={!editable||!!piece||!!choices.length} change={v=>propose(edited(draft,v))}/>}
    </section>
  </div>
}

