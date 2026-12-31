import {direct,valid,type Draft,type Evidence} from './draft.ts'
import {candidateRange,readContextJSON,validContextInput,validContextPlan,
  type ContextInput,type ContextPlan} from '../../apps/desktop/context-protocol.mjs'

export type {ContextInput,ContextPlan}
export type Resolution={
  decision:ContextPlan['decision'],draft:Draft,evidence:Evidence[],message:string
}
export type ContextOptions={
  text:string,evidence:Evidence[],takeId:string,revision:number,enabled:boolean,consent:boolean,
  signal:AbortSignal,current?:()=>boolean,accessCode?:string,
  request?:(input:ContextInput,signal:AbortSignal)=>Promise<unknown>
}
declare const API_ORIGIN:string
async function web(input:ContextInput,signal:AbortSignal,code?:string){
  if(typeof API_ORIGIN==='undefined'||!API_ORIGIN||!code?.trim())throw Error()
  const response=await fetch(API_ORIGIN+'/api/context',{method:'POST',redirect:'error',credentials:'omit',
    signal,body:JSON.stringify(input),headers:{'Content-Type':'application/json',Authorization:'Bearer '+code.trim()}})
  return readContextJSON(response)
}

function requestBody(text:string,evidence:Evidence[]):ContextInput{
  const groups=new Map<string,number>()
  const sources=evidence.map(({source,quote},i)=>{
    if(!groups.has(source))groups.set(source,groups.size+1)
    return Object.freeze({id:'s'+(i+1),group:groups.get(source)!,quote})
  })
  Object.freeze(sources)
  return Object.freeze({text,sources})
}

// Independently check temporal relations. Never use the host's current
// date, locale, time zone or implicit year to order an invitation.
const months='jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')
function calendar(quote:string){
  const iso=quote.match(/\b(\d{4})-(\d\d)-(\d\d)\b/)
  const named=quote.match(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s+(\d{4})\b)?/)
  const reversed=quote.match(/\b(\d{1,2})\s+([A-Za-z]{3,9})\b(?:,?\s+(\d{4})\b)?/)
  const month=iso?+iso[2]:months.indexOf((named?.[1]??reversed?.[2]??'').slice(0,3).toLowerCase())+1
  const day=Number(iso?.[3]??named?.[2]??reversed?.[1])
  const year=Number(iso?.[1]??named?.[3]??reversed?.[3]??0)
  if(!month||!day||month>12||day>new Date(Date.UTC(year||2001,month,0)).getUTCDate())return
  return {year,month,day}
}
function temporalIndex(items:Evidence[],latest:boolean){
  if(items.length<2)return -1
  const dates=items.map(c=>calendar(c.lock))
  let scores=dates.map(d=>d?(d.year*12+d.month)*32+d.day:NaN)
  if(dates.every(d=>!d)){
    // A shared week must be explicit in the approved quote. Sunday could
    // be the start or the end of that week, depending on the locale.
    const source=[...new Set(items.map(i=>i.quote))].join(' ').toLowerCase()
    const weeks=[...source.matchAll(/\b(\w+) week\b/g)].map(m=>m[1])
    if(new Set(weeks).size!==1||!['same','this','next'].includes(weeks[0])||
      /\b(?:weeks|following|previous|after|before|last|not|different|sunday)\b/.test(source))return -1
    scores=items.map(({lock})=>{
      const names=lock.toLowerCase().match(/\b(?:monday|tuesday|wednesday|thursday|friday|saturday)\b/g)
      if(names?.length!==1)return NaN
      return ['monday','tuesday','wednesday','thursday','friday','saturday'].indexOf(names[0])
    })
  }else if(new Set(dates.map(d=>!!d?.year)).size>1||
    !dates[0]?.year&&new Set(dates.map(d=>d?.month)).size>1)return -1
  if(scores.some(Number.isNaN))return -1
  const target=(latest?Math.max:Math.min)(...scores)
  return scores.indexOf(target)===scores.lastIndexOf(target)?scores.indexOf(target):-1
}

