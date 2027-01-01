import {useLayoutEffect,useRef,useState} from 'react'
import {Copy,Redo2,Trash2,Undo2} from 'lucide-react'
import {direct,History,invitation} from '../core/draft'
import {CameraPanel} from './camera'
import {IconButton} from './brand'
import {formatShortcut,type Platform} from './platform'

export function useDraft(){
  const [history]=useState(()=>new History())
  const [,refresh]=useState(0)
  function edit(value:string){
    history.push(direct(value))
    refresh(history.revision)
  }
  function move(step:'undo'|'redo'){
    history[step]()
    refresh(history.revision)
  }
  return {history,edit,move}
}
type Props={
  app:Platform,live:boolean,suspended:boolean,shortcut:string,draft:ReturnType<typeof useDraft>,
  take:{current?: (value:string)=>boolean},active:boolean,setActive:(active:boolean)=>void
}
// Only one field may acknowledge an insertion. Suspend the editor while its
// modal tour owns the shortcut, and never share the two fields’ histories.
export function useFlowbarField({app,draft:{history,edit},setActive,suspended,onStart,onInsert}:
  Pick<Props,'app'|'draft'|'setActive'> & {suspended?:boolean,onStart?:()=>void,onInsert?:()=>void}){
  const field=useRef<HTMLTextAreaElement>(null)
  const range=useRef<{id:number,start:number,end:number,revision:number}>()
  const caret=useRef<number>()
  const callbacks=useRef({edit,onStart,onInsert})
  callbacks.current={edit,onStart,onInsert}
  useLayoutEffect(()=>{
    if(caret.current===undefined||!field.current)return
    field.current.setSelectionRange(caret.current,caret.current)
    caret.current=undefined
  })
  useLayoutEffect(()=>{
    if(suspended)return
    const off=app.onDraft?.(({id,phase,text:value})=>{
      const el=field.current
      if(!el)return false
      if(phase==='start'){
        range.current={id,start:el.selectionStart,end:el.selectionEnd,revision:history.revision}
        callbacks.current.onStart?.()
        setActive(true)
        return true
      }
      const selected=range.current
      if(selected?.id!==id)return false
      if(phase==='end'){
        range.current=undefined
        setActive(false)
        if(!document.hidden)el.focus({preventScroll:true})
        return true
      }
      if(!value?.trim()||document.hidden||el.closest('[hidden]')||history.revision!==selected.revision)return false
      const before=el.value.slice(0,selected.start),after=el.value.slice(selected.end)
      const translated=value.trim()
      const gap=/\S$/.test(before)&&!/[([{“‘]$/.test(before)&&!/^\p{P}/u.test(translated)?' ':''
      const prefix=before+gap+translated
      caret.current=prefix.length
      callbacks.current.edit(prefix+(/^[\p{L}\p{N}]/u.test(after)?' ':'')+after)
      callbacks.current.onInsert?.()
      return true
    })
    return ()=>{
      off?.()
      range.current=undefined
      void app.draftFocus?.(false)
    }
  },[app,history,setActive,suspended])
  return {ref:field,onFocus:()=>void app.draftFocus?.(true),onBlur:()=>void app.draftFocus?.(false)}
}

export function WindowsDraft({app,live,shortcut,draft,take,active,setActive,suspended}:Props){
  const {history,edit,move:jump}=draft
  const [notice,notify]=useState('')
  const binding=useFlowbarField({app,draft,setActive,suspended,onStart:()=>notify('')})
  const field=binding.ref
  const text=history.current.text
  const words=text.match(/\S+/g)?.length||0
  const key=shortcut==='Double Caps Lock'?'Caps Lock × 2':formatShortcut(shortcut)
  useLayoutEffect(()=>{
    take.current=value=>{
      if(active||history.current.text.trim())return false
      edit(value)
      return true
    }
    return ()=>{take.current=undefined}
  },[active,history,take])
  async function start(){
    notify('')
    field.current?.focus()
    try{
      if(await app.startDraft?.())return
    }catch{}
    notify('Couldn’t open the Flowbar. Close any active session and try again.')
  }
  function move(step:'undo'|'redo'){jump(step);notify('')}
  async function copy(){
    try{await navigator.clipboard.writeText(text);notify('Copied')}
    catch{field.current?.select();notify(app.name==='macOS'?'Press Command + C to copy.':'Press Ctrl + C to copy.')}
  }
  return <section className="winDraft" aria-label="SignFlow editor">
    <div className="draftPaper">
      <div className="draftRow">
        <h2>Your draft</h2>
        <div>
          <IconButton label="Undo" disabled={active||!history.past.length} onClick={()=>move('undo')}><Undo2/></IconButton>
          <IconButton label="Redo" disabled={active||!history.future.length} onClick={()=>move('redo')}><Redo2/></IconButton>
          <IconButton label="Clear draft" disabled={active||!text} onClick={()=>{edit('');notify('');field.current?.focus()}}><Trash2/></IconButton>
        </div>
      </div>
      <textarea aria-label="Your draft" {...binding} value={text} readOnly={active}
        onChange={e=>{notify('');edit(e.target.value)}}
        onKeyDown={e=>{
          if(active||!(app.name==='macOS'?e.metaKey:e.ctrlKey))return
          const k=e.key.toLowerCase()
          if(k==='z'||k==='y'){e.preventDefault();move(k==='y'||e.shiftKey?'redo':'undo')}
        }}
        placeholder={!live?'Type here to try the editor.':shortcut==='Double Caps Lock'?'Type here or press Caps Lock twice to sign.':
          key?'Type here or press '+key+' to sign.':'Type here or start the Flowbar.'}/>
      <div className="draftRow">
        <span>{words} {words===1?'word':'words'}</span>
        <button className="link" disabled={!words} onClick={copy}><Copy/>Copy draft</button>
      </div>
    </div>
    {!live&&!text&&<button className="link" onClick={()=>edit(invitation)}>Use an example</button>}
    {notice&&<p role="status">{notice}</p>}
    <CameraPanel flowbar={{start,active,shortcut:key,live}} busy={false} setBusy={()=>{}} onText={()=>{}} replacing={false} abort={()=>{}}/>
  </section>
}
