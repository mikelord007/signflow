import {cameraConstraints} from './camera-choice.ts'
import type {Crop} from './framing.ts'
import {quickCapture} from './quick-capture.ts'

const base='https://api.sign-speak.com/v1'
const errors:Record<string,string>={
  budget:'You’ve reached your live signing limit.',busy:'Another signing session is active.',
  access:'Check your SignFlow access code.',origin:'Live signing isn’t available here. Open SignFlow to continue.',
  configuration:'Live signing isn’t connected. You can still type your reply.',
  contract:'SignFlow couldn’t start live signing. Reopen SignFlow and try again.',
  provider:'Sign-Speak couldn’t start live signing. Check your account access.',
  unavailable:'Live signing is unavailable. Try again in a moment.',
  quota_exceeded:'You’ve reached the Sign-Speak usage limit.',insufficient_credits:'You’re out of Sign-Speak credits.',
  waiting_timeout:'Signing took too long to load. Try again later.',session_expired:'Your session expired. Start signing again.',
  worker_error:'Translation was interrupted. Try again.',hung_up:'Your session ended. Start signing again.',
  rate_limited:'Too many attempts. Try again later.',NotAllowedError:'Camera access denied. Check camera permissions.',
  OverconstrainedError:'Camera unavailable. Choose another editor camera in Settings.',
  NotFoundError:'No camera found. Connect a camera and try again.',NotReadableError:'Camera unavailable. Close other camera apps and try again.',
  TimeoutError:'Connection timed out. Try again in a moment.',AbortError:'Signing canceled.'
}
// Show only the failed step. Exceptions and response bodies can contain private
// credentials, candidate addresses or the full session description.
const setupFailures={
  camera:'Couldn’t open your camera. Check camera access and try again.',
  session:'Couldn’t reach SignFlow. Try again in a moment.',
  ice:'Couldn’t connect the camera. Reopen SignFlow and try again.',
  offer:'Couldn’t start video. Check your camera and try again.',
  call:'Couldn’t reach Sign-Speak. Try again in a moment.',
  answer:'Couldn’t connect video to Sign-Speak. Try again in a moment.',
  transport:'Couldn’t connect the video call. Try again. If it keeps happening, try another network.',
  admission:'Live signing didn’t start in time. Please try again.'
}
export type Segment={start:number,end:number,text:string}
export type Turn={text:string,itemId:string,segments?:Segment[]}
type Hooks={
  // An explicitly enabled Nova listener owns the connection until cancellation.
  followUps?:boolean, manualFinish?:boolean,
  framing?:(crop:Crop)=>void,
  status:(status:string)=>void, preview:(stream:MediaStream|null)=>void,
  delta:(text:string,item:string)=>void,
  final:(text:string,item:string,segments?:Segment[],turns?:Turn[],notice?:string)=>void,
  failed:(message:string)=>void, continuation?:(available:boolean)=>void, nextTurn?:(stream:MediaStream)=>void
}
const cameraOptions=()=>cameraConstraints({width:640,height:480,frameRate:30})
// An initial offer needs a usable relay on each transport. With BUNDLE the
// first listed mid carries the shared transport, even when video comes later.
function relayReady(sdp:string){
  const relay=/^a=candidate:\S+ 1 \S+ \d+ \S+ [1-9]\d* typ relay\b/im
  if(!relay.test(sdp))return false
  const [header,...sections]=sdp.split(/^m=/m)
  const bundle=header.match(/^a=group:BUNDLE ([^\r\n]+)/m)?.[1].trim().split(/\s+/)??[]
  const media=sections.filter(s=>!/^\S+ 0 /.test(s)).map(s=>({
    mid:s.match(/^a=mid:(\S+)/m)?.[1],ready:relay.test(s)
  }))
  const shared=bundle.length>0&&media.some(m=>m.mid===bundle[0]&&m.ready)
  return media.length>0&&media.every(m=>m.ready||shared&&m.mid&&bundle.includes(m.mid))
}
// Send only candidates discovered after the original offer. Chrome can take
// tens of seconds to finish probing unreachable TURN transports.
export function iceFragment(offer:string,candidates:RTCIceCandidate[],complete:boolean){
  const lines=offer.split(/\r?\n/)
  const sections=lines.filter(v=>v.startsWith('m='))
  const mids=lines.filter(v=>v.startsWith('a=mid:'))
  const header=['a=ice-ufrag:','a=ice-pwd:'].map(prefix=>lines.find(l=>l.startsWith(prefix))).filter(Boolean)
  const fragment:string[]=[]
  sections.forEach((section,i)=>{
    const mid=mids[i]
    const added=candidates.filter(c=>c.sdpMLineIndex===i||mid==='a=mid:'+c.sdpMid)
    if(!mid||(!added.length&&!complete))return
    fragment.push(section,mid,...added.map(c=>'a='+c.candidate))
    if(complete)fragment.push('a=end-of-candidates')
  })
  return fragment.length?[...header,...fragment,''].join('\r\n'):''
}
export class Live {
  private hooks:Hooks
  private media?:MediaStream
  // The Windows shortcut can be recording or even finished locally while
  // the provider is still in setup. Keep those lifetimes independent.
  private createCapture:typeof quickCapture
  private capture?:ReturnType<typeof quickCapture>
  private captureState:'opening'|'recording'|'draining'|'drained'='opening'
  private captureTimer?:ReturnType<typeof setTimeout>
  private pc?:RTCPeerConnection
  private channel?:RTCDataChannel
  private location=''
  private secret=''
  private origin=''
  private lease=''
  private started=false
  private abort=new AbortController()
  private timer?:ReturnType<typeof setTimeout>
  private transportTimer?:ReturnType<typeof setTimeout>
  private item=''
  // Remember only IDs rejected outside their turn. A retransmission must
  // never become the first item of a later explicit slr.start.
  private rejectedItems=new Set<string>()
  private sender?:RTCRtpSender
  private deadline=0
  private continuationTimer?:ReturnType<typeof setTimeout>
  private stopEvent=''
  private acknowledged=false
  private attempted=false
  private first?:{itemId:string,final?:Turn}
  private second?:Turn
  private state:'setup'|'signing'|'finishing'|'reopening'|'closed'='setup'
  private admitted=false
  private queued=false
  private closed=()=>this.abort.signal.aborted
  constructor(hooks:Hooks,createCapture=quickCapture){
    this.hooks=hooks
    this.createCapture=createCapture
  }
  private timeout(ms:number,fn:()=>void){
    clearTimeout(this.timer)
    this.timer=setTimeout(fn,ms)
  }
  private release(){
    this.media?.getTracks().forEach(t=>{t.onended=null;t.stop()})
    this.media=undefined
    this.hooks.preview(null)
  }
  private attach(stream:MediaStream){
    this.media=stream
    const [track]=stream.getVideoTracks()
    if(!track||track.readyState==='ended')throw Error()
    track.onended=()=>{if(this.media===stream)this.fail('Camera disconnected. Reconnect it and try again.')}
    this.hooks.preview(stream)
    return track
  }
  private cleanup(){
    const {location,secret,origin,lease}=this
    this.location=''
    this.lease=''
    const close=(url:string,method:string,token:string)=>{
      void fetch(url,{method,headers:{Authorization:'Bearer '+token},keepalive:true,
        signal:AbortSignal.timeout(5000),redirect:'error'}).catch(()=>{})
    }
    if(location)close(location,'DELETE',secret)
    if(lease)close(origin+'/api/session/release','POST',lease)
  }
  cancel=()=>{
    if(this.closed())return
    this.state='closed'
    this.rejectedItems.clear()
    this.abort.abort()
    clearTimeout(this.timer)
    clearTimeout(this.captureTimer)
    clearTimeout(this.transportTimer)
    clearTimeout(this.continuationTimer)
    this.capture?.cancel()
    this.capture=undefined
    this.release()
    this.channel?.close()
    this.pc?.close()
    this.cleanup()
    window.removeEventListener('pagehide',this.cancel)
    window.removeEventListener('offline',this.offline)
  }
  private fail=(msg:string)=>{
    if(this.closed())return
    // A failed continuation must not erase an already finalized utterance.
    // Explicit cancellation goes directly to cancel() and discards everything.
    if(this.first?.final||this.second){
      this.complete(this.first?.final?[this.first.final]:[this.second!],msg+' Your completed translation is still here.')
      return
    }
    this.cancel()
    this.hooks.failed(msg)
  }
  private complete(turns:Turn[],notice?:string){
    this.cancel()
    const first=turns[0]
    this.hooks.final(turns.length===1?first.text:turns.map(t=>t.text.trim()).join(' '),first.itemId,
      first.segments,this.first?.final?turns:undefined,notice)
  }
  private offline=()=>this.fail('Offline. Reconnect and start signing again.')
  stalled(stream:MediaStream){
    if(this.media===stream)this.fail('Video stopped arriving. Check the camera and try again.')
  }
  private send(type:string){
    const event_id=crypto.randomUUID()
    this.channel!.send(JSON.stringify({type,event_id}))
    return event_id
  }
  private connectionLost=()=>{
    if(navigator.onLine===false)return this.offline()
    this.fail(this.state==='setup'?setupFailures.transport:'Connection lost. Start signing again.')
  }
  private setupStatus=(message:string)=>{
    if(this.captureState==='opening'&&!this.closed())this.hooks.status(message)
  }
  private captureFailed=()=>this.fail('Video capture was interrupted. Try signing again.')
  private captureReady=()=>{
    if(this.closed()||this.captureState!=='opening')return
    this.captureState='recording'
    if(this.hooks.manualFinish){this.hooks.status('Signing · finish when ready');return}
    this.captureTimer=setTimeout(()=>this.stop(),45000)
    this.hooks.status('Signing · up to 45 seconds')
  }
  private begin=()=>{
    if(!this.admitted||this.state!=='setup'||this.channel?.readyState!=='open')return
    this.state='signing'
    try{this.send('slr.start')}catch{return this.connectionLost()}
    if(this.capture){
      // Bound delayed playback only after Finish. Active capture has its
      // own input, decoder and queue guards, independent of take length.
      if(!this.hooks.manualFinish||this.captureState==='draining')this.timeout(60000,this.captureFailed)
      else clearTimeout(this.timer)
      try{this.capture.play()}catch{this.captureFailed()}
      return
    }
    if(this.hooks.followUps||this.hooks.manualFinish){
      this.deadline=Infinity
      clearTimeout(this.timer)
      this.hooks.status('Signing · camera on')
      return
    }
    this.deadline=performance.now()+45000
    this.hooks.status('Signing · up to 45 seconds')
    this.timeout(45000,()=>this.stop())
  }
  stop(){
    if(this.capture){
      if(this.captureState==='recording')void this.drain()
      return
    }
    this.stopProvider()
  }
  private async drain(){
    this.captureState='draining'
    if(this.hooks.manualFinish&&this.state==='signing')this.timeout(60000,this.captureFailed)
    clearTimeout(this.captureTimer)
    try{
      // finish stops intake synchronously. Never hold the camera while
      // waiting for admission or for the last recorded frames to play.
      const drained=this.capture!.finish()
      this.release()
      if(!this.closed())this.hooks.status('Camera off · finalizing')
      await drained
      if(this.closed())return
      this.captureState='drained'
      this.stopProvider()
    }catch{this.captureFailed()}
  }
  private stopProvider(){
    if(this.state!=='signing')return
    this.state='finishing'
    try{this.stopEvent=this.send('slr.stop')}catch{return this.connectionLost()}
    if(this.hooks.followUps)this.hooks.status('Camera on · finalizing')
    else if(!this.capture){
      this.release()
      this.hooks.status('Camera off · finalizing')
    }
    this.offerContinuation()
    this.timeout(18000,()=>this.fail('Translation timed out. Try signing again.'))
  }
  // Reuse the same credential, sender and wall clock. The server must have
  // acknowledged the stop and assigned a first item ID before another start.
  // Without either event, finish the original turn normally.
  private canContinue(){
    return this.state==='finishing'&&this.acknowledged&&!this.attempted&&!!this.item&&
      !!this.sender?.replaceTrack&&this.deadline-performance.now()>1000
  }
  private offerContinuation(){
    if(this.canContinue()&&this.hooks.continuation&&!this.continuationTimer){
      this.hooks.continuation(true)
      if(Number.isFinite(this.deadline))this.continuationTimer=setTimeout(()=>this.hooks.continuation?.(false),this.deadline-performance.now()-1000)
    }
  }
  async continueSigning(){
    if(!this.canContinue()||!this.hooks.continuation)return
    this.attempted=true
    clearTimeout(this.continuationTimer)
    this.first={itemId:this.item}
    this.item=''
    this.state='reopening'
    this.hooks.continuation(false)
    this.hooks.status('Reopening camera for the second turn')
    this.timeout(Math.min(18000,this.deadline-performance.now()),()=>this.fail('No time left for another turn.'))
    try{
      const stream=await navigator.mediaDevices.getUserMedia(cameraOptions())
      if(this.closed()){stream.getTracks().forEach(t=>t.stop());return}
      const track=this.attach(stream)
      await this.sender!.replaceTrack(track)
      if(this.closed())return
      const remaining=this.deadline-performance.now()
      if(remaining<=0)return this.fail('No time left for another turn.')
      this.state='signing'
      this.send('slr.start')
      this.hooks.nextTurn?.(stream)
      if(this.hooks.manualFinish){
        clearTimeout(this.timer)
        this.hooks.status('Signing · second turn')
      }else{
        this.hooks.status('Signing · second turn · up to '+Math.ceil(remaining/1000)+' seconds')
        this.timeout(remaining,()=>this.stop())
      }
    }catch{
      if(this.closed())return
      if(this.first.final)return this.fail('Could not start the second turn.')
      this.release()
      this.state='finishing'
      this.hooks.status('Camera off · second turn unavailable · finalizing the first')
      this.timeout(18000,()=>this.fail('Translation timed out. Try signing again.'))
      this.item=this.first.itemId
      this.first=undefined
    }
  }
  private event=(ev:MessageEvent)=>{
    if(this.closed())return
    try{
      const m=JSON.parse(ev.data)
      if(m.type==='error'||m.type==='session.error')return this.fail(errors[m.error?.code]||'Translation stopped. Try signing again.')
      if(m.type==='session.ended'){
        this.location='' // The server already ended the call. Release the app lease only.
        return this.fail(errors[m.reason==='expired'?'session_expired':m.reason]||'Translation stopped. Try signing again.')
      }
      const initial=m.type==='session.created'?m.session?.status:undefined
      if(this.state==='setup'&&!this.admitted&&(initial==='waiting'||m.type==='session.waiting')){
        if(!this.queued)this.setupStatus('Loading…')
        this.queued=true
      }
      if(initial==='active'||m.type==='session.admitted'){this.admitted=true;this.queued=false;this.begin()}
      if(m.type==='slr.stopped'&&this.state==='finishing'&&!this.attempted&&this.stopEvent&&
         (m.client_event_id==null||m.client_event_id===this.stopEvent)){
        this.acknowledged=true
        this.offerContinuation()
        return
      }
      if(typeof m.item_id!=='string'||!m.item_id||!['slr.transcript.delta','slr.transcript.done'].includes(m.type))return
      if(this.rejectedItems.has(m.item_id))return
      const prior=this.first?.itemId===m.item_id
      if(prior){
        if(this.first!.final||m.type!=='slr.transcript.done')return
      }else{
        if(this.second)return
        if(this.state==='setup'||this.state==='reopening'||(this.item&&this.item!==m.item_id)){
          this.rejectedItems.add(m.item_id)
          return
        }
        this.item=m.item_id
      }
      const text=m.text??m.transcript??m.delta
      if(typeof text!=='string')return this.fail('Couldn’t read the translation. Try signing again.')
      if(m.type==='slr.transcript.delta'){
        this.hooks.delta(text,m.item_id)
        this.offerContinuation()
      }
      else{
        if(this.hooks.followUps&&!this.capture){
          // One WebRTC call, one camera track, successive recognition turns.
          // Never accept a late retransmission as the next instruction.
          clearTimeout(this.timer)
          this.rejectedItems.add(m.item_id)
          this.item=this.stopEvent=''
          this.acknowledged=false
          this.state='signing'
          this.hooks.final(text,m.item_id)
          if(!this.closed())this.send('slr.start')
          return
        }
        if(!text.trim())return this.fail('No translation received. Keep your hands and face in view and try again.')
        const result={text,itemId:m.item_id,segments:Array.isArray(m.segments)?m.segments:undefined}
        // A provider may finish before the last buffered frame arrives,
        // including after the user has already requested an insertion.
        if(this.capture&&!this.stopEvent)
          return this.complete([result],'The translation ended early. Check for missing words before inserting.')
        if(!this.first)return this.complete([result])
        if(prior)this.first.final=result
        else{
          this.second=result
          if(this.state==='signing'){
            this.state='finishing'
            this.release()
            this.hooks.status('Camera off · finalizing')
            this.timeout(18000,()=>this.fail('First translation timed out.'))
          }
        }
        if(this.first.final&&this.second)this.complete([this.first.final,this.second])
      }
    }catch{this.fail('Couldn’t read the translation. Try signing again.')}
  }
  // Consume the lease as soon as the response arrives, even if the camera
  // is still opening. A failed or canceled take must never strand a lease.
  private async requestSession(origin:string,code:string){
    try{
      const result=await fetch(origin+'/api/session',{method:'POST',signal:this.abort.signal,redirect:'error',
        headers:{Authorization:'Bearer '+code}})
      const data=await result.json().catch(()=>null)
      if(!data||typeof data!=='object')return this.fail(errors.contract)
      if(!result.ok){
        const code=data.error
        if(origin==='app://signflow'&&['configuration','access'].includes(code))
          return this.fail('SignFlow couldn’t connect to live signing. Try again in a moment.')
        return this.fail(typeof code==='string'&&Object.hasOwn(errors,code)?errors[code]:errors.unavailable)
      }
      if(typeof data.lease==='string')this.lease=data.lease
      if(this.closed())return this.cleanup()
      if(typeof data.secret!=='string'||!data.secret.trim()||!Array.isArray(data.ice))return this.fail(errors.contract)
      this.secret=data.secret
      return data.ice as RTCIceServer[]
    }catch{
      if(navigator.onLine===false)return this.offline()
      this.fail(setupFailures.session)
    }
  }
  private async preparePeer(origin:string,code:string,pool=false){
    const ice=await this.requestSession(origin,code)
    if(!ice||this.closed())return
    try{
      // Own the peer immediately so cancellation or a denied permission
      // closes pooled routes even while getUserMedia is unresolved.
      return this.pc=new RTCPeerConnection(pool?{iceServers:ice,iceCandidatePoolSize:1}:{iceServers:ice})
    }catch{this.fail(setupFailures.ice)}
  }
  async start(origin:string,code:string,preview?:MediaStream,parallelSession=false,autoFrame=false){
    if(this.started||this.closed())return
    this.started=true
    this.origin=origin
    const signal=this.abort.signal
    const status=this.setupStatus
    window.addEventListener('pagehide',this.cancel)
    window.addEventListener('offline',this.offline)
    let stage:keyof typeof setupFailures='camera'
    this.timeout(60000,()=>this.fail(this.queued?errors.waiting_timeout:'Setup timed out. '+setupFailures[stage]))
    let hint:HTMLLinkElement|undefined
    const removeHint=()=>{hint?.remove();hint=undefined}
    try{
      status('Waiting for camera permission')
      const desktop=origin==='app://signflow'
      const frame=autoFrame&&desktop&&parallelSession
      const camera=preview??navigator.mediaDevices.getUserMedia(frame?
        {audio:false,video:{width:{ideal:960},height:{ideal:720},frameRate:{ideal:30}}}:cameraOptions())
      // Only the visible, enabled Windows shortcut opts in after its budget
      // check. Even a failed camera can use one take. The editor, phone and
      // browser still wait for the camera before reserving anything.
      const earlyPeer=parallelSession&&desktop&&!signal.aborted
        ?this.preparePeer(origin,code,true):undefined
      if(desktop&&typeof document!=='undefined'&&!signal.aborted){
        try{
          hint=document.createElement('link')
          hint.rel='preconnect'
          hint.crossOrigin='anonymous'
          hint.href=new URL(base).origin
          document.head.append(hint)
          signal.addEventListener('abort',removeHint,{once:true})
        }catch{ /* Optional hint. Always await and account for the camera. */ }
      }
      const stream=await camera
      if(this.closed()){stream.getTracks().forEach(t=>t.stop());return}
      const track=this.attach(stream)
      if(earlyPeer&&!this.closed()){
        this.capture=this.createCapture(stream,this.captureReady,this.captureFailed,frame?this.hooks.framing:undefined,this.hooks.manualFinish)
        if(this.closed()){this.capture?.cancel();return}
      }
      stage='session'
      status('Starting live signing')
      const pc=await (earlyPeer??this.preparePeer(origin,code))
      if(!pc||this.closed())return
      stage='offer'
      status('Preparing video')
      const channel=this.channel=pc.createDataChannel('sign-speak-events')
      channel.onmessage=this.event
      channel.onopen=()=>{
        clearTimeout(this.transportTimer)
        this.begin()
      }
      channel.onclose=this.connectionLost
      channel.onerror=this.connectionLost
      const peerFailed=this.connectionLost
      pc.onconnectionstatechange=()=>{if(pc.connectionState==='failed')peerFailed()}
      pc.addTransceiver('audio',{direction:'recvonly'})
      const outgoing=this.capture?.stream??stream
      this.sender=pc.addTrack(this.capture?outgoing.getVideoTracks()[0]:track,outgoing)
      const description=await pc.createOffer()
      signal.throwIfAborted()
      await pc.setLocalDescription(description)
      signal.throwIfAborted()
      // Some networks can't deliver later PATCHes. As in 0.5.1, give the
      // desktop offer a bounded chance to include the relay routes itself,
      // even if the browser discovers local or public addresses first.
      if(pc.iceGatheringState!=='complete')await new Promise<void>(resolve=>{
        let hostReady=false
        const finish=()=>{
          clearTimeout(grace)
          clearTimeout(limit)
          pc.onicecandidate=null
          pc.onicegatheringstatechange=null
          signal.removeEventListener('abort',finish)
          resolve()
        }
        const check=()=>{
          if(signal.aborted||pc.iceGatheringState==='complete')return finish()
          const sdp=pc.localDescription?.sdp??''
          if(desktop){
            if(relayReady(sdp))finish()
            return
          }
          if(/^a=candidate:.* typ (?:srflx|relay)\b/m.test(sdp)||
             hostReady&&/^a=candidate:/m.test(sdp))finish()
        }
        const grace=desktop?undefined:setTimeout(()=>{hostReady=true;check()},250)
        const limit=setTimeout(finish,1450)
        pc.onicecandidate=check
        pc.onicegatheringstatechange=check
        signal.addEventListener('abort',finish,{once:true})
        check()
      })
      signal.throwIfAborted()
      const offer=pc.localDescription!.sdp
      const more:RTCIceCandidate[]=[]
      let finished=false, sending=false
      const sendMore=async()=>{
        if(!this.location||sending||signal.aborted||(!more.length&&!finished))return
        const body=iceFragment(offer,more.splice(0),finished)
        finished=false
        if(!body)return
        sending=true
        try{
          const patch=await fetch(this.location,{method:'PATCH',signal,redirect:'error',body,
            headers:{Authorization:'Bearer '+this.secret,'Content-Type':'application/trickle-ice-sdpfrag'}})
          if(!patch.ok&&pc.connectionState==='failed')peerFailed()
        }catch{if(pc.connectionState==='failed')peerFailed()}
        finally{sending=false;void sendMore()}
      }
      if(pc.iceGatheringState!=='complete')pc.onicecandidate=({candidate})=>{
        if(!candidate)finished=true
        else if(candidate.candidate&&!offer.includes('a='+candidate.candidate))more.push(candidate)
        void sendMore()
      }
      stage='call'
      // A stalled connection is distinct from an open channel waiting
      // for admission. Keep the full setup allowance once connected.
      if(desktop)this.transportTimer=setTimeout(()=>{
        if(this.state==='setup'&&channel.readyState!=='open')this.connectionLost()
      },20000)
      status('Connecting to Sign-Speak')
      const response=await fetch(base+'/realtime/calls',{method:'POST',signal,redirect:'error',body:offer,
        headers:{Authorization:'Bearer '+this.secret,'Content-Type':'application/sdp'}})
      if(response.status!==201){
        if(response.status===402)return this.fail(errors.insufficient_credits)
        if(response.status===429){
          const detail=await response.json().catch(()=>null)
          return this.fail(detail?.error?.code==='quota_exceeded'?errors.quota_exceeded:errors.rate_limited)
        }
        return this.fail('Sign-Speak couldn’t start video. Try again in a moment.')
      }
      stage='answer'
      const url=new URL(response.headers.get('location')||'',base+'/realtime/calls')
      if(url.origin!==new URL(base).origin||url.username||url.password||!/^\/v1\/realtime\/calls\/[a-zA-Z0-9_-]+\/?$/.test(url.pathname))return this.fail('Couldn’t verify the video connection. Reopen SignFlow and try again.')
      this.location=url.href
      if(this.closed())return this.cleanup()
      void sendMore()
      const sdp=await response.text()
      signal.throwIfAborted()
      await pc.setRemoteDescription({type:'answer',sdp})
      // Favor hand motion over spatial resolution when bandwidth drops.
      // The encoder can still adapt on browsers without this preference.
      if(this.capture&&!this.closed()){
        try{
          const params=this.sender.getParameters()
          params.degradationPreference='maintain-framerate'
          void this.sender.setParameters(params).catch(()=>{})
        }catch{ /* use negotiated defaults */ }
      }
      stage='admission'
    }catch(e){
      const name=(e as Error)?.name
      if(stage==='camera'&&Object.hasOwn(errors,name))return this.fail(errors[name])
      if(navigator.onLine===false)return this.offline()
      this.fail(setupFailures[stage])
    }finally{
      signal.removeEventListener('abort',removeHint)
      removeHint()
    }
  }
}
