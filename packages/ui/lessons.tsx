import {useRef,useState,type ReactNode} from 'react'
import {
  CalendarDays,Check,FileText,Headphones,Link2,Mail,MessageSquare,
  Package,Pin,ShieldCheck,TriangleAlert
} from 'lucide-react'
import {compose,comparison,direct,pin,replace,times,type Draft} from '../core/draft'
import {explanation,fixture,orderLine,propose,validAnswer} from '../core/form'
import {Provisional,decide,resolved} from '../core/review'
import {suggestions,terms,withPreference} from '../core/writing'

type Props={kind:'context'|'spelling'|'review'|'form'|'pins'|'preferences',onComplete:()=>void}
type Exercise={complete:()=>void}

function Result({label,children,done=false}:{label:string,children:ReactNode,done?:boolean}){
  return <div className="ls-result" role="status" aria-atomic="true" data-done={done}>
    <div className="ls-caption">{done?<Check/>:<FileText/>}{label}</div>
    <div>{children}</div>
  </div>
}
function Sourced({draft}:{draft:Draft}){
  const {text,spans}=draft
  return <>{spans.map(({id,start,end},i)=><span key={id}>
    {text.slice(spans[i-1]?.end??0,start)}<mark>{text.slice(start,end)}</mark>
  </span>)}{text.slice(spans.at(-1)?.end??0)}</>
}

function Context({complete}:Exercise){
  const [used,setUsed]=useState(false)
  const slots=times('Maya','Tuesday at 10 AM\nThursday at 3 PM')
  const draft=compose('The second one works for me.',used?slots:[])
  return <>
    <div className="ls-paper">
      <div className="ls-top">
        <div className="ls-caption"><CalendarDays/>Maya’s invitation</div>
        <button type="button" className="ls-action" aria-pressed={used} onClick={()=>{
          setUsed(!used)
          if(!used)complete()
        }}>{used?<Check/>:<Link2/>}{used?'Remove context':'Use invitation'}</button>
      </div>
      <div className="ls-times">{slots.map(slot=><div key={slot.id}
        data-linked={draft.spans.some(span=>span.id===slot.id)}>
        <b>{slot.order}</b>{slot.quote}
      </div>)}</div>
    </div>
    <Result label={used?'Reply with context':'Reply · Context off'} done={used}>
      {used?<Sourced draft={draft}/>:<>The <mark>second one</mark> works for me.</>}
    </Result>
  </>
}

function Spelling({complete}:Exercise){
  const [choice,choose]=useState('')
  const raw='Thanks, Myra. See you soon!'
  const sender='Maira Chen'
  const match=suggestions(raw,terms([{quote:sender,source:'Selected email'}])).find(w=>w.before)!
  const start=match.offset!, end=start+match.before!.length
  const draft=replace(direct(raw),start,end,choice||match.before!)
  return <>
    <div className="ls-paper">
      <div className="ls-caption"><Mail/>{match.source}</div>
      <div className="ls-person"><span aria-hidden="true">MC</span>
        <div><b>{sender}</b><small>See you at the workshop!</small></div>
      </div>
    </div>
    <Result label={choice?'Spelling chosen for this draft':'Draft reply'} done={!!choice}>
      {draft.text.slice(0,start)}<mark>{choice||match.before}</mark>{raw.slice(end)}
    </Result>
    <div className="ls-options">{[match.before!,match.term].map((name,i)=>
      <button type="button" key={name} aria-pressed={choice===name} onClick={()=>{choose(name);complete()}}>
        {choice===name&&<Check/>}{i?'Use':'Keep'} {name}
      </button>)}</div>
  </>
}

function Review({complete}:Exercise){
  const [rows,setRows]=useState(()=>{
    const take=new Provisional()
    take.delta('I can’t do Tuesday.','lesson',.1)
    take.delta('I can’t do Tuesday.','lesson',.5)
    return take.finish('practice','I can do Tuesday.','lesson',.7)
  })
  const row=rows[0],draft=resolved(rows)
  return <>
    <div className="ls-paper">
      <div className="ls-caption ls-warn"><TriangleAlert/>Simulated disagreement</div>
      {(['earlier','final'] as const).map(option=>{
        const sentence=row[option]!
        const [subject,verb,...rest]=sentence.split(' ')
        return <div key={option} className="ls-line">
          <span>{subject} <mark>{verb}</mark> {rest.join(' ')}</span>
          <button type="button" aria-pressed={row.decision===option}
            onClick={()=>{setRows(decide(rows,row,option));complete()}}>
            {row.decision===option&&<Check/>}Use {option}
          </button>
        </div>
      })}
    </div>
    <Result label={draft?'Your choice':'Waiting for your choice'} done={!!draft}>
      {draft||'Which sentence says what you meant?'}
    </Result>
  </>
}

