// Compare a new take with saved examples using banded dynamic time warping.
// Scores are distances in hand lengths. They are never probabilities.
import {tuning,validTemplate,type Template} from './template.ts'

export type SavedSign={id:string,text:string,examples:Template[]}
type Ready={ms:number,frames:Float32Array[][]}
export type Library={id:string,text:string,examples:Ready[]}[]
export type Candidate={id:string,text:string,score:number}
export type Recognition=
  {kind:'match',id:string,text:string,score:number,next?:Candidate}|
  {kind:'none',reason:'empty'|'weak'|'ambiguous',closest?:Candidate,other?:Candidate}

function ready(template:Template):Ready{
  return {ms:template.ms,frames:template.frames.map(frame=>frame.map(hand=>Float32Array.from(hand,n=>n/1000)))}
}
// Build the in-memory matcher once per change. Invalid entries are skipped.
export function prepare(signs:SavedSign[]):Library{
  return signs.map(sign=>({id:sign.id,text:sign.text,examples:sign.examples.filter(validTemplate).map(ready)}))
    .filter(sign=>sign.examples.length)
}

function hand(a:Float32Array,b:Float32Array){
  let shape=0
  for(let i=2;i<42;i+=2)shape+=Math.hypot(a[i]-b[i],a[i+1]-b[i+1])
  return shape/20+tuning.pathWeight*Math.hypot(a[0]-b[0],a[1]-b[1])
}
function frame(a:Float32Array[],b:Float32Array[]){
  if(a.length===1&&b.length===1)return hand(a[0],b[0])
  // Consider both assignments. A hand missing from one side costs a fixed
  // amount, and its absent points are never compared.
  if(a.length===2&&b.length===2)
    return Math.min(hand(a[0],b[0])+hand(a[1],b[1]),hand(a[0],b[1])+hand(a[1],b[0]))/2
  const [one,two]=a.length===1?[a[0],b]:[b[0],a]
  return (Math.min(hand(one,two[0]),hand(one,two[1]))+tuning.missingHand)/2
}

// Symmetric warping: a diagonal step counts twice, so dividing by the two
// lengths gives a score independent of how long the alignment is.
export function distance(a:Ready,b:Ready,limit=Infinity){
  if(Math.max(a.ms,b.ms)>Math.min(a.ms,b.ms)*tuning.maxDurationRatio)return Infinity
  const n=a.frames.length,m=b.frames.length,total=n+m
  const band=Math.max(Math.ceil(tuning.band*Math.max(n,m)),2)
  let previous=new Float64Array(m+1).fill(Infinity),row=new Float64Array(m+1)
  previous[0]=0
  for(let i=1;i<=n;i++){
    row.fill(Infinity)
    // Follow the diagonal between the two lengths.
    const center=i*m/n
    const from=Math.max(1,Math.floor(center-band)),to=Math.min(m,Math.ceil(center+band))
    let best=Infinity
    for(let j=from;j<=to;j++){
      const d=frame(a.frames[i-1],b.frames[j-1])
      const cost=Math.min(previous[j]+d,row[j-1]+d,previous[j-1]+2*d)
      row[j]=cost
      if(cost<best)best=cost
    }
    if(best/total>limit)return Infinity
    ;[previous,row]=[row,previous]
  }
  return previous[m]/total
}

// The best example represents its phrase. Two examples of one phrase never
// compete, and a close second phrase means no answer at all.
export function recognize(take:Template,library:Library):Recognition{
  if(!library.length)return {kind:'none',reason:'empty'}
  const probe=ready(take),limit=tuning.threshold+tuning.margin
  const ranked:Candidate[]=[]
  for(const sign of library){
    let score=Infinity
    for(const example of sign.examples)score=Math.min(score,distance(probe,example,limit))
    if(score<Infinity)ranked.push({id:sign.id,text:sign.text,score})
  }
  ranked.sort((a,b)=>a.score-b.score)
  const [best,next]=ranked
  if(best&&best.score<=tuning.threshold){
    if(next&&next.score-best.score<tuning.margin)return {kind:'none',reason:'ambiguous',closest:best,other:next}
    return {kind:'match',...best,next}
  }
  // The movement did not match. Look for the saved sign's final shape being
  // held anywhere in the take.
  const held:Candidate[]=[]
  for(const sign of library){
    let score=Infinity
    for(const example of sign.examples)score=Math.min(score,holds(probe,example))
    if(score<Infinity)held.push({id:sign.id,text:sign.text,score})
  }
  held.sort((a,b)=>a.score-b.score)
  const [pose,other]=held
  if(!pose)return {kind:'none',reason:'weak',closest:best}
  if(other&&other.score-pose.score<tuning.poseMargin)return {kind:'none',reason:'ambiguous',closest:pose,other}
  return {kind:'match',...pose,next:other}
}

function shape(a:Float32Array,b:Float32Array){
  let total=0
  for(let i=2;i<42;i+=2)total+=Math.hypot(a[i]-b[i],a[i+1]-b[i+1])
  return total/20
}
// Hand shapes, and for two hands where one sits relative to the other. The
// position of the pair in the picture does not matter.
function pose(a:Float32Array[],b:Float32Array[]){
  if(a.length!==b.length)return Infinity
  if(a.length===1)return shape(a[0],b[0])
  const between=(p:number,q:number)=>(shape(a[0],b[p])+shape(a[1],b[q]))/2+tuning.pathWeight*
    Math.hypot((a[0][0]-a[1][0])-(b[p][0]-b[q][0]),(a[0][1]-a[1][1])-(b[p][1]-b[q][1]))
  return Math.min(between(0,1),between(1,0))
}
// How closely the take holds the example's final shape: the best run of
// consecutive frames, scored by its worst frame. Infinity when never held.
function holds(take:Ready,example:Ready){
  const target=example.frames.at(-1)!
  // One hand's shape alone is shared by too many signs to identify one.
  if(target.length!==2)return Infinity
  const one=false
  const need=one?tuning.poseFramesOne:tuning.poseFrames,limit=one?tuning.poseThresholdOne:tuning.poseThreshold
  const near=take.frames.map(frame=>pose(frame,target))
  let best=Infinity
  for(let i=0;i+need<=near.length;i++){
    let worst=0
    for(let j=i;j<i+need;j++)worst=Math.max(worst,near[j])
    if(worst<best)best=worst
  }
  return best<=limit?best:Infinity
}

export type Verdict={ok:true}|{ok:false,reason:'different'}|{ok:false,reason:'conflict',text:string}
// A new sign is accepted only when a fresh take finds it among every saved
// sign, exactly as live recognition would.
export function verify(first:Template,fresh:Template,signs:SavedSign[],own=''):Verdict{
  const id='\u0000new'
  const result=recognize(fresh,prepare([...signs.filter(sign=>sign.id!==own),{id,text:'',examples:[first]}]))
  if(result.kind==='match')return result.id===id?{ok:true}:{ok:false,reason:'conflict',text:result.text}
  if(result.reason==='ambiguous'){
    const other=result.closest!.id===id?result.other!:result.closest!
    return {ok:false,reason:'conflict',text:other.text}
  }
  if(result.closest&&result.closest.id!==id)return {ok:false,reason:'conflict',text:result.closest.text}
  return {ok:false,reason:'different'}
}
