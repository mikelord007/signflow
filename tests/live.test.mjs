import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {Live,iceFragment} from '../packages/media/live.ts'

test('late ICE candidates retain their media section and finish once',()=>{
  const offer='a=ice-ufrag:one\r\na=ice-pwd:two\r\nm=audio 9 UDP 111\r\na=mid:0\r\nm=video 9 UDP 99\r\na=mid:1\r\n'
  const patch=iceFragment(offer,[{sdpMid:'1',candidate:'candidate:example'}],false)
  assert.equal(patch,'a=ice-ufrag:one\r\na=ice-pwd:two\r\nm=video 9 UDP 99\r\na=mid:1\r\na=candidate:example\r\n')
  assert.equal(iceFragment(offer,[],true).match(/a=end-of-candidates/g).length,2)
  assert.equal(iceFragment(offer,[],false),'')
})

const origin = 'https://signflow.example'
const calls = 'https://api.sign-speak.com/v1/realtime/calls'
const access = randomUUID()
const ice = [{urls:'stun:relay.example'}]
const session = {secret:'one-use',ice,lease:randomUUID()}
const call = () => new Response('answer',{status:201,headers:{Location:'/v1/realtime/calls/call_1'}})

function mockTake(t,opts={}) {
  const endpoint=opts.origin??origin
  const requests=[], sent=[], order=[], constraints=[], status=[], previews=[], deltas=[], finals=[], errors=[]
  const continuation=[], turnDetails=[]
  const track = {stops:0,stop(){ this.stops++ }}
  const stream = {getTracks:()=>[track],getVideoTracks:()=>[track]}
  const camera = async args=>{
    constraints.push(args)
    return opts.camera ? opts.camera(stream) : stream
  }
  const channel = {
    readyState:'connecting',
    send(value){ sent.push(JSON.parse(value)) },
    close(){ this.readyState='closed'; this.onclose?.() },
    open(){ this.readyState='open'; this.onopen() },
    emit(type,detail={}){ this.onmessage({data:JSON.stringify({type,...detail})}) }
  }
  const peers=[]
  class Peer {
    iceGatheringState=opts.gathering?'gathering':'complete'
    constructor(config){ opts.ice?.(config); this.config=config; peers.push(this) }
    createDataChannel(label){ this.label=label; return channel }
    addTransceiver(kind,config){ order.push([kind,config]) }
    addTrack(track,stream){ order.push([track,stream]);return {replaceTrack:opts.replaceTrack} }
    async createOffer(){ return {type:'offer',sdp:opts.offer?.()??opts.sdp??'offer'} }
    async setLocalDescription(desc){ this.localDescription=desc }
    async setRemoteDescription(desc){ opts.answer?.(); this.remoteDescription=desc }
    close(){ this.closed=true; this.closes=(this.closes??0)+1 }
  }
  const api = async (url,request)=>{
    requests.push({url,...request})
    if(url===endpoint+'/api/session') return opts.mint?opts.mint():Response.json(session)
    if(url===calls) return opts.call?opts.call():call()
    return new Response(null,{status:204})
  }
  const win = new EventTarget()
  // Always stop while fetch, window and timers still point at the fixtures.
  t.after(()=>take.cancel())
  for(const [name,value] of Object.entries({
    navigator:{mediaDevices:{getUserMedia:camera},onLine:true},
    RTCPeerConnection:Peer, fetch:api, window:win
  })){
    const previous=Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{value,configurable:true})
    t.after(()=>{
      if(previous)Object.defineProperty(globalThis,name,previous)
      else delete globalThis[name]
    })
  }
  const take=new Live({
    followUps:opts.followUps,manualFinish:opts.manualFinish,
    status:value=>status.push(value), preview:value=>previews.push(value),
    delta:value=>deltas.push(value), final:(value,id,segments,turns,notice)=>{
      finals.push(value);turnDetails.push({turns,notice})
    }, failed:value=>errors.push(value),
    continuation:opts.replaceTrack?value=>continuation.push(value):undefined
  },opts.capture)
  const start=()=>take.start(endpoint,access,undefined,opts.parallelSession)
  return {take,start,requests,sent,order,constraints,status,previews,deltas,finals,errors,track,stream,channel,peers,win,continuation,turnDetails}
}

async function firstTurn(t,opts={}){
  const f=mockTake(t,{replaceTrack:async()=>{},...opts})
  await f.start()
  f.channel.open()
  f.channel.emit('session.admitted')
  f.take.stop()
  assert.equal(f.continuation.length,0)
  await f.take.continueSigning()
  assert.equal(f.constraints.length,1,'no continuation before the first item ID')
  f.channel.emit('slr.transcript.delta',{item_id:'A',text:'One'})
  f.channel.emit('slr.stopped',{client_event_id:'not-our-event'})
  await f.take.continueSigning()
  assert.equal(f.constraints.length,1,'wait for the matching stop acknowledgment')
  f.channel.emit('slr.stopped',{client_event_id:f.sent.at(-1).event_id})
  assert.deepEqual(f.continuation,[true])
  return f
}

test('a missing stop acknowledgment allows the original final but no second turn',async t=>{
  const f=mockTake(t,{replaceTrack:async()=>{}})
  await f.start()
  f.channel.open()
  f.channel.emit('session.admitted')
  f.channel.emit('slr.transcript.delta',{item_id:'A',text:'One'})
  f.take.stop()
  await f.take.continueSigning()
  f.channel.emit('slr.transcript.done',{item_id:'A',text:'One.'})
  f.channel.emit('slr.stopped')
  assert.deepEqual(f.continuation,[])
  assert.equal(f.constraints.length,1)
  assert.deepEqual(f.finals,['One.'])
})

