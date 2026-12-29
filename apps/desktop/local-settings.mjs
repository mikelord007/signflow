import {randomBytes} from 'node:crypto'
import {resolve} from 'node:path'

export function settingsForRoot(env,root){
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
