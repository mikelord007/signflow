import {Nova} from './pip'
import {WelcomeArt} from './sign-status'
import {useEffect,useRef,useState} from 'react'
import {ArrowLeft,ArrowRight,Check,ChevronRight,ClipboardList,Hand,Layers,MessageCircle,Monitor,Smartphone,Video,X} from 'lucide-react'
import {Brand} from './brand'
import {CameraPanel,enabled,hosted} from './camera'
import {ReviewPanel,useReview} from './review'
import {AvatarReader} from './avatar'
import {Lesson} from './lessons'
import {MacAccess} from './mac-permissions'
import {diveShortcut,formatShortcut,recoveryShortcut,signingShortcut} from './platform'

const seen='signflow:tour:1'
export function firstVisit(){
  if(!window.platform&&!/\/try\/?$/.test(location.protocol==='file:'?location.hash.slice(1):location.pathname))return false
  try{return localStorage.getItem(seen)!=='done'}catch{return true}
}
const permissions=window.platform?.macPermissions
const steps=['welcome',...(window.platform?.diveStart?['nova'] as const:[]),...(permissions?['permissions'] as const:[]),'camera','context','spelling','review','shortcut','finish'] as const
type Page=typeof steps[number]|'form'|'pins'|'preferences'|'phone'|'avatar'|'gap'
const copy:Record<Page,[string,string]>={
  welcome:['Hi, I’m SignFlow.','Sign in ASL. I’ll turn it into English you can edit and use in a reply.'],
  nova:['Meet Nova','Sign a command in Flow Dive and Nova can do things for you on your computer.'],
  permissions:['Set up your Mac.','Choose which features to use. You can change these permissions later in Settings & privacy.'],
  camera:enabled?['Try a sign.','Choose Start signing. When “Signing” appears, try a sign below and choose Finish.']:['Try your camera.','Practice a sign in the preview. Your video stays on this device.'],
  context:['Which time works?','Try sharing Maya’s invitation to see what “the second one” means.'],
  spelling:['Check a name.','Compare the name in this email with the one in your draft. Which spelling fits?'],
  review:['One word changed.','The translation changed from “can’t” to “can”. Which one did you mean?'],
  shortcut:window.platform?['Try the signing bar.','The bar appears at the bottom of your screen. Try it here without a camera.']:['Insert a reply.','Try adding a draft to the sample field. Nothing will be sent.'],
  finish:['You’re ready.','Open the editor or explore another tool.'],
  form:['Fill a form.','Pin the order number, then check the answers before filling the sample fields.'],
  pins:['Compare two tabs.','Pin both products to include their names and prices in a question.'],
  preferences:['Ask for email.','Preview a request to reply by email. Add it to this message only.'],
  phone:['Sign from your phone.','Check that both screens show the same numbers before you sign.'],
  avatar:['Read a question in ASL.','Check the text before sharing it. Generated signing can miss details.'],
  gap:['Add a thought.','Pick a spot in the reply and preview a new line.']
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
function PracticeBar({done,complete}:{done:boolean,complete:()=>void}){
  const [canceled,cancel]=useState(false)
  const action=useRef<HTMLButtonElement>(null)
  function toggle(){
    cancel(!canceled)
    requestAnimationFrame(()=>{
      // A keyboard user may have moved on to Insert while the frame queued.
      if(document.activeElement===document.body)action.current?.focus()
    })
  }
  if(canceled)return <div className="practiceCancel">
    <span role="status">Canceled. Your reply is empty.</span>
    <button ref={action} onClick={toggle}>Try again</button>
  </div>
  if(done)return <div className="practiceSuccess" role="status"><Check/>Inserted once. Nothing sent.</div>
  return <div className="practiceBar">
    <div className="practicePill" role="group" aria-label="Practice signing bar">
      <button aria-label="Cancel sample" title="Cancel sample" ref={action} onClick={toggle}><X/></button>
      <span aria-hidden="true"><Hand/>Sign now</span>
      <button aria-label="Insert sample" title="Insert sample" onClick={complete}><Check/></button>
    </div>
    <div aria-hidden="true"><span>Cancel</span><span>Insert</span></div>
  </div>
}
function InsertExample({shortcut,done,complete}:{shortcut:string,done:boolean,complete:()=>void}){
  const app=window.platform
  const [recover,setRecover]=useState(recoveryShortcut(app?.name))
  useEffect(()=>{void app?.actionKeys?.().then(keys=>setRecover(formatShortcut(keys.recover))).catch(()=>{})},[app])
  return <div className="insertExample">
    {app&&<p className="shortcutGuide">{shortcut?
      <>{shortcut==='Double Caps Lock'?<>Double-tap <kbd>Caps Lock</kbd> or press <kbd>{signingShortcut(app.name)}</kbd></>:<>Press <kbd>{shortcut}</kbd></>}.</>:
      'Choose a shortcut in Settings & privacy.'}</p>}
    <div className="exampleReply">
      <small>Practice draft</small><b>Thursday works for me.</b>
      <label>Reply<textarea readOnly rows={1} value={done?'Thursday works for me.':''} placeholder="Your text will appear here"/></label>
      {app?<PracticeBar done={done} complete={complete}/>:
        <button className="primary" disabled={done} onClick={complete}>{done?<><Check/>Inserted once</>:'Insert sample'}</button>}
    </div>
    <p className="tourTip">{app?
      <>When connected, the shortcut starts your camera immediately unless you turn it off in <b>Settings &amp; privacy</b>. Wait for “Sign now” before signing. Repeat the shortcut or choose ✓ to finish and insert. Cancel with × or Escape. If a draft stays open, click a text box and press <kbd>{recover}</kbd>.</>:
      'To write in your own apps, use SignFlow for Windows.'}</p>
  </div>
}
const practiceSigns=[
  ['Hello','Raise an open hand near your shoulder and wave gently from side to side.'],
  ['Yes','Make a loose fist. Bend your wrist so your fist nods like a head saying yes.'],
  ['Thank you','Hold a flat hand with fingertips near your lips. Move it forward and slightly down.']
] as const
function MeetNova(){
  const app=window.platform!
  const [shortcut,setShortcut]=useState('')
  const [off,setOff]=useState(!app.localLive)
  useEffect(()=>{
    void Promise.all([app.diveKey?.(),app.actionKeys?.(),app.autoSign?.()]).then(([available,keys,automatic])=>{
      if(available)setShortcut(diveShortcut(app.name,keys))
      if(automatic===false)setOff(true)
    }).catch(()=>{})
  },[app])
  return <>
    <div className="novaIntro">
      <Nova/>
      <div><strong>“Open Calculator.”</strong><span>Nova opens the app for you.</span></div>
    </div>
    <p className="novaStart">{off?'Flow Dive needs live signing and camera shortcuts. Check Settings & privacy to turn them on.':
      <>Click Nova{shortcut&&<> or press <kbd>{shortcut}</kbd></>} to start. Wait for <b>Sign now</b>, sign your request, then pause. Nova starts automatically.</>}</p>
    <div className="novaExamples">
      <p><b>“Circle the Settings button.”</b> Nova shows you where to look.</p>
      <p><b>“Find ASL lessons on YouTube.”</b> Review the search before Nova opens it.</p>
    </div>
    <p className="tourTip">Sign-Speak translates video. For screen tasks, Nova shares the active display with OpenAI through Cloudflare. Press Esc to cancel.</p>
  </>
}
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
  const output=useRef<HTMLDivElement>(null)
  useEffect(()=>{output.current?.scrollIntoView({block:'nearest'})},[result,busy])
  return <>
    {!enabled&&<p className="tourHint">Live translation is unavailable here. You can skip the camera and practice with sample replies.</p>}
    {!phone&&!busy&&!result&&!review.pending&&<PracticeSigns/>}
    {result&&!busy&&!review.pending&&<div ref={output} role="status" className="tourResult"><b><Check/> Your translation</b><p>{result}</p></div>}
    <CameraPanel tour={phone?'phone':'camera'} busy={busy} setBusy={setBusy} replacing={false} abort={()=>{}}
      review={review} onText={accept}/>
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
  const macPreview=welcome&&window.platform?.name==='macOS'
  const [title,intro]=copy[page]
  function go(to:Page){check(false);tell('');show(to)}
  function exit(){
    try{localStorage.setItem(seen,'done')}catch{}
    close()
  }
  function useDraft(){
    if(acceptDraft?.(result))exit()
    else tell('Finish your current draft before using this translation.')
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
  return <dialog ref={dialog} className="tour" aria-labelledby="tourTitle" aria-describedby={macPreview?'macPreview':undefined} onCancel={e=>{e.preventDefault();exit()}}>
    <div className="tourTop">
      <Brand/>
      <button className="link tourExit" onClick={exit}>{finish?'Close':'Skip tour'}<X/></button>
    </div>
    <div className="tourBody">
      <div key={page} className={'tourStep '+page}>
        {macPreview&&<p id="macPreview" className="macPreview">
          <strong>Mac preview</strong> We’ve tested SignFlow extensively on Windows. The Mac app is still a work in progress, so you may encounter bugs.
        </p>}
        {welcome?window.platform?<WelcomeArt/>:<Greeting/>:finish?<div className="finishMark"><Check/></div>:!extra&&
          <div className="tourProgress">
            <div aria-hidden="true">{steps.slice(1,-1).map((s,i)=><i className={i<index?'lit':''} key={s}/>)}</div>
            <span>Step {index} of {steps.length-2}</span>
          </div>}
        <h2 ref={heading} id="tourTitle" tabIndex={-1}>{welcome&&window.platform?'Sign in ASL.':title}</h2>
        <p className="tourIntro">{welcome&&window.platform?'Turn signing into an English draft. Review the words, then insert them where you work.':intro}</p>
        {welcome&&window.platform&&<div className="sfWelcome">
          <div><Video/><span><b>{enabled?'Live signing':'Practice mode'} · Camera off</b>Try a local camera preview in the tour.</span></div>
          {enabled&&<div><Hand/><span><b>Sign in another app</b>{shortcut==='Double Caps Lock'?'Double-tap Caps Lock':shortcut?'Press '+shortcut:'Set a shortcut in Settings'}. Wait for “Sign now”.</span></div>}
        </div>}
        {welcome&&!window.platform&&<div className="tourPreview">
          <div><Video/>Try a sign</div><div><Monitor/>Answer an invitation</div><div><Check/>Check your reply</div>
        </div>}
        {welcome&&window.platform&&<p className="tourTip">
          {enabled?<>No sign-in or access code needed. Live signing sends camera video to Sign-Speak for translation and possible training. Your microphone stays off. Disable camera shortcuts in <b>Settings &amp; privacy</b>.</>:
            <>You’re in practice mode. Camera previews stay on this device. You can try sample replies without using your camera.</>}
        </p>}
        {page==='nova'&&<MeetNova/>}
        {page==='permissions'&&permissions&&<MacAccess permissions={permissions}/>}
        {(page==='camera'||page==='phone')&&<LiveLesson phone={page==='phone'} result={result} accept={s=>{setResult(s);check(true)}}/>}
        {(page==='context'||page==='review'||page==='spelling'||page==='form'||page==='pins'||page==='preferences')&&<Lesson kind={page} onComplete={complete}/>}
        {page==='context'&&<p className="tourTip">{window.platform?'In the editor, open References and paste the invitation. Check the excerpt before sharing.':'You choose which messages SignFlow can use.'}</p>}
        {page==='spelling'&&<p className="tourTip">Save a spelling for this site or app in Spellings & preferences.</p>}
        {page==='review'&&<p className="tourTip">You can also edit or re-sign just one sentence.</p>}
        {page==='shortcut'&&<InsertExample shortcut={shortcut} done={done} complete={complete}/>}
        {page==='gap'&&<GapLesson complete={complete}/>}
        {page==='avatar'&&<div className="exampleReply"><small>Sample question</small><p>Which time works for you?</p>
          <AvatarReader text="Which time works for you?" onReply={()=>go('camera')}/></div>}
        {finish&&<>
          {result&&<div className="exampleReply"><small>Your translation</small><p>{result}</p>
            {acceptDraft&&<button onClick={useDraft}>Use in editor</button>}
            {note&&<p role="status">{note}</p>}
          </div>}
          <div className="tourExtras">{extras.map(([key,label,Icon])=>!hosted&&(key==='phone'||key==='avatar')?null:
            <button key={key} onClick={()=>go(key)}><Icon/>{label}<ChevronRight/></button>)}</div>
        </>}
      </div>
    </div>
    <div className="tourFoot">
      {welcome?<small>Camera optional</small>:<button className="link" onClick={()=>go(extra?'finish':steps[index-1])}><ArrowLeft/>{extra?'All tools':'Back'}</button>}
      {!extra&&<button className={welcome||finish||page==='permissions'||page==='nova'||done?'primary':'skipStep'} onClick={()=>finish?exit():go(steps[index+1])}>
        {welcome?'Let’s start':finish?'Open editor':page==='permissions'||page==='nova'||done?'Continue':'Skip step'}<ArrowRight/>
      </button>}
    </div>
  </dialog>
}
