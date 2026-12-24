import {useRef,useEffect,useState} from 'react'
import {Camera, Square, FlipHorizontal} from 'lucide-react'
import {Live} from '../media/live'
declare const API_ORIGIN:string
export const enabled=!!API_ORIGIN
export function CameraPanel({busy,setBusy,onText,replacing,abort,help}:{busy:boolean,setBusy:(b:boolean)=>void,onText:(s:string)=>void,replacing:boolean,abort:()=>void,help?:()=>void}){
  const video=useRef<HTMLVideoElement>(null)
  const live=useRef<Live>()
  const [status,setStatus]=useState('Camera off')
  const [interim,setInterim]=useState('')
  const [code,setCode]=useState('')
  const [mirror,setMirror]=useState(true)
  const [stable,setStable]=useState(false)
  const [stream,setStream]=useState<MediaStream|null>(null)
  function end(message:string){
    live.current?.cancel()
    live.current=undefined
    setStatus('Camera off · '+message)
    setInterim('')
    setBusy(false)
  }
  function cancel(){end('Canceled');abort()}
  useEffect(()=>{
    const hide=()=>{if(document.hidden&&live.current)cancel()}
    document.addEventListener('visibilitychange',hide)
    return ()=>{live.current?.cancel();document.removeEventListener('visibilitychange',hide)}
  },[])
  useEffect(()=>{if(video.current)video.current.srcObject=stream},[stream])
  function start(){
    if(live.current)return
    setBusy(true)
    const take=new Live({status:setStatus,preview:setStream,delta:setInterim,
      final:s=>{end('Translation ready');onText(s)},failed:end})
    live.current=take
    void take.start(API_ORIGIN,code.trim())
  }
  return <div className="capture">
    <b>Live camera → IRIS</b>
    <p>With everyone’s permission, start a take to share camera video with Sign-Speak for translation. No microphone. Their terms allow training. Keep your face, hands and torso visible.</p>
    {!busy&&<input type="password" autoComplete="off" aria-label="SignFlow access code" placeholder="SignFlow access code" value={code} onChange={e=>setCode(e.target.value)}/>}
    {stream&&<div className="frame"><video autoPlay muted playsInline ref={video} style={{transform:mirror?'scaleX(-1)':'none'}}/></div>}
    <p role="status">{status}</p>
    {interim&&!stable&&<p>Provisional · {interim}</p>}
    <div className="row">
      {busy?<><button className="primary" disabled={!status.startsWith('Signing')} onClick={()=>live.current?.stop()}><Square/>Finish</button><button onClick={cancel}>Cancel</button></>:
        <button className="primary" disabled={!code.trim()} onClick={start}><Camera/>{replacing?'Sign replacement':'Start take'}</button>}
      <button onClick={()=>setMirror(!mirror)} aria-pressed={mirror}><FlipHorizontal/>Mirror</button>
      <label><input type="checkbox" checked={stable} onChange={()=>setStable(!stable)}/>Final only</label>
    </div>
    {help&&!busy&&<button className="link" onClick={help}>Camera permission help</button>}
  </div>
}
