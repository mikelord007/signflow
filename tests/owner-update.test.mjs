import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,writeFileSync} from 'node:fs'
import {PassThrough} from 'node:stream'
import {novaTestCount,verifyNova,setOpenAILimit,updateNova,updateModels,connectDive,connectContext,readProjectKey} from '../apps/signing/owner.mjs'

const projectKey='sk-'+'proj-'+'x'.repeat(63)
const endpoint='https://signflow-signing.signflow.workers.dev'
const models='iris.5.glimpse,iris.5.glance,iris.5.view,iris.5.gaze'
const id='a'.repeat(32)
const required=['SIGN_SPEAK_API_KEY','SIGNFLOW_PROVIDER_CAP_CONFIRMED','SIGNFLOW_TAKES']
const ledger={name:'LEDGER',type:'durable_object_namespace',class_name:'SigningLedger'}
function mock({login=false,domain='signflow',enabled=true,names=required,bindings=[ledger],
               target=endpoint,ready=true,header=models,lag=0,marker=true,failUpload=false,loseSetting=false}={}){
  const events=[],calls=[],reports=[],uploads=[],questions=[]
  const run=(args,opts)=>{
    if(args[0]==='secret'&&args[1]==='bulk'){
      events.push('upload')
      assert.deepEqual(args,['secret','bulk','--config','wrangler.jsonc','--name','signflow-signing'])
      assert.deepEqual(opts.stdio,['pipe','ignore','ignore'])
      assert.equal(opts.env.CLOUDFLARE_ACCOUNT_ID,id)
      assert.equal(opts.env.WRANGLER_WRITE_LOGS,'false')
      assert.equal(opts.env.WRANGLER_SEND_METRICS,'false')
      assert.equal(opts.env.WRANGLER_OUTPUT_FILE_PATH,undefined)
      assert(!JSON.stringify(opts.env).includes(projectKey))
      const secrets=JSON.parse(opts.input)
      uploads.push(secrets)
      if(failUpload)throw Error(projectKey)
      names=[...new Set([...names,...Object.keys(secrets)])]
      if(loseSetting)names.shift()
      return
    }
    assert(!JSON.stringify([args,opts]).includes(projectKey))
    events.push(args[0])
    if(args[0]==='login'){login=false;return}
    if(args[0]==='deploy'){
      assert.deepEqual(args,['deploy','--config','wrangler.jsonc','--name','signflow-signing','--keep-vars'])
      assert.equal(opts.env.CLOUDFLARE_ACCOUNT_ID,id)
      const report=opts.env.WRANGLER_OUTPUT_FILE_PATH
      reports.push(report)
      writeFileSync(report,JSON.stringify({type:'deploy',worker_name:'signflow-signing',targets:[target]}),{flag:'wx'})
      return
    }
    assert.deepEqual(opts.stdio,['ignore','pipe','ignore'])
    if(args[0]==='whoami'){
      if(login)throw Error('not signed in')
      return JSON.stringify({loggedIn:true,accounts:[{id:'b'.repeat(32)},{id}]})
    }
    if(args[0]==='auth'){
      assert.deepEqual(args,['auth','token','--json'])
      return JSON.stringify({type:'oauth',token:'offline-fixture'})
    }
    assert.deepEqual(args,['secret','list','--format','json','--config','wrangler.jsonc','--name','signflow-signing'])
    assert.equal(opts.env.CLOUDFLARE_ACCOUNT_ID,id)
    return JSON.stringify(names.map(name=>({name,type:'secret_text'})))
  }
  async function request(url,options){
    calls.push(url)
    assert.equal(options.redirect,'error')
    if(url===endpoint+'/desktop/status'){
      events.push('status')
      assert.equal(options.method,'POST')
      assert.equal(options.headers.Origin,'app://signflow')
      assert.equal(options.headers.Authorization,undefined)
      assert.equal(options.body,undefined)
      assert.match(options.headers['X-SignFlow-Client'],/^[0-9a-f-]{36}$/)
      const headers=reports.length&&lag--<=0?{'X-SignFlow-Models':header}:{}
      if(marker&&(uploads.length||names.includes('OPENAI_FLOW_DIVE_KEY')))headers['X-SignFlow-Dive']='1'
      if(marker&&reports.length)Object.assign(headers,{'X-SignFlow-Nova':'1','X-SignFlow-Frames':'1'})
      if(marker&&(uploads[0]?.SIGNFLOW_CONTEXT_LIMIT||names.includes('SIGNFLOW_CONTEXT_LIMIT')))headers['X-SignFlow-Context']='1'
      return Response.json({remaining:null},{headers,status:ready?200:503})
    }
    assert.equal(options.method,'GET')
    assert.equal(options.headers.Authorization,'Bearer offline-fixture')
    const prefix='https://api.cloudflare.com/client/v4/accounts/'
    if(url===prefix+'b'.repeat(32)+'/workers/subdomain')return Response.json({success:true,result:{subdomain:'other'}})
    const worker=prefix+id+'/workers/'
    const result={
      [worker+'subdomain']:{subdomain:domain},
      [worker+'scripts/signflow-signing/subdomain']:{enabled},
      [worker+'scripts/signflow-signing/bindings']:bindings
    }[url]
    assert.ok(result)
    return Response.json({success:true,result})
  }
  const options={run,request,sleep:async()=>{events.push('delay')}}
  function connect({limit='250',key=projectKey,confirmation='DEPLOY'}={}){
    const values=[limit,confirmation]
    return connectDive({...options,
      prompt:async message=>{questions.push(message);events.push('prompt');return values.shift()},
      readKey:async()=>{events.push('hidden');return key}
    })
  }
  function context(limit='2',confirmation='DEPLOY'){
    const answers=[limit,confirmation]
    return connectContext({...options,prompt:async message=>{questions.push(message);return answers.shift()},
      readKey:async()=>assert.fail('Do not ask for a project key')})
  }
  function limit(...answers){
    return setOpenAILimit({...options,prompt:async message=>{questions.push(message);return answers.shift()},
      readKey:async()=>assert.fail('No key needed')})
  }
  return {events,calls,reports,questions,uploads,connect,context,limit,nova:()=>updateNova(options),update:()=>updateModels(options)}
}

