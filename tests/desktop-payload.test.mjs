import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {auditPayload} from '../scripts/desktop-payload.mjs'
import {serviceBundle} from '../scripts/desktop-service.mjs'

function fixture(t){
  mkdirSync('.work',{recursive:true})
  const stage=mkdtempSync(resolve('.work/payload-'))
  t.after(()=>rmSync(stage,{recursive:true,force:true}))
  const app=resolve(stage,'resources/app'),service=resolve(stage,'resources/service')
  mkdirSync(app,{recursive:true})
  mkdirSync(service,{recursive:true})
  const write=(name,data)=>writeFileSync(resolve(app,name),data)
  for(const file of ['index.html','icon.ico','app.js','style.css','inter.woff2','licenses.txt',
    'guard.cjs','shortcuts.cjs','local-proxy.cjs','service-client.cjs','main.cjs','preload.cjs','package.json',
    'SignFlowTarget.exe','SignFlowCaps.exe','LegacyConfig.exe','../service/node.exe','../service/LICENSE'])write(file,'example')
  const entry="require('./main.cjs').start()"
  write('start.cjs',entry)
  const bundle=serviceBundle()
  write('../service/service.mjs',bundle)
  assert.equal(auditPayload(stage).length,20)
  return {stage,write,entry,bundle}
}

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