for(const reversed of [false,true]){
  test('a continuation uses one credential and keeps turn order, reversed finals '+reversed,async t=>{
    const f=await firstTurn(t)
    await Promise.all([f.take.continueSigning(),f.take.continueSigning()])
    assert.equal(f.constraints.length,2)
    f.channel.emit('slr.transcript.delta',{item_id:'A',text:'Late'})
    f.channel.emit('slr.transcript.delta',{item_id:'B',text:'Two'})
    assert.deepEqual(f.deltas,['One','Two'])
    f.take.stop()
    await f.take.continueSigning()
    const a={item_id:'A',text:'One.'},b={item_id:'B',text:'Two.'}
    for(const row of reversed?[b,b,a]:[a,a,b])f.channel.emit('slr.transcript.done',row)
    assert.deepEqual(f.finals,['One. Two.'])
    assert.deepEqual(f.turnDetails[0].turns.map(t=>t.itemId),['A','B'])
    assert.deepEqual(f.sent.map(m=>m.type),['slr.start','slr.stop','slr.start','slr.stop'])
    assert.equal(f.track.stops,2)
    assert.equal(f.requests.filter(r=>r.url===origin+'/api/session').length,1)
    assert.equal(f.requests.filter(r=>r.method==='DELETE').length,1)
    assert.equal(f.requests.filter(r=>r.url.endsWith('/release')).length,1)
  })
}

test('an unsolicited item seen while inactive cannot claim the next manual turn',async t=>{
  let resume
  const f=await firstTurn(t,{replaceTrack:()=>new Promise(done=>{resume=done})})
  const ghost=item_id=>f.channel.emit('slr.transcript.delta',{item_id,text:'Unexpected'})
  assert.equal(f.track.stops,1)
  ghost('gap')
  const pending=f.take.continueSigning()
  await new Promise(r=>setImmediate(r))
  ghost('reopening')
  resume()
  await pending
  for(const id of ['gap','reopening']){
    ghost(id)
    f.channel.emit('slr.transcript.done',{item_id:id,text:'Unexpected.'})
  }
  assert.deepEqual(f.deltas,['One'])
  assert.deepEqual(f.finals,[])
  assert.equal(f.track.stops,1)
  f.channel.emit('slr.transcript.delta',{item_id:'B',text:'Two'})
  f.take.stop()
  for(const item_id of ['B','A','B']){
    f.channel.emit('slr.transcript.done',{item_id,text:item_id==='A'?'One.':'Two.'})
  }
  assert.deepEqual(f.deltas,['One','Two'])
  assert.deepEqual(f.finals,['One. Two.'])
  assert.deepEqual(f.errors,[])
  assert.equal(f.track.stops,2)
  assert.equal(f.requests.filter(r=>r.url.endsWith('/release')).length,1)
  assert.equal(f.peers[0].closes,1)
})

test('a completed first turn survives a failed camera replacement',async t=>{
  let reject
  const f=await firstTurn(t,{replaceTrack:()=>new Promise((_,fail)=>{reject=fail})})
  const pending=f.take.continueSigning()
  await new Promise(r=>setImmediate(r))
  f.channel.emit('slr.transcript.done',{item_id:'A',text:'One.'})
  assert.deepEqual(f.finals,[])
  reject(Error())
  await pending
  assert.deepEqual(f.finals,['One.'])
  assert.match(f.turnDetails[0].notice,/completed translation is still here/)
  assert.equal(f.track.stops,2)
})

test('cancel during a camera replacement prevents late results and late restart',async t=>{
  let release
  const f=await firstTurn(t,{replaceTrack:()=>new Promise(r=>{release=r})})
  const pending=f.take.continueSigning()
  await new Promise(r=>setImmediate(r))
  f.take.cancel()
  f.channel.emit('slr.transcript.done',{item_id:'A',text:'Discarded'})
  release()
  await pending
  assert.deepEqual(f.finals,[])
  assert.deepEqual(f.sent.map(m=>m.type),['slr.start','slr.stop'])
  assert.equal(f.track.stops,2)
})

test('a stalled previous stream cannot cancel a newer turn',async t=>{
  const f=await firstTurn(t)
  await f.take.continueSigning()
  f.take.stalled({})
  assert.deepEqual(f.errors,[])
  f.take.stalled(f.stream)
  assert.match(f.errors.at(-1),/Video stopped arriving/)
  assert.equal(f.track.stops,2)
  assert.deepEqual(f.finals,[])
})

