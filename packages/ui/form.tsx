import {Fragment,useEffect,useState,useRef,type ReactNode} from 'react'
import {Check,Copy,ClipboardList,Link2,Package,Pin,RefreshCw,Trash2,Undo2} from 'lucide-react'
import {alternate,explanation,fixture,orderLine,propose,validAnswer,type Field,type Answer,type Override} from '../core/form'
import type {Platform} from './platform'
import {AvatarReader} from './avatar'

type AnswerCheck={basis:string,error?:string,stale?:boolean}

export type FormCapture={
  busy:boolean,setBusy:(v:boolean)=>void,onText:(s:string)=>void,
  replacing:boolean,abort:()=>void,text?:string
}
export type FormExtras={
  text:string,setText:(s:string)=>void,pin:string,applyPreference:(s:string)=>void,disabled:boolean,scope:string
}
type Props={
  app?:Platform,live:boolean,camera?:(props:FormCapture)=>ReactNode,extras?:(props:FormExtras)=>ReactNode,
  reviewBlocked?:boolean,onReset?:()=>void
}
type Entry={
  field:Field,include:boolean,override?:Override,choice?:string,approved?:string,written?:string,checked?:AnswerCheck
}
function selected(field:Field):Entry{return {field,include:true}}
type Control=HTMLSelectElement|HTMLInputElement|HTMLTextAreaElement

function ControlBox({field,label,value,change,save,disabled}:{field:Field,label:string,value?:string,change?:(v:string)=>void,save?:(el:Control|null)=>void,disabled?:boolean}){
  const props={'aria-label':label,'aria-required':field.required||undefined,ref:save,value,disabled,onChange:change?(e:{target:{value:string}})=>change(e.target.value):undefined}
  if(field.options)return <select {...props}><option value="">Choose an option</option>{field.options.map(option=><option key={option}>{option}</option>)}</select>
  if(field.multiline)return <textarea {...props} rows={2} placeholder={label}/>
  return <input {...props} type="text" placeholder={label}/>
}

