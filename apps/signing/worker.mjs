import {mint,desktopDefault,desktopModels} from '../api/mint.mjs'
import {interpretContext,contextLimit} from '../api/context.mjs'
import {validContextInput} from '../desktop/context-protocol.mjs'
import {nova,validNova} from './nova.mjs'
import {interpret,validDiveInput} from './interpret.mjs'

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}
const fail=(status,error)=>Response.json({error},{status,headers})
const unavailable=()=>fail(503,'unavailable')
async function digest(value){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))
  return Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('')
}

function diveConfigured(env){
  return /^[!-~]{10,512}$/.test(env.OPENAI_FLOW_DIVE_KEY||'')&&/^[1-9][0-9]{0,8}$/.test(env.FLOW_DIVE_LIMIT)
}

// Bound actual bytes before decoding, including requests without a length.
async function readText(req,context,computer){
  const limit=computer?1310720:context?12288:4096
  if(!req.body||Number(req.headers.get('Content-Length'))>limit||
    !/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers.get('Content-Type')||''))return
  const reader=req.body.getReader()
  const bytes=new Uint8Array(limit)
  let size=0
  try{
    for(;;){
      const {done,value}=await reader.read()
      if(done)break
      if(size+value.length>bytes.length){await reader.cancel();return}
      bytes.set(value,size)
      size+=value.length
    }
    const input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,size)))
    if(computer?validNova(input):context?validContextInput(input):validDiveInput(input))return input
  }catch{ /* Reject malformed or truncated JSON without forwarding it. */ }
}

// Anonymous by design. An app origin and a rotating client ID are not
// authentication. Enforce capacity on the server even for a modified client.
export default {
  async fetch(req,env){
    try{
      const url=new URL(req.url)
      const client=req.headers.get('X-SignFlow-Client')
      const auth=req.headers.get('Authorization')
      const release=url.pathname==='/desktop/session/release'
      const context=url.pathname==='/desktop/context'
      const computer=url.pathname==='/desktop/nova'
      const text=computer||context||url.pathname==='/desktop/dive'
      if(req.method!=='POST'||url.search||!['/desktop/session','/desktop/status','/desktop/session/release','/desktop/dive','/desktop/context','/desktop/nova'].includes(url.pathname)||
        req.headers.get('Origin')!=='app://signflow'||!uuid.test(client)||
        req.headers.has('Transfer-Encoding')||!text&&(req.headers.get('Content-Length')??'0')!=='0'||
        (release?(!auth?.startsWith('Bearer ')||!uuid.test(auth.slice(7))):auth!==null))return fail(403,'access')
      // Workers can expose a stream even for Content-Length zero.
      if(!text&&req.body&&(req.headers.get('Content-Length')!=='0'||!(await req.body.getReader().read()).done))
        return fail(403,'access')
      const ip=req.headers.get('CF-Connecting-IP')
      if(!ip)return fail(403,'access')
      const model=req.headers.get('X-SignFlow-Model')
      if(model!==null&&(url.pathname!=='/desktop/session'||!desktopModels.includes(model)))return fail(400,'invalid_request')
      const mac=(computer||url.pathname==='/desktop/dive')&&req.headers.get('X-SignFlow-Platform')==='macOS'
      const input=text?await readText(req,context,computer):undefined
      if(text&&!input)return fail(400,'invalid_request')
      // Forward only validated fields over the internal binding. No camera,
      // caller-controlled API parameters, or provider key ever enter a URL.
      const stub=env.LEDGER.get(env.LEDGER.idFromName('desktop-v1'))
      return await stub.fetch('https://internal'+url.pathname,{
        method:'POST',...(text?{body:JSON.stringify(input),signal:req.signal}:{}),headers:{client,ip,...(mac?{platform:'macOS'}:{}),...(release?{lease:auth.slice(7)}:{}),...(model?{model}:{})}
      })
    }catch{return unavailable()}
  }
}

