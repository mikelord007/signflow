// Synthetic hand landmark traces for My Signs tests. These are drawn from
// formulas. No camera, recording or real signer is involved.

function random(seed){
  let s=seed>>>0
  return ()=>{
    s=s+0x6D2B79F5|0
    let t=Math.imul(s^s>>>15,1|s)
    t=t+Math.imul(t^t>>>7,61|t)^t
    return ((t^t>>>14)>>>0)/4294967296
  }
}

// 21 points in hand lengths around the wrist. curl is one value per finger,
// 0 for straight and 1 for closed. turn rotates the whole hand.
export function pose(curl=[0,0,0,0,0],turn=0){
  const points=[[0,0]]
  const fans=[-1.05,-.32,0,.3,.6]
  const reach=[.55,1,1,.95,.85]
  for(let finger=0;finger<5;finger++){
    const angle=fans[finger]-Math.PI/2
    let x=Math.cos(angle)*reach[finger]*(finger?1:.45),y=Math.sin(angle)*reach[finger]*(finger?1:.45)
    let bend=angle
    for(let joint=0;joint<4;joint++){
      points.push([x,y])
      bend+=curl[finger]*1.35
      const step=(finger?.34:.3)*(1-joint*.12)
      x+=Math.cos(bend)*step
      y+=Math.sin(bend)*step
    }
  }
  const c=Math.cos(turn),s=Math.sin(turn)
  return points.map(([x,y])=>[x*c-y*s,x*s+y*c])
}

const open=[0,0,0,0,0],fist=[1,1,1,1,1],point=[1,0,1,1,1],two=[1,0,0,1,1]
const mix=(a,b,u)=>a.map((v,i)=>v+(b[i]-v)*u)
// Each sign gives a wrist path, finger curl and rotation for progress 0..1.
export const signs={
  circle:{ms:1200,path:u=>[2*Math.cos(u*6.283),2*Math.sin(u*6.283)],curl:()=>open},
  // The same circle with a pointing hand: a similar sign.
  circlePoint:{ms:1200,path:u=>[2*Math.cos(u*6.283),2*Math.sin(u*6.283)],curl:()=>point},
  swipe:{ms:900,path:u=>[-3+6*u,0],curl:()=>two},
  drop:{ms:900,path:u=>[0,-2.5+5*u],curl:u=>mix(open,fist,u)},
  zigzag:{ms:1500,path:u=>[-3+6*u,1.2*Math.sin(u*18.85)],curl:()=>fist},
  wave:{ms:1300,path:u=>[.4*Math.sin(u*12.57),0],curl:()=>open,turn:u=>.7*Math.sin(u*12.57)},
  grab:{ms:800,path:u=>[0,.6*u],curl:u=>mix(open,fist,Math.min(1,u*1.4))},
  // Two hands moving apart.
  spread:{ms:1100,path:u=>[-1-2.5*u,0],curl:()=>open,other:{path:u=>[1+2.5*u,0],curl:()=>open}},
  // Two hands, one circling above a still fist.
  stir:{ms:1400,path:u=>[-2,1],curl:()=>fist,other:{path:u=>[2+1.2*Math.cos(u*6.283),-1+1.2*Math.sin(u*6.283)],curl:()=>point}}
}

// Render a sign as a raw take. Options change how it was "performed".
export function perform(sign,{speed=1,fps=20,dx=0,dy=0,scale=.09,aspect=4/3,noise=.012,seed=1,
  lead=0,tail=0,swap=false,gap,start=1000,wobble=0}={}){
  const rand=random(seed)
  const ms=sign.ms*speed,frames=[]
  const jitter=()=>(rand()+rand()+rand()-1.5)*noise
  // A person never repeats a sign exactly. wobble bends the path a little.
  const bendX=(rand()-.5)*wobble,bendY=(rand()-.5)*wobble,phase=rand()*6.283
  const hand=(part,u)=>{
    const [px,py]=part.path(u)
    const sway=Math.sin(u*Math.PI+phase)
    return pose(part.curl(u),part.turn?.(u)||0).flatMap(([x,y])=>[
      (.66+dx+(px+x+bendX*sway+jitter())*scale)/aspect,
      .5+dy+(py+y+bendY*sway+jitter())*scale])
  }
  const step=1000/fps,total=lead+ms+tail
  for(let at=0,i=0;at<=total+.001;at+=step,i++){
    const u=Math.max(0,Math.min(1,(at-lead)/ms))
    let hands=[hand(sign,u)]
    if(sign.other)hands.push(hand(sign.other,u))
    if(swap)hands.reverse()
    if(gap&&i>=gap.from&&i<gap.from+gap.count)hands=gap.all?[]:hands.slice(0,hands.length-1)
    frames.push({t:start+at,hands})
  }
  return {frames,aspect}
}

// Movement that is not any saved sign: a slow random walk with changing fingers.
export function wander(seed,ms=1400){
  const rand=random(seed)
  const a=rand()*6.283,b=1+rand()*2,c=rand()*6.283,d=1+rand()*3
  const from=[rand(),rand(),rand(),rand(),rand()],to=[rand(),rand(),rand(),rand(),rand()]
  return {ms,path:u=>[2.4*Math.sin(a+u*b*3),2.4*Math.cos(c+u*d*2)],curl:u=>mix(from,to,u),turn:u=>Math.sin(c+u*4)*.5}
}

// A resting hand, for stillness checks and the gaps between signs.
export function rest(ms,options={}){
  return perform({ms,path:()=>[0,0],curl:()=>open},options)
}
