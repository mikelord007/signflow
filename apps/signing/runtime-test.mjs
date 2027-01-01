// Build the same worker as the owner kit, execute it in workerd, and intercept
// every outbound request. No Cloudflare login, provider or real secrets.
import {Miniflare,Response,convertV4MiniflareOptions} from 'miniflare'
import {spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {ready,secrets,workerAddress,verifyNova} from './owner.mjs'
import desktop from '../desktop/context-resolver.cjs'
import {connectShared} from '../desktop/local-proxy.cjs'

const url=workerAddress(JSON.stringify({type:'deploy',worker_name:'signflow-signing',
  targets:['https://signflow-signing.fixture.workers.dev']}))
const config=JSON.parse(readFileSync('wrangler.jsonc'))
const settings=secrets('SIGN_SPEAK_API_KEY=offline-owner-fixture\nSIGNFLOW_ACCESS_CODE=omit-this-code','4')
assert.deepEqual(Object.keys(settings).sort(),['SIGNFLOW_PROVIDER_CAP_CONFIRMED','SIGNFLOW_TAKES','SIGN_SPEAK_API_KEY'])
assert.throws(()=>secrets('SIGN_SPEAK_API_KEY=offline-owner-fixture','unlimited'))
assert.throws(()=>workerAddress('{"type":"deploy","worker_name":"signflow-signing","targets":["https://signflow-signing.fixture.workers.dev.attacker.example"]}'))
const build=spawnSync(process.execPath,['node_modules/wrangler/bin/wrangler.js','deploy','--dry-run','--outdir','.work/worker-build'],{
  stdio:'inherit',env:{...process.env,WRANGLER_SEND_METRICS:'false',WRANGLER_HIDE_BANNER:'true'}
})
assert.equal(build.status,0)
const literal={decision:'literal',intent:'none',candidates:[],fragments:[]}
const input={text:'See you then.',sources:[{id:'s1',group:1,quote:'Hello'}]}
let count=0,checks=0
const mf=new Miniflare(convertV4MiniflareOptions({
  cf:false,modules:true,scriptPath:'.work/worker-build/worker.js',
  compatibilityDate:config.compatibility_date,compatibilityFlags:config.compatibility_flags,
  durableObjects:{LEDGER:{className:'SigningLedger',useSQLite:true}},bindings:{...settings,OPENAI_FLOW_DIVE_KEY:crypto.randomUUID(),FLOW_DIVE_LIMIT:'6',SIGNFLOW_CONTEXT_LIMIT:'1'},
  outboundService:async req=>{
    if(req.url==='https://api.openai.com/v1/responses'){
      const body=await req.json()
      if(body.tools){
        assert.deepEqual(body.tools,[{type:'computer'}])
        const image='data:image/jpeg;base64,'+readFileSync('nova-check.b64','utf8').trim()
        if(body.input.length===1){
          assert.equal(body.input[0].content[1].image_url,image)
          return Response.json({status:'completed',output:[{type:'computer_call',call_id:'sample',status:'completed',
            actions:[{type:'screenshot'}]}]})
        }
        assert.deepEqual(body.input.at(-1),{type:'computer_call_output',call_id:'sample',
          output:{type:'computer_screenshot',image_url:image}})
        return Response.json({status:'completed',output:[{type:'computer_call',status:'completed',actions:[
          {type:'click',button:'left',x:484,y:175}]}]})
      }
      if(body.text.format.name!=='context_substitutions'){
        const result=body.text.format.name==='immediate_effect'?{effect:'routine',detail:''}:{intent:JSON.parse(body.input).latest.includes('cancel')?'stop':'append'}
        return Response.json({status:'completed',output:[{type:'message',content:[
          {type:'output_text',text:JSON.stringify(result)}]}]})
      }
      assert.deepEqual(JSON.parse(body.input),input)
      assert.equal(body.text.format.name,'context_substitutions')
      ++checks
      return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(literal)}]}]})
    }
    assert.equal(req.url,'https://api.sign-speak.com/v1/realtime/client_secrets')
    assert.equal(req.headers.get('authorization'),'Bearer '+settings.SIGN_SPEAK_API_KEY)
    assert.deepEqual(await req.json(),{session:{modalities:['slr'],slr:{
      model:count===0?'iris.5.gaze':'iris.5.view',interim:{model:'iris.5.glimpse',rate_hz:3},fps:30
    }}})
    return Response.json({client_secret:{value:'temporary-'+(++count)},ice_servers:[],extra:settings.SIGN_SPEAK_API_KEY})
  }
}))
try{
  const request=(endpoint,options)=>mf.dispatchFetch(endpoint,{
    method:options.method,body:options.body,headers:{...options.headers,'CF-Connecting-IP':'192.0.2.1'}
  })
  assert(await ready(url,request))
  const run=()=>desktop.resolve(input,new AbortController().signal,request,url)
  assert.deepEqual(await run(),literal)
  await assert.rejects(run())
  assert.equal(checks,1)
  assert(await ready(url,request,true,true,true,true))
  // One context call, four Nova checks and one inline screenshot continuation.
  assert(await verifyNova(request))
  await assert.rejects(verifyNova(request),/shared limit/)
  const headers={Origin:'app://signflow','X-SignFlow-Client':crypto.randomUUID()}
  const post=(path,extra)=>request(url+'/desktop/'+path,{method:'POST',headers:{...headers,...extra}})
  const status=await post('status')
  assert.equal(status.headers.get('X-SignFlow-Models'),'iris.5.glimpse,iris.5.glance,iris.5.view,iris.5.gaze')
  assert.deepEqual(await status.json(),{remaining:null})
  assert.equal((await post('session',{'X-SignFlow-Model':'invalid'})).status,400)
  assert.equal(count,0)
  const a=connectShared(url,request),b=connectShared(url,request)
  const start=async (proxy,model,onModel)=>{
    const response=await proxy(new Request('app://signflow/api/session',{method:'POST'}),true,undefined,model,onModel)
    assert.equal(response.status,200)
    const result=await response.json()
    assert(!JSON.stringify(result).includes(settings.SIGN_SPEAK_API_KEY))
    return result
  }
  const release=async(proxy,token)=>{
    const response=await proxy(new Request('app://signflow/api/session/release',{method:'POST',
      headers:{Authorization:'Bearer '+token}}),false)
    assert.equal(response.status,204)
  }
  const observed=[]
  const picked=await start(a,'iris.5.gaze',actual=>observed.push(actual))
  assert.deepEqual(observed,['iris.5.gaze'])
  assert(!('model' in picked))
  await release(a,picked.lease)
  const [one,two]=await Promise.all([start(a),start(b)])
  assert.notEqual(one.secret,two.secret)
  await Promise.all([release(a,one.lease),release(b,two.lease)])
  await release(a,(await start(a)).lease)
  const stopped=await b(new Request('app://signflow/api/session',{method:'POST'}),true)
  assert.equal(stopped.status,429)
  assert.equal((await stopped.json()).error,'budget')
  assert.equal(count,4)
  console.log('Owner status and workerd passed with model selection, two anonymous desktop clients, repeated signing and enforced capacity.')
}finally{await mf.dispose()}
