'use strict'

// The broker's per-launch capability is private to the Electron main process.
// It never reaches a URL, command line, renderer, local preference or page.
const {randomUUID} = require('node:crypto')
const origin = 'app://signflow'
const signingModels=Object.freeze(['iris.5.glimpse','iris.5.glance','iris.5.view','iris.5.gaze'])
const leaseFormat = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const failure = (status,error) => Response.json({error},{status,headers:{'Cache-Control':'no-store'}})
const denied = () => failure(403,'access')
const unavailable = () => failure(503,'configuration')

function connectLocal(pipe, request=fetch) {
  return new Promise((resolve,reject)=>{
    let buffer='', received=false
    const connection={}
    const timer=setTimeout(close,8000)
    function close(){
      clearTimeout(timer)
      buffer=connection.capability=connection.endpoint=''
      if(!received)reject(Error('Start SignFlow from the local launcher.'))
    }
    if(!pipe||pipe.isTTY)return close()
    pipe.once('close',close)
    pipe.once('end',close)
    pipe.on('error',close)
    pipe.on('data',chunk=>{
      if(received||chunk.length+buffer.length>256)return close()
      buffer+=chunk.toString('utf8')
      if(!buffer.includes('\n'))return
      try{
        const data=JSON.parse(buffer)
        const now=Date.now()
        if(!Number.isSafeInteger(data.port)||data.port<1024||data.port>65535||
          !Number.isSafeInteger(data.expires)||data.expires<=now||data.expires>now+3600000||
          typeof data.capability!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(data.capability))return close()
        connection.capability=data.capability
        connection.endpoint='http://127.0.0.1:'+data.port
        connection.expires=data.expires
        buffer=''
        received=true
        clearTimeout(timer)
        const proxy=sessionProxy(connection,request)
        // Main-process only. A broken pipe invalidates the capability early.
        Object.defineProperty(proxy,'expires',{get:()=>connection.endpoint?connection.expires:0})
        resolve(proxy)
      }catch{close()}
    })
  })
}

// Only an exact, packaged HTTPS origin can be used. The client identifier is
// generated afresh for this run and is never exposed to either renderer.
function sharedOrigin(value) {
  if(value==='')return ''
  let url
  try{url=new URL(value)}catch{throw Error('Invalid signing origin')}
  const labels=url.hostname.split('.')
  if(url.protocol!=='https:'||url.origin!==value||url.port==='0'||url.hostname.length>253||
    labels.length<2||!labels.every(label=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))||
    !/[a-z]/.test(labels.at(-1))||['local','internal','home','localhost','lan'].includes(labels.at(-1)))
    throw Error('Invalid signing origin')
  return value
}
function connectShared(endpoint, request=fetch) {
  if(!sharedOrigin(endpoint))throw Error('Missing signing origin')
  return sessionProxy({endpoint,client:randomUUID()},request)
}

function iceServers(servers) {
  if(!Array.isArray(servers))return
  const ice=[]
  for(const entry of servers){
    const urls=entry?.urls
    const addresses=Array.isArray(urls)?urls:[urls]
    if(!addresses.length||!addresses.every(url=>typeof url==='string'&&/^(stuns?|turns?):\S+$/i.test(url)))return
    const {username,credential}=entry
    if([username,credential].some(value=>value!==undefined&&typeof value!=='string'))return
    ice.push({urls,username,credential})
  }
  return ice
}

