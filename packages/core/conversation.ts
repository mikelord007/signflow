import {replace,times,valid,type Draft,type Evidence} from './draft.ts'

export type Origin={identity?:string,verifySource?:()=>Promise<boolean>}
export type Question=Origin & {source:string,body:string,options:Evidence[]}
export const updateText='Actually, would Friday at 9 AM or Monday at noon work instead?'
export const opening='Hey! Which of these times works for you?'
export const writtenRequest='Could I confirm by email instead?'
export function question(source:string,body:string,origin:Origin={}):Question{
  const options=times(source,body)
  return {source,body,options,identity:origin.identity,verifySource:origin.verifySource}
}
export function differs(a:Question,b:Question){
  return a.identity!==b.identity||a.source!==b.source||a.body!==b.body
}
// Preserve approved spans on either side of a single textarea edit. Never
// guess a replacement from an identical word elsewhere in the user's text.
export function edited(d:Draft,text:string):Draft{
  let a=0,b=d.text.length,c=text.length
  while(a<b&&a<c&&text[a]===d.text[a])a++
  while(b>a&&c>a&&d.text[b-1]===text[c-1]){b--;c--}
  return replace(d,a,b,text.slice(a,c))
}
export function rebind(d:Draft,from:Question,to:Question):Draft|undefined{
  if(!valid(d,from.options)||d.spans.length!==1||to.options.length!==2)return
  const span=d.spans[0]
  const order=from.options.find(e=>e.id===span.id)?.order
  const replacement=to.options.find(e=>e.order===order)
  if(!replacement)return
  const next=replace(d,span.start,span.end,replacement.lock)
  next.spans=[{id:replacement.id,start:span.start,end:span.start+replacement.lock.length}]
  return valid(next,to.options)?next:undefined
}

export function phoneOnly(incoming:string){
  if(/\b(?:e-?mail|online|text us|in writing|video call|no need|never|don['’]t|do not|optional|instead|or)\b/i.test(incoming))return
  const match=/(?:^|[.!?\n]\s*)(?:please\s+)?(call us to confirm)(?=[.!?\n]|,$|$)/i.exec(incoming.trim())
  if(!match)return
  const phrase=match[1],start=incoming.indexOf(phrase)
  return {phrase,start,end:start+phrase.length}
}
export function writtenOption(saved:string[]){
  // Only offer a short, standalone contact request. No free-form disclosures.
  return saved.find(line=>/^(?:please )?(?:reply|respond|confirm|contact me) (?:by (?:e-?mail|text)|in writing)[.!]?$/i.test(line))||writtenRequest
}