test('a manual take uses camera-only consent, audio-first SDP, admission, interim replacement and one final', async t=>{
  const f=mockTake(t)
  await Promise.all([f.start(),f.start()])
  assert.deepEqual(f.constraints,[{audio:false,video:{width:640,height:480,frameRate:30}}])
  assert.deepEqual(f.previews,[f.stream])
  assert.equal(f.peers.length,1)
  const [pc]=f.peers
  assert.deepEqual(pc.config,{iceServers:ice})
  assert.equal(pc.label,'sign-speak-events')
  assert.deepEqual(f.order,[['audio',{direction:'recvonly'}],[f.track,f.stream]])
  assert.deepEqual(pc.remoteDescription,{type:'answer',sdp:'answer'})
  const [mint,offer]=f.requests
  assert.equal(mint.url,origin+'/api/session')
  assert.equal(mint.headers.Authorization,'Bearer '+access)
  assert.equal(mint.body,undefined)
  assert.equal(offer.url,calls)
  assert.equal(offer.headers.Authorization,'Bearer '+session.secret)
  assert.equal(offer.headers['Content-Type'],'application/sdp')
  assert.equal(offer.body,'offer')
  f.channel.open()
  f.channel.emit('session.waiting',{queue_position:3})
  assert.equal(f.status.at(-1),'Loading…')
  f.channel.emit('slr.transcript.done',{item_id:'ignored',text:'early'})
  assert.deepEqual(f.sent,[])
  f.channel.emit('session.admitted')
  f.channel.emit('session.admitted')
  f.channel.emit('slr.transcript.delta',{item_id:'one',text:'The'})
  f.channel.emit('slr.transcript.delta',{item_id:'one',text:'The second one'})
  f.channel.emit('slr.transcript.done',{item_id:'other',text:'another take'})
  assert.deepEqual(f.deltas,['The','The second one'])
  assert.deepEqual(f.finals,[])
  f.take.stop()
  f.take.stop()
  assert.equal(f.track.stops,1)
  assert.equal(f.previews.at(-1),null)
  assert.match(f.status.at(-1),/finalizing/)
  assert.deepEqual(f.sent.map(m=>m.type),['slr.start','slr.stop'])
  assert.ok(f.sent.every(m=>m.event_id))
  assert.notEqual(f.sent[0].event_id,f.sent[1].event_id)
  for(const text of ['Full sentence.','duplicate'])f.channel.emit('slr.transcript.done',{item_id:'one',text})
  f.channel.emit('slr.transcript.delta',{item_id:'one',text:'stale'})
  f.take.cancel()
  assert.deepEqual(f.finals,['Full sentence.'])
  assert.equal(f.deltas.length,2)
  assert.deepEqual(f.errors,[])
  assert.equal(pc.closed,true)
  assert.equal(f.channel.readyState,'closed')
  assert.equal(f.track.stops,1)
  assert.deepEqual(f.requests.slice(2).map(r=>[r.method,r.url,r.headers.Authorization]),[
    ['DELETE',calls+'/call_1','Bearer '+session.secret],
    ['POST',origin+'/api/session/release','Bearer '+session.lease]
  ])
})

test('an immediately active session starts once even if admission is repeated',async t=>{
  const f=mockTake(t)
  await f.start()
  f.channel.open()
  f.channel.emit('session.created',{session:{status:'active'}})
  assert.deepEqual(f.sent.map(m=>m.type),['slr.start'])
  f.channel.emit('session.admitted',{session:{status:'active'}})
  f.take.stop()
  f.channel.emit('slr.transcript.done',{item_id:'one',text:'Confirmed'})
  f.channel.emit('session.ended',{reason:'expired'})
  assert.deepEqual(f.sent.map(m=>m.type),['slr.start','slr.stop'])
  assert.deepEqual(f.finals,['Confirmed'])
  assert.deepEqual(f.errors,[])
})

test('a waiting session shows only loading and does not sign until admitted',async t=>{
  const f=mockTake(t)
  await f.start()
  f.channel.emit('session.created',{session:{status:'waiting'}})
  f.channel.open()
  assert.equal(f.status.at(-1),'Loading…')
  f.channel.emit('session.created',{session:{status:'waiting',queue_position:0}})
  assert.equal(f.status.at(-1),'Loading…')
  f.channel.emit('session.waiting',{queue_position:'untrusted'})
  assert.equal(f.status.at(-1),'Loading…')
  f.channel.emit('session.waiting',{queue_position:2})
  assert.equal(f.status.filter(s=>s==='Loading…').length,1)
  assert.equal(f.status.at(-1),'Loading…')
  assert.deepEqual(f.sent,[])
  f.channel.emit('session.admitted',{session:{status:'active'}})
  assert.deepEqual(f.sent.map(m=>m.type),['slr.start'])
  f.take.cancel()
})

test('a provider queue that outlasts setup explains the timeout and releases the take', async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const f=mockTake(t)
  await f.start()
  f.channel.open()
  f.channel.emit('session.created',{session:{status:'waiting'}})
  t.mock.timers.tick(60000)
  f.channel.emit('session.admitted')
  assert.match(f.errors[0],/too long to load/)
  assert.deepEqual(f.sent,[])
  assert.equal(f.track.stops,1)
  assert.deepEqual(f.requests.slice(2).map(r=>r.url),[calls+'/call_1',origin+'/api/session/release'])
})

for(const [reason,message] of [
  ['waiting_timeout',/too long to load/],['quota_exceeded',/usage limit/],['expired',/expired/],
  ['worker_error',/interrupted/],['hung_up',/ended/]
]){
  test('session.ended '+reason+' releases the camera and lease exactly once',async t=>{
    const f=mockTake(t)
    await f.start()
    f.channel.open()
    f.channel.emit('session.created',{session:{status:reason==='waiting_timeout'?'waiting':'active'}})
    f.channel.emit('session.ended',{reason})
    f.channel.emit('session.ended',{reason})
    f.channel.emit('slr.transcript.done',{item_id:'one',text:'Late'})
    assert.equal(f.errors.length,1)
    assert.match(f.errors[0],message)
    assert.deepEqual(f.finals,[])
    assert.equal(f.track.stops,1)
    assert.equal(f.channel.readyState,'closed')
    assert.equal(f.peers[0].closed,true)
    assert.deepEqual(f.requests.slice(2).map(r=>r.url),[origin+'/api/session/release'])
  })
}

test('camera permission denied incurs no API request', async t=>{
  const f=mockTake(t,{camera(){ throw new DOMException('denied','NotAllowedError') }})
  await f.start()
  assert.match(f.errors[0],/permission|denied/)
  assert.deepEqual(f.requests,[])
  assert.deepEqual(f.finals,[])
})

const local='app://signflow'
const flush=()=>new Promise(done=>setImmediate(done))
function bufferedTake(t,options={}){
  const outputTrack={}
  const output={getVideoTracks:()=>[outputTrack]}
  const playback=Promise.withResolvers()
  const events=[]
  let ready,fail,source
  const f=mockTake(t,{origin:local,parallelSession:true,...options,capture:(input,onReady,onFail)=>{
    source=input
    ready=onReady
    fail=onFail
    return {
      stream:output,
      play(){events.push(['play',f.sent.map(m=>m.type)])},
      finish(){events.push(['finish',f.track.stops]);return playback.promise},
      cancel(){events.push(['cancel']);playback.resolve()}
    }
  }})
  return {...f,events,source:()=>source,output,outputTrack,ready:()=>ready(),fail:()=>fail(),drained:playback.resolve}
}

