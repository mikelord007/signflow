import {useState,useRef,useEffect} from 'react'
import {Undo2,Redo2,RotateCcw,ArrowRight,Mail,MessagesSquare,Check,Copy,Link2,Pin,Reply,ArrowDownLeft,ScanText,ChevronDown,Pencil,ShieldCheck,Hand,Trash2,MousePointer2,Eye,Video,RefreshCw,Monitor} from 'lucide-react'
import {compose,direct,History,times,pin,replace,changes,comparison,invitation,correction,type Draft,type Evidence} from '../core/draft'
import {question,differs,opening,updateText,edited,rebind,type Question,type Origin} from '../core/conversation'
import {Quote,QuestionChange,WrittenAlternative} from './conversation'
import {policy} from '../core/find'
import {Find} from './find'
import {useCaret} from './caret'
import {Tour,firstVisit} from './tour'
import {Brand,Mark,Avatar,IconButton} from './brand'
import {CameraPanel,enabled} from './camera'
import {ReviewPanel,useReview} from './review'
import {AvatarReader} from './avatar'
import {WritingTools} from './writing'
import {SupportForm} from './form'
import type {Platform} from './platform'

const mailbox=[
  ['Tuesday at 10 AM','Thursday at 3 PM'],
  ['Monday at 1 PM','Friday at 11 AM'],
  ['Wednesday at 9 AM','Friday at 4 PM']
]
const products=['Pine Headphones · $129.99','Cove Headphones · $159.00']
type Interval={a:number,b:number,revision:number}
function Settings({app,current,update}:{app:Platform,current:string,update:(v:string)=>void}){
  const [keys,setKeys]=useState('')
  useEffect(()=>{setKeys(current)},[current])
  const [info,notify]=useState('')
  async function save(value:string){
    if(!await app.shortcut?.(value)){notify('Unavailable. Try another shortcut.');return}
    const active=await app.currentShortcut?.()||value
    setKeys(active);update(active);notify('Saved.')
  }
  return <details><summary>Settings & privacy · v{app.version}</summary>
    {app.shortcut&&<><p>Active shortcut · {current||'Unavailable'}</p>
      <p>Double Caps Lock checks only the Caps Lock key while SignFlow runs. Use a custom shortcut to turn this off.</p>
      <button onClick={()=>save('Double Caps Lock')}>Use Double Caps Lock</button>
      <p>Or try Ctrl+Shift+Space.</p>
      <div className="row"><input value={keys} aria-label="Global shortcut" onChange={e=>setKeys(e.target.value)}/>
      <button onClick={()=>save(keys)}>Save shortcut</button></div>
      <p role="status">{info}</p></>}
    <p>Drafts and context stay in memory. Saved spellings and preferences stay on this device until removed. Review recordings are temporary. Phone pairing relays text through SignFlow. Confirmed ASL requests share only the preview with Sign-Speak through SignFlow. Clear them before sharing your screen. Inserting shares text with the destination. Copy puts it on the system clipboard.</p>
    <p>{enabled?'Starting a take sends video to Sign-Speak. Their terms permit training. Stop closes your camera. Clearing a draft cannot delete provider records.':'Live recognition is not configured in this preview. Edit and insert text locally.'}</p>
  </details>
}

function Snapshot({choose}:{choose:(quote:string)=>void}){
  const [photo,setPhoto]=useState('')
  const [notice,setNotice]=useState('')
  const [value,setValue]=useState('')
  const canvas=useRef<HTMLCanvasElement>(null)
  const start=useRef<[number,number]>()
  async function capture(){
    let media:MediaStream|undefined
    try{
      media=await navigator.mediaDevices.getDisplayMedia({video:true,audio:false})
      const video=document.createElement('video')
      video.srcObject=media
      video.muted=true
      await video.play()
      const frame=document.createElement('canvas')
      frame.width=video.videoWidth
      frame.height=video.videoHeight
      frame.getContext('2d')!.drawImage(video,0,0)
      setPhoto(frame.toDataURL())
      setNotice('')
    }catch{setNotice('No snapshot taken. You can still write or sign.')}
    finally{media?.getTracks().forEach(track=>track.stop())}
  }
  useEffect(()=>{
    if(!photo)return
    const img=new Image()
    img.onload=()=>{if(canvas.current){canvas.current.width=img.width;canvas.current.height=img.height;canvas.current.getContext('2d')!.drawImage(img,0,0)}}
    img.src=photo
  },[photo])
  return <>{!photo?<button onClick={capture}><Monitor/>Local snapshot</button>:<div>
    <p>Drag to cover private details. Only text you enter below can become context. The image stays here.</p>
    <canvas ref={canvas} aria-label="Local reference image" onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);start.current=[e.nativeEvent.offsetX,e.nativeEvent.offsetY]}}
      onPointerUp={e=>{
        if(!start.current)return
        const el=e.currentTarget,[x,y]=start.current,s=el.width/el.clientWidth
        el.getContext('2d')!.fillRect(x*s,y*s,(e.nativeEvent.offsetX-x)*s,(e.nativeEvent.offsetY-y)*s)
        start.current=undefined
      }}/>
    <textarea aria-label="Exact details" value={value} onChange={e=>setValue(e.target.value)} placeholder="Type the details to keep"/>
    <button disabled={!value.trim()} onClick={()=>{choose(value);setPhoto('');setValue('')}}>Use these details</button>
    <button onClick={()=>{setPhoto('');setValue('')}}>Discard</button>
  </div>}<small role="status">{notice}</small></>
}