export function SupportForm({app,live,camera,extras,reviewBlocked=false,onReset}:Props){
  const win=app?.name==='Windows', sample=!app&&!live
  const initial=()=>fixture.map(selected)
  const [rows,setRows]=useState<Entry[]>(initial)
  const [text,update]=useState(sample?explanation:'')
  const [scripted,setScripted]=useState(sample)
  const [line,setLine]=useState(sample?orderLine:'')
  const [pin,setPin]=useState('')
  const [preference,setPreference]=useState('')
  const [status,notify]=useState('')
  const [native,setNative]=useState('')
  const [busy,setBusy]=useState(false)
  const [writing,setWriting]=useState(false)
  const [stale,setStale]=useState('')
  const [replacement,replace]=useState('')
  const [view,inspect]=useState('')
  const [epoch,setEpoch]=useState(0)
  const [checking,setChecking]=useState(false)
  const [summary,setSummary]=useState(false)
  const answers=useRef(new Map<string,Control>())
  const cards=useRef(new Map<string,HTMLDivElement>())
  const guard=useRef(0)
  const locked=useRef(false)
  const targets=useRef(new Map<string,Control>())
  const disabled=busy||writing||reviewBlocked
  const scope=win?(native?'Windows:'+native.split(' - text field')[0]:''):location.origin==='null'?'':location.origin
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
    const basis=JSON.stringify([answer&&identity(answer),value,field.previous,row.written,row.approved])
    const check=row.checked
    const current=check?.basis===basis
    const missing=!answer&&!conflict&&!row.written&&!field.previous
    const problem=check?.error&&(!answer||!different||!!row.written)
    const state=row.written&&!check?'Ready':!current||check?.stale?'Needs review':missing?'Missing':
      problem||needsApproval||conflict||(!answer&&!row.written&&!!row.override)?'Needs review':'Ready'
    return {...row,value,choices,answer,different,needsApproval,conflict,reason:proposal.reason,basis,current,state}
  })
  type Review=typeof review[number]
  const remaining=review.filter(r=>r.include&&r.written===undefined)
  const ready=remaining.filter(r=>r.answer&&r.different&&!r.needsApproval)
  const held=remaining.filter(r=>r.needsApproval||r.conflict)
  const checkedHold=review.some(r=>r.include&&(
    (summary&&(r.state==='Needs review'||(r.state==='Missing'&&(r.field.required||!!r.checked?.error))))||
    (!app&&r.field.required&&!r.written&&!r.value.trim()&&!r.field.previous)
  ))
  const written=review.filter(r=>r.written!==undefined)
  function identity(a:Answer){return JSON.stringify([a.targetId,a.value,a.evidence.source,a.evidence.lock])}
  function patch(id:string,changes:Partial<Entry>){
    setRows(list=>list.map(r=>r.field.id===id?{...r,...changes}:r))
  }
  function focusAnswer(id:string){
    const target=answers.current.get(id)??cards.current.get(id)
    target?.focus()
    target?.scrollIntoView({block:'center',behavior:'instant'})
  }
  function practiceGap(){
    if(!sample||written.length)return
    setText(explanation);setLine(orderLine);setPin(orderLine);setPreference('')
    setRows(fixture.map(field=>field.kind==='description'?{...selected(field),override:{value:'',source:'edit'}}:selected(field)))
    setScripted(true);setSummary(false);setStale('');inspect('')
    notify('Sample order ready. Choose Check answers to find the missing detail.')
  }
  async function checkAnswers(one?:Review){
    if(disabled||locked.current||replacement)return
    const run=guard.current
    locked.current=true;setChecking(true);setWriting(true);notify('')
    try{
      for(const row of one?[one]:review.filter(r=>r.include)){
        const {id,kind}=row.field
        const changed=targets.current.get(id)?.value!==(row.written??row.field.previous)
        const message=kind==='description'&&!row.value.trim()&&!row.field.previous
          ?'Please describe what went wrong with your item.':undefined
        patch(id,{checked:{basis:row.basis,error:message,stale:changed}})
        if(changed)setStale(id)
      }
      setSummary(true)
      notify(one?'Checked '+one.field.label+'. Other answers are unchanged.':'Checked selected answers. Nothing was submitted.')
    }finally{
      if(run===guard.current){setWriting(false);locked.current=false;setChecking(false)}
    }
  }
  async function correct(row:Review,sign:boolean){
    if(disabled||locked.current||replacement)return
    if(row.written)return
    if(sign){
      resign(row)
      if(live)requestAnimationFrame(()=>document.querySelector('.formCamera')?.scrollIntoView({block:'center'}))
    }else requestAnimationFrame(()=>focusAnswer(row.field.id))
  }
  function edit(id:string,value:string,source:Override['source']='edit'){
    patch(id,{override:{value,source},choice:undefined,approved:undefined})
    notify('')
  }
  function setText(next:string){update(next);notify('')}
  function reset(){
    setSummary(false);setChecking(false)
    guard.current++;locked.current=false
    app?.reset();clearReview.current?.()
    setEpoch(n=>n+1);setBusy(false);setWriting(false)
    setText('');setLine('');setPin('');setPreference('');setNative('')
    setScripted(false);inspect('');replace('');setStale('')
    setRows(initial())
    if(!app)for(const el of targets.current.values())el.value=''
    notify('Form answers cleared.')
  }
  useEffect(()=>{
    const dispose:unknown=app?.onTarget?.(()=>{
      setNative('')
      void app.target().then(setNative).catch(()=>notify('SignFlow couldn’t confirm the text box. You can copy each answer instead.'))
    })
    return ()=>{guard.current++;if(typeof dispose==='function')dispose();app?.reset()}
  },[app])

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
    if(win)return !undo&&!!native&&await app!.insert(next)
    const el=targets.current.get(field.id)
    if(!el||!el.isConnected||el.disabled||el.value!==(undo?row.written:field.previous))return false
    el.value=next
    return el.value===next
  }
  async function fill(undo=false,one?:Review){
    if(disabled||locked.current||replacement||(!undo&&!one&&(held.length||checkedHold)))return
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
        patch(row.field.id,{written:undo?undefined:row.value,checked:undefined})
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
      {sample&&<button disabled={disabled||!!written.length} onClick={practiceGap}>Try a missing answer</button>}
      {rows.map(({field,include,written})=><div className="practiceField" key={field.id}>
        <label><input type="checkbox" aria-label={'Include '+field.label} checked={include} disabled={disabled||!!written} onChange={()=>patch(field.id,{include:!include,checked:undefined})}/>{field.label}{field.required?' (required)':''}</label>
        <ControlBox field={field} label={field.label} save={el=>{if(el)targets.current.set(field.id,el)}}/>
      </div>)}
      <small>Undo keeps your edits. It stops at the first answer you changed.</small>
    </section>}
    <section className="editor" aria-label="Review form answers">
      <div className="sectionTitle"><div className="eyebrow"><ClipboardList/>Form answers</div>
        <button disabled={busy||writing} className="link" onClick={reset}><Trash2/>Clear form</button></div>
      {win&&<div className="formTarget">
        <p>Windows cannot link website errors to these answers. Check the form yourself and copy each answer. If you chose Open editor on the floating bar, check the selected text box before inserting an answer.</p>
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
        {camera({busy,setBusy,text,replacing:!!replacement,abort:()=>replace(''),onText:s=>{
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
      {!win&&review.some(r=>r.include)&&<div className="answerChecks">
        <button disabled={disabled||!!replacement} onClick={()=>checkAnswers()}>Check answers</button>
        {checking&&<small role="status">Checking selected answers…</small>}
        {summary&&<>
          <small>Review each proposal before filling.</small>
          {review.filter(r=>r.include).map(r=><button key={r.field.id} className="answerJump" disabled={disabled}
            onClick={()=>focusAnswer(r.field.id)}><span>{r.field.label}</span><span data-state={r.state}>{r.state}{r.state==='Missing'&&!r.field.required&&!r.checked?.error?' · optional':''}</span></button>)}
        </>}
      </div>}
      <div className="formAnswers">
        {review.filter(row=>app||row.include).map(row=>{
          const {field,answer,include,choices,reason,value,written,override}=row
          const {id,label}=field
          const frozen=disabled||written!==undefined
          const evidence=answer?.evidence
          return <div className="answer" key={id} tabIndex={-1} ref={el=>{if(el)cards.current.set(id,el);else cards.current.delete(id)}}>
            <div className="sectionTitle">
              {app?<label><input type="checkbox" aria-label={'Include '+label} disabled={frozen} checked={include} onChange={()=>patch(id,{include:!include,checked:undefined})}/>{label}</label>:<strong>{label}</strong>}
              {written&&<small><Check/> Filled</small>}
            </div>
            {include&&<>
              {summary&&row.checked?.stale&&<p className="notice">Check the current field value again.</p>}
              {summary&&row.current&&!row.checked?.stale&&row.checked?.error&&<div className="fieldError">
                <small>Practice form error</small>
                <p>{row.checked.error}</p>
                {!disabled&&!replacement&&<AvatarReader formError practice={!live} key={row.basis} text={row.checked.error}
                  verify={async()=>targets.current.get(id)?.value===(row.written??field.previous)}
                  onReply={()=>void correct(row,false)}/>}
                <div className="row">
                  {(live||scripted)&&<button type="button" disabled={disabled||!!replacement} onClick={()=>correct(row,true)}>Re-sign this answer</button>}
                  <button type="button" disabled={disabled||!!replacement} onClick={()=>correct(row,false)}>Edit</button>
                </div>
                {scripted&&!live&&<small>Practice uses a sample answer, without a camera.</small>}
              </div>}
              {written?<p>{written}</p>:<>
                {choices.length>1&&<div className="notice">Choose one answer{choices.map(a=><button key={identity(a)} aria-pressed={a===answer} onClick={()=>patch(id,{choice:identity(a),approved:undefined})} disabled={disabled}>{a.value} · {({preference:'Preference',pin:'Pin',text:'Explanation',edit:'Typed',resign:'Re-signed'})[a.evidence.source]}</button>)}</div>}
                <ControlBox field={field} label={'Proposed '+label} value={value} change={v=>edit(id,v)} disabled={disabled}
                  save={el=>{if(el)answers.current.set(id,el);else answers.current.delete(id)}}/>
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
                {!written&&(live||scripted)&&!(row.current&&row.checked?.error)&&<button className="link" disabled={frozen||!!replacement} onClick={()=>resign(row)}><RefreshCw/>{scripted?'Try another sample':'Sign again'} · {label}</button>}
                {override&&!written&&<button className="link" disabled={frozen} onClick={()=>patch(id,{override:undefined,approved:undefined})}>Restore suggestion</button>}
                <button className="link" aria-label={'Copy '+label} disabled={disabled||!answer&&!written} onClick={()=>copy(value)}><Copy/>Copy</button>
                {win&&native&&!written&&<button disabled={disabled||!answer||!!replacement} onClick={()=>fill(false,row)}>Insert into {native}</button>}
              </div>
              {summary&&(!row.current||row.checked?.stale)&&!written&&<button className="recheck" disabled={disabled||!!replacement} onClick={()=>checkAnswers(row)}>Recheck this answer</button>}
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
          <button className="primary" disabled={disabled||!!replacement||!ready.length||!!held.length||checkedHold} onClick={()=>fill()}>Fill selected fields</button>
          {!!written.length&&<button disabled={disabled||!!replacement} onClick={()=>fill(true)}><Undo2/>Undo fill</button>}
        </div>
      </>}
      {status&&<div className="notice" role="status">{status}</div>}
      <small>SignFlow matches answers on this device, skips blanks and never submits the form.</small>
    </section>
  </div>
}
