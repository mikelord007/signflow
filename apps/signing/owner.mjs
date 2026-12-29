// Run only on the owner's PC. Never include this utility in a desktop build.
import {spawnSync} from 'node:child_process'
import {cpSync,existsSync,mkdtempSync,readFileSync,rmSync,statSync,writeFileSync} from 'node:fs'
import {join,resolve,dirname} from 'node:path'
import {createInterface} from 'node:readline/promises'
import {setTimeout as delay} from 'node:timers/promises'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {parseEnv} from 'node:util'
import {randomUUID} from 'node:crypto'

const cwd=fileURLToPath(new URL('.',import.meta.url))
const cli=join(cwd,'node_modules','wrangler','bin','wrangler.js')
const env={...process.env,WRANGLER_SEND_METRICS:'false',WRANGLER_WRITE_LOGS:'false',
  WRANGLER_HIDE_BANNER:'true',WRANGLER_LOG_SANITIZE:'true',CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV:'false'}
for(const name of Object.keys(env)){
  if(/^(SIGNFLOW_|SIGN_SPEAK_|CLOUDFLARE_API_|CF_API_|WRANGLER_API_|NODE_OPTIONS$)/i.test(name))delete env[name]
}

async function ask(message){
  const rl=createInterface({input:process.stdin,output:process.stdout})
  try{return (await rl.question(message+' ')).trim()}finally{rl.close()}
}

export function secrets(contents,takes){
  const key=parseEnv(contents).SIGN_SPEAK_API_KEY
  if(!/^[!-~]{10,512}$/.test(key||'')||!/^[1-9]\d{0,8}$/.test(takes))throw Error()
  return {SIGN_SPEAK_API_KEY:key,SIGNFLOW_PROVIDER_CAP_CONFIRMED:'yes',SIGNFLOW_TAKES:takes}
}
export function workerAddress(lines){
  for(const line of lines.trim().split('\n').reverse()){
    const item=JSON.parse(line)
    if(item.type!=='deploy'||item.worker_name!=='signflow-signing')continue
    const url=item.targets.find(t=>/^https:\/\/signflow-signing\.[a-z0-9-]+\.workers\.dev$/.test(t))
    if(url)return url
  }
  throw Error()
}
function wrangler(args,options={}){
  const result=spawnSync(process.execPath,[cli,...args],{cwd,env,stdio:'inherit',...options})
  if(result.status!==0)throw Error()
  return result.stdout
}
function findSettings(){
  if(process.platform!=='win32'||!process.env.LOCALAPPDATA)return
  const helper=join(process.env.LOCALAPPDATA,'Programs','SignFlow','resources','app','LegacyConfig.exe')
  if(!existsSync(helper))return
  const result=spawnSync(helper,[],{timeout:4000,windowsHide:true,encoding:'utf8'})
  if(result.status!==0)return
  const file=join(result.stdout.trim(),'.env')
  if(existsSync(file))return file
}
export async function ready(url,request=fetch,models=false){
  const result=await request(url+'/desktop/status',{method:'POST',redirect:'error',signal:AbortSignal.timeout(5000),
    headers:{Origin:'app://signflow','X-SignFlow-Client':randomUUID()}})
  if(result.status!==200||(await result.json()).remaining!==null)return false
  if(!models)return true
  const names=result.headers.get('X-SignFlow-Models')?.split(',').map(value=>value.trim())
  return names?.length===4&&['glimpse','glance','view','gaze'].every(name=>names.includes('iris.5.'+name))
}

const existing='https://signflow-signing.signflow.workers.dev'
class UpdateError extends Error{}

