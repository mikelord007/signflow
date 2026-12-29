// Launch the staged Windows shell only after the isolated browser has focus.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {copyFile,mkdtemp,readFile} from 'node:fs/promises'
import {resolve} from 'node:path'

export async function runBar(){
  assert(process.platform==='win32' && process.env.GITHUB_ACTIONS==='true' &&
    process.env.RUNNER_ENVIRONMENT==='github-hosted')
  const stage=resolve('.work/desktop-test/stage')
  const entry=resolve(stage,'resources/app/start.cjs')
  const source=resolve('apps/desktop/start.cjs')
  assert((await readFile(entry)).equals(await readFile(source)))
  const profile=await mkdtemp(resolve('.work/desktop-test/comet-'))
  try{
    await copyFile('tests/desktop-live-smoke.cjs',entry)
    const child=spawn(resolve(stage,'SignFlow.exe'),[
      '--disable-gpu','--in-process-gpu','--user-data-dir='+profile,'--use-fake-device-for-media-stream',
      '--disable-background-networking','--disable-features=WebRtcHideLocalIpsWithMdns','--host-resolver-rules=MAP * ~NOTFOUND'
    ],{env:{...process.env,SIGNFLOW_COMET_TEST:'1'},cwd:profile,windowsHide:true,timeout:45000,stdio:'ignore'})
    const [code]=await once(child,'exit')
    const result=await readFile(resolve(profile,'result.txt'),'utf8')
    assert.equal(code,0,result)
    console.log(result)
  }finally{
    await copyFile(source,entry)
  }
}
