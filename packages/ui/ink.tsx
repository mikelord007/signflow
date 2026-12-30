import {useEffect,useState} from 'react'
import type {InkScene} from './platform'

type Drawing=Extract<InkScene,{kind:'draw'}>
type Mark=Exclude<InkScene,Drawing>
const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(n,max))

function Sketch({subject,strokes}:Drawing){
  // The model supplies points only. Never interpret SVG or markup from a reply.
  const lines=strokes.flatMap(points=>{
    if(!points.length||points.some(([x,y])=>!Number.isFinite(x)||!Number.isFinite(y)))return []
    const line=points.map(([x,y])=>[clamp(x,0,600),clamp(y,0,400)])
    if(line.length===1)line.push(line[0])
    const length=line.reduce((sum,[x,y],i)=>i?sum+Math.hypot(x-line[i-1][0],y-line[i-1][1]):0,0)
    return [{points:line.join(' '),weight:Math.max(32,length)}]
  })
  const unit=2200/lines.reduce((sum,line)=>sum+line.weight,0)
  let delay=0
  return <figure className="inkPaper">
    <svg viewBox="-8 -8 616 416" aria-hidden="true">
      {lines.map(({points,weight},index)=>{
        const style={animationDelay:delay+'ms',animationDuration:weight*unit+'ms'}
        delay+=weight*unit
        return <polyline className="inkStroke" key={index} points={points} pathLength="1" style={style}/>
      })}
    </svg>
    <figcaption dir="auto">{subject}</figcaption>
  </figure>
}

function viewport(){return {w:innerWidth,h:innerHeight}}

function Highlight({control,style,rect}:Mark){
  const [{w,h},resize]=useState(viewport)
  useEffect(()=>{
    function update(){resize(viewport())}
    window.addEventListener('resize',update)
    return ()=>window.removeEventListener('resize',update)
  },[])
  const {x,y,width,height}=rect
  if(![x,y,width,height].every(Number.isFinite)||width<=0||height<=0||
    x>=w||y>=h||x+width<=0||y+height<=0)return null
  const left=Math.max(0,x),right=Math.min(w,x+width),top=Math.max(0,y),bottom=Math.min(h,y+height)
  const cx=(left+right)/2,cy=(top+bottom)/2
  const halfW=Math.min(110,w/2-8),halfH=Math.min(42,h/2-8)
  // Prefer a caption above or below. A side arrow can be more legible next
  // to tall targets. Reserve room for both the arrow and the caption.
  const options=[
    {dx:0,dy:-1,space:top-2*halfH},{dx:0,dy:1,space:h-bottom-2*halfH},
    {dx:1,dy:0,space:w-right-2*halfW},{dx:-1,dy:0,space:left-2*halfW}
  ]
  const {dx,dy,space}=options.find(o=>o.space>=145)??options.sort((a,b)=>b.space-a.space)[0]
  const length=clamp(space-24,32,112)
  const extend=style==='arrow'?length+20:34
  const label={
    left:clamp(cx+dx*((right-left)/2+halfW+extend),halfW+8,w-halfW-8),
    top:clamp(cy+dy*((bottom-top)/2+halfH+extend),halfH+8,h-halfH-8)
  }
  function point(a:number,b:number){return clamp(a,5,w-5)+','+clamp(b,5,h-5)}
  let path:string
  if(style==='arrow'){
    const tipX=cx+dx*((right-left)/2+6),tipY=cy+dy*((bottom-top)/2+6)
    const bend=(dx?cy>h/2:cx<w/2)?1:-1
    const p=(t:number,u:number)=>point(tipX+dx*t-dy*u*bend,tipY+dy*t+dx*u*bend)
    const head=Math.min(20,length*.45)
    path=`M${p(length,-2)} Q${p(length*.54,length*.27)} ${p(0,0)}
      M${p(head,head)} Q${p(head*.43,head*.26)} ${p(0,0)} L${p(head*.97,-head*.39)}`
  }else{
    // Slightly different arcs on the return pass give the ring a pen finish.
    const rx=(right-left)/2+14,ry=(bottom-top)/2+11
    const p=(u:number,v:number,a=0,b=0)=>point(cx+u*rx+a,cy+v*ry+b)
    path=`M${p(.34,-.95)} C${p(-.23,-1.18)} ${p(-1.02,-.93)} ${p(-1,.08)}
      C${p(-.98,1.34)} ${p(1.01,1.29)} ${p(1,-.08)}
      C${p(.99,-1.33,-2,-13)} ${p(-1.05,-1.39,-10,3)} ${p(-.95,.04,-10,2)}
      C${p(-.9,1.42,-11,12)} ${p(1.08,1.12,7,-4)} ${p(.96,-.17,10,-3)}
      C${p(.92,-.89,10,-2)} ${p(.26,-1.07,6,5)} ${p(-.23,-.88,-4,3)}`
  }
  return <>
    <svg width={w} height={h} aria-hidden="true">
      <path className="inkMark" d={path} pathLength="1"/>
    </svg>
    <div className="inkLabel" style={label} dir="auto">{control}</div>
  </>
}

export function Ink(){
  const [scene,setScene]=useState<InkScene>()
  useEffect(()=>{
    let alive=true
    void window.ink!.ready().then(value=>{if(alive)setScene(value)}).catch(()=>{})
    return ()=>{alive=false}
  },[])
  return <div className="ink" role="status" data-kind={scene?.kind}>
    {scene&&(scene.kind==='draw'?<Sketch {...scene}/>:<Highlight {...scene}/>)}
  </div>
}