// Only the existing owner's account may receive this update. The public
// health check alone cannot prove that Wrangler controls that subdomain.
export async function updateModels({run=wrangler,request=fetch,sleep=delay}={}){
  let failure='Sign in to Cloudflare with the account that owns '+existing+'.'
  const read=(args,settings=env)=>JSON.parse(run(args,{env:settings,encoding:'utf8',
    stdio:['ignore','pipe','ignore'],timeout:30000}))
  try{
    let user
    try{user=read(['whoami','--json'])}catch{}
    if(!user?.loggedIn){
      run(['login'])
      user=read(['whoami','--json'])
    }
    if(!user?.loggedIn)throw Error()
    // Pipe Wrangler's short-lived login privately. Only Cloudflare's fixed
    // management API receives it, never the Worker or a redirected host.
    const auth=read(['auth','token','--json'])
    if(auth.type!=='oauth'||!auth.token)throw Error()
    async function inspect(id,path){
      const response=await request('https://api.cloudflare.com/client/v4/accounts/'+id+'/workers/'+path,{
        method:'GET',redirect:'error',signal:AbortSignal.timeout(10000),
        headers:{Authorization:'Bearer '+auth.token}
      })
      if(!response.ok)throw Error()
      const body=await response.json()
      if(!body.success)throw Error()
      return body.result
    }
    failure='Cannot verify ownership of '+existing+'. Check the Cloudflare login and Worker permissions. Nothing was deployed.'
    let account
    for(const {id} of user.accounts){
      if(!/^[0-9a-f]{32}$/.test(id))continue
      const domain=await inspect(id,'subdomain').catch(()=>null)
      if(domain?.subdomain==='signflow'){account=id;break}
    }
    if(!account||!(await inspect(account,'scripts/signflow-signing/subdomain')).enabled)throw Error()
    const settings={...env,CLOUDFLARE_ACCOUNT_ID:account}
    const target=['--config','wrangler.jsonc','--name','signflow-signing']
    failure='The existing signing secrets could not be verified. Check Cloudflare Workers settings. Nothing was deployed.'
    const list=read(['secret','list','--format','json',...target],settings)
    if(!['SIGN_SPEAK_API_KEY','SIGNFLOW_PROVIDER_CAP_CONFIRMED','SIGNFLOW_TAKES']
      .every(name=>list.some(item=>item.name===name)))throw Error()
    failure='The existing ledger or bindings do not match this update. Nothing was deployed.'
    const bindings=await inspect(account,'scripts/signflow-signing/bindings')
    const ledger=bindings.find(b=>b.name==='LEDGER')
    if(ledger?.type!=='durable_object_namespace'||ledger.class_name!=='SigningLedger'||
      (ledger.script_name&&ledger.script_name!=='signflow-signing')||
      bindings.some(b=>b!==ledger&&!['secret_text','secret_key','plain_text','json'].includes(b.type)))throw Error()
    failure='The existing signing service is not ready. No deployment was attempted.'
    if(!await ready(existing,request))throw Error()
    failure='Cloudflare deployment could not be confirmed. Check the deployment history for '+existing+'.'
    const report=join(cwd,'deploy-'+randomUUID()+'.log')
    try{
      run(['deploy',...target,'--keep-vars'],{env:{...settings,WRANGLER_OUTPUT_FILE_PATH:report}})
      if(workerAddress(readFileSync(report,'utf8'))!==existing)throw Error()
    }finally{rmSync(report,{force:true})}
    failure='Cloudflare accepted the deployment but the four models could not be verified. Check '+existing+' in Workers & Pages.'
    for(let i=0;i<12;i++){
      if(await ready(existing,request,true).catch(()=>false))return existing
      if(i<11)await sleep(3000)
    }
  }catch{ /* Keep private command output and API responses out of errors. */ }
  throw new UpdateError(failure)
}

// Cloudflare maps Windows ARM64 to the x64 workerd executable via Windows 11
// emulation. npm skips that optional package on ARM. Install just that pinned
// binary in isolation, preserving native ARM builds of esbuild and sharp.
function prepareWindows(){
  if(process.platform!=='win32'||process.arch!=='arm64')return
  const name='@cloudflare/workerd-windows-64'
  const path='node_modules/'+name
  const dest=join(cwd,path)
  if(existsSync(join(dest,'bin','workerd.exe')))return
  const pin=JSON.parse(readFileSync(join(cwd,'package-lock.json'),'utf8')).packages[path]
  const project=mkdtempSync(join(cwd,'runtime-'))
  try{
    const pkg={name:'signflow-windows-runtime',dependencies:{[name]:pin.version}}
    writeFileSync(join(project,'package.json'),JSON.stringify(pkg))
    writeFileSync(join(project,'package-lock.json'),JSON.stringify({
      name:pkg.name,lockfileVersion:3,requires:true,packages:{'':pkg,[path]:{...pin,optional:false}}
    }))
    const npm=join(dirname(process.execPath),'node_modules/npm/bin/npm-cli.js')
    const result=spawnSync(process.execPath,[npm,'ci','--cpu=x64','--force','--loglevel=error','--ignore-scripts','--no-audit','--no-fund'],
      {cwd:project,stdio:'inherit',env})
    if(result.status!==0)throw Error()
    cpSync(join(project,path),dest,{recursive:true})
  }finally{rmSync(project,{recursive:true,force:true})}
}

