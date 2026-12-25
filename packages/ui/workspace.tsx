import {useState,useRef,useEffect} from 'react'
import {Undo2,Redo2,RotateCcw,ArrowRight,Mail,MessagesSquare,Check,Copy,Link2,Pin,Reply,ArrowDownLeft,ScanText,ChevronDown,Pencil,ShieldCheck,Hand,Trash2,MousePointer2,Eye,Video,RefreshCw,Monitor} from 'lucide-react'
import {compose,direct,History,times,pin,replace,changes,comparison,invitation,correction,type Draft,type Evidence} from '../core/draft'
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
  const [passage,setPassage]=useState<{verify?:()=>Promise<boolean>}>({})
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
  const editable=!(busy||writing||review.blocked||piece)
  const scope=app?app.name==='Chrome'?app.scope?.()||'':destination.split(' - text field')[0]:webScope
  function receive(s:string){
    if(piece)revise(piece,s)
    else{setCorrected('');setOriginal(s);commit(compose(s,context))}
    setDone(false)
  }
  useEffect(()=>{
    take.current=s=>{
      if(!editable||done||history.current.text.trim())return false
      receive(s);return true
    }
    return ()=>{take.current=undefined}
  })
  const slots=(number:number)=>mailbox[number].map((t,i)=>(i+1)+'. '+t).join('\n')
  const sources=(n:number)=>[...times('Maya',slots(n===2?0:n)),...(n===2?times('Kai',slots(2)):[])]
  function redraw(){
    select(undefined);inspect('');notify('');setDiff(undefined);setPiece(undefined);setTyping(true)
    render(n=>n+1)
  }
  function commit(d:Draft){
    history.push(d)
    redraw()
    setTyping(!d.spans.length)
  }
  function useContext(items:Evidence[],chosen?:string){
    const raw=corrected||original||text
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
    setBusy(false)
    setPiece(undefined)
    setDestination('')
    setContext(items=>items.filter(e=>e.id==='A'||e.id==='B'))
    setManual('')
    setReference('Pasted text')
    setEpoch(n=>n+1)
    inspect('')
    notify('Tab changed. Review your draft and target a field on the new page.')
  }),[])
  function clear(){
    review.clear()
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
    if(review.blocked||lock.current||done||!text.trim()||choices.length||busy)return
    lock.current=true
    setWriting(true)
    try{
      if(app){
        setDestination('')
        if(!await app.insert(text))throw Error()
      }else{
        const el=reply.current!,t=target.current
        if(el.value!==t.value||el.selectionStart!==t.a||el.selectionEnd!==t.b)throw Error()
        el.setRangeText(text,t.a,t.b,'end')
        el.focus({preventScroll:true})
      }
      review.clear()
      setDone(true)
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
      const {source,quote,verify}=await app!.selection!()
      if(!quote)throw Error()
      setPassage({verify});setManual(quote);setReference(source);notify('Check the selection before using it.')
    }catch{notify('Select ordinary page text and click the extension icon on that tab, or paste details here.')}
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
        {!compare&&<label className="picker"><RefreshCw/> {['Change times','New times','Two invitations'][scene]} <ChevronDown/>
          <select aria-label="Invitation" value={scene} disabled={!editable} onChange={e=>{
            const n=Number(e.target.value);setScene(n)
            if(used)useContext(sources(n))
            else setWho('Maya')
            setDone(false);target.current={a:0,b:0,value:''}
            if(reply.current)reply.current.value=''
          }}><option value="0">Original times</option><option value="1">Change times</option><option value="2">Two invitations</option></select>
        </label>}
      </div>
      {compare?<><h3>Compare two products</h3><p>Pin the exact names and prices to include in your prompt.</p>
        {products.map((quote,i)=>{
          const id=i?'B':'A', on=context.some(x=>x.id===id)
          return <div className="product" key={id}><div><small>Tab {i+1}</small><strong>{quote}</strong></div><button disabled={done||!editable} aria-pressed={on} onClick={()=>on?useContext(context.filter(e=>e.id!==id)):setPin(id,'Tab '+(i+1),quote)}>{on?<Check/>:<Pin/>}{on?'Pinned':'Pin'} {id}</button></div>
        })}</>:<>
        <h3>Workshop planning</h3>
        <div className="sender"><Avatar/><div><b>Maya Chen</b><small>to me</small></div><time>10:24 AM</time></div>
        <p>Hey! Which of these times works for you?</p>
        {slotsView(scene===2?0:scene,'Maya')}
        {live&&!busy&&<AvatarReader key={scene} text={'Hey! Which of these times works for you?\n'+slots(scene===2?0:scene)} onReply={signReply}/>}
        {scene===2&&slotsView(2,'Kai')}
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
          <fieldset disabled={!editable||done}>
          <p>Use one invitation or pin two products. Applying context rebuilds the draft from the original.</p>
          <div className="row">{app.selection&&<button onClick={selected}><ScanText/>Preview selection</button>}
          {app.selection&&typeof navigator.mediaDevices?.getDisplayMedia==='function'&&<Snapshot key={epoch} choose={q=>{setPassage({});setManual(q);setReference('Local reference')}}/>}</div>
          <textarea rows={3} value={manual} onChange={e=>{setPassage({});setManual(e.target.value);setReference('Pasted text')}} aria-label="Context" placeholder="Paste a product or two times like Friday at 3 PM"/>
          {live&&<AvatarReader text={manual} verify={passage.verify} onReply={signReply}/>}
          <div className="row"><button disabled={times(reference,manual).length!==2} onClick={()=>{useContext(times(reference,manual));setManual('')}}>Use two times</button>
          {['A','B'].map(id=><button key={id} disabled={!manual.trim()} onClick={()=>setPin(id,reference,manual.trim())}>Pin {id}</button>)}
          <button disabled={!manual.trim()} onClick={()=>{setContext([...context.filter(c=>c.id!=='vocab'),pin('vocab',reference,manual.trim())]);setManual('')}}>Use spelling source</button>
          <button onClick={()=>{setManual('');setReference('Pasted text');useContext([]);setEpoch(n=>n+1)}}>Off</button></div>
          {context.map(e=><p key={e.id}>{e.id} · {e.source} · {e.lock}</p>)}
          </fieldset>
        </details>
      </>:<div className="sectionTitle">
        <div className="editorBrand"><Mark size={25}/>SignFlow</div>
        {!compare&&<button className="toggle" role="switch" aria-checked={used} disabled={!editable||done} onClick={()=>useContext(used?[]:sources(scene))}>Use context<span/></button>}
      </div>}
      {live&&<CameraPanel key={epoch} busy={busy} setBusy={setBusy} help={app?.cameraHelp} replacing={!!piece} review={review} piece={piece} abort={()=>setPiece(undefined)} onText={receive}/>}
      {(!done||review.pending)&&<ReviewPanel review={review} text={text} revision={history.revision} busy={busy||writing||!!piece&&!review.pending}
        live={live} practice={sample&&!compare} onChange={s=>{setCorrected(s);commit(direct(s))}} onResolved={receive}/>}
      {piece&&!review.blocked&&<div className="notice">Replace “{text.slice(piece.a,piece.b)}” with your next take. <button className="link" disabled={busy} onClick={()=>setPiece(undefined)}>Cancel edit</button></div>}
      {app&&!live&&<div className="hint"><p>Local preview · Camera translation is offline. Type or paste text to try insertion.</p>
        {!text&&<button className="link" onClick={()=>{const s=context.some(e=>e.id==='A')?comparison:invitation;setOriginal(s);commit(compose(s,context))}}>Use a scripted example</button>}
      </div>}
      {original&&<div className="transcript">
        <div className="sectionTitle"><div className="eyebrow">{sample?<Hand/>:<Video/>}{sample?'Sample translation':live?'IRIS translation':'Original text'}</div>
          {text!==original&&!choices.length&&<button className="link" disabled={!editable||done} onClick={()=>{setCorrected('');commit(direct(original))}}>Restore</button>}</div>
        <p>“{original}”</p>
      </div>}
      {choices.length>0&&<div className="notice"><b>Which invitation?</b>{choices.map(c=><button disabled={!editable} key={c.id} onClick={()=>useContext(context,c.id)}>{c.source} · {c.lock}</button>)}</div>}
      <div className="draftTitle">
        <strong>Your draft</strong>
        <div className="row">
          <IconButton label="Undo" disabled={!editable||!history.past.length||done} onClick={()=>{history.undo();if(corrected)setCorrected(history.current.text);redraw();setTyping(false)}}><Undo2/></IconButton>
          <IconButton label="Redo" disabled={!editable||!history.future.length||done} onClick={()=>{history.redo();if(corrected)setCorrected(history.current.text);redraw();setTyping(false)}}><Redo2/></IconButton>
          {app&&<IconButton label="Clear draft" onClick={clear} disabled={!editable}><Trash2/></IconButton>}
        </div>
      </div>
      <div className="editbox">
        {!typing&&spans.length?<div className="preview">
          {spans.map((span,i)=><span key={span.id}>{text.slice(spans[i-1]?.end||0,span.start)}<button className="sourced" onClick={()=>inspect(showSource===span.id?'':span.id)}>{text.slice(span.start,span.end)}</button></span>)}
          {text.slice(spans.at(-1)!.end)}
        </div>:<textarea ref={box} rows={3} aria-label="Your draft" placeholder="Review or type your text here…" readOnly={!editable||!!piece||!!choices.length||done}
          value={text} onChange={e=>{if(corrected)setCorrected(e.target.value);history.push(direct(e.target.value));redraw()}} onSelect={e=>select({a:e.currentTarget.selectionStart,b:e.currentTarget.selectionEnd,revision:history.revision})}/>}
        <div className="editTools">
          {!!spans.length&&<button className="link" disabled={!editable} onClick={()=>{setTyping(!typing);requestAnimationFrame(()=>box.current?.focus())}}>{typing?<><Eye/>Sources</>:<><Pencil/>Edit</>}</button>}
          {(!compare&&(sample||live))&&<button className="link" onClick={fix} disabled={!editable||done||!!choices.length||!!piece||!text||!active&&!sample}><RefreshCw/>{active?'Re-sign selection':sample?'Re-sign last sentence':'Re-sign selection'}</button>}
          {app&&!live&&text&&used&&<button className="link" disabled={!editable||done} onClick={()=>{setOriginal(text);commit(compose(text,context))}}>Apply context</button>}
        </div>
      </div>
      {info&&<div className="notice"><Link2/> {info.source} · {info.quote}</div>}
      {diff&&<div className="notice"><del>{diff[0]}</del> <ins>{diff[1]}</ins></div>}
      {!!changed.length&&!spans.length&&!diff&&!done&&<small>Review changes · {changed.join(', ')}</small>}
      {sample&&!compare&&!used&&!done&&!diff&&text===invitation&&<button disabled={!editable} className="suggest" onClick={()=>useContext(sources(scene))}><Link2/>Use the invitation to resolve “the second one”<ArrowRight/></button>}
      {compare&&!done&&<small>{context.length===2?'Inspect either highlighted product before inserting.':'Pin both products to include their details.'}</small>}
      {notice&&<div className="notice" role="status">{notice}</div>}
      <div className="actions">
        <button className="primary" disabled={!editable||done||!text.trim()||!!choices.length||!!piece||!!app&&!destination} onClick={insert}>{done?<Check/>:<ArrowDownLeft/>}{done?'Inserted':app?'Insert at cursor':'Insert into '+label}</button>
        <IconButton label="Copy draft" disabled={!text||!!choices.length||busy||review.blocked||!!piece} onClick={async()=>{try{await navigator.clipboard.writeText(text);notify('Copied to clipboard.')}catch{notify('Clipboard unavailable. Select your draft to copy manually.')}}}><Copy/></IconButton>
      </div>
      {!done&&<WritingTools key={scope+epoch} scope={scope} text={text} sources={context} practice={sample&&!compare}
        disabled={!editable||!!piece||!!choices.length} change={v=>{setCorrected(v);commit(direct(v))}}/>}
      {app&&<small><ShieldCheck/> SignFlow never presses Send.</small>}
    </section>
  </div>
}

