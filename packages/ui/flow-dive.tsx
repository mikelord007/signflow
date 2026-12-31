import {Pip} from './pip'
import {useEffect,useRef,useState} from 'react'
import {ArrowUpRight,Search,Video,X} from 'lucide-react'
import {IconButton} from './brand'
import type {DiveMode,Platform} from './platform'

export function FlowDive({app,pending,close}:{app:Platform,pending:string,close:()=>void}){
  const sheet=useRef<HTMLDialogElement>(null)
  const [mode,select]=useState<DiveMode>('command')
  const [shortcut,key]=useState(false)
  const [automatic,enable]=useState<boolean>()
  const [working,busy]=useState(false)
  const [error,warn]=useState('')
  useEffect(()=>{
    sheet.current?.showModal()
    void app.diveKey?.().then(key).catch(()=>{})
    void app.autoSign?.().then(enable).catch(()=>enable(false))
  },[])
  const blocked=pending?'Restart SignFlow to apply your changes.':!app.localLive?
    'Enable live signing in Settings to use Flow Dive.':automatic===false?
    'In Settings, enable “Start live signing with the shortcut” to use Flow Dive.':''
  async function start(){
    if(working||blocked||!automatic)return
    busy(true)
    try{
      if(await app.diveStart!(mode)){sheet.current?.close();return}
      warn('Finish the current take or close the camera preview, then try again.')
    }catch{warn('Couldn’t open Flow Dive. Try again.')}
    busy(false)
  }
  const command=mode==='command'
  return <dialog ref={sheet} className="settingsSheet diveSheet" aria-labelledby="diveTitle" onClose={close}>
    <div className="sectionTitle"><h2 id="diveTitle"><Pip/> Flow Dive</h2>
      <IconButton label="Close Flow Dive" onClick={()=>sheet.current?.close()}><X/></IconButton></div>
    <p>Click Pip, the floating butterfly, to start signing. Drag Pip to move or right-click to hide.</p>
    <div className="diveChoices" role="group" aria-label="What would you like to do?">
      <button aria-pressed={command} onClick={()=>select('command')}><ArrowUpRight/>Command</button>
      <button aria-pressed={!command} onClick={()=>select('google')}><Search/>Search</button>
    </div>
    {command?<div className="diveExamples">
      <h3>Try signing</h3>
      <p>“Go to Chrome, open Gmail.”</p>
      <p>“Circle the Close button in this window.”</p>
      <p>“Draw what an engine looks like.”</p>
    </div>:<div className="diveExamples">
      <label>Search in<select value={mode} onChange={e=>select(e.target.value as DiveMode)}>
        <option value="google">Google</option><option value="youtube">YouTube</option>
        <option value="maps">Google Maps</option><option value="gmail">Gmail</option>
      </select></label>
      <p>Sign just the words to look for. Edit the translation before you choose Run.</p>
    </div>}
    {blocked?<p role="status">{blocked}</p>:<>
      <p>{command?'Apps and sites can open immediately. Review clicks and searches first.':
        'Your search opens in your default browser.'} Use ✓ to finish or Esc to cancel.</p>
      <button className="primary" disabled={working||!automatic} onClick={start}><Video/>
        {working?'Starting…':command?'Sign a command':'Sign a search'}</button>
      {command&&shortcut&&<p className="diveKey">Start or finish with <kbd>{app.name==='macOS'?'Control + Option + Space':'Ctrl + Alt + Space'}</kbd></p>}
      {error&&<p role="alert">{error}</p>}
    </>}
    <small>Sign-Speak receives video. OpenAI gets the translation and recent destination through Cloudflare. Your screen stays private.</small>
  </dialog>
}
