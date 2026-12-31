// Launch the staged Windows shell only after the isolated browser has focus.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {existsSync} from 'node:fs'
import {copyFile,mkdtemp,readFile,writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'

export async function runBar({context,move,button=false,doubleCaps}={}){
  assert(process.platform==='win32' && process.env.GITHUB_ACTIONS==='true' &&
    process.env.RUNNER_ENVIRONMENT==='github-hosted')
  const stage=resolve('.work/desktop-test/stage')
  const entry=resolve(stage,'resources/app/start.cjs')
  const source=resolve('apps/desktop/start.cjs')
  assert((await readFile(entry)).equals(await readFile(source)))
  const profile=await mkdtemp(resolve('.work/desktop-test/comet-'))
  try{
    await copyFile('tests/desktop-live-smoke.cjs',entry)
    const mode=context|| (doubleCaps?'tab-caps':move?(button?'edge-button':'edge-repeat'):'1')
    const child=spawn(resolve(stage,'SignFlow.exe'),[
      '--disable-gpu','--in-process-gpu','--user-data-dir='+profile,'--use-fake-device-for-media-stream',
      '--disable-background-networking','--disable-features=WebRtcHideLocalIpsWithMdns','--host-resolver-rules=MAP * ~NOTFOUND'
    ],{env:{...process.env,SIGNFLOW_COMET_TEST:mode},cwd:profile,windowsHide:true,timeout:56000,stdio:'ignore'})
    const closed=once(child,'close')
    try{
      if(move){
        // Only the isolated test runner and its disposable entry point
        // exchange these empty flags. No page, camera or field data crosses.
        if(doubleCaps){
          const registered=resolve(profile,'caps-ready')
          while(!existsSync(registered)&&child.exitCode===null&&!child.killed)await wait(40)
          if(existsSync(registered))doubleCaps()
        }
        const ready=resolve(profile,'switch-tabs')
        while(!existsSync(ready)&&child.exitCode===null&&!child.killed)await wait(40)
        if(existsSync(ready)){
          await move()
          await writeFile(resolve(profile,'finish-now'),'')
          if(doubleCaps)doubleCaps()
        }
      }
      const [code]=await closed
      const result=await readFile(resolve(profile,'result.txt'),'utf8')
      assert.equal(code,0,result)
      console.log(result)
    }finally{
      if(child.exitCode===null)child.kill()
      await closed
    }
  }finally{
    await copyFile(source,entry)
  }
}
