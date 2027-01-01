// Personal sign templates. A take is a short run of tracked hand landmarks.
// Everything here is plain arithmetic on landmark numbers, so enrollment, the
// local tester and live dictation share one implementation.

// A hand is 21 landmarks as x,y pairs in fractions of the camera image.
export type RawHand=number[]
export type RawFrame={t:number,hands:RawHand[]}
export type Take={frames:RawFrame[],aspect:number}
// Stored form: thousandths of a hand length. Each hand holds the wrist
// position relative to the take, then 20 points relative to that wrist.
export type Template={v:1,ms:number,frames:number[][][]}
export type Issue='short'|'still'|'scale'

// All tunable values live here. They were set using synthetic traces only.
export const tuning={
  version:1 as const,
  maxFrames:64,
  minFrames:5,
  minMs:200,
  // Hand lengths per second. Tracking jitter on a resting hand stays below
  // the lower value, and deliberate movement exceeds the upper one.
  startSpeed:1.1,
  stillSpeed:.55,
  // Total movement a take needs, in hand lengths.
  minTravel:.8,
  // Wrist to middle knuckle, as a fraction of the image height.
  minScale:.012,
  maxScale:1.5,
  // Segmentation timing in milliseconds.
  startMs:250,
  preRollMs:400,
  noHandsMs:800,
  stillMs:1300,
  limitMs:20000,
  // A tracker can lose one of two hands for a few frames.
  gapFrames:3,
  // Matching.
  pathWeight:.35,
  missingHand:1.5,
  band:.2,
  maxDurationRatio:3,
  threshold:.3,
  margin:.09,
  // Held pose. Many personal signs are a movement into a shape that is then
  // held (a heart with both hands). The way in varies from take to take, the
  // held shape does not: on real takes of one sign it stayed within about
  // 0.1 hand lengths while the way in differed by up to 1.9. Only two-handed
  // shapes are matched this way.
  poseThreshold:.2,
  poseThresholdOne:.12,
  poseFrames:2,
  poseFramesOne:4,
  poseMargin:.05
}

const size=42
const finite=(hand:unknown):hand is RawHand=>Array.isArray(hand)&&hand.length===size&&hand.every(Number.isFinite)
// Distance from the wrist to the middle finger knuckle.
function length(hand:RawHand,aspect:number){
  return Math.hypot((hand[18]-hand[0])*aspect,hand[19]-hand[1])
}
function between(a:RawHand,b:RawHand,aspect:number){
  let total=0
  for(let i=0;i<size;i+=2)total+=Math.hypot((a[i]-b[i])*aspect,a[i+1]-b[i+1])
  return total/21
}
function median(values:number[]){
  const sorted=[...values].sort((a,b)=>a-b),mid=sorted.length>>1
  return sorted.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2
}

// Movement between two frames in hand lengths. Hands are paired by the
// smaller total movement, so a changed hand order is never read as motion.
export function travel(a:RawFrame,b:RawFrame,aspect:number){
  if(!a.hands.length||!b.hands.length)return 0
  const scale=median(b.hands.map(hand=>length(hand,aspect)))
  if(!(scale>0))return 0
  let moved
  if(a.hands.length>1&&b.hands.length>1)moved=Math.min(
    between(a.hands[0],b.hands[0],aspect)+between(a.hands[1],b.hands[1],aspect),
    between(a.hands[0],b.hands[1],aspect)+between(a.hands[1],b.hands[0],aspect))/2
  else{
    moved=Infinity
    for(const x of a.hands)for(const y of b.hands)moved=Math.min(moved,between(x,y,aspect))
  }
  return moved/scale
}
export function speed(a:RawFrame,b:RawFrame,aspect:number){
  const dt=b.t-a.t
  return dt>0&&dt<=1000?travel(a,b,aspect)*1000/dt:0
}

