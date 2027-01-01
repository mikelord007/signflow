import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {pathToFileURL} from 'node:url'
import {put} from '@vercel/blob/client'
import {checkedDigest,identify,store,updates,initial} from '../packages/releases/installers.mjs'

const repository='mikelord007/signflow'
const endpoint='https://signflow-ashen.vercel.app/api/publish'
const run=(name,...args)=>execFileSync(name,args,{maxBuffer:1024**3})
const api=(path,...args)=>run('gh','api','repos/'+repository+'/'+path,...args)
const digest=data=>createHash('sha256').update(data).digest('hex')

export function sources(release){
  if(release.draft||!release.published_at)throw Error('Publish the GitHub release first')
  const result=[]
  const assets=new Map(release.assets.map(asset=>[asset.name,asset.id]))
  for(const [name,id] of assets){
    if(!identify(name))continue
    const checksum=assets.get(name+'.sha256')
    if(!checksum)throw Error('Missing checksum for '+name)
    result.push({name,id,checksum})
  }
  // Existing previews use commit-pinned links into this repository's LFS branches.
  // Never follow arbitrary URLs in release notes or pass those URLs credentials.
  const links=/https:\/\/github\.com\/mikelord007\/signflow\/raw\/([a-f0-9]{40})\/([\w.-]+)(?=[)\s]|$)/g
  for(const [,commit,name] of (release.body||'').matchAll(links)){
    if(identify(name)&&!result.some(file=>file.name===name))result.push({name,commit})
  }
  if(!result.length)throw Error('No supported SignFlow installers on this release')
  return result
}

function readSource(file){
  const {name,commit}=file
  if(!commit){
    const read=id=>api('releases/assets/'+id,'-H','Accept: application/octet-stream')
    return {data:read(file.id),checksum:read(file.checksum)}
  }
  run('git','fetch','--depth=1','--no-tags','origin',commit)
  const show=path=>run('git','show',commit+':'+path)
  const data=execFileSync('git',['lfs','smudge',name],{input:show(name),maxBuffer:1024**3})
  return {data,checksum:show(name+'.sha256')}
}

async function post(action,release){
  const url=new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL)
  url.searchParams.set('audience',endpoint)
  const response=await fetch(url,{headers:{Authorization:'Bearer '+process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}})
  if(!response.ok)throw Error('GitHub identity request failed')
  const {value}=await response.json()
  const result=await fetch(endpoint,{method:'POST',redirect:'error',
    headers:{Authorization:'Bearer '+value,'Content-Type':'application/json'},
    body:JSON.stringify({...release,action})})
  if(!result.ok)throw Error(action+' failed (HTTP '+result.status+')')
  return result.json()
}

async function upload({path,token},data){
  if(token){
    console.log('::add-mask::'+token)
    await put(path,data,{access:'public',token,multipart:true,
      contentType:path.endsWith('.exe')?'application/octet-stream':'application/zip'})
  }
  const check=await fetch(store+path+'?download=1',{redirect:'error'})
  if(!check.ok)throw Error('Could not verify public download')
  const hash=createHash('sha256')
  for await(const chunk of check.body)hash.update(chunk)
  if(hash.digest('hex')!==digest(data))throw Error('Public download checksum mismatch')
}

export async function sync(release,read=readSource,request=post,transfer=upload){
  const data=new Map()
  const files=sources(release).map(source=>{
    const {name}=source
    const file=read(source)
    const hash=checkedDigest(name,file.checksum.toString())
    if(digest(file.data)!==hash)throw Error('Checksum mismatch for '+name)
    data.set(name,file.data)
    return {name,hash,size:file.data.length}
  })
  const info={files,tag:release.tag_name,published:Date.parse(release.published_at)}
  updates(initial,info) // Validate filenames, version and uniqueness before requesting upload rights.
  const {uploads}=await request('prepare',info)
  for(const entry of uploads){
    const name=entry.path.split('/').at(-1)
    console.log('Verifying public copy of '+name)
    await transfer(entry,data.get(name))
  }
  // Concurrent platform releases can race the conditional catalog write.
  for(let attempt=1;;attempt++){
    try{return await request('publish',info)}
    catch(error){if(attempt>=3)throw error;await wait(2000*attempt)}
  }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const tag=process.env.RELEASE_TAG
  if(!/^v?\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(tag))throw Error('Expected a versioned release tag')
  const release=JSON.parse(api('releases/tags/'+tag))
  if(release.tag_name!==tag)throw Error('Unexpected release')
  const {updated}=await sync(release)
  console.log(updated.length?'Updated '+updated.join(', '):'Already current or superseded')
}
