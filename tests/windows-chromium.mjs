// Use only on an isolated Windows-hosted runner. No local profiles, browser
// extension, key injection, clipboard, live recognition or external pages.
import assert from 'node:assert/strict'
import {spawn,execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {resolve, basename} from 'node:path'
import {createInterface} from 'node:readline'
import {mkdtemp,rm} from 'node:fs/promises'
import {chromium,_electron} from 'playwright'

assert(process.platform==='win32' && process.env.GITHUB_ACTIONS==='true' &&
  process.env.RUNNER_ENVIRONMENT==='github-hosted','Requires a GitHub-hosted Windows runner')
const helper=resolve(process.argv[2])
assert.equal(basename(helper),'SignFlowTarget.exe')
const args=['--disable-background-networking','--no-first-run','--host-resolver-rules=MAP * ~NOTFOUND']

let verified=0,missing=0
async function exercise(page,app){
  await page.route('**/*',r=>r.abort())
  await page.setContent('<title>SignFlow UIA fixture</title><form>'+
    '<input id="notes" aria-label="Message body"><textarea id="reply" aria-label="Reply body"></textarea>'+
    '<input id="other" aria-label="Other notes"><input id="addressee" aria-label="To">'+
    '<input id="protected" type="password"><input id="locked" readonly>'+
    '<input data-case="unnamed"><textarea data-case="empty" placeholder="Message body"></textarea>'+
    '<div role="textbox" aria-label="Draft body" data-case="composer" contenteditable="true"><br></div></form>')
  await page.evaluate(()=>{
    window.counts={submits:0,keys:0,edits:0}
    document.addEventListener('submit',e=>{e.preventDefault();counts.submits++})
    document.addEventListener('keydown',()=>counts.keys++)
    document.addEventListener('input',()=>counts.edits++)
  })
  await page.bringToFront()
  const wait=ms=>new Promise(done=>setTimeout(done,ms))
  const snapshot=()=>page.evaluate(()=>({
    values:Object.fromEntries([...document.querySelectorAll('input,textarea,[contenteditable]')]
      .map(el=>[el.id||el.dataset.case,el.isContentEditable?el.textContent:el.value])), ...counts
  }))
  async function prepare(id,append=false){
    await page.evaluate(({id,append})=>{
      const field=document.getElementById(id)||document.querySelector('[data-case="'+id+'"]')
      field.focus()
      if(field.isContentEditable){
        getSelection().collapse(field,0)
      }else{
        field.value=append==='empty'?'':append?'Hello ':'Hello Maya!'
        field.setSelectionRange(append==='empty'?0:6,append==='empty'?0:append?6:10)
      }
      counts.edits=0
    },{id,append})
    await wait(200)
  }
  async function attempt(id,change,append=false){
    await prepare(id,append)
    if(append==='empty'&&app==='msedge'){
      console.log('Hosted fixture '+id)
      execFileSync(resolve('.work/omnibox.exe'),['inspect'],{stdio:'inherit',windowsHide:true,timeout:10000})
    }
    const initial=await snapshot()
    const proc=spawn(helper,[String(process.pid)],{windowsHide:true,stdio:['pipe','pipe','inherit']})
    // Initial activation can start the runner's UIA service. Production
    // continues to use the shorter deadline and falls back to explicit Copy.
    const timer=setTimeout(()=>proc.kill(),id==='protected'?30000:10000)
    const closed=once(proc,'close').then(([code])=>{
      assert([0,1].includes(code),app+' '+id+' helper '+(proc.killed?'timed out':'failure '+code))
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
      assert(!['protected','addressee','locked'].includes(id),'Sensitive field accepted')
      assert.equal(target.split('\t')[0].toLowerCase(),app+' - text field'+(append?'':' - replace 4 characters'))
      if(change)await change()
      const expected=await snapshot()
      if(proc.exitCode===null)proc.stdin.end(Buffer.from('Kai').toString('base64')+'\n')
      const code=await closed
      await wait(200)
      if(id==='composer' && code===1){
        assert.deepEqual(await snapshot(),initial)
        return false
      }
      if(change)assert.equal(code,1,'A changed destination must invalidate the capture')
      else {
        expected.values[id]=append==='empty'?'Kai':append?'Hello Kai':'Hello Kai!'
        expected.edits=1
      }
      assert.deepEqual(await snapshot(),expected)
      if(!change)assert.equal(code,0,'The selected UIA field did not confirm its write')
      return true
    } finally {
      clearTimeout(timer)
      lines.close()
      if(proc.exitCode===null)proc.kill()
    }
  }
  for(const id of ['protected','addressee','locked'])assert.equal(await attempt(id),false)
  for(const id of ['unnamed','empty','composer']){
    if(await attempt(id,null,'empty'))console.log(app+' empty '+id+' insertion verified.')
    else {
      console.warn('::warning::'+app+' '+id+' not writable by UIA. No edit.')
      if(id!=='composer')missing++
    }
  }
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
  const probe=resolve('.work/omnibox.exe')
  execFileSync(resolve(process.env.WINDIR,'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),
    ['/nologo','/platform:x64','/link:'+resolve('.work/desktop-test/uia.dll'),'/out:'+probe,resolve('tests/windows-omnibox.cs')],{stdio:'inherit'})
  const page=await browser.newPage()
  await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<title>SignFlow Omnibox Fixture</title><p>Local fixture</p>'}))
  await page.goto('https://signflow.invalid/fixture')
  await page.bringToFront()
  await page.waitForTimeout(400)
  const fixture=(mode)=>execFileSync(probe,[mode],{stdio:'inherit',windowsHide:true,timeout:25000})
  fixture('focus')
  const target=spawn(helper,[String(process.pid)],{windowsHide:true,stdio:['pipe','pipe','inherit']})
  const closed=once(target,'close')
  const lines=createInterface({input:target.stdout})
  const deadline=setTimeout(()=>target.kill(),10000)
  try {
    const label=await Promise.race([once(lines,'line').then(([s])=>s),closed.then(()=>null)])
    assert(label&&/^msedge - address bar - replace [1-9][0-9]* characters/i.test(label),'Expected an Edge address bar capture')
    target.stdin.end(Buffer.from('signflow fixture text').toString('base64')+'\n')
    const [code]=await closed
    assert.equal(code,0,'Edge address insertion not confirmed')
    await page.waitForTimeout(350)
    fixture('verify')
    assert.equal(page.url(),'https://signflow.invalid/fixture')
    console.log('Replaced selected address bar text on default Edge, no navigation.')
  }finally{
    clearTimeout(deadline)
    lines.close()
    if(target.exitCode===null)target.kill()
  }
  await exercise(await browser.newPage(),'msedge')
} finally {
  await browser.close()
}

const profile=await mkdtemp(resolve('.work','uia-electron-'))
try {
  const electron=await _electron.launch({
    args:[...args,'--force-renderer-accessibility=complete','--enable-features=UiaProvider','--user-data-dir='+profile,resolve('tests/windows-electron.cjs')]
  })
  try {
    await exercise(await electron.firstWindow(),'electron')
  } finally {
    await electron.close()
  }
} finally {
  await rm(profile,{recursive:true,force:true,maxRetries:3})
}
assert.equal(missing,0,'Unverified empty input or textarea')
assert(verified>0,'No verified Windows browser insertion')
