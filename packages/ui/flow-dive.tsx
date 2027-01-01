import {Nova} from './pip'
import {useEffect,useRef,useState} from 'react'
import {ArrowUpRight,Check,Search,Video,X,Lightbulb,ShieldCheck} from 'lucide-react'
import {IconButton} from './brand'
import {formatShortcut,type DiveMode,type Platform} from './platform'

export function FlowDive({app,pending,settingsOpen,close}:{app:Platform,pending:string,settingsOpen:boolean,close:()=>void}){
  const sheet=useRef<HTMLDialogElement>(null)
  const examples=useRef<HTMLDialogElement>(null)
  const [mode,select]=useState<DiveMode>('command')
  const [shortcut,key]=useState('')
  const [available,setAvailable]=useState<boolean>()
  const windows=app.name==='Windows'
  const [automatic,enable]=useState<boolean>()
  const [working,busy]=useState(false)
  const [error,warn]=useState('')
  useEffect(()=>{
    if(settingsOpen)return
    sheet.current?.showModal()
    let stale=false
    void Promise.all([app.diveKey?.(),app.actionKeys?.()]).then(([available,keys])=>{
      if(stale)return
      setAvailable(available)
      key(windows?formatShortcut(keys?.dive||'Ctrl+Alt+Space'):available?'Control + Option + Space':'')
    }).catch(()=>{if(!stale)key('')})
    void app.autoSign?.().then(value=>{if(!stale)enable(value)}).catch(()=>enable(false))
    return ()=>{stale=true}
  },[settingsOpen])
  const blocked=pending?'Restart SignFlow to apply your changes.':!app.localLive?
    'Enable live signing in Settings & privacy to use Flow Dive.':automatic===false?app.name==='Windows'?
    'In Settings → Shortcuts, turn on “Start the camera with the shortcut”.':
    'In Settings & privacy, enable “Start live signing with the shortcut” to use Flow Dive.':''
  async function start(){
    if(working||blocked||!automatic)return
    busy(true);warn('')
    try{
      if(await app.diveStart!(mode)){sheet.current?.close();return}
      warn('Finish the current take or close the camera preview, then try again.')
    }catch{warn('Couldn’t open Flow Dive. Try again.')}
    finally{busy(false)}
  }
  if(windows)return <section className="winDive" aria-labelledby="diveTitle">
    <div className="novaHero">
      <div className="novaPortrait"><Nova/></div>
      <h2 id="diveTitle">Ask Nova</h2>
      <p>Open apps, find information or get help with what’s on your screen.</p>
    </div>
    {blocked?<p role="status">{blocked}</p>:<>
      <div className="winDock">
        <button className="primary" disabled={working||!automatic} onClick={start}>
          <Video/>{working?'Starting…':'Sign a request'}
          {shortcut&&available!==false&&<kbd>{shortcut}</kbd>}
        </button>
      </div>
      {available===false&&<p role="status">Shortcut unavailable. Choose another in Settings → Shortcuts.</p>}
      {error&&<p role="alert">{error}</p>}
    </>}
    <button className="novaSamples" onClick={()=>examples.current?.showModal()}><Lightbulb/>Examples</button>
    <dialog className="settingsSheet novaRequests" ref={examples} aria-labelledby="sampleTitle">
      <div className="sectionTitle"><h2 id="sampleTitle">Try signing</h2>
        <IconButton label="Close examples" onClick={()=>examples.current?.close()}><X/></IconButton></div>
      <ul>
        <li>“Show me where the Bluetooth settings are in the Settings app.”</li>
        <li>“Search YouTube for cooking videos.”</li>
        <li>“Open Notepad, then type Hello.”</li>
        <li>“Go to Chrome, open Gmail.”</li>
        <li>“Circle the Close button in this window.”</li>
        <li>“Draw what an engine looks like.”</li>
      </ul>
      <p>Sign, then pause. Press <kbd>Esc</kbd> to cancel.</p>
    </dialog>
    <small><ShieldCheck/>Sign-Speak receives video. Requests and recent destinations may go to OpenAI via Cloudflare.
      Screen tasks also share your active display. Nova asks before sending, deleting or buying.</small>
  </section>
  const command=mode==='command'
  const content=<>
    <div className="sectionTitle"><h2 id="diveTitle"><Nova/>Flow Dive</h2>
      {!windows&&<IconButton label="Close Flow Dive" onClick={()=>sheet.current?.close()}><X/></IconButton>}</div>
    <p className="diveIntro">Ask Nova to do something on your computer.</p>
    <div className="diveChoices" role="group" aria-label="What would you like to do?">
      <button aria-pressed={command} disabled={working} onClick={()=>select('command')}><ArrowUpRight/>Command</button>
      <button aria-pressed={!command} disabled={working} onClick={()=>select('google')}><Search/>Search</button>
    </div>
    <div className="diveTask">
      {command?<p>Apps and sites can open right away. Check proposed actions before running them.</p>:
        <>
          <label>Search in<select disabled={working} value={mode} onChange={e=>select(e.target.value as DiveMode)}>
            <option value="google">Google</option><option value="youtube">YouTube</option>
            <option value="maps">Google Maps</option><option value="gmail">Gmail</option>
          </select></label>
          <p>Sign just the search terms. Check them before choosing Run to open your default browser.</p>
        </>}
      {blocked?<p role="status">{blocked}</p>:<>
        <button className="primary" disabled={working||!automatic} onClick={start}><Video/>
          {working?'Starting…':command?'Sign a command':'Sign a search'}</button>
        {error&&<p role="alert">{error}</p>}
      </>}
      {command&&shortcut&&<p className="diveKey">
        Start or finish with <kbd>{shortcut}</kbd>
      </p>}
    </div>
    {command&&<div className="diveExamples">
      <h3>Try signing</h3>
      <p>“Go to Chrome, open Gmail.”</p>
      <p>“Circle the Close button in this window.”</p>
      <p>“Draw what an engine looks like.”</p>
    </div>}
    <details>
      <summary>Using Nova and the Flowbar</summary>
      <p>Click Nova to start a command or finish signing. Drag Nova to move or right-click to hide.</p>
      <p>On the Flowbar, choose <Check aria-label="the check mark"/> to finish or press <kbd>Esc</kbd> to cancel.</p>
    </details>
    <small>Sign-Speak receives video. Basic requests may go to OpenAI through Cloudflare. Your screen stays private.</small>
  </>
  return <dialog ref={sheet} className="settingsSheet diveSheet" aria-labelledby="diveTitle" onClose={close}>{content}</dialog>
}
