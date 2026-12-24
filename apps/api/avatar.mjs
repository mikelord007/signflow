import {randomUUID} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'

const root='https://api.sign-speak.com/v1/sign/generations'
const maxMedia=40*1024*1024
export async function readSelection(req){
  if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))return
  let body=''
  req.setEncoding('utf8')
  for await (const chunk of req){
    body+=chunk
    if(body.length>2048)return
  }
  try{
    const payload=JSON.parse(body)
    if(Object.keys(payload).length!==1||typeof payload.text!=='string')return
    const text=payload.text
    if(!text.trim()||text.length>240||text.split(/\r\n?|\n|\u2028|\u2029/).length>5)return
    return text
  }catch{return}
}

// Never return a bearer token, a signed URL or an arbitrary fetch target to the browser.
export async function renderAvatar(text,key,signal,request=fetch,delay=wait){
  const auth={Authorization:'Bearer '+key}
  let pending=''
  const active=AbortSignal.any([signal,AbortSignal.timeout(85000)])
  try{
    active.throwIfAborted()
    const submit=await request(root,{method:'POST',redirect:'error',headers:{...auth,'Content-Type':'application/json','Idempotency-Key':randomUUID()},
      body:JSON.stringify({model:'slg.3.md',input:{text}}),signal:AbortSignal.timeout(12000)})
    if(!submit.ok)throw Error(submit.status===402?'credits':submit.status===429?'limited':'generation')
    let job=await submit.json()
    if(typeof job.id!=='string'||!/^[\w-]+$/.test(job.id))throw Error('generation')
    pending=root+'/'+job.id
    while(['queued','in_progress'].includes(job.status)){
      active.throwIfAborted()
      await delay(1400,undefined,{signal:active})
      const res=await request(pending,{method:'GET',headers:auth,signal:active,redirect:'error'})
      if(!res.ok)throw Error('generation')
      const update=await res.json()
      if(update.id!==undefined&&update.id!==job.id)throw Error('generation')
      job={...update,id:job.id}
    }
    pending=''
    if(job.status!=='completed')throw Error('generation')
    const url=new URL(job.output.url)
    if(url.protocol!=='https:'||url.username||url.password||url.port||
        !/^(?:[a-z0-9-]+\.)*s3(?:\.[a-z0-9-]+)?\.amazonaws\.com$/.test(url.hostname))throw Error('media')
    const media=await request(url.href,{signal:active,redirect:'error'})
    if(!media.ok||Number(media.headers.get('content-length'))>maxMedia)throw Error('media')
    const chunks=[]
    let size=0
    for await(const chunk of media.body){
      size+=chunk.length
      if(size>maxMedia)throw Error('media')
      chunks.push(chunk)
    }
    const video=Buffer.concat(chunks)
    if(video.toString('ascii',4,8)!=='ftyp')throw Error('media')
    return video
  }finally{
    if(pending)await request(pending+'/cancel',{method:'POST',headers:auth,redirect:'error',signal:AbortSignal.timeout(4500)}).catch(()=>{})
  }
}