test('a short take can finish locally before the credential arrives and sends only buffered video after admission',async t=>{
  const mint=Promise.withResolvers()
  const f=bufferedTake(t,{mint:()=>mint.promise})
  const pending=f.start()
  await flush()
  assert.equal(f.source(),f.stream)
  assert.deepEqual(f.previews,[f.stream])
  assert.ok(!f.status.some(s=>s.startsWith('Signing')))
  f.ready()
  f.ready()
  f.take.stop()
  f.take.stop()
  assert.deepEqual(f.events,[['finish',0]])
  assert.equal(f.track.stops,1)
  assert.equal(f.previews.at(-1),null)
  assert.equal(f.peers.length,0)
  mint.resolve(Response.json(session))
  await pending
  assert.deepEqual(f.order[1],[f.outputTrack,f.output])
  assert.equal(f.order[1][1],f.output)
  f.channel.emit('session.waiting')
  f.channel.emit('session.admitted')
  assert.deepEqual(f.sent,[])
  assert.equal(f.events.length,1)
  f.channel.open()
  f.channel.emit('session.admitted')
  assert.deepEqual(f.events,[['finish',0],['play',['slr.start']]])
  assert.deepEqual(f.status.slice(-2),['Signing · up to 45 seconds','Camera off · finalizing'])
  assert.equal(f.status.filter(s=>s.startsWith('Signing')).length,1)
  assert.deepEqual(f.sent.map(m=>m.type),['slr.start'])
  f.drained()
  await flush()
  assert.deepEqual(f.sent.map(m=>m.type),['slr.start','slr.stop'])
  f.channel.emit('slr.transcript.done',{item_id:'A',text:'Entire take'})
  assert.deepEqual(f.finals,['Entire take'])
  assert.equal(f.turnDetails[0].notice,undefined)
  assert.equal(f.events.at(-1)[0],'cancel')
  assert.equal(f.track.stops,1)
})

test('local 45-second limit survives late admission and the final deadline starts only after playback',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const f=bufferedTake(t)
  await f.start()
  f.ready()
  f.channel.open()
  f.channel.emit('session.waiting')
  t.mock.timers.tick(44999)
  assert.equal(f.track.stops,0)
  assert.equal(f.status.at(-1),'Signing · up to 45 seconds')
  t.mock.timers.tick(1)
  assert.equal(f.track.stops,1)
  assert.deepEqual(f.events,[['finish',0]])
  assert.deepEqual(f.sent,[])
  t.mock.timers.tick(10000)
  f.channel.emit('session.created',{session:{status:'active'}})
  t.mock.timers.tick(45000)
  assert.equal(f.status.at(-1),'Camera off · finalizing')
  assert.deepEqual(f.sent.map(m=>m.type),['slr.start'])
  f.drained()
  await flush()
  assert.deepEqual(f.sent.map(m=>m.type),['slr.start','slr.stop'])
  t.mock.timers.tick(17999)
  assert.deepEqual(f.errors,[])
  t.mock.timers.tick(1)
  assert.match(f.errors[0],/Translation timed out/)
  assert.equal(f.track.stops,1)
})

test('a finished local take still observes the admission deadline',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const f=bufferedTake(t)
  await f.start()
  f.ready()
  f.channel.open()
  f.channel.emit('session.waiting')
  f.take.stop()
  t.mock.timers.tick(59999)
  assert.deepEqual(f.errors,[])
  t.mock.timers.tick(1)
  f.channel.emit('session.admitted')
  await flush()
  assert.match(f.errors[0],/too long to load/)
  assert.deepEqual(f.events,[['finish',0],['cancel']])
  assert.deepEqual(f.sent,[])
  assert.deepEqual(f.finals,[])
})

for(const failure of ['cancel','overflow','premature final']){
  test('buffered playback handles '+failure+' before the last frame without committing a partial result',async t=>{
    const f=bufferedTake(t)
    await f.start()
    f.channel.open()
    f.channel.emit('session.admitted')
    assert.ok(!f.status.some(s=>s.startsWith('Signing')))
    f.ready()
    f.take.stop()
    if(failure==='cancel')f.take.cancel()
    if(failure==='overflow')f.fail()
    f.channel.emit('slr.transcript.done',{item_id:'A',text:'Partial'})
    f.drained()
    f.ready()
    f.fail()
    await flush()
    assert.deepEqual(f.sent.map(m=>m.type),['slr.start'])
    assert.deepEqual(f.events,[['play',['slr.start']],['finish',0],['cancel']])
    assert.equal(f.track.stops,1)
    assert.equal(f.errors.length,failure==='overflow'?1:0)
    if(failure==='premature final'){
      assert.deepEqual(f.finals,['Partial'])
      assert.match(f.turnDetails[0].notice,/ended early/)
    }else assert.deepEqual(f.finals,[])
    assert.equal(f.requests.filter(r=>r.url.endsWith('/release')).length,1)
  })
}

for(const [endpoint,parallelSession] of [[local,false],[origin,true]]){
  test('capture is disabled outside the local shortcut for '+endpoint,async t=>{
    const f=bufferedTake(t,{origin:endpoint,parallelSession})
    await f.start()
    assert.equal(f.source(),undefined)
    assert.equal(f.order[1][0],f.track)
    assert.equal(f.order[1][1],f.stream)
    assert.deepEqual(f.events,[])
  })
}

