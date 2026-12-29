import {mint,desktopDefault,desktopModels} from '../api/mint.mjs'

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}
const fail=(status,error)=>Response.json({error},{status,headers})
const unavailable=()=>fail(503,'unavailable')
async function digest(value){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))
  return Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('')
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
      if(req.method!=='POST'||url.search||!['/desktop/session','/desktop/status','/desktop/session/release'].includes(url.pathname)||
        req.headers.get('Origin')!=='app://signflow'||!uuid.test(client)||
        req.headers.has('Transfer-Encoding')||(req.headers.get('Content-Length')??'0')!=='0'||
        (release?(!auth?.startsWith('Bearer ')||!uuid.test(auth.slice(7))):auth!==null))return fail(403,'access')
      // Workers can expose a stream even for Content-Length zero.
      if(req.body&&(req.headers.get('Content-Length')!=='0'||!(await req.body.getReader().read()).done))
        return fail(403,'access')
      const ip=req.headers.get('CF-Connecting-IP')
      if(!ip)return fail(403,'access')
      const model=req.headers.get('X-SignFlow-Model')
      if(model!==null&&(url.pathname!=='/desktop/session'||!desktopModels.includes(model)))return fail(400,'invalid_request')
      // Forward only validated fields over the internal binding. No camera,
      // caller-controlled API parameters, or provider key ever enter a URL.
      const stub=env.LEDGER.get(env.LEDGER.idFromName('desktop-v1'))
      return await stub.fetch('https://internal'+url.pathname,{
        method:'POST',headers:{client,ip,...(release?{lease:auth.slice(7)}:{}),...(model?{model}:{})}
      })
    }catch{return unavailable()}
  }
}

export class SigningLedger {
  constructor(ctx,env){
    this.storage=ctx.storage
    this.env=env
    this.exec=(sql,...args)=>Array.from(ctx.storage.sql.exec(sql,...args))
    this.exec('CREATE TABLE IF NOT EXISTS account (id INTEGER PRIMARY KEY, used INTEGER, salt TEXT)')
    this.exec('INSERT OR IGNORE INTO account VALUES (1,0,?)',crypto.randomUUID())
    this.exec('CREATE TABLE IF NOT EXISTS slots (client TEXT PRIMARY KEY, lease TEXT, expires INTEGER)')
    this.exec('CREATE TABLE IF NOT EXISTS recent (network TEXT, issued INTEGER)')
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

  async fetch(req){
    try{
      const path=new URL(req.url).pathname
      const client=req.headers.get('client')
      if(path==='/desktop/session/release'){
        this.exec('DELETE FROM slots WHERE client=? AND lease=?',client,await digest(req.headers.get('lease')))
        return new Response(null,{status:204,headers})
      }
      const {SIGN_SPEAK_API_KEY:key,SIGNFLOW_TAKES:takes,SIGNFLOW_PROVIDER_CAP_CONFIRMED:cap}=this.env
      if(!/^[!-~]{10,512}$/.test(key||'')||cap!=='yes'||!(/^[1-9][0-9]{0,8}$/.test(takes)))return fail(503,'configuration')
      if(path==='/desktop/status')return Response.json({remaining:null},{
        headers:{...headers,'X-SignFlow-Models':desktopModels.join(',')}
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
