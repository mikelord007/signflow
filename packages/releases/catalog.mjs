import {get,head,put,BlobNotFoundError} from '@vercel/blob'
import {generateClientTokenFromReadWriteToken} from '@vercel/blob/client'
import {initial,updates} from './installers.mjs'

const manifest='releases/latest.json'
export async function catalog(){
  const result=await get(manifest,{access:'public',useCache:false})
  if(!result)return {current:initial}
  return {current:await new Response(result.stream).json(),etag:result.blob.etag}
}

// A GitHub runner gets a short-lived, write-once upload for each exact path.
// Large files never pass through a serverless request body.
async function exists(path){
  try{return await head(path)}
  catch(error){if(error instanceof BlobNotFoundError)return null;throw error}
}
async function prepare(entry){
  const {path,size}=entry
  const token=await exists(path)?null:await generateClientTokenFromReadWriteToken({
    pathname:path,maximumSizeInBytes:size,validUntil:Date.now()+15*60*1000,
    addRandomSuffix:false,allowOverwrite:false
  })
  return {path,token}
}
async function finish(entry){
  const {path,name,size,hash}=entry
  if((await head(path)).size!==size)throw Error('Upload size mismatch')
  const checksum=path+'.sha256'
  if(!await exists(checksum)){
    await put(checksum,hash+'  '+name+'\n',{access:'public',addRandomSuffix:false,contentType:'text/plain'})
  }
}

export async function publish(action,release,storage={catalog,prepare,finish,put}){
  const {current,etag}=await storage.catalog()
  const changes=updates(current,release)
  const entries=Object.values(changes)
  if(action==='prepare')return {uploads:await Promise.all(entries.map(storage.prepare))}
  if(action!=='publish')throw Error('Unknown release operation')
  if(entries.length){
    await Promise.all(entries.map(storage.finish))
    // One conditional write switches all validated platforms and their checksums.
    // Concurrent publishers cannot silently discard another platform's release.
    await storage.put(manifest,JSON.stringify({...current,...changes}),{
      access:'public',contentType:'application/json',addRandomSuffix:false,cacheControlMaxAge:60,
      ...(etag?{ifMatch:etag,allowOverwrite:true}:{allowOverwrite:false})
    })
  }
  return {updated:Object.keys(changes)}
}
