// Manual diagnostic only. No private text, images, camera, provider key,
// insertion, or retries. No service contact without owner authorization.
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {randomUUID} from 'node:crypto'
import desktop from '../apps/desktop/context-resolver.cjs'
import {sharedOrigin} from '../apps/desktop/local-proxy.cjs'
import {ready} from '../apps/signing/owner.mjs'
import {resolveContext} from '../packages/core/resolver.ts'

const late='2027-04-16 at 14:30',early='2027-04-13 at 09:15'
const offer=['Available appointments\n• '+late+'\n• '+early]
const products=['Orchid mini / $149.20','Northstar Air / $161.85']
// These phrases and expected texts never enter the system instructions.
// Exact checks intentionally score over-editing as a wrong resolution.
const cases=[
  ['ordinal','Would the second slot still be open for a pair of us?',offer,'Would '+early+' still be open for a pair of us?'],
  ['chronology','Save me the later option, if you can.',offer,'Save me '+late+', if you can.'],
  ['conditional','I could swing the first one only if we switch to video.',offer,'I could swing '+late+' only if we switch to video.'],
  ['refusal','Please rule out the latter. I can’t make it.',offer,'Please rule out '+early+'. I can’t make it.'],
  ['ambiguous','Count me in for that one.',offer,null],
  ['competition','I’m leaning toward the second time.',[...offer,'Other clinic: 2027-05-01 or 2027-05-03'],null],
  ['comparison','How do these two compare on warranty and price?',products,'How do '+products.join(' and ')+' compare on warranty and price?'],
  ['question','For the earlier appointment, would a video call work?',offer,'For '+early+', would a video call work?']
]

export function approvedCalls(args,env){
  if(env.CI||env.GITHUB_ACTIONS||env.BUILDKITE||env.TF_BUILD||args.length!==2||
    args[0]!=='--owner-approved'||!/^--max-calls=[1-8]$/.test(args[1]))return 0
  return Number(args[1].at(-1))
}

export async function measure(count,request){
  if(!Number.isInteger(count)||count<1||count>cases.length||typeof request!=='function')throw Error()
  const totals={correct:0,safeClarification:0,wrong:0,literal:0,unavailable:0}
  const rows=[]
  for(const [id,text,quotes,expected] of cases.slice(0,count)){
    const begin=performance.now()
    let received=false
    const outcome=await resolveContext({text,takeId:randomUUID(),revision:0,enabled:true,consent:true,
      evidence:quotes.map((quote,i)=>({id:'id'+i,quote,lock:quote,source:'group'+i,order:i+1,start:0})),
      signal:new AbortController().signal,request:async(input,signal)=>{
        const plan=await request(input,signal)
        received=true
        return plan
      }})
    const ms=Math.round(performance.now()-begin)
    const result=!received?'unavailable':outcome.decision==='resolved'?
      outcome.draft.text===expected?'correct':'wrong':
      outcome.decision==='needs_clarification'?'safeClarification':'literal'
    totals[result]++
    rows.push({id,expected:expected===null?'clarify':'resolve',result,ms})
    if(!received)break
  }
  return {totals,rows}
}

async function main(){
  const count=approvedCalls(process.argv.slice(2),process.env)
  if(!count)throw Error()
  const origin=sharedOrigin(readFileSync(new URL('../apps/desktop/signing-origin.txt',import.meta.url),'utf8').trim())
  if(!origin||!await ready(origin,fetch,true,true,true))throw Error()
  const result=await measure(count,(input,signal)=>desktop.resolve(input,signal,fetch,origin))
  console.log(JSON.stringify(result,null,2))
  if(result.totals.wrong||result.totals.unavailable)process.exitCode=1
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  main().catch(()=>{
    console.error('Skipped or stopped. Requires owner approval, a confirmed spending cap, a configured context service and a limit of 1–8 calls outside CI.')
    process.exitCode=1
  })
}
