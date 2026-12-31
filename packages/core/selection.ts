// Only operate on the explicit selection. The instruction is never passed to a
// composer or interpreted as an action. Unknown requests stay in the editor.
export function transform(text:string,request:string):string|undefined{
  const instruction=request.toLowerCase().trim().replace(/[.!?]+$/,'').trim()
  const selected=text.trim()
  if(!selected)return
  let result=selected
  if(instruction==='shorten this'){
    result=selected
      .replace(/^I (?:just )?wanted to ask if (we|you|I) (might|can|could|would|should|will) ([^.!?]+)[.?]?$/i,
        (_,who:string,verb:string,what:string)=>verb[0].toUpperCase()+verb.slice(1)+' '+who+' '+what+'?')
      .replace(/\bin order to\b/gi,'to')
      .replace(/\bat this point in time\b/gi,'now')
      .replace(/\bdue to the fact that\b/gi,'because')
      .replace(/\bwith regard to\b/gi,'about')
  }else if(instruction==='make this warmer'){
    if(!/\bthank(?:s| you)\b/i.test(selected)){
      result=selected+(/[.!?]$/.test(selected)?' ':'. ')+'Thanks so much!'
    }
  }else if(instruction==='turn this into a checklist'){
    // Keep numbers, dates and abbreviations in their original sentences.
    const lines=Array.from(new Intl.Segmenter('en',{granularity:'sentence'}).segment(selected),
      s=>s.segment.trim()).filter(Boolean)
    result=lines.map(line=>/^- \[[ x]\] /.test(line)?line:'- [ ] '+line).join('\n')
  }
  if(result!==selected)return text.slice(0,text.indexOf(selected))+result+text.slice(text.indexOf(selected)+selected.length)
}
