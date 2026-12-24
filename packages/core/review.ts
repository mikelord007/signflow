// All times are seconds from slr.start for a single utterance.
export type Interval={start:number,end:number}
export type Segment=Interval & {text:string}
export type Source={take:string,interval?:Interval}
export type Phrase={
  id:string, revision:number, final:string, earlier?:string, value:string,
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

// Instantiate once per take. A superseded partial sentence is never appended.
export class Provisional {
  private item?:string
  private previous:{text:string,at:number}[]=[]
  private stable:string[]=[]
  private closed=false
  delta(text:string,item:string,at:number){
    if(this.closed||!item||(this.item&&this.item!==item))return
    this.item=item
    this.previous=sentences(text).map(({text},i)=>{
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
    return parts.map((part,i)=>{
      const prior=this.previous[i]
      const candidate=prior&&at-prior.at>=.65&&/[.?!]$/.test(prior.text)?prior.text:this.stable[i]
      const aligned=item===this.item&&this.previous.length===parts.length
      const earlier=aligned&&candidate&&disagreement(candidate,part.text)?candidate:undefined
      const source={take,interval:timing[i]}
      return {id:take+'/'+item+'/'+i,revision:0,final:part.text,earlier,
        value:earlier?'':part.text,source,originalSource:source}
    })
  }
  cancel(){this.closed=true;this.previous=[];this.stable=[]}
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