test('owner update pins an existing Worker, preserves variables, and only polls status',async()=>{
  const fixture=mock({login:true,lag:1,names:[...required,'EXTRA'],bindings:[ledger,{type:'plain_text',name:'EXTRA'}]})
  assert.equal(await fixture.update(),endpoint)
  assert.deepEqual(fixture.events,['whoami','login','whoami','auth','secret','status','deploy','status','delay','status'])
  assert.equal(fixture.reports.length,1)
  assert(!existsSync(fixture.reports[0]))
  assert(fixture.calls.every(url=>url.startsWith('https://api.cloudflare.com/')||url===endpoint+'/desktop/status'))
})

test('owner update stops before deployment on mismatched account, disabled Worker, missing settings or ledger',async()=>{
  for(const options of [{domain:'wrong'},{enabled:false},{ready:false},{bindings:[]},
      {bindings:[{...ledger,class_name:'Other'}]},{bindings:[ledger,{type:'kv_namespace'}]},
      ...required.map(missing=>({names:required.filter(name=>name!==missing)}))]){
    const f=mock(options)
    await assert.rejects(f.update(),/Nothing was deployed|No deployment was attempted/)
    assert(!f.events.includes('deploy')&&!f.events.includes('login'))
  }
})

test('a bad deployment report or missing View fails verification without redeploying',async()=>{
  for(const options of [{target:'https://signflow-signing.other.workers.dev'},
                        {header:models.replace('iris.5.view','iris.5.glance')}]){
    const f=mock(options)
    await assert.rejects(f.update(),/could not be confirmed|four models could not be verified/)
    assert.equal(f.reports.length,1)
    assert(!existsSync(f.reports[0]))
    assert.equal(f.events.filter(e=>e==='status').length,options.target?1:13)
  }
})

test('Flow Dive setup keeps the key off the terminal and restores echo on input and Ctrl+C',async()=>{
  for(const [inputText,expected] of [[projectKey+'\r',projectKey],['\r',''],[projectKey+'\x03','']]){
    const input=new PassThrough()
    const modes=[],written=[]
    input.isTTY=true
    input.setRawMode=mode=>{input.isRaw=mode;modes.push(mode)}
    const pending=readProjectKey(input,{isTTY:true,write:text=>written.push(text)})
    assert.equal(input.isRaw,true)
    input.write(inputText)
    assert.equal(await pending,expected)
    assert.deepEqual(modes,[true,false])
    assert.equal(written.length,2)
    assert.match(written[0],/hidden/)
    assert(!written.join('').includes(projectKey))
  }
  await assert.rejects(readProjectKey(new PassThrough(),new PassThrough()))
})

