import {createPhoneBroker} from './phone.mjs'
import {createServer} from 'node:http'
import {readFileSync,existsSync,mkdirSync} from 'node:fs'
import {dirname,extname,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {DatabaseSync} from 'node:sqlite'
import {createHash, randomUUID, timingSafeEqual} from 'node:crypto'
import {readSelection,renderAvatar} from './avatar.mjs'

export const session={modalities:['slr'],slr:{model:'iris.5.glance',interim:{model:'iris.5.glimpse',rate_hz:3},fps:30}}
function matches(value,expected){
  if(!expected||expected.length<16)return false
  const a=Buffer.from(value||''),b=Buffer.from('Bearer '+expected)
  return a.length===b.length&&timingSafeEqual(a,b)
}
function leaseId(token){
  return createHash('sha256').update(token).digest('hex')
}

// Do not forward the provider's full payload to the client.
function sessionMaterial(data){
  const secret=data?.client_secret?.value
  if(typeof secret!=='string'||!secret.trim()||!Array.isArray(data.ice_servers))return
  const ice=[]
  for(const entry of data.ice_servers){
    const urls=entry?.urls
    const addresses=Array.isArray(urls)?urls:[urls]
    if(!addresses.length||!addresses.every(url=>typeof url==='string'&&/^(stuns?|turns?):\S+$/i.test(url)))return
    const {username,credential}=entry
    if([username,credential].some(value=>value!==undefined&&typeof value!=='string'))return
    ice.push({urls,username,credential})
  }
  return {secret,ice}
}

export function server(env,request=fetch){
  const origins=[env.SIGNFLOW_ORIGIN,...(env.SIGNFLOW_ALLOWED_ORIGINS||'').split(',')].filter(Boolean).map(s=>s.trim())
  const ledger=env.SIGNFLOW_LEDGER||'.work/usage.sqlite'
  mkdirSync(dirname(ledger),{recursive:true})
  const db=new DatabaseSync(ledger)
  db.exec('CREATE TABLE IF NOT EXISTS uses(pool TEXT, issued INTEGER)')
  db.exec('CREATE TABLE IF NOT EXISTS leases(id TEXT PRIMARY KEY, pool TEXT UNIQUE, expires INTEGER)')
  const attempts=new Map()
  // Only the local owner's general pool can opt out of the lifetime count.
  // Provider billing limits, rate limits and the active lease still apply.
  const localOnly=env.SIGNFLOW_LOCAL_ONLY==='yes'
  const unlimitedLocal=localOnly&&env.SIGNFLOW_PROVIDER_CAP_CONFIRMED==='yes'&&
    env.SIGNFLOW_TAKES==='unlimited'
  // A completed or canceled take frees its slot, never its lifetime allowance.
  // The timeout recovers abandoned slots when a client goes offline.
  function reserve(pool,lease){
    const limit=Number(({judge:env.SIGNFLOW_JUDGE_TAKES,general:env.SIGNFLOW_TAKES,
      judgeAvatar:env.SIGNFLOW_JUDGE_AVATARS,generalAvatar:env.SIGNFLOW_AVATARS})[pool])
    const unlimited=unlimitedLocal&&pool==='general'
    if(!unlimited&&(!Number.isSafeInteger(limit)||limit<1))return 'budget'
    db.exec('BEGIN IMMEDIATE')
    try{
      const now=Date.now()
      db.prepare('DELETE FROM leases WHERE expires<=?').run(now)
      if(!unlimited){
        const {total,recent}=db.prepare('SELECT count(*) total, sum(issued>?) recent FROM uses WHERE pool=?').get(now-60000,pool)
        if(total>=limit)return 'budget'
        if(recent>=3&&!(localOnly&&pool==='general'))return 'rate_limited'
      }
      if(db.prepare('SELECT 1 FROM leases WHERE pool=?').get(pool))return 'busy'
      db.prepare('INSERT INTO leases VALUES(?,?,?)').run(leaseId(lease),pool,now+135000)
      db.prepare('INSERT INTO uses VALUES(?,?)').run(pool,now)
    }finally{db.exec('COMMIT')}
  }
  function release(lease){
    db.prepare('DELETE FROM leases WHERE id=?').run(leaseId(lease))
  }
  const access=token=>matches(token,env.SIGNFLOW_ACCESS_CODE)?'general':matches(token,env.SIGNFLOW_JUDGE_CODE)?'judge':null
  const phone=createPhoneBroker(env,access)
  const app=createServer(async(req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Permissions-Policy','microphone=(), camera=(self)')
    const reply=(status,data)=>res.writeHead(status,{'Content-Type':'application/json'}).end(JSON.stringify(data))
    try{
      const path=new URL(req.url,'http://internal').pathname
      if(localOnly){
        if(req.headers.host!=='127.0.0.1:'+req.socket.localPort||req.socket.remoteAddress!=='127.0.0.1'||
          req.headers.origin!=='app://signflow'||req.method!=='POST'||
          !['/api/session','/api/session/release','/api/local/status'].includes(req.url))return reply(403,{error:'origin'})
        if(path==='/api/local/status'){
          if(access(req.headers.authorization)!=='general')return reply(401,{error:'access'})
          const now=Date.now()
          const slot=db.prepare("SELECT expires FROM leases WHERE pool='general' AND expires>?").get(now)
          const wait=slot?{waiting:'busy',retryAt:slot.expires}:{}
          if(unlimitedLocal)return reply(200,{remaining:null,...wait})
          const limit=Number(env.SIGNFLOW_TAKES)
          // Invalid settings must never serialize NaN as the unlimited marker.
          if(!Number.isSafeInteger(limit)||limit<0)return reply(503,{error:'configuration'})
          const {used}=db.prepare("SELECT count(*) used FROM uses WHERE pool='general'").get()
          return reply(200,{remaining:Math.max(0,limit-used),...wait})
        }
      }
      if(path==='/api/phone')return await phone.handle(req,res)
      if(path==='/health')return reply(200,{ok:true})
      const avatar=path==='/api/avatar'
      if(path==='/api/session'||path==='/api/session/release'||avatar){
        const origin=req.headers.origin
        if(!origin||!origins.includes(origin))return reply(403,{error:'origin'})
        res.setHeader('Access-Control-Allow-Origin',origin)
        res.setHeader('Vary','Origin')
        res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type')
        res.setHeader('Access-Control-Allow-Methods','POST')
        if(req.method==='OPTIONS')return res.writeHead(204).end()
        if(req.method!=='POST'||Number(req.headers['content-length']||0)>(avatar?2048:0)||req.headers['transfer-encoding'])return reply(400,{error:'invalid_request'})
        const token=req.headers.authorization
        const leaseToken=path==='/api/session/release'&&/^Bearer [0-9a-f-]{36}$/.test(token)
        // Only a verified launcher capability or its current lease bypasses
        // the request throttle. A UUID-shaped release alone is not proof.
        const localStart=localOnly&&path==='/api/session'&&matches(token,env.SIGNFLOW_ACCESS_CODE)
        const localRelease=localOnly&&leaseToken&&db.prepare("SELECT 1 FROM leases WHERE pool='general' AND id=?").get(leaseId(token.slice(7)))
        if(!localStart&&!localRelease){
          const ip=req.socket.remoteAddress+path
          const now=Date.now()
          for(const [k,v] of attempts)if(v.until<=now)attempts.delete(k)
          const row=attempts.get(ip)||{n:0,until:now+60000}
          if(++row.n>15||attempts.size>5000)return reply(429,{error:'rate_limited'})
          attempts.set(ip,row)
        }
        if(path==='/api/session/release'){
          if(!leaseToken)return reply(401,{error:'access'})
          release(token.slice(7))
          return res.writeHead(204).end()
        }
        const pool=localStart?'general':access(token)??(path==='/api/session'?phone.consume(token,origin):null)
        if(!pool)return reply(401,{error:'access'})
        // Only the provider can enforce a dollar limit on direct WebRTC calls.
        if(!env.SIGN_SPEAK_API_KEY||env.SIGNFLOW_PROVIDER_CAP_CONFIRMED!=='yes')return reply(503,{error:'configuration'})
        const lease=randomUUID()
        if(avatar){
          const text=await readSelection(req)
          if(!text||res.destroyed)return reply(400,{error:'invalid_text'})
          const problem=reserve(pool+'Avatar',lease)
          if(problem)return reply(429,{error:problem})
          const cancel=new AbortController()
          res.on('close',()=>cancel.abort())
          try{
            const media=await renderAvatar(text,env.SIGN_SPEAK_API_KEY,cancel.signal,request)
            if(!res.destroyed)res.writeHead(200,{'Content-Type':'video/mp4','Content-Length':media.length}).end(media)
          }catch(e){
            if(!res.destroyed)reply(502,{error:['limited','credits'].includes(e.message)?e.message:'avatar'})
          }finally{release(lease)}
          return
        }
        const error=reserve(pool,lease)
        if(error)return reply(429,{error})
        let issued=false
        try{
          const upstream=await request('https://api.sign-speak.com/v1/realtime/client_secrets',{
            method:'POST',signal:AbortSignal.timeout(12000),redirect:'error',
            headers:{Authorization:'Bearer '+env.SIGN_SPEAK_API_KEY,'Content-Type':'application/json'},
            body:JSON.stringify({session})
          })
          const data=await upstream.json().catch(()=>null)
          if(!upstream.ok){
            const code=data?.error?.code
            if(upstream.status===402)return reply(402,{error:'insufficient_credits'})
            if(upstream.status===429)return reply(429,{error:code==='quota_exceeded'?code:'rate_limited'})
            return reply(502,{error:'provider'})
          }
          const material=sessionMaterial(data)
          if(!material)return reply(502,{error:'contract'})
          if(res.destroyed)return
          issued=true
          return reply(200,{...material,lease})
        }finally{
          if(!issued)release(lease)
        }
      }
      if(req.method!=='GET')return reply(405,{error:'method'})
      const name=['/','/try','/try/','/v0.1.0/try','/v0.2.0/try','/v0.3.0/try','/v0.4.0/try','/v0.5.0/try','/v0.5.1/try','/v0.5.2/try','/v0.5.3/try','/v0.5.4/try','/v0.5.5/try','/v0.5.6/try','/phone','/support','/privacy'].includes(path)?'index.html':path.slice(1)
      if(!/^[\w.-]+\.(html|js|css|woff2|png|svg|txt)$/.test(name)||!existsSync('dist/web/'+name))return reply(404,{error:'missing'})
      const type={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.png':'image/png','.svg':'image/svg+xml','.txt':'text/plain'}
      res.setHeader('Content-Security-Policy',"default-src 'self'; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' https://api.sign-speak.com "+(env.SIGNFLOW_ORIGIN||'')+"; frame-ancestors 'none'; object-src 'none'; base-uri 'none'")
      res.writeHead(200,{'Content-Type':type[extname(name)]}).end(readFileSync('dist/web/'+name))
    }catch{if(!res.headersSent)reply(503,{error:'unavailable'});else res.end()}
  })
  app.on('close',phone.close)
  app.on('close',()=>db.close())
  return app
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  if(existsSync('.env'))process.loadEnvFile()
  const port=Number(process.env.PORT||4173)
  server(process.env).listen(port,'127.0.0.1',()=>console.log('SignFlow listening on http://127.0.0.1:'+port))
}
