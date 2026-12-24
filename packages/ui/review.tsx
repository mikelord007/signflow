import {useState,useEffect,useRef,useSyncExternalStore} from 'react'
import {Plus,Play,Trash2,RefreshCw} from 'lucide-react'
import {
  Provisional,addThought,decide,omissions,resolved,sentences,
  type Interval,type MotionHint,type Phrase,type Sample,type Segment,type Source
} from '../core/review'
import {ReplayStore,observeMotion} from '../media/replay'

type Range={a:number,b:number,revision:number}
type Target={kind:'gap',before:number,base:string,revision?:number}|
  {kind:'phrase',id:string,revision:number}|
  {kind:'range',a:number,b:number,revision:number}
type Repair={target:Target,value:string,preview:boolean,signed?:Source,sign:boolean}
type Reading={rows:Phrase[],raw:string,take:string,hints:MotionHint[],destination?:Target,fixture?:boolean}
type Capture={id:string,start:number,elapsed?:number,check:Provisional,samples:Sample[],stop?:()=>void}

export class ReviewController {
  private listeners=new Set<()=>void>()
  private version=0
  private capture?:Capture
  private stack:Reading[]=[]
  subscribe=(callback:()=>void)=>{this.listeners.add(callback);return ()=>{this.listeners.delete(callback)}}
  snapshot=()=>this.version
  refresh=()=>{this.version++;for(const cb of this.listeners)cb()}
  // Index immutable source readings per retained take. A re-sign can cover
  // only a slice of a rewritten sentence, so never infer a time from word offsets.
  recorded=new Map<string,Phrase[]>()
  latest=''
  clips=new ReplayStore(()=>{
    for(const id of this.recorded.keys())if(!this.clips.ids.includes(id))this.recorded.delete(id)
    this.refresh()
  })
  keep=false
  notes=''
  last?:Reading
  repair?:Repair
  get raw(){return this.reading?.raw??this.last?.raw??''}
  get reading(){return this.stack.at(-1)}
  get pending(){return !!this.reading}
  get replacing(){return !!this.repair?.sign}
  get blocked(){return this.pending||!!this.repair}
  begin(stream?:MediaStream){
    this.cancel()
    const id=crypto.randomUUID(),start=performance.now()
    const take:Capture={id,start,check:new Provisional(),samples:[]}
    this.capture=take
    this.notes=''
    if(stream){
      take.stop=observeMotion(stream,start,take.samples)
      if(this.keep&&!this.clips.start(id,stream,true))this.notes='Recording unavailable. You can still edit or re-sign.'
    }
    this.keep=false
    this.refresh()
    return id
  }
  delta(text:string,itemId:string){
    const take=this.capture
    if(take)take.check.delta(text,itemId,(performance.now()-take.start)/1000)
  }
  stop(){
    const take=this.capture
    if(!take||take.elapsed!==undefined)return
    take.elapsed=(performance.now()-take.start)/1000
    take.stop?.()
    this.clips.stop(take.id)
  }
  cancel(){
    const take=this.capture
    if(!take)return
    this.capture=undefined
    take.check.cancel()
    take.stop?.()
    this.clips.remove(take.id)
    this.refresh()
  }
  finish(text:string,itemId:string,segments:Segment[]=[],piece?:Range){
    const take=this.capture
    if(!take)return
    if(!text.trim()){this.cancel();this.notes='No text received. Try another take or type a correction.';this.refresh();return}
    this.stop()
    this.capture=undefined
    const rows=take.check.finish(take.id,text,itemId,take.elapsed!,segments)
    this.latest=take.id
    if(this.clips.ids.includes(take.id))this.recorded.set(take.id,rows)
    const hints=omissions(rows,take.samples,take.elapsed!)
    const target=this.replacing?this.repair?.target:piece?{kind:'range' as const,...piece}:undefined
    const reading:Reading={rows,raw:text,take:take.id,hints,destination:target}
    if(rows.some(row=>row.earlier)){
      this.stack.push(reading)
      this.repair=undefined
      this.refresh()
      return
    }
    if(target&&target.kind!=='range'){
      this.repair={target,value:text,preview:true,signed:{take:take.id},sign:false}
      this.refresh()
      return
    }
    if(!target)this.last=reading
    else if(this.last)this.last.hints=[]
    this.refresh()
    return text
  }
  simulate(){
    const take=crypto.randomUUID(), check=new Provisional()
    const earlier='Thanks for asking. I can’t do Tuesday. Please send the link.'
    const raw='Thanks for asking. I can do Tuesday. Please send the link.'
    check.delta(earlier,'demo',1)
    check.delta(earlier,'demo',1.4)
    const rows=check.finish(take,raw,'demo',1.5)
    this.stack.push({rows,raw,take,hints:[],fixture:true})
    this.refresh()
  }
  choose(row:Phrase,choice:NonNullable<Phrase['decision']>,value?:string,source?:Source){
    if(!this.reading)return
    this.reading.rows=decide(this.reading.rows,row,choice,value,source)
    this.refresh()
  }
  discard(){
    const old=this.stack.pop()
    if(old){
      this.clips.remove(old.take)
      for(const p of old.rows)if(p.source?.take)this.clips.remove(p.source.take)
    }
    this.cancelRepair()
  }
  edit(target:Target,value='',sign=false){
    this.repair={target,value,sign,preview:false}
    this.refresh()
  }
  cancelRepair(){
    if(this.repair?.signed)this.clips.remove(this.repair.signed.take)
    this.repair=undefined
    this.refresh()
  }
  clear=()=>{
    this.cancel()
    this.clips.clear()
    this.latest=''
    this.recorded.clear()
    this.keep=false
    this.notes=''
    this.last=undefined
    this.stack=[]
    this.repair=undefined
    this.refresh()
  }
  apply(text:string,revision?:number){
    const reading=this.reading
    if(!reading)return
    const approved=resolved(reading.rows)
    if(approved===undefined)return
    this.stack.pop()
    const target=reading.destination
    if(!target){
      this.last=reading
      this.refresh()
      return {source:true,value:approved}
    }
    if(target.kind==='range'){
      this.refresh()
      if(revision!==undefined&&target.revision!==revision)return
      return {source:false,value:text.slice(0,target.a)+approved+text.slice(target.b)}
    }
    if(approved)this.repair={target,value:approved,preview:true,sign:false,signed:{take:reading.take}}
    this.refresh()
  }
}