export class SigningLedger {
  constructor(ctx,env){
    this.storage=ctx.storage
    this.env=env
    this.frames=new Map()
    this.exec=(sql,...args)=>Array.from(ctx.storage.sql.exec(sql,...args))
    this.exec('CREATE TABLE IF NOT EXISTS account (id INTEGER PRIMARY KEY, used INTEGER, salt TEXT)')
    this.exec('INSERT OR IGNORE INTO account VALUES (1,0,?)',crypto.randomUUID())
    this.exec('CREATE TABLE IF NOT EXISTS slots (client TEXT PRIMARY KEY, lease TEXT, expires INTEGER)')
    this.exec('CREATE TABLE IF NOT EXISTS recent (network TEXT, issued INTEGER)')
    this.exec('CREATE TABLE IF NOT EXISTS dive_budget (id INTEGER PRIMARY KEY, used INTEGER)')
    this.exec('INSERT OR IGNORE INTO dive_budget VALUES (1,0)')
    this.exec('CREATE TABLE IF NOT EXISTS context_budget (id INTEGER PRIMARY KEY, used INTEGER)')
    this.exec('INSERT OR IGNORE INTO context_budget VALUES (1,0)')
    this.exec('CREATE TABLE IF NOT EXISTS dive_recent (client TEXT, network TEXT, issued INTEGER)')
  }

  // Serialized in one SQLite-backed Durable Object across all edge regions.
  // Limits count attempts before contacting Sign-Speak, including failed mints.
  reserve(client,network,lease,limit,now){
    return this.storage.transactionSync(()=>{
      this.exec('DELETE FROM slots WHERE expires<=?',now)
      this.exec('DELETE FROM recent WHERE issued<=?',now-60000)
      if(this.exec('SELECT used FROM account WHERE id=1')[0].used>=limit)return 'budget'
      if(this.exec('SELECT 1 FROM slots WHERE client=?',client).length)return 'busy'
      if(this.exec('SELECT COUNT(*) n FROM slots')[0].n>=8 ||
        this.exec('SELECT COUNT(*) n FROM recent WHERE network=?',network)[0].n>=20 ||
        this.exec('SELECT COUNT(*) n FROM recent')[0].n>=60)return 'rate_limited'
      this.exec('INSERT INTO slots VALUES (?,?,?)',client,lease,now+135000)
      this.exec('INSERT INTO recent VALUES (?,?)',network,now)
      this.exec('UPDATE account SET used=used+1 WHERE id=1')
    })
  }

  // No transcript, context or action is stored. The lifetime counter is
  // independent of camera sessions and survives failed calls and restarts.
  async text(req,client,context,computer){
    // Context is opt-in and also debits the owner's shared OpenAI cap.
    if(!diveConfigured(this.env)||context&&!contextLimit(this.env.SIGNFLOW_CONTEXT_LIMIT))return fail(503,'configuration')
    const input=await req.json()
    if(computer?!validNova(input):context?!validContextInput(input):!validDiveInput(input))return fail(400,'invalid_request')
    const {salt}=this.exec('SELECT salt FROM account WHERE id=1')[0]
    const [id,network]=await Promise.all([digest(salt+client),digest(salt+req.headers.get('ip'))])
    const now=Date.now()
    const problem=this.storage.transactionSync(()=>{
      this.exec('DELETE FROM dive_recent WHERE issued<=?',now-60000)
      if(this.exec('SELECT used FROM dive_budget WHERE id=1')[0].used>=Number(this.env.FLOW_DIVE_LIMIT))return 'budget'
      if(context&&this.exec('SELECT used FROM context_budget WHERE id=1')[0].used>=Number(this.env.SIGNFLOW_CONTEXT_LIMIT))return 'budget'
      // A screen task is a run of quick steps: about one request every two
      // seconds. Eight a minute made every task stall. The lifetime allowance
      // above and the global window still bound spending.
      if(this.exec('SELECT COUNT(*) n FROM dive_recent WHERE client=?',id)[0].n>=(computer?30:8)||
        this.exec('SELECT COUNT(*) n FROM dive_recent WHERE network=?',network)[0].n>=(computer?40:20)||
        this.exec('SELECT COUNT(*) n FROM dive_recent')[0].n>=60)return 'rate_limited'
      this.exec('INSERT INTO dive_recent VALUES (?,?,?)',id,network,now)
      this.exec('UPDATE dive_budget SET used=used+1 WHERE id=1')
      if(context)this.exec('UPDATE context_budget SET used=used+1 WHERE id=1')
    })
    if(problem)return fail(429,problem)
    await this.storage.sync()
    try{
      if(computer){
        // One short-lived, single-use continuation per client and goal: the
        // model's last call, answered by this app's next screenshot. The
        // follow-up and assessment paths must not consume a pending plan.
        const turn={mac:req.headers.get('platform')==='macOS'}
        const plan=input.op==='plan'
        const fingerprint=plan?await digest(salt+JSON.stringify([turn.mac,input.goal,input.prior,input.previous])):null
        if(plan){
          for(const [client,entry] of this.frames)if(entry.expires<=Date.now())this.frames.delete(client)
          const cached=this.frames.get(id)
          this.frames.delete(id)
          // History only grows within a task. A shorter one is a new task.
          if(cached?.fingerprint===fingerprint&&input.history.length>=cached.steps)turn.pending=cached.next
        }
        // Answering the model's own screenshot request costs a second
        // provider call. Count it against the lifetime allowance, not the
        // per-minute window, and make it durable before the call.
        if(plan)turn.reserve=async()=>{
          const allowed=this.storage.transactionSync(()=>{
            if(this.exec('SELECT used FROM dive_budget WHERE id=1')[0].used>=Number(this.env.FLOW_DIVE_LIMIT))return false
            this.exec('UPDATE dive_budget SET used=used+1 WHERE id=1')
            return true
          })
          if(allowed)await this.storage.sync()
          return allowed
        }
        const result=await nova(input,this.env.OPENAI_FLOW_DIVE_KEY,req.signal,fetch,turn)
        if(turn.next&&!req.signal.aborted){
          if(this.frames.size>=60)this.frames.delete(this.frames.keys().next().value)
          this.frames.set(id,{fingerprint,next:turn.next,steps:input.history.length,expires:Date.now()+180000})
        }
        return Response.json(result,{headers})
      }
      if(context)return Response.json(await interpretContext(input,this.env.OPENAI_FLOW_DIVE_KEY,req.signal),{headers})
      const action=await interpret(input,this.env.OPENAI_FLOW_DIVE_KEY,fetch,req.headers.get('platform')==='macOS')
      return Response.json(action,{headers})
    }catch{return fail(502,'provider')}
  }