function Form({complete}:Exercise){
  const [pinned,setPin]=useState(false)
  const [answers,fill]=useState<Record<string,string>>()
  const filled=!!answers
  const source={text:explanation,pin:pinned?orderLine:''}
  const fields=fixture.filter(f=>['order','issue','resolution'].includes(f.kind))
  const preview=fields.map(field=>{
    const answer=propose(field,source).answers[0]
    return {field,value:answer&&validAnswer(field,source,answer)?answer.value:''}
  })
  return <>
    <div className="ls-paper">
      <div className="ls-top">
        <div className="ls-caption"><Package/>Order SF-1048</div>
        <button type="button" aria-pressed={pinned} disabled={filled} onClick={()=>setPin(!pinned)}>
          {pinned?<Check/>:<Pin/>}{filled?'Pinned':pinned?'Unpin order':'Pin order'}
        </button>
      </div>
      <p>{explanation.split(' Please')[0]}</p>
    </div>
    <Result label={filled?'Sample form filled · Nothing sent':'Selected fields · Preview'} done={filled}>
      <dl>{preview.map(({field,value})=><div key={field.id}>
        <dt>{field.label}</dt>
        <dd>{answers?.[field.id]??(value||'Pin an order')}</dd>
      </div>)}</dl>
    </Result>
    <button type="button" className="ls-action" disabled={filled||preview.some(p=>!p.value)}
      onClick={()=>{
        fill(Object.fromEntries(preview.map(({field,value})=>[field.id,value])))
        complete()
      }}>{filled?<><Check/>Filled</>:'Fill selected fields'}</button>
  </>
}

function Pins({complete}:Exercise){
  const [selected,select]=useState<string[]>([])
  const products=[pin('A','Tab 1','Pine Mini · $89'),pin('B','Tab 2','Cove Pro · $129')]
  const draft=compose(comparison,products.filter(p=>selected.includes(p.id)))
  return <>
    <div className="ls-paper">
      {products.map((product,i)=>{
        const picked=selected.includes(product.id)
        return <div key={product.id} className="ls-line">
          <div className="ls-person"><span aria-hidden="true"><Headphones/></span>
            <div><small>{product.source}</small><b>{product.quote}</b></div>
          </div>
          <button type="button" aria-pressed={picked} onClick={()=>{
            const next=picked?selected.filter(x=>x!==product.id):[...selected,product.id]
            select(next)
            if(next.length===2)complete()
          }}>{picked?<Check/>:<Pin/>}{picked?'Unpin':'Pin'} {i?'B':'A'}</button>
        </div>
      })}
    </div>
    <Result label={'AI prompt · '+selected.length+' of 2 pinned'} done={draft.spans.length===2}>
      <Sourced draft={draft}/>
    </Result>
  </>
}

function Preferences({complete}:Exercise){
  const [preview,show]=useState(false)
  const [included,include]=useState(false)
  const draft='Could you send the workshop details?'
  const preference='Please reply by email.'
  const result=withPreference(draft,preference)!
  return <>
    <div className="ls-paper">
      <div className="ls-top">
        <div className="ls-caption"><MessageSquare/>Contact</div>
        <button type="button" aria-expanded={preview} onClick={()=>show(!preview)}>
          {preview?'Hide preview':'Preview preference'}
        </button>
      </div>
      {preview&&<p>“{preference}”</p>}
    </div>
    <Result label={included?'Included for this reply':'Draft reply'} done={included}>
      {draft}{included&&<> <mark>{result.slice(draft.length+1)}</mark></>}
    </Result>
    <div className="ls-top">
      <small className="ls-private"><ShieldCheck/>Nothing is saved.</small>
      <button type="button" disabled={!preview&&!included} className="ls-action" onClick={()=>{
        include(!included)
        if(!included)complete()
      }}>{included?'Remove':'Include once'}</button>
    </div>
  </>
}

const exercises={context:Context,spelling:Spelling,review:Review,form:Form,pins:Pins,preferences:Preferences}
export function Lesson(props:Props){
  return <ExerciseCard key={props.kind} {...props}/>
}
function ExerciseCard({kind,onComplete}:Props){
  const done=useRef(false)
  const Exercise=exercises[kind]
  return <div className="sfLesson" data-lesson={kind}>
    <Exercise complete={()=>{if(!done.current){done.current=true;onComplete()}}}/>
  </div>
}