test('Flow Dive checks ownership first and only uploads the two additional secrets via stdin',async()=>{
  const f=mock({login:true,lag:1,names:[...required,'EXTRA','FLOW_DIVE_LIMIT']})
  assert.equal(await f.connect(),endpoint)
  assert.deepEqual(f.events,['whoami','login','whoami','auth','secret','status','prompt','hidden','prompt',
    'deploy','upload','secret','status','delay','status'])
  assert.deepEqual(f.uploads,[{OPENAI_FLOW_DIVE_KEY:projectKey,FLOW_DIVE_LIMIT:'250'}])
  assert.equal(f.reports.length,1)
  assert(!existsSync(f.reports[0]))
  assert.match(f.questions[0],/250/)
  assert.match(f.questions[1],/DEPLOY/)
  assert(!JSON.stringify([f.questions,f.calls,f.reports]).includes(projectKey))
  assert(f.calls.every(url=>url.startsWith('https://api.cloudflare.com/')||url===endpoint+'/desktop/status'))
})

test('unverified ownership never prompts for the project key, and a wrong deployment target never receives it',async()=>{
  for(const options of [{domain:'other'},{names:[]},{enabled:false},{ready:false},{bindings:[]}]){
    const f=mock(options)
    await assert.rejects(f.connect(),/Nothing was deployed|No deployment was attempted/)
    assert(!f.events.some(event=>['prompt','hidden','deploy','upload'].includes(event)))
  }
  const f=mock({target:'https://signflow-signing.other.workers.dev'})
  await assert.rejects(f.connect(),/deployment could not be confirmed/)
  assert.equal(f.uploads.length,0)
  assert(!existsSync(f.reports[0]))
})

test('Flow Dive requires a valid allowance, project key and explicit confirmation before changing anything',async()=>{
  for(const input of [{limit:''},{key:''},{confirmation:''},{confirmation:'yes'},{confirmation:'deploy'}]){
    const f=mock()
    assert.equal(await f.connect(input),undefined)
    assert.equal(f.reports.length+f.uploads.length,0)
  }
  for(const limit of ['0','-1','1.5','250.00','1000000000']){
    const f=mock()
    await assert.rejects(f.connect({limit}),/positive whole number/)
    assert(!f.events.includes('hidden'))
    assert.equal(f.reports.length+f.uploads.length,0)
  }
  for(const key of ['not-a-project-key',projectKey+'\nother',projectKey+' ']){
    const f=mock()
    await assert.rejects(f.connect({key}),/valid OpenAI project API key/)
    assert.equal(f.reports.length+f.uploads.length,0)
  }
})

test('Flow Dive checks the secret names, status marker and model list, suppressing private tooling errors',async()=>{
  for(const options of [{marker:false},{header:'iris.5.glance'},{loseSetting:true},{failUpload:true}]){
    const f=mock(options)
    await assert.rejects(f.connect(),error=>{
      assert(!error.message.includes(projectKey))
      assert.match(error.message,/could not be (confirmed|verified)/)
      return true
    })
    assert.equal(f.reports.length,1)
    assert.equal(f.uploads.length,1)
    assert(!existsSync(f.reports[0]))
  }
})

test('context activation requires configured Flow Dive and explicit owner approval, updates only the sublimit',async()=>{
  const names=[...required,'OPENAI_FLOW_DIVE_KEY','FLOW_DIVE_LIMIT']
  const f=mock({names})
  assert.equal(await f.context(),endpoint)
  assert.deepEqual(f.uploads,[{SIGNFLOW_CONTEXT_LIMIT:'2'}])
  assert.match(f.questions[0],/Flow Dive/)
  assert.match(f.questions[1],/DEPLOY/)
  const canceled=mock({names})
  assert.equal(await canceled.context('2',''),undefined)
  assert.equal(canceled.reports.length,0)
  for(const missing of [{},{names,marker:false}]){
    const g=mock(missing)
    await assert.rejects(g.context(),/Connect Flow Dive/)
    assert.equal(g.questions.length+g.reports.length,0)
  }
  await assert.rejects(mock({names}).context('unlimited'),/positive whole number/)
})