const webScope=location.protocol==='file:'?'SignFlow practice':location.origin
function FormSession({app,live}:{app?:Platform,live:boolean}){
  const review=useReview()
  return <SupportForm app={app} live={live} reviewBlocked={review.blocked} onReset={review.clear} camera={props=><>
    <CameraPanel {...props} review={review}/>
    <ReviewPanel review={review} text={props.text||''} busy={props.busy} live practice={false} onChange={props.onText} onResolved={props.onText}/>
  </>} extras={p=>{
    const scope=app?p.scope:webScope
    return <WritingTools key={scope} scope={scope} text={p.text} change={p.setText} applyPreference={p.applyPreference}
      disabled={p.disabled} sources={p.pin?[{quote:p.pin,source:'Pinned order'}]:[]}/>
  }}/>
}
export function Workspace(){
  const [form,setForm]=useState(false)
  const [compare,setCompare]=useState(false)
  const [reset,setReset]=useState(0)
  const [live,setLive]=useState(!window.platform?false:enabled)
  const app=window.platform
  const [tour,open]=useState(firstVisit)
  const [shortcut,update]=useState('')
  const [warning,warn]=useState('')
  const take=useRef<(s:string)=>boolean>()
  useEffect(()=>{
    const refresh=()=>app?.currentShortcut?.().then(update).catch(()=>update(''))
    refresh()
    window.addEventListener('focus',refresh)
    return ()=>window.removeEventListener('focus',refresh)
  },[app])
  function launchTour(){
    if(document.querySelector('.capture[data-active=true], .phoneWriter.isActive')){
      warn('Close the preview or finish your take before starting the tour.');return
    }
    warn('');open(true)
  }
  const tourButton=<button className="link tourButton" onClick={launchTour}>Quick tour</button>
  return <div id="workspace" className={'workspace '+(app?'panel':'demo')}>
    {app?<><header className="panelHeader"><Brand/>{tourButton}</header>
      <div className="tabs"><button aria-pressed={!form} onClick={()=>setForm(false)}>Dictation</button>
        <button aria-pressed={form} onClick={()=>setForm(true)}>Support form</button></div></>:
    <div className="bar">
      <span className="mode"><span/>{live?'Live camera → IRIS':'Scripted practice'}</span>
      <div className="tabs">
        <button aria-pressed={!compare&&!form} onClick={()=>{setForm(false);setCompare(false)}}><Mail/>Email reply</button>
        <button aria-pressed={compare&&!form} onClick={()=>{setForm(false);setCompare(true)}}><MessagesSquare/>AI prompt</button>
        <button aria-pressed={form} onClick={()=>setForm(true)}>Support form</button>
      </div>
      <div className="row">
      {tourButton}
      {enabled&&<button className="link" onClick={()=>setLive(!live)}><Video/>{live?'Practice':'Live IRIS'}</button>}
      <button className="link" onClick={()=>setReset(reset+1)}><RotateCcw/>Reset</button>
      </div>
    </div>}
    {warning&&<p role="status" className="notice">{warning}</p>}
    {form?<FormSession key={String(live)+reset} {...{app,live}}/>:<Session key={String(compare)+live+reset} {...{app,compare,live,shortcut,take}}/>}
    {app&&<Settings app={app} current={shortcut} update={update}/>}
    {tour&&<Tour shortcut={shortcut} close={()=>{open(false);window.dispatchEvent(new Event('signflow:allowance'))}}
      acceptDraft={live&&!form?s=>take.current?.(s)??false:undefined}/>}
  </div>
}

