// All times are seconds from slr.start for a single utterance.
export type Interval={start:number,end:number}
export type Segment=Interval & {text:string}
export type Source={take:string,interval?:Interval}
export type Phrase={
  id:string, revision:number, final:string, earlier?:string, detail?:string, value:string,
  decision?:'earlier'|'final'|'edit'|'signed'|'exclude', source?:Source, originalSource?:Source
}
export type Sample={at:number,local:boolean,global:boolean}
export type MotionHint=Interval & {before:number}
const boundary=new Intl.Segmenter('en',{granularity:'sentence'})

export function sentences(text:string){
  const parts=[]
  for(const {index,segment} of boundary.segment(text)){
    const phrase=segment.trim()
    const start=index+segment.indexOf(phrase)
    if(phrase)parts.push({text:phrase,start,end:start+phrase.length})
  }
  return parts
}

const ones='zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ')
const tens='zero ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')
function words(text:string){
  const normalized=text.toLowerCase().replace(/[’]/g,"'")
    .replace(/\b(can't|cannot)\b/g,'can not').replace(/\bwon't\b/g,'will not')
    .replace(/n't\b/g,' not').replace(/'ll\b/g,' will')
    .replace(/\b([ap])\.\s*m\./g,'$1m').replace(/(\d)(am|pm)\b/g,'$1 $2')
    .replace(/(\d),(?=\d{3}\b)/g,'$1')
    .replace(/\b(\d+):00(?=\s*(am|pm)\b)/g,'$1')
  const tokens=normalized.match(/\d+(?:[.:/]\d+)*|[a-z]+|[$£€%]/g)??[]
  const result:string[]=[]
  for(let i=0;i<tokens.length;i++){
    const t=tokens[i],ten=tens.indexOf(t),one=ones.indexOf(t)
    if(ten>=2){
      const units=ones.indexOf(tokens[i+1])
      if(units>0&&units<10){result.push(String(ten*10+units));i++}
      else result.push(String(ten*10))
    }else if(one>=0)result.push(String(one))
    else result.push(/^\d+(\.\d+)?$/.test(t)?String(Number(t)):t)
  }
  return result.join(' ').replace(/(\d+(?:\.\d+)?) dollars?\b/g,'$$ $1').split(' ')
}
const markers=new Set(('no not never neither without unless if only except may might could maybe possibly probably can will would must should promise plan definitely agree available unavailable unable decline accept refuse '+
  'monday tuesday wednesday thursday friday saturday sunday today tomorrow yesterday next last morning evening afternoon noon midnight am pm '+
  'january february march april may june july august september october november december').split(' '))
function material(t:string){return markers.has(t)||/^[\d$€£%]/.test(t)}
const prefix=(a:string[],b:string[])=>a.length<b.length&&a.every((t,i)=>b[i]===t)
export function disagreement(earlier:string,final:string){
  const a=words(earlier), b=words(final)
  if(!earlier.trim()||!final.trim()||prefix(a,b)||a.join(' ')===b.join(' '))return false
  // Align by shared content before considering marked words or their scope.
  const shared=a.filter(t=>b.includes(t)).length
  if(shared<Math.min(a.length,b.length)*.5&&!(a.every(material)&&b.every(material)))return false
  if(a.filter(material).join(' ')!==b.filter(material).join(' '))return true
  // A bag of markers would miss "don't call, email" vs "don't email, call".
  const scope=(s:string[])=>s.flatMap((t,i)=>material(t)?[
    [s[i-1],t,s[i+1]].join(' ')
  ]:[])
  return scope(a).join('|')!==scope(b).join('|')
}

// Advisory only. A phrase must reduce to the final by one interior deletion.
// Both drafts must already contain that passage and the following anchor.
const filler=new Set(('a an the of on at by to in for and with from that this is are was were it I me my you your '+
  'so very really just like um uh well actually basically kind quite rather please okay ok right').toLowerCase().split(' '))
function lostDetail(first:string,last:string,final:string){
  const a=words(first),b=words(last),f=words(final)
  if(b.length<f.length+2||b.length>f.length+12||f.length<3)return
  let start=0
  while(start<f.length&&b[start]===f[start])start++
  if(!start||start===f.length)return
  const end=start+b.length-f.length
  if(!f.slice(start).every((t,i)=>t===b[end+i]))return
  if(!b.slice(0,end+1).every((t,i)=>t===a[i]))return
  const useful=b.slice(start,end).flatMap((t,i)=>
    t.length>1&&!filler.has(t)&&!material(t)&&!f.includes(t)?[start+i]:[])
  if(new Set(useful.map(i=>b[i])).size<2)return
  // Only highlight an exact source range. Complex token conversions are ambiguous.
  const raw=Array.from(last.matchAll(/[a-z]+|[0-9]+/gi))
  if(raw.length!==b.length)return
  const left=raw[useful[0]],right=raw[useful.at(-1)!]
  return last.slice(left.index,right.index!+right[0].length)
}

// Instantiate once per take. A superseded partial sentence is never appended.
export class Provisional {
  private item?:string
  private previous:{text:string,at:number}[]=[]
  private stable:string[]=[]
  private closed=false
  private snapshots:{key:string,parts:string[]}[]=[]
  private lastAt=-Infinity
  delta(text:string,item:string,at:number){
    if(this.closed||!Number.isFinite(at)||at<this.lastAt||!item||(this.item&&this.item!==item))return
    const parts=sentences(text)
    const key=parts.map(p=>words(p.text).join(' ')).join('|')
    if(!key.replaceAll('|','').trim())return
    this.item=item
    this.lastAt=at
    if(this.snapshots.at(-1)?.key!==key){
      this.snapshots.push({key,parts:parts.map(p=>p.text)})
      if(this.snapshots.length>2)this.snapshots.shift()
    }
    this.previous=parts.map(({text},i)=>{
      const last=this.previous[i]
      if(last&&words(last.text).join(' ')===words(text).join(' ')){
        if(at-last.at>=.2)this.stable[i]=text
        return last
      }
      return {text,at}
    })
    this.stable.length=this.previous.length
  }
  finish(take:string,text:string,item:string,at:number,segments:Segment[]=[]):Phrase[]{
    if(this.closed)return []
    this.closed=true
    const parts=sentences(text)
    const timing=alignSegments(parts,segments)
    const [first,last]=this.snapshots
    const rows=parts.map((part,i)=>{
      const prior=this.previous[i]
      const candidate=prior&&at-prior.at>=.65&&/[.?!]$/.test(prior.text)?prior.text:this.stable[i]
      const aligned=item===this.item&&this.previous.length===parts.length
      const strict=aligned&&candidate&&disagreement(candidate,part.text)?candidate:undefined
      const detail=!strict&&aligned&&last&&first.parts.length===parts.length&&last.parts.length===parts.length&&
        words(first.parts[i]).join(' ')!==words(last.parts[i]).join(' ')
        ?lostDetail(first.parts[i],last.parts[i],part.text):undefined
      const earlier=strict??(detail?last.parts[i]:undefined)
      const source={take,interval:timing[i]}
      return {id:take+'/'+item+'/'+i,revision:0,final:part.text,earlier,detail,
        value:earlier?'':part.text,source,originalSource:source}
    })
    this.cancel()
    return rows
  }
  cancel(){this.closed=true;this.item=undefined;this.previous=[];this.stable=[];this.snapshots=[]}
}

export function decide(rows:Phrase[],target:Pick<Phrase,'id'|'revision'>,decision:NonNullable<Phrase['decision']>,input='',source?:Source){
  const i=rows.findIndex(p=>p.id===target.id&&p.revision===target.revision)
  if(i<0)return rows
  const row=rows[i]
  const value=decision==='earlier'?row.earlier:decision==='final'?row.final:decision==='exclude'?'':input.trim()
  if(!value&&decision!=='exclude')return rows
  const copy=rows.slice()
  copy[i]={...row,value:value??'',decision,revision:row.revision+1,
    source:decision==='signed'?source:decision==='exclude'?undefined:
      decision==='edit'?row.source:row.originalSource}
  return copy
}
export function resolved(rows:Phrase[]){
  if(rows.some(row=>row.earlier&&!row.decision))return
  return rows.map(row=>row.value).filter(Boolean).join(' ')
}
export function addThought(text:string,before:number,value:string){
  const parts=sentences(text)
  if(!Number.isInteger(before)||before<0||before>parts.length||!value.trim())return text
  const at=parts[before]?.start??text.length
  const left=text.slice(0,at),right=text.slice(at)
  return left+(left&& !/\s$/.test(left)?' ':'')+value.trim()+(right?' ':'')+right
}

function alignSegments(parts:{text:string}[],segments:Segment[]):Interval[]{
  if(!Array.isArray(segments)||!segments.length)return []
  const intervals:Interval[]=[]
  let n=0,prevEnd=0
  for(const part of parts){
    const start=segments[n]?.start
    const expected=words(part.text).join(' ')
    let current=''
    do{
      const s=segments[n++]
      if(!s||!Number.isFinite(s.start)||!Number.isFinite(s.end)||s.start<prevEnd||s.end<=s.start||typeof s.text!=='string')return []
      current+=(current?' ':'')+words(s.text).join(' ')
      prevEnd=s.end
    }while(current.length<expected.length)
    if(current!==expected)return []
    intervals.push({start,end:prevEnd})
  }
  return n===segments.length?intervals:[]
}

// Tiny luminance grids only. Reject widespread changes, including movement at
// several frame edges, where camera motion is more likely than hand movement.
export function measure(previous:Uint8Array,next:Uint8Array,at:number,width=32):Sample{
  let changed=0,edge=0
  const height=next.length/width
  for(let i=0;i<next.length;i++){
    if(Math.abs(next[i]-previous[i])<26)continue
    changed++
    if(i%width<3||i%width>=width-3||i<width*2||i>=width*(height-2))edge++
  }
  const global=changed>next.length*.48||edge>next.length*.078
  return {at,global,local:!global&&changed>next.length*.038}
}
export function omissions(rows:Phrase[],samples:Sample[],duration:number):MotionHint[]{
  const hints:MotionHint[]=[]
  if(!Number.isFinite(duration)||!rows.length||rows.some(p=>!p.source?.interval||p.source.interval.end>duration+.2))return hints
  for(let i=0;i<=rows.length;i++){
    const left=rows[i-1]?.source?.interval?.end??0
    const right=rows[i]?.source?.interval?.start??duration
    const start=Math.max(1,left+.35),end=right-.35
    if(end-start<1.2)continue
    const range=samples.filter(s=>s.at>=start&&s.at<=end)
    if(range.some(s=>s.global))continue
    let run=0
    for(const [index,sample] of range.entries()){
      if(!sample.local||sample.at-range[index-1]?.at>.45)run=0
      if(!sample.local)continue
      run++
      const first=range[index-run+1].at
      if(run>=6&&sample.at-first>=1){
        hints.push({before:i,start:first,end:sample.at})
        break
      }
    }
  }
  return hints
}

// Inspect finalized output only. A provider can repeat a delivery, so the
// transcript is segmented once by Provisional.finish, never deduped by text.
export type Restart={first:string,second:string}
const restartCue=/^(?:actually|sorry|rather|correction|i mean|no,?\s+i mean|on second thought|make that)\b[,:—\s]*/i
export function restarts(rows:Phrase[]){
  const pairs:Restart[]=[]
  const seen=new Set<string>()
  // A duplicate event shares an identity. Repeated words with distinct IDs
  // may be deliberate, so they must survive verbatim.
  const finals=rows.filter(row=>{
    if(seen.has(row.id))return false
    seen.add(row.id)
    return true
  })
  for(let i=1;i<finals.length;i++){
    const a=finals[i-1],b=finals[i]
    if(!a.originalSource?.take||a.originalSource.take!==b.originalSource?.take||a.id===b.id)continue
    if(!restartCue.test(b.final))continue
    const first=words(a.final),second=words(b.final.replace(restartCue,''))
    if(!first[0]||!second[0]||first.join(' ')===second.join(' '))continue
    if(second.includes('both')||second.includes('also')||second.includes('too'))continue
    // A discourse cue by itself isn't a correction. Require a shared frame
    // with a changed fact, or a direct substitution like "3 PM. I mean, 4 PM."
    if(first.filter(material).join(' ')===second.filter(material).join(' '))continue
    if(!disagreement(a.final,b.final.replace(restartCue,'')))continue
    pairs.push({first:a.id,second:b.id})
    i++ // avoid overlapping decisions on a three-way correction
  }
  return pairs
}

export const defaultLimits={minWords:24,maxWordsPerSecond:9,clauseWords:5,copies:3}
export type OutputFlag={kind:'length',count:number,seconds:number}|{kind:'loop',clause:string}
export function checkOutput(text:string,seconds?:number,overrides:Partial<typeof defaultLimits>={}):OutputFlag|undefined{
  const limits={...defaultLimits,...overrides}
  const count=text.match(/[\p{L}\p{N}]+(?:[’'-][\p{L}\p{N}]+)*/gu)?.length??0
  if(seconds!==undefined&&Number.isFinite(seconds)&&seconds>0&&count>=limits.minWords&&
      count>seconds*limits.maxWordsPerSecond)return {kind:'length',count,seconds}
  let previous='',run=0
  for(const part of text.split(/[.?!;,\n]+/)){
    const tokens=part.toLowerCase().match(/[\p{L}\p{N}]+/gu)??[]
    const key=tokens.join(' ')
    run=key===previous?run+1:1
    previous=key
    if(tokens.length>=limits.clauseWords&&new Set(tokens).size>=4&&run>=limits.copies)
      return {kind:'loop',clause:part.trim()}
  }
  // Some results have no punctuation. Limit the search to short consecutive
  // clauses and require exact token matches, including their order.
  const tokens=Array.from(text.matchAll(/[\p{L}\p{N}]+/gu))
  const normalized=tokens.map(m=>m[0].toLowerCase())
  const copies=Math.max(3,Math.floor(limits.copies))
  for(let size=Math.max(4,Math.floor(limits.clauseWords));size<=18&&size*copies<=tokens.length;size++){
    let match=0
    for(let i=size;i<normalized.length;i++){
      match=normalized[i]===normalized[i-size]?match+1:0
      if(match!==size*(copies-1))continue
      const start=i+1-size*copies
      if(new Set(normalized.slice(start,start+size)).size<4)continue
      const last=tokens[start+size-1]
      return {kind:'loop',clause:text.slice(tokens[start].index,last.index+last[0].length)}
    }
  }
}
