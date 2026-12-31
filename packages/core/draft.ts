export const invitation = 'The second one works for me. Ask if we can meet online.'
export const comparison = 'Compare these two products.'
export const correction = 'Could you send me the meeting link?'
export type Evidence = {
  id: string, source: string, quote: string, start: number, order: number, lock: string
}
export type Span = {id:string, start:number, end:number}
export type Draft = {text:string, spans:Span[], choices:Evidence[]}
export const direct = (text:string):Draft=>({text, spans:[], choices:[]})

const slot = /\b(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday) at (?:noon|(?:1[0-2]|0?[1-9])(?::[0-5]\d)? [AP]M)\b/g
export function times(source:string, body:string):Evidence[] {
  return Array.from(body.matchAll(slot), (m,i)=>{
    const line=body.slice(body.lastIndexOf('\n',m.index)+1).split('\n')[0]
    return {source,quote:line,id:source+'-'+m.index,start:m.index,order:i+1,lock:m[0]}
  })
}
export function pin(id:string,source:string,quote:string):Evidence{
  return {id,source,quote,start:0,order:id==='A'?1:2,lock:quote}
}
export function valid(draft:Draft, evidence:Evidence[]){
  if(new Set(evidence.map(e=>e.id)).size!==evidence.length) return false
  let end=0
  for(const span of draft.spans){
    const e=evidence.find(x=>x.id===span.id)
    if(!e?.lock || !e.quote.includes(e.lock) || !Number.isInteger(span.start) ||
      span.start<end || span.end!==span.start+e.lock.length ||
      draft.text.slice(span.start,span.end)!==e.lock) return false
    end=span.end
  }
  return true
}
// Conservative phrase templates. Unrecognized instructions and uncertain language stay literal.
export function compose(raw:string,evidence:Evidence[],chosen?:string):Draft{
  const draft=direct('')
  function append(item:Evidence){
    const start=draft.text.length
    draft.text+=item.lock
    draft.spans.push({id:item.id,start,end:draft.text.length})
  }
  if(/^compare (?:these two products|these two|A and B|the two products)[.!?]?$/i.test(raw.trim())){
    const a=evidence.find(e=>e.id==='A'), b=evidence.find(e=>e.id==='B')
    if(!a||!b)return direct(raw)
    draft.text='Compare A ('
    append(a)
    draft.text+=') and B ('
    append(b)
    draft.text+='). What are the trade-offs for the price?'
  }else{
    const match=raw.trim().match(/^the (first|second)(?: (?:one|time|option))? works(?: for me)?[.!]?(?:\s+(ask if we can meet online|could we meet online|can we meet online)[.?]?)?$/i)
    if(!match)return direct(raw)
    const order=match[1].toLowerCase()==='first'?1:2
    const choices=evidence.filter(e=>e.id!=='vocab'&&e.order===order && times('check',e.lock)[0]?.lock===e.lock)
    if(!choices.length)return direct(raw)
    const selected=choices.length===1?choices[0]:choices.find(e=>e.id===chosen)
    if(!selected)return {...direct(raw),choices}
    if(['Maya','Kai'].includes(selected.source))draft.text='Hi '+selected.source+', '
    append(selected)
    draft.text+=' works for me.'+(match[2]?' Could we meet online?':'')
  }
  return valid(draft,evidence)?draft:direct(raw)
}
export function replace(d:Draft,start:number,end:number,value:string):Draft{
  if(start<0||start>end||end>d.text.length)throw Error('Select a valid range.')
  // A transformation can wrap an intact fact. Confine the change to
  // its actual differing range. Never rebind a fact to a lookalike elsewhere.
  let left=0,right=value.length
  while(start<end&&left<right&&d.text[start]===value[left]){start++;left++}
  while(start<end&&left<right&&d.text[end-1]===value[right-1]){end--;right--}
  const replacement=value.slice(left,right)
  const offset=replacement.length-(end-start)
  const spans=d.spans.filter(s=>s.end<=start||s.start>=end)
    .map(s=>s.start>=end?{...s,start:s.start+offset,end:s.end+offset}:s)
  return {text:d.text.slice(0,start)+replacement+d.text.slice(end),spans,choices:[]}
}

export function removedLocks(before:Draft,after:Draft){
  return before.spans.filter(s=>!after.spans.some(t=>t.id===s.id&&
    after.text.slice(t.start,t.end)===before.text.slice(s.start,s.end)))
}

const small='zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(' ')
const smallNumber=new RegExp('\\b(?:'+small.join('|')+')\\b','gi')
const counts=(text:string)=>text.replace(smallNumber,m=>String(small.indexOf(m.toLowerCase())))
const details=/\b(?:not|no|never|will|would|can|could|must|may|should|might|maybe|possibly|only|if|unless|don['’]t|can['’]t)\b/gi
const connective=new Set('and or by of the to for a an in at on is are as am pm with'.split(' '))

// Bind small, whole-number counts to an immediately adjacent label. Do not
// infer a distant subject, treat currency as a count, or pair across punctuation.
function quantities(text:string){
  const pairs=[]
  for(const m of text.matchAll(/(?<![\w.$€£:/-])(\d{1,4})[ \t]+([A-Za-z]{2,})\b/g)){
    const label=m[2].toLowerCase()
    if(!connective.has(label))pairs.push(m[1]+' '+label)
  }
  return pairs
}
function tokens(text:string){
  const normalized=counts(text)
  return [
    ...Array.from(normalized.matchAll(details),m=>m[0].toLowerCase()),
    ...normalized.match(/[$€£]?\d+(?:[.:]\d+)*|\b[A-Z][a-z]*\b/g)??[],
    ...quantities(normalized)
  ]
}
export function changes(before:string,after:string){
  const balance=new Map<string,number>()
  for(const [text,delta] of [[before,1],[after,-1]] as const)
    for(const token of tokens(text))balance.set(token,(balance.get(token)??0)+delta)
  return Array.from(balance.keys()).filter(token=>balance.get(token)!==0)
}
export class History {
  past:Draft[]=[]
  future:Draft[]=[]
  current=direct('')
  revision=0
  reset(d:Draft){this.current=d;this.past=[];this.future=[];this.revision++}
  push(d:Draft){this.past.push(this.current);this.past=this.past.slice(-100);this.future=[];this.current=d;this.revision++}
  undo(){if(this.past.length){this.future.push(this.current);this.current=this.past.pop()!;this.revision++}}
  redo(){if(this.future.length){this.past.push(this.current);this.current=this.future.pop()!;this.revision++}}
}
