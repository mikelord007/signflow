import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {createServer} from 'node:http'
import {createPhoneBroker} from '../apps/api/phone.mjs'
import {server} from '../apps/api/server.mjs'

const web='https://signflow.invalid', desktop='app://signflow'
const env={SIGNFLOW_ORIGIN:web,SIGNFLOW_ALLOWED_ORIGINS:desktop}
const access='writer-test-access-fixture'
async function fixture(t){
  let clock=0
  const broker=createPhoneBroker(env,header=>header==='Bearer '+access?'judge':null,()=>clock)
  const app=createServer(broker.handle)
  app.listen(0,'127.0.0.1')
  await once(app,'listening')
  t.after(()=>{broker.close();app.close()})
  async function request(token,origin,action,data={},expected=200,path='/api/phone'){
    const headers={origin,'Content-Type':'application/json'}
    if(token)headers.Authorization='Bearer '+token
    const r=await fetch('http://127.0.0.1:'+app.address().port+path,{
      method:'POST',headers,body:JSON.stringify({action,...data})})
    const body=await r.json()
    assert.equal(r.status,expected,action+' '+body.error)
    assert.equal(r.headers.get('cache-control'),'no-store')
    return body
  }
  function create(){return request(access,desktop,'create',{device:'Windows'})}
  function join(code,expected=200){return request(null,web,'join',{device:'Android',code},expected)}
  function consume(person,origin=web){return broker.consume('Bearer '+person.token,origin)}
  function as(person,action,data,expected){
    return request(person.token,person.code?desktop:web,action,data,expected)
  }
  async function pair(){
    const w=await create(), p=await join(w.code)
    await as(w,'confirm',{verify:p.verify})
    await as(p,'confirm',{verify:p.verify})
    return {w,p}
  }
  return {request,create,join,as,consume,pair,advance:ms=>clock+=ms}
}

test('phone link requires a writer code, origin, matching prompt and both confirmations',async t=>{
  const {request,create,join,as,consume}=await fixture(t)
  await request(null,desktop,'create',{},401)
  await request(access,'https://other.invalid','create',{},403)
  await request(access,desktop,'create',{},400,'/api/phone?bad=query')
  const w=await create()
  assert.match(w.code,/^\d{8}$/)
  await request(null,desktop,'join',{code:w.code},403)
  const p=await join(w.code)
  assert.match(p.verify,/^\d{6}$/)
  assert.equal(p.other,w.name)
  assert.match(p.name,/Android/)
  await join(w.code,410)
  const check=await as(w,'poll')
  assert.equal(check.verify,p.verify)
  assert.equal(check.other,p.name)
  assert.equal(consume(p),null)
  await as(p,'confirm',{verify:p.verify})
  assert.equal(consume(p),null)
  await as(p,'confirm',{verify:p.verify},409)
  await as(p,'update',{kind:'delta',seq:1,text:'early'},409)
  await as(w,'confirm',{verify:p.verify})
  assert.equal(consume(w,desktop),null)
  assert.equal(consume(p,desktop),null)
  assert.equal(consume(p),'judge')
  assert.equal(consume(p),null)
})

test('wrong, reused, expired and abandoned codes cannot authorize a take',async t=>{
  const {create,join,as,consume,advance}=await fixture(t)
  const first=await create()
  for(let i=0;i<20;i++){
    advance(6000)
    await as(first,'poll',{},i===19?410:200)
  }
  await join(first.code,410)
  const w=await create(),p=await join(w.code)
  await as(w,'confirm',{verify:'wrong'},410)
  assert.equal(consume(p),null)
  await as(p,'poll',{},410)
  await join(w.code,410)
  const abandoned=await create()
  advance(8001)
  await join(abandoned.code,410)
})

