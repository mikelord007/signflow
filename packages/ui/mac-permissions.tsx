import {useEffect,useRef,useState} from 'react'
import {Camera,Keyboard,Monitor} from 'lucide-react'
import type {MacPermissions} from './platform'

const permissionLabels:Record<string,string>={
  granted:'Allowed',denied:'Denied',restricted:'Restricted','not-determined':'Not requested'
}

export function MacAccess({permissions}:{permissions:MacPermissions}){
  const [status,setStatus]=useState<Awaited<ReturnType<MacPermissions>>>()
  const [asked,setAsked]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState(false)
  const request=useRef(0)
  async function check(action?:Parameters<MacPermissions>[0]){
    const id=++request.current
    if(action)setBusy(true)
    if(action==='accessibility')setAsked(true)
    try{
      const next=await permissions(action)
      if(id!==request.current)return
      setError(false)
      setStatus(next)
    }catch{
      if(id===request.current){setStatus(undefined);setError(true)}
    }finally{
      if(id===request.current)setBusy(false)
    }
  }
  useEffect(()=>{
    // Focus can return from System Settings or a native permission prompt.
    // A status check must never request access on the user's behalf.
    const refresh=()=>void check()
    refresh()
    window.addEventListener('focus',refresh)
    return ()=>{request.current++;window.removeEventListener('focus',refresh)}
  },[permissions])
  const camera=status?.camera==='not-determined'
  const accessibility=!status?.accessibility&&!asked
  return <div className="macAccess">
    {status?<>
      <div>
        <strong><Camera aria-hidden="true"/>Camera</strong>
        <span role="status" aria-label="Camera access">{permissionLabels[status.camera]||'Unknown'}</span>
        <p>Use the camera for preview and signing. The microphone stays off.</p>
        <button aria-disabled={busy} onClick={()=>!busy&&check(camera?'camera':'open-camera')}>
          {camera?'Allow camera':'Open Camera settings'}</button>
      </div>
      <div>
        <strong><Keyboard aria-hidden="true"/>Accessibility</strong>
        <span role="status" aria-label="Accessibility permission">{status.accessibility?'Allowed':'Off'}</span>
        <p>Insert text into other apps, read text you choose for screen context and let Nova control your Mac. You can always copy a draft yourself.</p>
        <button aria-disabled={busy} onClick={()=>!busy&&check(accessibility?'accessibility':'open-accessibility')}>
          {accessibility?'Allow Accessibility':'Open Accessibility settings'}</button>
      </div>
      <div>
        <strong><Monitor aria-hidden="true"/>Screen Recording</strong>
        <span role="status" aria-label="Screen Recording access">{permissionLabels[status.screen]||'Unknown'}</span>
        <p>Use a display for local text recognition. For screen tasks, Nova sends images of your active display to OpenAI through Cloudflare. You can skip this for signing and typing.</p>
        <button aria-disabled={busy} onClick={()=>!busy&&check('open-screen')}>Open Screen Recording settings</button>
      </div>
      {(!status.accessibility||status.camera==='denied'||status.screen!=='granted')&&<p>In System Settings, choose Privacy &amp; Security, open the permission and turn on SignFlow. Quit and reopen SignFlow if macOS asks.</p>}
    </>:!error&&<p role="status">Checking permissions…</p>}
    {error&&<p role="alert">Couldn’t check permissions. Review Privacy &amp; Security in System Settings.</p>}
    <button className="link" aria-disabled={busy} onClick={()=>!busy&&check()}>Check permissions again</button>
  </div>
}
