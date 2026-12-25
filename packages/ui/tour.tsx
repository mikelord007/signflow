import {useEffect,useRef,useState} from 'react'
import {ArrowLeft,ArrowRight,Check,ChevronRight,ClipboardList,Hand,Keyboard,Layers,MessageCircle,Monitor,Smartphone,Video,X} from 'lucide-react'
import {Brand} from './brand'
import {CameraPanel,enabled,hosted} from './camera'
import {ReviewPanel,useReview} from './review'
import {AvatarReader} from './avatar'
import {Lesson} from './lessons'

const seen='signflow:tour:1'
export function firstVisit(){
  if(!window.platform&&!/\/try\/?$/.test(location.protocol==='file:'?location.hash.slice(1):location.pathname))return false
  try{return localStorage.getItem(seen)!=='done'}catch{return true}
}
const steps=['welcome','camera','context','spelling','review','shortcut','finish'] as const
type Page=typeof steps[number]|'form'|'pins'|'preferences'|'phone'|'avatar'|'gap'
const copy:Record<Page,[string,string]>={
  welcome:['Hi, I’m SignFlow.','Sign in ASL and turn your thoughts into English you can edit. Let’s try it together.'],
  camera:enabled?['Sign your first line.','Pick a sign to practice. Wait for “Signing” before you begin, then choose Finish.']:['Find your frame.','Check that your face, hands and upper body fit. This preview stays on your device.'],
  context:['Choose what I see.','Give me one invitation and I can turn “the second one” into the exact time.'],
  spelling:['Check a spelling.','I can spot a likely match in text you choose. You decide whether to correct it.'],
  review:['Catch a change.','One word can reverse a reply. Compare the two readings and choose what you meant.'],
  shortcut:['Write where you work.','Try inserting a draft into this sample reply. Nothing will be sent.'],
  finish:['You’re ready.','Start writing, or pick another tool to try. You can reopen this guide anytime.'],
  form:['One take, several answers.','Pin the order line, check the proposed answers and fill the practice form.'],
  pins:['Bring two tabs together.','Pin one detail from each example. Check the names and prices in your prompt.'],
  preferences:['Say it your way.','Preview a contact preference and include it just this once. Nothing is saved here.'],
  phone:['Sign from your phone.','Pair your own devices. Confirm the same numbers on both screens before you sign.'],
  avatar:['Read a question in ASL.','Preview this passage before sharing it. Generated signing can miss details.'],
  gap:['Add a missing thought.','Choose where to put a new line. Preview it before adding it to this sample.']
}
const extras=[
  ['form','Fill a support form',ClipboardList],['gap','Add a missing thought',MessageCircle],
  ['pins','Compare two tabs',Layers],['preferences','Try a preference',Check],
  ['avatar','Read in ASL',Hand],['phone','Use a phone camera',Smartphone]
] as const
function Greeting(){
  return <div className="tourArt" aria-hidden="true">
    <svg viewBox="0 0 400 200" preserveAspectRatio="none">
      {Array.from({length:12},(_,i)=><path key={i} d={'M-10 '+(54+i*8)+' Q100 '+(5+i*4)+' 205 '+(100+i*4)+' T410 '+(82+i*7)} fill="none" stroke="currentColor"/>)}
    </svg>
    <div className="helloIcon"><Hand/><i/><i/><i/></div>
    <div className="helloText">Hello!<span/></div>
  </div>
}
function InsertExample({shortcut,done,complete}:{shortcut:string,done:boolean,complete:()=>void}){
  return <div className="insertExample">
    <div className="shortcutGuide"><Keyboard/>
      {window.platform?.name==='Windows'?shortcut==='Double Caps Lock'?<div>
        <kbd>Caps Lock</kbd><span className="tapCount">× 2</span>
        <p>Tap twice quickly in a plain text field to open SignFlow. One tap still toggles capitals.</p>
      </div>:<div>{shortcut?<><kbd>{shortcut}</kbd><p>Use this shortcut with the cursor in a plain text field.</p></>:<p>Choose an available shortcut in Settings & privacy.</p>}</div>:
        <p>{window.platform?'Focus a plain text field, open SignFlow from the toolbar and choose Target field.':'The web demo writes only to its practice fields. Use the Windows app or Chrome extension to write in other apps.'}</p>}
    </div>
    <div className="exampleReply">
      <small>Practice draft</small><b>Thursday works for me.</b>
      <label>Reply<textarea readOnly rows={2} value={done?'Thursday works for me.':''} placeholder="Your text will appear here"/></label>
      <button className="primary" disabled={done} onClick={complete}>{done?<><Check/>Inserted once</>:'Insert sample'}</button>
    </div>
  </div>
}
const practiceSigns=[
  ['Hello','Raise an open hand near your shoulder and give a small, natural side-to-side wave.'],
  ['Yes','Make a loose fist, thumb across your fingers. Bend your wrist so the fist nods like a head saying yes.'],
  ['Thank you','Hold a flat hand with fingertips near your lips. Move it forward and slightly down toward the person you’re thanking.']
] as const
function PracticeSigns(){
  const [index,select]=useState(0)
  return <div className="practiceSigns">
    <div className="row" role="group" aria-label="Practice an ASL sign">
      {practiceSigns.map(([name],i)=><button key={name} aria-pressed={i===index} onClick={()=>select(i)}>{name}</button>)}
    </div>
    <p aria-live="polite">{practiceSigns[index][1]}</p>
  </div>
}
function LiveLesson({phone,result,accept}:{phone:boolean,result:string,accept:(s:string)=>void}){
  const review=useReview()
  const [busy,setBusy]=useState(false)
  return <>
    {!enabled&&<div className="tourHint"><Video/><div><b>Live translation is off</b>
      <p>{window.platform?.name==='Windows'?'Open a configured SignFlow Live session to translate with your webcam.':'Live ASL translation needs a connected SignFlow build.'} You can try the next lesson without a camera.</p>
    </div></div>}
    {!phone&&!busy&&!result&&!review.pending&&<PracticeSigns/>}
    <CameraPanel tour={phone?'phone':'camera'} busy={busy} setBusy={setBusy} replacing={false} abort={()=>{}}
      help={window.platform?.cameraHelp} review={review} onText={accept}/>
    {result&&!busy&&!review.pending&&<div className="tourResult"><b><Check/> Your translation</b><p>{result}</p></div>}
    {(review.pending||result||review.repair)&&<ReviewPanel review={review} text={result} busy={busy} practice={false}
      live={enabled} onChange={accept} onResolved={accept}/>}
  </>
}
function GapLesson({complete}:{complete:()=>void}){
  const review=useReview()
  const start='Thanks for inviting me. See you soon.'
  const [text,set]=useState(start)
  return <div className="exampleReply"><small>Practice draft</small><p>{text}</p>
    <ReviewPanel review={review} text={text} busy={false} practice={false} live={false}
      onChange={s=>{set(s);complete()}} onResolved={set}/>
    {text!==start&&<button onClick={()=>set(start)}>Undo</button>}
  </div>
}

