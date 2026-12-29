// The installed companion has no public CLI. Its parent sends one private
// configuration packet and keeps the pipe open for the lifetime of the app.
import {readFileSync} from 'node:fs'
import {isAbsolute,join} from 'node:path'
import {parseEnv} from 'node:util'
import {server} from '../api/broker.mjs'
import {settingsForRoot} from './local-settings.mjs'

function settings(packet){
  if(packet.legacyRoot){
    if(!isAbsolute(packet.legacyRoot))throw Error()
    const env=parseEnv(readFileSync(join(packet.legacyRoot,'.env'),'utf8'))
    return settingsForRoot(env,packet.legacyRoot)
  }
  const {key,takes,confirmed,profile}=packet
  if(!isAbsolute(profile)||typeof key!=='string'||!/^[!-~]{10,512}$/.test(key)||
    confirmed!==true||typeof takes!=='string')throw Error()
  return settingsForRoot({
    SIGN_SPEAK_API_KEY:key,SIGNFLOW_TAKES:takes,
    SIGNFLOW_PROVIDER_CAP_CONFIRMED:'yes',SIGNFLOW_LEDGER:'usage.sqlite'
  },profile)
}

let broker,expires,buffer='',closed=false
function stop(code=0){
  if(closed)return
  closed=true
  buffer=''
  process.exitCode=code
  clearTimeout(deadline)
  process.stdin.destroy()
  if(broker){
    broker.close()
    broker.closeAllConnections()
  }
}
const deadline=setTimeout(()=>stop(1),8000)
process.stdin.on('end',()=>stop())
process.stdin.on('error',()=>stop(1))
process.stdout.on('error',()=>stop(1))
process.stdin.setEncoding('utf8')
process.stdin.on('data',chunk=>{
  if(closed||broker||buffer.length+chunk.length>16384)return stop(1)
  buffer+=chunk
  if(!buffer.includes('\n'))return
  try{
    const config=settings(JSON.parse(buffer))
    buffer=''
    broker=server(config)
    broker.once('error',()=>stop(1))
    broker.listen(0,'127.0.0.1',()=>{
      if(closed)return
      clearTimeout(deadline)
      // Electron and standalone Node can sample different Windows clock ticks.
      // Leave headroom under the proxy’s strict one-hour upper bound.
      expires=Date.now()+3599000
      process.stdout.write(JSON.stringify({port:broker.address().port,capability:config.SIGNFLOW_ACCESS_CODE,expires})+'\n')
      setTimeout(()=>stop(),3599000).unref()
    })
  }catch{stop(1)}
})
