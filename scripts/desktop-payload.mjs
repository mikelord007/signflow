// The app and its private Node service use separate, closed file lists.
import assert from 'node:assert/strict'
import {readdirSync,readFileSync} from 'node:fs'
import {join,relative} from 'node:path'
import {serviceBundle} from './desktop-service.mjs'
import {sharedOrigin} from '../apps/desktop/local-proxy.cjs'

const appFiles = [
  'index.html','icon.ico','app.js','framing.js','style.css','inter.woff2','licenses.txt',
  'hands.js','vision_wasm_internal.js','vision_wasm_internal.wasm','hand_landmarker.task','my-signs.cjs',
  'guard.cjs','context-source.cjs','screen-context.cjs','context-resolver.cjs','context-protocol.mjs','dive.cjs','nova.cjs','mascot.cjs','ink.cjs','shortcuts.cjs','local-proxy.cjs','service-client.cjs','main.cjs','preload.cjs','start.cjs',
  'package.json','signing-origin.txt','SignFlowTarget.exe','SignFlowSource.exe','SignFlowCaps.exe','SignFlowLocate.exe','LegacyConfig.exe'
]
const runtime = /^(?:SignFlow\.exe|chrome_(?:100|200)_percent\.pak|d3dcompiler_47\.dll|ffmpeg\.dll|icudtl\.dat|libEGL\.dll|libGLESv2\.dll|LICENSE|LICENSES\.chromium\.html|locales\/[\w-]+\.pak|resources\.pak|snapshot_blob\.bin|v8_context_snapshot\.bin|version|vk_swiftshader\.dll|vk_swiftshader_icd\.json|vulkan-1\.dll)$/
const forbidden = /s8k_(?:sk|ak)_|sk-proj-[A-Za-z0-9_-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY|Bearer\s+[a-zA-Z0-9_.-]{16,}|X-Amz-Signature=|SyntheticCamera|packaged-camera\.invalid|window\.fixture|use-fake-device-for-media-stream|--signflow-(?:mock|test|fake)|desktop-(?:live-)?smoke|SIGNFLOW_COMET_TEST/i
const identifiers = /OPENAI_FLOW_DIVE_KEY|OPENAI_API_KEY|SIGN_SPEAK_API_KEY|SIGNFLOW_(?:JUDGE|ACCESS)_CODE/i
const literal = /(?:SIGN_SPEAK_API_KEY|SIGNFLOW_(?:JUDGE|ACCESS)_CODE)["']?\s*[:=]\s*["'`]/i

export function auditPayload(stage,expectedOrigin) {
  const pending = new Set(appFiles.map(name=>'resources/app/'+name))
  for(const name of ['node.exe','LICENSE','service.mjs'])pending.add('resources/service/'+name)
  const files = readdirSync(stage,{recursive:true,withFileTypes:true})
  for (const file of files) {
    if(file.isDirectory())continue
    const path = join(file.parentPath,file.name)
    const name = relative(stage,path).replaceAll('\\','/')
    assert(file.isFile(), 'Unexpected link in staging')
    if(runtime.test(name))continue
    assert(pending.delete(name),'Unexpected payload: '+name)
    // Node has its own exact binary digest and architecture checks during
    // staging and archive verification. It can contain PEM format markers.
    if(name==='resources/service/node.exe')continue
    const service=name==='resources/service/service.mjs'
    const bytes=readFileSync(path)
    for(const encoding of ['latin1','utf16le']){
      const text=bytes.toString(encoding)
      assert(!forbidden.test(text)&&!(service?literal:identifiers).test(text),
        'Possible secret or test fixture in '+name)
    }
    // Only the independently rebuilt service may refer to credential names.
    // Use a boolean comparison so failures never log the suspect bytes.
    if(service)assert(bytes.equals(serviceBundle()),'Unexpected service bundle')
    if(file.name==='signing-origin.txt'){
      let origin
      try{ origin=sharedOrigin(bytes.toString('utf8')) }
      catch{ assert.fail('Invalid packaged signing origin') }
      assert(bytes.equals(Buffer.from(origin))&&(expectedOrigin===undefined||origin===expectedOrigin),
        'Unexpected packaged signing origin')
    }
    if(file.name==='start.cjs')assert.equal(bytes.toString().trim(),"require('./main.cjs').start()")
  }
  assert.deepEqual([...pending],[], 'Missing application files')
  return files.filter(file=>file.isFile())
}
