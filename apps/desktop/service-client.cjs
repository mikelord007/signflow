'use strict'
const {spawn,execFileSync}=require('node:child_process')
const {randomUUID}=require('node:crypto')
const {existsSync,readFileSync,writeFileSync,renameSync,rmSync}=require('node:fs')
const {join,isAbsolute,resolve}=require('node:path')
const {connectLocal,sharedOrigin}=require('./local-proxy.cjs')

function valid(input){
  return input?.confirmed===true && typeof input.key==='string' && /^[!-~]{10,512}$/.test(input.key) &&
    typeof input.takes==='string' && (input.takes==='unlimited' ||
      (/^[1-9]\d{0,15}$/.test(input.takes) && Number.isSafeInteger(Number(input.takes))))
}

// Existing owner connections take precedence over the bundled shared service.
// Never switch an unreadable owner profile to a different provider silently.
function liveProfile(profile,storage,appDir=__dirname){
  const file=join(profile,'signing.dat')
  const launcher=resolve(appDir,'../../SignFlowLauncher.exe')
  const bundled=join(appDir,'signing-origin.txt')
  function publicOrigin(){
    return existsSync(bundled)?sharedOrigin(readFileSync(bundled,'utf8').trim()):''
  }
  function mode(){
    try{
      const disabled=existsSync(file)
      if(disabled&&readFileSync(file,'utf8')!=='off')return 'configured'
      if(process.platform!=='darwin'&&existsSync(launcher))return disabled?'legacy-disabled':'legacy'
      if(publicOrigin())return disabled?'shared-disabled':'shared'
      return 'practice'
    }catch{return 'unavailable'}
  }
  function setup(input){
    const state=mode()
    if(input===undefined)return state
    const temp=file+'.'+randomUUID()
    try{
      if((input==='legacy'&&state==='legacy-disabled')||(input==='shared'&&state==='shared-disabled')){
        rmSync(file)
        return 'saved'
      }
      if(input!==null)return 'failed'
      writeFileSync(temp,'off',{flag:'wx',mode:0o600})
      renameSync(temp,file)
      return 'saved'
    }catch{
      try{rmSync(temp,{force:true})}catch{}
      return 'failed'
    }
  }
  function read(){
    switch(mode()){
      case 'practice':case 'legacy-disabled':case 'shared-disabled':return
      case 'shared':return {sharedOrigin:publicOrigin()}
      case 'legacy':{
        const legacyRoot=execFileSync(join(appDir,'LegacyConfig.exe'),[],{
          windowsHide:true,encoding:'utf8',timeout:4000,stdio:['ignore','pipe','ignore']
        }).replace(/\r?\n$/,'')
        if(!isAbsolute(legacyRoot)||/[\r\n\0]/.test(legacyRoot))throw Error('Unavailable')
        return {legacyRoot}
      }
      case 'configured':{
        if(!storage.isEncryptionAvailable())throw Error('Unavailable')
        const info=JSON.parse(storage.decryptString(readFileSync(file)))
        if(valid(info))return {profile,key:info.key,takes:info.takes,confirmed:true}
      }
    }
    throw Error('Unavailable')
  }
  return {setup,read}
}

// The service is always the pinned version installed alongside this client.
// No PATH lookup, inherited Node options, key in argv, or public listener.
async function startHelper(packet,directory){
  const env={}
  for(const name of ['SystemRoot','WINDIR','TEMP','TMP','USERPROFILE','APPDATA','LOCALAPPDATA']){
    if(process.env[name])env[name]=process.env[name]
  }
  if(env.SystemRoot)env.PATH=join(env.SystemRoot,'System32')
  const service=spawn(join(directory,'node.exe'),[join(directory,'service.mjs')],{
    cwd:directory,windowsHide:true,env,stdio:['pipe','pipe','ignore']
  })
  const stop=()=>service.stdin.end()
  let phase='starting'
  service.on('error',err=>{
    phase=err.code==='ENOENT'?'missing runtime':'spawn failed'
    service.stdout.destroy()
  })
  service.once('exit',code=>{phase='exit '+code})
  service.stdout.once('data',()=>{phase='handshake'})
  service.stdin.on('error',()=>service.stdout.destroy())
  try{
    const ready=connectLocal(service.stdout)
    service.stdin.write(JSON.stringify(packet)+'\n')
    const proxy=await ready
    return {proxy,stop}
  }catch{
    stop()
    service.kill()
    throw Error('Unavailable: '+phase)
  }
}

// A bundled helper and its private pipe last at most an hour. Keep that
// boundary even if Electron stays in the tray for days. Re-read the same
// profile on demand instead of retaining a decrypted key for the next hour.
async function launchService(packet,read,directory=resolve(__dirname,'../service'),now=Date.now){
  const {legacyRoot,profile}=packet
  let active=await startHelper(packet,directory)
  packet=undefined
  let stopped=false,renewing
  function stop(){
    stopped=true
    active.stop()
  }
  async function renew(){
    const next=read()
    if(!next||next.profile!==profile||next.legacyRoot!==legacyRoot)throw Error('Profile changed')
    const fresh=await startHelper(next,directory)
    if(stopped)return fresh.stop()
    active.stop()
    active=fresh
  }
  const unavailable=()=>Response.json({error:'unavailable'},{status:503,headers:{'Cache-Control':'no-store'}})
  async function proxy(req,...args){
    if(stopped)return unavailable()
    const status=req.url==='app://signflow/api/local/status'
    const start=req.url==='app://signflow/api/session'
    // Leave room for a complete 135 s lease plus setup before a mint.
    // Never replace a healthy helper during a take or replay a paid POST.
    if((start||status)&&req.method==='POST'&&
        (renewing||now()+(start?150000:1000)>=active.proxy.expires)){
      try{
        renewing??=renew().finally(()=>{renewing=undefined})
        await renewing
      }catch{return unavailable()}
      if(stopped)return unavailable()
    }
    return active.proxy(req,...args)
  }
  return {proxy,stop}
}
module.exports={liveProfile,launchService}
