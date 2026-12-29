import {useEffect,useRef,useState} from 'react'
import {Smartphone,Unplug} from 'lucide-react'
import {PhonePair,type PairView} from '../media/phone'
import {Brand} from './brand'
import {CameraPanel,enabled} from './camera'

declare const API_ORIGIN:string
type WriterProps={
  busy:boolean,setBusy:(busy:boolean)=>void,code:string,abort:()=>void,
  onText:(s:string)=>void,onDelta?:(s:string)=>void,onBegin?:()=>void
}
function usePair(writer?:WriterProps){
  const pair=useRef<PhonePair>()
  const [view,show]=useState<PairView>()
  const [note,notify]=useState('')
  const [delta,interim]=useState('')
  useEffect(()=>()=>pair.current?.dispose(),[])
  function open(name:string,credentials:{access:string}|{code:string}){
    if(pair.current)return
    writer?.setBusy(true)
    notify('')
    show({})
    const session=new PhonePair({
      state:show,
      began:()=>writer?.onBegin?.(),
      delta:s=>{interim(s);writer?.onDelta?.(s)},
      ended:(message,final)=>{
        if(pair.current!==session)return
        pair.current=undefined
        show(undefined)
        interim('')
        notify(message)
        writer?.setBusy(false)
        if(writer){
          if(final)writer.onText(final)
          else writer.abort()
        }
      }
    })
    pair.current=session
    void session.open(name,credentials)
  }
  return {pair,view,open,note,delta}
}
function Verify({view,session}:{view:PairView,session:PhonePair}){
  const [checking,setChecking]=useState(false)
  if(!view.name)return <p role="status">Connecting…</p>
  return <>
    <small>This device · {view.name}</small>
    {view.other&&<strong>Other device · {view.other}</strong>}
    {view.verify&&!view.active&&<>
      <p>Check both device names and the six digits on both screens. Disconnect if anything differs.</p>
      <output aria-label="Verification number" className="pairDigits">{view.verify}</output>
      {view.confirmed||checking?<p role="status">Waiting for the other device to confirm…</p>:
        <button className="primary" onClick={()=>{setChecking(true);void session.confirm()}}>Numbers match</button>}
    </>}
  </>
}
function Disconnect({session}:{session:PhonePair}){
  return <button onClick={()=>session.disconnect()}><Unplug/>Disconnect</button>
}
const states={ready:'Ready · start a take on your phone',preview:'Phone camera on · local preview',connecting:'Phone camera on · connecting',
  signing:'Signing on phone',finalizing:'Camera off · finalizing'}

export function PhoneWriter(props:WriterProps){
  const {pair,view,open,note,delta}=usePair(props)
  if(!enabled)return null
  const session=pair.current
  if(!session||!view)return <div className="phoneWriter">
    <button disabled={props.busy||!props.code.trim()} onClick={()=>open(window.platform?.name||'Web',{access:props.code.trim()})}>
      <Smartphone/>Use phone camera
    </button>
    {note&&<p role="status">{note} You can also use this camera.</p>}
  </div>
  return <div className="phoneWriter isActive pairCard">
    <b><Smartphone/> Phone camera</b>
    {view.code&&<>
      <p>On your phone, open <strong>{API_ORIGIN}/phone</strong> and enter this one-time code within two minutes.</p>
      <output aria-label="Pairing code" className="pairDigits">{view.code}</output>
      <small>Use your own phone and keep both screens open. SignFlow passes translations to this computer. Selected text stays here.</small>
    </>}
    <Verify view={view} session={session}/>
    {view.active&&<><p role="status">{states[view.status||'ready']}</p>
      {delta&&<p className="pairInterim">Provisional · {delta}</p>}</>}
    <div className="row">
      {view.status==='signing'&&<button className="primary" onClick={()=>void session.finish()}>Finish on phone</button>}
      <Disconnect session={session}/>
    </div>
  </div>
}

export function PhonePage(){
  const {pair,view,open,note}=usePair()
  const [digits,setDigits]=useState('')
  const [busy,setBusy]=useState(false)
  const [sending,setSending]=useState(false)
  const session=pair.current
  const available=enabled&&window.location.origin===API_ORIGIN
  const connect=()=>{
    setBusy(false)
    setSending(false)
    const device=/iPhone/.test(navigator.userAgent)?'iPhone':/Android/.test(navigator.userAgent)?'Android':'Mobile'
    open(device,{code:digits})
    setDigits('')
  }
  function onStatus(status:string){
    if(!session)return
    if(status.startsWith('Local only · move'))session.update({kind:'status',status:'preview'})
    else if(status.startsWith('Camera off · Preview'))session.update({kind:'status',status:'ready'})
    else if(status.startsWith('Signing'))session.update({kind:'status',status:'signing'})
    else if(status==='Camera off · finalizing')session.update({kind:'status',status:'finalizing'})
    else if(status.startsWith('Camera off · ')&&!status.includes('Translation ready'))session.disconnect(status)
  }
  return <main className="phonePage">
    <Brand/>
    <h1>Phone camera</h1>
    {!available?<p>Phone pairing is unavailable here. You can still <a href="/try">try the demo</a> without a camera.</p>:
    !view||!session?<div className="pairCard">
      {note&&<p className="notice" role="status">{note}</p>}
      <p>Choose <b>Use phone camera</b> on your computer. Enter the eight digits shown there.</p>
      <label>Pairing code
        <input value={digits} inputMode="numeric" autoComplete="off" maxLength={8} placeholder="8 digits"
          onChange={e=>setDigits(e.target.value.replace(/\D/g,''))}/>
      </label>
      <button className="primary" disabled={digits.length!==8} onClick={connect}>Pair devices</button>
      <small>Pair once for each message. Your camera stays off until you choose to start.</small>
    </div>:<div className="pairCard">
      <Verify view={view} session={session}/>
      {view.active&&!sending&&<>
        <small>Keep this screen open. SignFlow passes translations to your computer. Phone sessions have no replay.</small>
        <CameraPanel mobileToken={view.token} busy={busy} setBusy={setBusy} replacing={false}
          onStatus={onStatus} finishRequested={view.finish}
          abort={()=>session.disconnect()} onDelta={(text:string)=>{if(text.trim())session.update({kind:'delta',text})}}
          onText={text=>{setSending(true);session.update({kind:'final',text})}}/>
      </>}
      {sending&&<p role="status">Camera off · returning text to your computer…</p>}
      <Disconnect session={session}/>
    </div>}
    <small><a href="/privacy">How your data is handled</a></small>
  </main>
}
