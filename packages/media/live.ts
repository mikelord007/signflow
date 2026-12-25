const base='https://api.sign-speak.com/v1'
const errors:Record<string,string>={
  budget:'Take allowance exhausted.',busy:'A take is reserved. Try again in about two minutes.',
  access:'Check your SignFlow access code.',origin:'This client is not registered.',
  configuration:'Live recognition is not configured.',contract:'SignFlow received an invalid session. Check the Sign-Speak integration.',
  provider:'Sign-Speak declined the session request. Check the provider key and account.',
  unavailable:'SignFlow could not obtain a session. Check the connection to Sign-Speak.',
  quota_exceeded:'Sign-Speak quota reached.',insufficient_credits:'Sign-Speak credits exhausted.',
  waiting_timeout:'The queue timed out. Start a new take.',session_expired:'The session expired. Start a new take.',
  worker_error:'Recognition service interrupted. Try again.',hung_up:'The session ended. Start a new take.',
  rate_limited:'Too many requests. Wait before retrying.',NotAllowedError:'Camera access denied. Check camera permissions.',
  NotFoundError:'No camera found.',NotReadableError:'Camera unavailable or in use.',
  TimeoutError:'Connection timed out.',AbortError:'Take canceled.'
}
// Show only the failed step. Exceptions and response bodies can contain private
// credentials, candidate addresses or the full session description.
const setupFailures={
  camera:'Could not open the camera. Check it with the local framing preview.',
  session:'Could not reach the SignFlow session service.',
  ice:'WebRTC could not use the ICE server settings supplied by Sign-Speak.',
  offer:'WebRTC could not prepare the video connection.',
  call:'Could not reach the Sign-Speak call service. Check network access.',
  answer:'WebRTC could not use the connection details returned by Sign-Speak.',
  admission:'The Sign-Speak connection did not open. Check that WebRTC is allowed on this network.'
}
export type Segment={start:number,end:number,text:string}
type Hooks={
  status:(status:string)=>void, preview:(stream:MediaStream|null)=>void,
  delta:(text:string,item:string)=>void, final:(text:string,item:string,segments?:Segment[])=>void, failed:(message:string)=>void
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
  private pc?:RTCPeerConnection
  private channel?:RTCDataChannel
  private location=''
  private secret=''
  private origin=''
  private lease=''
  private started=false
  private abort=new AbortController()
  private timer?:ReturnType<typeof setTimeout>
  private item=''
  private state:'setup'|'signing'|'finishing'|'closed'='setup'
  private admitted=false
  private closed=()=>this.abort.signal.aborted
  constructor(hooks:Hooks){this.hooks=hooks}
  private timeout(ms:number,fn:()=>void){
    clearTimeout(this.timer)
    this.timer=setTimeout(fn,ms)
  }
  private release(){
    this.media?.getTracks().forEach(t=>t.stop())
    this.media=undefined
    this.hooks.preview(null)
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
    this.abort.abort()
    clearTimeout(this.timer)
    this.release()
    this.channel?.close()
    this.pc?.close()
    this.cleanup()
    window.removeEventListener('pagehide',this.cancel)
    window.removeEventListener('offline',this.offline)
  }
  private fail=(msg:string)=>{
    if(this.closed())return
    this.cancel()
    this.hooks.failed(msg)
  }
  private offline=()=>this.fail('Offline. Reconnect and start another take.')
  private send(type:string){
    this.channel!.send(JSON.stringify({type,event_id:crypto.randomUUID()}))
  }
  private begin=()=>{
    if(!this.admitted||this.state!=='setup'||this.channel?.readyState!=='open')return
    this.state='signing'
    try{this.send('slr.start')}catch{return this.fail('Connection lost.')}
    this.hooks.status('Signing · up to 45 seconds')
    this.timeout(45000,()=>this.stop())
  }
  stop(){
    if(this.state!=='signing')return
    this.state='finishing'
    try{this.send('slr.stop')}catch{return this.fail('Connection lost.')}
    this.release()
    this.hooks.status('Camera off · finalizing')
    this.timeout(18000,()=>this.fail('Final translation timed out.'))
  }
  private event=(ev:MessageEvent)=>{
    if(this.closed())return
    try{
      const m=JSON.parse(ev.data)
      if(m.type==='error'||m.type==='session.error')return this.fail(errors[m.error?.code]||'Recognition stopped.')
      if(m.type==='session.ended'){
        this.location='' // The server already ended the call. Release the app lease only.
        return this.fail(errors[m.reason==='expired'?'session_expired':m.reason]||'Recognition stopped.')
      }
      const initial=m.type==='session.created'?m.session?.status:undefined
      if(this.state==='setup'&&(initial==='waiting'||m.type==='session.waiting')){
        this.hooks.status('Waiting in queue'+(m.queue_position?' '+m.queue_position:''))
      }
      if(initial==='active'||m.type==='session.admitted'){this.admitted=true;this.begin()}
      if(this.state==='setup'||!m.item_id||!['slr.transcript.delta','slr.transcript.done'].includes(m.type))return
      if(this.item && this.item!==m.item_id)return
      this.item=m.item_id
      const text=m.text??m.transcript??m.delta
      if(typeof text!=='string')return this.fail('Unexpected translation format.')
      if(m.type==='slr.transcript.delta')this.hooks.delta(text,m.item_id)
      else{
        if(!text.trim())return this.fail('No translation received. Check framing and retry.')
        this.cancel()
        this.hooks.final(text,m.item_id,Array.isArray(m.segments)?m.segments:undefined)
      }
    }catch{this.fail('Could not read a recognition event.')}
  }
  async start(origin:string,code:string,preview?:MediaStream){
    if(this.started||this.closed())return
    this.started=true
    this.origin=origin
    const signal=this.abort.signal
    const status=this.hooks.status
    window.addEventListener('pagehide',this.cancel)
    window.addEventListener('offline',this.offline)
    let stage:keyof typeof setupFailures='camera'
    this.timeout(60000,()=>this.fail('Setup timed out. '+setupFailures[stage]))
    try{
      status('Waiting for camera permission')
      const stream=preview??await navigator.mediaDevices.getUserMedia({audio:false,video:{width:640,height:480,frameRate:30}})
      if(this.closed()){stream.getTracks().forEach(t=>t.stop());return}
      this.media=stream
      const [track]=stream.getVideoTracks()
      track.onended=()=>{if(this.media)this.fail('Camera disconnected.')}
      this.hooks.preview(stream)
      stage='session'
      status('Requesting a session')
      const result=await fetch(origin+'/api/session',{method:'POST',signal,redirect:'error',headers:{Authorization:'Bearer '+code}})
      const data=await result.json().catch(()=>null)
      if(!data||typeof data!=='object')return this.fail(errors.contract)
      if(!result.ok){
        const code=data.error
        if(origin==='app://signflow'&&['configuration','access'].includes(code))
          return this.fail('Local session unavailable. Quit SignFlow from the tray and reopen it from Start.')
        return this.fail(typeof code==='string'&&Object.hasOwn(errors,code)?errors[code]:errors.unavailable)
      }
      if(typeof data.lease==='string')this.lease=data.lease
      if(this.closed())return this.cleanup()
      if(typeof data.secret!=='string'||!data.secret.trim()||!Array.isArray(data.ice))return this.fail(errors.contract)
      this.secret=data.secret
      stage='ice'
      const pc=this.pc=new RTCPeerConnection({iceServers:data.ice})
      stage='offer'
      status('Preparing the video connection')
      const channel=this.channel=pc.createDataChannel('sign-speak-events')
      channel.onmessage=this.event
      channel.onopen=this.begin
      channel.onclose=()=>this.fail('Connection closed.')
      channel.onerror=()=>this.fail('Connection lost.')
      const peerFailed=()=>this.fail('Connection lost. Check that WebRTC is allowed on this network.')
      pc.onconnectionstatechange=()=>{if(pc.connectionState==='failed')peerFailed()}
      pc.addTransceiver('audio',{direction:'recvonly'})
      pc.addTrack(track,stream)
      await pc.setLocalDescription(await pc.createOffer())
      if(pc.iceGatheringState!=='complete')await new Promise<void>((ok,reject)=>{
        const early=setTimeout(ok,1450)
        pc.onicegatheringstatechange=()=>{if(pc.iceGatheringState==='complete'){clearTimeout(early);ok()}}
        signal.addEventListener('abort',()=>{clearTimeout(early);reject(signal.reason)},{once:true})
        signal.throwIfAborted()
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
      status('Connecting to IRIS')
      const response=await fetch(base+'/realtime/calls',{method:'POST',signal,redirect:'error',body:offer,
        headers:{Authorization:'Bearer '+this.secret,'Content-Type':'application/sdp'}})
      if(response.status!==201){
        if(response.status===402)return this.fail(errors.insufficient_credits)
        if(response.status===429){
          const detail=await response.json().catch(()=>null)
          return this.fail(detail?.error?.code==='quota_exceeded'?errors.quota_exceeded:errors.rate_limited)
        }
        return this.fail('Sign-Speak could not start the video call (HTTP '+response.status+').')
      }
      stage='answer'
      const url=new URL(response.headers.get('location')||'',base+'/realtime/calls')
      if(url.origin!==new URL(base).origin||url.username||url.password||!/^\/v1\/realtime\/calls\/[a-zA-Z0-9_-]+\/?$/.test(url.pathname))return this.fail('Missing call location.')
      this.location=url.href
      if(this.closed())return this.cleanup()
      void sendMore()
      const sdp=await response.text()
      signal.throwIfAborted()
      await pc.setRemoteDescription({type:'answer',sdp})
      stage='admission'
    }catch(e){
      const name=(e as Error)?.name
      if(stage==='camera'&&Object.hasOwn(errors,name))return this.fail(errors[name])
      if(!navigator.onLine)return this.offline()
      this.fail(setupFailures[stage])
    }
  }
}
