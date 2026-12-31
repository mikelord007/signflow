import {useId,useRef,useState,type ReactNode} from 'react'
import {Video,Keyboard,MousePointer2,SlidersHorizontal,ShieldCheck,Info,X} from 'lucide-react'
import {IconButton} from './brand'
import {recoveryShortcut,signingShortcut} from './platform'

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

function ShortcutEditor({current,save}:{current:string,save:(keys:string)=>Promise<boolean>}){
  const [editing,edit]=useState(false)
  const [keys,setKeys]=useState('')
  const [busy,setBusy]=useState(false)
  const change=useRef<HTMLButtonElement>(null)
  const input=useRef<HTMLInputElement>(null)
  function finish(){
    edit(false)
    requestAnimationFrame(()=>change.current?.focus())
  }
  async function apply(value:string){
    setBusy(true)
    try{if(await save(value))finish()}finally{setBusy(false)}
  }
  return editing?<form className="winKeyEdit" onSubmit={e=>{e.preventDefault();void apply(keys)}}
    onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();if(!busy)finish()}}}>
    <label htmlFor="winKeys">Global shortcut</label>
    <p id="winKeyHelp">Use Ctrl + Shift or Ctrl + Alt with a letter, number, Space or F1–F12.</p>
    <input id="winKeys" ref={input} value={keys} maxLength={34} aria-describedby="winKeyHelp"
      placeholder="Ctrl + Shift + K" disabled={busy} onChange={e=>setKeys(e.target.value)}
      onKeyDown={e=>{
        if(!e.ctrlKey||!(e.shiftKey||e.altKey)||e.metaKey)return
        // Shift turns the number row into punctuation on US keyboards.
        const key=/^Digit[0-9]$/.test(e.code)?e.code.slice(-1):e.key===' '?'Space':e.key.toUpperCase()
        if(!/^(?:[A-Z0-9]|Space|F[1-9]|F1[0-2])$/.test(key))return
        e.preventDefault()
        setKeys(['Ctrl',e.shiftKey&&'Shift',e.altKey&&'Alt',key].filter(Boolean).join('+'))
      }}/>
    <div className="row">
      <button className="primary" disabled={busy||!keys.trim()}>Save</button>
      <button type="button" disabled={busy} onClick={finish}>Cancel</button>
      <button type="button" className="link" disabled={busy} onClick={()=>void apply('Double Caps Lock')}>Restore double Caps Lock</button>
    </div>
  </form>:<div className="winKeyRow">
    <kbd>{current==='Double Caps Lock'?'Caps Lock × 2':current||'Unavailable'}</kbd>
    <button ref={change} onClick={()=>{
      setKeys(current==='Double Caps Lock'?'':current)
      edit(true)
      requestAnimationFrame(()=>input.current?.select())
    }}>Change shortcut</button>
  </div>
}

type Sections={
  change:()=>void, current:string, save?:(keys:string)=>Promise<boolean>,
  camera:ReactNode,automatic:ReactNode,mascot:ReactNode,display:ReactNode,privacy:ReactNode
}
export function WindowsSettings({change,current,save,camera,automatic,mascot,display,privacy}:Sections){
  return <WindowsTabs name="Settings categories" change={change} pages={[
    {label:'Camera',icon:<Video/>,content:camera},
    {label:'Shortcuts',icon:<Keyboard/>,content:<>
      <h3>Start or finish signing</h3>
      {save?<ShortcutEditor current={current} save={save}/>:<kbd>{current||'Unavailable'}</kbd>}
      {current==='Double Caps Lock'&&<p>Also works with <kbd>{signingShortcut('Windows')}</kbd></p>}
      {automatic}
      <div className="winKeyRow">Cancel signing <kbd>Esc</kbd></div>
      <div className="winKeyRow">Insert a pending draft <kbd>{recoveryShortcut('Windows')}</kbd></div>
    </>},
    {label:'Flow Dive',icon:<MousePointer2/>,content:<>
      <h3>Flow Dive</h3>
      {mascot}
      <p>Click Pip to sign a command. Drag to move or right-click to hide.</p>
      <p>OpenAI receives your request and recent destination through Cloudflare. Your screen stays on this PC.</p>
    </>},
    {label:'Display & sound',icon:<SlidersHorizontal/>,content:<>
      <h3>Flowbar</h3>{display}
    </>},
    {label:'Privacy',icon:<ShieldCheck/>,content:privacy}
  ]}/>
}