export function Tour({close,shortcut,acceptDraft}:{close:()=>void,shortcut:string,acceptDraft?:(text:string)=>boolean}){
  const dialog=useRef<HTMLDialogElement>(null)
  const heading=useRef<HTMLHeadingElement>(null)
  const [page,show]=useState<Page>('welcome')
  const [done,check]=useState(false)
  const [result,setResult]=useState('')
  const [note,tell]=useState('')
  const index=steps.findIndex(s=>s===page)
  const extra=index<0
  const welcome=page==='welcome',finish=page==='finish'
  const [title,intro]=copy[page]
  function go(to:Page){check(false);tell('');show(to)}
  function exit(){
    try{localStorage.setItem(seen,'done')}catch{}
    close()
  }
  function useDraft(){
    if(acceptDraft?.(result))exit()
    else tell('Your editor already has work in progress. Finish that draft before using a new take.')
  }
  useEffect(()=>{
    const el=dialog.current!
    el.showModal()
    return ()=>el.close()
  },[])
  useEffect(()=>{
    heading.current?.focus({preventScroll:true})
    const el=dialog.current?.querySelector('.tourBody')
    if(el)el.scrollTop=0
  },[page])
  const complete=()=>check(true)
  return <dialog ref={dialog} className="tour" aria-labelledby="tourTitle" onCancel={e=>{e.preventDefault();exit()}}>
    <div className="tourTop">
      <Brand/>
      <button className="link tourExit" onClick={exit}>{finish?'Close':'Skip tour'}<X/></button>
    </div>
    <div className="tourBody">
      <div key={page} className={'tourStep '+page}>
        {welcome?<Greeting/>:finish?<div className="finishMark"><Check/></div>:extra?
          <button className="link" onClick={()=>go('finish')}><ArrowLeft/>All tools</button>:
          <div className="tourProgress">
            <div aria-hidden="true">{steps.slice(1,-1).map((s,i)=><i className={i<index?'lit':''} key={s}/>)}</div>
            <span>Step {index} of {steps.length-2}</span>
          </div>}
        <h2 ref={heading} id="tourTitle" tabIndex={-1}>{title}</h2>
        <p className="tourIntro">{intro}</p>
        {welcome&&<div className="tourPreview">
          <div><Video/>Try your camera</div><div><Monitor/>Use selected context</div><div><Check/>Review your words</div>
        </div>}
        {(page==='camera'||page==='phone')&&<LiveLesson phone={page==='phone'} result={result} accept={s=>{setResult(s);check(true)}}/>}
        {(page==='context'||page==='review'||page==='spelling'||page==='form'||page==='pins'||page==='preferences')&&<Lesson kind={page} onComplete={complete}/>}
        {page==='context'&&<p className="tourTip">{window.platform?.name==='Chrome'?'In the editor, select a passage on a page and choose Context → Preview selection.':window.platform?'In the editor, paste an invitation under Context and choose Use two times.':'Try changing Maya’s times in the practice inbox. You control when context is on.'}</p>}
        {page==='spelling'&&<p className="tourTip">Open Spellings & preferences to save a correction for just the current site or app.</p>}
        {page==='review'&&<p className="tourTip">In a live take, you can also edit or re-sign just the sentence that changed.</p>}
        {page==='shortcut'&&<InsertExample shortcut={shortcut} done={done} complete={complete}/>}
        {page==='gap'&&<GapLesson complete={complete}/>}
        {page==='avatar'&&<div className="exampleReply"><small>Sample question</small><p>Which time works for you?</p>
          <AvatarReader text="Which time works for you?" onReply={()=>go('camera')}/></div>}
        {finish&&<>
          {result&&<div className="exampleReply"><small>Your take · this tour only</small><p>{result}</p>
            {acceptDraft&&<button onClick={useDraft}>Use in editor</button>}
            {note&&<p role="status">{note}</p>}
          </div>}
          <div className="tourExtras">{extras.map(([key,label,Icon])=>!hosted&&(key==='phone'||key==='avatar')?null:
            <button key={key} onClick={()=>go(key)}><Icon/>{label}<ChevronRight/></button>)}</div>
        </>}
      </div>
    </div>
    <div className="tourFoot">
      {welcome?<small>Camera access is optional.</small>:<button className="link" onClick={()=>go(extra?'finish':steps[index-1])}><ArrowLeft/>Back</button>}
      <button className={welcome||finish||done||extra?'primary':'skipStep'} onClick={()=>finish?exit():go(extra?'finish':steps[index+1])}>
        {welcome?'Let’s start':finish?'Open editor':extra?'All tools':done?'Continue':'Skip step'}<ArrowRight/>
      </button>
    </div>
  </dialog>
}
