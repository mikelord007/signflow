// These are the only fields that may cross a context boundary. Opaque IDs
// and group numbers replace local source names, paths and window titles.
const fields=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&
  Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k))
const secret=/\b(?:password|passcode|authorization|bearer|secret|api[ _-]?key|access[ _-]?token|verification code|private key|one.time (?:code|password)|sk-[a-z0-9_-]{12,}|s8k_\w+|eyJ[\w-]+\.eyJ[\w-]+)|:\/\/\S+:\S+@|\b(?:\d[ -]?){13,19}\b/i
const encoded=/data:\s*\w+\/|[A-Za-z0-9+/=_-]{128,}|\b(?:gh[pousr]_|github_pat_|xox[baprs]-|AKIA)[\w-]{12,}|\b(?:otp|pin code|security code)\b/i
const clean=(s,n)=>typeof s==='string'&&s.trim()!==''&&s.length<=n&&!secret.test(s)&&!encoded.test(s)&&
  !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(s.replace(/[\r\n\t]/g,''))
export function validContextInput(v){
  let count=0
  return fields(v,['text','sources'])&&clean(v.text,768)&&Array.isArray(v.sources)&&
    v.sources.length>=1&&v.sources.length<=12&&v.sources.every((s,i)=>
      fields(s,['id','group','quote'])&&s.id==='s'+(i+1)&&Number.isInteger(s.group)&&
      s.group>=1&&s.group<=12&&clean(s.quote,1200)&&(count+=s.quote.length)<=2400)
}

// A candidate range is encoded as an exact substring and its zero-based
// occurrence. No dependence on the model counting UTF-16 code units.
export function candidateRange(text,candidate){
  let start=-1
  for(let i=0;i<=candidate.occurrence;i++){
    start=text.indexOf(candidate.quote,start+1)
    if(start<0)return
  }
  const end=start+candidate.quote.length
  // Never trim digits, decimal places, denomination or part of a word.
  const word=/[\p{L}\p{M}\p{N}]/u
  if(word.test(text[start-1]||'')&&word.test(text[start])||
     word.test(text[end]||'')&&word.test(text[end-1])||
     /(?:\p{Sc}\s*|\d[.:,/-])$/u.test(text.slice(0,start))&&/^\d/.test(candidate.quote)||
     /\d$/.test(candidate.quote)&&/^(?:[.:,/-]\d|\s*\p{Sc}|\s*(?:am|pm)\b)/iu.test(text.slice(end)))return
  return {start,end}
}

export function validContextPlan(v,input){
  if(!fields(v,['decision','intent','candidates','fragments'])||
    !['resolved','literal','needs_clarification'].includes(v.decision)||
    !['refer','compare','none'].includes(v.intent)||
    !Array.isArray(v.candidates)||v.candidates.length>16||
    !Array.isArray(v.fragments)||v.fragments.length>4)return false
  const ids=new Set()
  for(const c of v.candidates){
    if(!fields(c,['id','source','quote','occurrence'])||typeof c.id!=='string'||
      !/^[a-zA-Z0-9_-]{1,20}$/.test(c.id)||ids.has(c.id)||!clean(c.quote,320)||
      c.quote!==c.quote.trim()||!Number.isInteger(c.occurrence)||c.occurrence<0||c.occurrence>1199)return false
    const source=input.sources.find(s=>s.id===c.source)
    if(!source||!candidateRange(source.quote,c))return false
    ids.add(c.id)
  }
  if(v.decision==='literal')return !v.fragments.length&&!ids.size&&v.intent==='none'
  if(v.decision==='needs_clarification')return !v.fragments.length&&ids.size>0
  return v.intent!=='none'&&v.fragments.length>0&&v.fragments.every(f=>
    fields(f,['replace','ids'])&&clean(f.replace,96)&&input.text.includes(f.replace)&&
    Array.isArray(f.ids)&&f.ids.length>0&&f.ids.length<=ids.size&&
    new Set(f.ids).size===f.ids.length&&f.ids.every(id=>ids.has(id)))
}

export async function readContextJSON(response,limit=32768){
  if(!response.ok||!response.body||Number(response.headers.get('content-length'))>limit)throw Error('unavailable')
  const stream=response.body.getReader()
  const buffer=new Uint8Array(limit)
  let size=0
  for(;;){
    const {done,value}=await stream.read()
    if(done)break
    if(size+value.length>limit){await stream.cancel();throw Error('invalid')}
    buffer.set(value,size)
    size+=value.length
  }
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buffer.subarray(0,size)))
}
