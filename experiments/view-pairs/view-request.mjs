// Used by the isolated Windows comparison only. No change to the shipped issuer.
import {mint} from '../../apps/api/mint.mjs'
export async function viewRequest(key,variant,request=fetch){
  if(!['glimpse','view'].includes(variant))throw Error('Unknown variant')
  return mint(key,(url,opts)=>{
    const body=JSON.parse(opts.body)
    const {slr}=body.session
    if(slr.model!=='iris.5.view'||slr.fps!==30||slr.interim.rate_hz!==3||
      slr.interim.model!=='iris.5.glimpse')throw Error('Unexpected comparison settings')
    slr.interim.model='iris.5.'+variant
    return request(url,{...opts,body:JSON.stringify(body)})
  },'iris.5.view')
}
