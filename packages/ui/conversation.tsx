import {useState,Fragment} from 'react'
import {MessageSquarePlus,ArrowRight} from 'lucide-react'
import {phoneOnly,writtenOption,type Question} from '../core/conversation'
import {savedPreferences} from './writing'

export function Quote({value,other}:{value:Question,other?:Question}){
  const {options,body}=value
  return <p className="questionQuote">{options.map((item,i)=><Fragment key={item.id}>
    {body.slice(i?options[i-1].start+options[i-1].lock.length:0,item.start)}
    {item.lock===other?.options[i]?.lock?item.lock:<mark>{item.lock}</mark>}
  </Fragment>)}{body.slice(options.length?options.at(-1)!.start+options.at(-1)!.lock.length:0)}</p>
}

type ChangeProps={from:Question,to:Question,choose:(next:boolean)=>void,cancel:()=>void,disabled:boolean,canSwitch:boolean}
export function QuestionChange({from,to,choose,cancel,disabled,canSwitch}:ChangeProps){
  return <section className="questionChange" aria-label="Changed invitation">
    <strong role="status">Which message are you answering?</strong>
    <small>Original · {from.source}</small><Quote value={from} other={to}/>
    <small>New message · {to.source}</small><Quote value={to} other={from}/>
    <div className="row">
      <button disabled={disabled} onClick={()=>choose(false)}>Reply to original</button>
      <button disabled={disabled||!canSwitch} onClick={()=>choose(true)}>Use the new meeting options</button>
      <button className="link" disabled={disabled} onClick={cancel}>Cancel</button>
    </div>
    {disabled?<small>Finish reviewing this take before choosing.</small>:!canSwitch&&<small>Your time is no longer linked to a choice. Keep your edited reply or cancel and copy it.</small>}
  </section>
}
export function WrittenAlternative({incoming,text,add,disabled}:{incoming:string,text:string,add:(line:string)=>void,disabled:boolean}){
  const [preview,show]=useState('')
  const [added,record]=useState('')
  const found=phoneOnly(incoming)
  if(!found||added&&text.includes(added))return null
  const line=preview||writtenOption(savedPreferences())
  if(text.toLowerCase().includes(line.toLowerCase()))return null
  return <div className="writeInstead">
    <small>From your selected message</small>
    <mark>{found.phrase}</mark>
    {preview?<><p>{line}</p><small>Optional addition · separate from your translation</small>
      <div className="row">
        <button disabled={disabled} onClick={()=>{add(line);record(line);show('')}}>Add to reply<ArrowRight/></button>
        <button className="link" onClick={()=>show('')}>Cancel</button>
      </div></>:<button className="link" disabled={disabled} onClick={()=>show(line)}><MessageSquarePlus/>Ask to confirm in writing</button>}
  </div>
}
