import {useEffect,useRef,useState} from 'react'
import {Hand,Play,Reply} from 'lucide-react'

declare const API_ORIGIN:string
type Props={text:string,verify?:()=>Promise<boolean>,onReply:()=>void}
type Job={controller:AbortController,url?:string,poll?:ReturnType<typeof setInterval>,
  timer?:ReturnType<typeof setTimeout>,checking?:boolean}
const limits='Select up to 240 characters in at most five lines.'
const changed='The source changed or could not be verified. Select the text again.'
const messages:Record<string,string>={
  access:'Check your SignFlow access code.',invalid_text:limits,
  budget:'The avatar allowance is exhausted.',credits:'There are no video credits left.',
  configuration:'Avatar generation is unavailable.',busy:'Another avatar is being generated. Try again later.',
  rate_limited:'Too many requests. Wait before trying again.',limited:'There’s a wait for ASL videos. Try again later.',
  origin:'ASL videos aren’t available here.'
}
const failure='Could not generate the avatar. The original text is still available.'

export function AvatarReader(props:Props){
  if(!API_ORIGIN||window.platform?.name==='Windows'||!props.text.trim())return null
  // A different selection must never inherit confirmation, a running job or a clip.
  return <Reader key={props.text} {...props}/>
}

function Reader({text,verify,onReply}:Props){
  const [phase,setPhase]=useState<'closed'|'preview'|'generating'|'watch'|'invalid'>('closed')
  const [code,setCode]=useState('')
  const [notice,setNotice]=useState('')
  const [speed,setSpeed]=useState(1)
  const video=useRef<HTMLVideoElement>(null)
  const active=useRef<Job>()
  const verifier=useRef(verify)
  verifier.current=verify
  const withinLimits=text.length<=240&&text.split(/\r\n?|\n|\u2028|\u2029/).length<=5

  function release(){
    const job=active.current
    active.current=undefined
    if(!job)return
    clearInterval(job.poll)
    clearTimeout(job.timer)
    job.controller.abort()
    const el=video.current
    if(el){el.pause();el.removeAttribute('src');el.load()}
    if(job.url)URL.revokeObjectURL(job.url)
  }
  function close(){
    release()
    setCode('');setNotice('');setSpeed(1);setPhase('closed')
  }
  useEffect(()=>{
    window.addEventListener('pagehide',close)
    return ()=>{window.removeEventListener('pagehide',close);release()}
  },[])
  function fail(job:Job,message:string){
    if(active.current!==job)return
    release()
    setNotice(message)
    setPhase(message===changed?'invalid':'preview')
  }
  async function valid(job:Job){
    if(active.current!==job)return false
    try{
      if(!verifier.current||await verifier.current())return active.current===job
    }catch{/* Treat an unavailable source as a changed one. */}
    fail(job,changed)
    return false
  }
  async function generate(){
    if(active.current||!withinLimits||!code.trim()||phase!=='preview')return
    const job:Job={controller:new AbortController()}
    active.current=job
    setPhase('generating');setNotice('')
    job.timer=setTimeout(()=>fail(job,'The avatar request timed out. Try again later.'),95000)
    if(!await valid(job))return
    job.poll=setInterval(async()=>{
      if(job.checking)return
      job.checking=true
      try{await valid(job)}finally{job.checking=false}
    },900)
    try{
      const res=await fetch(API_ORIGIN+'/api/avatar',{
        method:'POST',headers:{Authorization:'Bearer '+code.trim(),'Content-Type':'application/json'},
        body:JSON.stringify({text}),signal:job.controller.signal,redirect:'error',cache:'no-store'
      })
      if(!res.ok){
        const error=await res.json().catch(()=>null)
        return fail(job,messages[error?.error]||failure)
      }
      if(res.headers.get('content-type')?.split(';')[0]!=='video/mp4')return fail(job,failure)
      const blob=await res.blob()
      if(!blob.size||blob.size>40*1024*1024)return fail(job,failure)
      if(!await valid(job))return
      clearTimeout(job.timer)
      job.url=URL.createObjectURL(blob)
      setPhase('watch')
    }catch{fail(job,navigator.onLine?failure:'Offline. Reconnect before trying again.')}
  }
  async function reply(){
    const job=active.current
    if(!job?.url||!await valid(job))return
    close()
    onReply()
  }
  if(phase==='closed')return <button type="button" className="link" onClick={()=>setPhase('preview')}><Hand/>View in ASL</button>
  return <section className="review" aria-label="View selected English in ASL">
    <div className="readings">
      <b>Selected English</b>
      <p className="newLine">{text}</p>
      {phase==='preview'&&<>
        <small>Only the passage above goes through SignFlow to Sign-Speak for an AI-generated ASL rendition. Share only text you have permission to send. Sign-Speak’s terms allow training.</small>
        {withinLimits?<input type="password" autoComplete="off" aria-label="Avatar access code"
          placeholder="SignFlow access code" value={code} onChange={e=>setCode(e.target.value)}/>:<small>{limits}</small>}
      </>}
      {phase==='generating'&&<p role="status">Checking the source and preparing your avatar…</p>}
      {phase==='watch'&&<>
        <small>Generated ASL can miss details. Keep the English nearby while watching.</small>
        <video controls muted playsInline preload="metadata" aria-label="Generated ASL" ref={video} style={{width:'100%',maxHeight:350}}
          src={active.current?.url} onLoadedMetadata={e=>{e.currentTarget.playbackRate=speed}}
          onError={()=>{const job=active.current;if(job?.url)fail(job,'Playback unavailable. Check the original text.')}}/>
        <div className="row">
          <button type="button" onClick={()=>{
            const el=video.current
            if(el){el.currentTime=0;void el.play().catch(()=>setNotice('Use the video controls to play.'))}
          }}><Play/>Replay</button>
          <label>Speed <select value={speed} onChange={e=>{
            const n=Number(e.target.value)
            setSpeed(n)
            if(video.current)video.current.playbackRate=n
          }}>
            {[.5,.75,1,1.25].map(n=><option key={n} value={n}>{n}×</option>)}
          </select></label>
        </div>
      </>}
      {notice&&<p className="notice" role="status">{notice}</p>}
      <div className="row">
        {phase==='preview'&&withinLimits&&<button type="button" className="primary" disabled={!code.trim()} onClick={generate}>Send selection to Sign-Speak</button>}
        {phase==='watch'&&<button type="button" className="primary" onClick={reply}><Reply/>Sign a reply</button>}
        <button type="button" onClick={close}>{phase==='generating'||phase==='preview'?'Cancel':'Close'}</button>
      </div>
    </div>
  </section>
}
