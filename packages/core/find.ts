// Only return exact sentences. A shared topic alone is not enough evidence to
// answer a question about a price, exception, address or product.
export const policy='Refunds are available within 14 days of delivery. Exchanges are accepted within 30 days of delivery. Keep your receipt with the original packaging.'
export type Quote={start:number,end:number,value:string}
export function windowsIn(body:string,query:string):Quote[]{
  const words=query.trim().toLowerCase()
  const refund=/\brefunds?\b/.test(words)
  const exchange=/\bexchanges?\b/.test(words)
  const either=/\breturns?\b/.test(words)
  if(!refund&&!exchange&&!either)return []
  if(!/\b(?:days?|long|window|deadline|when|time|period|until)\b/.test(words))return []
  if(words.replace(/\b(?:how|long|many|days?|can|i|you|do|have|to|make|a|an|the|for|what|is|are|it|my|we|our|your|get|request|refunds?|exchanges?|returns?|and|or|window|deadline|when|time|period|until|please|tell|me|there|does|last|on|policy|of|after|delivery|within|allowed)\b|[\s.,?!]/g,''))return []
  const options:Quote[]=[]
  for(const m of body.matchAll(/[^.!?\n]+[.!?]*/g)){
    const value=m[0].trim()
    if(!/\b\d+\s+(?:(?:calendar|business)\s+)?(?:days?|weeks?|months?)\b/i.test(value))continue
    if(!((refund||either)&&/\brefunds?\b/i.test(value)||(exchange||either)&&/\bexchanges?\b/i.test(value)||either&&/\breturns?\b/i.test(value)))continue
    const start=m.index+m[0].indexOf(value)
    options.push({start,end:start+value.length,value})
  }
  return options
}
