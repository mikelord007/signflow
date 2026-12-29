import {Fragment,useEffect,useState,useRef,type ReactNode} from 'react'
import {Check,Copy,ClipboardList,Link2,MousePointer2,Package,Pin,RefreshCw,Trash2,Undo2} from 'lucide-react'
import {alternate,explanation,fixture,orderLine,propose,validAnswer,type Field,type Answer,type Override} from '../core/form'
import type {Platform} from './platform'

type FormBridge={
  capture():Promise<{field:Field,origin:string,replaced?:string}>,
  write(id:string,value:string,undo?:boolean):Promise<boolean>,
  remove(id:string):Promise<void>,reset():void,onChange?(fn:()=>void):()=>void
}
declare global {interface Window {signflowForm?:FormBridge}}
export type FormCapture={
  busy:boolean,setBusy:(v:boolean)=>void,onText:(s:string)=>void,
  replacing:boolean,abort:()=>void,help?:()=>void,text?:string
}
export type FormExtras={
  text:string,setText:(s:string)=>void,pin:string,applyPreference:(s:string)=>void,disabled:boolean,scope:string
}
type Props={
  app?:Platform,live:boolean,camera?:(props:FormCapture)=>ReactNode,extras?:(props:FormExtras)=>ReactNode,
  reviewBlocked?:boolean,onReset?:()=>void
}
type Entry={
  field:Field,include:boolean,override?:Override,choice?:string,approved?:string,written?:string
}
function selected(field:Field):Entry{return {field,include:true}}
type Control=HTMLSelectElement|HTMLInputElement|HTMLTextAreaElement

function ControlBox({field,label,value,change,save,disabled}:{field:Field,label:string,value?:string,change?:(v:string)=>void,save?:(el:Control|null)=>void,disabled?:boolean}){
  const props={'aria-label':label,ref:save,value,disabled,onChange:change?(e:{target:{value:string}})=>change(e.target.value):undefined}
  if(field.options)return <select {...props}><option value="">Choose an option</option>{field.options.map(option=><option key={option}>{option}</option>)}</select>
  if(field.multiline)return <textarea {...props} rows={2} placeholder={label}/>
  return <input {...props} type="text" placeholder={label}/>
}

