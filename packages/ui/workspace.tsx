import {WindowsSettings,WindowsSwitch,WindowsTabs} from './windows-workspace'
import {CameraChoice} from './sign-status'
import {FileText,ClipboardList,MousePointer2,BookMarked} from 'lucide-react'
import {ScreenSettings,ContextReview,type SourceReview} from './screen-context'
import {useTakeReport} from './take-report'
import {useState,useRef,useEffect} from 'react'
import {Undo2,Redo2,RotateCcw,ArrowRight,Mail,MessagesSquare,Check,Copy,Link2,Pin,Reply,ArrowDownLeft,ScanText,ChevronDown,Pencil,Hand,Trash2,Eye,Video,RefreshCw,Settings as SettingsIcon,Keyboard,X,BookOpen} from 'lucide-react'
import {compose,direct,History,times,pin,replace,changes,removedLocks,comparison,invitation,correction,type Draft,type Evidence} from '../core/draft'
import {LockDecision} from './lock-decision'
import {question,differs,opening,updateText,edited,rebind,type Question} from '../core/conversation'
import {Quote,QuestionChange,WrittenAlternative} from './conversation'
import {policy} from '../core/find'
import {Find} from './find'
import {Tour,firstVisit} from './tour'
import {Brand,Mark,Avatar,IconButton} from './brand'
import {CameraPanel,enabled} from './camera'
import {ReviewPanel,useReview} from './review'
import {AvatarReader} from './avatar'
import {WritingTools} from './writing'
import {FlowDive} from './flow-dive'
import {MySigns} from './my-signs'
import {SupportForm} from './form'
import {recoveryShortcut,signingShortcut,type Platform,type ActionKeys} from './platform'
import {MacAccess} from './mac-permissions'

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
  const restartHint=app.name==='macOS'?'Quit SignFlow from the menu bar and reopen it.':'Quit SignFlow from the tray and open it again from Start.'
  async function restart(){
    setWorking(true)
    try{await app.restart!()}
    catch{setError(restartHint)}
    finally{setWorking(false)}
  }
  const canDisable=status==='configured'||status==='legacy'||status==='shared'||status==='unavailable'
  const disabled=status==='legacy-disabled'||status==='shared-disabled'
  return <section className="liveSetup" aria-labelledby="liveTitle">
    <h3 id="liveTitle">Live signing</h3>
    {pending?<div className="setupNotice">
      <p role="status"><strong>{pending}</strong> Copy any draft you want to keep before restarting.</p>
      {app.restart?<button className="primary" disabled={working} onClick={restart}><RefreshCw/>Restart SignFlow</button>:
        <p>{restartHint}</p>}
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
      {status==='shared'&&<p>{app.name==='Windows'?'SignFlow connects automatically.':'Live signing is on. SignFlow connects automatically. No sign-in or access code needed.'}</p>}
      {status==='practice'&&<p>This installation is offline. You can type a draft or practice with sample replies.</p>}
      {(status==='configured'||status==='legacy')&&<p>Live signing uses your existing connection. Canceled sessions can still count toward its usage limit.</p>}
      {disabled&&<>
        <p>Live signing is off. Turn it on to sign with your camera in the editor and signing bar.</p>
        <button className="primary" disabled={working}
          onClick={()=>apply(status==='shared-disabled'?'shared':'legacy')}>Re-enable live signing</button>
      </>}
      {status==='unavailable'&&<p>SignFlow couldn’t load live signing. {restartHint} You can still type and practice.</p>}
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
      <p id="modelHint">{app.name==='Windows'?'Applies to your next session in the editor or signing bar.':
        'In tests, View scored best on short messages and Gaze on long clips. Your choice applies to the next session in the editor or signing bar.'}</p>
    </>}
    <p id="modelStatus" role="status">{error||(!saved?'Loading models…':pending?'Saving…':
      last&&last!==saved?'Last session used '+(previous?.name||'a different model')+'.':'')}</p>
  </section>
}

