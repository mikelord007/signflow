// Decide how a personal sign relates to the ASL transcript for one take.
// The transcript always survives. A personal sign is only ever offered.
export type Suggestion=
  {kind:'none'}|      // Keep the ordinary flow.
  {kind:'agree'}|     // Both paths produced the same words. Show them once.
  {kind:'offer',text:string}|      // No usable transcript. Offer the saved text.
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
  return {kind:'correction',text}
}