test('the Windows editor preconnects during camera startup and waits for permission before minting',async t=>{
  const events=[]
  const previous=Object.getOwnPropertyDescriptor(globalThis,'document')
  Object.defineProperty(globalThis,'document',{configurable:true,value:{
    createElement(tag){assert.equal(tag,'link');return {remove(){events.push('removed')}}},
    head:{append(link){
      assert.equal(link.rel,'preconnect')
      assert.equal(link.href,'https://api.sign-speak.com')
      assert.equal(link.crossOrigin,'anonymous')
      events.push('preconnect')
    }}
  }})
  t.after(()=>{
    if(previous)Object.defineProperty(globalThis,'document',previous)
    else delete globalThis.document
  })
  let allow
  const f=mockTake(t,{origin:local,camera:stream=>new Promise(done=>{
    events.push('camera')
    allow=()=>done(stream)
  }),mint:()=>{events.push('mint');return Response.json(session)}})
  const pending=f.start()
  assert.deepEqual(events, ['camera','preconnect'])
  assert.deepEqual(f.requests,[])
  allow()
  await pending
  assert.deepEqual(events,['camera','preconnect','mint','removed'])
  assert.equal(f.requests.length,2)
  f.channel.open()
  f.channel.emit('session.waiting',{queue_position:1})
  f.take.cancel()
  f.channel.emit('session.admitted')
  assert.equal(f.track.stops,1)
  assert.deepEqual(f.sent,[])
  assert.deepEqual(f.requests.slice(2).map(r=>r.url),[calls+'/call_1',local+'/api/session/release'])
})

test('Windows includes available relay routes in the initial offer and buffers later routes',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const response=Promise.withResolvers()
  const f=mockTake(t,{origin:local,parallelSession:true,gathering:true,sdp:'m=video 9 UDP 99\r\na=mid:0\r\n',call:()=>response.promise})
  const pending=f.start()
  const flush=()=>new Promise(done=>setImmediate(done))
  await flush()
  const pc=f.peers[0]
  function route(type,n){
    const candidate='candidate:'+n+' 1 udp 1 192.0.2.'+n+' 5000 typ '+type
    pc.localDescription.sdp+='a='+candidate+'\r\n'
    pc.onicecandidate({candidate:{candidate,sdpMid:'0'}})
  }
  assert.deepEqual(f.requests.map(r=>r.url),[local+'/api/session'])
  route('host',1)
  t.mock.timers.tick(250)
  route('srflx',2)
  t.mock.timers.tick(600)
  await flush()
  assert.equal(f.requests.length,1)
  route('relay',3)
  await flush()
  assert.deepEqual(f.requests.map(r=>r.url),[local+'/api/session',calls])
  assert.equal(f.requests[1].body,pc.localDescription.sdp)
  assert.match(f.requests[1].body,/typ relay/)
  pc.onicecandidate({candidate:{candidate:'candidate:late',sdpMid:'0'}})
  pc.onicecandidate({candidate:null})
  assert.equal(f.requests.length,2)
  response.resolve(call())
  await pending
  assert.equal(f.requests[2].url,calls+'/call_1')
  assert.equal(f.requests[2].method,'PATCH')
  assert.match(f.requests[2].body,/a=candidate:late/)
  assert.match(f.requests[2].body,/a=end-of-candidates/)
  f.take.cancel()
  assert.deepEqual(f.sent,[])
})

const relayLine='a=candidate:1 1 udp 1 192.0.2.1 5000 typ relay\r\n'
const audio='m=audio 9 UDP 111\r\na=mid:0\r\n'
const video='m=video 9 UDP 99\r\na=mid:1\r\n'
const bundle='a=group:BUNDLE 0 1\r\n'
for(const [name,sdp,early] of [
  ['bundled leader',bundle+audio+relayLine+video,true],
  ['bundled follower only',bundle+audio+video+relayLine,false],
  ['separate transports',audio+relayLine+video+relayLine,true],
  ['missing video route',audio+relayLine+video,false],
  ['only a host',audio+relayLine.replace('relay','host'),false],
  ['only a public address',audio+relayLine.replace('relay','srflx'),false],
  ['no routes',audio,false]
]){
  test('desktop initial offer timing with '+name,async t=>{
    t.mock.timers.enable({apis:['setTimeout']})
    const f=mockTake(t,{origin:local,parallelSession:true,gathering:true,sdp})
    const pending=f.start()
    await new Promise(done=>setImmediate(done))
    assert.equal(f.requests.length,early?2:1)
    t.mock.timers.tick(1449)
    await new Promise(done=>setImmediate(done))
    assert.equal(f.requests.length,early?2:1)
    t.mock.timers.tick(1)
    await pending
    assert.equal(f.requests.length,2)
    assert.equal(f.requests[1].body,sdp)
  })
}

for(const parallelSession of [false,true]){
  test('slow camera with a 200 ms credential and 600 ms route posts at '+(parallelSession?1200:2000)+' ms',async t=>{
    t.mock.timers.enable({apis:['setTimeout','Date'],now:0})
    const events=[]
    let ready=false
    function gather(){
      events.push(['gather',Date.now()])
      setTimeout(()=>{
        ready=true
        const [pc]=f.peers
        if(pc.localDescription){
          pc.localDescription.sdp+=relayLine
          pc.onicecandidate()
        }
      },600)
    }
    const f=mockTake(t,{origin:local,parallelSession,gathering:true,
      camera:stream=>new Promise(done=>setTimeout(()=>done(stream),1200)),
      mint:()=>new Promise(done=>setTimeout(()=>done(Response.json(session)),200)),
      ice:config=>{if(config.iceCandidatePoolSize)gather()},
      offer:()=>{
        events.push(['offer',Date.now()])
        if(!ready)gather()
        return audio+(ready?relayLine:'')
      },
      call:()=>{events.push(['post',Date.now()]);return call()}
    })
    const pending=f.start()
    for(const step of [200,600,400,200,600]){
      t.mock.timers.tick(step)
      await new Promise(done=>setImmediate(done))
    }
    assert.deepEqual(events,parallelSession
      ?[['gather',200],['offer',1200],['post',1200]]
      :[['offer',1400],['gather',1400],['post',2000]])
    await pending
    assert.equal(f.peers.length,1)
    assert.equal(f.requests.length,2)
    assert.equal(f.requests[1].body,audio+relayLine)
  })
}