function Settings({app,current,update,close,pending,saved}:{app:Platform,current:string,update:(v:string)=>void,close:()=>void}&SetupNotice){
  const [keys,setKeys]=useState('')
  const [actions,setActions]=useState<ActionKeys>()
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
    void app.actionKeys?.().then(setActions).catch(()=>notify('Couldn’t read your shortcuts.'))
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
  const windows=app.name==='Windows'
  async function save(value:string){
    if(!await app.shortcut?.(value)){notify('Unavailable. Try another shortcut.');return false}
    const active=await app.currentShortcut?.()||value
    setKeys(active);update(active);notify('Saved.')
    return true
  }
  const duration=app.dismissSeconds&&<label className="dismissChoice">{windows?'Hide messages after':'Hide idle prompts and errors after'}
          <select value={dismissSeconds??5} disabled={dismissSeconds===undefined} aria-describedby={windows?undefined:'dismissHint'}
            onChange={async e=>{
              try{setDismissSeconds(await app.dismissSeconds!(Number(e.target.value)))}
              catch{notify('Couldn’t save the auto-hide setting.')}
            }}>
            {[0,3,5,10,15,30,60].map(n=><option key={n} value={n}>{n?n+' seconds':'Never'}</option>)}
          </select>
        </label>
  const privacy=<>
      <section><h3 id="setting4" tabIndex={-1}>Camera &amp; usage</h3>
        <p>Live signing sends camera video to Sign-Speak for translation and possible training. Ask everyone in view first. Your microphone stays off.</p>
        {!app.localLive&&enabled&&<p>Live signing can use credits, even if you cancel.</p>}
        {!windows&&usage&&!pending&&<p>{usage}</p>}
        {app.localLive&&<button className="link" onClick={async()=>{
          try{
            if(app.autoSign)setAuto(await app.autoSign(false))
            localStorage.removeItem('signflow:camera:1')
            notify('The shortcut won’t start your camera. The editor will ask before signing again.')
          }catch{notify('Couldn’t reset camera settings.')}
        }}>Disable camera shortcuts and ask before signing in the editor</button>}
      </section>
      <section><h3>Your data</h3><p>Drafts stay in memory. Your saved spellings and preferences stay on this device.</p>
        {windows&&<p>With context off, dictation sends Ctrl+V wherever the cursor is, including password boxes and terminals. SignFlow tries to restore your clipboard. Some formats may be lost.</p>}
        {enabled&&<p>Previews and replay clips stay on this device. Clearing a draft can’t delete video already shared with Sign-Speak.</p>}
        {enabled&&!app.localLive&&<p>Phone pairing relays text through SignFlow. Viewing a passage in ASL shares the previewed text with Sign-Speak.</p>}
      </section>
  </>
  if(windows){
    function toggle(label:string,setting:Platform['autoSign'],value:boolean|undefined,update:(value:boolean)=>void){
      return setting&&<WindowsSwitch label={label} value={value} save={async next=>{
        try{update(await setting(next));notify('')}
        catch{notify('Couldn’t save your choice. Try again.')}
      }}/>
    }
    return <dialog ref={sheet} className="settingsSheet winSettings" aria-labelledby="settingsTitle" onClose={close}>
      <div className="sectionTitle"><h2 id="settingsTitle">Settings &amp; privacy</h2>
        <IconButton label="Close settings" onClick={()=>sheet.current?.close()}><X/></IconButton></div>
      <WindowsSettings change={()=>notify('')} current={current} actions={actions} saveAction={async(id,value)=>{
        try{
          const updated=await app.setActionKey?.(id,value)
          if(!updated){notify('Unavailable. Try another shortcut.');return false}
          setActions(updated);notify('Saved.');return true
        }catch{notify('Couldn’t save your shortcut. Try again.');return false}
      }} save={app.shortcut?async value=>{
        try{return await save(value)}
        catch{notify('Couldn’t save your shortcut. Try again.');return false}
      }:undefined} camera={<>
        {app.liveSetup&&<LiveSetup app={app} pending={pending} saved={saved}/>}
        {usage&&!pending&&<p>{usage}</p>}
        <section><CameraChoice/></section>
        {app.signingModel&&!pending&&<SigningModel app={app}/>}
      </>} automatic={toggle('Start the camera with the shortcut',app.autoSign,automatic,setAuto)}
      mascot={toggle('Show Nova on the desktop',app.diveMascot,mascot,setMascot)}
      display={<>
        {toggle('Show camera preview',app.preview,preview,setPreview)}
        {toggle('Keep face and hands in frame',app.autoFrame,autoFrame,setAutoFrame)}
        {toggle('Play Flowbar sounds',app.sounds,sounds,setSounds)}
        {duration}
      </>} privacy={privacy}/>
      {info&&<p className="winNotice" role="status">{info}</p>}
      <small>SignFlow {app.version}</small>
    </dialog>
  }
  return <dialog ref={sheet} className="settingsSheet" aria-labelledby="settingsTitle" onClose={close}>
      <div className="sectionTitle"><h2 id="settingsTitle">Settings &amp; privacy</h2>
        <IconButton label="Close settings" onClick={()=>sheet.current?.close()}><X/></IconButton></div>
      <nav aria-label="Jump to setting" className="sfJumps">
        {['Camera','Shortcuts','Flow Dive','Display & sound','Privacy'].map((label,i)=>
          <button key={label} className="link" onClick={()=>{
            const target=sheet.current?.querySelector<HTMLElement>('#setting'+i)
            target?.focus({preventScroll:true});target?.scrollIntoView({block:'start'})
          }}>{label}</button>)}
      </nav>
      {app.liveSetup&&<LiveSetup app={app} pending={pending} saved={saved}/>}
      {app.macPermissions&&<section><h3>macOS permissions</h3><MacAccess permissions={app.macPermissions}/></section>}
      <section><h3 id="setting0" tabIndex={-1}>Camera</h3><CameraChoice/></section>
      {app.signingModel&&!pending&&<SigningModel app={app}/>}
      {(app.shortcut||app.currentShortcut)&&<section><h3 id="setting1" tabIndex={-1}>Quick signing</h3>
        {app.name==='macOS'&&!current?<p>Signing shortcut unavailable. Choose another combination under Change shortcut.</p>:
        <p>{current==='Double Caps Lock'?'Tap Caps Lock twice or press '+signingShortcut(app.name):current?'Press '+current:'Use your shortcut'} to open the Flowbar. Wait for “Sign now” before signing. Repeat the shortcut or choose ✓ to finish and insert. Repeating while you wait cancels. You can also cancel with × or Escape.</p>}
        <p>Sign when you see the hand and “Sign now”. While connecting, SignFlow holds video in memory and sends it in order once connected.</p>
        {app.autoSign&&<label className="autoChoice">
          <input type="checkbox" disabled={automatic===undefined} checked={!!automatic} onChange={async e=>{
            try{setAuto(await app.autoSign!(e.target.checked))}catch{notify('Couldn’t save your choice.')}
          }}/>Start live signing with the shortcut when connected</label>}
        {app.shortcut&&<details><summary>Change shortcut</summary>
          <p>Use {signingShortcut(app.name)} or choose a combination with {app.name==='macOS'?'Command and Shift or Option':'Ctrl and a second modifier'}.</p>
          <div className="row"><input value={keys} aria-label="Global shortcut" onChange={e=>setKeys(e.target.value)}/>
            <button onClick={()=>save(keys)}>Save</button></div>
          <button className="link" onClick={()=>save('Double Caps Lock')}>Restore double Caps Lock</button>
          <p>With the default shortcut, SignFlow checks only the Caps Lock key.</p>
        </details>}
        <h3 id="setting2" tabIndex={-1}>Flow Dive</h3>
        {app.diveMascot&&<>
          <label className="autoChoice">
            <input type="checkbox" aria-describedby="mascotHint" disabled={mascot===undefined} checked={!!mascot}
              onChange={async e=>{
                try{setMascot(await app.diveMascot!(e.target.checked))}
                catch{notify('Couldn’t save your mascot setting.')}
              }}/>Show the floating Flow Dive mascot</label>
          <p id="mascotHint">With live shortcuts enabled, click the mascot to sign a command. Drag to move it or right-click to hide. Flow Dive sends the translation and recent destination to OpenAI via Cloudflare. {app.name==='macOS'?'Your screen stays on this Mac.':'Computer control shares the active display with OpenAI.'}</p>
        </>}
        <h3 id="setting3" tabIndex={-1}>Display &amp; sound</h3>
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
          }}/>Play sounds for the Flowbar</label>}
        {duration}
        <p id="dismissHint">If you signed without selecting a field, click a text box and press {recoveryShortcut(app.name)} to insert your translation.
          {app.dismissSeconds&&' After the bar hides, you have up to two minutes. Opening SignFlow or using the signing shortcut again clears the hidden translation.'}</p>
        {info&&<p role="status">{info}</p>}</section>}
      {privacy}
      <small>SignFlow {app.version}</small>
    </dialog>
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
  const [mySigns,setMySigns]=useState(false)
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
  const windows=app?.name==='Windows'
  const inlineDive=windows&&dive
  // On Windows My Signs is a page of its own beside Dictation and Flow Dive.
  const signsPage=windows&&mySigns
  function openDive(){
    if(windows&&document.querySelector('.capture[data-active=true], .phoneWriter.isActive')){
      warn('Close the preview or finish your take before opening Flow Dive.')
      return
    }
    warn('');setMySigns(false);setDive(true)
  }
  function showEditor(isForm:boolean){
    warn('');setDive(false);setMySigns(false);setForm(isForm)
  }
  const navigation=app&&<div className="tabs"><button aria-pressed={!inlineDive&&!signsPage&&!form} onClick={()=>showEditor(false)}><FileText/>Dictation</button>
        {app.diveStart&&<button className="openDive" aria-haspopup={windows?undefined:'dialog'} aria-pressed={windows?dive:undefined} onClick={openDive}><MousePointer2/>Flow Dive</button>}
        {windows&&app.mySigns&&<button aria-pressed={signsPage} onClick={()=>{
          if(document.querySelector('.capture[data-active=true], .phoneWriter.isActive'))return warn('Close the preview or finish your take before opening My Signs.')
          warn('');setDive(false);setMySigns(true)
        }}><Hand/>My Signs</button>}
        {!windows&&<button aria-pressed={!inlineDive&&!signsPage&&form} onClick={()=>showEditor(true)}><ClipboardList/>Support form</button>}</div>
  const editor=form?<FormSession key={String(live)+reset} app={app} live={live&&!pendingRestart}/>:
    <Session key={String(compare)+live+reset} {...{app,compare,shortcut,take}} live={live&&!pendingRestart}/>
  return <div id="workspace" className={'workspace '+(app?'panel '+app.name.toLowerCase():'demo')}>
    {app?<><header className="panelHeader"><Brand/>{app.name==='Windows'&&navigation}<span className="row">{tourButton}{app.mySigns&&!windows&&<IconButton label="My Signs" onClick={()=>{
        if(document.querySelector('.capture[data-active=true], .phoneWriter.isActive'))return warn('Close the preview or finish your take before opening My Signs.')
        warn('');setMySigns(true)
      }}><Hand/></IconButton>}<IconButton label="Settings & privacy" onClick={()=>setSettings(true)}><SettingsIcon/></IconButton></span></header>
      {dive&&!signsPage&&<FlowDive app={app} settingsOpen={settings} pending={pendingRestart} close={()=>setDive(false)}/>}
      {mySigns&&<MySigns app={app} page={signsPage} close={()=>setMySigns(false)}/>}
      {settings&&<Settings app={app} current={shortcut} update={update} close={()=>setSettings(false)} pending={pendingRestart} saved={setPendingRestart}/>}
      {app.liveSetup&&!tour&&(!enabled||pendingRestart)&&<div className="setupPrompt">
        <span>{pendingRestart?'Restart needed':'Live signing is off'}</span>
        <button className="link" onClick={()=>setSettings(true)}>{pendingRestart?'Review changes':'Live signing settings'}<ArrowRight/></button>
      </div>}
      {app.name!=='Windows'&&navigation}</>:
    <div className="bar">
      <span className="mode"><span/>{live?'Signing':'Scripted practice'}</span>
      <div className="tabs">
        <button aria-pressed={!compare&&!form} onClick={()=>{setForm(false);setCompare(false)}}><Mail/>Email reply</button>
        <button aria-pressed={compare&&!form} onClick={()=>{setForm(false);setCompare(true)}}><MessagesSquare/>AI prompt</button>
        <button aria-pressed={form} onClick={()=>setForm(true)}><ClipboardList/>Support form</button>
      </div>
      <div className="row">
      {tourButton}
      {enabled&&<button className="link" onClick={()=>setLive(!live)}><Video/>{live?'Practice':'Live signing'}</button>}
      <button className="link" onClick={()=>setReset(reset+1)}><RotateCcw/>Reset</button>
      </div>
    </div>}
    {warning&&<p role="status" className="notice">{warning}</p>}
    {windows?<div className="winEditorPage" hidden={inlineDive||signsPage}>{editor}</div>:editor}
    {tour&&<Tour shortcut={shortcut} close={()=>{open(false);window.dispatchEvent(new Event('signflow:allowance'))}}
      acceptDraft={live&&!form&&!inlineDive&&!signsPage?s=>take.current?.(s)??false:undefined}/>}
  </div>
}

