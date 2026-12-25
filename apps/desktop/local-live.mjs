// Source-checkout only. Never bundle this launcher or a .env in the installer.
import {createServer} from 'node:net'
import proxy from './local-proxy.cjs'
import {spawn} from 'node:child_process'
import {existsSync,readFileSync} from 'node:fs'
import {randomBytes} from 'node:crypto'
import {once} from 'node:events'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {parseEnv} from 'node:util'
import {server} from '../api/server.mjs'

const root=fileURLToPath(new URL('../../',import.meta.url))
const duration=60*60*1000
export function localSettings(env){
  const count=env.SIGNFLOW_TAKES==='unlimited'?'unlimited':Number(env.SIGNFLOW_TAKES)
  if(!env.SIGN_SPEAK_API_KEY?.trim())throw Error('missing_key')
  if(env.SIGNFLOW_PROVIDER_CAP_CONFIRMED!=='yes')throw Error('provider_cap')
  if(count!=='unlimited'&&(!Number.isSafeInteger(count)||count<=0))throw Error('allowance')
  const ledger=env.SIGNFLOW_LEDGER?.trim()||'.work/usage.sqlite'
  if(/^(:memory:|file:)/i.test(ledger))throw Error('ledger')
  return {
    SIGNFLOW_LOCAL_ONLY:'yes',SIGNFLOW_ORIGIN:'app://signflow',
    SIGN_SPEAK_API_KEY:env.SIGN_SPEAK_API_KEY,
    SIGNFLOW_PROVIDER_CAP_CONFIRMED:'yes',
    SIGNFLOW_ACCESS_CODE:randomBytes(32).toString('base64url'),
    SIGNFLOW_TAKES:String(count),SIGNFLOW_LEDGER:resolve(root,ledger)
  }
}

// Never inherit environment credentials, debug switches or Node preload flags.
export function clientEnvironment(env){
  const keys=['APPDATA','LOCALAPPDATA','USERPROFILE','SYSTEMROOT','SYSTEMDRIVE',
    'WINDIR','TEMP','TMP','PROGRAMDATA','PROGRAMFILES','PROGRAMFILES(X86)',
    'COMMONPROGRAMFILES','PROCESSOR_ARCHITECTURE','OS','NUMBER_OF_PROCESSORS']
  const safe=Object.fromEntries(Object.entries(env).filter(([key])=>keys.includes(key.toUpperCase())))
  // libuv on Windows needs PATH even for an absolute native helper path.
  const system=Object.entries(safe).find(([key])=>key.toUpperCase()==='SYSTEMROOT')?.[1]
  if(system)safe.PATH=join(system,'System32')
  return safe
}

// The GUI launcher can select only the installed app. No executable path,
// working directory or script argument from a shortcut is used as an override.
export function installedClient(flags){
  if(flags.length!==1||flags[0]!=='--live')throw Error('opt_in')
  return join(process.env.LOCALAPPDATA,'Programs','SignFlow','SignFlow.exe')
}

// Windows GUI apps can start with stdin already closed. Accept one authenticated
// connection on a private named pipe instead. Knowing the pipe name isn't enough.
export async function openLaunchPipe(packet){
  const challenge=randomBytes(32).toString('hex')
  const pending=new Set()
  let connected=false
  const listener=createServer(socket=>{
    if(connected)return socket.destroy()
    pending.add(socket)
    socket.once('close',()=>pending.delete(socket))
    socket.on('error',()=>socket.destroy())
    socket.setTimeout(5000,()=>socket.destroy())
    let proof=''
    socket.on('data',chunk=>{
      if(connected||proof.length+chunk.length>64)return socket.destroy()
      proof+=chunk.toString('utf8')
      if(proof.length<64)return
      if(proof!==challenge)return socket.destroy()
      connected=true
      socket.setTimeout(0)
      // Keep accepting and rejecting extra connections. Closing the listener
      // here makes Windows wait on an occupied pipe until the first app exits.
      socket.write(JSON.stringify(packet)+'\n')
    })
  })
  listener.listen(proxy.pipeName(challenge))
  await once(listener,'listening')
  return {challenge,close(){
    if(listener.listening)listener.close()
    for(const socket of pending)socket.destroy()
  }}
}

async function main(){
  if(process.platform!=='win32')throw Error('opt_in')
  const exe=installedClient(process.argv.slice(2))
  if(!existsSync(exe)||!existsSync(join(dirname(exe),'resources','app','local-proxy.cjs')))throw Error('install')
  const dot=join(root,'.env')
  if(!existsSync(dot))throw Error('missing_key')
  const config=localSettings(parseEnv(readFileSync(dot,'utf8')))
  const broker=server(config)
  broker.listen(0,'127.0.0.1')
  await once(broker,'listening')
  let child, launch, timer, stopped=false
  function stop(){
    if(stopped)return
    stopped=true
    clearTimeout(timer)
    launch?.close()
    child?.unref()
    broker.close()
    broker.closeAllConnections()
    console.log('Local live access closed. Relaunch to start another session.')
  }
  try{
    const packet={port:broker.address().port,capability:config.SIGNFLOW_ACCESS_CODE,expires:Date.now()+duration}
    launch=await openLaunchPipe(packet)
    child=spawn(exe,['--signflow-local-live'],{
      cwd:dirname(exe),shell:false,windowsHide:false,
      env:{...clientEnvironment(process.env),SIGNFLOW_LAUNCH:launch.challenge},stdio:'ignore'
    })
    timer=setTimeout(stop,duration)
    child.once('error',()=>{process.exitCode=1;stop()})
    child.once('exit',code=>{if(code)process.exitCode=1;stop()})
    process.once('SIGINT',stop)
    process.once('SIGTERM',stop)
    console.log('Local live access is enabled for up to one hour. Keep this window open.')
    console.log('Starting a camera take in SignFlow shares video with Sign-Speak and can use credits.')
  }catch{stop();throw Error('launch')}
}

const messages={
  missing_key:'Set the server-side Sign-Speak key in the project .env.',
  provider_cap:'Confirm an enforced provider spending limit before enabling local live access.',
  allowance:'Set a positive general take allowance in the project .env.',
  ledger:'Local live access requires a persistent usage ledger.',
  install:'Install a Windows build with local live support first.',
  opt_in:'Run the Windows launcher with -Live to opt in.'
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  main().catch(error=>{
    console.error(Object.hasOwn(messages,error.message)?messages[error.message]:'Could not launch local live access. Check the installation and local configuration.')
    process.exitCode=({missing_key:10,provider_cap:11,allowance:12,ledger:13,install:14})[error.message]||1
  })
}
