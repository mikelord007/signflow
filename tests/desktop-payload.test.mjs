import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {auditPayload} from '../scripts/desktop-payload.mjs'

test('desktop packaging rejects additional files, test entrypoints and credential markers',t=>{
  mkdirSync('.work',{recursive:true})
  const stage=mkdtempSync(resolve('.work/payload-'))
  t.after(()=>rmSync(stage,{recursive:true,force:true}))
  const app=resolve(stage,'resources/app')
  mkdirSync(app,{recursive:true})
  const write=(name,data)=>writeFileSync(resolve(app,name),data)
  for(const file of ['index.html','icon.ico','app.js','style.css','inter.woff2','licenses.txt',
    'guard.cjs','shortcuts.cjs','local-proxy.cjs','main.cjs','preload.cjs','package.json',
    'SignFlowTarget.exe','SignFlowCaps.exe'])write(file,'example')
  const entry="require('./main.cjs').start()"
  write('start.cjs',entry)
  assert.equal(auditPayload(stage).length,15)
  for(const marker of ['window.SyntheticCamera','--signflow-mock','SIGN_SPEAK_API_KEY',Buffer.from('SIGNFLOW_ACCESS_CODE','utf16le')]){
    write('app.js',marker)
    assert.throws(()=>auditPayload(stage),/Possible secret or test fixture/)
  }
  write('app.js','example')
  write('start.cjs','require("./test")')
  assert.throws(()=>auditPayload(stage))
  write('start.cjs',entry)
  for(const file of ['.env','local-live.mjs','../../sample.webm']){
    write(file,'example')
    assert.throws(()=>auditPayload(stage),/Unexpected payload/)
    rmSync(resolve(app,file))
  }
})