for(const cancel of [false,true]){
  test('desktop route gathering exits immediately on '+(cancel?'cancel':'completion'),async t=>{
    t.mock.timers.enable({apis:['setTimeout']})
    const f=mockTake(t,{origin:local,parallelSession:true,gathering:true})
    const pending=f.start()
    await new Promise(done=>setImmediate(done))
    const [pc]=f.peers
    assert.equal(f.requests.length,1)
    if(cancel)f.take.cancel()
    else{
      pc.localDescription.sdp='a=candidate:1 1 udp 1 192.0.2.1 5000 typ host\r\n'
      pc.iceGatheringState='complete'
      pc.onicegatheringstatechange()
    }
    await pending
    assert.equal(pc.onicegatheringstatechange,null)
    assert.equal(f.requests[1].url,cancel?local+'/api/session/release':calls)
    f.take.cancel()
    t.mock.timers.tick(60000)
    assert.equal(f.track.stops,1)
    assert.deepEqual(f.errors,[])
  })
}

for(const failure of ['timeout','peer','channel']){
  test('desktop '+failure+' before admission closes video once without reporting an internet outage',async t=>{
    t.mock.timers.enable({apis:['setTimeout']})
    const f=mockTake(t,{origin:local,parallelSession:true})
    await f.start()
    const [pc]=f.peers
    t.mock.timers.tick(19999)
    assert.deepEqual(f.errors,[])
    if(failure==='peer'){
      pc.connectionState='failed'
      pc.onconnectionstatechange()
    }else if(failure==='channel')f.channel.onerror()
    t.mock.timers.tick(1)
    f.channel.emit('session.admitted')
    t.mock.timers.tick(60000)
    assert.equal(f.errors.length,1)
    assert.match(f.errors[0],/video call/)
    assert.doesNotMatch(f.errors[0],/internet/i)
    assert.deepEqual(f.sent,[])
    assert.equal(f.track.stops,1)
    assert.equal(pc.closed,true)
    assert.deepEqual(f.requests.map(r=>r.url),[local+'/api/session',calls,calls+'/call_1',local+'/api/session/release'])
  })
}

test('open desktop connection can still be admitted after the connection deadline',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const f=mockTake(t,{origin:local,parallelSession:true})
  await f.start()
  f.channel.open()
  f.channel.emit('session.waiting',{queue_position:2})
  t.mock.timers.tick(25000)
  assert.deepEqual(f.sent,[])
  f.channel.emit('session.admitted')
  assert.deepEqual(f.sent.map(m=>m.type),['slr.start'])
  assert.deepEqual(f.errors,[])
  f.take.cancel()
})

test('shortcut requests one credential during camera startup but sends no offer until both are ready',async t=>{
  let allow
  const f=mockTake(t,{origin:local,parallelSession:true,camera:stream=>new Promise(done=>{allow=()=>done(stream)})})
  const pending=f.start()
  await f.start()
  await new Promise(done=>setImmediate(done))
  assert.deepEqual(f.requests.map(r=>r.url),[local+'/api/session'])
  assert.equal(f.peers.length,1)
  assert.deepEqual(f.peers[0].config,{iceServers:ice,iceCandidatePoolSize:1})
  assert.equal(f.peers[0].label,undefined)
  assert.equal(f.peers[0].localDescription,undefined)
  assert.deepEqual(f.order,[])
  assert.equal(f.constraints.length,1)
  allow()
  await pending
  assert.equal(f.peers.length,1)
  assert.deepEqual(f.requests.map(r=>r.url),[local+'/api/session',calls])
  assert.deepEqual(f.sent,[])
  f.take.cancel()
  assert.equal(f.requests.filter(r=>r.url.endsWith('/release')).length,1)
})

for(const cameraFirst of [true,false]){
  test('shortcut camera denial releases one lease even when camera resolves first = '+cameraFirst,async t=>{
    let deny,issue
    const f=mockTake(t,{origin:local,parallelSession:true,
      camera:()=>new Promise((_,reject)=>{deny=()=>reject(new DOMException('denied','NotAllowedError'))}),
      mint:()=>new Promise(done=>{issue=()=>done(Response.json(session))})})
    const pending=f.start()
    if(cameraFirst)deny()
    else issue()
    await new Promise(done=>setImmediate(done))
    if(cameraFirst)issue()
    else deny()
    await pending
    await new Promise(done=>setImmediate(done))
    assert.match(f.errors[0],/permission|denied/)
    assert.deepEqual(f.requests.map(r=>r.url),[local+'/api/session',local+'/api/session/release'])
    assert.equal(f.peers.length,cameraFirst?0:1)
    if(!cameraFirst)assert.equal(f.peers[0].closes,1)
    assert.deepEqual(f.order,[])
  })
}

test('cancel immediately closes the shortcut pool and stops a late camera',async t=>{
  const permission=Promise.withResolvers()
  const f=mockTake(t,{origin:local,parallelSession:true,camera:()=>permission.promise})
  const pending=f.start()
  await new Promise(done=>setImmediate(done))
  const [pc]=f.peers
  f.take.cancel()
  assert.equal(pc.closes,1)
  assert.deepEqual(f.requests.map(r=>r.url),[local+'/api/session',local+'/api/session/release'])
  permission.resolve(f.stream)
  await pending
  assert.equal(f.track.stops,1)
  assert.equal(pc.closes,1)
  assert.equal(f.requests.length,2)
  assert.deepEqual(f.order,[])
  assert.deepEqual(f.errors,[])
})

