// Run after npm run build. These tests need no Mac, key or network.
import test from 'node:test'
import assert from 'node:assert/strict'
import {appendFileSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {stageApp,verifyApp} from '../../scripts/package-mac.mjs'
import {signingOrigin} from '../../scripts/desktop-origin.mjs'

test('macOS renderer uses the production entry point and only the chosen shared origin',t=>{
  mkdirSync('.work',{recursive:true})
  const stage=mkdtempSync('.work/mac-payload-')
  t.after(()=>rmSync(stage,{recursive:true,force:true}))
  const app=join(stage,'app')
  const {version}=JSON.parse(readFileSync('package.json'))
  const origin=signingOrigin({SIGNFLOW_SIGNING_ORIGIN:'https://example.org'})
  const audit=()=>verifyApp(app,version,origin)
  stageApp(app,origin)
  audit()
  for(const name of ['app.js','style.css','index.html','framing.js','hands.js','vision_wasm_internal.js','vision_wasm_internal.wasm','hand_landmarker.task']){
    assert(readFileSync(join(app,name)).equals(readFileSync(join('dist/desktop',name))))
  }
  // The 256px PNG embedded in Explorer's ICO is also the Mac menu bar source.
  const ico=readFileSync(join(app,'icon.ico'))
  const last=6+16*(ico.readUInt16LE(4)-1)
  assert(readFileSync(join(app,'icon.png')).equals(ico.subarray(ico.readUInt32LE(last+12))))
  for(const module of ['nova.cjs','my-signs.cjs','preload.cjs','main.cjs','shortcuts.cjs']){
    assert(readFileSync(join(app,module)).equals(readFileSync(join('apps/desktop',module))))
  }
  const css=readFileSync(join(app,'style.css'),'utf8')
  assert(css.includes('.sfDesktop')&&css.includes('.sfStatus'),'Desktop status styles missing from production archive')
  const js=readFileSync(join(app,'app.js'),'utf8')
  assert(js.includes('sfDesktop')&&js.includes('sfStatus'),'Status renderer missing from production archive')
  assert.throws(()=>verifyApp(app,version,'https://other.example'),/Unexpected signing origin/)
  for(const name of ['.env','SignFlowSource.exe','signing.dat','local-live.mjs','service.mjs','index.js.map']){
    writeFileSync(join(app,name),'example')
    assert.throws(audit,/Unexpected or missing application files/)
    rmSync(join(app,name))
  }
  for(const key of ['SIGN_SPEAK_API_KEY','--signflow-test',Buffer.from('SIGNFLOW_ACCESS_CODE','utf16le')]){
    const renderer=join(app,'app.js')
    const bytes=readFileSync(renderer)
    appendFileSync(renderer,key)
    assert.throws(audit,/Possible secret or test fixture/)
    writeFileSync(renderer,bytes)
  }
  writeFileSync(join(app,'start.cjs'),"require('./mock.cjs')")
  assert.throws(audit,/Unexpected entry point/)
})
