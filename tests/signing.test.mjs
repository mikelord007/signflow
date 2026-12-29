import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import worker,{SigningLedger} from '../apps/signing/worker.mjs'
import {connectShared} from '../apps/desktop/local-proxy.cjs'

const endpoint='https://signing.example'
const origin='app://signflow'
const network='192.0.2.1'
const key=randomUUID()
const relay={urls:['turn:relay.example'],username:'temporary',credential:'temporary'}
const success=n=>Response.json({
  client_secret:{value:'one-use-'+n,extra:key},ice_servers:[{...relay,extra:key}],extra:key
})

// Route the real desktop proxy through the Worker and its SQLite statements.
// All requests stay in this process. Only the provider is replaced.
function fixture(t,settings={},provider=success){
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const events=[],outbound=[],internal=[]
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    events.push('mint')
    outbound.push({url,...init})
    return provider(outbound.length)
  })
  const storage={
    sql:{exec:(sql,...args)=>db.prepare(sql).all(...args)},
    transactionSync(fn){
      db.exec('BEGIN IMMEDIATE')
      try{
        const result=fn()
        db.exec('COMMIT')
        return result
      }catch(error){
        db.exec('ROLLBACK')
        throw error
      }
    },
    async sync(){events.push('sync')}
  }
  const config={SIGN_SPEAK_API_KEY:key,SIGNFLOW_TAKES:'100',SIGNFLOW_PROVIDER_CAP_CONFIRMED:'yes',...settings}
  let ledger
  const restart=()=>{ledger=new SigningLedger({storage},config)}
  restart()
  const env={LEDGER:{
    idFromName:name=>name,
    get:id=>({fetch(url,options){
      internal.push({id,url,...options})
      return ledger.fetch(new Request(url,options))
    }})
  }}
  function post(path='session',{client=randomUUID(),ip=network,method='POST',headers={},body}={}){
    return worker.fetch(new Request(endpoint+'/desktop/'+path,{method,body,headers:{
      Origin:origin,'X-SignFlow-Client':client,'CF-Connecting-IP':ip,...headers
    }}),env)
  }
  const release=(client,lease)=>post('session/release',{client,headers:{Authorization:'Bearer '+lease}})
  function desktop(){
    const calls=[]
    const send=connectShared(endpoint,(url,init)=>{
      calls.push({url,...init})
      const request=new Request(url,init)
      request.headers.set('CF-Connecting-IP',network)
      return worker.fetch(request,env)
    })
    return {
      calls,
      status:()=>send(new Request(origin+'/api/local/status',{method:'POST'}),false),
      take:()=>send(new Request(origin+'/api/session',{method:'POST'}),true),
      release:lease=>send(new Request(origin+'/api/session/release',{
        method:'POST',headers:{Authorization:'Bearer '+lease}
      }),false)
    }
  }
  return {post,release,desktop,restart,db,config,outbound,internal,events,storage}
}
async function failure(pending,status,error){
  const response=await pending
  assert.equal(response.status,status)
  assert.equal(response.headers.get('Cache-Control'),'no-store')
  assert.deepEqual(await response.json(),{error})
}
async function take(pending){
  const response=await pending
  assert.equal(response.status,200)
  assert.equal(response.headers.get('Cache-Control'),'no-store')
  const body=await response.json()
  assert.match(body.lease,/^[a-f0-9-]{36}$/)
  assert.match(body.secret,/^one-use-\d+$/)
  assert.deepEqual(body,{secret:body.secret,lease:body.lease,ice:[relay]})
  return body.lease
}

test('anonymous status and starts require confirmed provider limits, a key and a finite budget',async t=>{
  const f=fixture(t)
  for(const [field,bad] of [
    ['SIGN_SPEAK_API_KEY',['','tiny',undefined]],['SIGNFLOW_PROVIDER_CAP_CONFIRMED',['no',undefined]],
    ['SIGNFLOW_TAKES',['0','unlimited','1.5','-1','1000000000',undefined]]
  ]){
    const good=f.config[field]
    for(const value of bad){
      f.config[field]=value
      await failure(f.post('status'),503,'configuration')
      await failure(f.post(),503,'configuration')
    }
    f.config[field]=good
  }
  const status=await f.post('status')
  assert.equal(status.status,200)
  assert.equal(status.headers.get('X-SignFlow-Models'),'iris.5.glimpse,iris.5.glance,iris.5.view,iris.5.gaze')
  assert.deepEqual(await status.json(),{remaining:null})
  assert.equal(f.outbound.length,0)
  assert.equal(f.db.prepare('SELECT used FROM account').get().used,0)
})

