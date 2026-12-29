import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,writeFileSync} from 'node:fs'
import {updateModels} from '../apps/signing/owner.mjs'

const endpoint='https://signflow-signing.signflow.workers.dev'
const models='iris.5.glimpse,iris.5.glance,iris.5.view,iris.5.gaze'
const id='a'.repeat(32)
const required=['SIGN_SPEAK_API_KEY','SIGNFLOW_PROVIDER_CAP_CONFIRMED','SIGNFLOW_TAKES']
const ledger={name:'LEDGER',type:'durable_object_namespace',class_name:'SigningLedger'}
function mock({login=false,domain='signflow',enabled=true,names=required,bindings=[ledger],
               target=endpoint,ready=true,header=models,lag=0}={}){
  const events=[],calls=[],reports=[]
  const run=(args,opts)=>{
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
  return {events,calls,reports,update:()=>updateModels({run,request,sleep:async()=>{events.push('delay')}})}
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