export const issueText:Record<Issue,string>={
  short:'That was too short to learn. Make the whole sign, then hold still.',
  still:'SignFlow needs movement to learn a sign. Try again with the full motion.',
  scale:'Your hand was too small or too close to track. Move so your whole hand is in view.'
}

// Turn a raw take into a template, or say why it cannot be used.
export function normalize(take:Take):Template|Issue{
  const aspect=Number.isFinite(take.aspect)&&take.aspect>.2&&take.aspect<5?take.aspect:4/3
  let frames=take.frames.filter(frame=>Number.isFinite(frame.t)&&Array.isArray(frame.hands))
    .map(frame=>({t:frame.t,hands:frame.hands.filter(finite).slice(0,2)}))
    .filter(frame=>frame.hands.length)
  // Drop short runs where one of two hands disappeared. The missing hand has
  // no coordinates, and time warping covers the removed frames.
  if(frames.filter(frame=>frame.hands.length===2).length*2>frames.length){
    const kept:typeof frames=[]
    for(let i=0;i<frames.length;){
      let end=i
      while(end<frames.length&&frames[end].hands.length===1)end++
      if(end===i){kept.push(frames[i++]);continue}
      if(end-i>tuning.gapFrames)kept.push(...frames.slice(i,end))
      i=end
    }
    frames=kept
  }
  if(frames.length<tuning.minFrames)return 'short'
  // Trim the stationary ends using elapsed time, never frame counts.
  let first=-1,last=-1
  for(let i=1;i<frames.length;i++)if(speed(frames[i-1],frames[i],aspect)>tuning.stillSpeed){
    if(first<0)first=i-1
    last=i
  }
  if(first<0)return 'still'
  frames=frames.slice(first,last+1)
  let moved=0
  for(let i=1;i<frames.length;i++)moved+=travel(frames[i-1],frames[i],aspect)
  const ms=frames.at(-1)!.t-frames[0].t
  if(frames.length<tuning.minFrames||ms<tuning.minMs)return 'short'
  if(moved<tuning.minTravel)return 'still'
  if(frames.length>tuning.maxFrames){
    const picked:typeof frames=[]
    let from=0
    for(let i=0;i<tuning.maxFrames;i++){
      const at=frames[0].t+ms*i/(tuning.maxFrames-1)
      while(from<frames.length-1&&Math.abs(frames[from+1].t-at)<=Math.abs(frames[from].t-at))from++
      picked.push(frames[from])
    }
    frames=picked
  }
  const hands=frames.flatMap(frame=>frame.hands)
  const scale=median(hands.map(hand=>length(hand,aspect)))
  if(!(scale>=tuning.minScale&&scale<=tuning.maxScale))return 'scale'
  const x=median(hands.map(hand=>hand[0]*aspect)),y=median(hands.map(hand=>hand[1]))
  const unit=(value:number)=>Math.max(-30000,Math.min(30000,Math.round(value/scale*1000)))
  return {v:1,ms:Math.round(ms),frames:frames.map(frame=>frame.hands.map(hand=>{
    const out=[unit(hand[0]*aspect-x),unit(hand[1]-y)]
    for(let i=2;i<size;i+=2)out.push(unit((hand[i]-hand[0])*aspect),unit(hand[i+1]-hand[1]))
    return out
  }).sort((a,b)=>a[0]-b[0]))}
}

// Saved data is checked again whenever it crosses a process boundary.
export function validTemplate(value:unknown):value is Template{
  const t=value as Template
  return !!t&&t.v===1&&Number.isInteger(t.ms)&&t.ms>=tuning.minMs&&t.ms<=tuning.limitMs&&
    Array.isArray(t.frames)&&t.frames.length>=tuning.minFrames&&t.frames.length<=tuning.maxFrames&&
    t.frames.every(frame=>Array.isArray(frame)&&(frame.length===1||frame.length===2)&&
      frame.every(hand=>Array.isArray(hand)&&hand.length===size&&
        hand.every(n=>Number.isInteger(n)&&n>=-30000&&n<=30000)))
}