export function useReview(){
  const [review]=useState(()=>new ReviewController())
  useSyncExternalStore(review.subscribe,review.snapshot)
  useEffect(()=>{
    window.addEventListener('pagehide',review.clear)
    return ()=>{window.removeEventListener('pagehide',review.clear);review.clear()}
  },[review])
  return review
}
export function KeepTake({review,disabled}:{review:ReviewController,disabled?:boolean}){
  return <div className="keepTake">
    <label><input type="checkbox" disabled={disabled} checked={review.keep} onChange={e=>{review.keep=e.target.checked;review.refresh()}}/> Keep this take for review</label>
    <small>Local replay for up to five minutes, or until you insert, clear or leave. At most three clips, 12 MB each.</small>
  </div>
}

function Highlight({value,other}:{value:string,other:string}){
  const a=value.split(/(\s+)/),b=other.split(/(\s+)/)
  let start=0,end=0
  while(start<a.length&&a[start]===b[start])start++
  while(end<a.length-start&&a[a.length-end-1]===b[b.length-end-1])end++
  return <>{a.slice(0,start).join('')}<mark>{a.slice(start,a.length-end).join('')}</mark>{end?a.slice(-end).join(''):''}</>
}

function Playback({url,interval,remove,close}:{url:string,interval?:Interval,remove:()=>void,close:()=>void}){
  const ref=useRef<HTMLVideoElement>(null)
  const [repeat,loop]=useState(false)
  const [speed,rate]=useState(1)
  const start=Math.max(0,(interval?.start??0)-.55)
  const seek=()=>{
    const v=ref.current
    if(!v)return
    v.currentTime=start
    v.playbackRate=speed
    void v.play().catch(()=>{})
  }
  useEffect(()=>{const video=ref.current;return ()=>{video?.pause();video?.removeAttribute('src');video?.load()}},[])
  return <div className="replay">
    <small>{interval?'Approximate interval with a short lead-in':'Full take · Timing unavailable or wording changed'}</small>
    <video aria-label="Your local signing replay" controls muted playsInline src={url} ref={ref} onLoadedMetadata={seek}
      onTimeUpdate={e=>{
        const v=e.currentTarget
        if(!v.paused&&interval&&v.currentTime>=interval.end+.3){
          if(repeat)seek()
          else v.pause()
        }
      }} onEnded={()=>{if(repeat)seek()}}/>
    <div className="row"><button onClick={seek}><Play/>Replay</button>
      <label><input type="checkbox" checked={repeat} onChange={e=>loop(e.target.checked)}/>Loop</label>
      <label>Speed <select value={speed} onChange={e=>{const n=Number(e.target.value);rate(n);if(ref.current)ref.current.playbackRate=n}}>
        {[.5,.75,1,1.25].map(n=><option key={n} value={n}>{n}×</option>)}
      </select></label>
      <button onClick={close}>Close</button>
      <button className="link" onClick={remove}><Trash2/>Delete recording</button>
    </div>
  </div>
}

