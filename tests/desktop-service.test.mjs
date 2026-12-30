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
test('a public signing origin works without setup, preserves opt-out and rejects new keys',t=>{
  const {app,user}=fixture(t)
  const origin=resolve(app,'signing-origin.txt')
  const file=resolve(user,'signing.dat')
  const {setup:save,read}=liveProfile(user,simulatedStorage,app)
  assert.equal(save(),'practice')
  assert.equal(read(),undefined)
  writeFileSync(origin,'  \r\n')
  assert.equal(save(),'practice')
  assert.equal(save('shared'),'failed')
  assert.equal(save(setup),'failed')
  assert(!existsSync(file))
  writeFileSync(origin,'https://fixture.example\r\n')
  assert.equal(save(),'shared')
  assert.deepEqual(read(),{sharedOrigin:'https://fixture.example'})
  assert.equal(save({...setup,legacyRoot:user}),'failed')
  assert(!existsSync(file))
  assert.equal(save(null),'saved')
  assert.equal(liveProfile(user,simulatedStorage,app).setup(),'shared-disabled')
  assert.equal(read(),undefined)
  assert.equal(save('legacy'),'failed')
  assert.equal(save('shared'),'saved')
  assert.equal(save(),'shared')
  assert(!existsSync(file))
  writeFileSync(origin,'http://fixture.example')
  assert.equal(save(),'unavailable')
  assert.throws(read)
})

test('existing encrypted profile, opt-out and legacy owner paths override shared mode',t=>{
  const {root,app,user}=fixture(t)
  const file=resolve(user,'signing.dat')
  const {setup:save,read}=liveProfile(user,simulatedStorage,app)
  writeFileSync(resolve(app,'signing-origin.txt'),'https://fixture.example')
  writeFileSync(file,simulatedStorage.encryptString(JSON.stringify(setup)))
  assert(!readFileSync(file).includes(setup.key))
  assert.deepEqual(read(),{profile:user,...setup})
  assert.equal(save(),'configured')
  assert.equal(save(setup),'failed')
  assert.equal(save('shared'),'failed')
  assert.throws(liveProfile(user,{isEncryptionAvailable:()=>false},app).read)
  writeFileSync(file,'damaged')
  assert.throws(read)
  assert.equal(save(null),'saved')
  assert.equal(save(),'shared-disabled')
  assert.equal(readFileSync(file,'utf8'),'off')
  writeFileSync(resolve(root,'SignFlowLauncher.exe'),'metadata')
  assert.equal(save(),'legacy-disabled')
  assert.equal(read(),undefined)
  assert.equal(save('shared'),'failed')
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
    const {proxy,stop}=await launchService(packet,()=>packet,dir)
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
  await assert.rejects(launchService({profile:user,...setup,confirmed:false},assert.fail,dir),/Unavailable/)
})

test('tray idle renews a single bundled helper before signing, never replays a mint and honors opt-out',async t=>{
  if(process.platform==='win32')return t.skip('Exercised with the staged Windows runtime')
  const {root,user}=fixture(t)
  const dir=resolve(root,'resources/service')
  mkdirSync(dir)
  symlinkSync(process.execPath,resolve(dir,'node.exe'))
  // Keep the installed helper and SQLite broker intact. Only the upstream
  // provider is offline, including in replacement processes.
  writeFileSync(resolve(dir,'service.mjs'),`
    globalThis.fetch=async()=>Response.json({client_secret:{value:'fixture-only'},ice_servers:[]})
  `+serviceBundle())
  const settings={profile:user,...setup}
  let clock=Date.now(),reads=0,profile=settings
  const read=()=>{reads++;return profile}
  const {proxy,stop}=await launchService(settings,read,dir,()=>clock)
  t.after(stop)
  const post=(path,token)=>proxy(new Request('app://signflow/api/'+path,{method:'POST',
    headers:token?{Authorization:'Bearer '+token}:{}}),true)
  const status=async()=> (await post('local/status')).json()
  const initial=await status()
  assert.equal(initial.remaining,7)
  assert.equal(reads,0)
  clock=initial.expires+8*3600000
  const [a,b]=await Promise.all([status(),status()])
  assert.deepEqual(a,b)
  assert.equal(a.remaining,7)
  assert.equal(reads,1)

  // A shortcut near expiry can finish and release its lease on one helper.
  clock=a.expires-90000
  const session=await (await post('session')).json()
  assert.equal(session.secret,'fixture-only')
  assert.equal(reads,2)
  const busy=await status()
  assert.equal(busy.waiting,'busy')
  assert.equal(busy.remaining,6)
  assert.equal((await post('session/release',session.lease)).status,204)
  assert.equal((await status()).waiting,undefined)
  assert.equal(reads,2)

  clock=busy.expires+1
  for(profile of [undefined,{sharedOrigin:'https://fixture.example'},{legacyRoot:root}]){
    assert.equal((await post('session')).status,503)
  }
  profile=settings
  const ready=await status()
  assert.equal(ready.remaining,6)
  clock=ready.expires+1
  const pending=status()
  stop()
  assert.deepEqual(await pending,{error:'unavailable'})
  assert.equal((await post('session')).status,503)
  assert.equal(reads,7)
})
