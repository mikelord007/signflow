// The HTTP client visits only this local server. Every generation, poll,
// cancellation and media download uses a synthetic fetch adapter.
import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {renderAvatar} from '../apps/api/avatar.mjs'
import {server} from '../apps/api/server.mjs'

const root='https://api.sign-speak.com/v1/sign/generations'
const origin='https://writer.invalid'
const access=randomUUID(),judge=randomUUID(),key=randomUUID()
const selected='Only this selection.\nPlease confirm on Thursday.'
const signed='https://fixture.s3.us-east-1.amazonaws.com/demo.mp4?X-Amz-Signature=fixture'
const video=Buffer.from('\x00\x00\x00\x18ftypisomFixture')
const done=(url=signed)=>Response.json({id:'job_1',status:'completed',output:{url}})
const success=async url=>url===root?done():new Response(video)
const signal=()=>new AbortController().signal

async function fixture(t,provider=success,overrides={}){
  const calls=[]
  const app=server({SIGNFLOW_ORIGIN:origin,SIGNFLOW_LEDGER:':memory:',
    SIGNFLOW_ACCESS_CODE:access,SIGNFLOW_JUDGE_CODE:judge,SIGN_SPEAK_API_KEY:key,
    SIGNFLOW_PROVIDER_CAP_CONFIRMED:'yes',SIGNFLOW_AVATARS:3,SIGNFLOW_JUDGE_AVATARS:1,
    SIGNFLOW_TAKES:0,...overrides},async(url,opts)=>{
      calls.push({url,...opts})
      return provider(url,opts)
    })
  app.listen(0,'127.0.0.1')
  await once(app,'listening')
  t.after(()=>{app.close();app.closeAllConnections()})
  const post=({token=access,headers,body=JSON.stringify({text:selected}),...options}={})=>
    fetch('http://127.0.0.1:'+app.address().port+'/api/avatar',{
      method:'POST',body,...options,headers:{origin,Authorization:'Bearer '+token,'Content-Type':'application/json',...headers}})
  return {post,calls}
}
async function failure(promise,status,code){
  const response=await promise
  assert.equal(response.status,status)
  assert.deepEqual(await response.json(),{error:code})
}
async function approved(promise){
  const response=await promise
  assert.equal(response.status,200)
  assert.equal(response.headers.get('Content-Type'),'video/mp4')
  assert.equal(response.headers.get('Cache-Control'),'no-store')
  assert.equal(response.headers.get('X-Content-Type-Options'),'nosniff')
  assert.equal(response.headers.get('Location'),null)
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),video)
}

test('avatar generation is authenticated, origin checked and opt-in by quota',async t=>{
  const {post,calls}=await fixture(t)
  await failure(post({token:''}),401,'access')
  await failure(post({headers:{origin:'https://unlisted.invalid'}}),403,'origin')
  await failure(post({method:'PUT'}),400,'invalid_request')
  assert.equal(calls.length,0)
  for(const [config,status,code] of [
    [{SIGNFLOW_AVATARS:0},429,'budget'],[{SIGNFLOW_AVATARS:1.5},429,'budget'],
    [{SIGNFLOW_PROVIDER_CAP_CONFIRMED:''},503,'configuration'],[{SIGN_SPEAK_API_KEY:''},503,'configuration']
  ]){
    const blocked=await fixture(t,success,config)
    await failure(blocked.post(),status,code)
    assert.equal(blocked.calls.length,0)
  }
})

test('only one selected text field with at most 240 characters and 5 lines is accepted',async t=>{
  const {post,calls}=await fixture(t)
  await failure(post({headers:{'Content-Type':'text/plain'}}),400,'invalid_text')
  await failure(post({body:'x'.repeat(2049)}),400,'invalid_request')
  for(const body of ['{','null','{}','[]',...[
    {text:7},{text:'  '},{text:'a\nb\nc\nd\ne\nf'},{text:'a\rb\r\nc\u2028d\u2029e\nf'},{text:'x'.repeat(241)},
    {text:selected,thread:'Unrelated content'},{text:selected,model:'other'}
  ].map(value=>JSON.stringify(value))])await failure(post({body}),400,'invalid_text')
  assert.equal(calls.length,0)
  const text='a\r\nb\r\nc\r\nd\r\n'+'x'.repeat(228)
  await approved(post({body:JSON.stringify({text}),headers:{'Content-Type':'application/json; charset=utf-8'}}))
  assert.deepEqual(JSON.parse(calls[0].body),{model:'slg.3.md',input:{text}})
  assert.equal(calls[0].headers.Authorization,'Bearer '+key)
  assert.equal(calls[1].url,signed)
  assert.equal(calls[1].headers?.Authorization,undefined)
})

test('one active job per pool, separate judge capacity and no budget refund',async t=>{
  const pending=Promise.withResolvers(),started=Promise.withResolvers()
  let first=true
  const {post,calls}=await fixture(t,async url=>{
    if(first){first=false;started.resolve();await pending.promise}
    return success(url)
  },{SIGNFLOW_AVATARS:2})
  const job=post()
  await started.promise
  try{
    await failure(post(),429,'busy')
    await approved(post({token:judge}))
    await failure(post({token:judge}),429,'budget')
  }finally{pending.resolve()}
  await approved(job)
  await approved(post())
  await failure(post(),429,'budget')
  const jobs=calls.filter(c=>c.url===root)
  assert.equal(jobs.length,3)
  const ids=jobs.map(c=>c.headers['Idempotency-Key'])
  assert.ok(ids.every(Boolean))
  assert.equal(new Set(ids).size,3)
})

