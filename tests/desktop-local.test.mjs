import {test} from 'node:test'
import assert from 'node:assert/strict'
import {PassThrough} from 'node:stream'
import {once} from 'node:events'
import {createConnection} from 'node:net'
import {localSettings,clientEnvironment,openLaunchPipe} from '../apps/desktop/local-live.mjs'
import proxy from '../apps/desktop/local-proxy.cjs'
import {server} from '../apps/api/server.mjs'

const origin='app://signflow'
const env={
  SIGN_SPEAK_API_KEY:'fake-provider-key',SIGNFLOW_PROVIDER_CAP_CONFIRMED:'yes',SIGNFLOW_TAKES:'1',
  SIGNFLOW_JUDGE_CODE:'fake-private-judge-credential',SIGNFLOW_ALLOWED_ORIGINS:'https://invalid.example',
  SIGNFLOW_ACCESS_CODE:'fake-persistent-code',SIGNFLOW_JUDGE_TAKES:'100',SIGNFLOW_AVATARS:'100'
}
const req=(path,token='local')=>new Request(origin+path,{method:'POST',headers:{Authorization:'Bearer '+token}})
function connect(packet,request){
  const pipe=new PassThrough()
  const pending=proxy.connectLocal(pipe,request)
  const line=JSON.stringify(packet)+'\n'
  pipe.write(line.slice(0,10))
  pipe.write(line.slice(10))
  return {pipe,pending}
}

test('Windows launcher rejects unconfirmed limits, zero allowances and temporary ledgers',()=>{
  for(const bad of [{SIGNFLOW_TAKES:'0'},{SIGNFLOW_TAKES:'1.5'},{SIGNFLOW_LEDGER:':memory:'},
    {SIGNFLOW_PROVIDER_CAP_CONFIRMED:'no'},{SIGN_SPEAK_API_KEY:''}]){
    assert.throws(()=>localSettings({...env,...bad}))
  }
  const cfg=localSettings(env)
  assert.equal(localSettings({...env,SIGNFLOW_TAKES:'unlimited'}).SIGNFLOW_TAKES,'unlimited')
  assert.match(clientEnvironment({SystemRoot:'Windows',Path:'untrusted'}).PATH,/Windows[\\/]System32$/)
  assert.equal(cfg.SIGNFLOW_ORIGIN,origin)
  assert.equal(cfg.SIGNFLOW_LOCAL_ONLY,'yes')
  assert(!cfg.SIGNFLOW_JUDGE_CODE&&!cfg.SIGNFLOW_ALLOWED_ORIGINS&&!cfg.SIGNFLOW_AVATARS)
  assert.notEqual(cfg.SIGNFLOW_ACCESS_CODE,env.SIGNFLOW_ACCESS_CODE)
  assert.notEqual(cfg.SIGNFLOW_ACCESS_CODE,localSettings(env).SIGNFLOW_ACCESS_CODE)
  assert.deepEqual(clientEnvironment({...env,TEMP:'temporary',NODE_OPTIONS:'unsafe'}),{TEMP:'temporary'})
})
test('Windows GUI handoff authenticates one connection without stdin',{skip:process.platform!=='win32',timeout:5000},async()=>{
  const launch=await openLaunchPipe({port:54321,expires:Date.now()+60000,capability:'a'.repeat(43)})
  try{
    const wrong=createConnection(proxy.pipeName(launch.challenge))
    const closed=once(wrong,'close')
    wrong.on('data',()=>assert.fail('Sent credentials to an unknown client'))
    wrong.write('z'.repeat(64))
    await closed
    const env={SIGNFLOW_LAUNCH:launch.challenge}
    assert.equal(typeof await proxy.connectLauncher(env),'function')
    assert.deepEqual(env,{})
    await assert.rejects(proxy.connectLauncher({SIGNFLOW_LAUNCH:launch.challenge}))
  }finally{launch.close()}
})
test('Windows pipe rejects stale or malformed launch packets before any request',async()=>{
  for(const delta of [{port:0},{port:'3000'},{capability:'wrong'},{expires:Date.now()-1}]){
    const {pending,pipe}=connect({port:4567,capability:'a'.repeat(43),expires:Date.now()+60000,...delta},assert.fail)
    await assert.rejects(pending)
    pipe.destroy()
  }
})
test('local desktop only mints and releases a guarded lease through the real broker with a mock provider',async()=>{
  const cfg=localSettings(env)
  cfg.SIGNFLOW_LEDGER=':memory:' // isolated test only
  let calls=0
  const broker=server(cfg,async (url,options)=>{
    calls++
    assert(url.endsWith('/v1/realtime/client_secrets'))
    assert.equal(options.headers.Authorization,'Bearer '+env.SIGN_SPEAK_API_KEY)
    return Response.json({client_secret:{value:'one-call'},ice_servers:[],extra:'secret'})
  })
  broker.listen(0,'127.0.0.1')
  await once(broker,'listening')
  const port=broker.address().port
  const {pipe,pending}=connect({port,expires:Date.now()+60000,capability:cfg.SIGNFLOW_ACCESS_CODE})
  try{
    const send=await pending
    for(const route of ['/api/session?foo','/api/avatar','/api/phone','/api/session/release']){
      assert.equal((await send(req(route),true)).status,403)
    }
    assert.equal((await send(req('/api/session'),false)).status,403)
    assert.equal(calls,0)
    const initial=await (await send(req('/api/local/status'),false)).json()
    assert.equal(initial.remaining,1)
    assert.ok(initial.expires>Date.now())
    assert.equal(calls,0)
    const first=await send(req('/api/session'),true)
    assert.equal(first.status,200)
    const data=await first.json()
    assert.deepEqual(Object.keys(data).sort(),['ice','lease','secret'])
    assert.equal(data.secret,'one-call')
    assert.equal((await (await send(req('/api/local/status'),true)).json()).remaining,0)
    assert.equal((await send(req('/api/session/release',data.lease),false)).status,204)
    assert.equal((await send(req('/api/session/release',data.lease),true)).status,403)
    assert.equal((await (await send(req('/api/session'),true)).json()).error,'budget')
    assert.equal(calls,1)
    pipe.end()
    await once(pipe,'end')
    assert.equal((await send(req('/api/session'),true)).status,503)
  }finally{
    pipe.destroy()
    broker.close()
    broker.closeAllConnections()
  }
})
