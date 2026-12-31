import {useEffect,useId,useRef,useState,type ReactNode} from 'react'
import {Video,Keyboard,MousePointer2,SlidersHorizontal,ShieldCheck,Info,X} from 'lucide-react'
import {IconButton} from './brand'
import {formatShortcut,recoveryShortcut,signingShortcut,type ActionKeys} from './platform'

type Page={label:string,icon?:ReactNode,content:ReactNode}

// Keep inactive panels mounted so a tab change never discards edits.
export function WindowsTabs({name,pages,change,initial}:{initial?:string,name:string,pages:Page[],change?:(index:number)=>void}){
  const id=useId()
  const [index,setIndex]=useState(()=>Math.max(0,pages.findIndex(page=>page.label===initial)))
  const active=pages[index]?index:0
  function select(i:number){
    if(active!==i){setIndex(i);change?.(i)}
  }
  return <>
    <div className="winTabs" role="tablist" aria-label={name}>
      {pages.map(({label,icon},i)=><button key={label} type="button" role="tab"
        id={id+'-tab'+i} aria-controls={id+'-pane'+i} aria-selected={active===i}
        tabIndex={active===i?0:-1} onClick={()=>select(i)} onKeyDown={e=>{
          const next=e.key==='ArrowRight'?i+1:e.key==='ArrowLeft'?i-1:
            e.key==='Home'?0:e.key==='End'?pages.length-1:undefined
          if(next===undefined)return
          e.preventDefault()
          const target=(next+pages.length)%pages.length
          select(target)
          document.getElementById(id+'-tab'+target)?.focus()
        }}>{icon}{label}</button>)}
    </div>
    {pages.map(({content,label},i)=><div key={label} role="tabpanel" id={id+'-pane'+i}
      aria-labelledby={id+'-tab'+i} hidden={active!==i}>{content}</div>)}
  </>
}

export function WindowsReport({children}:{children:ReactNode}){
  const dialog=useRef<HTMLDialogElement>(null)
  return <div className="winReport">
    <button className="link" aria-haspopup="dialog" onClick={()=>dialog.current?.showModal()}><Info/>How this worked</button>
    <dialog className="takeReport" ref={dialog} aria-labelledby="winReportTitle">
      <div className="sectionTitle"><h2 id="winReportTitle">How this worked</h2>
        <IconButton label="Close report" onClick={()=>dialog.current?.close()}><X/></IconButton></div>
      {children}
    </dialog>
  </div>
}

type SwitchProps={label:string,value?:boolean,save:(value:boolean)=>Promise<void>}
export function WindowsSwitch({label,value,save}:SwitchProps){
  const [busy,setBusy]=useState(false)
  return <label className="winSwitch">{label}
    <input type="checkbox" checked={!!value} disabled={busy||value===undefined} onChange={async e=>{
      setBusy(true)
      try{await save(e.target.checked)}finally{setBusy(false)}
    }}/>
  </label>
}

type SaveAction=(id:keyof ActionKeys,value:string|null)=>Promise<boolean>
const labels={dive:'Start or finish Flow Dive',recover:'Insert a pending draft',confirm:'Confirm a Nova action'}
function ShortcutEditor({current,save,action,edit,editing}:{
  current:string,save:(keys:string)=>Promise<boolean>,action?:keyof ActionKeys,
  edit:(open:boolean)=>void,editing:boolean
}){
  const [keys,setKeys]=useState('')
  const [busy,setBusy]=useState(false)
  const change=useRef<HTMLButtonElement>(null)
  const input=useRef<HTMLInputElement>(null)
  useEffect(()=>{
    if(editing)return window.platform?.recordShortcut?.(setKeys)
  },[editing])
  const id=action?'winKeys-'+action:'winKeys'
  const label=action?labels[action]:'Start or finish signing'
  function finish(){
    edit(false)
    requestAnimationFrame(()=>change.current?.focus())
  }
  async function apply(value:string){
    if(busy)return
    setBusy(true)
    try{if(await save(value))finish()}finally{setBusy(false)}
  }
  return <section className="winShortcut" aria-label={label}>
    <h3>{label}</h3>
    {editing?<form className="winKeyEdit" onSubmit={e=>{e.preventDefault();void apply(keys)}}
      onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();if(!busy)finish()}}}>
      <label htmlFor={id}>{action?'New shortcut':'Global shortcut'}</label>
      <p id={id+'-help'}>Press or type {action?'Ctrl + Shift, Ctrl + Alt or Alt + Shift':'Ctrl + Shift or Ctrl + Alt'} with a letter, number, Space{action?', Enter':''} or F1–F12.</p>
      <input id={id} aria-label={action?label+' shortcut':undefined} ref={input} value={keys} maxLength={34} aria-describedby={id+'-help'}
        placeholder="Ctrl + Shift + K" disabled={busy} onChange={e=>setKeys(e.target.value)}
        onKeyDown={e=>{
          if(e.metaKey||!(e.ctrlKey&&(e.shiftKey||e.altKey)||action&&e.shiftKey&&e.altKey))return
          const key=/^Digit[0-9]$/.test(e.code)?e.code.slice(-1):e.key===' '?'Space':e.key==='Enter'?'Enter':e.key.toUpperCase()
          if(!/^(?:[A-Z0-9]|Space|F[1-9]|F1[0-2])$/.test(key)&&!(action&&key==='Enter'))return
          e.preventDefault()
          setKeys([e.ctrlKey&&'Ctrl',e.shiftKey&&'Shift',e.altKey&&'Alt',key].filter(Boolean).join('+'))
        }}/>
      <div className="row">
        <button className="primary" disabled={busy||!keys.trim()}>Save</button>
        <button type="button" disabled={busy} onClick={finish}>Cancel</button>
        <button type="button" className="link" disabled={busy} onClick={()=>void apply(action?'':'Double Caps Lock')}>
          {action?'Restore default':'Restore double Caps Lock'}</button>
      </div>
    </form>:<div className="winKeyRow">
      <kbd>{current==='Double Caps Lock'?'Caps Lock × 2':action?formatShortcut(current):current||'Unavailable'}</kbd>
      <button ref={change} aria-label={action?'Change shortcut for '+label:undefined} onClick={()=>{
        setKeys(current==='Double Caps Lock'?'':current)
        edit(true)
        requestAnimationFrame(()=>input.current?.select())
      }}>Change shortcut</button>
    </div>}
  </section>
}