test('early reservation failure stops the late camera without an offer',async t=>{
  let allow
  const f=mockTake(t,{origin:local,parallelSession:true,
    camera:stream=>new Promise(done=>{allow=()=>done(stream)}),
    mint:()=>Response.json({error:'budget'},{status:429})})
  const pending=f.start()
  await new Promise(done=>setImmediate(done))
  assert.match(f.errors[0],/signing limit/)
  allow()
  await pending
  assert.equal(f.track.stops,1)
  assert.equal(f.requests.length,1)
  assert.equal(f.peers.length,0)
})

const interrupt=()=>{throw new TypeError('private detail')}
for(const [step,options,message,releases] of [
  ['session service',{mint:interrupt},/reach SignFlow/,0],
  ['malformed session',{mint:()=>new Response('private detail')},/Reopen SignFlow/,0],
  ['provider rejection',{mint:()=>Response.json({error:'provider'},{status:502})},/account access/,0],
  ['expired local access',{mint:()=>Response.json({error:'configuration'},{status:503})},/couldn’t connect to live signing/,0],
  ['ICE configuration',{ice:interrupt},/connect the camera/,1],
  ['local offer',{offer:interrupt},/start video/,1],
  ['unreachable call service',{call:interrupt},/reach Sign-Speak/,1],
  ['rejected offer',{call:()=>new Response('private detail',{status:403})},/start video/,1],
  ['invalid answer',{answer:interrupt},/connect video to Sign-Speak/,1]
]){
  test('Windows reports '+step+' safely and releases only issued leases',async t=>{
    const f=mockTake(t,{origin:local,...options})
    await f.start()
    assert.equal(f.errors.length,1)
    assert.match(f.errors[0],message)
    assert.doesNotMatch(f.errors[0],/private detail|one-use|WebRTC|HTTP|403|\bICE\b|provider key|IRIS/)
    assert.equal(f.track.stops,1)
    const sent=f.requests.filter(r=>r.url===local+'/api/session/release')
    assert.equal(sent.length,releases)
    if(releases){
      const [request]=sent
      assert.equal(request.keepalive,true)
      assert.equal(request.method,'POST')
      assert.equal(request.signal.aborted,false)
      assert.equal(request.headers.Authorization,'Bearer '+session.lease)
    }
  })
}

test('cancel before permission resolves stops the late stream before minting', async t=>{
  const f=mockTake(t)
  const pending=f.start()
  f.take.cancel()
  await pending
  assert.equal(f.track.stops,1)
  assert.deepEqual(f.requests,[])
  assert.deepEqual(f.errors,[])
})

test('cancel while minting releases a late lease without constructing a peer', async t=>{
  let finish
  const f=mockTake(t,{mint:()=>new Promise(resolve=>{finish=resolve})})
  const pending=f.start()
  await new Promise(resolve=>setImmediate(resolve))
  f.take.cancel()
  finish(Response.json(session))
  await pending
  assert.equal(f.track.stops,1)
  assert.equal(f.peers.length,0)
  assert.equal(f.requests[0].signal.aborted,true)
  assert.equal(f.requests[1].url,origin+'/api/session/release')
  assert.deepEqual(f.errors,[])
})

for(const [route,delay] of [['relay',0],['srflx',0],['host',250],[null,1450]]){
  test('offer with '+route+' route leaves at '+delay+' ms and forwards later candidates once',async t=>{
    t.mock.timers.enable({apis:['setTimeout']})
    const f=mockTake(t,{gathering:true})
    const pending=f.start()
    const flush=()=>new Promise(resolve=>setImmediate(resolve))
    await flush()
    const [pc]=f.peers
    pc.localDescription.sdp='a=ice-ufrag:x\r\na=ice-pwd:y\r\nm=video 9 UDP 99\r\na=mid:0\r\n'
    const candidate='candidate:1 1 udp 1 192.0.2.1 20000 typ '+route
    if(route){
      pc.localDescription.sdp+='a='+candidate+'\r\n'
      pc.onicecandidate({candidate:{candidate,sdpMid:'0'}})
    }
    if(delay){
      t.mock.timers.tick(delay-1)
      await flush()
      assert.equal(f.requests.length,1)
      t.mock.timers.tick(1)
    }
    await flush()
    assert.equal(f.requests.length,2)
    await pending
    assert.equal(f.requests[1].body,pc.localDescription.sdp)
    if(route)pc.onicecandidate({candidate:{candidate,sdpMid:'0'}})
    pc.onicecandidate({candidate:{candidate:'candidate:late',sdpMid:'0'}})
    pc.onicecandidate({candidate:null})
    await flush()
    assert.deepEqual(f.requests.slice(2).map(r=>r.method),['PATCH','PATCH'])
    assert.match(f.requests[2].body,/a=candidate:late/)
    assert.doesNotMatch(f.requests[2].body,/a=candidate:1 /)
    assert.match(f.requests[3].body,/a=end-of-candidates/)
    assert.deepEqual(f.sent,[])
    f.take.cancel()
    assert.equal(f.requests.filter(r=>r.url===calls).length,1)
  })
}

test('cancel during ICE collection never posts partial SDP', async t=>{
  const f=mockTake(t,{gathering:true})
  const pending=f.start()
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(f.requests.length,1)
  f.take.cancel()
  await pending
  assert.equal(f.peers[0].closed,true)
  assert.equal(f.track.stops,1)
  assert.ok(!f.requests.some(r=>r.url===calls))
  assert.deepEqual(f.errors,[])
})

