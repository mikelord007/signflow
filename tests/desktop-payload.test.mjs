import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {auditPayload} from '../scripts/desktop-payload.mjs'
import {serviceBundle} from '../scripts/desktop-service.mjs'
import {signingOrigin} from '../scripts/desktop-origin.mjs'

function fixture(t){
  mkdirSync('.work',{recursive:true})
  const stage=mkdtempSync(resolve('.work/payload-'))
  t.after(()=>rmSync(stage,{recursive:true,force:true}))
  const app=resolve(stage,'resources/app'),service=resolve(stage,'resources/service')
  mkdirSync(app,{recursive:true})
  mkdirSync(service,{recursive:true})
  const write=(name,data)=>writeFileSync(resolve(app,name),data)
  for(const file of ['index.html','icon.ico','app.js','framing.js','style.css','inter.woff2','licenses.txt','hands.js','vision_wasm_internal.js','vision_wasm_internal.wasm','hand_landmarker.task','my-signs.cjs',
    'guard.cjs','context-source.cjs','screen-context.cjs','context-resolver.cjs','context-protocol.mjs','dive.cjs','nova.cjs','mascot.cjs','ink.cjs','shortcuts.cjs','local-proxy.cjs','service-client.cjs','main.cjs','preload.cjs','package.json',
    'SignFlowTarget.exe','SignFlowSource.exe','SignFlowCaps.exe','SignFlowLocate.exe','LegacyConfig.exe','../service/node.exe','../service/LICENSE'])write(file,'example')
  const entry="require('./main.cjs').start()"
  write('start.cjs',entry)
  write('signing-origin.txt','')
  const bundle=serviceBundle()
  write('../service/service.mjs',bundle)
  assert.equal(auditPayload(stage).length,37)
  return {stage,write,entry,bundle}
}

test('public origin selection requires an explicit HTTPS endpoint for deployment',()=>{
  const origin='https://signflow-signing.example.workers.dev'
  const deploy={SIGNFLOW_REQUIRE_SIGNING_ORIGIN:'true'}
  assert.equal(signingOrigin({},''),'')
  assert.equal(signingOrigin({},'\n'),'')
  assert.throws(()=>signingOrigin(deploy,''),/requires a public signing origin/)
  assert.equal(signingOrigin(deploy,origin+'\r\n'),origin)
  assert.equal(signingOrigin({...deploy,SIGNFLOW_SIGNING_ORIGIN:origin+':8443'},origin),origin+':8443')
  for(const invalid of [' ',origin+'/',origin+'?a',origin+'#',origin+'\n',origin+'\0',
      origin+'/api',origin+'/.',origin+':0',origin+':443',origin+':65536',origin+' '+origin,
      'http://example.org','https://name:pass@example.org','https://user@example.org','https://@example.org',
      'https://localhost','https://local','https://intranet','https://a.local','https://a.localhost',
      'https://a.internal','https://a.home','https://a.lan','https://example.com.',
      'https://127.0.0.1','https://0.0.0.0','https://127.1','https://[::1]','https://10.0.0.1',
      'https://2130706433','https://bad_name.example.org','https://a..example.org']){
    assert.throws(()=>signingOrigin({SIGNFLOW_SIGNING_ORIGIN:invalid},origin),/Expected one public HTTPS/)
  }
  assert.throws(()=>signingOrigin({},origin+'\n'+origin),/Expected one public HTTPS/)
})

test('the package contains exactly the configured public origin and no hidden data',t=>{
  const {stage,write}=fixture(t)
  const origin='https://signflow-signing.example.workers.dev'
  const file='signing-origin.txt'
  assert.throws(()=>auditPayload(stage,origin),/Unexpected packaged signing origin/)
  write(file,origin)
  auditPayload(stage,origin)
  assert.throws(()=>auditPayload(stage,''),/Unexpected packaged signing origin/)
  assert.throws(()=>auditPayload(stage,'https://other.example.com'),/Unexpected packaged signing origin/)
  for(const invalid of [origin+'\n',origin+'\n'+origin,origin+'?token=example',
    'https://user@example.com',Buffer.from(origin,'utf16le'),'https://127.0.0.1']){
    write(file,invalid)
    assert.throws(()=>auditPayload(stage),/Invalid packaged signing origin/)
  }
  write(file,'s8k_sk_example')
  assert.throws(()=>auditPayload(stage),/Possible secret or test fixture/)
  rmSync(resolve(stage,'resources/app',file))
  assert.throws(()=>auditPayload(stage),/Missing application files/)
})

test('desktop packaging rejects additional files, test entrypoints and credential markers',t=>{
  const {stage,write,entry}=fixture(t)
  for(const marker of ['window.SyntheticCamera','--signflow-mock','SIGN_SPEAK_API_KEY',Buffer.from('SIGNFLOW_ACCESS_CODE','utf16le')]){
    write('app.js',marker)
    assert.throws(()=>auditPayload(stage),/Possible secret or test fixture/)
  }
  write('app.js','example')
  write('start.cjs','require("./test")')
  assert.throws(()=>auditPayload(stage))
  write('start.cjs',entry)
  for(const file of ['.env','local-live.mjs','../../sample.webm','../service/.env','../service/usage.sqlite',
                     '../service/service.mjs.map','../service/npm.cmd','../service/signing.dat']){
    write(file,'example')
    assert.throws(()=>auditPayload(stage),/Unexpected payload/)
    rmSync(resolve(stage,'resources/app',file))
  }
  rmSync(resolve(stage,'resources/service/node.exe'))
  assert.throws(()=>auditPayload(stage),/Missing application files/)
})

test('only the exact service bundle may reference credential names and no file may embed credentials or fixtures',t=>{
  const {stage,write,bundle}=fixture(t)
  const service='../service/service.mjs'
  assert(bundle.includes('SIGN_SPEAK_API_KEY'))
  assert(!bundle.includes('loadEnvFile('),'Web server CLI included in desktop service')
  write('service-client.cjs',bundle)
  assert.throws(()=>auditPayload(stage),/Possible secret or test fixture/)
  write('service-client.cjs','example')
  for(const marker of ['SIGN_SPEAK_API_KEY: "fake"','SIGNFLOW_ACCESS_CODE="fake"',
      's8k_sk_example','Bearer fake-fake-fake-123456','-----BEGIN PRIVATE KEY-----',
      'window.fixture','SIGNFLOW_COMET_TEST','--use-fake-device-for-media-stream']){
    write(service,Buffer.concat([bundle,Buffer.from(marker)]))
    assert.throws(()=>auditPayload(stage),/Possible secret or test fixture/)
  }
  write(service,Buffer.concat([bundle,Buffer.from('\n// changed')]))
  assert.throws(()=>auditPayload(stage),/Unexpected service bundle/)
})