test('Nova update reuses the existing keys and quotas without any secret write',async()=>{
  const existing=mock({names:[...required,'OPENAI_FLOW_DIVE_KEY','FLOW_DIVE_LIMIT','SIGNFLOW_CONTEXT_LIMIT']})
  assert.equal(await existing.nova(),endpoint)
  assert.equal(existing.events.filter(x=>x==='deploy').length,1)
  assert.equal(existing.events.filter(x=>x==='secret').length,2)
  assert.deepEqual(existing.uploads,[])
  assert.deepEqual(existing.questions,[])
  for(const missing of [mock(),mock({names:[...required,'OPENAI_FLOW_DIVE_KEY']}),
     mock({names:[...required,'OPENAI_FLOW_DIVE_KEY','FLOW_DIVE_LIMIT'],marker:false})]){
    await assert.rejects(missing.nova(),/Nothing was deployed/)
    assert(!missing.events.includes('deploy'))
  }
})

test('the owner can choose any safe whole number of test requests and skip with zero',async()=>{
  for(const [value,expected] of [['',4],['0',0],[' 1 ',1],['004',4],['12',12],['10000',10000]]){
    assert.equal(await novaTestCount(async()=>value),expected)
  }
  const answers=['-1','1.4','1e3','NaN','9007199254740992','9']
  assert.equal(await novaTestCount(async()=>answers.shift()),9)
  assert.equal(answers.length,0)
  await assert.rejects(verifyNova(async()=>assert.fail(),{count:-1}),/Invalid number/)
})

test('Nova counts each call, paces the same client and never spends extra on a screenshot',async()=>{
  for(const count of [0,1,2,3,4,5,7,9,17]){
    let clock=0,waiting=false
    const times=[],ids=new Set(),messages=[]
    const request=async(url,options)=>{
      assert.equal(url,endpoint+'/desktop/nova')
      times.push(clock)
      ids.add(options.headers['X-SignFlow-Client'])
      const input=JSON.parse(options.body)
      if(input.op==='plan'){
        waiting=!waiting
        return Response.json({actions:[waiting?{type:'screenshot'}:{type:'click',x:484,y:175,button:'left'}]})
      }
      if(input.op==='assess')return Response.json({effect:'routine'})
      const intent=input.latest.startsWith('After')?'append':input.latest.startsWith('Wait')?'stop':
        input.latest.startsWith('Cancel')?'replace':'continue'
      return Response.json({intent})
    }
    await verifyNova(request,{count,log:m=>messages.push(m),now:()=>clock,sleep:async ms=>{clock+=ms}})
    assert.equal(times.length,count)
    assert.equal(ids.size,count?1:0)
    for(let i=8;i<count;i++)assert(times[i]-times[i-8]>60000)
    assert.equal(messages.some(m=>m.includes('Nova is ready')),count>=4)
    if(count===3)assert(messages.some(m=>m.includes('not verified')))
  }
})

test('failed live checks consume no retries and stop the remaining calls',async()=>{
  let calls=0
  await assert.rejects(verifyNova(async()=>{
    if(++calls===1)return Response.json({intent:'append'})
    return Response.json({error:'budget'},{status:429})
  },{count:22}),/1 of 22 checks passed.*shared limit/)
  assert.equal(calls,2)
})

test('the optional shared limit only changes the lifetime allowance after explicit confirmation',async()=>{
  const names=[...required,'OPENAI_FLOW_DIVE_KEY','FLOW_DIVE_LIMIT']
  const f=mock({names})
  assert.equal(await f.limit('1234','SET'),'1234')
  assert.deepEqual(f.uploads,[{FLOW_DIVE_LIMIT:'1234'}])
  assert.equal(f.reports.length,0)
  const canceled=mock({names})
  assert.equal(await canceled.limit('200',''),undefined)
  assert.equal(await canceled.limit(''),undefined)
  await assert.rejects(canceled.limit('0'),/positive whole number/)
  assert.deepEqual(canceled.uploads,[])
  await assert.rejects(mock().limit('123','SET'),/existing Flow Dive/)
})
