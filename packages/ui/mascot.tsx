import {Camera,Check,Ellipsis,FileCheck,Hand,Keyboard,Languages,MessageCircle,MousePointerClick,Play,TriangleAlert,X} from 'lucide-react'
import {Nova} from './pip'
import {useEffect,useMemo,useRef,useState,type CSSProperties,type PointerEvent} from 'react'
import type {MascotStatus} from './platform'

const labels={
  idle:'Start Flow Dive',waiting:'Cancel',signing:'Finish signing',working:'Translating',
  review:'Check the signing bar',done:'Start Flow Dive',error:'Start Flow Dive'
}

const badges={
  idle:null,typing:Keyboard,waiting:Camera,signing:Hand,working:Languages,thinking:Ellipsis,
  review:FileCheck,proposal:FileCheck,confirmation:MousePointerClick,response:MessageCircle,
  executing:Play,done:Check,error:TriangleAlert,canceled:X
}
function Reply({text,type}:{text:string,type:boolean}){
  const motion=useMemo(()=>matchMedia('(prefers-reduced-motion: reduce)'),[])
  // Never split a signed name's accent or a joined emoji across frames.
  const ends=useMemo(()=>Array.from(new Intl.Segmenter().segment(text),s=>s.index+s.segment.length),[text])
  const [end,setEnd]=useState(!type||motion.matches?text.length:ends[0])
  useEffect(()=>{
    if(!type)return
    let frame=0
    function reveal(){
      if(!motion.matches)return
      cancelAnimationFrame(frame)
      setEnd(text.length)
    }
    const start=performance.now(),step=Math.min(25,900/ends.length)
    function tick(now:number){
      const index=Math.min(ends.length-1,Math.max(0,Math.floor((now-start)/step)))
      setEnd(ends[index])
      if(index<ends.length-1)frame=requestAnimationFrame(tick)
    }
    if(!motion.matches)frame=requestAnimationFrame(tick)
    motion.addEventListener('change',reveal)
    return ()=>{cancelAnimationFrame(frame);motion.removeEventListener('change',reveal)}
  },[text,ends,motion,type])
  // Reserve the finished lines while typing, so the bubble stays put.
  return <div className="mascotReply" data-long={ends.length>100} aria-hidden="true">
    <div className="mascotMessage">
      <span className="mascotTyped">{text.slice(0,end)}</span><span style={{visibility:'hidden'}}>{text.slice(end)}</span>
    </div>
  </div>
}

export function Mascot(){
  const bridge=window.mascot!
  const [{text,state,stage=state,side,offsetY},setStatus]=useState<MascotStatus>({text:'',state:'idle',side:'left'})
  const pointer=useRef<{id:number,x:number,y:number}|null>(null)
  const dragged=useRef(false)
  useEffect(()=>{
    let updated=false
    const unsubscribe=bridge.onUpdate(status=>{updated=true;setStatus(status)})
    void bridge.ready().then(status=>{if(!updated)setStatus(status)}).catch(()=>{})
    return ()=>{updated=true;unsubscribe()}
  },[bridge])

  function start(event:PointerEvent<HTMLButtonElement>){
    if(!event.isPrimary||event.button!==0||pointer.current)return
    event.currentTarget.setPointerCapture(event.pointerId)
    pointer.current={id:event.pointerId,x:event.screenX,y:event.screenY}
    dragged.current=false
  }
  function move(event:PointerEvent<HTMLButtonElement>){
    const origin=pointer.current
    if(!origin||origin.id!==event.pointerId)return
    if(!dragged.current){
      if(Math.hypot(event.screenX-origin.x,event.screenY-origin.y)<5)return
      dragged.current=true
      bridge.move('begin')
    }else bridge.move('move')
  }
  function finish(event:PointerEvent<HTMLButtonElement>){
    if(pointer.current?.id!==event.pointerId)return
    pointer.current=null
    if(dragged.current)bridge.move('end')
    if(event.type!=='pointerup')dragged.current=true
  }

  const Badge=badges[stage]
  const action=stage==='typing'?'Type in the Flowbar':stage==='executing'?'Working':
    stage==='thinking'?'Thinking':stage==='response'?'Read the reply in the Flowbar':labels[state]
  const y=offsetY??(text?40:0),tip=(y+28)/136*100
  return <div className="mascot" data-state={state} data-stage={stage} data-side={side}>
    <button className="mascotOrb" type="button" style={{top:`clamp(0px, ${y}px, 100vh - 56px)`}}
      aria-label={action} title={action+' · Drag to move'+(state==='idle'?' · Right-click to hide':'')}
      onPointerDown={start} onPointerMove={move} onPointerUp={finish}
      onPointerCancel={finish} onLostPointerCapture={finish}
      onClick={event=>{if(!event.detail||!dragged.current)bridge.press()}}
      onContextMenu={event=>{event.preventDefault();bridge.hide()}}>
      <Nova state={stage}/>
      {Badge&&<span aria-hidden="true" className="pipBadge"><Badge/></span>}
    </button>
    {bridge.close&&<button type="button" className="mascotClose"
      style={{top:`clamp(0px, ${y}px, 100vh - 56px)`}}
      title="Close Nova" aria-label="Close Nova" onClick={()=>bridge.close?.()}><X/></button>}
    <span className="mascotStatus" role="status" aria-atomic="true">{text}</span>
    {text&&<div className="mascotAnchor" style={{'--tip':tip+'%'} as CSSProperties}>
      <Reply key={stage+text} text={text} type={stage==='response'}/>
    </div>}
  </div>
}
