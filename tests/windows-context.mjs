import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {execFileSync,spawn} from 'node:child_process'
import {resolve} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {runBar} from './comet-bar.mjs'
assert(process.platform==='win32'&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted')
const csc=resolve(process.env.WINDIR,'Microsoft.NET/Framework64/v4.0.30319/csc.exe')
const compile=(name,...args)=>{
  const file=resolve('.work/desktop-test/'+name+'.exe')
  execFileSync(csc,['/nologo','/platform:x64','/out:'+file,resolve('tests/'+name+'.cs'),...args],{stdio:'inherit'})
  return file
}
const keys=compile('windows-caps')
const press=pid=>()=>execFileSync(keys,[String(pid)],{windowsHide:true,timeout:5000})
// Keep each fixture independent. Report every failure while still exercising
// the other destinations on this disposable runner. Never share a profile.
async function nativeEditor(){
  const editor=spawn(compile('windows-context','/r:System.Windows.Forms.dll'),[],{windowsHide:true})
  let events=''
  editor.stdout.on('data',d=>{events+=d})
  try{
    for(let i=0;i<100&&!events;i++)await wait(70)
    assert.match(events,/ready/)
    await runBar({context:'native-context',doubleCaps:press(editor.pid),move:()=>wait(350)})
    await wait(300)
    assert.deepEqual(events.trim().split(/\s+/),['ready','exact'])
  }finally{editor.kill()}
}
async function chrome(run){
  const browser=await chromium.launch({channel:'chrome',headless:false,args:['--disable-extensions','--disable-background-networking','--force-renderer-accessibility','--host-resolver-rules=MAP * ~NOTFOUND']})
  try{
    const context=await browser.newContext({offline:true,serviceWorkers:'block'})
    const page=await context.newPage()
    await run(page,browser)
  }finally{await browser.close()}
}
async function chromeEditor(page,browser){
  const cdp=await browser.newBrowserCDPSession()
  const {processInfo}=await cdp.send('SystemInfo.getProcessInfo')
  const pid=processInfo.find(p=>p.type==='browser').id
  await page.setContent(`<title>SignFlow Composer Fixture</title>
    <p id="invitation">Tuesday at 10 AM or Thursday at 3 PM</p>
    <form><textarea aria-label="Reply"></textarea><button>Send</button></form>
    <script>window.edits=[];window.sends=0;document.oninput=e=>edits.push(e.target.value);document.onsubmit=e=>{e.preventDefault();sends++}</script>`)
  await page.locator('textarea').click()
  await runBar({context:'chrome-context',doubleCaps:press(pid),move:async()=>{
    await page.locator('p').evaluate(el=>{el.textContent='Friday at 11 AM or Saturday at 2 PM'})
    await wait(500)
  }})
  const expected='I can do Thursday at 3 PM. Could we meet online?'
  const log=await page.evaluate(()=>({edits,sends}))
  assert.equal(await page.locator('textarea').inputValue(),expected)
  // Chromium can emit one input per Unicode key. Every intermediate
  // value must be exactly the next prefix, with no retyping or clearing.
  assert.deepEqual(log.edits,log.edits.length===1?[expected]:
    Array.from(expected,(_,i)=>expected.slice(0,i+1)))
  assert.equal(log.sends,0)
  console.log('Clean Chrome · one complete reply and zero submits')
}

const failures=[]
async function exercise(name,run){
  try{await run()}
  catch(error){
    console.error(name,error)
    failures.push(error)
  }
}
await exercise('Windows source',async()=>chrome((await import('./windows-source.mjs')).checkSource))
await exercise('Native editor',nativeEditor)
await exercise('Chrome editor',()=>chrome(chromeEditor))
if(failures.length)throw new AggregateError(failures,'Windows context checks failed')
