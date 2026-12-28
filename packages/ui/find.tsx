import {useEffect,useRef,useState} from 'react'
import {Search} from 'lucide-react'
import {windowsIn,type Quote} from '../core/find'
export function Find({body,prompt,ask,apply,disabled,practice,live}:{
  body:string,prompt:string,ask:(s:string)=>void,apply:(line:string)=>void,disabled:boolean,practice:boolean,live:boolean
}){
  const [choice,choose]=useState<Quote>()
  const matches=windowsIn(body,prompt)
  const selected=matches.length===1?matches[0]:matches.find(x=>x.start===choice?.start)
  const excerpt=useRef<HTMLElement>(null)
  useEffect(()=>{choose(undefined)},[body,prompt])
  useEffect(()=>{excerpt.current?.scrollIntoView({block:'nearest'})},[body,selected?.start])
  return <div className="policyFind">
    <strong><Search/> Sign to find</strong>
    <small>{live?'Sign your question with Start take or type it here.':'Type a question about a refund or exchange window.'} Your draft stays in place.</small>
    <fieldset disabled={disabled}>
      {practice&&<div className="row">
        <button onClick={()=>ask('How long do I have for a refund?')}>Refund window</button>
        <button onClick={()=>ask('How many days for an exchange?')}>Exchange window</button>
      </div>}
      <input aria-label="Question about the passage" maxLength={300} placeholder="How long do I have for a refund?" value={prompt} onChange={e=>ask(e.target.value)}/>
      {prompt.trim()&&<div aria-live="polite">
        {!matches.length?<><p>No supported time window found. You can ask the sender directly.</p>
          <button onClick={()=>apply(prompt)}>Draft the question</button></>:matches.length>1&&<>
          <p>Several sentences match. Which one do you mean?</p>
          {matches.map(q=><button className="pickQuote" key={q.start} aria-pressed={selected?.start===q.start} onClick={()=>choose(q)}>{q.value}</button>)}
        </>}
      </div>}
      <p className="findBody">{selected?<>{body.slice(0,selected.start)}<mark ref={excerpt}>{selected.value}</mark>{body.slice(selected.end)}</>:body}</p>
      {selected&&<button onClick={()=>apply(selected.value)}>Use in reply</button>}
    </fieldset>
  </div>
}
