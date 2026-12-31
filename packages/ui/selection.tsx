import {useState} from 'react'
import {changes} from '../core/draft'
import {transform} from '../core/selection'
import type {WeekdayConflict} from '../core/calendar'

type SelectionProps={
  selected:string, instruction:string, change:(s:string)=>void,
  blocked:boolean, apply:(value:string)=>void, cancel:()=>void
}
const requests=['Shorten this','Make this warmer','Turn this into a checklist']

export function SelectionEdit({selected,instruction,change,blocked,apply,cancel}:SelectionProps){
  const [manual,setManual]=useState<{request:string,text:string}>()
  const transformed=transform(selected,instruction)
  const preview=manual?.request===instruction?manual.text:transformed??selected
  const details=changes(selected,preview)
  function choose(next:string){setManual(undefined);change(next)}
  return <section className="selectionEdit" aria-label="Edit selection">
    <h3>Edit selection</h3>
    <small>Only the highlighted text will change. Writing edits run on this device.</small>
    <p><mark>{selected}</mark></p>
    <fieldset disabled={blocked}>
      <input autoFocus aria-label="Editing request" placeholder="Editing request" value={instruction}
        onChange={e=>choose(e.target.value)}/>
      <div className="row">{requests.map(request=>
        <button className="link" key={request} onClick={()=>choose(request)}>{request}</button>)}</div>
      {instruction.trim()&&!transformed&&<p role="status">No automatic change for this request. Edit the preview or try another request.</p>}
      <label htmlFor="selection-preview">Preview</label>
      <textarea id="selection-preview" rows={4} value={preview}
        onChange={e=>setManual({request:instruction,text:e.target.value})}/>
      {!!details.length&&<small>Review changes · {details.join(', ')}</small>}
      <div className="row">
        <button className="primary" disabled={preview===selected||!preview.trim()} onClick={()=>apply(preview)}>Apply</button>
        <button onClick={cancel}>Cancel</button>
      </div>
    </fieldset>
  </section>
}

export function LockDecision({before,after,keep,apply}:{
  before:string[],after:string,keep:()=>void,apply:()=>void
}){
  return <section role="alert" className="notice draftGuard">
    <b>Change a protected detail?</b>
    <p>Before · <mark>{before.join(' · ')}</mark></p>
    <p>Proposed draft · {after||'Empty draft'}</p>
    <small>Applying removes the source link for the changed detail. You can Undo.</small>
    <div className="row">
      <button onClick={keep}>Keep original</button>
      <button onClick={apply}>Unlock and apply</button>
    </div>
  </section>
}

export function DateWarning({dates,disabled,keep,edit}:{
  dates:WeekdayConflict[], disabled:boolean, keep:()=>void, edit:(date:WeekdayConflict)=>void
}){
  return <section role="alert" className="notice draftGuard">
    <b>Check the weekday</b>
    {dates.map(date=><div key={date.start}>
      <p>Draft · <mark>{date.source}</mark></p>
      <p>That date falls on {date.expected}. Your draft says {date.weekday}.</p>
      <button disabled={disabled} onClick={()=>edit(date)}>Edit date</button>
    </div>)}
    <button disabled={disabled} onClick={keep}>Keep original {dates.length===1?'date':'dates'}</button>
  </section>
}
