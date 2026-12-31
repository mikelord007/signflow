export type ExactWord={term:string,source:string}
const common=new Set('The A An I We It My Your Can Are Could You And Or Please This That Order Number Dear Hi From To Hello Thank Thanks Yesterday Tuesday Monday Wednesday Thursday Friday Saturday Sunday Ask May Just Our Did When Which Where What How They Their Will Should Don'.split(' '))
const openers=/^(?:would|could|should|will|shall|do|does|did|is|are|was|were|have|has|had|what|where|when|why|how|who|whom|whose|if|let|lets|there|here|so|but|then|also|not|no|yes|sorry|sure|ok|okay|great|good|see|they|he|she|his|her|their|its|these|those|some|any|all|for|with|at|on|in|by|as|of|be|been|want|need|prefer|meet|call|email|reply|after|before|once|while|since|because|although|however|maybe|perhaps|both|either|neither|each|every|many|most|more|one|two|next|last|today|tomorrow|tonight|now|still|only|even|sent|let's)$/i
export function terms(sources:{quote:string,source:string}[]):ExactWord[]{
  const result=new Map<string,ExactWord>()
  for(const {quote,source} of sources){
    for(const match of quote.matchAll(/\b(?:[A-Z][\w]*(?:[-.][a-zA-Z0-9]+)*|[a-z]+[A-Z][a-zA-Z0-9]*|[a-z]+-\d+)\b/g)){
      const term=match[0]
      if(term.length<2||term.length>45||common.has(term)||result.has(term))continue
      // A function word capitalised because it opens a sentence is not a
      // name, and neither is AM or PM. Both produced junk such as “Use Would”.
      const opens=/(?:^|[.?!:]\s+|\n\s*)["“‘(]*$/.test(quote.slice(0,match.index))
      if(/^(?:AM|PM)$/i.test(term)||opens&&openers.test(term))continue
      result.set(term,{term,source})
    }
  }
  return [...result.values()].slice(0,8)
}
function distance(a:string,b:string){
  let row=Array.from({length:b.length+1},(_,i)=>i)
  for(const ch of a){
    const last=row
    row=[last[0]+1]
    for(let i=0;i<b.length;i++)row.push(Math.min(last[i+1]+1,row[i]+1,last[i]+Number(ch!==b[i])))
  }
  return row[b.length]
}
export function suggestions(text:string,words:ExactWord[]){
  const tokens=[...text.matchAll(/\b[A-Za-z][\w.-]*\b/g)]
  return words.filter(w=>!text.includes(w.term)).map(w=>{
    const term=w.term.toLowerCase()
    const found=tokens.find(m=>{
      const value=m[0].toLowerCase()
      if(term===value)return true
      return value.length>=4&&term.length>=4&&Math.abs(value.length-term.length)<3&&
        term[0]===value[0]&&distance(term,value)<=(term.length>=5?2:1)
    })
    return {...w,before:found?.[0],offset:found?.index}
  })
}
function channel(text:string){
  const lower=text.replace(/’/g,"'").toLowerCase()
  const noPhone=/\b(?:don't|do not|no|never|cannot|can't|avoid) (?:phone|call)|\bemail only\b/.test(lower)
  const noEmail=/\b(?:don't|do not|no|never|cannot|can't|avoid) (?:e-?mail|write)|\bphone only\b/.test(lower)
  return {phone:!noPhone&&/\b(call|phone|ring)\b/.test(lower),email:!noEmail&&/\b(e-?mail|written|write)\b/.test(lower),noPhone,noEmail}
}
export function conflicts(text:string,pref:string){
  const a=channel(text),b=channel(pref)
  return (a.phone&&(b.email||b.noPhone))||(a.email&&(b.phone||b.noEmail))||(a.noPhone&&b.phone)||(a.noEmail&&b.email)
}
export function withPreference(text:string,pref:string,override=false){
  const sentences=text.match(/[^.!?\n]+[.!?]*\s*/g)||[]
  if(override&&sentences.some(s=>conflicts(s,pref)&&!/^(\s*(please |you can |i prefer |i'd like |don't |do not |no |never )?(reply by |contact me by |send |give me a )?(call|phone|e-?mail|written|write|ring)\b[^,;]*[.!?]*\s*)$/i.test(s.replace(/’/g,"'"))))return
  const keep=override?sentences.filter(s=>!conflicts(s,pref)).join('').trimEnd():text.trimEnd()
  return keep+(keep?' ':'')+pref
}
export function framing(gray:number[],cols:number,last?:number[]){
  if(!gray.length)return ''
  if(gray.reduce((s,x)=>s+x,0)/gray.length<54)return 'Try more light in front of you.'
  if(last?.length===gray.length){
    let edge=0,all=0
    for(let i=0;i<gray.length;i++)if(Math.abs(gray[i]-last[i])>34){
      all++
      if(i%cols<2||i%cols>=cols-2||i<cols*2)edge++
    }
    if(edge>gray.length*.025&&all<gray.length*.22&&edge>all*.45)return 'Movement near the edge. Try moving back a little.'
  }
  return 'Keep your face, hands and upper body in view.'
}