  async fetch(req){
    try{
      const path=new URL(req.url).pathname
      const client=req.headers.get('client')
      if(['/desktop/dive','/desktop/context','/desktop/nova'].includes(path))
        return await this.text(req,client,path==='/desktop/context',path==='/desktop/nova')
      if(path==='/desktop/session/release'){
        this.exec('DELETE FROM slots WHERE client=? AND lease=?',client,await digest(req.headers.get('lease')))
        return new Response(null,{status:204,headers})
      }
      const {SIGN_SPEAK_API_KEY:key,SIGNFLOW_TAKES:takes,SIGNFLOW_PROVIDER_CAP_CONFIRMED:cap}=this.env
      if(!/^[!-~]{10,512}$/.test(key||'')||cap!=='yes'||!(/^[1-9][0-9]{0,8}$/.test(takes)))return fail(503,'configuration')
      if(path==='/desktop/status')return Response.json({remaining:null},{
        headers:{...headers,'X-SignFlow-Models':desktopModels.join(','),...(diveConfigured(this.env)?{'X-SignFlow-Dive':'1','X-SignFlow-Nova':'1','X-SignFlow-Frames':'1',...(contextLimit(this.env.SIGNFLOW_CONTEXT_LIMIT)?{'X-SignFlow-Context':'1'}:{})}:{})}
      })
      if(path!=='/desktop/session')return fail(403,'access')
      const model=req.headers.get('model')??undefined
      if(model!==undefined&&!desktopModels.includes(model))return fail(400,'invalid_request')
      const lease=crypto.randomUUID()
      const {salt}=this.exec('SELECT salt FROM account WHERE id=1')[0]
      const [network,slot]=await Promise.all([digest(salt+req.headers.get('ip')),digest(lease)])
      const problem=this.reserve(client,network,slot,Number(takes),Date.now())
      if(problem)return fail(429,problem)
      let issued=false
      try{
        // Ensure the reservation is durable before starting a billable request.
        await this.storage.sync()
        const {material,error,status}=await mint(key,fetch,model??desktopDefault)
        if(error)return fail(status,error)
        const response=Response.json({...material,lease,model},{headers})
        issued=true
        return response
      }finally{
        if(!issued)this.exec('DELETE FROM slots WHERE client=? AND lease=?',client,slot)
      }
    }catch{return unavailable()}
  }
}