function sessionProxy(connection,request) {
  const {client}=connection
  let lease=''
  function post(path,token,model) {
    const headers={Origin:origin}
    if(model)headers['X-SignFlow-Model']=model
    if(client)headers['X-SignFlow-Client']=client
    if(token)headers.Authorization='Bearer '+token
    else if(!client)headers.Authorization='Bearer '+connection.capability
    return request(connection.endpoint+(client?'/desktop':'/api')+path,{
      method:'POST',redirect:'error',credentials:'omit',headers,
      signal:AbortSignal.timeout(token?5000:15000)
    })
  }
  async function releaseLease(token){
    if(!connection.endpoint||!token||lease!==token)return denied()
    // Claim before awaiting I/O. A renderer cleanup and a bar cancellation
    // can race, and a later lease must survive this response.
    lease=''
    return releaseToBroker(token)
  }
  async function releaseToBroker(token){
    try{
      const result=await post('/session/release',token)
      return result.status===204?new Response(null,{status:204}):unavailable()
    }catch{return unavailable()}
  }
  function statusResponse(remaining,wait={}){
    // The shared service has no expiring local capability. Supply a rolling
    // refresh time within the renderer timer range, never a transport cutoff.
    const expires=client?Date.now()+86400000:connection.expires
    return Response.json({remaining,expires,...wait},{headers:{'Cache-Control':'no-store'}})
  }
  return async function handle(req,visible,lifetime,model,onModel){
    // Only accept a main-process preference. Never forward renderer headers.
    if(model!==undefined&&!signingModels.includes(model))return denied()
    const release=req.url===origin+'/api/session/release'
    const status=req.url===origin+'/api/local/status'
    if(!connection.endpoint||(!client&&Date.now()>=connection.expires))return unavailable()
    if(req.method!=='POST'||(!release&&!status&&req.url!==origin+'/api/session')||
        req.headers.get('content-length')&&req.headers.get('content-length')!=='0'||req.body)return denied()
    if(release){
      if(!lease||req.headers.get('authorization')!=='Bearer '+lease)return denied()
      return releaseLease(lease)
    }
    // Shared availability is checked by the mint itself, never by mounting
    // the editor, opening settings, or a preflight on the signing shortcut.
    if(client&&status)return statusResponse(null)
    if(!status&&(!visible||lifetime?.aborted||req.signal?.aborted))return denied()
    try{
      // Never abort the upstream mint with the renderer: the broker may
      // already have reserved a lease that only its response can identify.
      const upstream=await post(status?'/local/status':'/session',undefined,status?undefined:model)
      const data=await upstream.json()
      if(!upstream.ok){
        const reason=['budget','busy','rate_limited','quota_exceeded','insufficient_credits',
          'provider','configuration','contract','unavailable'].includes(data?.error)?data.error:'unavailable'
        return failure(upstream.status,reason)
      }
      if(status){
        if(!connection.endpoint||(data?.remaining!==null&&(!Number.isSafeInteger(data?.remaining)||data.remaining<0)))return unavailable()
        const wait=['busy','rate'].includes(data.waiting)&&Number.isSafeInteger(data.retryAt)
          ?{waiting:data.waiting,retryAt:data.retryAt}:{}
        return statusResponse(data.remaining,wait)
      }
      if(!connection.endpoint||typeof data?.lease!=='string'||!leaseFormat.test(data.lease))return unavailable()
      const ice=iceServers(data.ice)
      if(lifetime?.aborted||req.signal?.aborted||typeof data.secret!=='string'||!data.secret.trim()||
          data.secret===connection.capability||data.secret===client||!ice){
        // A late response must not overwrite the active window's token.
        await releaseToBroker(data.lease)
        return unavailable()
      }
      // Until the owner updates the shared service, a legacy session
      // without model metadata always uses Glance. Avoid a second mint.
      if(onModel)onModel(signingModels.includes(data.model)?data.model:'iris.5.glance')
      lease=data.lease
      // This signal belongs to the original window, even if a second
      // shortcut has already opened a different bar by the time we return.
      const token=data.lease
      lifetime?.addEventListener('abort',()=>{void releaseLease(token)},{once:true})
      return Response.json({secret:data.secret,ice,lease},{headers:{'Cache-Control':'no-store'}})
    }catch{return unavailable()}
  }
}
function pipeName(challenge) {
  if (!/^[0-9a-f]{64}$/.test(challenge)) throw Error('Invalid launch')
  return '\\\\.\\pipe\\signflow-'+require('node:crypto').createHash('sha256').update(challenge).digest('hex')
}
async function connectLauncher(env) {
  const challenge=env.SIGNFLOW_LAUNCH
  delete env.SIGNFLOW_LAUNCH
  const socket=require('node:net').createConnection(pipeName(challenge))
  socket.once('connect',()=>socket.write(challenge))
  try{return await connectLocal(socket)}
  catch(error){socket.destroy();throw error}
}
module.exports={signingModels,connectLocal,pipeName,connectLauncher,connectShared,sharedOrigin}
