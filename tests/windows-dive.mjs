// Disposable GitHub runner only. Swap the entry point of the test stage,
// never the package being installed, and discard both browser profiles.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {copyFile,mkdtemp,readFile,rm} from 'node:fs/promises'
import {resolve} from 'node:path'

assert(process.platform==='win32'&&process.env.GITHUB_ACTIONS==='true'&&
  process.env.RUNNER_ENVIRONMENT==='github-hosted')
const stage=resolve('.work/desktop-test/stage')
const entry=resolve(stage,'resources/app/start.cjs')
const source=resolve('apps/desktop/start.cjs')
assert((await readFile(entry)).equals(await readFile(source)))
const profile=await mkdtemp(resolve('.work/desktop-test/dive-'))
try{
  await copyFile('tests/desktop-dive-smoke.cjs',entry)
  const child=spawn(resolve(stage,'SignFlow.exe'),[
    '--disable-gpu','--in-process-gpu','--user-data-dir='+profile,'--use-fake-device-for-media-stream',
    '--disable-background-networking','--disable-features=WebRtcHideLocalIpsWithMdns',
    '--host-resolver-rules=MAP * ~NOTFOUND','--proxy-server=http://127.0.0.1:9'
  ],{cwd:profile,windowsHide:true,timeout:65000,stdio:'ignore'})
  const [code]=await once(child,'close')
  const result=await readFile(resolve(profile,'result.txt'),'utf8').catch(()=>'No result from staged app')
  assert.equal(code,0,result)
  assert.match(result,/^Flow Dive passed/)
  console.log(result)
}finally{
  await copyFile(source,entry)
  await rm(profile,{recursive:true,force:true,maxRetries:6})
}