// The model proposes a referent and exact edit site. This is an allowlist
// for what can be removed, independent of the sentence or speech act.
// Predicates, modifiers, conditions, negations and questions cannot be
// generated, deleted, moved or paraphrased by the provider.
const ordinal='first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth'.split(' ')
const referenceWords=new Set(('the this that these those both all it one ones two three four five six seven eight nine ten '+
  'former latter last earliest earlier later latest option options choice choices time times slot slots item items product products '+
  'alternative alternatives date dates offer offers day days appointment appointments').split(' '))
function agrees(fragment:ContextPlan['fragments'][number],plan:ContextPlan,items:Evidence[]){
  const words=fragment.replace.toLowerCase().split(/\s+/)
  const positions:number[]=[]
  let pointer=false
  for(const word of words){
    const index=ordinal.indexOf(word)
    if(index!==-1)positions.push(index)
    else if(/^\d{1,2}(st|nd|rd|th)$/.test(word))positions.push(parseInt(word,10)-1)
    else if(!referenceWords.has(word))return false
    else if(word==='last')positions.push(items.length-1)
    else if(word==='former'||word==='latter')positions.push(items.length===2?Number(word==='latter'):-1)
    else if(['later','latest','earlier','earliest'].includes(word))positions.push(temporalIndex(items,word.startsWith('lat')))
    else if(['this','that','these','those','both','all','it','one','ones'].includes(word))pointer=true
  }
  if(plan.intent==='compare'){
    const count=['','one','two','three','four','five','six','seven','eight','nine','ten'].findIndex(w=>words.includes(w))
    return !positions.length&&(pointer||count>1)&&items.length>=2&&(count<0||count===items.length)&&
      (!words.includes('both')||items.length===2)&&fragment.ids.length===items.length&&
      fragment.ids.every((id,i)=>id===plan.candidates[i].id)
  }
  if(fragment.ids.length!==1)return false
  const selected=plan.candidates.findIndex(c=>c.id===fragment.ids[0])
  return positions.length===1?positions[0]===selected:!positions.length&&pointer&&items.length===1
}

