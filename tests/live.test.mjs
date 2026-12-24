import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {Live} from '../packages/media/live.ts'

const origin = 'https://signflow.example'
const calls = 'https://api.sign-speak.com/v1/realtime/calls'
const access = randomUUID()
const ice = [{urls:'stun:relay.example'}]
const session = {secret:'one-use',ice,lease:randomUUID()}
const call = () => new Response('answer',{status:201,headers:{Location:'/v1/realtime/calls/call_1'}})

function mockTake(t,opts={}) {
  const requests=[], sent=[], order=[], constraints=[], status=[], previews=[], deltas=[], finals=[], errors=[]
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
    constructor(config){ this.config=config; peers.push(this) }
    createDataChannel(label){ this.label=label; return channel }
    addTransceiver(kind,config){ order.push([kind,config]) }
    addTrack(track,stream){ order.push([track,stream]) }
    async createOffer(){ return {type:'offer',sdp:'offer'} }
    async setLocalDescription(desc){ this.localDescription=desc }
    async setRemoteDescription(desc){ this.remoteDescription=desc }
    close(){ this.closed=true }
  }
  const api = async (url,request)=>{
    requests.push({url,...request})
    if(url===origin+'/api/session') return opts.mint?opts.mint():Response.json(session)
    if(url===calls) return opts.call?opts.call():call()
    return new Response(null,{status:204})
  }
  const win = new EventTarget()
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
    status:value=>status.push(value), preview:value=>previews.push(value),
    delta:value=>deltas.push(value), final:value=>finals.push(value), failed:value=>errors.push(value)
  })
  // Ensure a failed assertion can't leave a take timer running.
  const start=()=>take.start(origin,access)
  return {take,start,requests,sent,order,constraints,status,previews,deltas,finals,errors,track,stream,channel,peers,win}
}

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
  assert.match(f.status.at(-1),/queue 3/)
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

test('camera permission denied incurs no API request', async t=>{
  const f=mockTake(t,{camera(){ throw new DOMException('denied','NotAllowedError') }})
  await f.start()
  assert.match(f.errors[0],/permission|denied/)
  assert.deepEqual(f.requests,[])
  assert.deepEqual(f.finals,[])
})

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
  ['malformed event',f=>f.channel.onmessage({data:'invalid'}),/recognition event/],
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
  ['quota_exceeded',/quota/],['rate_limited',/Too many/],['insufficient_credits',/credits/],
  ['access',/access code/],['budget',/allowance/],['busy',/reserved/]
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
    assert.match(f.errors[0],/location/)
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
