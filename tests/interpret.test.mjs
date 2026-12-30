import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {interpret} from '../apps/signing/interpret.mjs'
import worker,{SigningLedger} from '../apps/signing/worker.mjs'
import desktop from '../apps/desktop/dive.cjs'

const key=randomUUID()
const command={text:'an untrusted transcript',mode:'command',context:{site:'Gmail',browser:'Chrome'}}
const open={kind:'open',destinations:['Gmail'],browser:'Chrome'}
const search={kind:'search',engine:'google',query:'café & 東京',browser:''}
const draw={kind:'draw',subject:'shape',strokes:[[[0,0],[600,400],[200,340]],[[43,44],[49,98]]]}
const answer={kind:'answer',message:'Which application?'}
const response=(action,status='completed')=>Response.json({status,output:[{
  type:'message',content:[{type:'output_text',text:JSON.stringify({action})}]
}]})

test('every tool comes from a structured model proposal that the desktop can consume',async()=>{
  for(const action of [open,{...open,destinations:['Notepad','Chrome'],browser:''},search,
    draw,{kind:'mark',control:'Settings',style:'arrow'},{kind:'click',control:'Help',style:'circle'},answer]){
    let calls=0
    const result=await interpret(command,key,async(url,options)=>{
      calls++
      assert.equal(url,'https://api.openai.com/v1/responses')
      assert.equal(options.method,'POST')
      assert.equal(options.redirect,'error')
      assert.deepEqual(options.headers,{Authorization:'Bearer '+key,'Content-Type':'application/json'})
      const payload=JSON.parse(options.body)
      assert.equal(payload.model,'gpt-5.4')
      assert.equal(payload.store,false)
      assert.equal(payload.max_output_tokens,5000)
      assert.equal(payload.text.format.type,'json_schema')
      assert.equal(payload.text.format.strict,true)
      assert.equal(payload.text.format.schema.additionalProperties,false)
      assert(!options.body.includes(key))
      assert(!payload.instructions.includes(command.text))
      assert.deepEqual(JSON.parse(payload.input),command)
      return response(action)
    })
    assert.equal(calls,1)
    assert.deepEqual(result,action)
    assert(desktop.plan(result))
  }
})

test('dedicated searches retain the literal query and never switch tools, browser, or engine',async()=>{
  for(const mode of ['gmail','youtube','maps','google']){
    const input={text:'Open Gmail & /?#=3 + 40% — café 東京',mode}
    const correct={...search,query:input.text,engine:mode}
    const run=a=>interpret(input,key,async()=>response(a))
    assert.deepEqual(await run(correct),correct)
    for(const bad of [open,draw,{...correct,browser:'Edge'},{...correct,engine:'bing'},{...correct,query:'changed'}])
      await assert.rejects(run(bad),/^Error: provider$/)
  }
})

test('unknown actions, malformed geometry, incomplete responses and upstream details never escape',async()=>{
  const line=[[0,0],[10,10]]
  const malformed=[[],[[]],[[[1,1]]],Array(121).fill(line),[Array(1600).fill([0,0]),line],
    ...[[601,400],[0,401],[-1,1],[1.5,0],[0,0,0],['1',2]].map(p=>[[[0,0],p]])]
  const bad=[
    null,{kind:'run',file:'notepad'}, {...open,url:'https://example.org'},
    {...open,destinations:['Notepad']},{...open,browser:'Edge.exe'},
    ...[[],['Gmail','Gmail'],['Gmail','Bing','Zoom','Reddit'],['gmail'],['https://example.org']]
      .map(destinations=>({...open,destinations})),
    {...search,engine:'other'},{...search,query:'hidden\u202etext'},{...search,query:'x'.repeat(201)},
    {kind:'mark',control:'x'.repeat(65),style:'circle'},{kind:'click',control:'Help',style:'other'},
    {...answer,message:key},{...answer,message:'x'.repeat(141)},...malformed.map(strokes=>({...draw,strokes}))
  ]
  for(const provider of [...bad.map(action=>()=>response(action)),()=>response(open,'incomplete'),
    ()=>new Response(key,{status:429}),()=>new Response(key),()=>{throw Error(key)},
    ()=>Response.json({status:'completed',output:[{type:'message',content:[{type:'refusal',refusal:key}]}]})])
    await assert.rejects(interpret(command,key,provider),/^Error: provider$/)
})

// No remote calls. Use the real Worker, SQLite statements, and desktop wire format.
const origin='https://signing.example'
const ip='192.0.2.7'
function fixture(t){
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const events=[],calls=[]
  const config={OPENAI_FLOW_DIVE_KEY:key,FLOW_DIVE_LIMIT:'100',
    SIGN_SPEAK_API_KEY:randomUUID(),SIGNFLOW_TAKES:'1',SIGNFLOW_PROVIDER_CAP_CONFIRMED:'yes'}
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
  let ledger
  function restart(){ledger=new SigningLedger({storage},config)}
  restart()
  const env={LEDGER:{idFromName:name=>name,get:()=>({fetch:(url,options)=>ledger.fetch(new Request(url,options))})}}
  const provider=t.mock.method(globalThis,'fetch',async(url,options)=>{
    events.push('provider')
    calls.push({url,...options})
    return response(open)
  })
  function send(url,init){
    const req=new Request(url,init)
    if(!req.headers.has('CF-Connecting-IP'))req.headers.set('CF-Connecting-IP',ip)
    return worker.fetch(req,env)
  }
  function post({input=command,client=randomUUID(),headers={},body=JSON.stringify(input),path='dive'}={}){
    return send(origin+'/desktop/'+path,{method:'POST',body,headers:{
      Origin:'app://signflow','X-SignFlow-Client':client,'Content-Type':'application/json',...headers
    }})
  }
  const status=()=>post({path:'status',body:null})
  return {config,events,provider,storage,calls,db,send,post,restart,status}
}