function Session({app,compare,live,shortcut,take}:{app?:Platform,compare:boolean,live:boolean,shortcut:string,take:{current?: (s:string)=>boolean}}){
  const review=useReview()
  const sample=!app&&!live
  const [accessCode,code]=useState('')
  const [lookup,looking]=useState(false)
  const [needsReview,hold]=useState(false)
  const [referencePreview,previewSource]=useState<SourceReview>()
  const [sourceKey,remount]=useState(0)
  const alternate='I can make the later one. Could we do it virtually?'
  // These two rehearsed readings belong only to the offline walkthrough.
  function practice(raw:string,items:Evidence[],chosen?:string){
    if(!sample)return direct(raw)
    if(raw!==alternate||!items.length)return compose(raw,items,chosen)
    const draft=compose(invitation,items,chosen)
    if(!draft.spans.length)return direct(raw)
    const end=draft.spans[0].end
    return replace(draft,end,draft.text.length,' works for me. Could we meet online?')
  }
  const report=useTakeReport()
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
  const [proposal,setProposal]=useState<{revision:number,next:Draft,before:string[],diff?:string[],source?:string}>()
  const [diff,setDiff]=useState<string[]>()
  const [manual,setManual]=useState('')
  const [approved,approveSource]=useState<Question>()
  const [incoming,share]=useState('')
  const [searching,search]=useState(false)
  const [prompt,askAbout]=useState('')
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
    wait(false);approveSource(undefined);ask(undefined);bind(keepCopyOnly?'copy':undefined);approve(-1)
    share('');search(false);askAbout('')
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
  const blockedDraft=!!proposal||lookup||needsReview
  const active=!!selection&&selection.revision===history.revision&&selection.a<selection.b
  const editable=!(busy||writing||review.blocked||piece||held||proposal)
  const scope=app?destination.split(' - text field')[0]:webScope
  function receive(s:string){
    report.finish()
    if(searching){
      capture.current=undefined
      askAbout(s)
      return
    }
    if(piece){capture.current=undefined;revise(piece,s)}
    else{
      const evidence=(capture.current??context).filter(e=>e.id!=='incoming'&&e.id!=='vocab')
      capture.current=undefined
      const next=practice(s,evidence)
      if(!app&&live&&evidence.length)hold(true)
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
    approveSource(chosen);setContext(chosen.options);share(chosen.body);search(false);askAbout('')
    ask(undefined);approve(-1);redraw();setTyping(!history.current.spans.length)
    if(app){setDestination('');app.reset()}
    bind(app&&!updated&&!chosen.verifySource?'copy':updated?'updated':'original')
  }
  function redraw(){
    setProposal(undefined)
    select(undefined);inspect('');notify('');setDiff(undefined);setPiece(undefined);setTyping(true)
    render(n=>n+1)
  }
  // Keep the original history entry and its source links until explicit approval.
  function propose(next:Draft,options:{typing?:boolean,diff?:string[],approved?:boolean,source?:string}={}){
    const lost=removedLocks(history.current,next)
    if(lost.length&&!options.approved){
      const before=lost.map(s=>history.current.text.slice(s.start,s.end))
      setPiece(undefined)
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
    search(false);askAbout('')
    if(!sample){hold(!!items.length&&!app&&!!text);previewSource(undefined);remount(n=>n+1)}
    if(!items.length)forgetQuestion(binding==='copy'&&!!text.trim())
    else{
      approveSource(q);share(q?.body||'');ask(undefined);bind(undefined);approve(-1)
    }
    // Keep what the signer typed or corrected by hand. Turning context on
    // used to rebuild the draft from the first translation and drop edits.
    const untouched=approved?practice(original,approved.options).text:corrected||original
    const preserve=!!text&&!!original&&text!==untouched&&(!!items.length||!!approved)
    const raw=preserve?text:corrected||original||text
    if(!original)setOriginal(raw)
    setContext(items)
    const next=practice(raw,items.filter(e=>e.id!=='vocab'),chosen)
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
      notify('')
    }catch{notify('No supported field. Focus a plain text box and retarget, or use Copy.')}
  }
  useEffect(()=>app?.onTarget?.(aim),[])
  function clear(){
    hold(false)
    previewSource(undefined);remount(n=>n+1)
    review.clear()
    report.clear()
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
    // The last sentence starts after the final ., ? or ! that still has
    // words after it. Looking only for a full stop replaced the whole draft
    // when earlier sentences were questions.
    let a=0
    const body=text.trimEnd()
    for(const end of body.matchAll(/[.?!]["”’)]*\s+/g))if(end.index+end[0].length<body.length)a=end.index+end[0].length
    const range=active?selection!:{a,b:text.length,revision:history.revision}
    if(sample)revise(range,correction)
    else setPiece(range)
  }
  async function copyDraft(){
    try{await navigator.clipboard.writeText(text);notify('Copied to clipboard.')}
    catch{notify('Clipboard unavailable. Select your draft to copy manually.')}
  }
  async function insert(){
    if(!editable||blockedDraft||lock.current||done||!text.trim()||choices.length||needsApproval)return
    lock.current=true
    setWriting(true)
    try{
      if(app){
        const proofs=[approved?.verifySource].filter(Boolean)
        if(proofs.length&&!(await Promise.all(proofs.map(verify=>verify!().catch(()=>false)))).every(Boolean)){
          bind('copy');setDestination('');app.reset();return
        }
        const ok=await app.insert(text)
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
  const windows=app?.name==='Windows'
  const [referencesOpen,showReferences]=useState(false)
  function loadSources(){
        if(app?.context)void app.context().then(c=>previewSource({scope:'pins',pins:c.pins})).catch(()=>{})
        else if(live)previewSource(approved?{scope:'window',original:{source:approved.source,quote:approved.body},pins:[]}:
          {scope:'pins',pins:context.map(e=>({source:e.source,quote:e.quote}))})
  }
  const referenceEditor=
        <ContextReview key={sourceKey} bridge={app} text={text} accessCode={accessCode} snapshot={referencePreview}
          disabled={!editable||windows&&!referencesOpen} revision={history.revision} pending={looking}
          original={needsReview?()=>{hold(false);notify('Original kept.')} :undefined} apply={result=>{
            hold(false)
            if(!original)setOriginal(text)
            const matches=result.evidence.map(e=>approved?.options.find(o=>o.lock===e.lock&&o.order===e.order&&e.quote===approved.body))
            const bound=matches.every(Boolean)&&matches.length===approved?.options.length
            if(!bound)setContext(result.evidence)
            propose(bound?{...result.draft,spans:result.draft.spans.map(span=>({...span,
              id:matches[result.evidence.findIndex(e=>e.id===span.id)]!.id}))}:result.draft)
            notify('Review the highlighted details before using the draft.')
          }}/>
  const lookupTools=(app||live)&&!done&&<details className="textLookup" open={needsReview||undefined} onToggle={e=>{
    if(!e.currentTarget.open){remount(n=>n+1);return}
    loadSources()
  }}>
    <summary>{app&&<ScanText/>}Resolve references in this draft</summary>
    {referenceEditor}
  </details>
  const screen=app&&app.context&&<ScreenSettings app={app} clear={()=>{
          previewSource(undefined);remount(n=>n+1);setContext([]);setManual('');forgetQuestion()
        }}/>
  const reading=app&&<>
          <fieldset disabled={done||writing||held||!!piece||review.blocked||!!proposal||(busy&&!approved)}>
          {!windows&&<p>Paste a passage to read, search or check spelling.</p>}
          <textarea rows={3} value={manual} onChange={e=>{setManual(e.target.value);setReference('Pasted text')}} aria-label="Context" placeholder="Paste a message or name"/>
          {live&&(!windows||manual.trim())&&<AvatarReader text={manual} onReply={signReply}/>}
          {(!windows||manual.trim()||context.length>0)&&<div className="row">
          {!busy&&<button disabled={!manual.trim()} onClick={()=>{
            share(manual);askAbout('');setManual('')
            setContext([...context.filter(e=>e.id!=='incoming'),pin('incoming',reference,manual)])
          }}>Use incoming text</button>}
          <button disabled={busy||!manual.trim()} onClick={()=>{setContext([...context.filter(c=>c.id!=='vocab'),pin('vocab',reference,manual.trim())]);setManual('')}}>Use spelling source</button>
          <button disabled={busy} onClick={()=>{setManual('');setReference('Pasted text');useContext([]);setEpoch(n=>n+1)}}>{windows?'Clear':'Off'}</button></div>}
          {context.map(e=><p key={e.id}>{e.id} · {e.source} · {e.lock}</p>)}
          </fieldset>
  </>
  const writingTools=!done&&<WritingTools key={'words-'+epoch+'-'+scope} scope={scope} text={text} sources={context} practice={sample&&!compare}
        disabled={!editable||!!piece||!!choices.length} change={v=>propose(edited(draft,v))}/>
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
          {sample&&!scriptPending&&!used&&(text===invitation||text===alternate)&&<button className="link" disabled={!editable} onClick={()=>{
            const raw=text===invitation?alternate:invitation
            setOriginal(raw);history.reset(direct(raw));setCorrected('');redraw()
          }}>Try another wording</button>}
          {sample&&!scriptPending&&text===invitation&&!used&&<button className="link" onClick={startScript} disabled={!editable}>
            <Hand/>Start scripted take</button>}
          {scriptPending&&<p role="status">Waiting for the scripted result. Add Maya’s message now.</p>}
          <button disabled={writing||!!piece||review.blocked||!!proposal} onClick={newMessage}><Mail/>New message arrives</button>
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
      {app?<>{(live||!app.liveSetup||destination)&&<div className="quickHint">
          <Keyboard/><span>{destination||'Sign in another app'}</span>
          {!destination&&(shortcut==='Double Caps Lock'?<span className="chord"><kbd>Caps Lock</kbd> × 2</span>:
            <kbd>{shortcut||'Set a shortcut'}</kbd>)}
        </div>}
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
      {!app&&lookupTools}
      {(live||app&&!enabled)&&<CameraPanel done={done} hasText={!!text.trim()} onCode={code} hide={held&&!busy&&!review.blocked} inhibit={!!proposal||held} key={'camera-'+epoch} allowContinuation={!searching} onFinal={report.finish}
        onCaptureStart={()=>{
          capture.current=context.map(e=>({...e}))
          report.begin('live',capture.current?.length??0)
        }} busy={busy} setBusy={setBusy} replacing={!!piece} review={review} piece={piece} abort={()=>{report.clear();capture.current=undefined;setPiece(undefined)}} onText={receive}/>}
      {!proposal&&(!done||review.pending)&&<ReviewPanel review={review} text={text} revision={history.revision} busy={busy||writing||!!piece&&!review.pending||held&&!review.pending}
        live={live} practice={sample&&!compare&&scene!==3} onExample={()=>report.begin('script',context.length,true)} onChange={s=>propose(edited(draft,s))} onResolved={receive}/>}
      {piece&&!review.blocked&&<div className="notice">Replace “{text.slice(piece.a,piece.b)}” with your next take. <button className="link" disabled={busy} onClick={()=>setPiece(undefined)}>Cancel edit</button></div>}
      {app&&!live&&!text&&<div className="hint">
        {!text&&<button className="link" onClick={()=>{const s=context.some(e=>e.id==='A')?comparison:invitation;setOriginal(s);commit(direct(s))}}>Use an example</button>}
      </div>}
      {!app&&report.panel(draft,done)}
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
        <strong>{app&&<FileText/>}Your draft</strong>
        <div className="row">
          <IconButton label="Undo" disabled={!editable||!history.past.length||done} onClick={()=>{history.undo();if(corrected)setCorrected(history.current.text);redraw();setTyping(false)}}><Undo2/></IconButton>
          <IconButton label="Redo" disabled={!editable||!history.future.length||done} onClick={()=>{history.redo();if(corrected)setCorrected(history.current.text);redraw();setTyping(false)}}><Redo2/></IconButton>
          {app&&<IconButton label="Clear draft" onClick={clear} disabled={!editable}><Trash2/></IconButton>}
        </div>
      </div>
      <div className="editbox" aria-busy={scriptPending}>
        {scriptPending?<p>Waiting for the final translation…</p>:!typing&&spans.length?<div className="preview">
          {spans.map((span,i)=><span key={span.id+'-'+i}>{text.slice(spans[i-1]?.end||0,span.start)}<button className="sourced" onClick={()=>inspect(showSource===span.id?'':span.id)}>{text.slice(span.start,span.end)}</button></span>)}
          {text.slice(spans.at(-1)!.end)}
        </div>:<textarea ref={box} rows={3} aria-label="Your draft" placeholder="Review or type your text here…" readOnly={!editable||!!piece||!!choices.length||done}
          value={text} onChange={e=>propose(edited(draft,e.target.value),{typing:true})} onSelect={e=>select({a:e.currentTarget.selectionStart,b:e.currentTarget.selectionEnd,revision:history.revision})}/>}
        <div className="editTools">
          {!!spans.length&&<button className="link" disabled={!editable} onClick={()=>{setTyping(!typing);requestAnimationFrame(()=>box.current?.focus())}}>{typing?<><Eye/>Sources</>:<><Pencil/>Edit</>}</button>}
          {(!compare&&!searching&&(sample&&scene!==3||live&&!!text))&&<button className="link" onClick={fix} disabled={!editable||done||!!choices.length||!!piece||!text||!active&&!sample}><RefreshCw/>{active?'Re-sign selection':sample?'Re-sign last sentence':'Re-sign selection'}</button>}
        </div>
      </div>
      {proposal&&<LockDecision before={proposal.before} after={proposal.next.text} keep={()=>setProposal(undefined)}
        apply={()=>{
          if(history.revision===proposal.revision)propose(proposal.next,{diff:proposal.diff,approved:true,source:proposal.source})
          else setProposal(undefined)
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
      <div className="actions">
        {windows&&report.panel(draft,done)}
        {app&&!destination&&!done?<button className="primary" disabled={blockedDraft||held||!text.trim()||!!choices.length||busy||review.blocked||!!piece}
          onClick={copyDraft}><Copy/>Copy draft</button>:<>
        <button className="primary" disabled={!editable||blockedDraft||needsApproval||done||!text.trim()||!!choices.length||!!piece||!!app&&!destination} onClick={insert}>{done?<Check/>:<ArrowDownLeft/>}{done?'Inserted':app?'Insert at cursor':'Insert into '+label}</button>
        <IconButton label="Copy draft" disabled={blockedDraft||held||!text||!!choices.length||busy||review.blocked||!!piece} onClick={copyDraft}><Copy/></IconButton></>}
      </div>
      {!windows&&<>
        {app&&<>
          {report.panel(draft,done)}
          {screen}
          <details><summary><BookMarked/>Reading and spelling {used?'· '+context.length+' selected':''}</summary>
            {reading}
          </details>
          {lookupTools}
        </>}
        {writingTools}
      </>}
    </section>
    {windows&&<aside className="winTools" aria-label="Draft tools">
      <h2>Draft tools</h2>
      <WindowsTabs name="Draft tools" change={index=>{
        showReferences(index===1)
        if(index===1)loadSources()
      }} pages={[
        {label:'Context',content:<>{screen}<div className="winPassage">
          <h3><BookMarked/>Reading and spelling {used?'· '+context.length+' selected':''}</h3>
          {reading}
        </div></>},
        ...(done?[]:[
          {label:'References',content:<div className="textLookup">
            <h3><ScanText/>Resolve references in this draft</h3>{referenceEditor}
          </div>},
          {label:'Spelling',content:writingTools}
        ])
      ]}/>
    </aside>}
  </div>
}
