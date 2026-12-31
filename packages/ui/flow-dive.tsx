import {Nova} from './pip'
import {useEffect,useRef,useState} from 'react'
import {ArrowUpRight,Check,Search,Video,X} from 'lucide-react'
import {IconButton} from './brand'
import {formatShortcut,type DiveMode,type Platform} from './platform'

export function FlowDive({app,pending,settingsOpen,connect,close}:{connect:()=>void,app:Platform,pending:string,settingsOpen:boolean,close:()=>void}){
  const sheet=useRef<HTMLDialogElement>(null)
  const [mode,select]=useState<DiveMode>('command')
  const [shortcut,key]=useState('')
  const [available,setAvailable]=useState<boolean>()
  const windows=app.name==='Windows'
  const [saved,setSaved]=useState<boolean>()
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
    if(windows)void app.novaKey?.().then(value=>{if(!stale)setSaved(value)}).catch(()=>{if(!stale)setSaved(undefined)})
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
      {command?<p>{windows?'Nova works automatically and asks before actions like sending a message, deleting files or buying something.':'Apps and sites can open right away. Check proposed actions before running them.'}</p>:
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
        {windows&&available===false?<>Shortcut <kbd>{shortcut}</kbd> is unavailable. Choose another in Settings → Shortcuts.</>:
          <>{windows?'Nova shortcut':'Start or finish with'} <kbd>{shortcut}</kbd></>}
      </p>}
    </div>
    {command&&<div className="diveExamples">
      <h3>Try signing</h3>
      {windows&&<p>“Open Notepad, then type Hello.”</p>}
      <p>“Go to Chrome, open Gmail.”</p>
      <p>“Circle the Close button in this window.”</p>
      <p>“Draw what an engine looks like.”</p>
    </div>}
    {app.name==='Windows'?<p>Click Nova or use the shortcut. Sign, then pause to start. Press <kbd>Esc</kbd> to cancel.</p>:<details>
      <summary>Using Nova and the Flowbar</summary>
      <p>Click Nova to start a command or finish signing. Drag Nova to move or right-click to hide.</p>
      <p>On the Flowbar, choose <Check aria-label="the check mark"/> to finish or press <kbd>Esc</kbd> to cancel.</p>
    </details>}
    {windows&&command&&saved!==undefined&&<div className="winKeyRow">
      <strong>{saved?'OpenAI API key saved':'Screen control needs an OpenAI API key'}</strong>
      <button onClick={connect}>{saved?'Manage key':'Connect OpenAI'}</button>
    </div>}
    <small>Sign-Speak receives video. Basic requests may go to OpenAI through Cloudflare. {windows?'Screen control shares your active display with OpenAI and uses your API credits.':'Your screen stays private.'}</small>
  </>
  return windows?<section className="diveSheet winDive" aria-labelledby="diveTitle">{content}</section>:
    <dialog ref={sheet} className="settingsSheet diveSheet" aria-labelledby="diveTitle" onClose={close}>{content}</dialog>
}
