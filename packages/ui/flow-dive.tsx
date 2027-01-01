import {Nova} from './pip'
import {useEffect,useState} from 'react'
import {ArrowUpRight,Search,Video} from 'lucide-react'
import {diveShortcut,type DiveMode,type Platform} from './platform'

export function FlowDive({app,pending,settingsOpen}:{app:Platform,pending:string,settingsOpen:boolean}){
  const [mode,select]=useState<DiveMode>('command')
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
      if(await app.diveStart!(mode))return
      warn('Finish the current take or close the camera preview, then try again.')
    }catch{warn('Couldn’t open Flow Dive. Try again.')}
    finally{busy(false)}
  }
  const command=mode==='command'
  return <section className="diveSheet winDive" aria-labelledby="diveTitle">
    <div className="sectionTitle"><h2 id="diveTitle"><Nova/>Flow Dive</h2></div>
    <p className="diveIntro">Ask Nova to do something on your computer.</p>
    <div className="diveChoices" role="group" aria-label="What would you like to do?">
      <button aria-pressed={command} disabled={working} onClick={()=>select('command')}><ArrowUpRight/>Command</button>
      <button aria-pressed={!command} disabled={working} onClick={()=>select('google')}><Search/>Search</button>
    </div>
    <div className="diveTask">
      {command?<p>Nova works automatically and asks before actions like sending a message, deleting files or buying something.</p>:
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
        {available===false?<>Shortcut <kbd>{shortcut}</kbd> is unavailable. Choose another in Settings → Shortcuts.</>:
          <>Nova shortcut <kbd>{shortcut}</kbd></>}
      </p>}
    </div>
    {command&&<div className="diveExamples">
      <h3>Try signing</h3>
      <p>“Open {mac?'TextEdit':'Notepad'}, then type Hello.”</p>
      <p>“Go to Chrome, open Gmail.”</p>
      <p>“Circle the Close button in this window.”</p>
      <p>“Draw what an engine looks like.”</p>
    </div>}
    <p>Click Nova or use the shortcut. Sign, then pause to start. Press <kbd>Esc</kbd> to cancel.</p>
    <small>Sign-Speak receives video. Basic requests may go to OpenAI through Cloudflare. For screen tasks, SignFlow also shares your active display through the same service.</small>
    {mac&&<small>For computer control, allow Accessibility and Screen Recording in Settings &amp; privacy → Camera.</small>}
  </section>
}
