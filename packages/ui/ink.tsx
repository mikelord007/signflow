import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {MousePointerClick,PenLine} from 'lucide-react'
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
  if(!lines.length)return null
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
    <figcaption><PenLine aria-hidden="true"/><span dir="auto">{subject}</span></figcaption>
  </figure>
}

function viewport(){return {w:innerWidth,h:innerHeight}}

function Highlight({control,style,rect,kind}:Mark){
  // Real font metrics matter near display edges and at large text scales.
  const caption=useRef<HTMLDivElement>(null)
  const [size,measure]=useState({width:220,height:84})
  useLayoutEffect(()=>{
    const label=caption.current
    if(!label)return
    const sync=()=>measure({width:label.offsetWidth,height:label.offsetHeight})
    sync()
    const observer=new ResizeObserver(sync)
    observer.observe(label)
    return ()=>observer.disconnect()
  },[])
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
  const halfW=size.width/2,halfH=size.height/2
  // Prefer a caption above or below. A side arrow can be more legible next
  // to tall targets. Reserve room for both the arrow and the caption.
  const options=[
    {dx:0,dy:-1,space:top-2*halfH},{dx:0,dy:1,space:h-bottom-2*halfH},
    {dx:1,dy:0,space:w-right-2*halfW},{dx:-1,dy:0,space:left-2*halfW}
  ]
  const {dx,dy,space}=options.find(o=>o.space>=145)??options.sort((a,b)=>b.space-a.space)[0]
  const length=clamp(space-32,16,86)
  const extend=style==='arrow'?length+18:26
  const label={
    // If the target fills the display, omit the floating text visually.
    // The Flowbar still shows the target and the full proposed action.
    opacity:space>=extend+8?1:0,
    left:clamp(cx+dx*((right-left)/2+halfW+extend),halfW+8,w-halfW-8),
    top:clamp(cy+dy*((bottom-top)/2+halfH+extend),halfH+8,h-halfH-8)
  }
  function point(a:number,b:number){return clamp(a,5,w-5)+','+clamp(b,5,h-5)}
  let path:string
  if(style==='arrow'){
    const tipX=cx+dx*((right-left)/2+8),tipY=cy+dy*((bottom-top)/2+8)
    const bend=(dx?cy>h/2:cx<w/2)?1:-1
    const p=(t:number,u:number)=>point(tipX+dx*t-dy*u*bend,tipY+dy*t+dx*u*bend)
    const head=Math.min(20,length*.45)
    path=`M${p(length,-2)} Q${p(length*.54,length*.27)} ${p(0,0)}
      M${p(head,head)} Q${p(head*.43,head*.26)} ${p(0,0)} L${p(head*.97,-head*.39)}`
  }else{
    // Rounded pen loop outside the control, including wide buttons. The
    // clip below keeps its edges clear even on a partly visible target.
    const l=left-11,t=top-10,r=right+11,b=bottom+10
    const radius=Math.min(20,(r-l)/2,(b-t)/2)
    path=`M${cx} ${t} Q${cx+8} ${t-1} ${r-radius} ${t}
      Q${r+1} ${t} ${r} ${t+radius} L${r} ${b-radius}
      Q${r} ${b} ${r-radius} ${b} Q${cx} ${b+2} ${l+radius} ${b}
      Q${l} ${b} ${l} ${b-radius} L${l} ${t+radius}
      Q${l} ${t} ${l+radius} ${t} L${cx} ${t}`
  }
  return <>
    <svg width={w} height={h} aria-hidden="true">
      <defs>
        <clipPath id="outsideControl">
          <path clipRule="evenodd" d={`M0 0H${w}V${h}H0Z M${left} ${top}H${right}V${bottom}H${left}Z`}/>
        </clipPath>
      </defs>
      <g clipPath="url(#outsideControl)">
        <path className="inkUnderlay" d={path} pathLength="1"/>
        <path className="inkMark" d={path} pathLength="1"/>
      </g>
    </svg>
    <div className="inkLabel" ref={caption} style={label}>
      {kind==='click'&&<MousePointerClick aria-hidden="true"/>}<span dir="auto">{control}</span>
    </div>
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
