import {useState,useEffect,useRef,useSyncExternalStore} from 'react'
import {Plus,Play,Trash2,RefreshCw} from 'lucide-react'
import {
  Provisional,addThought,decide,omissions,resolved,sentences,restarts,checkOutput,
  type Interval,type MotionHint,type Phrase,type Sample,type Segment,type Source,type OutputFlag,type Restart
} from '../core/review'
import {MissingDetail} from './detail'
import {ReplayStore,observeMotion} from '../media/replay'

type Range={a:number,b:number,revision:number}
type Target={kind:'gap',before:number,base:string,revision?:number}|
  {kind:'phrase',id:string,revision:number}|
  {kind:'passage',id:string,group:'restart'|'output'}|
  {kind:'range',a:number,b:number,revision:number}
type Repair={target:Target,value:string,preview:boolean,signed?:Source,sign:boolean}
type Pair=Restart & {choice?:'first'|'second'|'both'|'edit',edit?:string}
type Check={take:string,raw:string,flag:OutputFlag,ok?:boolean,edit?:string,signed?:Source}
type Reading={rows:Phrase[],raw:string,take:string,hints:MotionHint[],destination?:Target,
  fixture?:'change'|'restart'|'length'|'detail',pairs:Pair[],checks:Check[]}
type Turn={text:string,itemId:string,segments?:Segment[]}
type Capture={id:string,start:number,elapsed?:number,check:Provisional,samples:Sample[],stop?:()=>void}

// Check decisions overlay the individual readings. Undoing a correction never
// rolls back an approval made on a different phrase.
function approvedText(reading:Reading){
  if(reading.checks.some(c=>!c.ok))return
  const rows=reading.rows.map(p=>{
    const check=reading.checks.find(c=>c.take===p.originalSource?.take)
    if(check?.edit){
      const first=reading.rows.find(row=>row.originalSource?.take===check.take)
      return p===first?{...p,value:check.edit,earlier:undefined}:undefined
    }
    const pair=reading.pairs.find(s=>p.id===s.first||p.id===s.second)
    if(pair?.choice==='edit')return p.id===pair.first?{...p,value:pair.edit!,earlier:undefined}:undefined
    if(pair?.choice==='first'&&p.id===pair.second||pair?.choice==='second'&&p.id===pair.first)return
    return p
  }).filter((p):p is Phrase=>!!p)
  if(rows.length===reading.rows.length&&rows.every((p,i)=>p===reading.rows[i]&&p.value===p.final&&!p.earlier))return reading.raw
  return resolved(rows)
}

