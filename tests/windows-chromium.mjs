// Use only on an isolated Windows-hosted runner. No local profiles, browser
// extension, key injection, clipboard, live recognition or external pages.
import assert from 'node:assert/strict'
import {spawn,spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {resolve, basename} from 'node:path'
import {createInterface} from 'node:readline'
import {mkdtemp,rm} from 'node:fs/promises'
import {chromium,_electron} from 'playwright'

assert(process.platform==='win32' && process.env.GITHUB_ACTIONS==='true' &&
  process.env.RUNNER_ENVIRONMENT==='github-hosted','Requires a GitHub-hosted Windows runner')
const helper=resolve(process.argv[2])
assert.equal(basename(helper),'SignFlowTarget.exe')
const args=['--force-renderer-accessibility=complete','--disable-background-networking','--no-first-run']

let verified=0
async function exercise(page,app){
  await page.route('**/*',r=>r.abort())
  await page.setContent('<title>SignFlow UIA fixture</title><form>'+
    '<input id="notes" aria-label="Message body"><textarea id="reply" aria-label="Reply body"></textarea>'+
    '<input id="other" aria-label="Other notes"><input id="addressee" aria-label="To">'+
    '<input id="protected" type="password"></form>')
  await page.evaluate(()=>{
    window.counts={submits:0,keys:0,edits:0}
    document.addEventListener('submit',e=>{e.preventDefault();counts.submits++})
    document.addEventListener('keydown',()=>counts.keys++)
    document.addEventListener('input',()=>counts.edits++)
  })
  await page.bringToFront()
  const wait=ms=>new Promise(done=>setTimeout(done,ms))
  const snapshot=()=>page.evaluate(()=>({
    values:[...document.querySelectorAll('input,textarea')].map(el=>el.value), ...counts
  }))
  async function prepare(id,append=false){
    await page.evaluate(({id,append})=>{
      const field=document.getElementById(id)
      field.value=append?'Hello ':'Hello Maya!'
      field.focus()
      field.setSelectionRange(6,append?6:10)
      counts.edits=0
    },{id,append})
    await wait(200)
  }
  async function attempt(id,change,append=false){
    await prepare(id,append)
    if(!change&&!append&&['notes','reply'].includes(id)){
      const probe=spawnSync(resolve('.work/probe.exe'),[],{windowsHide:true,timeout:4000,encoding:'utf8'})
      console.log(probe.stdout,probe.stderr)
    }
    const initial=await snapshot()
    const proc=spawn(helper,[String(process.pid)],{windowsHide:true,stdio:['pipe','pipe','inherit']})
    const timer=setTimeout(()=>proc.kill(),10000)
    const closed=once(proc,'close').then(([code])=>{
      assert([0,1].includes(code),'Helper timeout or process failure')
      return code
    })
    proc.stdin.on('error',e=>{if(e.code!=='EPIPE')throw e})
    const lines=createInterface({input:proc.stdout})
    try {
      const target=await Promise.race([once(lines,'line').then(([line])=>line),closed.then(()=>null)])
      if(!target){
        assert.equal(await closed,1)
        assert.deepEqual(await snapshot(),initial)
        return false
      }
      assert(!['protected','addressee'].includes(id),'Sensitive field accepted')
      assert.equal(target.split('\t')[0].toLowerCase(),app+' - text field'+(append?'':' - replace 4 characters'))
      if(change)await change()
      const expected=await snapshot()
      if(proc.exitCode===null)proc.stdin.end(Buffer.from('Kai').toString('base64')+'\n')
      const code=await closed
      await wait(200)
      if(change)assert.equal(code,1,'A changed destination must invalidate the capture')
      else {
        assert.equal(code,0,'The selected UIA field did not confirm its write')
        expected.values[id==='notes'?0:1]=append?'Hello Kai':'Hello Kai!'
        expected.edits=1
      }
      assert.deepEqual(await snapshot(),expected)
      return true
    } finally {
      clearTimeout(timer)
      lines.close()
      if(proc.exitCode===null)proc.kill()
    }
  }
  for(const id of ['protected','addressee'])assert.equal(await attempt(id),false)
  for(const id of ['notes','reply']){
    if(!await attempt(id)){
      // A noninteractive desktop or a provider without a verifiable range
      // must not be counted as a direct insertion test.
      const focused=await page.evaluate(()=>document.hasFocus())
      console.warn('::warning::'+app+' '+id+' declined without a write. '+(focused?
        'UIA capture unavailable.':'No browser foreground focus.')+' Direct insertion unverified for this field.')
      continue
    }
    assert(await attempt(id,null,true),'Expected an append at the captured caret')
    for(const mutate of [
      ()=>page.evaluate(()=>document.activeElement.setSelectionRange(1,3)),
      ()=>page.evaluate(()=>{const el=document.activeElement;el.value='Hello Riya!';el.setSelectionRange(6,10)}),
      async()=>{
        await page.locator('#other').focus()
        await wait(400)
        await prepare(id) // Restore exact selection and value after moving away.
      }
    ])assert(await attempt(id,mutate),'Expected repeat capture')
    verified++
    console.log(app+' '+id+' caret append, selection, one edit, unchanged suffix, stale value, focus and selection checks passed.')
  }
}

const browser=await chromium.launch({channel:'msedge',headless:false,args})
try {
  await exercise(await browser.newPage(),'msedge')
} finally {
  await browser.close()
}

const profile=await mkdtemp(resolve('.work','uia-electron-'))
try {
  const electron=await _electron.launch({
    args:[...args,'--enable-features=UiaProvider','--user-data-dir='+profile,resolve('tests/windows-electron.cjs')]
  })
  try {
    await exercise(await electron.firstWindow(),'electron')
  } finally {
    await electron.close()
  }
} finally {
  await rm(profile,{recursive:true,force:true,maxRetries:3})
}
assert(verified>0,'No verified Windows browser insertion')