type Props={review:ReviewController,text:string,revision?:number,busy:boolean,practice:boolean,live:boolean,
  onChange:(text:string)=>void,onResolved:(text:string)=>void}
export function ReviewPanel({review,text,revision,busy,practice,live,onChange,onResolved}:Props){
  const [playing,play]=useState<Source>()
  const [showReplay,expand]=useState(false)
  const reading=review.reading, repair=review.repair, last=review.last
  const clips=review.clips.ids.filter(id=>review.clips.get(id))
  const parts=sentences(text)
  const hints=last?.raw===text&&!reading?last.hints:[]
  const replay=(source?:Source,label='Replay')=>source&&review.clips.get(source.take)?
    <button className="link" onClick={()=>play(source)}><Play/>{source.interval?label:'Replay take'}</button>:null
  const gap=(before:number,sign=false)=>review.edit({kind:'gap',before,base:text,revision},'',sign)
  const edit=(p:Phrase,sign=false)=>{
    review.edit({kind:'phrase',id:p.id,revision:p.revision},p.value||p.final,sign)
    if(sign&&practice){
      review.repair!.value='Thursday would work better for me.'
      review.repair!.preview=true
      review.repair!.sign=false
      review.refresh()
    }
  }
  function apply(){
    const result=review.apply(text,revision)
    if(result)(result.source?onResolved:onChange)(result.value)
  }
  function confirm(){
    if(!repair||!repair.value.trim())return
    const target=repair.target
    if(target.kind==='phrase'){
      const p=reading?.rows.find(p=>p.id===target.id&&p.revision===target.revision)
      if(p)review.choose(p,repair.signed?'signed':'edit',repair.value,repair.signed)
    }else if(target.kind==='gap'&&target.base===text&&target.revision===revision){
      onChange(addThought(text,target.before,repair.value))
      if(last)last.hints=[]
    }
    review.repair=undefined
    review.refresh()
  }
  const player=playing&&review.clips.get(playing.take)
  const approved=reading&&resolved(reading.rows)
  const stale=repair?.target.kind==='gap'&&(repair.target.base!==text||repair.target.revision!==revision)
  return <div className="review">
    {review.notes&&<small role="status">{review.notes}</small>}
    {reading&&<div className="readings">
      <b role="status">{reading.fixture?'Simulated disagreement':'Check a translation change'}</b>
      <small>Neither reading is certain. Choose the meaning you intended before using this text.</small>
      {reading.rows.map((p,i)=><div className={'reading'+(p.earlier&&!p.decision?' dispute':'')} key={p.id}>
        <small>Sentence {i+1}{p.decision?' · Reviewed':''}</small>
        {p.earlier&&<>
          <p>Earlier · <Highlight value={p.earlier} other={p.final}/></p>
          <p>Final · <Highlight value={p.final} other={p.earlier}/></p>
        </>}
        {(!p.earlier||p.decision)&&<strong>{p.decision==='exclude'?'Excluded':p.value}</strong>}
        <div className="row">
          {p.earlier&&<>
            <button disabled={busy||!!repair} aria-pressed={p.decision==='earlier'} onClick={()=>review.choose(p,'earlier')}>Use earlier</button>
            <button disabled={busy||!!repair} aria-pressed={p.decision==='final'} onClick={()=>review.choose(p,'final')}>Use final</button>
          </>}
          <button disabled={busy||!!repair} onClick={()=>edit(p)}>Edit</button>
          {(live||practice)&&<button disabled={busy||!!repair} onClick={()=>edit(p,true)}>Re-sign</button>}
          <button className="link" disabled={busy||!!repair} onClick={()=>review.choose(p,p.decision==='exclude'?'final':'exclude')}>{p.decision==='exclude'?'Restore final':'Exclude'}</button>
          {replay(p.source)}
        </div>
      </div>)}
      {!repair&&<div className="row">
        <button className="primary" disabled={busy||approved===undefined} onClick={apply}>Apply readings</button>
        <button disabled={busy} onClick={()=>review.discard()}>Discard take</button>
      </div>}
    </div>}
    {repair&&<div className="readings">
      <b>{repair.target.kind==='gap'?'Add a missing thought':'Review this sentence'}</b>
      {repair.target.kind==='gap'&&!repair.preview&&<label>Insert position
        <select disabled={busy} value={repair.target.before} onChange={e=>{
          if(repair.target.kind==='gap')repair.target.before=Number(e.target.value)
          review.refresh()
        }}>
          <option value={0}>Beginning</option>
          {parts.map((part,i)=><option key={i} value={i+1}>{i===parts.length-1?'End':'After '+(i+1)+' · '+part.text.slice(0,36)}</option>)}
        </select>
      </label>}
      {stale?<p role="status">The draft changed. Choose the position again.</p>:repair.sign?
        <small role="status">Use Sign replacement above. If there’s no text, retry or type it here.</small>:
        repair.preview?<p className="newLine">{practice&&repair.target.kind==='phrase'&&<small>Simulated correction</small>}{repair.value}</p>:
        <textarea aria-label={repair.target.kind==='gap'?'Missing thought':'Edit sentence'} disabled={busy} rows={2} value={repair.value}
          onChange={e=>{repair.value=e.target.value;review.refresh()}}/>}
      <div className="row">
        {!stale&&!repair.sign&&(repair.preview?
          <button className="primary" disabled={busy} onClick={confirm}>{repair.target.kind==='gap'?'Add to draft':'Use correction'}</button>:
          <button disabled={!repair.value.trim()||busy} onClick={()=>{repair.preview=true;review.refresh()}}>Preview</button>)}
        {!stale&&(repair.sign||repair.preview)&&<button disabled={busy} onClick={()=>{repair.preview=false;repair.sign=false;review.refresh()}}>Edit</button>}
        {!stale&&live&&!repair.sign&&<button disabled={busy} onClick={()=>{repair.sign=true;review.refresh()}}>Re-sign</button>}
        <button className="link" disabled={busy} onClick={()=>review.cancelRepair()}>Cancel correction</button>
      </div>
    </div>}
    {!repair&&!reading&&<>
      {hints.map(h=><div className="notice" key={h.before}>
        <b>We noticed movement here but didn’t get any text.</b>
        <small>{h.before===0?'Beginning':h.before===parts.length?'End':'After sentence '+h.before} · Movement can have other causes.</small>
        {replay({take:last!.take,interval:h})}
        <button disabled={busy} onClick={()=>gap(h.before)}>Add</button>
        {live&&<button disabled={busy} onClick={()=>gap(h.before,true)}>Re-sign</button>}
        <button onClick={()=>{last!.hints=last!.hints.filter(s=>s!==h);review.refresh()}}>Dismiss</button>
      </div>)}
      <div className="row">
        <button className="link" disabled={busy} onClick={()=>gap(parts.length)}><Plus/>Add a missing thought</button>
        {practice&&<button className="link" disabled={busy} onClick={()=>review.simulate()}><RefreshCw/>Try a translation change</button>}
      </div>
      {last?.rows.some(p=>p.earlier)&&<details>
        <summary>{last.fixture?'Simulated':'Original IRIS'} final reading</summary>
        <p>{last.raw}</p>
        <button disabled={busy} onClick={()=>onResolved(last.raw)}>Restore original</button>
      </details>}
    </>}
    {!!clips.length&&<>
      <div className="row">
        <button className="link" aria-expanded={showReplay} onClick={()=>expand(!showReplay)}><Play/>Local recordings ({clips.length})</button>
        {!reading&&!showReplay&&replay({take:review.latest})}
      </div>
      {showReplay&&<div className="readings">
        {clips.map((id,i)=><div key={id}>
          <div className="row"><b>Take {i+1}</b>{replay({take:id})}
            <button onClick={()=>review.clips.remove(id)}><Trash2/>Delete recording</button>
          </div>
          {review.recorded.get(id)?.map(p=><div key={p.id}>
            {p.final} {p.source?.interval&&replay(p.source,'Replay sentence')}
          </div>)}
        </div>)}
      </div>}
      {player&&playing&&<Playback key={player+'-'+playing.interval?.start} url={player} interval={playing.interval}
        remove={()=>{review.clips.remove(playing.take);play(undefined)}} close={()=>play(undefined)}/>}
    </>}
  </div>
}
