import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,existsSync,symlinkSync} from 'node:fs'
import {resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {DatabaseSync} from 'node:sqlite'
import {liveProfile,launchService} from '../apps/desktop/service-client.cjs'
import {serviceBundle} from '../scripts/desktop-service.mjs'

const setup={key:'sample-fixture-only',takes:'7',confirmed:true}
const simulatedStorage={
  isEncryptionAvailable:()=>true,
  encryptString:text=>Buffer.from(text).reverse(),
  decryptString:buf=>Buffer.from(buf).reverse().toString()
}
function fixture(t){
  const root=mkdtempSync(resolve(tmpdir(),'SignFlow service '))
  t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:4}))
  const app=resolve(root,'resources/app'),user=resolve(root,'profile')
  for(const dir of [app,user])mkdirSync(dir,{recursive:true})
  return {root,app,user}
}
test('fresh profile starts without a key, saves only explicitly confirmed settings and forgets a disabled key',t=>{
  const {root,app,user}=fixture(t)
  const file=resolve(user,'signing.dat')
  const {setup:save,read}=liveProfile(user,simulatedStorage,app)
  assert.equal(save(),'practice')
  assert.equal(read(),undefined)
  for(const patch of [{takes:'0'},{takes:'1e2'},{takes:'-1'},{takes:'9007199254740992'},{key:'x'},{confirmed:false}]){
    assert.equal(save({...setup,...patch}),'failed')
  }
  assert.equal(liveProfile(user,{isEncryptionAvailable:()=>false},app).setup(setup),'failed')
  assert(!existsSync(file))
  assert.equal(save({...setup,legacyRoot:root}),'saved')
  assert(!readFileSync(file).includes(setup.key))
  assert.deepEqual(liveProfile(user,simulatedStorage,app).read(),{profile:user,...setup})
  assert.equal(save(),'configured')
  assert.equal(save(null),'saved')
  assert.equal(save(),'practice')
  assert.equal(readFileSync(file,'utf8'),'off')
  writeFileSync(resolve(root,'SignFlowLauncher.exe'),'metadata')
  assert.equal(save(),'legacy-disabled')
  assert.equal(read(),undefined)
  assert.equal(save('legacy'),'saved')
  assert.equal(save(),'legacy')
  assert.equal(save(setup),'failed')
  assert.throws(read)
})
test('installed service bundle needs no source, uses the correct ledger and consumes no allowance on startup',async t=>{
  // Hosted Windows runs the real node.exe for every architecture in desktop-smoke.
  if(process.platform==='win32')return t.skip('Exercised with the staged Windows runtime')
  const {root,user}=fixture(t)
  const dir=resolve(root,'resources/service')
  mkdirSync(dir)
  symlinkSync(process.execPath,resolve(dir,'node.exe'))
  writeFileSync(resolve(dir,'service.mjs'),serviceBundle())
  writeFileSync(resolve(root,'.env'),'SIGN_SPEAK_API_KEY=sample-fixture-only\nSIGNFLOW_TAKES=5\nSIGNFLOW_PROVIDER_CAP_CONFIRMED=yes\nSIGNFLOW_LEDGER=old.sqlite\n')
  const ledger=new DatabaseSync(resolve(root,'old.sqlite'))
  ledger.exec("CREATE TABLE uses(pool TEXT, issued INTEGER); INSERT INTO uses VALUES ('general',1)")
  ledger.close()
  for(const [packet,remaining] of [[{profile:user,...setup},7],[{legacyRoot:root},4]]){
    const {proxy,stop}=await launchService(packet,dir)
    try{
      const status=()=>proxy(new Request('app://signflow/api/local/status',{method:'POST'}),false)
      for(let i=0;i<4;i++){
        const response=await status()
        assert.equal(response.status,200)
        assert.equal((await response.json()).remaining,remaining)
      }
    }finally{stop()}
  }
  assert(existsSync(resolve(user,'usage.sqlite')))
  await assert.rejects(launchService({profile:user,...setup,confirmed:false},dir),/Unavailable/)
})
