import {useEffect,useId,useRef,useState,type ReactNode} from 'react'
import {Video,Keyboard,MousePointer2,SlidersHorizontal,ShieldCheck,WholeWord,Info,X} from 'lucide-react'
import {IconButton} from './brand'
import {formatShortcut,recoveryShortcut,signingShortcut,type ActionKeys} from './platform'

type Page={label:string,icon?:ReactNode,content:ReactNode}

// Keep inactive panels mounted so a tab change never discards edits.
export function WindowsTabs({name,pages,change}:{name:string,pages:Page[],change?:(index:number)=>void}){
  const id=useId()
  const [index,setIndex]=useState(0)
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

type SwitchProps={label:string,value?:boolean,disabled?:boolean,save:(value:boolean)=>Promise<void>}
export function WindowsSwitch({label,value,disabled,save}:SwitchProps){
  const [busy,setBusy]=useState(false)
  return <label className="winSwitch">{label}
    <input type="checkbox" checked={!!value} disabled={disabled||busy||value===undefined} onChange={async e=>{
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
  const mac=window.platform?.name==='macOS'
  const modifiers=mac?(action?'Command or Control plus Shift or Option':'Command + Shift or Command + Option'):
    action?'Ctrl + Shift, Ctrl + Alt or Alt + Shift':'Ctrl + Shift or Ctrl + Alt'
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
      <p id={id+'-help'}>Press or type {modifiers} with a letter, number, Space{action?', Enter':''} or F1–F12.</p>
      <input id={id} aria-label={action?label+' shortcut':undefined} ref={input} value={keys} maxLength={34} aria-describedby={id+'-help'}
        placeholder={mac?"Command + Shift + K":"Ctrl + Shift + K"} disabled={busy} onChange={e=>setKeys(e.target.value)}
        onKeyDown={e=>{
          if(mac){
            if(e.metaKey===e.ctrlKey||!e.metaKey&&!action||!(e.shiftKey||e.altKey))return
          }else if(e.metaKey||!(e.ctrlKey&&(e.shiftKey||e.altKey)||action&&e.shiftKey&&e.altKey))return
          // Option can replace event.key with a symbol or dead key.
          const key=/^Digit[0-9]$/.test(e.code)||mac&&/^Key[A-Z]$/.test(e.code)?e.code.slice(-1):
            e.key===' '?'Space':e.key==='Enter'?'Enter':e.key.toUpperCase()
          if(!/^(?:[A-Z0-9]|Space|F[1-9]|F1[0-2])$/.test(key)&&!(action&&key==='Enter'))return
          e.preventDefault()
          setKeys([e.metaKey&&'Command',e.ctrlKey&&'Ctrl',e.shiftKey&&'Shift',e.altKey&&(mac?'Option':'Alt'),key].filter(Boolean).join('+'))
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
  const follow=window.platform?.novaFollowUps
  const [listening,setListening]=useState<boolean>()
  useEffect(()=>{if(follow)void follow().then(setListening).catch(()=>setError(true))},[follow])
  const [error,setError]=useState(false)
  return <section className="novaConnection">
    <h3>Computer control</h3>
    <p>Sign your request, then pause to start. Press Esc to stop. For screen tasks, SignFlow sends your request and active display to OpenAI through Cloudflare.</p>
    {error&&<p role="alert">Couldn’t update the signing preference. Try again.</p>}
    {follow&&<label className="autoChoice"><input type="checkbox" checked={!!listening} disabled={listening===undefined}
      onChange={e=>void follow(e.target.checked).then(setListening).catch(()=>setError(true))}/>Keep signing while Nova works</label>}
    {listening&&<p>Sign another task, change plans or stop. The camera stays on during computer control and review.</p>}
  </section>
}

type Sections={
  change:()=>void, current:string, save?:(keys:string)=>Promise<boolean>,
  actions?:ActionKeys, saveAction:SaveAction,
  camera:ReactNode,automatic:ReactNode,mascot:ReactNode,display:ReactNode,privacy:ReactNode,writing:ReactNode
}
export function WindowsSettings({change,current,save,actions,saveAction,camera,automatic,mascot,display,privacy,writing}:Sections){
  const platform=window.platform!.name
  const [editing,edit]=useState<'signing'|keyof ActionKeys>()
  const editor=(id:NonNullable<typeof editing>)=>({
    editing:editing===id,edit:(open:boolean)=>{if(open)change();edit(open?id:undefined)}
  })
  return <WindowsTabs name="Settings categories" change={()=>{edit(undefined);change()}} pages={[
    {label:'Camera',icon:<Video/>,content:camera},
    {label:'Shortcuts',icon:<Keyboard/>,content:<>
      {save?<ShortcutEditor current={current} save={save} {...editor('signing')}/>:<kbd>{current||'Unavailable'}</kbd>}
      {current==='Double Caps Lock'&&<p>Also works with <kbd>{signingShortcut(platform)}</kbd></p>}
      {automatic}
      {actions?(Object.keys(labels) as (keyof ActionKeys)[]).map(id=>
        <ShortcutEditor key={id} current={actions[id]} action={id} {...editor(id)} save={value=>saveAction(id,value||null)}/>):
        <div className="winKeyRow">Insert a pending draft <kbd>{recoveryShortcut(platform)}</kbd></div>}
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
    {label:'Writing',icon:<WholeWord/>,content:writing},
    {label:'Privacy',icon:<ShieldCheck/>,content:privacy}
  ]}/>
}
