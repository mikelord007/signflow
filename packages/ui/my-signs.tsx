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
function SignCamera({app,prompt,onTake,children}:{app:Platform,prompt:string,onTake:(take:Template|Issue)=>void,children?:ReactNode}){
  const video=useRef<HTMLVideoElement>(null)
  const trace=useRef<HTMLCanvasElement>(null)
  const [stage,setStage]=useState<Stage>('opening')
  const [error,setError]=useState('')
  const report=useRef(onTake)
  report.current=onTake
  useEffect(()=>{
    let closed=false,stream:MediaStream|undefined,watch:ReturnType<typeof watchGestures>|undefined
    app.setCapturing?.(true)
    const fail=(message:string)=>{if(!closed){setError(message);setStage('error')}}
    void navigator.mediaDevices.getUserMedia(cameraConstraints({width:{ideal:640},height:{ideal:480}})).then(media=>{
      if(closed)return media.getTracks().forEach(track=>track.stop())
      stream=media
      media.getVideoTracks()[0]?.addEventListener('ended',()=>fail('The camera stopped. Close this step and try again.'))
      if(video.current){video.current.srcObject=media;void video.current.play().catch(()=>{})}
      setStage('loading')
      watch=watchGestures(media,{
        frame:draw,
        recording:active=>{if(!closed)setStage(active?'recording':'waiting')},
        take:result=>{if(!closed)report.current(result)},
        failed:()=>fail('Hand tracking couldn’t start on this computer. Live signing still works without My Signs.')
      })
    }).catch(()=>fail('SignFlow couldn’t use your camera. Check that it is connected and allowed in Windows privacy settings.'))
    function draw(frame:RawFrame){
      if(closed)return
      setStage(current=>current==='loading'?'waiting':current)
      const canvas=trace.current,ctx=canvas?.getContext('2d')
      if(!canvas||!ctx)return
      ctx.clearRect(0,0,canvas.width,canvas.height)
      ctx.fillStyle=getComputedStyle(canvas).color
      // Mirror the trace like the preview.
      for(const hand of frame.hands)for(let i=0;i<42;i+=2){
        ctx.beginPath()
        ctx.arc((1-hand[i])*canvas.width,hand[i+1]*canvas.height,i?3:5,0,6.3)
        ctx.fill()
      }
    }
    return ()=>{
      closed=true
      watch?.close()
      stream?.getTracks().forEach(track=>track.stop())
      app.setCapturing?.(false)
    }
  },[])
  const status=stage==='opening'?'Starting your camera…':stage==='loading'?'Loading hand tracking…':
    stage==='recording'?'Recording your sign… hold still when you finish.':stage==='waiting'?prompt:error
  return <div className="signCamera" data-stage={stage}>
    <div className="signView">
      <video ref={video} muted playsInline aria-hidden="true"/>
      <canvas ref={trace} width={320} height={240} aria-hidden="true"/>
      <span className="signStage">{stage==='recording'?'Recording':stage==='waiting'?'Ready':stage==='error'?'Camera off':'Starting'}</span>
    </div>
    <p role="status" className="signStatus">{stage==='error'&&<TriangleAlert/>}{status}</p>
    {children}
  </div>
}

const describe=(result:Recognition)=>result.kind==='match'?'Matched “'+result.text+'”.':
  result.reason==='ambiguous'?'Not sure. That could be “'+result.closest!.text+'” or “'+result.other!.text+'”, so nothing would be typed.':
  result.reason==='empty'?'You have no saved signs yet.':'No saved sign matched. Nothing would be typed.'

type View={name:'list'}|{name:'meaning',text:string}|{name:'first',text:string,id?:string}|
  {name:'verify',text:string,id?:string,first:Template}|{name:'saved',text:string}|
  {name:'example',sign:Sign}|{name:'test',expect?:Sign}

