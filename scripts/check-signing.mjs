// Public configuration probe only. No key, no camera and no session mint.
import {signingOrigin} from './desktop-origin.mjs'
import {ready} from '../apps/signing/owner.mjs'
import {setTimeout as delay} from 'node:timers/promises'

const origin=signingOrigin()
if(origin){
  let message='No response'
  for(let attempt=0;attempt<3;attempt++){
    try{
      const configured=await ready(origin,async (url,init)=>{
        const res=await fetch(url,init)
        message='Unexpected signing service response (HTTP '+res.status+')'
        if(res.status===503&&(await res.clone().json().catch(()=>null))?.error==='configuration')
          message='Worker is reachable but its signing settings are incomplete.'
        return res
      })
      if(configured){
        console.log('Shared signing service is configured. No provider request was made.')
        process.exitCode=0
        break
      }
    }catch(error){
      const code=error.cause?.code||error.name
      message='Worker connection failed ('+(/^[A-Za-z_0-9]+$/.test(code)?code:'unavailable')+').'
    }
    if(attempt===2)throw Error(message)
    await delay(3000)
  }
}
