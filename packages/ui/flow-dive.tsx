import {Nova} from './pip'
import {useEffect,useRef,useState} from 'react'
import {Video,X,Lightbulb,ShieldCheck} from 'lucide-react'
import {IconButton} from './brand'
import {diveShortcut,type Platform} from './platform'

export function FlowDive({app,pending,settingsOpen}:{app:Platform,pending:string,settingsOpen:boolean}){
  const examples=useRef<HTMLDialogElement>(null)
  const [shortcut,key]=useState('')
  const [available,setAvailable]=useState<boolean>()
  const mac=app.name==='macOS'
  const [automatic,enable]=useState<boolean>()
  const [working,busy]=useState(false)
  const [error,warn]=useState('')
  useEffect(()=>{
    if(settingsOpen)return
    let stale=false
    void Promise.all([app.diveKey?.(),app.actionKeys?.()]).then(([available,keys])=>{
      if(stale)return
      setAvailable(available)
      key(diveShortcut(app.name,keys))
    }).catch(()=>{if(!stale)key('')})
    void app.autoSign?.().then(value=>{if(!stale)enable(value)}).catch(()=>enable(false))
    return ()=>{stale=true}
  },[settingsOpen])
  const blocked=pending?'Restart SignFlow to apply your changes.':!app.localLive?
    'Enable live signing in Settings & privacy to use Flow Dive.':automatic===false?
    'In Settings → Shortcuts, turn on “Start the camera with the shortcut”.':''
  async function start(){
    if(working||blocked||!automatic)return
    busy(true);warn('')
    try{
      if(await app.diveStart!('command'))return
      warn('Finish the current take or close the camera preview, then try again.')
    }catch{warn('Couldn’t open Flow Dive. Try again.')}
    finally{busy(false)}
  }
  return <section className="winDive" aria-labelledby="diveTitle">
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
        <li>“Show me where the Bluetooth settings are in {mac?'System Settings':'the Settings app'}.”</li>
        <li>“Search YouTube for cooking videos.”</li>
        <li>“Open {mac?'TextEdit':'Notepad'}, then type Hello.”</li>
        <li>“Go to Chrome, open Gmail.”</li>
        <li>“Circle the Close button in this window.”</li>
        <li>“Draw what an engine looks like.”</li>
      </ul>
      <p>Sign, then pause. Press <kbd>Esc</kbd> to cancel.</p>
    </dialog>
    <small><ShieldCheck/>Sign-Speak receives video. Requests and recent destinations may go to OpenAI via Cloudflare.
      Screen tasks also share your active display. Nova asks before sending, deleting or buying.
      {mac&&' For computer control, allow Accessibility and Screen Recording in Settings & privacy → Camera.'}</small>
  </section>
}
