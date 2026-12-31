import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {mkdtempSync, rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {server} from '../apps/api/server.mjs'

// The HTTP client talks only to this test process. Sign-Speak is always a stub.
const origin = 'https://practice.example'
const access = randomUUID(), judge = randomUUID(), key = randomUUID()
const ice = [{urls:['turn:relay.example'], username:'test', credential:'example'}]
const success = () => Response.json({
  client_secret: {value:'temporary', extra:'omit'},
  ice_servers:[{...ice[0], extra:'omit'}], extra:'omit'
})

async function setup(t, overrides = {}, provider = success) {
  const calls = []
  const app = server({
    SIGNFLOW_ORIGIN:origin,
    SIGNFLOW_ALLOWED_ORIGINS:'https://client.example',
    SIGNFLOW_LEDGER:':memory:',
    SIGNFLOW_PROVIDER_CAP_CONFIRMED:'yes',
    SIGNFLOW_ACCESS_CODE:access,
    SIGNFLOW_JUDGE_CODE:judge,
    SIGNFLOW_TAKES:10,
    SIGNFLOW_JUDGE_TAKES:2,
    SIGN_SPEAK_API_KEY:key, ...overrides
  }, async (url, opts) => {
    calls.push({url,...opts})
    return provider()
  })
  app.listen(0, '127.0.0.1')
  await once(app,'listening')
  const stop = () => new Promise(resolve => app.close(resolve))
  t.after(async () => { if(app.listening) await stop() })
  const post = (token=access, path='/api/session', options={}) => {
    const headers = {Origin:origin, Authorization:'Bearer '+token, ...options.headers}
    return fetch('http://127.0.0.1:'+app.address().port+path, {method:'POST', ...options, headers})
  }
  const release = token => post(token, '/api/session/release')
  return {post, release, calls, stop}
}

async function expectError(request, status, error) {
  const res = await request
  assert.equal(res.status,status)
  assert.deepEqual(await res.json(),{error})
}

test('sessions require origin, access code and an empty POST', async t => {
  const {post, calls} = await setup(t)
  const preflight = await post('',undefined,{method:'OPTIONS'})
  assert.equal(preflight.status,204)
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'),origin)
  await expectError(post('',undefined,{headers:{Origin:'https://unlisted.example'}}),403,'origin')
  await expectError(post(''),401,'access')
  await expectError(post(access,undefined,{method:'GET'}),400,'invalid_request')
  await expectError(post(access,undefined,{body:'{"session":{"modalities":["asr"]}}'}),400,'invalid_request')
  assert.equal(calls.length,0)
})

test('the server fixes model settings and exposes only one-use material', async t => {
  const {post, calls} = await setup(t)
  const res = await post(access,undefined,{headers:{Origin:'https://client.example'}})
  assert.equal(res.status,200)
  assert.equal(res.headers.get('Cache-Control'),'no-store')
  assert.equal(calls.length,1)
  const [call] = calls
  assert.equal(call.url,'https://api.sign-speak.com/v1/realtime/client_secrets')
  assert.equal(call.method,'POST')
  assert.equal(call.redirect,'error')
  assert.equal(call.headers.Authorization,'Bearer '+key)
  assert.deepEqual(JSON.parse(call.body), {session:{
    modalities:['slr'], slr:{model:'iris.5.glance',fps:30,interim:{model:'iris.5.glimpse',rate_hz:3}}
  }})
  const data = await res.json()
  assert.match(data.lease,/^[a-f0-9-]{36}$/)
  assert.deepEqual(data,{secret:'temporary',ice,lease:data.lease})
})

test('only an authenticated local start accepts the desktop model header, before reserving a take',async t=>{
  const local='app://signflow'
  const {post,calls}=await setup(t,{SIGNFLOW_ORIGIN:local,SIGNFLOW_LOCAL_ONLY:'yes',SIGNFLOW_TAKES:5})
  const start=(model,token=access,path='/api/session')=>post(token,path,{headers:{
    Origin:local,...(model===undefined?{}:{'X-SignFlow-Model':model})
  }})
  const gaze='iris.5.gaze'
  for(const bad of ['', 'gaze','iris.5.GAZE','iris.5.view,iris.5.gaze','slr.4.md','{"fps":60}'])
    await expectError(start(bad),400,'invalid_request')
  for(const token of [judge,'wrong'])await expectError(start(gaze,token),401,'access')
  await expectError(start(gaze,access,'/api/local/status'),400,'invalid_request')
  assert.equal(calls.length,0)
  for(const model of ['iris.5.glimpse','iris.5.glance','iris.5.view',gaze,undefined]){
    const response=await start(model)
    assert.equal(response.status,200)
    const body=await response.json()
    assert.deepEqual(body,{secret:'temporary',ice,lease:body.lease,...(model?{model}:{})})
    assert.deepEqual(JSON.parse(calls.at(-1).body),{session:{modalities:['slr'],
      slr:{model:model??'iris.5.view',fps:30,interim:{model:'iris.5.glimpse',rate_hz:3}}}})
    await expectError(start(gaze,body.lease,'/api/session/release'),400,'invalid_request')
    assert.equal((await start(undefined,body.lease,'/api/session/release')).status,204)
  }
  await expectError(start(gaze),429,'budget')
  assert.equal(calls.length,5)
  const web=await setup(t)
  for(const token of [access,judge])
    await expectError(web.post(token,undefined,{headers:{'X-SignFlow-Model':gaze}}),400,'invalid_request')
  assert.equal(web.calls.length,0)
})

test('missing key, unconfirmed provider cap, or invalid allowance never contacts provider', async t => {
  for (const config of [{SIGN_SPEAK_API_KEY:''},{SIGNFLOW_PROVIDER_CAP_CONFIRMED:'no'}]) {
    const {post,calls} = await setup(t,config)
    await expectError(post(),503,'configuration')
    assert.equal(calls.length,0)
  }
  for (const limit of [0,-1,1.5,'',NaN]) {
    const {post,calls} = await setup(t,{SIGNFLOW_TAKES:limit})
    await expectError(post(),429,'budget')
    assert.equal(calls.length,0)
  }
})

test('single-flight leases free a slot once, preserve the budget and isolate judge capacity', async t => {
  const {post,release,calls} = await setup(t,{SIGNFLOW_TAKES:3})
  const pair = await Promise.all([post(),post()])
  const [first,denied] = pair.sort((a,b)=>a.status-b.status)
  assert.equal(first.status,200)
  await expectError(denied,429,'busy')
  const {lease} = await first.json()
  assert.equal((await post(judge)).status,200)
  assert.equal((await release(randomUUID())).status,204)
  await expectError(post(),429,'busy')
  assert.equal((await release(lease)).status,204)
  const next = await (await post()).json()
  assert.ok(next.lease && next.lease!==lease)
  await release(lease)
  await expectError(post(),429,'busy')
  await release(next.lease)
  const last = await (await post()).json()
  await release(last.lease)
  await expectError(post(),429,'budget')
  assert.equal(calls.length,4)
})

test('the SQLite ledger survives restart and expired leases recover without refunds', async t => {
  const dir = mkdtempSync(join(tmpdir(),'signflow-ledger-'))
  const config = {SIGNFLOW_LEDGER:join(dir,'usage.sqlite'), SIGNFLOW_TAKES:2}
  t.mock.timers.enable({apis:['Date'], now:Date.now()})
  try {
    const first = await setup(t,config)
    assert.equal((await first.post()).status,200)
    await first.stop()
    const next = await setup(t,config)
    await expectError(next.post(),429,'busy')
    t.mock.timers.tick(136000)
    assert.equal((await next.post()).status,200)
    t.mock.timers.tick(136000)
    await expectError(next.post(),429,'budget')
    await next.stop()
  } finally {
    rmSync(dir,{recursive:true,force:true})
  }
})

test('pool throttling applies even after release, and auth attempts are separately limited', async t => {
  const {post,release,calls} = await setup(t)
  for(let i=0;i<3;i++) await release((await (await post()).json()).lease)
  await expectError(post(),429,'rate_limited')
  assert.equal((await post(judge)).status,200)
  for(let i=0;i<10;i++)await expectError(post(''),401,'access')
  await expectError(post(''),429,'rate_limited')
  assert.equal(calls.length,4)
})

test('malformed upstream responses and billing errors are distinguished without forwarding details', async t => {
  const cases = [
    [()=>Response.json({error:{code:'quota_exceeded',message:key}},{status:429}),429,'quota_exceeded'],
    [()=>new Response('busy',{status:429}),429,'rate_limited'],
    [()=>new Response('billing',{status:402}),402,'insufficient_credits'],
    [()=>Response.json({error:key},{status:500}),502,'provider'],
    [()=>Response.json({client_secret:{value:{}},ice_servers:[]}),502,'contract'],
    [()=>Response.json({client_secret:{value:'x'},ice_servers:[{urls:'https://example.com'}]}),502,'contract'],
    [()=>{throw Error(key)},503,'unavailable']
  ]
  for (const [failure,status,error] of cases) {
    let retry=false
    const {post} = await setup(t,{},()=>retry?success():failure())
    await expectError(post(),status,error)
    retry=true
    assert.equal((await post()).status,200)
  }
})

test('connected web context needs an authorized code and its own finite allowance',async t=>{
  const literal={decision:'literal',intent:'none',fragments:[],candidates:[]}
  const input={text:'Hello',sources:[{id:'s1',group:1,quote:'See you soon'}]}
  const body=JSON.stringify(input)
  const headers={'Content-Type':'application/json'}
  const path='/api/context'
  const {post,calls}=await setup(t,{OPENAI_FLOW_DIVE_KEY:randomUUID(),SIGNFLOW_CONTEXT_LIMIT:'1'},
    ()=>Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(literal)}]}]}))
  await expectError(post('',path,{body,headers}),401,'access')
  await expectError(post(judge,path,{body,headers}),503,'configuration')
  await expectError(post(access,path,{body}),400,'invalid_request')
  await expectError(post(access,path,{body,headers:{...headers,Origin:'https://wrong.example'}}),403,'origin')
  await expectError(post(access,path,{body:JSON.stringify({...input,target:'field'}),headers}),400,'invalid_request')
  assert.equal(calls.length,0)
  const response=await post(access,path,{body,headers})
  assert.equal(response.status,200)
  assert.equal(response.headers.get('Cache-Control'),'no-store')
  assert.deepEqual(await response.json(),literal)
  await expectError(post(access,path,{body,headers}),429,'budget')
  assert.equal(calls.length,1)
  assert.deepEqual(JSON.parse(JSON.parse(calls[0].body).input),input)
  assert(!JSON.stringify(calls[0]).includes(access))
})
