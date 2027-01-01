import {useEffect,useRef,useState,type ReactNode} from 'react'
import {Info,Hand,Plus,X,Video,Check,Pencil,Trash2,RefreshCw,FlaskConical,TriangleAlert} from 'lucide-react'
import {IconButton} from './brand'
import {WindowsSwitch} from './windows-workspace'
import {cameraConstraints} from '../media/camera-choice'
import {issueText,type Issue,type RawFrame,type Template} from '../core/my-signs/template.ts'
import {prepare,recognize,verify,type Recognition} from '../core/my-signs/match.ts'
import {watchGestures,type SignsRequest,type SignsState} from './my-signs-client'
import type {Platform} from './platform'

type Sign=SignsState['signs'][number]
type Stage='opening'|'loading'|'waiting'|'recording'|'error'

// One camera session, opened by an explicit button press. The preview and
// landmark trace stay in this window. Nothing is recorded or sent.
type TestResult={line:string,matched:boolean}
type CameraProps={
  app:Platform,prompt:string,onTake:(take:Template|Issue)=>void,children?:ReactNode,
  page:boolean,busy:boolean,note?:string,results?:TestResult[],hint:string
}
function SignCamera({app,prompt,onTake,children,page,busy,note,results,hint}:CameraProps){
  const cueRef=useRef<HTMLDivElement>(null)
  const video=useRef<HTMLVideoElement>(null)
  const trace=useRef<HTMLCanvasElement>(null)
  const [stage,setStage]=useState<Stage>('opening')
  const [error,setError]=useState('')
  const [attempt,retry]=useState(0)
  const report=useRef(onTake)
  report.current=onTake
  useEffect(()=>{
    let closed=false,stream:MediaStream|undefined,watch:ReturnType<typeof watchGestures>|undefined
    app.setCapturing?.(true)
    function stop(){
      if(closed)return
      closed=true
      watch?.close()
      stream?.getTracks().forEach(track=>track.stop())
      app.setCapturing?.(false)
    }
    const fail=(message:string)=>{
      if(closed)return
      if(page)stop()
      setError(message)
      setStage('error')
    }
    void navigator.mediaDevices.getUserMedia(cameraConstraints({width:{ideal:640},height:{ideal:480}})).then(media=>{
      if(closed)return media.getTracks().forEach(track=>track.stop())
      stream=media
      media.getVideoTracks()[0]?.addEventListener('ended',()=>fail(page?'The camera stopped. Check the connection and try again.':'The camera stopped. Close this step and try again.'))
      if(video.current){video.current.srcObject=media;void video.current.play().catch(()=>{})}
      setStage('loading')
      watch=watchGestures(media,{
        frame:draw,
        recording:active=>{if(!closed)setStage(active?'recording':'waiting')},
        take:result=>{if(!closed)report.current(result)},
        failed:()=>fail('Hand tracking couldn’t start on this computer. Live signing still works without My Signs.')
      })
    }).catch(()=>fail(app.name==='macOS'?
      'SignFlow couldn’t use your camera. Check the connection and allow access in System Settings → Privacy & Security → Camera.':
      'SignFlow couldn’t use your camera. Check that it is connected and allowed in Windows privacy settings.'))
    function draw(frame:RawFrame,aspect:number){
      if(closed)return
      setStage(current=>current==='loading'?'waiting':current)
      const canvas=trace.current,ctx=canvas?.getContext('2d')
      if(!canvas||!ctx)return
      // Fit the full camera frame, including wide cameras, and align its trace.
      if(page&&canvas.width!==Math.round(canvas.height*aspect))canvas.width=Math.round(canvas.height*aspect)
      ctx.clearRect(0,0,canvas.width,canvas.height)
      ctx.fillStyle=getComputedStyle(canvas).color
      // Mirror the trace like the preview.
      for(const hand of frame.hands)for(let i=0;i<42;i+=2){
        ctx.beginPath()
        ctx.arc((1-hand[i])*canvas.width,hand[i+1]*canvas.height,i?3:5,0,6.3)
        ctx.fill()
      }
    }
    return stop
  },[attempt])
  const status=stage==='opening'?'Starting your camera…':stage==='loading'?'Loading hand tracking…':
    stage==='recording'?'Recording your sign… hold still when you finish.':stage==='waiting'?prompt:error
  const waiting=stage==='waiting'&&!busy
  const warning=stage==='error'||(waiting&&!!note)
  const latest=waiting?results?.[0]:undefined
  const cue=busy?'Saving…':waiting?note||latest?.line||prompt:stage==='recording'?'Recording your sign…':status
  const detail=busy||warning?'':latest?'Make another sign to test again.':waiting?hint:
    stage==='recording'?'Hold still when you finish.':'Keep your whole hand in view.'
  const CueIcon=warning?TriangleAlert:latest?.matched?Check:latest?RefreshCw:waiting?Hand:Video
  return <div className="signCamera" data-stage={stage}>
    {page&&<div className="signCue" ref={cueRef} tabIndex={-1} role={warning?'alert':'status'} aria-atomic="true"
      data-tone={warning||latest&&!latest.matched?'retry':stage==='recording'?'recording':latest?'matched':'ready'}>
      <CueIcon aria-hidden="true"/>
      <div><strong>{cue}</strong>{detail&&<span>{detail}</span>}</div>
    </div>}
    <div className="signView">
      <video ref={video} muted playsInline aria-hidden="true"/>
      <canvas ref={trace} width={320} height={240} aria-hidden="true"/>
      {!page&&<span className="signStage">{stage==='recording'?'Recording':stage==='waiting'?'Ready':stage==='error'?'Camera off':'Starting'}</span>}
    </div>
    {!page&&<p role="status" className="signStatus">{stage==='error'&&<TriangleAlert/>}{status}</p>}
    {!page&&note&&<p role="alert" className="notice">{note}</p>}
    {!page&&results&&<ol className="signResults" aria-live="polite" aria-label="Test results">
      {results.map(({line},i)=><li key={results.length-i} data-latest={!i||undefined}>{line}</li>)}</ol>}
    <div className="row">
      {children}
      {page&&stage==='error'&&<button type="button" className="primary" onClick={()=>{
        setStage('opening');retry(n=>n+1);cueRef.current?.focus()
      }}><RefreshCw/>Retry camera</button>}
    </div>
  </div>
}

