'use strict'

// The broker's per-launch capability is private to the Electron main process.
// It never reaches a URL, command line, renderer, local preference or page.
const origin = 'app://signflow'
const leaseFormat = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const failure = (status,error) => Response.json({error},{status,headers:{'Cache-Control':'no-store'}})
const denied = () => failure(403,'access')
const unavailable = () => failure(503,'configuration')

function connectLocal(pipe, request=fetch) {
  return new Promise((resolve,reject)=>{
    let buffer='', capability='', endpoint='', expires=0, lease='', received=false
    const timer=setTimeout(close,8000)
    function close(){
      clearTimeout(timer)
      buffer=capability=endpoint=lease=''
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
        capability=data.capability
        endpoint='http://127.0.0.1:'+data.port
        expires=data.expires
        buffer=''
        received=true
        clearTimeout(timer)
        resolve(handle)
      }catch{close()}
    })
    async function releaseLease(token){
      if(!endpoint||!token||lease!==token)return denied()
      // Claim before awaiting I/O. A renderer cleanup and a bar cancellation
      // can race, and a later lease must survive this response.
      lease=''
      return releaseToBroker(token)
    }
    async function releaseToBroker(token){
      try{
        const result=await request(endpoint+'/api/session/release',{
          method:'POST',redirect:'error',signal:AbortSignal.timeout(5000),
          headers:{Origin:origin,Authorization:'Bearer '+token}
        })
        return result.status===204?new Response(null,{status:204}):unavailable()
      }catch{return unavailable()}
    }
    async function handle(req, visible, lifetime){
      const release=req.url===origin+'/api/session/release'
      const status=req.url===origin+'/api/local/status'
      if(!endpoint||Date.now()>=expires)return unavailable()
      if(req.method!=='POST'||(!release&&!status&&req.url!==origin+'/api/session')||
          req.headers.get('content-length')&&req.headers.get('content-length')!=='0')return denied()
      if(release){
        if(!lease||req.headers.get('authorization')!=='Bearer '+lease)return denied()
        return releaseLease(lease)
      }
      if(!status&&(!visible||lifetime?.aborted||req.signal?.aborted))return denied()
      try{
        // Never abort the upstream mint with the renderer: the broker may
        // already have reserved a lease that only its response can identify.
        const upstream=await request(endpoint+(status?'/api/local/status':'/api/session'),{
          method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
          headers:{Origin:origin,Authorization:'Bearer '+capability}
        })
        const data=await upstream.json()
        if(!upstream.ok){
          const reason=['budget','busy','rate_limited','quota_exceeded','insufficient_credits',
            'provider','configuration','contract','unavailable'].includes(data?.error)?data.error:'unavailable'
          return failure(upstream.status,reason)
        }
        if(status){
          if(!endpoint||(data?.remaining!==null&&(!Number.isSafeInteger(data?.remaining)||data.remaining<0)))return unavailable()
          const wait=['busy','rate'].includes(data.waiting)&&Number.isSafeInteger(data.retryAt)
            ?{waiting:data.waiting,retryAt:data.retryAt}:{}
          return Response.json({remaining:data.remaining,expires,...wait},{headers:{'Cache-Control':'no-store'}})
        }
        if(!endpoint||!leaseFormat.test(data?.lease))return unavailable()
        if(lifetime?.aborted||req.signal?.aborted||typeof data.secret!=='string'||
            !data.secret||data.secret===capability||!Array.isArray(data.ice)){
          // A late response must not overwrite the active window's token.
          await releaseToBroker(data.lease)
          return unavailable()
        }
        lease=data.lease
        // This signal belongs to the original window, even if a second
        // shortcut has already opened a different bar by the time we return.
        const token=data.lease
        lifetime?.addEventListener('abort',()=>{void releaseLease(token)},{once:true})
        return Response.json({secret:data.secret,ice:data.ice,lease},{headers:{'Cache-Control':'no-store'}})
      }catch{return unavailable()}
    }
  })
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
module.exports={connectLocal,pipeName,connectLauncher}