function NovaConnection(){
  const key=window.platform?.novaKey
  const follow=window.platform?.novaFollowUps
  const [listening,setListening]=useState<boolean>()
  useEffect(()=>{if(follow)void follow().then(setListening).catch(()=>setError(true))},[follow])
  const [saved,setSaved]=useState(false)
  const [value,setValue]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState(false)
  useEffect(()=>{
    if(key)void key().then(setSaved).catch(()=>setError(true))
  },[key])
  if(!key)return null
  async function save(remove=false){
    if(!key||busy)return
    setBusy(true)
    setError(false)
    try{
      setSaved(await key(remove?null:value.trim()))
      setValue('')
    }catch{setError(true)}
    finally{setBusy(false)}
  }
  return <section className="novaConnection">
    <h3>Computer control</h3>
    <p>Connect a personal OpenAI API key for tasks that need Nova to see your screen. Windows encrypts the saved key. OpenAI API charges apply.</p>
    {saved?<div className="winKeyRow"><strong>API key saved</strong>
      <button disabled={busy} onClick={()=>void save(true)}>Remove key</button></div>:
      <div className="novaSecret">
        <input aria-label="OpenAI API key" type="password" autoComplete="off" spellCheck={false} placeholder="OpenAI API key" value={value}
          maxLength={500} onChange={event=>setValue(event.target.value)} onKeyDown={event=>{
            if(event.key==='Enter'&&value.trim()){event.preventDefault();void save()}
          }}/>
        <button disabled={busy||!value.trim()} onClick={()=>void save()}>Save key</button>
      </div>}
    {error&&<p role="alert">Couldn’t update the key. Check the API key and your Windows profile.</p>}
    <p>Nova starts after a pause in signing. Screen tasks send the active display and request to OpenAI. Press Esc to stop.</p>
    {follow&&<label className="autoChoice"><input type="checkbox" checked={!!listening} disabled={listening===undefined}
      onChange={e=>void follow(e.target.checked).then(setListening).catch(()=>setError(true))}/>Keep signing while Nova works</label>}
    {listening&&<p>Sign another task, change plans or stop. The camera stays on during computer control and review. Sign-Speak and OpenAI usage counts toward your limits.</p>}
  </section>
}

type Sections={
  initial?:string,
  change:()=>void, current:string, save?:(keys:string)=>Promise<boolean>,
  actions?:ActionKeys, saveAction:SaveAction,
  camera:ReactNode,automatic:ReactNode,mascot:ReactNode,display:ReactNode,privacy:ReactNode
}
export function WindowsSettings({initial,change,current,save,actions,saveAction,camera,automatic,mascot,display,privacy}:Sections){
  const [editing,edit]=useState<'signing'|keyof ActionKeys>()
  const editor=(id:NonNullable<typeof editing>)=>({
    editing:editing===id,edit:(open:boolean)=>{if(open)change();edit(open?id:undefined)}
  })
  return <WindowsTabs initial={initial} name="Settings categories" change={()=>{edit(undefined);change()}} pages={[
    {label:'Camera',icon:<Video/>,content:camera},
    {label:'Shortcuts',icon:<Keyboard/>,content:<>
      {save?<ShortcutEditor current={current} save={save} {...editor('signing')}/>:<kbd>{current||'Unavailable'}</kbd>}
      {current==='Double Caps Lock'&&<p>Also works with <kbd>{signingShortcut('Windows')}</kbd></p>}
      {automatic}
      {actions?(Object.keys(labels) as (keyof ActionKeys)[]).map(id=>
        <ShortcutEditor key={id} current={actions[id]} action={id} {...editor(id)} save={value=>saveAction(id,value||null)}/>):
        <div className="winKeyRow">Insert a pending draft <kbd>{recoveryShortcut('Windows')}</kbd></div>}
      <div className="winKeyRow">Cancel signing <kbd>Esc</kbd></div>
    </>},
    {label:'Flow Dive',icon:<MousePointer2/>,content:<>
      <h3>Flow Dive</h3>
      {mascot}
      <p>Click Nova to sign a command. Drag to move or choose × to close. The Flow Dive shortcut brings Nova back.</p>
      <p>Basic commands use local controls or send the request and recent destination to OpenAI through Cloudflare.</p>
      <NovaConnection/>
    </>},
    {label:'Display & sound',icon:<SlidersHorizontal/>,content:<>
      <h3>Flowbar</h3>{display}
    </>},
    {label:'Privacy',icon:<ShieldCheck/>,content:privacy}
  ]}/>
}