export function SupportForm({app,live,camera,extras,reviewBlocked=false,onReset}:Props){
  const chrome=app?.name==='Chrome', win=app?.name==='Windows', sample=!app&&!live
  const bridge=chrome?window.signflowForm:undefined
  const initial=()=>chrome?[]:fixture.map(selected)
  const [rows,setRows]=useState<Entry[]>(initial)
  const [text,update]=useState(sample?explanation:'')
  const [scripted,setScripted]=useState(sample)
  const [line,setLine]=useState(sample?orderLine:'')
  const [pin,setPin]=useState('')
  const [preference,setPreference]=useState('')
  const [status,notify]=useState('')
  const [origin,setOrigin]=useState('')
  const [native,setNative]=useState('')
  const [busy,setBusy]=useState(false)
  const [writing,setWriting]=useState(false)
  const [stale,setStale]=useState('')
  const [replacement,replace]=useState('')
  const [view,inspect]=useState('')
  const [epoch,setEpoch]=useState(0)
  const guard=useRef(0)
  const locked=useRef(false)
  const confirmed=useRef(new Map<string,string>())
  const targets=useRef(new Map<string,Control>())
  const disabled=busy||writing||reviewBlocked
  const scope=chrome?origin:win?(native?'Windows:'+native.split(' - text field')[0]:''):location.origin==='null'?'':location.origin
  const clearReview=useRef(onReset)
  clearReview.current=onReset
  const sources={text,pin,preference}

  // Bind a choice and a replacement approval to the exact proposed reading,
  // so editing one answer never silently accepts a change in a different one.
  const review=rows.map(row=>{
    const {field}=row
    const proposal=propose(field,sources,row.override)
    const choices=proposal.answers.filter(a=>validAnswer(field,sources,a,row.override))
    const answer=choices.length===1?choices[0]:choices.find(a=>identity(a)===row.choice)
    const value=row.written??answer?.value??row.override?.value??''
    const different=field.previous!==value
    const needsApproval=!!field.previous&&different&&!!answer&&row.approved!==identity(answer)
    const conflict=!answer&&(choices.length>1||!!row.override?.value)
    return {...row,value,choices,answer,different,needsApproval,conflict,reason:proposal.reason}
  })
  type Review=typeof review[number]
  const remaining=review.filter(r=>r.include&&r.written===undefined)
  const ready=remaining.filter(r=>r.answer&&r.different&&!r.needsApproval)
  const held=remaining.filter(r=>r.needsApproval||r.conflict)
  const written=review.filter(r=>r.written!==undefined)
  function identity(a:Answer){return JSON.stringify([a.targetId,a.value,a.evidence.source,a.evidence.lock])}
  function patch(id:string,changes:Partial<Entry>){
    setRows(list=>list.map(r=>r.field.id===id?{...r,...changes}:r))
  }
  function edit(id:string,value:string,source:Override['source']='edit'){
    patch(id,{override:{value,source},choice:undefined,approved:undefined})
    notify('')
  }
  function setText(next:string){update(next);notify('')}
  function reset(){
    guard.current++;locked.current=false
    confirmed.current.clear()
    bridge?.reset();app?.reset();clearReview.current?.()
    setEpoch(n=>n+1);setBusy(false);setWriting(false)
    setText('');setLine('');setPin('');setPreference('');setOrigin('');setNative('')
    setScripted(false);inspect('');replace('');setStale('')
    setRows(initial())
    if(!app)for(const el of targets.current.values())el.value=''
    notify('Form answers cleared.')
  }
  useEffect(()=>{
    const changed=()=>{
      guard.current++;locked.current=false;bridge?.reset()
      clearReview.current?.()
      setRows([]);setOrigin('');setWriting(false);setBusy(false)
      setLine('');setPin('');setPreference('');inspect('');replace('');setEpoch(n=>n+1)
      const labels=[...confirmed.current.values()]
      confirmed.current.clear()
      notify('You changed pages. '+(labels.length?'Already filled '+labels.join(', ')+'. ':'')+'Check the previous page before choosing fields again.')
    }
    const unbind=app?.onChange?.(changed)
    const watch=bridge?.onChange?.(changed)
    const dispose:unknown=app?.onTarget?.(()=>{
      setNative('')
      void app.target().then(setNative).catch(()=>notify('SignFlow couldn’t confirm the text box. You can copy each answer instead.'))
    })
    return ()=>{guard.current++;unbind?.();watch?.();if(typeof dispose==='function')dispose();bridge?.reset();app?.reset()}
  },[app,bridge])

  async function capture(){
    if(!bridge||locked.current)return
    const run=guard.current
    setWriting(true);locked.current=true
    try{
      const {field,origin,replaced}=await bridge.capture()
      if(guard.current!==run)return
      setRows(prev=>[...prev.filter(r=>r.field.id!==replaced),selected(field)])
      setOrigin(origin);notify('Added '+field.label+'. Select the next field to add it.')
    }catch{if(guard.current===run)notify('Choose a visible field on the form. SignFlow skips sensitive fields and those it can’t fill safely.')}
    finally{if(guard.current===run){setWriting(false);locked.current=false}}
  }
  async function previewSelection(){
    const run=guard.current
    try{
      const data=await app!.selection!()
      if(!data.quote)throw Error()
      if(run===guard.current){setLine(data.quote);notify('Check the selected line before pinning.')}
    }catch{if(run===guard.current)notify('Select plain text on the page or paste an order line.')}
  }
  function applyPreference(next:string){
    setPreference(next)
    setRows(list=>list.map(r=>r.field.kind==='contact'&&!r.written?{...r,choice:undefined,approved:undefined}:r))
    notify(next?'Review your contact instructions before filling the form.':'Preference removed.')
  }
  function choosePin(next:string){
    setPin(next)
    setRows(list=>list.map(r=>r.field.kind==='order'&&!r.written?{...r,choice:undefined,approved:undefined}:r))
    notify(next?'Order line pinned for this form.':'Order line removed.')
  }
  function resign(row:Review){
    if(live){replace(row.field.id);notify('Sign a new answer for '+row.field.label+'.');return}
    edit(row.field.id,alternate[row.field.kind],'resign')
    notify('Review the new sample answer for '+row.field.label+'.')
  }
  async function copy(value:string){
    try{await navigator.clipboard.writeText(value);notify('Answer copied.')}
    catch{notify('Select the answer to copy it manually.')}
  }
  async function writeOne(row:Review,undo:boolean){
    const {field,answer,override}=row
    if(!undo&&(!answer||!validAnswer(field,sources,answer,override)))return false
    const next=undo?field.previous:row.value
    if(chrome)return !!await bridge?.write(field.id,next,undo)
    if(win)return !undo&&!!native&&await app!.insert(next)
    const el=targets.current.get(field.id)
    if(!el||!el.isConnected||el.disabled||el.value!==(undo?row.written:field.previous))return false
    el.value=next
    return el.value===next
  }
  async function fill(undo=false,one?:Review){
    if(disabled||locked.current||replacement||(!undo&&!one&&held.length))return
    const run=guard.current
    locked.current=true;setWriting(true)
    const completed:string[]=[]
    let stopped=''
    setStale('')
    try{
      for(const row of one?[one]:undo?[...written].reverse():ready){
        if(guard.current!==run)return
        stopped=row.field.label
        if(!await writeOne(row,undo)||run!==guard.current){
          if(run===guard.current)setStale(row.field.id)
          break
        }
        patch(row.field.id,{written:undo?undefined:row.value})
        if(undo)confirmed.current.delete(row.field.id)
        else confirmed.current.set(row.field.id,row.field.label)
        completed.push(row.field.label)
        stopped=''
      }
    }catch{/* uncertain writes stay unconfirmed */}
    finally{
      if(run===guard.current){
        if(win)setNative('')
        const summary=completed.length?(undo?'Restored ':'Filled ')+completed.join(', ')+'. ':''
        notify(summary+(stopped?'Stopped at '+stopped+'. Check the page before retrying or copying.':'Nothing was submitted.'))
        setWriting(false);locked.current=false
      }
    }
  }
  const replacing=rows.find(r=>r.field.id===replacement)
  return <div className="columns supportForm">
    {!app&&<section className="source" aria-label="Practice support form">
      <div className="eyebrow"><Package/>Practice form</div>
      <h3>Report a problem</h3>
      <p>Choose which fields to fill. You can try this form without sending a support request.</p>
      {rows.map(({field,include,written})=><div className="practiceField" key={field.id}>
        <label><input type="checkbox" aria-label={'Include '+field.label} checked={include} disabled={disabled||!!written} onChange={()=>patch(field.id,{include:!include})}/>{field.label}</label>
        <ControlBox field={field} label={field.label} save={el=>{if(el)targets.current.set(field.id,el)}}/>
      </div>)}
      <small>Undo keeps your edits. It stops at the first answer you changed.</small>
    </section>}
    <section className="editor" aria-label="Review form answers">
      <div className="sectionTitle"><div className="eyebrow"><ClipboardList/>Form answers</div>
        <button disabled={busy||writing} className="link" onClick={reset}><Trash2/>Clear form</button></div>
      {chrome&&<div className="formTarget">
        <p>Select a field on the page, then add it here. Review each answer before filling the form.</p>
        <button disabled={disabled||!bridge} onClick={capture}><MousePointer2/>Add focused field</button>
        {origin&&<small>{origin}</small>}
      </div>}
      {win&&<div className="formTarget">
        <p>Copy each answer into your form. If you chose Open editor on the floating bar, check the selected text box before inserting an answer.</p>
        <strong>{native||'No text box selected'}</strong>
      </div>}
      <div className="formPin">
        <label>Order line<input type="text" placeholder="Paste an order line" value={line} disabled={disabled} maxLength={1000} onChange={e=>setLine(e.target.value)}/></label>
        <div className="row">
          {app?.selection&&<button className="link" disabled={disabled} onClick={previewSelection}>Preview selection</button>}
          {line.trim()!==pin&&<button className="link" disabled={disabled||!line.trim()} onClick={()=>choosePin(line.trim())}><Pin/>{pin?'Replace pin':'Pin order line'}</button>}
          {pin&&<button className="link" disabled={disabled} onClick={()=>choosePin('')}>Remove pin</button>}
        </div>
        {pin&&<small><Pin/> Pinned · {pin}</small>}
      </div>
      {live&&camera&&<fieldset key={epoch} disabled={writing} className="formCamera">
        {replacing&&<p>Replace only {replacing.field.label}. <button className="link" disabled={busy} onClick={()=>replace('')}>Cancel replacement</button></p>}
        {camera({busy,setBusy,text,help:app?.cameraHelp,replacing:!!replacement,abort:()=>replace(''),onText:s=>{
          if(!s.trim()){notify('No answer received. Try signing again.');return}
          if(replacement){edit(replacement,s,'resign');replace('')}
          else{setScripted(false);setText(s)}
        }})}
      </fieldset>}
      <div className="transcript">
        <label className="eyebrow" htmlFor="form-explanation">{scripted&&text===explanation?'Sample explanation':'Your explanation'}</label>
        <textarea id="form-explanation" rows={3} value={text} disabled={disabled} maxLength={4096} placeholder="Describe the problem and what you’d like to happen." onChange={e=>setText(e.target.value)}/>
        {!live&&!text&&<button className="link" disabled={disabled} onClick={()=>{setScripted(true);setText(explanation);setLine(orderLine)}}>Try a sample order</button>}
      </div>
      <Fragment key={scope+'-'+epoch}>{extras?.({text,setText,pin,applyPreference,disabled,scope})}</Fragment>
      {preference&&<small>Selected preference · {preference} <button className="link" disabled={disabled} onClick={()=>applyPreference('')}>Remove preference</button></small>}
      <div className="formAnswers">
        {review.filter(row=>app||row.include).map(row=>{
          const {field,answer,include,choices,reason,value,written,override}=row
          const {id,label}=field
          const frozen=disabled||written!==undefined
          const evidence=answer?.evidence
          return <div className="answer" key={id}>
            <div className="sectionTitle">
              {app?<label><input type="checkbox" aria-label={'Include '+label} disabled={frozen} checked={include} onChange={()=>patch(id,{include:!include})}/>{label}</label>:<strong>{label}</strong>}
              {written?<small><Check/> Filled</small>:chrome?<button className="link" disabled={disabled} onClick={()=>{void bridge?.remove(id);setRows(prev=>prev.filter(r=>r.field.id!==id))}}>Remove field</button>:null}
            </div>
            {include&&<>
              {written?<p>{written}</p>:<>
                {choices.length>1&&<div className="notice">Choose one answer{choices.map(a=><button key={identity(a)} aria-pressed={a===answer} onClick={()=>patch(id,{choice:identity(a),approved:undefined})} disabled={disabled}>{a.value} · {({preference:'Preference',pin:'Pin',text:'Explanation',edit:'Typed',resign:'Re-signed'})[a.evidence.source]}</button>)}</div>}
                <ControlBox field={field} label={'Proposed '+label} value={value} change={v=>edit(id,v)} disabled={disabled}/>
                {override?.source==='resign'&&field.options&&<small>{scripted?'Sample answer':'New answer'} · {override.value}</small>}
                {!answer&&!choices.length&&<small>{reason||'No match. Enter an answer or leave blank.'}</small>}
                {answer&&field.previous&&row.different&&<label className="confirmBefore">
                  <input type="checkbox" disabled={disabled} checked={!row.needsApproval} onChange={e=>patch(id,{approved:e.target.checked?identity(answer):undefined})}/>
                  Replace “{field.previous}” with “{answer.value}”
                </label>}
                {!app&&stale===id&&<button className="link" disabled={disabled} onClick={()=>{
                  const previous=targets.current.get(id)?.value??''
                  patch(id,{field:{...field,previous},approved:undefined});setStale('');notify('Review the updated field.')
                }}>Check current value</button>}
              </>}
              <div className="row">
                {evidence&&!written&&<button className="link" onClick={()=>inspect(view===id?'':id)} aria-expanded={view===id}><Link2/>{view===id?'Hide source':answer.inferred?'Why this suggestion?':'Show source'}</button>}
                {!written&&(live||scripted)&&<button className="link" disabled={frozen||!!replacement} onClick={()=>resign(row)}><RefreshCw/>{scripted?'Try another sample':'Sign again'} · {label}</button>}
                {override&&!written&&<button className="link" disabled={frozen} onClick={()=>patch(id,{override:undefined,approved:undefined})}>Restore suggestion</button>}
                <button className="link" aria-label={'Copy '+label} disabled={disabled||!answer&&!written} onClick={()=>copy(value)}><Copy/>Copy</button>
                {win&&native&&!written&&<button disabled={disabled||!answer||!!replacement} onClick={()=>fill(false,row)}>Insert into {native}</button>}
              </div>
              {view===id&&evidence&&!written&&<div className="formEvidence">
                <small>{({pin:'Pinned order line',text:'Explanation',edit:'Typed answer',resign:scripted?'Sample answer':'New signed answer',preference:'Selected preference'})[evidence.source]}</small>
                {evidence.lock}
              </div>}
            </>}
          </div>
        })}
      </div>
      {!win&&<>
        {!!held.length&&<small>Review or exclude {held.map(r=>r.field.label).join(', ')} before filling.</small>}
        <div className="actions">
          <button className="primary" disabled={disabled||!!replacement||!ready.length||!!held.length} onClick={()=>fill()}>Fill selected fields</button>
          {!!written.length&&<button disabled={disabled||!!replacement} onClick={()=>fill(true)}><Undo2/>Undo fill</button>}
        </div>
      </>}
      {status&&<div className="notice" role="status">{status}</div>}
      <small>SignFlow matches answers on this device, skips blanks and never submits the form.</small>
    </section>
  </div>
}