test('ordered events remain scoped to a single pair and a final is delivered once',async t=>{
  const {pair,as,consume,request}=await fixture(t)
  const {p,w}=await pair(),other=await pair()
  assert.equal(consume(p),'judge')
  assert.equal(consume(other.p),'judge')
  const delta={kind:'delta',seq:1,text:'I might come.'}
  await request(w.token,web,'poll',{},410)
  await as(w,'update',delta,409)
  await as(p,'update',{...delta,video:'unexpected'},400)
  await as(p,'update',{...delta,text:'x'.repeat(40000)},413)
  await as(p,'update',{...delta,seq:2},409)
  await as(p,'update',delta)
  await as(p,'update',delta,409)
  const otherView=await as(other.w,'poll')
  assert.deepEqual(otherView.events,[])
  const writerView=await as(w,'poll')
  assert.deepEqual(writerView.events,[{kind:'delta',text:delta.text}])
  assert.equal(writerView.status,'signing')
  assert.deepEqual((await as(w,'poll')).events,[])
  await as(w,'finish')
  assert.equal((await as(p,'poll')).finish,true)
  await as(p,'update',{seq:2,kind:'status',status:'finalizing'})
  assert.equal((await as(w,'poll')).status,'finalizing')
  await as(p,'update',{seq:3,kind:'final',text:'I can come.'})
  await as(p,'update',{...delta,seq:4},409)
  assert.deepEqual((await as(w,'poll')).events,[{kind:'final',text:'I can come.'}])
  await as(w,'poll',{},410)
  await as(p,'poll',{},410)
  assert.deepEqual((await as(other.w,'poll')).events,[])
})

test('disconnect, heartbeat loss, timeout and cancellation drop late results',async t=>{
  const {pair,as,consume,advance}=await fixture(t)
  const final={seq:1,kind:'final',text:'Late'}
  const a=await pair()
  consume(a.p)
  await as(a.w,'close')
  await as(a.p,'update',final,410)
  const b=await pair()
  consume(b.p)
  await as(b.p,'update',final)
  await as(b.p,'close')
  await as(b.w,'poll',{},410)
  const c=await pair()
  advance(8000)
  assert.equal(consume(c.p),null)
  const d=await pair()
  for(let i=1;i<=30;i++){
    advance(6000)
    for(const side of [d.w,d.p])await as(side,'poll',{},i===30?410:200)
  }
})

test('unsuccessful phone joins are bounded and do not spend a take',async t=>{
  const {create,join,advance}=await fixture(t)
  const w=await create()
  for(let i=0;i<6;i++)await join('invalid',400)
  await join(w.code,429)
  advance(60000)
  const fresh=await create()
  await join(fresh.code)
})

test('the real API grants one scoped session and charges only the correct pool',async t=>{
  let calls=0
  const app=server({...env,SIGNFLOW_JUDGE_CODE:access,SIGNFLOW_JUDGE_TAKES:'1',
    SIGNFLOW_TAKES:'0',SIGNFLOW_LEDGER:':memory:',SIGNFLOW_PROVIDER_CAP_CONFIRMED:'yes',
    SIGN_SPEAK_API_KEY:'mock-server-only'},async(url,opts)=>{
    assert.equal(url,'https://api.sign-speak.com/v1/realtime/client_secrets')
    assert.equal(opts.headers.Authorization,'Bearer mock-server-only')
    calls++
    return Response.json({client_secret:{value:'fixture-call'},ice_servers:[]})
  })
  app.listen(0,'127.0.0.1')
  await once(app,'listening')
  t.after(()=>app.close())
  const post=async(token,payload,path='/api/phone',expected=200)=>{
    const r=await fetch('http://127.0.0.1:'+app.address().port+path,{
      method:'POST',headers:{origin:web,'Content-Type':'application/json',
        ...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(payload)})
    assert.equal(r.status,expected)
    return r.json()
  }
  const link=async()=>{
    const writer=await post(access,{action:'create'})
    const phone=await post(null,{action:'join',code:writer.code})
    const confirm={action:'confirm',verify:phone.verify}
    await post(writer.token,confirm)
    await post(phone.token,confirm)
    return {writer,phone}
  }
  const {writer,phone}=await link()
  assert.equal(calls,0)
  await post(writer.token,undefined,'/api/session',401)
  await post(phone.token,{text:'No avatar access'},'/api/avatar',401)
  assert.equal((await post(phone.token,undefined,'/api/session')).secret,'fixture-call')
  await post(phone.token,undefined,'/api/session',401)
  const next=await link()
  assert.equal((await post(next.phone.token,undefined,'/api/session',429)).error,'budget')
  assert.equal(calls,1)
})
