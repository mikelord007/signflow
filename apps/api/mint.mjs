export const session={modalities:['slr'],slr:{model:'iris.5.glance',interim:{model:'iris.5.glimpse',rate_hz:3},fps:30}}
export const desktopModels=Object.freeze(['iris.5.glimpse','iris.5.glance','iris.5.view','iris.5.gaze'])
export const desktopDefault='iris.5.view'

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

// Only the final recognition model can vary. Build a separate payload for
// each call so concurrent desktop sessions cannot change another selection.
export async function mint(key,request=fetch,model=session.slr.model){
  if(!desktopModels.includes(model))return {status:400,error:'invalid_request'}
  const settings={...session,slr:{...session.slr,model}}
  const failure=(status,{error})=>({status,error})
  try{
    const upstream=await request('https://api.sign-speak.com/v1/realtime/client_secrets',{
      method:'POST',signal:AbortSignal.timeout(12000),redirect:'error',
      headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
      body:JSON.stringify({session:settings})
    })
    const data=await upstream.json().catch(()=>null)
    if(!upstream.ok){
      const code=data?.error?.code
      if(upstream.status===402)return failure(402,{error:'insufficient_credits'})
      if(upstream.status===429)return failure(429,{error:code==='quota_exceeded'?code:'rate_limited'})
      return failure(502,{error:'provider'})
    }
    const material=sessionMaterial(data)
    if(!material)return failure(502,{error:'contract'})
    if(JSON.stringify(material).includes(key))return failure(502,{error:'contract'})
    return {material}
  }catch{return failure(503,{error:'unavailable'})}
}
