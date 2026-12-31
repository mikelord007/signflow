import {Monitor} from 'lucide-react'
import {useEffect,useRef,useState} from 'react'
import type {Evidence} from '../core/draft'
import {resolveContext} from '../core/resolver'
import type {Platform} from './platform'

export type Scope='off'|'selection'|'window'|'display'|'pins'
type Setting={scope:Scope,once?:boolean,display?:number,ocr?:boolean,crop?:{x:number,y:number,width:number,height:number}}
type Excerpt={source:string,quote:string,method?:string,id?:string}
type Config={setting:Setting,once:boolean,base:Scope,displays:{id:number,label:string}[],pins:Excerpt[]}
export type SourceReview={scope:Scope,original?:Excerpt,changed?:Excerpt,lost?:boolean,pins:Excerpt[]}
export type TextBridge={
  resolve?:(input:unknown)=>Promise<unknown>,cancelResolution?:()=>Promise<void>,
  pin?:(value:Excerpt)=>Promise<boolean>
}
export type ScreenBridge=TextBridge & {context?:(setting?:Setting|'clear')=>Promise<Config>}
const labels={off:'Off',selection:'Selected text',window:'Active window',display:'Display',pins:'Saved pins'}
export function ScreenSettings({app,clear}:{app:Platform,clear:()=>void}){
  const [config,set]=useState<Config>()
  const [message,say]=useState('')
  const [crop,region]=useState([0,0,100,100])
  async function save(next?:Setting|'clear'){
    try{const state=await app.context!(next);set(state);say('')}
    catch{say('Scope unavailable. Check your screen or choose Off.')}
  }
  useEffect(()=>{
    const refresh=()=>void save()
    refresh();window.addEventListener('focus',refresh)
    return ()=>window.removeEventListener('focus',refresh)
  },[])
  const current=config?.setting
  const change=(setting:Setting)=>save({...setting,once:config?.once??true})
  const windows=app.name==='Windows'
  const fields=<>
    {(!windows||current?.scope!=='off')&&<p>{windows?'Review local text before sharing it with OpenAI.':
      'Choose what to read locally when you use the shortcut. You’ll review the text before sharing anything with OpenAI.'}</p>}
    {app.name==='macOS'&&<p>To read text from other apps, allow Accessibility in Settings &amp; privacy. Display and local OCR also need Screen Recording.</p>}
    <label>Shortcut source <select value={current?.scope||'off'} disabled={!config}
      onChange={e=>{const scope=e.target.value as Scope
        void save({scope,display:config?.displays[0]?.id,once:config?.once||config?.base==='off'})}}>
      {Object.entries(labels).map(([id,name])=><option key={id} value={id}>{name}</option>)}
    </select></label>
    {current&&(!windows||current.scope!=='off'||config?.once||!!config?.pins.length)&&<>
      {current.scope==='display'&&<label>Screen <select value={current.display} onChange={e=>change({...current,display:Number(e.target.value)})}>
        {config?.displays.map(d=><option key={d.id} value={d.id}>{d.label}</option>)}</select></label>}
      {(current.scope==='window'||current.scope==='display')&&<>
        <label><input type="checkbox" checked={!!current.ocr} onChange={e=>change({...current,ocr:e.target.checked})}/> Prefer local OCR</label>
        <details><summary>Limit capture area {current.crop?'· cropped':''}</summary>
          <p>Percent of the window or screen. Only complete lines inside the crop are kept.</p>
          <div className="cropInputs">{['Left','Top','Width','Height'].map((name,i)=><label key={name}>{name}
          <input type="number" min={0} max={100} value={crop[i]} onChange={e=>region(crop.map((v,j)=>i===j?Number(e.target.value):v))}/></label>)}</div>
          <button onClick={()=>change({...current,crop:{x:crop[0]/100,y:crop[1]/100,width:crop[2]/100,height:crop[3]/100}})}>Apply crop</button>
          <button onClick={()=>change({...current,crop:undefined})}>Reset area</button>
        </details>
      </>}
      <label><input type="checkbox" checked={!!config?.once} onChange={e=>save({...current,once:e.target.checked})}/> Next take only</label>
      <small>{config?.once?'Then return to '+labels[config.base]+'.':'Applies until you change it or quit.'} Pins last until cleared or you quit.</small>
      {config?.pins.map((p,i)=><p key={i}>{p.source} · {p.quote}</p>)}
      <button onClick={()=>{clear();void save('clear')}}>Clear scope and pins</button>
    </>}
    {message&&<p role="status">{message}</p>}
  </>
  if(windows)return <section className="screenOptions">
    <h3><Monitor/>Screen context</h3>
    {fields}
  </section>
  return <details className="screenOptions">
    <summary>{window.platform&&<Monitor/>}Screen context · {current?labels[current.scope]:'Off'}{config?.once?' · next take':''}</summary>
    {fields}
  </details>
}

type Outcome=Awaited<ReturnType<typeof resolveContext>>
type Props={bridge?:TextBridge,snapshot?:SourceReview,text:string,revision:number,apply:(result:Outcome)=>void,
  original?:()=>void,accessCode?:string,disabled?:boolean,pending?:(v:boolean)=>void}