test('queued and in-progress jobs poll the same ID then return only MP4 bytes',async()=>{
  const calls=[],waits=[]
  const responses=[Response.json({id:'job_1',status:'queued'}),
    Response.json({id:'job_1',status:'in_progress'}),done(),new Response(video)]
  const out=await renderAvatar(selected,key,signal(),async(url,opts)=>{
    calls.push({url,...opts})
    return responses.shift()
  },async(ms,_,options)=>{waits.push(ms);assert.ok(options.signal)})
  assert.deepEqual(out,video)
  assert.deepEqual(waits,[1400,1400])
  assert.deepEqual(calls.map(c=>c.url),[root,root+'/job_1',root+'/job_1',signed])
  assert.deepEqual(calls.slice(0,3).map(c=>c.method),['POST','GET','GET'])
  assert.ok(calls.every(c=>c.redirect==='error'&&c.signal))
  assert.ok(calls.slice(0,3).every(c=>c.headers.Authorization==='Bearer '+key))
  assert.equal(calls[3].headers?.Authorization,undefined)
})

test('a mismatched poll cancels only the original pending job and never downloads foreign output',async()=>{
  const urls=[]
  const request=async url=>{
    urls.push(url)
    return url===root?Response.json({id:'job_2',status:'queued'}):done()
  }
  await assert.rejects(renderAvatar(selected,key,signal(),request,async()=>{}),/generation/)
  assert.deepEqual(urls,[root,root+'/job_2',root+'/job_2/cancel'])
})

test('cancel before start has no side effect, cancel while queued cleans up once',async()=>{
  const canceled=new AbortController()
  canceled.abort()
  const calls=[]
  const request=async(url,opts)=>{
    calls.push({url,...opts})
    return Response.json({id:'job_1',status:'queued'})
  }
  await assert.rejects(renderAvatar(selected,key,canceled.signal,request),{name:'AbortError'})
  assert.equal(calls.length,0)
  const controller=new AbortController()
  await assert.rejects(renderAvatar(selected,key,controller.signal,request,async(ms,_,{signal})=>{
    controller.abort()
    signal.throwIfAborted()
  }),{name:'AbortError'})
  assert.deepEqual(calls.map(c=>c.url),[root,root+'/job_1/cancel'])
  assert.equal(calls[1].method,'POST')
  assert.equal(calls[1].headers.Authorization,'Bearer '+key)
  assert.equal(calls[1].signal.aborted,false)
})

test('a lost client cancels the known remote job and releases the slot',async t=>{
  const started=Promise.withResolvers(),cancel=Promise.withResolvers()
  let first=true
  const {post}=await fixture(t,async url=>{
    if(first){
      first=false
      started.resolve()
      return Response.json({id:'job_1',status:'queued'})
    }
    if(url===root+'/job_1/cancel'){cancel.resolve();return Response.json({})}
    return success(url)
  })
  const controller=new AbortController()
  const request=post({signal:controller.signal})
  await started.promise
  controller.abort()
  await assert.rejects(request,{name:'AbortError'})
  const timeout=setTimeout(()=>cancel.reject(Error('Cancellation not observed')),3000)
  try{await cancel.promise}finally{clearTimeout(timeout)}
  await approved(post())
})

test('malformed job IDs and non-allowlisted media URLs never receive a follow-up request',async()=>{
  const urls=['http://fixture.s3.amazonaws.com/file','https://s3.amazonaws.com.invalid/file',
    'https://fixture.s3.amazonaws.com:444/file','https://user:pass@fixture.s3.amazonaws.com/file',
    'https://media.invalid/file','file:///sample.mp4','/relative']
  for(const result of [...urls.map(url=>done(url)),
    Response.json({id:'not/a/job',status:'queued'}),Response.json({id:12,status:'queued'}),
    Response.json({status:'completed',output:{url:signed}})]){
    const calls=[]
    await assert.rejects(renderAvatar(selected,key,signal(),async url=>{calls.push(url);return result}))
    assert.deepEqual(calls,[root])
  }
})

test('oversized, malformed and unavailable media are discarded',async()=>{
  for(const result of [new Response('html'),new Response(null,{status:404}),
    new Response(video,{headers:{'Content-Length':String(40*1024*1024+1)}})]){
    await assert.rejects(renderAvatar(selected,key,signal(),async url=>url===root?done():result),/media/)
  }
  const chunk=Buffer.alloc(1024*1024)
  const stream={ok:true,headers:new Headers(),body:(async function*(){
    for(let i=0;i<41;i++)yield chunk
    assert.fail('Should stop reading as soon as the byte limit is exceeded')
  })()}
  await assert.rejects(renderAvatar(selected,key,signal(),async url=>url===root?done():stream),/media/)
})

test('upstream error details stay private and a failed request still counts',async t=>{
  for(const [status,code] of [[402,'credits'],[429,'limited'],[500,'avatar']]){
    const {post,calls}=await fixture(t,()=>Response.json({key,selected,signed},{status}),{SIGNFLOW_AVATARS:1})
    await failure(post(),502,code)
    await failure(post(),429,'budget')
    assert.equal(calls.length,1)
  }
  for(const provider of [
    ()=>{throw Error(key+selected+signed)},
    ()=>Response.json({id:'job_1',status:'failed',error:{message:key+selected+signed}}),
    ()=>Response.json({id:'job_1',status:'canceled'})
  ]){
    const {post}=await fixture(t,provider)
    await failure(post(),502,'avatar')
  }
})
