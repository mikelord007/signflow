// This is public build metadata. Do not load .env or put an input in argv.
import {readFileSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {sharedOrigin} from '../apps/desktop/local-proxy.cjs'

export function signingOrigin(env=process.env,source=readFileSync(new URL('../apps/desktop/signing-origin.txt',import.meta.url),'utf8')){
  // Permit a single line ending from a text editor in the tracked file.
  // Write only the canonical bytes to the installed app.
  const raw=env.SIGNFLOW_SIGNING_ORIGIN||source.replace(/\r?\n$/,'')
  let origin
  try{ origin=sharedOrigin(raw) }
  catch{ throw Error('Expected one public HTTPS signing origin without paths, credentials or a trailing slash.') }
  if(!origin&&env.SIGNFLOW_REQUIRE_SIGNING_ORIGIN==='true'){
    throw Error('This deployment requires a public signing origin.')
  }
  return origin
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const origin=signingOrigin()
  writeFileSync(process.argv[2],origin)
  console.log(origin?'Public signing origin configured.':'No public signing origin configured for this build.')
}
