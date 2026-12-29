// Only the production client and the two release helpers belong in resources.
import assert from 'node:assert/strict'
import {readdirSync,readFileSync} from 'node:fs'
import {join,relative} from 'node:path'

const appFiles = [
  'index.html','icon.ico','app.js','style.css','inter.woff2','licenses.txt',
  'guard.cjs','shortcuts.cjs','local-proxy.cjs','main.cjs','preload.cjs','start.cjs',
  'package.json','SignFlowTarget.exe','SignFlowCaps.exe'
]
const runtime = /^(?:SignFlow\.exe|chrome_(?:100|200)_percent\.pak|d3dcompiler_47\.dll|ffmpeg\.dll|icudtl\.dat|libEGL\.dll|libGLESv2\.dll|LICENSE|LICENSES\.chromium\.html|locales\/[\w-]+\.pak|resources\.pak|snapshot_blob\.bin|v8_context_snapshot\.bin|version|vk_swiftshader\.dll|vk_swiftshader_icd\.json|vulkan-1\.dll)$/
const forbidden = /s8k_(?:sk|ak)_|SIGN_SPEAK_API_KEY|SIGNFLOW_(?:JUDGE|ACCESS)_CODE|-----BEGIN [A-Z ]*PRIVATE KEY|Bearer\s+[a-zA-Z0-9_.-]{16,}|X-Amz-Signature=|SyntheticCamera|packaged-camera\.invalid|window\.fixture|use-fake-device-for-media-stream|--signflow-(?:mock|test|fake)|desktop-smoke/i

export function auditPayload(stage) {
  const pending = new Set(appFiles.map(name=>'resources/app/'+name))
  const files = readdirSync(stage,{recursive:true,withFileTypes:true})
  for (const file of files) {
    if(file.isDirectory())continue
    const path = join(file.parentPath,file.name)
    const name = relative(stage,path).replaceAll('\\','/')
    assert(file.isFile(), 'Unexpected link in staging')
    if(runtime.test(name))continue
    assert(pending.delete(name),'Unexpected payload: '+name)
    const bytes = readFileSync(path)
    assert(!forbidden.test(bytes.toString('latin1')) && !forbidden.test(bytes.toString('utf16le')),
      'Possible secret or test fixture in '+name)
    if(file.name==='start.cjs')assert.equal(bytes.toString().trim(),"require('./main.cjs').start()")
  }
  assert.deepEqual([...pending],[], 'Missing application files')
  return files.filter(file=>file.isFile())
}
