// Only desktop installers go on the public site. In particular, never publish the
// owner kit, evidence archives, workflow logs or GitHub's source archives.
export const store='https://njkmmvfg44fvaart.public.blob.vercel-storage.com/'
export const platforms=['windows','mac-arm64','mac-x64']
export const initial={
  windows:{version:'0.7.0',published:Date.parse('2027-01-01T03:27:51Z'),path:'0.7.0/SignFlow-0.7.0-c506189-x64-Setup.exe'},
  'mac-arm64':{version:'0.7.0',published:0,path:'0.7.0/SignFlow-0.7.0-mac-arm64.zip'},
  'mac-x64':{version:'0.7.0',published:0,path:'0.7.0/SignFlow-0.7.0-mac-x64.zip'}
}
export function identify(name){
  const match=/^SignFlow-(\d{1,6}\.\d{1,6}\.\d{1,6})-(?:(?:[a-f0-9]{7,40}-)?(?:x64-)?Setup\.exe|(mac-arm64|mac-x64)\.zip)$/.exec(name)
  return match&&{version:match[1],platform:match[2]||'windows'}
}
export function checkedDigest(name,checksum){
  const [hash,filename,...extra]=checksum.trim().split(/\s+/)
  if(!/^[a-f0-9]{64}$/i.test(hash)||filename?.replace(/^\*/,'')!==name||extra.length)
    throw Error('Invalid SHA-256 file for '+name)
  return hash.toLowerCase()
}
function newer(candidate,previous){
  const old=previous.version.split('.').map(Number)
  for(const [i,n] of candidate.version.split('.').map(Number).entries()){
    if(n!==old[i])return n>old[i]
  }
  return candidate.published>previous.published
}
export function updates(current,{tag,published,files}){
  const version=/^v?(\d+\.\d+\.\d+)(?:-[a-zA-Z0-9.-]+)?$/.exec(tag)?.[1]
  if(!version||!Number.isSafeInteger(published)||published<1||!Array.isArray(files)||!files.length||files.length>3)
    throw Error('Invalid installer release')
  const seen=new Set(),changes={}
  for(const {name,size,hash} of files){
    const info=identify(name)
    if(!info||typeof name!=='string'||info.version!==version||seen.has(info.platform)||
       !Number.isSafeInteger(size)||size<1||size>1024**3||typeof hash!=='string'||!/^[a-f0-9]{64}$/.test(hash))
      throw Error('Unexpected, mismatched or duplicate installer')
    seen.add(info.platform)
    const entry={version,published,path:'releases/'+hash+'/'+name,size,hash,name}
    if(newer(entry,current[info.platform]))changes[info.platform]=entry
  }
  return changes
}