async function main(){
  prepareWindows()
  if(process.argv[2]==='--update-models'){
    console.log('Checking access to '+existing+' and updating its models...')
    await updateModels()
    console.log('Update verified. Glimpse, Glance, View and Gaze are available. No signing sessions were started.')
    return
  }
  if(process.argv[2]==='--check')return wrangler(['deploy','--config','wrangler.jsonc','--dry-run'])
  console.log('SignFlow owner setup\nThis publishes an anonymous signing service named signflow-signing.')
  console.log('Anyone who discovers its address can use your Sign-Speak credits.')
  console.log('Set a spending limit with Sign-Speak and disable automatic top-ups first.')
  console.log('Your existing key will be stored as a Cloudflare secret. Never paste it here.')
  let file=findSettings()
  if(file&&await ask('Use the settings from your existing installation? [y/N]')!=='y')file=undefined
  if(!file){
    const location=(await ask('Drag your original SignFlow project folder into this window, then press Enter.')).replace(/^"|"$/g,'')
    if(!location)return
    file=join(resolve(location),'.env')
  }
  if(!existsSync(file)||!statSync(file).isFile()||statSync(file).size>65536){
    console.error('Could not find the original .env settings file. Choose the folder that contains it.')
    process.exitCode=1
    return
  }
  const takes=await ask('How many total session requests should all shared installations have together? Enter a whole number.')
  let packet
  try{packet=secrets(readFileSync(file,'utf8'),takes)}
  catch{
    console.error('Check your existing Sign-Speak settings and enter a positive whole number for the allowance.')
    process.exitCode=1
    return
  }
  console.log('Failed and canceled requests count. Re-running this setup changes the lifetime limit without resetting usage.')
  if(await ask('Type YES to confirm the provider limit is active and continue with Cloudflare.')!=='YES')return
  wrangler(['login'])
  wrangler(['whoami'])
  if(await ask('Check the account above. Type DEPLOY to publish signflow-signing or press Enter to cancel.')!=='DEPLOY'){
    console.log('Setup canceled. No service was published and your key stayed on this PC.')
    return
  }
  const report=join(cwd,'deploy-'+randomUUID()+'.log')
  let url
  try{
    wrangler(['deploy','--config','wrangler.jsonc'],{env:{...env,WRANGLER_OUTPUT_FILE_PATH:report}})
    url=workerAddress(readFileSync(report,'utf8'))
  }finally{rmSync(report,{force:true})}
  console.log('Storing the settings privately in Cloudflare...')
  // Send only the approved settings to Wrangler on stdin. Never put them on
  // the command line, in generated files, or in deployment output.
  wrangler(['secret','bulk','--config','wrangler.jsonc'],{input:JSON.stringify(packet)+'\n',stdio:['pipe','ignore','ignore']})
  for(let i=0;i<12;i++){
    if(await ready(url).catch(()=>false)){
      console.log('\nSetup complete. Send only this public address to your SignFlow builder.\n'+url)
      return
    }
    await delay(3000)
  }
  console.error('Deployment returned '+url+' but the service is not ready yet. Check Workers & Pages in Cloudflare.')
  process.exitCode=1
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  main().catch(error=>{
    console.error(error instanceof UpdateError?error.message:
      'Setup stopped. Check Cloudflare access and the last successful step before trying again. Do not share your key or settings file.')
    process.exitCode=1
  })
}