export class ReviewController {
  private listeners=new Set<()=>void>()
  private version=0
  private capture?:Capture
  private previous?:Capture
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
    return this.startTurn(stream)
  }
  nextTurn(stream?:MediaStream){
    if(!this.capture||this.previous)return
    this.stop()
    this.previous=this.capture
    return this.startTurn(stream)
  }
  private startTurn(stream?:MediaStream){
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
    if(this.previous){
      this.previous.check.cancel()
      this.clips.remove(this.previous.id)
      this.previous=undefined
    }
    this.capture=undefined
    take.check.cancel()
    take.stop?.()
    this.clips.remove(take.id)
    this.refresh()
  }
  finish(text:string,itemId:string,segments:Segment[]=[],piece?:Range,turns?:Turn[]){
    const take=this.capture
    if(!take)return
    if(!text.trim()){this.cancel();this.notes='No text received. Try another take or type a correction.';this.refresh();return}
    const captures=turns&&this.previous?[this.previous,take]:[take]
    const seen=new Set<string>()
    const finals=(turns??[{text,itemId,segments}]).filter(t=>{
      if(seen.has(t.itemId))return false
      seen.add(t.itemId)
      return true
    })
    // Do not infer capture duration from provider latency or a phone callback.
    const durations=captures.map(c=>c.elapsed)
    this.stop()
    if(this.previous&&!turns)this.clips.remove(this.previous.id)
    if(this.previous&&turns&&finals.length===1)this.clips.remove(take.id)
    this.capture=undefined
    this.previous=undefined
    if(!finals.length||finals.length>captures.length){
      this.notes='The take could not be matched to a final result. Your draft is unchanged.'
      this.refresh()
      return
    }
    const checks:Check[]=[],hints:MotionHint[]=[],rows:Phrase[]=[]
    for(const [index,turn] of finals.entries()){
      const source=captures[index]
      if(!source)continue
      const seconds=turn.itemId==='phone'?undefined:durations[index]
      const flag=checkOutput(turn.text,seconds)
      if(flag)checks.push({take:source.id,raw:turn.text,flag})
      const phrases=source.check.finish(source.id,turn.text,turn.itemId,source.elapsed!,turn.segments)
      if(this.clips.ids.includes(source.id))this.recorded.set(source.id,phrases)
      if(captures.length===1)hints.push(...omissions(phrases,source.samples,source.elapsed!))
      rows.push(...phrases)
    }
    const raw=finals.map(t=>t.text).join(' ')
    this.latest=captures[finals.length-1].id
    const target=this.replacing?this.repair?.target:piece?{kind:'range' as const,...piece}:undefined
    const reading:Reading={rows,raw,take:this.latest,hints,destination:target,pairs:restarts(rows),checks}
    if(reading.pairs.length||checks.length||rows.some(row=>row.earlier)){
      this.stack.push(reading)
      this.repair=undefined
      this.refresh()
      return
    }
    if(target&&target.kind!=='range'){
      this.repair={target,value:raw,preview:true,signed:{take:this.latest},sign:false}
      this.refresh()
      return
    }
    if(!target)this.last=reading
    else if(this.last)this.last.hints=[]
    this.refresh()
    return raw
  }
  simulate(example:'change'|'restart'|'length'|'detail'='change'){
    const take=crypto.randomUUID(), check=new Provisional()
    const earlier='Thanks for asking. I can’t do Tuesday. Please send the link.'
    const raw=example==='detail'?'Meet me after lunch.':example==='restart'?'Thanks for asking. Tuesday works. Actually, Thursday works. Please send the link.':
      example==='length'?'Thank you for inviting me to the workshop next week. Thursday afternoon is a good time for me. Please send the meeting link by email when you have a moment to spare.':
      'Thanks for asking. I can do Tuesday. Please send the link.'
    if(example==='detail'){
      check.delta('Meet me at the blue door after','demo',1)
      check.delta('Meet me at the blue door after lunch','demo',1.4)
    }
    if(example==='change'){
      check.delta(earlier,'demo',1)
      check.delta(earlier,'demo',1.4)
    }
    const rows=check.finish(take,raw,'demo',2)
    const flag=checkOutput(raw,2)
    this.stack.push({rows,raw,take,hints:[],fixture:example,pairs:restarts(rows),checks:flag?[{take,raw,flag}]:[]})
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
      for(const c of old.checks)if(c.signed)this.clips.remove(c.signed.take)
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
    const approved=approvedText(reading)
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
    <small>Local replay for up to five minutes, or until you insert, clear or leave. </small>
  </div>
}

function Highlight({value,other}:{value:string,other:string}){
  const a=value.split(/(\s+)/),b=other.split(/(\s+)/)
  let start=0,end=0
  while(start<a.length&&a[start]===b[start])start++
  while(end<a.length-start&&a[a.length-end-1]===b[b.length-end-1])end++
  return <>{a.slice(0,start).join('')}<mark>{a.slice(start,a.length-end).join('')}</mark>{end?a.slice(-end).join(''):''}</>
}