function Session({app,compare,live,shortcut,take}:{app?:Platform,compare:boolean,live:boolean,shortcut:string,take:{current?: (s:string)=>boolean}}){
  const review=useReview()
  const sample=!app&&!live
  const [history]=useState(()=>{const h=new History();if(sample)h.reset(direct(compare?comparison:invitation));return h})
  const [epoch,setEpoch]=useState(0)
  const [,render]=useState(0)
  const [original,setOriginal]=useState(history.current.text)
  const [corrected,setCorrected]=useState('')
  const [context,setContext]=useState<Evidence[]>([])
  const [scene,setScene]=useState(0)
  const [who,setWho]=useState('Maya')
  const [showSource,inspect]=useState('')
  const [notice,notify]=useState('')
  const [destination,setDestination]=useState('')
  const [busy,setBusy]=useState(false)
  const [writing,setWriting]=useState(false)
  const [done,setDone]=useState(false)
  const [selection,select]=useState<Interval>()
  const [piece,setPiece]=useState<Interval>()
  const [diff,setDiff]=useState<string[]>()
  const [manual,setManual]=useState('')
  const [passage,setPassage]=useState<Origin & {verify?:()=>Promise<boolean>}>({})
  const [approved,approveSource]=useState<Question>()
  const threadBound=useRef(false)
  const [incoming,share]=useState('')
  const [searching,search]=useState(false)
  const [prompt,askAbout]=useState('')
  const [incomingSource,setIncomingSource]=useState<Origin>()
  const [arrived,arrive]=useState(false)
  const [latest,ask]=useState<Question>()
  const [binding,bind]=useState<'original'|'updated'|'copy'>()
  const [approval,approve]=useState(-1)
  const [scriptPending,wait]=useState(false)
  const generation=useRef(0)
  const capture=useRef<Evidence[]>()
  const pending=!!latest&&!!approved
  const held=pending||scriptPending
  const needsApproval=!!binding&&(binding==='copy'||approval!==history.revision)
  const switched=approved&&latest?rebind(history.current,approved,latest):undefined
  function forgetQuestion(keepCopyOnly=false){
    generation.current++
    capture.current=undefined
    // Keep the safeguard across repeated tab changes until the draft is
    // cleared or deliberately replaced. Dropping the source is not approval.
    threadBound.current=keepCopyOnly
    wait(false);approveSource(undefined);ask(undefined);bind(keepCopyOnly?'copy':undefined);approve(-1)
    share('');setPassage({});search(false);askAbout('');setIncomingSource(undefined);app?.clearSources?.()
  }
  useEffect(()=>()=>{generation.current++},[])
  function signReply(){
    notify(app?'Check your destination before inserting your signed reply.':'Sign your reply, then review the destination.')
    document.querySelector<HTMLInputElement>('.capture input[type=password]')?.focus()
  }
  const [reference,setReference]=useState('Pasted text')
  const [typing,setTyping]=useState(!sample)
  const box=useRef<HTMLTextAreaElement>(null)
  const reply=useRef<HTMLTextAreaElement>(null)
  const lock=useRef(false)
  const target=useRef({a:0,b:0,value:''})
  const draft=history.current
  const {text,choices}=draft
  const author=compare?'assistant':who
  const used=context.length>0
  const label=app?destination:compare?'AI prompt':author+'’s reply'
  const changed=original&&original!==text?changes(original,text):[]
  const active=!!selection&&selection.revision===history.revision&&selection.a<selection.b
  const editable=!(busy||writing||review.blocked||piece||held)
  const canPlace=editable&&!done&&!!text.trim()&&!choices.length&&!piece&&!needsApproval&&!!destination
  const caret=useCaret(app,history.revision,()=>{
    setDestination('');notify('Placement canceled. Your draft is still here. Retarget or copy it.')
  },canPlace||writing)
  const scope=app?app.name==='Chrome'?app.scope?.()||'':destination.split(' - text field')[0]:webScope
  function receive(s:string){
    if(searching){
      capture.current=undefined
      askAbout(s)
      return
    }
    if(piece){capture.current=undefined;revise(piece,s)}
    else{
      const evidence=(capture.current??context).filter(e=>e.id!=='incoming'&&e.id!=='vocab')
      capture.current=undefined
      setCorrected('');setOriginal(s);commit(compose(s,evidence))
    }
    setDone(false)
  }
  useEffect(()=>{
    take.current=s=>{
      if(!editable||done||searching||history.current.text.trim())return false
      receive(s);return true
    }
    return ()=>{take.current=undefined}
  })
  const slots=(number:number)=>mailbox[number].map((t,i)=>(i+1)+'. '+t).join('\n')
  const sources=(n:number)=>[...times('Maya',slots(n===2?0:n)),...(n===2?times('Kai',slots(2)):[])]
  function practiceQuestion(n:number,updated=false){
    return question('Maya',updated?updateText:opening+'\n'+slots(n),{identity:'practice:maya-workshop'})
  }
  function shareQuestion(next:Question){
    if(approved&&!differs(approved,next)){
      approveSource(next)
      notify('The invitation is unchanged. Your draft is still here.')
      return
    }
    if(approved&&(busy||scriptPending||text.trim())){
      ask(next);approve(-1);notify('')
      if(app){setDestination('');app.reset()}
    }else if(!busy){
      useContext(next.options,undefined,next)
    }
  }
  function newMessage(){
    arrive(true)
    if(approved)shareQuestion(practiceQuestion(0,true))
    if(scriptPending){
      const stamp=generation.current
      setTimeout(()=>{if(generation.current===stamp)finishScript()},750)
    }
  }
  function startScript(){
    const source=practiceQuestion(0)
    generation.current++
    useContext(source.options,undefined,source)
    capture.current=source.options
    wait(true)
  }
  function finishScript(){
    generation.current++
    wait(false)
    receive(invitation)
  }
  function resolveQuestion(updated:boolean){
    if(!approved||!latest||busy||review.blocked||scriptPending||writing)return
    const chosen=updated?latest:approved
    if(updated&&!switched)return
    history.reset(switched&&updated?switched:draft)
    approveSource(chosen);setContext(chosen.options);share(chosen.body);setIncomingSource(undefined);search(false);askAbout('')
    ask(undefined);approve(-1);redraw();setTyping(!history.current.spans.length)
    if(app){setDestination('');app.reset()}
    bind(app&&!updated&&!chosen.verifySource?'copy':updated?'updated':'original')
  }
  function redraw(){
    select(undefined);inspect('');notify('');setDiff(undefined);setPiece(undefined);setTyping(true)
    render(n=>n+1)
  }
  function commit(d:Draft){
    history.push(d)
    redraw()
    setTyping(!d.spans.length)
  }
  function useContext(items:Evidence[],chosen?:string,q?:Question){
    search(false);askAbout('');setIncomingSource(undefined)
    if(!items.length)forgetQuestion(binding==='copy'&&!!text.trim())
    else{
      threadBound.current=!!q
      approveSource(q);share(q?.body||'');ask(undefined);bind(undefined);approve(-1)
    }
    const preserve=!items.length&&!!approved&&text!==compose(original,approved.options).text
    const raw=preserve?text:corrected||original||text
    if(!original)setOriginal(raw)
    setContext(items)
    const next=compose(raw,items.filter(e=>e.id!=='vocab'),chosen)
    if(!app)setWho(items.find(item=>next.spans.some(s=>s.id===item.id))?.source==='Kai'?'Kai':'Maya')
    history.reset(next)
    redraw()
    setTyping(!next.spans.length)
    if(items.length&&!next.spans.length&&!next.choices.length&&!compare)notify('Context ready. Only matching requests use these details.')
  }
  async function aim(){
    setDestination('')
    try{
      const name=await app!.target()
      setDestination(name)
      setDone(false)
      notify('Destination ready. Review before inserting.')
    }catch{notify('No supported field. Focus a plain text box and retarget, or use Copy.')}
  }
  useEffect(()=>app?.onTarget?.(aim),[])
  useEffect(()=>app?.onChange?.(()=>{
    review.clear()
    const protect=threadBound.current&&!!history.current.text.trim()
    forgetQuestion(protect)
    setBusy(false)
    setPiece(undefined)
    setDestination('')
    setContext(items=>items.filter(e=>e.id==='A'||e.id==='B'))
    setManual('')
    setReference('Pasted text')
    setEpoch(n=>n+1)
    inspect('')
    notify(protect?'Tab changed. The original conversation can no longer be verified.':'Tab changed. Review your draft and target a field on the new page.')
  }),[])
  function clear(){
    review.clear()
    forgetQuestion()
    app?.reset()
    setEpoch(n=>n+1)
    history.reset(direct(''))
    setDestination('');setOriginal('');setCorrected('');setContext([]);setManual('');setReference('Pasted text');setDone(false)
    redraw()
    notify('Draft and context cleared.')
  }
  function revise(range:Interval,value:string){
    if(range.revision!==history.revision)return
    const next=replace(draft,range.a,range.b,value)
    if(corrected)setCorrected(next.text)
    commit(next)
    setDiff([text.slice(range.a,range.b),value])
  }
  function fix(){
    if(!text)return
    const a=Math.max(0,text.lastIndexOf('. ')+2)
    const range=active?selection!:{a:a===1?0:a,b:text.length,revision:history.revision}
    if(sample)revise(range,correction)
    else setPiece(range)
  }
  async function insert(){
    if(!editable||lock.current||done||!text.trim()||choices.length||needsApproval||caret.blocked)return
    lock.current=true
    setWriting(true)
    try{
      if(app){
        const proofs=[approved?.verifySource,incomingSource?.verifySource].filter(Boolean)
        if(proofs.length&&!(await Promise.all(proofs.map(verify=>verify!().catch(()=>false)))).every(Boolean)){
          bind('copy');setDestination('');app.reset();return
        }
        const ok=await app.insert(text)
        if(!ok&&app.caret?.state()==='lost'){
          notify('The cursor moved. Place it again in the original draft or use Copy.');return
        }
        setDestination('')
        if(!ok)throw Error()
      }else{
        const el=reply.current!,t=target.current
        if(el.value!==t.value||el.selectionStart!==t.a||el.selectionEnd!==t.b)throw Error()
        el.setRangeText(text,t.a,t.b,'end')
        el.focus({preventScroll:true})
      }
      review.clear()
      setDone(true)
      forgetQuestion()
      setContext([])
      notify('Inserted once. Nothing was sent.')
    }catch{notify('Destination changed or unavailable. Check the field before retargeting or copying.')}
    finally{lock.current=false;setWriting(false)}
  }
  function setPin(id:string,source:string,quote:string){
    useContext([...context.filter(x=>x.id!==id&&['A','B'].includes(x.id)),pin(id,source,quote)])
    setManual('')
  }
  async function selected(){
    try{
      const {source,quote,verify,identity,verifySource}=await app!.selection!()
      if(!quote)throw Error()
      setPassage({verify,identity,verifySource});setManual(quote);setReference(source);notify('Check the selection before using it.')
    }catch{notify('Select ordinary page text and click the extension icon on that tab, or paste details here.')}
  }
  function findIn(body:string){
    share(body);search(true);askAbout('')
    if(!app)setContext([pin('incoming','Practice policy',body)])
  }
  function includeLine(line:string){
    if(!editable||done||!line.trim()||text.includes(line))return
    const next=replace(draft,text.length,text.length,(text?(text.endsWith(' ')?'':' '):'')+line)
    commit(next)
    notify('Added to your draft. Undo removes it.')
  }
  const info=context.find(x=>x.id===showSource)
  const spans=draft.spans.filter(s=>context.some(e=>e.id===s.id))
  const slotsView=(n:number,name:string)=><div key={name}>
    {name!=='Maya'&&<b>Kai · Another invitation</b>}
    <div className="times">{mailbox[n].map((t,i)=><div key={t} className={spans.some(s=>context.find(c=>c.id===s.id)?.lock===t)?'chosen':''}><span>{i+1}</span>{t}</div>)}</div>
  </div>
  return <div className="columns">
    {!app&&<section className="source" aria-label="Practice destination">
      <div className="sectionTitle">
        <div className="eyebrow">{compare?<Pin/>:<Mail/>}{compare?'Product tabs':'Inbox'}</div>
        {!compare&&<label className="picker"><RefreshCw/> {['Change times','New times','Two invitations','Returns policy'][scene]} <ChevronDown/>
          <select aria-label="Invitation" value={scene} disabled={!editable} onChange={e=>{
            const n=Number(e.target.value);setScene(n)
            arrive(false);share('')
            if(n===3||scene===3){
              forgetQuestion();setContext([]);setCorrected('');setWho(n===3?'Support':'Maya')
              const raw=n===3||live?'':invitation
              setOriginal(raw);history.reset(direct(raw));redraw();review.clear()
            }else if(used){
              const next=n!==2?practiceQuestion(n):undefined
              useContext(next?.options??sources(n),undefined,next)
            }
            else setWho('Maya')
            setDone(false);target.current={a:0,b:0,value:''}
            if(reply.current)reply.current.value=''
          }}><option value="0">Original times</option><option value="1">Change times</option><option value="2">Two invitations</option><option value="3">Returns policy</option></select>
        </label>}
      </div>
      {compare?<><h3>Compare two products</h3><p>Pin the exact names and prices to include in your prompt.</p>
        {products.map((quote,i)=>{
          const id=i?'B':'A', on=context.some(x=>x.id===id)
          return <div className="product" key={id}><div><small>Tab {i+1}</small><strong>{quote}</strong></div><button disabled={done||!editable} aria-pressed={on} onClick={()=>on?useContext(context.filter(e=>e.id!==id)):setPin(id,'Tab '+(i+1),quote)}>{on?<Check/>:<Pin/>}{on?'Pinned':'Pin'} {id}</button></div>
        })}</>:scene===3?<div className="policyIntro">
          <h3>Returns policy</h3><small>Practice passage · Customer support</small><p>{policy}</p>
          {!used&&!done&&<button onClick={()=>findIn(policy)} disabled={!editable}><ScanText/>Use this passage</button>}
        </div>:<>
        <h3>Workshop planning</h3>
        <div className="sender"><Avatar/><div><b>Maya Chen</b><small>to me</small></div><time>10:24 AM</time></div>
        <p>Hey! Which of these times works for you?</p>
        {slotsView(scene===2?0:scene,'Maya')}
        {live&&!busy&&<AvatarReader key={scene} text={'Hey! Which of these times works for you?\n'+slots(scene===2?0:scene)} onReply={signReply}/>}
        {scene===2&&slotsView(2,'Kai')}
        {arrived&&<div className="followUp"><small>Maya Chen · Just now</small><p>{updateText}</p></div>}
        {scene===0&&!done&&!arrived&&<div className="messageDemo">
          {sample&&<small>Scripted walkthrough · No camera</small>}
          {sample&&!scriptPending&&text===invitation&&!used&&<button className="link" onClick={startScript} disabled={!editable}>
            <Hand/>Start scripted take</button>}
          {scriptPending&&<p role="status">Waiting for the scripted result. Add Maya’s message now.</p>}
          <button disabled={writing||!!piece||review.blocked} onClick={newMessage}><Mail/>New message arrives</button>
          {scriptPending&&<button className="link" onClick={finishScript}>Finish without update</button>}
        </div>}
        {sample&&used&&!held&&!done&&!arrived&&scene===0&&<button className="link shareCall" disabled={!editable}
          onClick={()=>share('Call us to confirm.')}>Share “Call us to confirm”</button>}
      </>}
      <div className="destination">
        <Reply/><textarea ref={reply} rows={2} aria-label={'Reply to '+author} placeholder={compare?'Ask the assistant…':'Reply to '+author+'…'} onInput={()=>{if(!done)notify('Reply changed. Retarget before inserting.')}}/>
      </div>
      {notice.includes('etarget')&&<button onClick={()=>{const el=reply.current!;target.current={a:el.selectionStart,b:el.selectionEnd,value:el.value};notify('Reply retargeted.')}}>Retarget reply</button>}
    </section>}
    <section className="editor" aria-label="SignFlow editor">
      {app?<><div className="target">
        <b><MousePointer2/> {destination||'Choose a destination'}</b>
        <p>{app.name==='Chrome'?'Focus a text field, open SignFlow from the toolbar, then target the field.':shortcut==='Double Caps Lock'?'Focus a plain Windows text field and tap Caps Lock twice.':shortcut?'Focus a plain Windows text field and press '+shortcut+'.':'Set an available shortcut in Settings & privacy.'}</p>
        <button onClick={aim} disabled={!editable}>{app.name==='Windows'?'Check captured field':destination?'Retarget field':'Target field'}</button>
        </div>
        <details><summary>Context {used?'· '+context.length+' details':'· off'}</summary>
          <fieldset disabled={done||writing||held||!!piece||review.blocked||(busy&&!approved)}>
          <p>{approved?'Share a changed invitation here to compare it.':'Choose the message to use, or pin two products. Nothing is read in the background.'}</p>
          <div className="row">{app.selection&&<button onClick={selected}><ScanText/>Preview selection</button>}
          {app.selection&&typeof navigator.mediaDevices?.getDisplayMedia==='function'&&<Snapshot key={epoch} choose={q=>{setPassage({});setManual(q);setReference('Local reference')}}/>}</div>
          <textarea rows={3} value={manual} onChange={e=>{setPassage({});setManual(e.target.value);setReference('Pasted text')}} aria-label="Context" placeholder="Paste a product or two times like Friday at 3 PM"/>
          {live&&<AvatarReader text={manual} verify={passage.verify} onReply={signReply}/>}
          <div className="row"><button disabled={times(reference,manual).length!==2} onClick={()=>{shareQuestion(question(reference,manual,passage));setManual('')}}>{approved?'Refresh invitation':'Use two times'}</button>
          {!busy&&<button disabled={!manual.trim()} onClick={()=>{
            share(manual);setIncomingSource(passage);threadBound.current=true;askAbout('');setManual('')
            setContext([...context.filter(e=>e.id!=='incoming'),pin('incoming',reference,manual)])
          }}>Use incoming text</button>}
          {['A','B'].map(id=><button key={id} disabled={busy||!manual.trim()} onClick={()=>setPin(id,reference,manual.trim())}>Pin {id}</button>)}
          <button disabled={busy||!manual.trim()} onClick={()=>{setContext([...context.filter(c=>c.id!=='vocab'),pin('vocab',reference,manual.trim())]);setManual('')}}>Use spelling source</button>
          <button disabled={busy} onClick={()=>{setManual('');setReference('Pasted text');useContext([]);setEpoch(n=>n+1)}}>Off</button></div>
          {context.map(e=><p key={e.id}>{e.id} · {e.source} · {e.lock}</p>)}
          </fieldset>
        </details>
      </>:<div className="sectionTitle">
        <div className="editorBrand"><Mark size={25}/>SignFlow</div>
        {!compare&&<button className="toggle" role="switch" aria-checked={used} disabled={!editable||done} onClick={()=>{
          if(scene===3){
            if(used){forgetQuestion();setContext([])}
            else findIn(policy)
          }else if(used)useContext([])
          else if(scene===2)useContext(sources(scene))
          else shareQuestion(practiceQuestion(scene,arrived))
        }}>Use context<span/></button>}
      </div>}
      {app&&used&&incoming&&!done&&!pending&&<button className="link" disabled={!editable}
        onClick={()=>{search(!searching);askAbout('')}}>{searching?'Back to dictation':'Sign to find'}</button>}
      {searching&&incoming&&!held&&!done&&<Find body={incoming} prompt={prompt} ask={askAbout}
        disabled={!editable||!!choices.length} live={live} practice={sample} apply={line=>{includeLine(line);search(false);askAbout('')}}/>}
      {scene===3&&used&&!searching&&!done&&<button className="link" disabled={!editable} onClick={()=>findIn(policy)}>Find another answer</button>}
      {live&&(!held||busy||review.blocked)&&<CameraPanel key={'camera-'+epoch} allowContinuation={!searching} onCaptureStart={()=>{capture.current=context.map(e=>({...e}))}} busy={busy} setBusy={setBusy} help={app?.cameraHelp} replacing={!!piece} review={review} piece={piece} abort={()=>{capture.current=undefined;setPiece(undefined)}} onText={receive}/>}
      {(!done||review.pending)&&<ReviewPanel review={review} text={text} revision={history.revision} busy={busy||writing||!!piece&&!review.pending||held&&!review.pending}
        live={live} practice={sample&&!compare&&scene!==3} onChange={s=>{setCorrected(s);commit(edited(draft,s))}} onResolved={receive}/>}
      {piece&&!review.blocked&&<div className="notice">Replace “{text.slice(piece.a,piece.b)}” with your next take. <button className="link" disabled={busy} onClick={()=>setPiece(undefined)}>Cancel edit</button></div>}
      {app&&!live&&<div className="hint"><p>Local preview · Camera translation is offline. Type or paste text to try insertion.</p>
        {!text&&<button className="link" onClick={()=>{const s=context.some(e=>e.id==='A')?comparison:invitation;setOriginal(s);commit(compose(s,context))}}>Use a scripted example</button>}
      </div>}
      {scriptPending&&<div className="notice" role="status">Scripted take · Final text pending…</div>}
      {original&&!scriptPending&&<div className="transcript">
        <div className="sectionTitle"><div className="eyebrow">{sample?<Hand/>:<Video/>}{review.last?.raw&&review.last.raw!==original?'Reviewed text':sample?'Sample translation':live?'IRIS translation':'Original text'}</div>
          {text!==original&&!choices.length&&<button className="link" disabled={!editable||done} onClick={()=>{setCorrected('');commit(direct(original))}}>Restore</button>}</div>
        <p>“{original}”</p>
      </div>}
      {pending&&<QuestionChange from={approved} to={latest} canSwitch={!!switched} choose={resolveQuestion}
        disabled={scriptPending||busy||review.blocked||writing} cancel={()=>{ask(undefined);bind('copy');notify('')}}/>}
      {!held&&!done&&used&&incoming&&!searching&&<WrittenAlternative key={'written-'+incoming} incoming={incoming} text={text}
        disabled={!editable||!!choices.length} add={includeLine}/>}
      {choices.length>0&&<div className="notice"><b>Which invitation?</b>{choices.map(c=><button disabled={!editable} key={c.id} onClick={()=>useContext(context,c.id)}>{c.source} · {c.lock}</button>)}</div>}
      <div className="draftTitle">
        <strong>Your draft</strong>
        <div className="row">
          <IconButton label="Undo" disabled={!editable||!history.past.length||done} onClick={()=>{history.undo();if(corrected)setCorrected(history.current.text);redraw();setTyping(false)}}><Undo2/></IconButton>
          <IconButton label="Redo" disabled={!editable||!history.future.length||done} onClick={()=>{history.redo();if(corrected)setCorrected(history.current.text);redraw();setTyping(false)}}><Redo2/></IconButton>
          {app&&<IconButton label="Clear draft" onClick={clear} disabled={!editable}><Trash2/></IconButton>}
        </div>
      </div>
      <div className="editbox" aria-busy={scriptPending}>
        {scriptPending?<p>Waiting for the final translation…</p>:!typing&&spans.length?<div className="preview">
          {spans.map((span,i)=><span key={span.id}>{text.slice(spans[i-1]?.end||0,span.start)}<button className="sourced" onClick={()=>inspect(showSource===span.id?'':span.id)}>{text.slice(span.start,span.end)}</button></span>)}
          {text.slice(spans.at(-1)!.end)}
        </div>:<textarea ref={box} rows={3} aria-label="Your draft" placeholder="Review or type your text here…" readOnly={!editable||!!piece||!!choices.length||done}
          value={text} onChange={e=>{if(corrected)setCorrected(e.target.value);history.push(edited(draft,e.target.value));redraw()}} onSelect={e=>select({a:e.currentTarget.selectionStart,b:e.currentTarget.selectionEnd,revision:history.revision})}/>}
        <div className="editTools">
          {!!spans.length&&<button className="link" disabled={!editable} onClick={()=>{setTyping(!typing);requestAnimationFrame(()=>box.current?.focus())}}>{typing?<><Eye/>Sources</>:<><Pencil/>Edit</>}</button>}
          {(!compare&&!searching&&(sample&&scene!==3||live))&&<button className="link" onClick={fix} disabled={!editable||done||!!choices.length||!!piece||!text||!active&&!sample}><RefreshCw/>{active?'Re-sign selection':sample?'Re-sign last sentence':'Re-sign selection'}</button>}
          {app&&!live&&text&&used&&<button className="link" disabled={!editable||done} onClick={()=>{setOriginal(text);commit(compose(text,context))}}>Apply context</button>}
        </div>
      </div>
      {info&&<div className="notice"><Link2/> {info.source} · {info.quote}</div>}
      {diff&&<div className="notice"><del>{diff[0]}</del> <ins>{diff[1]}</ins></div>}
      {!!changed.length&&!spans.length&&!diff&&!done&&<small>Review changes · {changed.join(', ')}</small>}
      {sample&&!compare&&!used&&!done&&!diff&&text===invitation&&<button disabled={!editable} className="suggest" onClick={()=>scene===2?useContext(sources(scene)):shareQuestion(practiceQuestion(scene,arrived))}><Link2/>Use the invitation to resolve “the second one”<ArrowRight/></button>}
      {compare&&!done&&<small>{context.length===2?'Inspect either highlighted product before inserting.':'Pin both products to include their details.'}</small>}
      {notice&&<div className="notice" role="status">{notice}</div>}
      {binding&&!pending&&!done&&(binding==='copy'?<div className="notice" role="status">
        Insertion paused. Check the conversation and use Copy draft. Your text is still here.
      </div>:<div className="questionDecision">
        <small>{binding==='updated'?'New message':'Original message'} · {approved?.source}</small>
        {approved&&<Quote value={approved}/>}
        {needsApproval?<button disabled={!editable||!text.trim()} onClick={()=>approve(history.revision)}>Approve reply</button>:<strong>Reply approved</strong>}
        {app&&!destination&&<small>Target the destination again before inserting.</small>}
      </div>)}
      {canPlace&&caret.controls}
      <div className="actions">
        <button className="primary" disabled={!editable||needsApproval||caret.blocked||done||!text.trim()||!!choices.length||!!piece||!!app&&!destination} onClick={insert}>{done?<Check/>:<ArrowDownLeft/>}{done?'Inserted':caret.ready?'Insert here':app?'Insert at cursor':'Insert into '+label}</button>
        <IconButton label="Copy draft" disabled={held||!text||!!choices.length||busy||review.blocked||!!piece} onClick={async()=>{try{await navigator.clipboard.writeText(text);notify('Copied to clipboard.')}catch{notify('Clipboard unavailable. Select your draft to copy manually.')}}}><Copy/></IconButton>
      </div>
      {!done&&<WritingTools key={'words-'+epoch+'-'+scope} scope={scope} text={text} sources={context} practice={sample&&!compare}
        disabled={!editable||!!piece||!!choices.length} change={v=>{setCorrected(v);commit(edited(draft,v))}}/>}
      {app&&<small><ShieldCheck/> SignFlow never presses Send.</small>}
    </section>
  </div>
}

