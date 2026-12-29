import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {server} from '../apps/api/server.mjs'

async function fixture(t,overrides={},provider){
  const access=randomUUID(), judge=randomUUID()
  const config={
    SIGNFLOW_ORIGIN:'app://signflow',SIGNFLOW_LOCAL_ONLY:'yes',SIGNFLOW_LEDGER:':memory:',
    SIGNFLOW_PROVIDER_CAP_CONFIRMED:'yes',SIGN_SPEAK_API_KEY:'test-only',
    SIGNFLOW_ACCESS_CODE:access,SIGNFLOW_TAKES:'unlimited',
    SIGNFLOW_JUDGE_CODE:judge,SIGNFLOW_JUDGE_TAKES:'unlimited',...overrides
  }
  let calls=0
  const app=server(config,async()=>{
    calls++
    if(provider)return provider(calls)
    return Response.json({client_secret:{value:'test-secret'},ice_servers:[]})
  })
  app.listen(0,'127.0.0.1')
  await once(app,'listening')
  t.after(()=>new Promise(resolve=>app.close(resolve)))
  const post=(path='/api/session',token=access)=>fetch('http://127.0.0.1:'+app.address().port+path,{
    method:'POST',headers:{Origin:config.SIGNFLOW_ORIGIN,Authorization:'Bearer '+token}
  })
  return {post,judge,calls:()=>calls}
}

const status='/api/local/status'
const release='/api/session/release'
for(const budget of ['unlimited','20']){
  test('20 local starts and releases in the same second respect the '+budget+' lifetime budget',async t=>{
    t.mock.timers.enable({apis:['Date'],now:Date.now()})
    const {post,judge,calls}=await fixture(t,{SIGNFLOW_TAKES:budget})
    const remaining=i=>budget==='unlimited'?null:20-i
    assert.equal((await post(status,judge)).status,401)
    assert.deepEqual(await (await post('/api/session',judge)).json(),{error:'budget'})
    for(let i=0;i<20;i++){
      assert.deepEqual(await (await post(status)).json(),{remaining:remaining(i)})
      const res=await post()
      assert.equal(res.status,200)
      const {lease}=await res.json()
      assert.equal((await post(release,lease)).status,204)
    }
    assert.deepEqual(await (await post(status)).json(),{remaining:remaining(20)})
    if(budget!=='unlimited')assert.deepEqual(await (await post()).json(),{error:'budget'})
    assert.equal(calls(),20)
  })
}

test('local auth throttling cannot strand a real lease or exclude its owner',async t=>{
  const {post,calls}=await fixture(t)
  for(let i=0;i<15;i++){
    assert.equal((await post('/api/session',randomUUID())).status,401)
    assert.equal((await post(release,randomUUID())).status,204)
  }
  assert.equal((await post('/api/session',randomUUID())).status,429)
  assert.equal((await post(release,randomUUID())).status,429)
  assert.equal(calls(),0)
  const pair=await Promise.all([post(),post()])
  const [first,second]=pair.sort((a,b)=>a.status-b.status)
  assert.equal(first.status,200)
  assert.equal(second.status,429)
  assert.deepEqual(await second.json(),{error:'busy'})
  const {lease}=await first.json()
  assert.equal((await (await post(status)).json()).waiting,'busy')
  assert.equal((await post(release,lease)).status,204)
  assert.deepEqual(await (await post(status)).json(),{remaining:null})
  const next=await (await post()).json()
  assert.equal((await post(release,lease)).status,429)
  assert.deepEqual(await (await post()).json(),{error:'busy'})
  assert.equal((await post(release,next.lease)).status,204)
  assert.equal(calls(),2)
})

test('provider limits and failures free the local lease but still count against the budget',async t=>{
  const responses=[
    [429,'rate_limited'],[429,'quota_exceeded'],[402,'insufficient_credits'],[502,'provider']
  ]
  const {post,calls}=await fixture(t,{SIGNFLOW_TAKES:'5'},n=>{
    if(n===5)return Response.json({client_secret:{value:'temporary'},ice_servers:[]})
    const [status,code]=responses[n-1]
    return Response.json({error:{code,message:'private detail'}},{status})
  })
  for(const [statusCode,error] of responses){
    const res=await post()
    assert.equal(res.status,statusCode)
    assert.deepEqual(await res.json(),{error})
    assert.deepEqual(await (await post(status)).json(),{remaining:5-calls()})
  }
  const {lease}=await (await post()).json()
  assert.equal((await post(release,lease)).status,204)
  assert.deepEqual(await (await post()).json(),{error:'budget'})
  assert.equal(calls(),5)
})

test('even a local broker keeps the judge pool throttled',async t=>{
  const {post,judge,calls}=await fixture(t,{SIGNFLOW_JUDGE_TAKES:'10'})
  for(let i=0;i<3;i++){
    const {lease}=await (await post('/api/session',judge)).json()
    assert.equal((await post(release,lease)).status,204)
  }
  assert.deepEqual(await (await post('/api/session',judge)).json(),{error:'rate_limited'})
  assert.equal(calls(),3)
})

test('unlimited fails closed for hosted clients, unconfirmed caps and invalid settings',async t=>{
  for(const [config,code] of [
    [{SIGNFLOW_LOCAL_ONLY:'no',SIGNFLOW_ORIGIN:'https://practice.example'},429],
    [{SIGNFLOW_PROVIDER_CAP_CONFIRMED:'no'},503],
    [{SIGNFLOW_TAKES:'Infinity'},429],
    [{SIGNFLOW_TAKES:'unlimited!'},429]
  ]){
    const {post,calls}=await fixture(t,config)
    assert.equal((await post()).status,code)
    assert.ok(!(await post('/api/local/status')).ok)
    assert.equal(calls(),0)
  }
})