export function MySigns({app,close,page=false}:{app:Platform,close:()=>void,page?:boolean}){
  const sheet=useRef<HTMLDialogElement>(null)
  const help=useRef<HTMLDialogElement>(null)
  const [state,setState]=useState<SignsState>()
  const [view,show]=useState<View>({name:'list'})
  const [note,notify]=useState('')
  const [busy,setBusy]=useState(false)
  const [editing,edit]=useState<{id:string,text:string}>()
  const [removing,remove]=useState('')
  const [results,setResults]=useState<string[]>([])
  const heading=useRef<HTMLHeadingElement>(null)
  useEffect(()=>{
    // As a page it sits in the window like Flow Dive. Elsewhere it is a sheet.
    if(page)sheet.current?.show()
    else sheet.current?.showModal()
    void send({op:'list'})
  },[])
  // Move focus with each step so the flow can be followed by keyboard.
  useEffect(()=>{heading.current?.focus()},[view.name])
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
  const go=(next:View,message='')=>{notify(message);setResults([]);edit(undefined);remove('');show(next)}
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
    const line=typeof take==='string'?issueText[take]:describe(recognize(take,prepare(signs)))
    setResults(list=>[line,...list].slice(0,4))
  }

  const cancel=<button type="button" onClick={()=>go({name:'list'})}>Cancel</button>
  const steps=(n:number)=><p className="signStep">Step {n} of 3</p>
  let body:ReactNode
  if(!state)body=<p role="status">{note||'Loading your signs…'}</p>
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
      aria-describedby="signMeaningHelp" onChange={e=>{notify('');show({name:'meaning',text:e.target.value})}}/>
    <p id="signMeaningHelp">SignFlow types this exactly, for example a name or “Thank you for your time.”</p>
    {note&&<p role="alert" className="notice">{note}</p>}
    <div className="row">{cancel}<button className="primary"><Video/>Record the sign</button></div>
  </form>
  else if(view.name==='first'||view.name==='verify'){
    const again=view.name==='verify'
    body=<>
      {steps(again?3:2)}<h3 ref={heading} tabIndex={-1}>{again?'Make the same sign again':'Record your sign'} for “{view.text}”</h3>
      <p>{again?'SignFlow compares this new take with your first one before saving.':
        'Make the sign once with your whole hand in view, then hold still. SignFlow compares hand shape and movement, so a sign needs motion.'}</p>
      <SignCamera app={app} prompt={again?'Ready. Make the same sign again.':'Ready. Make your sign.'}
        onTake={again?verifyTake:firstTake}>
        {note&&<p role="alert" className="notice">{note}</p>}
        <div className="row">{cancel}
          {again&&<button type="button" onClick={()=>go({name:'first',text:view.text,id:view.id})}><RefreshCw/>Start over</button>}</div>
      </SignCamera>
    </>
  }else if(view.name==='saved')body=<>
    <h3 ref={heading} tabIndex={-1}><Check/>Sign saved</h3>
    <p>Your sign now types:</p><p className="signText">{view.text}</p>
    <div className="row"><button type="button" onClick={()=>go({name:'list'})}>Done</button>
      <button className="primary" onClick={()=>go({name:'test',expect:signs.find(sign=>sign.text===view.text)})}><FlaskConical/>Test it now</button></div>
  </>
  else if(view.name==='example')body=<>
    <h3 ref={heading} tabIndex={-1}>Add an example for “{view.sign.text}”</h3>
    <p>Make the sign again. More examples help SignFlow accept small differences. The newest three are kept.</p>
    <SignCamera app={app} prompt="Ready. Make your sign." onTake={exampleTake}>
      {note&&<p role="alert" className="notice">{note}</p>}
      <div className="row">{cancel}</div>
    </SignCamera>
  </>
  else if(view.name==='test')body=<>
    <h3 ref={heading} tabIndex={-1}>Test your signs</h3>
    <p>{view.expect?'Make your sign for “'+view.expect.text+'”. ':'Make any saved sign. '}Nothing is typed or sent from this test.</p>
    <SignCamera app={app} prompt="Ready. Make a sign." onTake={testTake}>
      <ol className="signResults" aria-live="polite" aria-label="Test results">
        {results.map((line,i)=><li key={results.length-i} data-latest={!i||undefined}>{line}</li>)}</ol>
      <div className="row"><button type="button" onClick={()=>go({name:'list'})}>Done testing</button></div>
    </SignCamera>
  </>
  else if(!signs.length)body=<div className="signEmpty">
    <Hand/>
    <h3 ref={heading} tabIndex={-1}>Make SignFlow understand you.</h3>
    <p>Add your own signs for names, phrases, and words you use every day.</p>
    {note&&<p role="status" className="notice">{note}</p>}
    <button className="primary" disabled={state.locked} onClick={()=>go({name:'meaning',text:''})}><Plus/>Add a sign</button>
  </div>
  else body=<>
    <div className="signTools">
      <button className="primary" disabled={state.locked} onClick={()=>go({name:'meaning',text:''})}><Plus/>Add a sign</button>
      <button onClick={()=>go({name:'test'})}><FlaskConical/>Test my signs</button>
      {page?<WindowsSwitch label="Use my signs during live signing" value={state.enabled} disabled={busy||state.locked}
        save={async value=>{await send({op:'enable',value})}}/>:
      <label className="autoChoice"><input type="checkbox" checked={state.enabled} disabled={busy||state.locked}
        onChange={e=>void send({op:'enable',value:e.target.checked})}/>Use my signs during live signing</label>}
    </div>
    {note&&<p role="status" className="notice">{note}</p>}
    <h3 ref={heading} tabIndex={-1} className="signCount" aria-label={'Saved signs · '+signs.length}>Saved signs<span>{signs.length}</span></h3>
    <ul className="signList">{signs.map(sign=><li key={sign.id}>
      {editing?.id===sign.id?<form className="signForm" onSubmit={async e=>{
        e.preventDefault()
        const text=editing.text.trim().replace(/\s+/g,' ')
        if(!text)return notify('Enter the text this sign should type.')
        if(taken(text,sign.id))return notify('You already have a sign for “'+text+'”.')
        if(await send({op:'rename',id:sign.id,text})){edit(undefined);notify('')}
      }}>
        <label htmlFor={'signText-'+sign.id}>Text for this sign</label>
        <input id={'signText-'+sign.id} autoFocus maxLength={200} value={editing.text} onChange={e=>edit({id:sign.id,text:e.target.value})}
          onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();edit(undefined)}}}/>
        <div className="row"><button type="button" onClick={()=>edit(undefined)}>Cancel</button><button className="primary" disabled={busy}>Save text</button></div>
      </form>:removing===sign.id?<div className="signForm" role="group" aria-label={'Delete '+sign.text}>
        <p>Delete “{sign.text}” and its {sign.examples.length} examples? This can’t be undone.</p>
        <div className="row"><button autoFocus onClick={()=>remove('')}>Keep</button>
          <button className="primary" disabled={busy} onClick={async()=>{
            if(await send({op:'delete',id:sign.id})){remove('');notify('Deleted “'+sign.text+'”.')}
          }}><Trash2/>Delete sign</button></div>
      </div>:<>
        <div className="signItem">
          <div><p className="signText">{sign.text}</p>
            <small>{sign.examples.length} {sign.examples.length===1?'example':'examples'}</small></div>
          {/* One plain action. The rarer ones are quiet icons with names. */}
          <div className="signActions" role="group" aria-label={'Actions for '+sign.text}>
            <button onClick={()=>go({name:'test',expect:sign})}><FlaskConical/>Test</button>
            <IconButton label="Add example" disabled={state.locked} onClick={()=>go({name:'example',sign})}><Plus/></IconButton>
            <IconButton label="Edit text" disabled={state.locked} onClick={()=>{notify('');remove('');edit({id:sign.id,text:sign.text})}}><Pencil/></IconButton>
            <IconButton label="Retrain" disabled={state.locked} onClick={()=>go({name:'first',text:sign.text,id:sign.id})}><RefreshCw/></IconButton>
            <span className="signDelete"><IconButton label="Delete" disabled={state.locked} onClick={()=>{notify('');edit(undefined);remove(sign.id)}}><Trash2/></IconButton></span>
          </div>
        </div>
      </>}
    </li>)}</ul>
    {!!state.skipped&&<p className="notice">{state.skipped===1?'One saved sign':state.skipped+' saved signs'} couldn’t be read and {state.skipped===1?'was':'were'} left out.</p>}
  </>
  const explanation=<>
    <p>Your signs are matched on this computer by hand shape and movement. The examples are stored only in your Windows profile as hand positions. No video is saved, and adding or testing a sign sends nothing anywhere.</p>
    <p>Live signing still sends your camera video to Sign-Speak for ASL translation, including while you make a personal sign. SignFlow then offers your saved text for you to accept.</p>
    <p>My Signs does not learn ASL grammar, facial expressions or signs that have no movement.</p>
  </>
  return <dialog ref={sheet} className={page?'mySigns mySignsPage':'settingsSheet mySigns'} aria-labelledby="mySignsTitle" onClose={e=>{if(e.target===sheet.current)close()}}
    onCancel={e=>{if(view.name!=='list'){e.preventDefault();go({name:'list'})}}}>
    <div className="sectionTitle"><h2 id="mySignsTitle"><Hand/>My Signs</h2>
      {page?view.name==='list'&&<button className="link signHelp" onClick={()=>help.current?.showModal()}><Info/>How it works</button>:
        <IconButton label="Close My Signs" onClick={()=>sheet.current?.close()}><X/></IconButton>}</div>
    {body}
    {page?<dialog className="settingsSheet signGuide" ref={help} aria-labelledby="signHelpTitle">
      <div className="sectionTitle"><h2 id="signHelpTitle">How My Signs works</h2>
        <IconButton label="Close help" onClick={()=>help.current?.close()}><X/></IconButton></div>
      <p>Use personal signs for names, words and phrases in Dictation and Flow Dive.</p>
      <p>Adding or testing signs works offline. Only hand positions are saved in your Windows profile. SignFlow matches hand shape and movement.</p>
      <p>During live signing, Sign-Speak still receives video for translation. A matching sign can supply the words for your draft or Nova request.</p>
      <p>My Signs doesn’t learn facial expressions, grammar or signs without movement.</p>
    </dialog>:view.name==='list'&&state&&<details className="signPrivacy"><summary>How My Signs works</summary>
      {explanation}
    </details>}
  </dialog>
}