function RawReading({check}:{check:Check}){
  const {raw,flag}=check
  if(flag.kind==='length')return <p className="rawReading">{raw}</p>
  const at=raw.indexOf(flag.clause)
  return <p className="rawReading">{raw.slice(0,at)}<mark>{flag.clause}</mark>{raw.slice(at+flag.clause.length)}</p>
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

type Props={hideGapAction?:boolean,onExample?:()=>void,review:ReviewController,text:string,revision?:number,busy:boolean,practice:boolean,live:boolean,
  onChange:(text:string)=>void,onResolved:(text:string)=>void}
export function ReviewPanel({hideGapAction,onExample,review,text,revision,busy,practice,live,onChange,onResolved}:Props){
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
  function passage(group:'restart'|'output',id:string,value:string,sign=false){
    review.edit({kind:'passage',group,id},value,sign)
    if(sign&&reading?.fixture){
      review.repair!.value='Thursday works. Please email the link.'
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
    }else if(target.kind==='passage'&&reading){
      if(target.group==='restart'){
        const pair=reading.pairs.find(p=>p.first===target.id)
        if(pair){pair.choice='edit';pair.edit=repair.value.trim()}
      }else{
        const check=reading.checks.find(c=>c.take===target.id)
        if(check){
          check.edit=repair.value.trim();check.signed=repair.signed;check.ok=true
        }
      }
    }else if(target.kind==='gap'&&target.base===text&&target.revision===revision){
      onChange(addThought(text,target.before,repair.value))
      if(last)last.hints=[]
    }
    review.repair=undefined
    review.refresh()
  }
  const player=playing&&review.clips.get(playing.take)
  const approved=reading&&approvedText(reading)
  const titles={detail:'Scripted reading',change:'Simulated disagreement',restart:'Scripted restart',length:'Scripted long result'}
  const stale=repair?.target.kind==='gap'&&(repair.target.base!==text||repair.target.revision!==revision)
  return <div className="review">
    {review.notes&&<small role="status">{review.notes}</small>}
    {reading&&<div className="readings">
      <b role="status">{reading.fixture?titles[reading.fixture]:reading.checks.length?'Check this result':
        reading.pairs.length?'Did you change your mind?':'Check a translation change'}</b>
      {reading.rows.some(p=>p.earlier)&&<small>Neither reading is certain. Choose the meaning you intended before using this text.</small>}
      {reading.checks.map(check=><div key={check.take} className="reading dispute">
        <strong>{check.flag.kind==='length'?
          check.flag.count+' words in '+Number(check.flag.seconds.toFixed(1))+' seconds':
          'A phrase repeats several times'}</strong>
        <small>{check.ok?'Reviewed. You can still return to the original.':'This may be what you meant. Check it before any rewriting.'}</small>
        <RawReading check={check}/>
        {check.edit&&<p className="newLine">{check.edit}</p>}
        <div className="row">
          {check.ok?<button disabled={busy||!!repair} onClick={()=>{
            if(check.signed)review.clips.remove(check.signed.take)
            check.signed=undefined;check.edit=undefined;check.ok=false;review.refresh()
          }}>Undo choice</button>:<>
            <button disabled={busy||!!repair} onClick={()=>passage('output',check.take,check.raw)}>Review</button>
            <button disabled={busy||!!repair} onClick={()=>{
              check.ok=true
              if(!reading.pairs.length&&!reading.rows.some(p=>p.earlier)&&reading.checks.length===1)apply()
              else review.refresh()
            }}>Keep anyway</button>
            {(live||practice)&&<button disabled={busy||!!repair} onClick={()=>passage('output',check.take,check.raw,true)}>Re-sign</button>}
          </>}
          {replay({take:check.take})}
        </div>
      </div>)}
      {reading.rows.map((p,i)=>{
        const check=reading.checks.find(c=>c.take===p.originalSource?.take)
        if(check&&(!check.ok||check.edit))return null
        const pair=reading.pairs.find(s=>s.first===p.id||s.second===p.id)
        if(pair&&pair.first===p.id){
          const other=reading.rows[i+1]
          const first=p.value||p.final,second=other.value||other.final
          const choice=pair.choice??'both'
          const choosePair=(next:Pair['choice'])=>{pair.choice=next;pair.edit=undefined;review.refresh()}
          return <div key={p.id} className="reading dispute">
            <strong>Possible restart</strong>
            <small role="status">{choice==='both'?'Both phrases stay unless you choose a change.':
              choice==='edit'?'Your edit replaces these two phrases.':'Keeping the '+choice+' phrase.'}</small>
            <p>First · <Highlight value={first} other={second}/></p>
            <p>Second · <Highlight value={second} other={first}/></p>
            {pair.edit&&<p className="newLine">{pair.edit}</p>}
            <div className="row">
              {(['first','second','both'] as const).map(name=><button key={name} disabled={busy||!!repair}
                aria-pressed={choice===name} onClick={()=>choosePair(name)}>Keep {name}</button>)}
              <button disabled={busy||!!repair} onClick={()=>passage('restart',p.id,pair.edit??first+' '+second)}>Edit</button>
              {choice!=='both'&&<button disabled={busy||!!repair} onClick={()=>choosePair(undefined)}>Undo choice</button>}
              {replay(p.source,'Replay first')}
              {replay(other.source,'Replay second')}
            </div>
            {[p,other].map(row=>row.earlier&&<div className="reading" key={row.id}>
              {row.detail?<MissingDetail row={row}/>:<><small>Earlier · {row.earlier}</small>
              <small>Final · {row.final}</small></>}
              <div className="row">
                <button disabled={busy||!!repair} aria-pressed={row.decision==='earlier'} onClick={()=>review.choose(row,'earlier')}>Use earlier</button>
                <button disabled={busy||!!repair} aria-pressed={row.decision==='final'} onClick={()=>review.choose(row,'final')}>{row.detail?'Keep final':'Use final'}</button>
              </div>
            </div>)}
          </div>
        }
        if(pair||check&&!p.earlier)return null
        if(!p.earlier&&(reading.pairs.length||reading.checks.length))return <p key={p.id}>{p.value}</p>
        const compareDirectly=window.platform&&p.earlier&&!p.detail
        return <div className={'reading'+(p.earlier&&!p.decision?' dispute':'')} key={p.id}>
        <small>Sentence {i+1}{p.decision?' · Reviewed':''}</small>
        {compareDirectly?<div className="sfReadings" role="group" aria-label="Choose the sentence you meant">
          {(['earlier','final'] as const).map(id=><button key={id} disabled={busy||!!repair}
            aria-pressed={p.decision===id} onClick={()=>review.choose(p,id)}>
            <span>{id==='earlier'?'Earlier':'Later'}</span>
            <span><Highlight value={id==='earlier'?p.earlier!:p.final} other={id==='earlier'?p.final:p.earlier!}/></span>
          </button>)}
        </div>:p.detail?<MissingDetail row={p}/>:p.earlier&&<>
          <p>Earlier · <Highlight value={p.earlier} other={p.final}/></p>
          <p>Final · <Highlight value={p.final} other={p.earlier}/></p>
        </>}
        {(!p.earlier||p.decision)&&<strong>{p.decision==='exclude'?'Excluded':p.value}</strong>}
        <div className="row">
          {p.earlier&&!compareDirectly&&<>
            <button disabled={busy||!!repair} aria-pressed={p.decision==='earlier'} onClick={()=>review.choose(p,'earlier')}>Use earlier</button>
            <button disabled={busy||!!repair} aria-pressed={p.decision==='final'} onClick={()=>review.choose(p,'final')}>{p.detail?'Keep final':'Use final'}</button>
          </>}
          <button disabled={busy||!!repair} onClick={()=>edit(p)}>Edit</button>
          {(live||practice)&&<button disabled={busy||!!repair} onClick={()=>edit(p,true)}>Re-sign</button>}
          <button className="link" disabled={busy||!!repair} onClick={()=>review.choose(p,p.decision==='exclude'?'final':'exclude')}>{p.decision==='exclude'?'Restore final':'Exclude'}</button>
          {replay(p.source)}
        </div>
      </div>})}
      {!repair&&<div className="row">
        <button className="primary" disabled={busy||approved===undefined} onClick={apply}>Apply readings</button>
        <button disabled={busy} onClick={()=>review.discard()}>Discard take</button>
      </div>}
    </div>}
    {repair&&<div className="readings">
      <b>{repair.target.kind==='gap'?'Add a missing thought':repair.target.kind==='passage'?'Review this passage':'Review this sentence'}</b>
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
        repair.preview?<p className="newLine">{practice&&repair.target.kind!=='gap'&&<small>Simulated correction</small>}{repair.value}</p>:
        <textarea aria-label={repair.target.kind==='gap'?'Missing thought':repair.target.kind==='passage'?'Edit passage':'Edit sentence'}
          disabled={busy} rows={repair.target.kind==='passage'?5:2} value={repair.value}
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
    {!repair&&!reading&&(!!text||practice||!!last)&&<>
      {hints.map(h=><div className="notice" key={h.before}>
        <b>We noticed movement here but didn’t get any text.</b>
        <small>{h.before===0?'Beginning':h.before===parts.length?'End':'After sentence '+h.before} · Movement can have other causes.</small>
        {replay({take:last!.take,interval:h})}
        <button disabled={busy} onClick={()=>gap(h.before)}>Add</button>
        {live&&<button disabled={busy} onClick={()=>gap(h.before,true)}>Re-sign</button>}
        <button onClick={()=>{last!.hints=last!.hints.filter(s=>s!==h);review.refresh()}}>Dismiss</button>
      </div>)}
      {!hideGapAction&&<div className="row">
        <button className="link" disabled={busy} onClick={()=>gap(parts.length)}><Plus/>Add a missing thought</button>
        {practice&&<button className="link" disabled={busy} onClick={()=>{onExample?.();review.simulate()}}><RefreshCw/>Try a translation change</button>}
      </div>}
      {practice&&<details className="practiceReview">
        <summary>More scripted examples</summary>
        <div className="row">
          <button disabled={busy} onClick={()=>{onExample?.();review.simulate('detail')}}>Try a missing detail</button>
          <button disabled={busy} onClick={()=>{onExample?.();review.simulate('restart')}}>Try a restart</button>
          <button disabled={busy} onClick={()=>{onExample?.();review.simulate('length')}}>Try a long result</button>
        </div>
      </details>}
      {last&&(last.rows.some(p=>p.earlier)||!!last.pairs.length||!!last.checks.length)&&<details>
        <summary>{last.fixture?'Simulated':'Original'} final reading</summary>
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