const describe=(result:Recognition)=>result.kind==='match'?'Matched “'+result.text+'”.':
  result.reason==='ambiguous'?'Not sure. That could be “'+result.closest!.text+'” or “'+result.other!.text+'”, so nothing would be typed.':
  result.reason==='empty'?'You have no saved signs yet.':'No saved sign matched. Nothing would be typed.'

type View={name:'list'}|{name:'meaning',text:string}|{name:'first',text:string,id?:string}|
  {name:'verify',text:string,id?:string,first:Template}|{name:'saved',text:string}|
  {name:'example',sign:Sign}|{name:'test',expect?:Sign}

export function MySigns({app,close,page=false,enroll=false}:{app:Platform,close:()=>void,page?:boolean,enroll?:boolean}){
  const sheet=useRef<HTMLDialogElement>(null)
  const help=useRef<HTMLDialogElement>(null)
  const [state,setState]=useState<SignsState>()
  const [view,show]=useState<View>(enroll?{name:'meaning',text:''}:{name:'list'})
  const [note,notify]=useState('')
  const [busy,setBusy]=useState(false)
  const [editing,edit]=useState<{id:string,text:string}>()
  const [removing,remove]=useState('')
  const [results,setResults]=useState<TestResult[]>([])
  const heading=useRef<HTMLHeadingElement>(null)
  useEffect(()=>{
    // As a page it sits in the window like Flow Dive. Elsewhere it is a sheet.
    if(page&&!enroll)sheet.current?.show()
    else sheet.current?.showModal()
    void send({op:'list'})
  },[])
  // Move focus with each step so the flow can be followed by keyboard.
  useEffect(()=>{
    if(!page){heading.current?.focus();return}
    if(view.name==='meaning')return
    const target=view.name==='list'?sheet.current?.querySelector('h2'):heading.current
    target?.focus({preventScroll:true})
    target?.scrollIntoView({block:'nearest'})
  },[view.name])
  // A confirmation replaces its row. Restore keyboard focus when it is dismissed.
  const previousAction=useRef<{id:string,label:string}>()
  useEffect(()=>{
    if(!page)return
    if(editing||removing){
      previousAction.current=editing?{id:editing.id,label:'Edit text'}:{id:removing,label:'Delete'}
    }else if(previousAction.current&&view.name==='list'){
      const {id,label}=previousAction.current
      const row=document.getElementById('savedSign-'+id)
      const target=row?.querySelector<HTMLButtonElement>('button[aria-label="'+label+'"]')??sheet.current?.querySelector('h2')
      target?.focus()
    }
    if(!editing&&!removing)previousAction.current=undefined
  },[page,editing?.id,removing,view.name])
  // A non-modal desktop page doesn't receive the native dialog cancel event.
  useEffect(()=>{
    if(!page||enroll)return
    function escape(event:KeyboardEvent){
      if(event.key!=='Escape'||event.defaultPrevented||document.querySelector('dialog:modal'))return
      if(view.name==='list'&&!editing&&!removing)return
      event.preventDefault()
      if(!busy)go({name:'list'})
    }
    window.addEventListener('keydown',escape)
    return ()=>window.removeEventListener('keydown',escape)
  },[page,view.name,editing,removing,busy])
  async function send(request:SignsRequest){
    setBusy(true)
    try{
      const answer=await app.mySigns!(request)
      if('error' in answer){notify(answer.error);return false}
      // Every change replaces the list, so a deleted sign is gone from the
      // tester and from verification at once.
      setState(answer)
      return true
    }catch{notify('SignFlow couldn’t update your signs. Try again.');return false}
    finally{setBusy(false)}
  }
  const signs=state?.signs||[]
  const go=(next:View,message='')=>{
    if(enroll&&next.name==='list'){
      // Restore focus and release the camera without waiting for the queued dialog close event.
      sheet.current?.close()
      return close()
    }
    notify(message);setResults([]);edit(undefined);remove('');show(next)
  }
  const taken=(text:string,except?:string)=>signs.some(sign=>sign.id!==except&&sign.text.toLowerCase()===text.trim().replace(/\s+/g,' ').toLowerCase())

  function firstTake(take:Template|Issue){
    if(view.name!=='first')return
    if(typeof take==='string')return notify(issueText[take])
    go({...view,name:'verify',first:take})
  }
  async function verifyTake(take:Template|Issue){
    if(view.name!=='verify'||busy)return
    if(typeof take==='string')return notify(issueText[take])
    const verdict=verify(view.first,take,signs,view.id)
    if(!verdict.ok)return notify(verdict.reason==='conflict'?
      'That looks too much like your sign for “'+verdict.text+'”. Choose a different movement, or delete the other sign first.':
      page?'The two takes didn’t match. Try again or start over.':
      'The two takes didn’t match. Make the same sign again, or start over with a new first take.')
    const examples=[view.first,take]
    if(await send(view.id?{op:'retrain',id:view.id,examples}:{op:'add',text:view.text,examples}))go({name:'saved',text:view.text})
  }
  async function exampleTake(take:Template|Issue){
    if(view.name!=='example'||busy)return
    if(typeof take==='string')return notify(issueText[take])
    const found=recognize(take,prepare(signs))
    if(found.kind!=='match'||found.id!==view.sign.id)return notify(found.kind==='match'?
      'That looked like your sign for “'+found.text+'”. Try again.':
      'That didn’t look like your saved sign. Try again, or use Retrain to replace it.')
    if(await send({op:'example',id:view.sign.id,example:take}))go({name:'list'},'Added an example for “'+view.sign.text+'”.')
  }
  function testTake(take:Template|Issue){
    function record(line:string,matched=false){
      setResults(list=>[{line,matched},...list].slice(0,4))
    }
    if(typeof take==='string')return record(issueText[take])
    const found=recognize(take,prepare(signs))
    const matched=found.kind==='match'&&(view.name!=='test'||!view.expect||found.id===view.expect.id)
    record(page&&found.kind==='match'&&!matched?'Matched “'+found.text+'” instead.':describe(found),matched)
  }

  const cancel=<button type="button" disabled={page&&busy} onClick={()=>go({name:'list'})}>Cancel</button>
  const readOnly=state?.locked||(page&&busy)
  const steps=(n:number,retrain=false)=><p className="signStep">{page&&retrain?'Retrain · ':''}Step {page&&retrain?n-1:n} of {page&&retrain?2:3}</p>
  let body:ReactNode
  if(enroll&&(state?.locked||(!state&&note)))body=<>
    <p role="alert">{note||'Update SignFlow to change signs saved by a newer version.'}</p>
    {cancel}
  </>
  else if(!state)body=<p role="status">{note||'Loading your signs…'}</p>
  else if(view.name==='meaning')body=<form className="signForm" onSubmit={e=>{
    e.preventDefault()
    const text=view.text.trim().replace(/\s+/g,' ')
    if(!text)return notify('Enter the text this sign should type.')
    if(taken(text))return notify('You already have a sign for “'+text+'”. Edit or retrain that one instead.')
    go({name:'first',text})
  }}>
    {steps(1)}<h3 ref={heading} tabIndex={-1}>What should this sign type?</h3>
    <label htmlFor="signMeaning">Text to type</label>
    <input id="signMeaning" autoFocus maxLength={200} value={view.text} placeholder="A name, word or phrase"
      aria-invalid={page&&!!note} aria-describedby={page&&note?'signMeaningError':'signMeaningHelp'} onChange={e=>{notify('');show({name:'meaning',text:e.target.value})}}/>
    <p id="signMeaningHelp">{page?'Next, make the sign twice on camera.':'SignFlow types this exactly, for example a name or “Thank you for your time.”'}</p>
    {note&&<p role="alert" id="signMeaningError" className="notice">{note}</p>}
    <div className="row">{cancel}<button className="primary"><Video/>Record the sign</button></div>
  </form>
  else if(view.name==='first'||view.name==='verify'){
    const again=view.name==='verify'
    const title=page?(again?'Confirm':'Record'):(again?'Make the same sign again for':'Record your sign for')
    body=<>
      {steps(again?3:2,!!view.id)}
      <h3 ref={heading} tabIndex={-1} title={page?view.text:undefined}>{title} “{view.text}”</h3>
      {!page&&<p>{again?'SignFlow compares this new take with your first one before saving.':
        'Make the sign once with your whole hand in view, then hold still. SignFlow compares hand shape and movement, so a sign needs motion.'}</p>}
      <SignCamera app={app} page={page} busy={busy} note={note}
        hint={again?'Hold still at the end to save.':'Keep your hand in view, then hold still.'}
        prompt={again?page?'Repeat the same sign.':'Ready. Make the same sign again.':'Ready. Make your sign.'}
        onTake={again?verifyTake:firstTake}>
        {cancel}
        {again&&<button type="button" disabled={page&&busy} onClick={()=>go({name:'first',text:view.text,id:view.id})}><RefreshCw/>Start over</button>}
      </SignCamera>
      {page&&view.id&&<p className="signHint">Your original sign stays until both takes match.</p>}
    </>
  }else if(view.name==='saved')body=<>
    <h3 ref={heading} tabIndex={-1}><Check/>Sign saved</h3>
    {!page&&<p>Your sign now types:</p>}<p className="signText">{view.text}</p>
    <div className="row"><button type="button" onClick={()=>go({name:'list'})}>Done</button>
      <button className="primary" onClick={()=>go({name:'test',expect:signs.find(sign=>sign.text===view.text)})}><FlaskConical/>Test it now</button></div>
  </>
  else if(view.name==='example')body=<>
    <h3 ref={heading} tabIndex={-1} title={page?view.sign.text:undefined}>Add an example for “{view.sign.text}”</h3>
    {!page&&<p>Make the sign again. More examples help SignFlow accept small differences. The newest three are kept.</p>}
    <SignCamera app={app} page={page} busy={busy} note={note} hint="Repeat your saved movement, then hold still."
      prompt="Ready. Make your sign." onTake={exampleTake}>
      {cancel}
    </SignCamera>
    {page&&<p className="signHint">Only the three newest examples are kept.</p>}
  </>
  else if(view.name==='test')body=<>
    <h3 ref={heading} tabIndex={-1} title={page?view.expect?.text:undefined}>{page&&view.expect?'Test “'+view.expect.text+'”':'Test your signs'}</h3>
    {!page&&<p>{view.expect?'Make your sign for “'+view.expect.text+'”. ':'Make any saved sign. '}Nothing is typed or sent from this test.</p>}
    <SignCamera app={app} page={page} busy={busy} results={results} prompt={page&&view.expect?'Ready. Make your sign.':'Ready. Make a sign.'}
      hint="Nothing is typed or sent from this test." onTake={testTake}>
      <button type="button" onClick={()=>go({name:'list'})}>Done testing</button>
    </SignCamera>
    {page&&results.length>1&&<div className="signHistory"><h4>Previous results</h4>
      <ol className="signResults">{results.slice(1).map(({line},i)=><li key={i}>{line}</li>)}</ol>
    </div>}
  </>
  else if(!signs.length)body=<div className="signEmpty">
    <Hand/>
    <h3 ref={heading} tabIndex={-1}>Make SignFlow understand you.</h3>
    <p>Add your own signs for names, phrases, and words you use every day.</p>
    {note&&<p role="status" className="notice">{note}</p>}
    <button className="primary" disabled={readOnly} onClick={()=>go({name:'meaning',text:''})}><Plus/>Add a sign</button>
  </div>
  else body=<>
    <div className="signTools">
      <button className="primary" disabled={readOnly} onClick={()=>go({name:'meaning',text:''})}><Plus/>Add a sign</button>
      <button disabled={page&&busy} onClick={()=>go({name:'test'})}><FlaskConical/>Test my signs</button>
      {page?<WindowsSwitch label="Use my signs during live signing" value={state.enabled} disabled={busy||state.locked}
        save={async value=>{await send({op:'enable',value})}}/>:
      <label className="autoChoice"><input type="checkbox" checked={state.enabled} disabled={busy||state.locked}
        onChange={e=>void send({op:'enable',value:e.target.checked})}/>Use my signs during live signing</label>}
    </div>
    {note&&(!page||!editing&&!removing)&&<p role="status" className="notice">{note}</p>}
    <h3 ref={heading} tabIndex={-1} className="signCount" aria-label={'Saved signs · '+signs.length}>Saved signs<span>{signs.length}</span></h3>
    <ul className="signList">{signs.map(sign=><li key={sign.id} id={page?'savedSign-'+sign.id:undefined}>
      {editing?.id===sign.id?<form className="signForm" onSubmit={async e=>{
        e.preventDefault()
        if(page&&busy)return
        const text=editing.text.trim().replace(/\s+/g,' ')
        if(!text)return notify('Enter the text this sign should type.')
        if(taken(text,sign.id))return notify('You already have a sign for “'+text+'”.')
        if(await send({op:'rename',id:sign.id,text})){edit(undefined);notify('')}
      }}>
        <label htmlFor={'signText-'+sign.id}>Text for this sign</label>
        <input id={'signText-'+sign.id} autoFocus maxLength={200} value={editing.text} disabled={page&&busy} aria-invalid={page&&!!note} aria-describedby={page&&note?'signEditError':undefined}
          onChange={e=>{if(page)notify('');edit({id:sign.id,text:e.target.value})}}
          onKeyDown={e=>{if(!page&&e.key==='Escape'){e.preventDefault();edit(undefined)}}}/>
        {page&&note&&<p role="alert" id="signEditError" className="notice">{note}</p>}
        <div className="row"><button type="button" disabled={page&&busy} onClick={()=>{if(page)notify('');edit(undefined)}}>Cancel</button><button className="primary" disabled={busy}>Save text</button></div>
      </form>:removing===sign.id?<div key={page?'confirm-delete':undefined} className="signForm" role="group" aria-label={'Delete '+sign.text}>
        {page?<><strong>Delete “{sign.text}”?</strong>
          <p>This permanently removes the sign and {sign.examples.length===1?'its example':sign.examples.length+' examples'}.</p>
          {note&&<p role="alert" className="notice">{note}</p>}</>:
          <p>Delete “{sign.text}” and its {sign.examples.length} examples? This can’t be undone.</p>}
        <div className="row"><button autoFocus disabled={page&&busy} onClick={()=>{if(page)notify('');remove('')}}>Keep</button>
          <button className={page?'signDanger':'primary'} disabled={busy} onClick={async()=>{
            if(await send({op:'delete',id:sign.id})){remove('');notify('Deleted “'+sign.text+'”.')}
          }}><Trash2/>Delete sign</button></div>
      </div>:<>
        <div className="signItem">
          <div><p className="signText">{sign.text}</p>
            <small>{sign.examples.length} {sign.examples.length===1?'example':'examples'}</small></div>
          {/* One plain action. The rarer ones are quiet icons with names. */}
          <div className="signActions" role="group" aria-label={'Actions for '+sign.text}>
            <button disabled={page&&busy} onClick={()=>go({name:'test',expect:sign})}><FlaskConical/>Test</button>
            <IconButton label="Add example" disabled={readOnly} onClick={()=>go({name:'example',sign})}><Plus/></IconButton>
            <IconButton label="Edit text" disabled={readOnly} onClick={()=>{notify('');remove('');edit({id:sign.id,text:sign.text})}}><Pencil/></IconButton>
            <IconButton label="Retrain" disabled={readOnly} onClick={()=>go({name:'first',text:sign.text,id:sign.id})}><RefreshCw/></IconButton>
            <span className="signDelete"><IconButton label="Delete" disabled={readOnly} onClick={()=>{notify('');edit(undefined);remove(sign.id)}}><Trash2/></IconButton></span>
          </div>
        </div>
      </>}
    </li>)}</ul>
    {!!state.skipped&&<p className="notice">{state.skipped===1?'One saved sign':state.skipped+' saved signs'} couldn’t be read and {state.skipped===1?'was':'were'} left out.</p>}
  </>
  // The tour opens only the enrollment flow. Closing it restores the tour
  // button and leaves the normal My Signs page and its saved list separate.
  if(enroll)return <dialog ref={sheet} className="mySigns mySignsPage tourEnrollment"
    data-view={view.name} aria-label="Add a sign" onCancel={e=>{e.preventDefault();if(!busy)go({name:'list'})}}>
    {body}
  </dialog>
  const explanation=<>
    <p>Your signs are matched on this computer by hand shape and movement. The examples are stored only in your SignFlow profile as hand positions. No video is saved, and adding or testing a sign sends nothing anywhere.</p>
    <p>Live signing still sends your camera video to Sign-Speak for ASL translation, including while you make a personal sign. SignFlow then offers your saved text for you to accept.</p>
    <p>My Signs does not learn ASL grammar, facial expressions or signs that have no movement.</p>
  </>
  return <dialog data-view={page?view.name:undefined} ref={sheet} className={page?'mySigns mySignsPage':'settingsSheet mySigns'} aria-labelledby="mySignsTitle" onClose={e=>{if(e.target===sheet.current)close()}}
    onCancel={e=>{if(view.name!=='list'){e.preventDefault();go({name:'list'})}}}>
    <div className="sectionTitle"><h2 id="mySignsTitle" tabIndex={page?-1:undefined}><Hand/>My Signs</h2>
      {page?view.name==='list'&&<button className="link signHelp" onClick={()=>help.current?.showModal()}><Info/>How it works</button>:
        <IconButton label="Close My Signs" onClick={()=>sheet.current?.close()}><X/></IconButton>}</div>
    {body}
    {page?<dialog className="settingsSheet signGuide" ref={help} aria-labelledby="signHelpTitle">
      <div className="sectionTitle"><h2 id="signHelpTitle">How My Signs works</h2>
        <IconButton label="Close help" onClick={()=>help.current?.close()}><X/></IconButton></div>
      <p>Use personal signs for names, words and phrases in Dictation and Flow Dive.</p>
      <p>Adding or testing signs works offline. SignFlow saves your text and hand positions on this computer. No video is saved. SignFlow matches hand shape and movement.</p>
      <p>During live signing, Sign-Speak still receives video for translation. A matching sign can supply the words for your draft or Nova request.</p>
      <p>My Signs doesn’t learn facial expressions, grammar or signs without movement.</p>
    </dialog>:view.name==='list'&&state&&<details className="signPrivacy"><summary>How My Signs works</summary>
      {explanation}
    </details>}
  </dialog>
}