test('finished ICE gathering permits SDP, then cancel discards all late events', async t=>{
  const f=mockTake(t,{gathering:true})
  const pending=f.start()
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(f.requests.length,1)
  const [pc]=f.peers
  pc.iceGatheringState='complete'
  pc.onicegatheringstatechange()
  await pending
  f.channel.emit('session.admitted')
  assert.deepEqual(f.sent,[])
  f.channel.open()
  assert.equal(f.sent.length,1)
  f.take.cancel()
  f.channel.emit('slr.transcript.done',{item_id:'one',text:'late'})
  f.channel.emit('error')
  assert.deepEqual(f.finals,[])
  assert.deepEqual(f.errors,[])
  assert.equal(f.requests.filter(r=>r.method==='DELETE').length,1)
  assert.equal(f.track.stops,1)
})

for(const [label,action,expected] of [
  ['offline',f=>f.win.dispatchEvent(new Event('offline')),/Offline/],
  ['camera loss',f=>f.track.onended(),/Camera disconnected/],
  ['peer failure',f=>{f.peers[0].connectionState='failed';f.peers[0].onconnectionstatechange()},/Connection lost/],
  ['channel failure',f=>f.channel.onerror(),/Connection lost/],
  ['provider failure',f=>f.channel.emit('error',{error:{code:'insufficient_credits'}}),/credits/],
  ['empty translation',f=>f.channel.emit('slr.transcript.done',{item_id:'1',text:''}),/No translation/],
  ['malformed event',f=>f.channel.onmessage({data:'invalid'}),/read the translation/],
  ['page exit',f=>f.win.dispatchEvent(new Event('pagehide')),null]
]){
  test(label+' shuts down camera and peer without emitting a draft',async t=>{
    const f=mockTake(t)
    await f.start()
    f.channel.open()
    f.channel.emit('session.admitted')
    action(f)
    if(expected)assert.match(f.errors[0],expected)
    else assert.deepEqual(f.errors,[])
    assert.equal(f.track.stops,1)
    assert.equal(f.peers[0].closed,true)
    assert.equal(f.channel.readyState,'closed')
    assert.equal(f.requests.filter(r=>r.method==='DELETE').length,1)
    assert.deepEqual(f.finals,[])
  })
}

for(const [code,message] of [
  ['quota_exceeded',/usage limit/],['rate_limited',/Too many/],['insufficient_credits',/credits/],
  ['access',/access code/],['budget',/signing limit/],['busy',/another signing session/i]
]){
  test('session failure '+code+' is actionable and stops capture', async t=>{
    const f=mockTake(t,{mint:()=>Response.json({error:code},{status:429})})
    await f.start()
    assert.match(f.errors[0],message)
    assert.equal(f.track.stops,1)
    assert.deepEqual(f.peers,[])
    assert.deepEqual(f.finals,[])
  })
}

for(const location of ['https://other.example/v1/realtime/calls/wrong','/v1/realtime/calls/','/v1/files/other']){
  test('an invalid call location never receives DELETE: '+location,async t=>{
    const f=mockTake(t,{call:()=>new Response('answer',{status:201,headers:{location}})})
    await f.start()
    assert.match(f.errors[0],/verify the video connection/)
    assert.ok(!f.requests.some(r=>r.method==='DELETE'))
    assert.equal(f.track.stops,1)
    assert.equal(f.requests.at(-1).url,origin+'/api/session/release')
  })
}

test('automatic take limit and finalization timeout stop capture, then abandon the connection', async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const f=mockTake(t)
  await f.start()
  f.channel.open()
  f.channel.emit('session.admitted')
  t.mock.timers.tick(45001)
  assert.equal(f.track.stops,1)
  assert.match(f.status.at(-1),/finalizing/)
  t.mock.timers.tick(18001)
  assert.match(f.errors[0],/timed out/)
  assert.deepEqual(f.finals,[])
  assert.equal(f.peers[0].closed,true)
})

test('Nova hears multiple follow-ups beyond 45 seconds on a single live camera and lease',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const f=mockTake(t,{followUps:true})
  await f.start()
  f.channel.open()
  f.channel.emit('session.admitted')
  t.mock.timers.tick(90000)
  assert.deepEqual(f.sent.map(m=>m.type),['slr.start'])
  for(const item_id of ['A','B']){
    f.channel.emit('slr.transcript.delta',{item_id,text:'After that'})
    f.take.stop()
    f.channel.emit('slr.stopped')
    f.channel.emit('slr.transcript.done',{item_id,text:item_id})
    f.channel.emit('slr.transcript.done',{item_id,text:'stale'})
    t.mock.timers.tick(60000)
    assert.equal(f.track.stops,0)
  }
  assert.deepEqual(f.finals,['A','B'])
  assert.deepEqual(f.sent.map(m=>m.type),['slr.start','slr.stop','slr.start','slr.stop','slr.start'])
  assert.equal(f.requests.filter(r=>r.url===origin+'/api/session').length,1)
  f.take.cancel()
  assert.equal(f.track.stops,1)
  assert.equal(f.requests.filter(r=>r.url.endsWith('/release')).length,1)
})

for(const buffered of [true,false]){
  test('Windows dictation continues for ten minutes until explicit Finish, buffered '+buffered,async t=>{
    t.mock.timers.enable({apis:['setTimeout']})
    const f=buffered?bufferedTake(t,{manualFinish:true}):mockTake(t,{manualFinish:true,origin:local})
    await f.start()
    f.ready?.()
    f.channel.open()
    f.channel.emit('session.admitted')
    t.mock.timers.tick(600000)
    assert.deepEqual(f.errors,[])
    assert.equal(f.track.stops,0)
    assert.deepEqual(f.sent.map(m=>m.type),['slr.start'])
    f.take.stop()
    f.drained?.()
    await flush()
    assert.equal(f.track.stops,1)
    assert.deepEqual(f.sent.map(m=>m.type),['slr.start','slr.stop'])
    f.channel.emit('slr.transcript.done',{item_id:'one',text:'The entire message.'})
    assert.deepEqual(f.finals,['The entire message.'])
  })
}
