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

test('cancel during mint still drains the broker response and releases once without returning a secret',async()=>{
  for(const ownerCanceled of [true,false]){
    const owner=new AbortController(), renderer=new AbortController()
    const reservation=Promise.withResolvers()
    const lease='01234567-89ab-cdef-0123-456789abcdef'
    const calls=[]
    const {pipe,pending}=connect({port:4567,capability:'a'.repeat(43),expires:Date.now()+60000},(url,options)=>{
      calls.push([new URL(url).pathname,options.headers.Authorization])
      return calls.length===1?reservation.promise:new Response(null,{status:204})
    })
    try{
      const send=await pending
      const request=new Request(req('/api/session'),{signal:renderer.signal})
      const response=send(request,true,owner.signal)
      if(ownerCanceled)owner.abort()
      else renderer.abort()
      reservation.resolve(Response.json({lease,secret:'synthetic',ice:[]}))
      assert.equal((await response).status,503)
      assert.equal((await send(req('/api/session/release',lease),false)).status,403)
      assert.deepEqual(calls,[['/api/session','Bearer '+'a'.repeat(43)],['/api/session/release','Bearer '+lease]])
    }finally{pipe.destroy()}
  }
})

test('bar cleanup after handoff cannot release twice or clear the next window’s lease',async()=>{
  const first=new AbortController(),second=new AbortController()
  const one='00000000-0000-0000-0000-000000000001',two='00000000-0000-0000-0000-000000000002'
  const leases=[one,two],released=[]
  const release=Promise.withResolvers()
  const {pipe,pending}=connect({port:4567,capability:'a'.repeat(43),expires:Date.now()+60000},(url,options)=>{
    if(url.endsWith('/release')){
      released.push(options.headers.Authorization)
      return release.promise
    }
    return Response.json({lease:leases.shift(),secret:'synthetic',ice:[]})
  })
  try{
    const send=await pending
    assert.equal((await send(req('/api/session'),true,first.signal)).status,200)
    const normal=send(req('/api/session/release',one),true)
    assert.equal((await send(req('/api/session'),true,second.signal)).status,200)
    first.abort()
    release.resolve(new Response(null,{status:204}))
    assert.equal((await normal).status,204)
    second.abort()
    assert.equal((await send(req('/api/session/release',two),false)).status,403)
    assert.deepEqual(released,['Bearer '+one,'Bearer '+two])
  }finally{pipe.destroy()}
})

const endpoint='https://fixture.example'
const sharedLease='12345678-0000-4000-8000-123456789012'
const sharedReply={lease:sharedLease,secret:'one-use',ice:[{urls:['turn:relay.example'],username:'temporary',credential:'temporary'}]}
test('shared status stays offline and one anonymous client signs and releases over HTTPS without an hourly cutoff',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.now()})
  const calls=[]
  const request=(url,options)=>{
    calls.push({url,...options})
    if(url.endsWith('/release'))return new Response(null,{status:204})
    return Response.json({...sharedReply,extra:'private',ice:[{...sharedReply.ice[0],extra:'private'}]})
  }
  const send=proxy.connectShared(endpoint,request)
  for(const visible of [true,false]){
    const status=await (await send(req('/api/local/status'),visible)).json()
    assert.equal(status.remaining,null)
    assert.ok(status.expires>Date.now()+3600000)
  }
  for(const route of ['/api/session?foo','/api/avatar','/api/phone','/api/session/release']){
    assert.equal((await send(req(route),true)).status,403)
  }
  assert.equal((await send(req('/api/session'),false)).status,403)
  assert.equal((await send(new Request(origin+'/api/session'),true)).status,403)
  assert.equal(calls.length,0)
  t.mock.timers.tick(7200000)
  const response=await send(req('/api/session','should-never-forward'),true)
  assert.equal(response.status,200)
  assert.deepEqual(await response.json(),sharedReply)
  assert.equal((await send(req('/api/session/release','wrong'),false)).status,403)
  assert.equal((await send(req('/api/session/release',sharedLease),false)).status,204)
  assert.equal((await send(req('/api/session/release',sharedLease),false)).status,403)
  assert.deepEqual(calls.map(c=>c.url),[endpoint+'/desktop/session',endpoint+'/desktop/session/release'])
  const id=calls[0].headers['X-SignFlow-Client']
  assert.match(id,/^[0-9a-f-]{36}$/)
  assert.deepEqual(calls[0].headers,{Origin:origin,'X-SignFlow-Client':id})
  assert.deepEqual(calls[1].headers,{...calls[0].headers,Authorization:'Bearer '+sharedLease})
  assert.ok(calls.every(c=>c.method==='POST'&&c.redirect==='error'&&c.credentials==='omit'&&!c.body))
  const restart=proxy.connectShared(endpoint,request)
  await restart(req('/api/session'),true)
  assert.notEqual(calls[2].headers['X-SignFlow-Client'],id)
  await restart(req('/api/session/release',sharedLease),false)
})

for(const when of ['mint','handoff','invalid response']){
  test('shared shortcut releases its lease once after '+when,async()=>{
    const owner=new AbortController()
    const pending=Promise.withResolvers()
    const calls=[]
    const send=proxy.connectShared(endpoint,(url,options)=>{
      calls.push([new URL(url).pathname,options.headers.Authorization])
      return calls.length===1?pending.promise:new Response(null,{status:204})
    })
    const response=send(req('/api/session'),true,owner.signal)
    if(when==='mint')owner.abort()
    pending.resolve(Response.json(when==='invalid response'?{...sharedReply,ice:[{urls:'https://invalid.example'}]}:sharedReply))
    assert.equal((await response).status,when==='handoff'?200:503)
    owner.abort()
    assert.equal((await send(req('/api/session/release',sharedLease),false)).status,403)
    assert.deepEqual(calls,[['/desktop/session',undefined],['/desktop/session/release','Bearer '+sharedLease]])
  })
}

test('shared signing sanitizes malformed sessions and hosted errors',async()=>{
  for(const [body,status,error] of [
    [{...sharedReply,lease:'not-a-lease'},200,'configuration'],
    [{error:'rate_limited',details:'private'},429,'rate_limited'],
    [{error:'sensitive details'},500,'unavailable']
  ]){
    const send=proxy.connectShared(endpoint,()=>Response.json(body,{status}))
    assert.deepEqual(await (await send(req('/api/session'),true)).json(),{error})
  }
})

test('model preference comes from the host, never from page headers, and only accompanies a mint',async()=>{
  for(const selected of proxy.signingModels){
    for(const older of [true,false]){
      const requests=[]
      const send=proxy.connectShared(endpoint,(url,{headers})=>{
        requests.push(headers)
        return url.endsWith('release')?new Response(null,{status:204}):
          Response.json({...sharedReply,...older?{}:{model:selected}})
      })
      const request=req('/api/session')
      request.headers.set('X-SignFlow-Model','not-a-model')
      assert.equal((await send(request,true,undefined,'bad')).status,403)
      let actual
      const reply=await send(request,true,undefined,selected,id=>{actual=id})
      assert.deepEqual(await reply.json(),sharedReply)
      assert.equal(actual,older?'iris.5.glance':selected)
      await send(req('/api/session/release',sharedLease),false)
      assert.deepEqual(requests.map(x=>x['X-SignFlow-Model']),[selected,undefined])
    }
  }
})
