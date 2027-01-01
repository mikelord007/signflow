import {WholeWord} from 'lucide-react'
import {useState} from 'react'
import {terms,suggestions,conflicts,withPreference} from '../core/writing'
const prefs='signflow:preferences:1'
function stored(key:string):string[]{
  try{
    const raw=JSON.parse(localStorage.getItem(key)||'[]')
    if(Array.isArray(raw))return raw.filter(v=>typeof v==='string'&&v.length<=200).slice(0,20)
  }catch{}
  return []
}
export const savedPreferences=()=>stored(prefs)
type Props={
  text:string, sources:{source:string,quote:string}[], scope:string, disabled:boolean,
  practice?:boolean,change:(value:string,lock?:string)=>void, applyPreference?:(p:string)=>void
}
export function WritingTools({text,sources,scope,disabled,change,applyPreference,practice}:Props){
  const key='signflow:words:1:'+scope
  const [words,setWords]=useState(()=>scope?stored(key):[])
  const [lines,setLines]=useState(()=>stored(prefs))
  const [remember,offer]=useState('')
  const [draft,setDraft]=useState('')
  const [edit,setEdit]=useState(-1)
  const [spelling,setSpelling]=useState('')
  const [selected,preview]=useState('')
  const [note,tell]=useState('')
  const [dismissed,skip]=useState<string[]>([])
  const [example,useExample]=useState(false)
  const approved=example?[...sources,{source:'Sample email',quote:'Maira'}]:sources
  const options=suggestions(text,[...terms(approved),...words.map(term=>({term,source:'Saved for '+scope}))])
    .filter((x,i,a)=>i===a.findIndex(s=>s.term===x.term)&&!dismissed.includes(x.term))
  const conflict=!!selected&&conflicts(text,selected)
  const proposed=withPreference(text,selected,conflict)
  function save(name:string,items:string[]){
    const values=[...new Set(items)].slice(-20)
    try{localStorage.setItem(name,JSON.stringify(values));tell('Saved on this device.')}
    catch{tell('Couldn’t save on this device. Changes will last until you close SignFlow.')}
    if(name===prefs)setLines(values)
    else setWords(values)
  }
  function insertPreference(){
    if(applyPreference)applyPreference(selected)
    else if(proposed!==undefined)change(proposed)
    preview('')
  }
  const windows=window.platform?.name==='Windows'
  const fields=
    <fieldset disabled={disabled}>
    {windows&&scope==='SignFlow'&&<form className="row" onSubmit={e=>{
      e.preventDefault()
      const value=String(new FormData(e.currentTarget).get('term')||'').trim()
      if(value){save(key,[...words,value]);e.currentTarget.reset()}
    }}>
      <input aria-label="New spelling" name="term" maxLength={45} placeholder="Name or word" required/>
      <button>Save spelling</button>
    </form>}
    <strong>Spelling suggestions</strong>
    {!windows&&<small>Suggestions come from text you share and words you save. You choose which changes to make.</small>}
    {practice&&<label><input type="checkbox" checked={example} onChange={e=>{useExample(e.target.checked);offer('')}}/> Use “Maira” from a sample email. Try typing “Hi Myra”.</label>}
    {!options.length&&<p>{windows&&scope==='SignFlow'?'Saved words appear here when you can use them in your draft.':windows?'Add context or save words to see suggestions.':'No suggestions yet. Share a passage or pin a source to check spellings.'}</p>}
    {options.map(({term,source,before,offset})=><div className="wordChoice" key={term}>
      <small>{source}</small>
      {before&&<p>Keep “{before}” or use “{term}”?</p>}
      <div className="row">
      <button onClick={()=>{
        const value=before&&offset!==undefined?text.slice(0,offset)+term+text.slice(offset+before.length):[text,term].filter(Boolean).join(' ')
        change(value,term);offer(term)
      }}>Use {term}</button>
      <button className="link" onClick={()=>skip([...dismissed,term])}>{before?'Keep '+before:'Dismiss'}</button></div>
    </div>)}
    {scope&&remember&&!words.includes(remember)&&<button onClick={()=>{save(key,[...words,remember]);offer('')}}>Remember “{remember}” for {scope}</button>}
    {!!words.length&&<p>Saved for {scope}</p>}
    {words.map((w,i)=><div className="row" key={w}>
      {spelling===w?<form onSubmit={e=>{e.preventDefault();const value=String(new FormData(e.currentTarget).get('word')).trim()
        if(value)save(key,words.map((v,j)=>i===j?value:v));setSpelling('')}}>
        <input aria-label="Saved spelling" name="word" defaultValue={w} maxLength={45} required/><button>Save spelling</button></form>:
        <button className="link" onClick={()=>setSpelling(w)}>Edit {w}</button>}
      <button className="link" onClick={()=>save(key,words.filter(v=>v!==w))}>Remove {w}</button></div>)}
    <strong>Contact preferences</strong><small>{windows?'Save how people should reach you.':'Save how you’d like people to reach you. Choose when to include it in a reply or form.'}</small>
    {lines.map((line,i)=><div className="wordChoice" key={line}><p>{line}</p><div className="row">
      <button onClick={()=>preview(line)}>Preview</button>
      <button className="link" onClick={()=>{preview('');setDraft(line);setEdit(i)}}>Edit</button>
      <button className="link" onClick={()=>{preview('');save(prefs,lines.filter(l=>l!==line));setDraft('');setEdit(-1)}}>Delete</button>
    </div></div>)}
    <input aria-label="Communication preference" value={draft} maxLength={200} placeholder="Please reply by email." onChange={e=>setDraft(e.target.value)}/>
    <div className="row">
      <button disabled={!draft.trim()} onClick={()=>{save(prefs,edit<0?[...lines,draft.trim()]:lines.map((s,i)=>i===edit?draft.trim():s));setDraft('');setEdit(-1)}}>Save preference</button>
      <button className="link" disabled={!draft.trim()} onClick={()=>preview(draft.trim())}>Use once</button>
    </div>
    {selected&&<div className="notice">
      <b>{conflict?'Your draft asks for a different way to get in touch':'Preview'}</b>
      <p>{applyPreference?selected:proposed??'Check the contact instructions in your draft first. Nothing has changed.'}</p>
      <div className="row">{(applyPreference||proposed!==undefined)&&<button onClick={insertPreference}>{conflict?'Use preference this time':'Include this time'}</button>}
      <button onClick={()=>preview('')}>{conflict?'Keep current request':'Cancel'}</button></div>
    </div>}
    <small role="status">{note}</small></fieldset>
  if(windows)return <section className="writing">
    <h3><WholeWord/>Spellings &amp; preferences {options.some(t=>t.before)?'· Check a spelling':''}</h3>
    {fields}
  </section>
  return <details className="writing"><summary>{window.platform&&<WholeWord/>}Spellings & preferences {options.some(t=>t.before)?'· Check a spelling':''}</summary>
    {fields}
  </details>
}
