import type {Evidence} from './draft.ts'

export const explanation = 'My monitor arrived cracked yesterday. I’d like a replacement. Please email me. Don’t call.'
export const orderLine = 'SF-1048 · 27-inch monitor'
export type Kind = 'issue'|'description'|'order'|'resolution'|'contact'
export type Field = {
  id:string, label:string, kind:Kind, previous:string,
  options?:string[], required?:boolean, min?:number, max?:number, multiline?:boolean
}
export const fixture:Field[]=[
  {id:'issue',kind:'issue',label:'Issue',previous:'',options:['Damaged product','Wrong item','Missing item']},
  {id:'description',kind:'description',label:'Description',previous:'',multiline:true,max:500,required:true},
  {id:'order',kind:'order',label:'Order number',previous:'',max:32},
  {id:'resolution',kind:'resolution',label:'Requested resolution',previous:'',options:['Replacement','Refund','Repair']},
  {id:'contact',kind:'contact',label:'Contact instructions',previous:'',multiline:true,max:200}
]
export const alternate:Record<Kind,string>={
  issue:'Wrong item',description:'The monitor has a crack in the upper corner.',
  order:'SF-2049',resolution:'Refund',contact:'Please email me in the afternoon.'
}
export type Sources={text:string,pin:string,preference?:string}
type Source='text'|'pin'|'preference'|'edit'|'resign'
export type Override={value:string,source:'edit'|'resign'}
export type Answer = {targetId:string, value:string, evidence:Evidence & {source:Source,end:number}, inferred:boolean}
export type Proposal={targetId:string, answers:Answer[], reason?:string}
export function constraint(field:Field,value:string){
  if(!value.trim())return 'No answer yet.'
  if(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)||(!field.multiline&&/[\r\n]/.test(value)))return 'Use plain text that fits this field.'
  if(value.length>Math.min(4096,field.max??4096))return 'Too long for this field.'
  if(field.min!==undefined&&value.length<field.min)return 'Too short for this field.'
  if(field.options&&!field.options.includes(value))return 'Choose an available option.'
  return ''
}
const ids=/\b[A-Z]{2,8}-\d{3,16}\b/g
const damage=/\b(?:cracked|broken|damaged|shattered|dented)\b/i
const category=[['Damaged product',damage],['Wrong item',/\bwrong (?:item|product)\b/i],['Missing item',/\bmissing (?:item|product)\b/i]] as const
const resolution=['Replacement','Refund','Repair']
const uncertain=/\b(?:maybe|might|may|not|never|no|possibly|without|don['’]t|isn['’]t|wasn['’]t|wouldn['’]t|can['’]t)\b/i

// Input is ordinary text. Never use the page's labels or options as instructions.
export function propose(field:Field,input:Sources,override?:Override):Proposal {
  const {text,pin,preference}=input
  const targetId=field.id
  const result:Proposal={targetId,answers:[]}
  function add(source:Source,quote:string,start:number,end:number,value=quote.slice(start,end)){
    const issue=constraint(field,value)
    if(issue){result.reason=issue;return}
    if(result.answers.some(a=>a.value===value))return
    const lock=quote.slice(start,end)
    const evidence={id:source+'-'+start+'-'+end,order:result.answers.length+1,source,quote,start,end,lock}
    result.answers.push({targetId,value,evidence,inferred:value!==lock})
  }
  const pinned=Array.from(pin.matchAll(ids))
  if(override){
    const v=override.value
    if(field.kind==='order'&&pinned.length&&!pinned.some(m=>m[0]===v)){
      result.reason='Remove or change the order pin before using a different number.'
    }else if(override.source==='resign'&&field.options){
      const literal=field.options.filter(option=>option.toLowerCase()===v.replace(/[.!]+$/,'').trim().toLowerCase())
      const options=literal.length?literal:propose(field,{text:v,pin:''}).answers.map(a=>a.value)
      for(const label of options)add(override.source,v,0,v.length,label)
      if(!options.length)result.reason='No matching option. Check the re-signed answer or choose an option.'
    }else add(override.source,v,0,v.length)
    if(field.kind==='contact'&&v&&preference)add('preference',preference,0,preference.length)
    return result
  }
  if(field.kind==='order'){
    for(const m of pinned)add('pin',pin,m.index,m.index+m[0].length)
    for(const m of text.matchAll(ids)){
      const line=text.slice(Math.max(0,m.index-26),m.index)
      if(/\border(?: number| id)?(?: is)?[\s:#]*$/i.test(line)&&!uncertain.test(line))
        add('text',text,m.index,m.index+m[0].length)
    }
    if(!result.answers.length&&!result.reason)result.reason='Pin an order line or enter the number.'
    return result
  }
  const phrases=Array.from(text.matchAll(/[^.!?\n]+[.!?]*/g),m=>{
    const phrase=m[0].trim(),start=m.index+m[0].indexOf(phrase)
    return {phrase,start,end:start+phrase.length}
  }).filter(x=>x.phrase)
  const contact=phrases.filter(x=>/\b(?:e-?mail|call|contact|written|phone|text me|sms|reply)\b/i.test(x.phrase))
  if(field.kind==='contact'){
    const contradictory=contact.some(x=>/\b(?:please )?call me\b/i.test(x.phrase)&&!uncertain.test(x.phrase)) &&
      contact.some(x=>/\b(?:don['’]t|do not|never) call\b/i.test(x.phrase))
    if(contact.length&&!contradictory&&phrases.indexOf(contact.at(-1)!) - phrases.indexOf(contact[0])===contact.length-1)
      add('text',text,contact[0].start,contact.at(-1)!.end)
    else for(const x of contact)add('text',text,x.start,x.end)
    if(preference)add('preference',preference,0,preference.length)
    return result
  }
  for(const {phrase,start,end} of phrases){
    if(field.kind==='description'){
      if(category.some(([,regex])=>regex.test(phrase))||/\b(?:arrived|stopped working|doesn['’]t work)\b/i.test(phrase))
        add('text',text,start,end)
      continue
    }
    if(uncertain.test(phrase)||phrase.endsWith('?'))continue
    const possible=field.kind==='issue'
      ?category.filter(([,regex])=>regex.test(phrase)).map(([value])=>value)
      :resolution.filter(value=>new RegExp('\\b'+value+'\\b','i').test(phrase)&&
         /\b(?:want|would like|i['’]d like|need|please|request|prefer)\b/i.test(phrase))
    for(const value of possible) {
      const matches=field.options?.filter(x=>x.toLowerCase()===value.toLowerCase())??[value]
      if(!matches.length)result.reason='No exact category match. Choose an option.'
      for(const match of matches)add('text',text,start,end,match)
    }
  }
  return result
}

// Recompute from trusted local inputs before a write. Neither offsets, values nor
// option membership are accepted on the strength of a submitted proposal alone.
export function validAnswer(field:Field,input:Sources,answer:Answer,override?:Override){
  if(!field.id||field.id!==answer.targetId||constraint(field,answer.value))return false
  const e=answer.evidence
  if(!e?.lock||e.start<0||e.end>e.quote.length||e.quote.slice(e.start,e.end)!==e.lock)return false
  return propose(field,input,override).answers.some(a=>a.value===answer.value&&a.inferred===answer.inferred&&
    a.evidence.id===e.id&&a.evidence.source===e.source&&a.evidence.quote===e.quote&&
    a.evidence.lock===e.lock&&a.evidence.order===e.order&&a.evidence.start===e.start&&a.evidence.end===e.end)
}
