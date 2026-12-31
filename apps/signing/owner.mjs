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
  if(/^(SIGNFLOW_|SIGN_SPEAK_|OPENAI_|FLOW_DIVE_|CLOUDFLARE_API_|CF_API_|WRANGLER_API_|WRANGLER_OUTPUT_|NODE_OPTIONS$|NODE_DEBUG$)/i.test(name))delete env[name]
}

async function ask(message){
  const rl=createInterface({input:process.stdin,output:process.stdout})
  try{return (await rl.question(message+' ')).trim()}finally{rl.close()}
}

// A terminal interface disables native echo. Deliberately supply no
// readline output stream and keep no history, including on cancellation.
export async function readProjectKey(input=process.stdin,output=process.stdout){
  if(!input.isTTY||!output.isTTY||typeof input.setRawMode!=='function')throw Error()
  const rl=createInterface({input,terminal:true,historySize:0})
  rl.once('SIGINT',()=>rl.close())
  try{
    if(!input.isRaw)throw Error()
    output.write('Paste the OpenAI project API key here and press Enter. Input is hidden. ')
    for await(const line of rl)return line.trim()
    return ''
  }finally{rl.close();output.write('\n')}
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
export async function ready(url,request=fetch,models=false,dive=false,context=false,nova=false){
  const result=await request(url+'/desktop/status',{method:'POST',redirect:'error',signal:AbortSignal.timeout(5000),
    headers:{Origin:'app://signflow','X-SignFlow-Client':randomUUID()}})
  if(result.status!==200||(await result.json()).remaining!==null)return false
  if(dive&&result.headers.get('X-SignFlow-Dive')!=='1')return false
  if(context&&result.headers.get('X-SignFlow-Context')!=='1')return false
  if(nova&&(result.headers.get('X-SignFlow-Nova')!=='1'||result.headers.get('X-SignFlow-Frames')!=='1'))return false
  if(!models)return true
  const names=result.headers.get('X-SignFlow-Models')?.split(',').map(value=>value.trim())
  return names?.length===4&&['glimpse','glance','view','gaze'].every(name=>names.includes('iris.5.'+name))
}

const existing='https://signflow-signing.signflow.workers.dev'
class UpdateError extends Error{}

const defaultChecks=4
export async function novaTestCount(prompt=ask){
  let message='How many live OpenAI test requests? Each uses the shared allowance. Press Enter for '+defaultChecks+' or type 0 to skip.'
  for(;;){
    const value=(await prompt(message)).trim()
    if(value==='')return defaultChecks
    if(/^\d+$/.test(value)&&Number.isSafeInteger(Number(value)))return Number(value)
    message='Enter a whole number of requests, such as 1, 3 or 10. Use 0 to skip.'
  }
}

// Exercise the deployed service on a fixed synthetic 640 × 360 image.
// Never inspect the owner's desktop or execute the returned action.
export async function verifyNova(request=fetch,{count=defaultChecks,log=()=>{},sleep=delay,now=Date.now}={}){
  if(!Number.isSafeInteger(count)||count<0)throw new UpdateError('Invalid number of requests.')
  if(!count)return true
  const image=readFileSync(join(cwd,'nova-check.b64'),'utf8').trim()
  const client=randomUUID()
  const goal='Turn on Bluetooth by clicking the Turn on button.'
  async function call(op,params){
    try{
      const res=await request(existing+'/desktop/nova',{method:'POST',redirect:'error',
        headers:{Origin:'app://signflow','Content-Type':'application/json','X-SignFlow-Client':client},
        body:JSON.stringify({op,goal,history:[],...params}),signal:AbortSignal.timeout(55000)})
      if(res.status===429){
        const {error}=await res.json()
        if(error==='budget')throw new UpdateError('Nova reached the shared limit. Review the lifetime allowance with Set OpenAI Limit.cmd.')
        throw new UpdateError('Nova reached the shared minute limit. Wait a minute and try Check Nova.cmd again.')
      }
      if(!res.ok)throw Error()
      return await res.json()
    }catch(error){
      if(error instanceof UpdateError)throw error
      throw new UpdateError('Nova could not verify '+op+'. Check the Worker deployment and OpenAI project access, then run Check Nova.cmd.')
    }
  }
  let awaitingFrame=false,verifiedClick=false
  const follow=(latest,expected)=>async()=>{
    const result=await call('follow',{queued:[],latest})
    if(result.intent!==expected)throw new UpdateError('Nova did not recognize the sample instruction.')
  }
  const checks=[
    ['Queue a task',follow('After that, open YouTube in Chrome.','append')],
    ['Routine action',async()=>{
      const result=await call('assess',{image,action:{kind:'click',at:[484,175],app:'SystemSettings',
        roleName:'ControlType.Button',control:'Turn on'}})
      if(result.effect!=='routine')throw new UpdateError('Nova did not recognize the sample toggle as routine.')
    }],
    ['Bluetooth button',async()=>{
      const plan=await call('plan',{image})
      if(!awaitingFrame&&plan.actions?.length===1&&plan.actions[0]?.type==='screenshot'){
        awaitingFrame=true
        log('The model requested a fresh screenshot.')
        return
      }
      const click=plan.actions?.find(a=>a.type!=='move')
      if(click?.type!=='click'||click.button!=='left'||!Number.isInteger(click.x)||!Number.isInteger(click.y)||
         click.x<414||click.x>=554||click.y<148||click.y>=202)
        throw new UpdateError('The model did not select the sample Bluetooth button. No click was performed.')
      awaitingFrame=false
      verifiedClick=true
    }],
    ['Stop',follow('Wait, cancel this task and stop now.','stop')],
    ['Replace a task',follow('Cancel that and open Calendar instead.','replace')],
    ['Continue',follow('Yes, keep going.','continue')]
  ]
  // Count individual calls, including partial rounds. Keep one client ID
  // and respect the Worker's rolling eight-request window during long runs.
  const recent=[]
  let index=0
  for(let i=0;i<count;i++){
    if(recent.length===8){
      const wait=recent.shift()+61000-now()
      if(wait>0){
        log('Waiting '+Math.ceil(wait/1000)+' seconds for the next request window.')
        await sleep(wait)
      }
    }
    const [title,run]=checks[index]
    log('['+(i+1)+'/'+count+'] '+title)
    try{await run()}
    catch(error){
      throw new UpdateError(i+' of '+count+' checks passed. Stopped at '+title+'. '+
        (error instanceof UpdateError?error.message:'Unexpected response from the service.'))
    }
    if(!awaitingFrame)index=(index+1)%checks.length
    recent.push(now())
  }
  if(awaitingFrame)log('Test count reached before the next screenshot. The last click was not verified.')
  log('Passed '+count+' of '+count+' live OpenAI requests.'+(verifiedClick?' Nova is ready.':''))
  return true
}

// Only the existing owner's account may receive this update. The public
// health check alone cannot prove that Wrangler controls that subdomain.
export function setOpenAILimit(options){return updateExisting(options,'limit')}
export function updateNova(options){return updateExisting(options,'nova')}
export function updateModels(options){return updateExisting(options,'models')}
export function connectDive(options){return updateExisting(options,'dive')}
export function connectContext(options){return updateExisting(options,'context')}
async function updateExisting({run=wrangler,request=fetch,sleep=delay,prompt=ask,readKey=readProjectKey}={},mode){
  const dive=mode==='dive',context=mode==='context',nova=mode==='nova',limitOnly=mode==='limit'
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
    let packet
    if(nova||limitOnly){
      failure='The existing Flow Dive key and budget must be configured first. Nothing was deployed.'
      if(!['OPENAI_FLOW_DIVE_KEY','FLOW_DIVE_LIMIT'].every(name=>list.some(item=>item.name===name))||
        !await ready(existing,request,false,true))throw Error()
    }
    if(limitOnly){
      failure='Enter a positive whole number of up to nine digits. No setting was changed.'
      const limit=await prompt('New lifetime OpenAI request total across all installations, including past usage (Enter to cancel)?')
      if(!limit)return
      if(!/^[1-9]\d{0,8}$/.test(limit))throw Error()
      if(await prompt('Type SET to replace the shared lifetime limit with '+limit+', or press Enter to cancel.')!=='SET')return
      packet={FLOW_DIVE_LIMIT:limit}
    }
    if(context){
      failure='Connect Flow Dive first to configure the shared project and budget. Nothing was deployed.'
      if(!['OPENAI_FLOW_DIVE_KEY','FLOW_DIVE_LIMIT'].every(name=>list.some(item=>item.name===name))||
        !await ready(existing,request,false,true))throw Error()
      failure='Enter a positive whole number of up to nine digits. Nothing was deployed.'
      const limit=await prompt('Enter the lifetime maximum for context requests across all installations. Each also consumes one Flow Dive request.')
      if(!limit)return
      if(!/^[1-9]\d{0,8}$/.test(limit))throw Error()
      packet={SIGNFLOW_CONTEXT_LIMIT:limit}
      if(await prompt('Type DEPLOY to enable OpenAI text resolution with this limit of '+limit+', or press Enter to cancel.')!=='DEPLOY')return
    }
    if(dive){
      failure='Enter a positive whole number of up to nine digits. Nothing was deployed.'
      const limit=await prompt('Enter the lifetime maximum for Flow Dive requests across all installations (suggested 250).')
      if(!limit)return
      if(!/^[1-9]\d{0,8}$/.test(limit))throw Error()
      failure='Use a local terminal and a valid OpenAI project API key. Nothing was deployed.'
      const key=await readKey()
      if(!key)return
      if(!/^sk-proj-[A-Za-z0-9_-]{20,480}$/.test(key))throw Error()
      packet={OPENAI_FLOW_DIVE_KEY:key,FLOW_DIVE_LIMIT:limit}
      if(await prompt('Type DEPLOY to store the key and lifetime limit of '+limit+' in Cloudflare, or press Enter to cancel.')!=='DEPLOY')return
    }
    if(!limitOnly){
      failure='Cloudflare deployment could not be confirmed. Check the deployment history for '+existing+'.'
      const report=join(cwd,'deploy-'+randomUUID()+'.log')
      try{
        run(['deploy',...target,'--keep-vars'],{env:{...settings,WRANGLER_OUTPUT_FILE_PATH:report}})
        if(workerAddress(readFileSync(report,'utf8'))!==existing)throw Error()
      }finally{rmSync(report,{force:true})}
    }
    if(packet){
      failure='The OpenAI settings could not be confirmed. Check its settings in Cloudflare.'
      // Wrangler sends only the new settings as a merge patch. No
      // credentials in command arguments, environment, output or files.
      run(['secret','bulk',...target],{env:settings,input:JSON.stringify(packet)+'\n',
        stdio:['pipe','ignore','ignore'],timeout:60000})
      const after=read(['secret','list','--format','json',...target],settings)
      const names=new Set(after.map(item=>item.name))
      if(![...list.map(item=>item.name),...Object.keys(packet)].every(name=>names.has(name)))throw Error()
    }
    if(limitOnly){
      if(!await ready(existing,request,false,true))throw Error()
      return packet.FLOW_DIVE_LIMIT
    }
    if(nova){
      failure='The Worker was updated but the existing settings could not be verified. Check Workers & Pages.'
      const after=read(['secret','list','--format','json',...target],settings)
      if(!list.every(item=>after.some(entry=>entry.name===item.name)))throw Error()
    }
    failure=nova?'Cloudflare accepted the update but Nova was not verified. Check Workers & Pages.':
      context?'The Worker was updated, but context support could not be verified. Check the OpenAI settings in Cloudflare.':
      dive?'The Worker was updated, but Flow Dive and the signing models could not be verified. Check '+existing+' in Workers & Pages.':
      'Cloudflare accepted the deployment but the four models could not be verified. Check '+existing+' in Workers & Pages.'
    for(let i=0;i<12;i++){
      if(await ready(existing,request,true,dive||context||nova,context||nova&&list.some(item=>item.name==='SIGNFLOW_CONTEXT_LIMIT'),nova).catch(()=>false))return existing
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
  if(process.argv[2]==='--set-openai-limit'){
    console.log('This changes the shared lifetime request limit. Past usage counts. A lower limit can stop service immediately.')
    console.log('This leaves the existing key, Worker code and per-minute limits in place.')
    const limit=await setOpenAILimit()
    console.log(limit?'Shared lifetime limit updated to '+limit+' requests.':'Canceled. No change.')
    return
  }
  if(['--update-nova','--check-nova'].includes(process.argv[2])){
    if(process.argv[2]==='--update-nova'){
      console.log('Updating the existing SignFlow Worker. The OpenAI key and shared allowance stay in Cloudflare.')
      await updateNova()
      console.log('Nova deployment verified. The existing secrets are present.')
    }
    console.log('These tests use sample data. No desktop actions will run. The app limit stays unchanged.')
    const count=await novaTestCount()
    if(!count){console.log('Skipped live OpenAI checks.');return}
    await verifyNova(fetch,{count,log:console.log})
    return
  }
  if(process.argv[2]==='--connect-context'){
    console.log('Checking access to '+existing+' before enabling screen context.')
    console.log('The public service will process approved text with OpenAI using the existing project and shared allowance.')
    console.log('Failed and canceled attempts count. Changing the limit does not reset usage.')
    if(await connectContext())console.log('Cloudflare reports context support configured. No paid calls were made.')
    else console.log('Canceled. Nothing was deployed and no new settings were sent.')
    return
  }
  if(process.argv[2]==='--connect-dive'){
    console.log('Checking access to '+existing+' before connecting Flow Dive.')
    console.log('Anyone with this public address can use your OpenAI credits. Use a dedicated project with spending alerts.')
    console.log('The limit counts attempts, including failed calls. Changing the limit does not reset usage.')
    console.log('This replaces any existing Flow Dive key and allowance. Sign-Speak settings stay unchanged.')
    if(await connectDive())
      console.log('Cloudflare reports Flow Dive and all four signing models configured. No paid calls were made or API keys tested.')
    else console.log('Canceled. Nothing was deployed and no new settings were sent.')
    return
  }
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