test('rejects invalid desktop requests before reaching shared storage or the provider',async t=>{
  const f=fixture(t)
  for(const [path,options] of [
    ['session',{method:'GET'}],['session',{method:'OPTIONS'}],['session?extra=1'],['avatar'],
    ['session',{client:'not-an-id'}],['session',{ip:''}],['session',{headers:{Origin:'https://unknown.example'}}],
    ['session',{headers:{Authorization:'Bearer '+randomUUID()}}],['status',{headers:{Authorization:'Bearer wrong'}}],
    ['session',{body:'{"session":{}}'}],['session',{headers:{'Transfer-Encoding':'chunked'}}],
    ['session',{headers:{'Content-Length':'1'}}],['session',{body:'abc',headers:{'Content-Length':'0'}}],
    ['session/release'],['session/release',{headers:{Authorization:'Bearer invalid'}}]
  ])await failure(f.post(path,options),403,'access')
  assert.equal(f.internal.length,0)
  assert.equal(f.outbound.length,0)
})

test('only session starts can select an exact desktop model and bad choices never reserve capacity',async t=>{
  const f=fixture(t,{SIGNFLOW_TAKES:'5'})
  const select=model=>({'X-SignFlow-Model':model})
  for(const bad of ['', 'glance','iris.5.View','iris.5.gaze, iris.5.view','slr.4.md','{"fps":60}'])
    await failure(f.post('session',{headers:select(bad)}),400,'invalid_request')
  await failure(f.post('status',{headers:select('iris.5.view')}),400,'invalid_request')
  await failure(f.post('session/release',{headers:{Authorization:'Bearer '+randomUUID(),...select('iris.5.glance')}}),400,'invalid_request')
  assert.equal(f.internal.length,0)
  assert.equal(f.outbound.length,0)
  const models=['iris.5.glimpse','iris.5.glance','iris.5.view','iris.5.gaze']
  await Promise.all(models.map(async model=>{
    const response=await f.post('session',{headers:select(model)})
    assert.equal(response.status,200)
    const body=await response.json()
    assert.deepEqual(body,{secret:body.secret,lease:body.lease,ice:[relay],model})
    const index=Number(body.secret.slice('one-use-'.length))-1
    assert.deepEqual(JSON.parse(f.outbound[index].body),{session:{modalities:['slr'],
      slr:{model,fps:30,interim:{model:'iris.5.glimpse',rate_hz:3}}}})
  }))
  await take(f.post())
  assert.equal(JSON.parse(f.outbound.at(-1).body).session.slr.model,'iris.5.view')
  await failure(f.post(),429,'budget')
  assert.equal(f.outbound.length,5)
})

test('two app instances share capacity without login and release only their own current leases',async t=>{
  const f=fixture(t)
  const a=f.desktop(),b=f.desktop()
  assert.equal((await (await a.status()).json()).remaining,null)
  assert.equal(f.internal.length,0)
  const [one,two]=await Promise.all([take(a.take()),take(b.take())])
  assert.notEqual(one,two)
  const id=a.calls[0].headers['X-SignFlow-Client']
  const other=b.calls[0].headers['X-SignFlow-Client']
  assert.notEqual(id,other)
  assert.deepEqual(a.calls[0].headers,{Origin:origin,'X-SignFlow-Client':id})
  assert.equal(a.calls[0].body,undefined)
  assert.equal(a.calls[0].url,endpoint+'/desktop/session')
  assert.equal((await a.release(two)).status,403)
  assert.equal((await f.release(id,two)).status,204)
  await failure(b.take(),429,'busy')
  assert.equal((await a.release(one)).status,204)
  assert.equal((await a.release(one)).status,403)
  const next=await take(a.take())
  assert.notEqual(next,one)
  assert.equal((await f.release(id,one)).status,204)
  await failure(a.take(),429,'busy')
  assert.equal((await a.release(next)).status,204)
  assert.equal((await b.release(two)).status,204)
  const last=await take(b.take())
  assert.equal((await b.release(two)).status,403)
  assert.equal((await b.release(last)).status,204)
  assert.equal(new Set([one,two,next,last]).size,4)
  assert.equal(f.outbound.length,4)
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM slots').get().n,0)
  assert(f.internal.every(r=>r.id==='desktop-v1'))
  for(const call of f.outbound){
    assert.equal(call.url,'https://api.sign-speak.com/v1/realtime/client_secrets')
    assert.equal(call.method,'POST')
    assert.equal(call.redirect,'error')
    assert.deepEqual(call.headers,{Authorization:'Bearer '+key,'Content-Type':'application/json'})
    assert.deepEqual(JSON.parse(call.body),{session:{modalities:['slr'],
      slr:{model:'iris.5.view',interim:{model:'iris.5.glimpse',rate_hz:3},fps:30}}})
  }
})

