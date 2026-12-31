// RTP bytesSent excludes RTP/UDP headers. Pair counters on the same stream
// and use the actual measurement duration, never an encoder target rate.
export function firstSecond(samples,start){
  if(!Number.isFinite(start))return null
  const at=time=>samples.filter(s=>Number.isFinite(s.at)&&Math.abs(s.at-time)<=85)
    .sort((a,b)=>Math.abs(a.at-time)-Math.abs(b.at-time))[0]
  const a=at(start),b=at(start+1000)
  if(!a||!b||!a.id||a.id!==b.id||a.codec!==b.codec)return null
  const ms=b.timestamp-a.timestamp
  if(!Number.isFinite(ms)||ms<900||ms>1100)return null
  const change=field=>[a,b].every(s=>Number.isFinite(s[field]))&&b[field]>=a[field]?b[field]-a[field]:null
  const bytes=change('bytes')
  return {durationMs:Math.round(ms),kbps:bytes===null?null:Math.round(bytes*8/ms),
    frames:change('frames'),codec:b.codec??null}
}

// Only the five public reference concepts are counted. This is a lexical
// diagnostic, never an automatic judgment about the signer's intended meaning.
export function tornadoMarkers(text){
  if(typeof text!=='string'||!text.trim())return null
  return {
    tornado:/\b(tornado(es|s)?|twisters?)\b/i.test(text),
    spin:/\b(spin\w*|rotat\w*|swirl\w*)\b/i.test(text)&&/\b(column|funnel|tube|vortex)\b/i.test(text),
    lowPressure:/\blow[- ](air )?pressure\b/i.test(text),
    inward:/\b(inward[s]?|in(to)? (the )?(center|middle))\b/i.test(text)||/\b(draw|pull|suck)\w* (the )?(surrounding )?air in\b/i.test(text),
    upward:/\b(up(wards?)?|rises?|rising)\b/i.test(text)
  }
}