export function ContextReview({bridge,snapshot,text,revision,apply,original,accessCode,disabled,pending}:Props){
  const [excerpt,edit]=useState(snapshot?.original?.quote||'')
  const [updated,switchTo]=useState(false)
  const [pins,select]=useState<number[]>([])
  const excerptBox=useRef<HTMLTextAreaElement>(null)
  const [message,say]=useState('')
  const [working,busy]=useState(false)
  const [choices,ask]=useState<Evidence[]>([])
  const task=useRef<AbortController>()
  const version=useRef(revision)
  version.current=revision
  const source=updated?snapshot?.changed:snapshot?.original
  const [takeId]=useState(()=>crypto.getRandomValues(new Uint32Array(4)).join('-'))
  function cancel(){
    if(task.current){
      task.current.abort();task.current=undefined
      busy(false);pending?.(false)
    }
  }
  useEffect(()=>()=>cancel(),[revision,snapshot,disabled])
  useEffect(()=>{
    if(!snapshot)return
    // Pin metadata can arrive after the user has already pasted text.
    // Only a new, revision-bound source supplies an initial excerpt.
    if(snapshot.scope!=='pins')edit(snapshot.original?.quote||'')
    switchTo(false);select([]);ask([]);say('')
  },[snapshot])
  const selected=snapshot?.pins.filter((_,i)=>pins.includes(i))||[]
  const lines=[...selected]
  if(excerpt.trim())lines.push({quote:excerpt.trim(),source:source?.quote.includes(excerpt.trim())?source.source:'Edited excerpt'})
  const ok=lines.length>0&&lines.every(x=>x.quote.length<=1200)&&lines.reduce((n,x)=>n+x.quote.length,0)<=2400
  async function run(){
    if(task.current||disabled||!ok||!text.trim())return
    const ctl=task.current=new AbortController()
    const {signal}=ctl
    const current=()=>task.current===ctl&&version.current===revision&&!signal.aborted
    signal.addEventListener('abort',()=>void bridge?.cancelResolution?.().catch(()=>{}),{once:true})
    busy(true);pending?.(true);say('');ask([])
    const evidence=lines.map(({source,quote},i)=>Object.freeze({
      id:takeId+'-'+revision+'-'+i,source,quote,lock:quote,start:0,order:i+1
    }))
    try{
      const result=await resolveContext({text,evidence,takeId,revision,signal,enabled:true,consent:true,current,accessCode,
        request:bridge?input=>bridge.resolve!(input):undefined})
      if(!current())return
      say(result.message)
      if(result.decision==='resolved'){task.current=undefined;pending?.(false);busy(false);apply(result)}
      else ask(result.draft.choices)
    }catch{if(current())say('Couldn’t check the source. Keep your original or edit it.')}
    finally{if(current()){task.current=undefined;busy(false);pending?.(false)}}
  }
  return <div className="contextReview">
    {snapshot&&<strong>{labels[snapshot.scope]} · {source?.source||'Local review'}</strong>}
    {snapshot?.changed&&<div className="sourceChange">
      <p>Message changed. {updated?'Using the update.':'Original kept.'}</p>
      <details><summary>{updated?'See original':'See update'}</summary><p>{updated?snapshot.original?.quote:snapshot.changed.quote}</p></details>
      <button disabled={working} onClick={()=>{edit((updated?snapshot.original:snapshot.changed)!.quote);switchTo(!updated);ask([]);say('')}}>{updated?'Keep original':'Use new options'}</button>
    </div>}
    {snapshot?.lost&&<p>Couldn’t recheck this source. Verify the original below.</p>}
    {snapshot&&!source&&snapshot.scope!=='pins'&&<p>No safe text found. Paste a smaller excerpt.</p>}
    {source?.method==='ocr'&&<p>OCR may misread words or order. Check each detail.</p>}
    {snapshot?.pins.map((p,i)=><label key={i}><input type="checkbox" checked={pins.includes(i)} disabled={working} onChange={e=>select(e.target.checked?[...pins,i]:pins.filter(n=>n!==i))}/>{p.source} · {p.quote}</label>)}
    <label>Excerpt to share
      <textarea ref={excerptBox} aria-label="Excerpt to share" rows={4} disabled={working} placeholder="Paste a message or details" value={excerpt}
        onChange={e=>{edit(e.target.value);ask([]);say('')}}/>
    </label>
    {excerpt.includes('\n')&&<button disabled={working} onClick={()=>{
      const box=excerptBox.current!
      if(box.selectionStart===box.selectionEnd){box.focus();say('Select the lines to keep first.');return}
      edit(excerpt.slice(box.selectionStart,box.selectionEnd));ask([]);say('')
    }}>Keep selected lines only</button>}
    <small>Remove unrelated lines and private details. Only your draft and approved excerpts go to OpenAI. No images.</small>
    {!!lines.length&&!ok&&<p>Trim each excerpt to 1,200 characters and the total to 2,400.</p>}
    <div className="contextButtons">
      {working?<button onClick={cancel}>Cancel lookup</button>:<button disabled={disabled||!ok||!text.trim()} onClick={run}>Approve &amp; resolve</button>}
      {bridge?.pin&&<button disabled={working||!excerpt.trim()||excerpt.length>1200} onClick={async()=>{
        say(await bridge.pin!({source:'Pin',quote:excerpt.trim()}).catch(()=>false)?'Pinned for this session.':'Couldn’t pin. Clear old pins and try again.')
      }}>Pin excerpt</button>}
      {original&&<button onClick={()=>{cancel();original()}}>Use original</button>}
    </div>
    <p role="status">{working?'Checking your wording…':message}</p>
    {choices.map(c=><button key={c.id} onClick={()=>{select([]);edit(c.lock);ask([]);say('Review the selected excerpt or edit the draft.')}}>{c.source} · {c.lock}</button>)}
  </div>
}
