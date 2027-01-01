// Decide how a personal sign relates to the ASL transcript for one take.
// An empty entry in matches is a gesture that matched no saved sign. When
// the saved signs make up the take (at least as many matched gestures as
// unmatched ones), the saved text replaces the transcript: the translator
// invents unrelated sentences for gestures that are not ASL. Inside a longer
// signed sentence the transcript stays and the sign is offered beside it.
export type Suggestion=
  {kind:'none'}|      // Keep the ordinary flow.
  {kind:'agree'}|     // Both paths produced the same words. Show them once.
  {kind:'offer',text:string}|      // No usable transcript. Offer the saved text.
  {kind:'replace',text:string}|    // The take was the saved sign. Use its text.
  {kind:'correction',text:string}  // Keep the transcript and offer a replacement.

const words=(text:string)=>text.toLowerCase().normalize('NFKC').match(/[\p{L}\p{N}]+/gu)||[]

export function suggest(transcript:string,matches:string[]):Suggestion{
  const distinct=matches.map(text=>text.trim()).filter((text,i,all)=>text&&all.indexOf(text)===i)
  if(!distinct.length)return {kind:'none'}
  const text=distinct.join(' ')
  const heard=words(transcript)
  if(!heard.length)return {kind:'offer',text}
  const spoken=' '+heard.join(' ')+' '
  if(distinct.every(item=>{
    const saved=words(item).join(' ')
    return saved&&spoken.includes(' '+saved+' ')
  }))return {kind:'agree'}
  const unmatched=matches.filter(text=>!text.trim()).length
  const matched=matches.length-unmatched
  return matched>=unmatched?{kind:'replace',text}:{kind:'correction',text}
}