test('reservations persist across object restarts, stale slots expire without refund, private data stays out of storage',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.now()})
  const f=fixture(t,{SIGNFLOW_TAKES:'2'})
  const client=randomUUID()
  const first=await take(f.post('session',{client}))
  assert.deepEqual(f.events,['sync','mint'])
  for(const table of ['slots','recent','account']){
    const rows=JSON.stringify(f.db.prepare('SELECT * FROM '+table).all())
    for(const raw of [network,key,first,'one-use-1','temporary'])assert(!rows.includes(raw))
  }
  f.restart()
  t.mock.timers.tick(134999)
  await failure(f.post('session',{client}),429,'busy')
  t.mock.timers.tick(1)
  const second=await take(f.post('session',{client}))
  assert.equal((await f.release(client,second)).status,204)
  f.restart()
  await failure(f.post(),429,'budget')
  assert.equal(f.outbound.length,2)
})

test('concurrent anonymous reservations stop at eight and neither collisions nor failed sync contact the provider',async t=>{
  const f=fixture(t)
  const clients=Array.from({length:9},()=>randomUUID())
  const responses=await Promise.all(clients.map(client=>f.post('session',{client})))
  assert.equal(responses.filter(r=>r.status===200).length,8)
  await failure(responses.find(r=>r.status!==200),429,'rate_limited')
  const i=responses.findIndex(r=>r.ok)
  const slot=await take(responses[i])
  await failure(f.post('session',{client:clients[i]}),429,'busy')
  await f.release(clients[i],slot)
  f.storage.sync=async()=>{throw Error('storage unavailable')}
  await failure(f.post(),503,'unavailable')
  assert.equal(f.outbound.length,8)
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM slots').get().n,7)
})

test('network and global minute windows survive client rotation and reset after one minute',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.now()})
  const f=fixture(t)
  for(let i=1;i<=3;i++){
    const ip='192.0.2.'+i
    for(let n=0;n<20;n++){
      const client=randomUUID()
      const lease=await take(f.post('session',{client,ip}))
      assert.equal((await f.release(client,lease)).status,204)
    }
    f.restart()
    await failure(f.post('session',{ip}),429,'rate_limited')
  }
  const fresh={ip:'192.0.2.4'}
  t.mock.timers.tick(59999)
  await failure(f.post('session',fresh),429,'rate_limited')
  assert.equal(f.outbound.length,60)
  t.mock.timers.tick(1)
  await take(f.post('session',fresh))
  assert.equal(f.outbound.length,61)
})

test('provider failures consume budget, free the slot, and cannot disclose credentials or response details',async t=>{
  const cases=[
    [()=>Response.json({error:{code:'quota_exceeded',message:key}},{status:429}),429,'quota_exceeded'],
    [()=>new Response(key,{status:429}),429,'rate_limited'],
    [()=>new Response(key,{status:402}),402,'insufficient_credits'],
    [()=>new Response(key,{status:500}),502,'provider'],
    [()=>new Response('malformed'),502,'contract'],
    [()=>Response.json({client_secret:{value:key},ice_servers:[]}),502,'contract'],
    [()=>Response.json({client_secret:{value:'temporary'},ice_servers:[{...relay,credential:key}]}),502,'contract'],
    [()=>{throw Error(key)},503,'unavailable']
  ]
  const f=fixture(t,{SIGNFLOW_TAKES:String(cases.length)},n=>cases[n-1][0]())
  const client=randomUUID()
  for(const [,status,error] of cases)await failure(f.post('session',{client}),status,error)
  await failure(f.post('session',{client}),429,'budget')
  assert.equal(f.outbound.length,cases.length)
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM slots').get().n,0)
})