test('desktop transport reaches the shared interpreter with no sender identifiers, keys or transcripts in storage',async t=>{
  const f=fixture(t)
  assert.equal((await f.status()).headers.get('X-SignFlow-Dive'),'1')
  assert.equal(f.calls.length,0)
  const run=desktop.interpret(command.text,command.mode,command.context,new AbortController().signal,f.send,origin)
  assert.deepEqual(await run,open)
  assert.deepEqual(f.events,['sync','provider'])
  assert.deepEqual(JSON.parse(JSON.parse(f.calls[0].body).input),command)
  assert(!f.calls[0].body.includes(ip))
  assert(!f.calls[0].body.includes(f.config.SIGN_SPEAK_API_KEY))
  const client=randomUUID()
  assert((await f.post({client})).ok)
  for(const table of ['dive_recent','dive_budget','account']){
    const rows=JSON.stringify(f.db.prepare('SELECT * FROM '+table).all())
    for(const raw of [client,ip,key,command.text,command.context.site])assert(!rows.includes(raw))
  }
  assert.equal(f.db.prepare('SELECT used FROM account').get().used,0)
})

test('malformed requests, missing secrets and invalid caps reserve no capacity',async t=>{
  const f=fixture(t)
  for(const headers of [{Origin:'https://example.org'},{Authorization:'Bearer fake'},
    {'CF-Connecting-IP':''},{'X-SignFlow-Client':'bad'}])assert.equal((await f.post({headers})).status,403)
  for(const headers of [{'X-SignFlow-Model':'iris.5.view'},{'Content-Type':'text/plain'},{'Content-Length':'9000'}])
    assert.equal((await f.post({headers})).status,400)
  for(const body of ['{',JSON.stringify(command)+' '.repeat(4096),null])
    assert.equal((await f.post({body})).status,400)
  for(const input of [null,{},[],{...command,text:' '},{...command,text:'a'.repeat(385)},
    {...command,text:'test\n'},{...command,mode:'bing'},{...command,model:'other'},
    {...command,context:{site:'custom'}},{...command,context:{browser:'unknown'}},
    {...command,context:{raw:'private'}}])assert.equal((await f.post({input})).status,400)
  for(const limit of ['',undefined,'0','1.9','1000000000']){
    f.config.FLOW_DIVE_LIMIT=limit
    assert.equal((await f.status()).headers.get('X-SignFlow-Dive'),null)
    assert.equal((await f.post()).status,503)
  }
  f.config.FLOW_DIVE_LIMIT='10'
  delete f.config.OPENAI_FLOW_DIVE_KEY
  assert.equal((await f.status()).headers.get('X-SignFlow-Dive'),null)
  assert.equal((await f.post()).status,503)
  assert.equal(f.calls.length,0)
  assert.equal(f.db.prepare('SELECT used FROM dive_budget').get().used,0)
})

test('separate hard cap survives concurrent requests, failed calls, and ledger restart',async t=>{
  const f=fixture(t)
  f.config.FLOW_DIVE_LIMIT='2'
  f.provider.mock.mockImplementationOnce(async()=>{throw Error(key)})
  const responses=await Promise.all([f.post(),f.post(),f.post(),f.post()])
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,429,429,502])
  assert.deepEqual(await responses.find(r=>r.status===502).json(),{error:'provider'})
  f.restart()
  const res=await f.post()
  assert.equal(res.status,429)
  assert.deepEqual(await res.json(),{error:'budget'})
  assert.equal(f.provider.mock.callCount(),2)
  assert.equal(f.db.prepare('SELECT used FROM account').get().used,0)
  f.config.FLOW_DIVE_LIMIT='3'
  f.storage.sync=async()=>{throw Error(key)}
  assert.equal((await f.post()).status,503)
  assert.equal(f.provider.mock.callCount(),2)
})

test('rolling client, IP, and global limits resist rotation and expire after a minute',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.now()})
  const f=fixture(t),client=randomUUID()
  for(let n=0;n<8;n++)assert((await f.post({client})).ok)
  f.restart()
  assert.equal((await f.post({client,headers:{'CF-Connecting-IP':'192.0.2.8'}})).status,429)
  for(let n=8;n<20;n++)assert((await f.post()).ok)
  assert.equal((await f.post()).status,429)
  for(let n=0;n<40;n++)assert((await f.post({headers:{'CF-Connecting-IP':'198.51.100.'+n}})).ok)
  t.mock.timers.tick(59999)
  assert.equal((await f.post({headers:{'CF-Connecting-IP':'192.0.2.9'}})).status,429)
  assert.equal(f.calls.length,60)
  t.mock.timers.tick(1)
  assert((await f.post({client})).ok)
})
