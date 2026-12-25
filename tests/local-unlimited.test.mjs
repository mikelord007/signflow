import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {server} from '../apps/api/server.mjs'

async function fixture(t,overrides={}){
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

test('local unlimited attempts still require access, a free lease, and room in the rate limit',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.now()})
  const {post,judge,calls}=await fixture(t)
  const status='/api/local/status'
  assert.deepEqual(await (await post(status)).json(),{remaining:null})
  assert.equal((await post(status,judge)).status,401)
  assert.equal((await post('/api/session',judge)).status,429)
  assert.equal(calls(),0)
  for(let i=0;i<6;i++){
    if(i===3){
      assert.equal((await (await post(status)).json()).waiting,'rate')
      assert.deepEqual(await (await post()).json(),{error:'rate_limited'})
      t.mock.timers.tick(61000)
    }
    const res=await post()
    assert.equal(res.status,200)
    const {lease}=await res.json()
    if(!i){
      assert.equal((await (await post(status)).json()).waiting,'busy')
      assert.deepEqual(await (await post()).json(),{error:'busy'})
    }
    assert.equal((await post('/api/session/release',lease)).status,204)
  }
  assert.equal(calls(),6)
  t.mock.timers.tick(61000)
  assert.deepEqual(await (await post(status)).json(),{remaining:null})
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