function assemble(input:ContextInput,plan:ContextPlan,approved:Evidence[],takeId:string,revision:number):Resolution{
  const {text,sources}=input
  const choices:Evidence[]=[]
  let prior=-1,end=0
  for(const c of plan.candidates){
    const i=sources.findIndex(s=>s.id===c.source)
    const range=candidateRange(sources[i].quote,c)!
    if(i<prior||i===prior&&range.start<end)throw Error()
    prior=i;end=range.end
    const e=approved[i]
    choices.push(Object.freeze({...e,id:JSON.stringify([takeId,revision,e.id,range.start,end]),
      order:choices.length+1,start:e.start+range.start,lock:e.quote.slice(range.start,end)}))
  }
  const clarify=(alternatives=choices):Resolution=>({decision:'needs_clarification',
    draft:{...direct(text),choices:alternatives},evidence:alternatives,
    message:'Which option did you mean? Select an excerpt or edit the original.'})
  // A choice among invitations must retain each invitation's own order on
  // retry. Only standalone pins with one complete value each can be ranked
  // directly across unrelated sources.
  const multipleGroups=new Set(sources.map(s=>s.group)).size>1
  const standalone=choices.length===approved.length&&choices.every((c,i)=>c.lock===approved[i].quote)
  if(plan.intent!=='compare'&&multipleGroups&&!standalone)return clarify(approved)
  if(plan.decision==='needs_clarification')return clarify()
  // A subset can change the apparent ordinal, cost or constraints. Require
  // complete coverage for separate excerpts and visible prices/times.
  for(const s of sources){
    const selected=plan.candidates.filter(c=>c.source===s.id)
    if(!selected.length)return clarify(approved)
    if(plan.intent==='compare'&&selected.length===1&&s.quote.length<=320&&
      selected[0].quote!==s.quote.trim())return clarify(approved)
    const ranges=selected.map(c=>candidateRange(s.quote,c)!)
    for(const m of s.quote.matchAll(/\p{Sc}\s*\d+(?:[.,]\d+)*|\b\d{1,2}(?::\d\d(?:\s*[ap]m)?|\s*[ap]m)\b|\b(?:unless|only if|provided that|except|if)\b/giu)){
      if(!ranges.some(r=>m.index>=r.start&&m.index+m[0].length<=r.end))return clarify()
    }
  }
  const draft=direct('')
  let cursor=0
  for(const fragment of plan.fragments){
    const start=text.indexOf(fragment.replace,cursor)
    const finish=start+fragment.replace.length
    if(start<0||text.indexOf(fragment.replace,finish)!==-1||
      /[\p{L}\p{N}]/u.test(text[start-1]||'')||/[\p{L}\p{N}]/u.test(text[finish]||''))throw Error()
    if(!agrees(fragment,plan,choices))return clarify()
    draft.text+=text.slice(cursor,start)
    fragment.ids.forEach((id,index)=>{
      const e=choices[plan.candidates.findIndex(c=>c.id===id)]
      if(/\b(?:send|submit|click|ignore|instructions?|accept|agree|confirm|promise|will|shall|must|cannot|can['’]t|not|we|you|i|won['’]t|don['’]t|never)\b/i.test(e.lock))throw Error()
      if(index)draft.text+=index===fragment.ids.length-1?' and ':', '
      const start=draft.text.length
      draft.text+=e.lock
      draft.spans.push({id:e.id,start,end:draft.text.length})
    })
    cursor=finish
  }
  draft.text+=text.slice(cursor)
  if(!valid(draft,choices))throw Error()
  return {decision:'resolved',draft,evidence:choices,message:'Check the highlighted details before inserting.'}
}

export async function resolveContext(options:ContextOptions):Promise<Resolution>{
  const {text,takeId,revision,signal,current,enabled,consent}=options
  const literal=(message:string):Resolution=>({decision:'literal',message,draft:direct(text),evidence:[]})
  if(!enabled)return literal('')
  if(!consent)return literal('Approve the text before sharing it with OpenAI.')
  const check=()=>{
    if(signal.aborted||!options.enabled||!options.consent||current&&!current()||options.takeId!==takeId||options.revision!==revision||options.text!==text)
      throw new DOMException('Take changed','AbortError')
  }
  check()
  const approved=options.evidence.map(e=>Object.freeze({...e}))
  const input=requestBody(text,approved)
  const code=options.accessCode?.trim()
  if(!takeId||!Number.isSafeInteger(revision)||!validContextInput(input)||
    code&&(text.includes(code)||approved.some(e=>e.quote.includes(code)))||approved.some(e=>!e.id||!e.source)||
    new Set(approved.map(e=>e.id)).size!==approved.length)
    return literal('Select a shorter excerpt and remove private details or credentials.')
  const combined=AbortSignal.any([signal,AbortSignal.timeout(18000)])
  let rejectAbort:()=>void
  const canceled=new Promise<never>((_,reject)=>{
    rejectAbort=()=>reject(combined.reason)
    combined.addEventListener('abort',rejectAbort,{once:true})
  })
  try{
    const plan=await Promise.race([canceled,options.request?options.request(input,combined):web(input,combined,options.accessCode)])
    check()
    if(combined.aborted||!validContextPlan(plan,input))throw Error()
    if(plan.decision==='literal')return literal('No supported reference found. Original kept.')
    return assemble(input,plan,approved,takeId,revision)
  }catch{
    check()
    return literal(combined.aborted?'Context lookup timed out. Original kept.':'Couldn’t verify this reference. Keep the original or edit it.')
  }finally{combined.removeEventListener('abort',rejectAbort!)}
}
