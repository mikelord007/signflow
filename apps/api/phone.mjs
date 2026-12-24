import {createHash, randomBytes, randomInt} from 'node:crypto'

// One writer, one camera, one take. All pairing data lives in this process.
// The production TLS proxy must protect both this route and /api/session.
const token = () => randomBytes(32).toString('base64url')
const digits = n => String(randomInt(10**n)).padStart(n,'0')
const codeID = value => createHash('sha256').update(value).digest('hex')
const devices = ['Chrome','Windows','Web','iPhone','Android','Mobile']
const heartbeat = 8000
const maxBytes = 32 * 1024
const hasOnly = (body, ...keys) => Object.keys(body).every(k=>k==='action'||keys.includes(k))

export function createPhoneBroker(env, authenticate, now = Date.now) {
  const web=env.SIGNFLOW_ORIGIN
  const allowed = new Set([web,...(env.SIGNFLOW_ALLOWED_ORIGINS||'').split(',').map(s=>s.trim())].filter(Boolean))
  const pending = new Map(), peers = new Map(), pairs = new Set(), attempts = new Map()
  const issued = new Map() // Never recycle an active or recently used pairing code.
  function destroy(p) {
    pending.delete(p.code)
    for(const member of [p.writer,p.phone]){
      if(!member)continue
      peers.delete(member.token)
      attempts.delete('peer/'+member.token)
    }
    p.events.length=0
    pairs.delete(p)
  }
  function sweep(){
    const t=now()
    for(const p of pairs){
      if(p.expires<=t || p.writer.last+heartbeat<=t || (p.phone && p.phone.last+heartbeat<=t))destroy(p)
    }
    for(const [id,a] of attempts)if(a.until<=t)attempts.delete(id)
    for(const [code,expires] of issued)if(expires<=t)issued.delete(code)
  }
  const timer=setInterval(sweep,1000)
  timer.unref()
  function close(){
    clearInterval(timer)
    for(const p of pairs)destroy(p)
    attempts.clear()
    issued.clear()
  }
  function rate(id,limit){
    if(!attempts.has(id)) {
      if(attempts.size>=4096)return false
      attempts.set(id,{count:0,until:now()+60000})
    }
    return ++attempts.get(id).count<=limit
  }
  function peer(origin,device,role) {
    const name=devices.includes(device)?device:(role==='writer'?'Web':'Mobile')
    return {role,name:name+' '+digits(3),origin,token:token(),last:now(),confirmed:false}
  }
  function find(header,origin){
    if(typeof header!=='string'||!/^Bearer [\w-]{43}$/.test(header))return
    const item=peers.get(header.slice(7))
    if(item?.self.origin===origin)return item
  }
  // Called only by the existing /api/session broker. No delegation to avatar or other endpoints.
  function consume(header,origin){
    sweep()
    const item=find(header,origin)
    if(!item)return null
    const {p,self}=item
    if(self!==p.phone||!p.active||p.used)return null
    p.used=true
    p.status='connecting'
    return p.pool
  }
  async function handle(req,res){
    res.setHeader('Cache-Control','no-store')
    const reply=(status,data)=>res.writeHead(status,{'Content-Type':'application/json'}).end(JSON.stringify(data))
    const error=(status,code)=>reply(status,{error:code})
    const origin=req.headers.origin
    if(!web?.startsWith('https://') || !allowed.has(origin) || origin==='null')return error(403,'origin')
    if(req.url!=='/api/phone')return error(400,'invalid')
    res.setHeader('Access-Control-Allow-Origin',origin)
    res.setHeader('Vary','Origin')
    res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type')
    res.setHeader('Access-Control-Allow-Methods','POST')
    if(req.method==='OPTIONS')return res.writeHead(204).end()
    if(req.method!=='POST'||req.headers['content-type']?.split(';')[0]!=='application/json')return error(400,'invalid')
    if(Number(req.headers['content-length'])>maxBytes)return error(413,'size')
    let body
    try {
      let length=0
      const chunks=[]
      for await (const chunk of req){
        length+=chunk.length
        if(length>maxBytes)return error(413,'size')
        chunks.push(chunk)
      }
      body=JSON.parse(Buffer.concat(chunks).toString('utf8'))
    }catch{return error(400,'invalid')}
    if(!body||Array.isArray(body)||typeof body.action!=='string')return error(400,'invalid')
    sweep()
    const {action,device}=body
    const ip=req.socket.remoteAddress
    const header=req.headers.authorization
    if(action==='create'){
      if(!rate('create/'+ip,10))return error(429,'rate')
      const pool=authenticate(header)
      if(!pool)return error(401,'access')
      if(!hasOnly(body,'device'))return error(400,'invalid')
      if(pairs.size>=32||issued.size>=4096)return error(429,'rate')
      const writer=peer(origin,device,'writer')
      let code=digits(8)
      while(issued.has(codeID(code)))code=digits(8)
      issued.set(codeID(code),now()+360000)
      const p={writer,pool,code,expires:now()+120000,status:'ready',events:[],seq:0}
      pending.set(code,p)
      pairs.add(p)
      peers.set(writer.token,{p,self:writer})
      return reply(200,{token:writer.token,code,name:writer.name})
    }
    if(action==='join'){
      if(origin!==web || header || !hasOnly(body,'code','device'))return error(403,'invalid')
      if(!rate('join/'+ip,6)||!rate('join',120))return error(429,'rate')
      if(typeof body.code!=='string'||!/^\d{8}$/.test(body.code))return error(400,'invalid')
      const p=pending.get(body.code)
      if(!p)return error(410,'expired')
      pending.delete(body.code)
      p.code=undefined
      p.phone=peer(origin,device,'phone')
      p.verify=digits(6)
      peers.set(p.phone.token,{p,self:p.phone})
      return reply(200,{token:p.phone.token,name:p.phone.name,other:p.writer.name,verify:p.verify})
    }
    const item=find(header,origin)
    if(!item)return error(410,'expired')
    const {p,self}=item
    if(!rate('peer/'+self.token,600))return error(429,'rate')
    self.last=now()
    if(action==='close'){
      destroy(p)
      return reply(200,{closed:true})
    }
    if(action==='confirm'){
      if(!p.phone||self.confirmed||!hasOnly(body,'verify'))return error(409,'state')
      if(body.verify!==p.verify) {
        destroy(p)
        return error(410,'expired')
      }
      self.confirmed=true
      if(p.phone.confirmed&&p.writer.confirmed){
        p.active=true
        p.expires=now()+180000
      }
    }else if(action==='finish'){
      if(self!==p.writer||!p.active||p.status!=='signing'||p.final)return error(409,'state')
      p.finish=true
    }else if(action==='update'){
      if(self!==p.phone||!p.active||p.final||body.seq!==p.seq+1||p.seq>=256)return error(409,'state')
      if(body.kind==='status'){
        if(!hasOnly(body,'seq','kind','status'))return error(400,'invalid')
        if(['ready','preview'].includes(body.status)){
          // Ignore a delayed preview status once a credential has been consumed.
          if(!p.used)p.status=body.status
        }else if(p.used&&['signing','finalizing'].includes(body.status))p.status=body.status
        else return error(409,'state')
      }else{
        if(!p.used)return error(409,'state')
        if(!hasOnly(body,'seq','kind','text')||!['delta','final'].includes(body.kind)||
          typeof body.text!=='string'||!body.text.trim()||body.text.length>8192||p.events.length>=32)return error(400,'invalid')
        p.status='signing'
        p.events.push({kind:body.kind,text:body.text})
        p.final=body.kind==='final'
      }
      p.seq++
      return reply(200,{accepted:true})
    }else if(action!=='poll'||!hasOnly(body))return error(400,'invalid')
    const other=self===p.writer?p.phone:p.writer
    const data={other:other?.name,verify:p.verify,confirmed:self.confirmed,active:!!p.active,status:p.status}
    if(self===p.phone)data.finish=!!p.finish
    if(action==='poll'&&self===p.writer&&p.active){
      data.events=p.events.splice(0)
      if(p.final)destroy(p)
    }
    return reply(200,data)
  }
  return {handle,consume,close}
}
