'use strict'
const {sharedOrigin}=require('./local-proxy.cjs')
const client=require('node:crypto').randomUUID()
async function resolve(input,signal,request=fetch,origin){
  const {validContextInput,validContextPlan,readContextJSON}=await import('./context-protocol.mjs')
  if(!validContextInput(input))throw Error('invalid')
  const endpoint=sharedOrigin(origin??require('node:fs').readFileSync(require('node:path').join(__dirname,'signing-origin.txt'),'utf8').trim())
  if(!endpoint)throw Error('unconfigured')
  signal.throwIfAborted()
  const response=await request(endpoint+'/desktop/context',{method:'POST',redirect:'error',credentials:'omit',
    signal:AbortSignal.any([signal,AbortSignal.timeout(16000)]),body:JSON.stringify(input),
    headers:{Origin:'app://signflow','Content-Type':'application/json','X-SignFlow-Client':client}})
  const plan=await readContextJSON(response)
  signal.throwIfAborted()
  if(!validContextPlan(plan,input))throw Error('invalid')
  return plan
}
module.exports={resolve}
