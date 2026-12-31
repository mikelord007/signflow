// Launched by windows-comet.ps1 only. Playwright creates a fresh profile.
// All web requests are intercepted and the synthetic URL stays local.
import assert from 'node:assert/strict'
import {spawn,execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {basename} from 'node:path'
import {createInterface} from 'node:readline'
import {setTimeout as wait} from 'node:timers/promises'
import {chromium} from 'playwright'
import {pasteControls} from './paste-controls.mjs'
import {runBar} from './comet-bar.mjs'

assert(process.platform==='win32' && process.env.GITHUB_ACTIONS==='true' &&
  process.env.RUNNER_ENVIRONMENT==='github-hosted','Requires a GitHub-hosted Windows runner')
const [executablePath,probe,helper]=process.argv.slice(2)
assert.equal(basename(executablePath),'comet.exe')
assert.equal(basename(probe),'CometProbe.exe')
assert.equal(basename(helper),'SignFlowTarget.exe')

async function insert(selected,shortcut=false){
  const child=spawn(helper,[String(process.pid),...(shortcut?['--paste']:[])],{windowsHide:true,stdio:['pipe','pipe','inherit']})
  const closed=once(child,'close')
  child.stdin.on('error',error=>{if(error.code!=='EPIPE')throw error})
  const lines=createInterface({input:child.stdout})
  let deadline=setTimeout(()=>child.kill(),5000)
  try {
    const label=await Promise.race([once(lines,'line').then(([s])=>s),closed.then(()=>null)])
    clearTimeout(deadline)
    assert(label,'Comet capture failed')
    if(shortcut)assert.equal(label,'Active window')
    else assert.match(label.split('\t')[0],selected?/^comet - address bar - replace [1-9]\d* characters$/i:/^comet - address bar$/i)
    // Exercise the background focus guard for the duration of a short take.
    await wait(2300)
    assert.equal(child.exitCode,null,'Comet target expired before insertion')
    deadline=setTimeout(()=>child.kill(),3500)
    child.stdin.end(Buffer.from('signflow example').toString('base64')+'\n')
    const [code]=await closed
    assert.equal(code,0,'Comet helper failed')
  }finally{
    clearTimeout(deadline)
    lines.close()
    if(child.exitCode===null)child.kill()
  }
}

const browser=await chromium.launch({executablePath,timeout:30000,headless:false,args:[
  '--disable-background-networking','--no-first-run','--host-resolver-rules=MAP * ~NOTFOUND',
  '--proxy-server=http://127.0.0.1:9'
]})
try {
  // Guard native fixture input against an unrelated foreground process.
  const cdp=await browser.newBrowserCDPSession()
  const {processInfo}=await cdp.send('SystemInfo.getProcessInfo')
  const pid=processInfo.find(p=>p.type==='browser')?.id
  assert(Number.isInteger(pid)&&pid>0)
  const fixture=mode=>execFileSync(probe,[mode,String(pid)],{stdio:'inherit',windowsHide:true,timeout:25000})
  const context=await browser.newContext({serviceWorkers:'block'})
  const url='https://signflow.invalid/fixture'
  await context.route('**/*',r=>r.request().url()===url?
    r.fulfill({contentType:'text/html',body:'<title>SignFlow Omnibox Fixture</title><p>Local fixture</p>'}):r.abort())
  const original=await context.newPage()
  await original.goto(url)
  await original.bringToFront()
  await wait(400)
  await pasteControls(original,async()=>{
    fixture('window')
    await insert(false,true)
  })
  console.log('One Ctrl+V each for the nested editor and read-only field.')
  let page=original
  for(const mode of ['url','clear','new-tab']){
    console.log('Checking Comet address bar ('+mode+')')
    if(mode==='new-tab'){
      const [tab]=await Promise.all([context.waitForEvent('page',{timeout:10000}),Promise.resolve().then(()=>fixture('tab'))])
      page=tab
      await wait(1600)
    }
    const initial=page.url()
    let navigations=0
    const track=frame=>{if(frame===page.mainFrame())navigations++}
    page.on('framenavigated',track)
    fixture(mode)
    if(mode==='new-tab')await runBar()
    else await insert(mode==='url')
    await wait(700)
    fixture('verify')
    assert.equal(navigations,0,'Unexpected Comet navigation')
    assert.equal(page.url(),initial)
    assert.equal(original.url(),url)
    assert.equal(context.pages().length,mode==='new-tab'?2:1)
    page.off('framenavigated',track)
    console.log('Comet '+mode+' inserted the exact phrase without navigating.')
  }
} finally {await browser.close()}
