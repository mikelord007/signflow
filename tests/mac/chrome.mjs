// Only an ephemeral GitHub-hosted Mac with no personal browser state.
import {chromium} from 'playwright'
import {spawn,spawnSync,execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'

assert(process.platform==='darwin'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'&&process.env.GITHUB_ACTIONS==='true')
const helper='dist/mac/SignFlowAX'
const probe=spawnSync(helper,['--trusted'],{timeout:3000})
if(probe.status===2){
  console.log('SKIP Chrome AX. Accessibility permission unavailable.')
  process.exit(0)
}
assert.equal(probe.status,0)
const browser=await chromium.launch({channel:'chrome',headless:false,
  args:['--force-renderer-accessibility=complete','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']})
const temp=mkdtempSync(join(tmpdir(),'signflow-ax-'))
try{
  const cdp=await browser.newBrowserCDPSession()
  const {processInfo}=await cdp.send('SystemInfo.getProcessInfo')
  const pid=processInfo.find(p=>p.type==='browser')?.id
  assert(Number.isInteger(pid)&&pid>0)
  await cdp.detach()
  // A separate test binary reports guard locations only, pinned to this
  // disposable Chrome process. The shipping binary performs every edit.
  const trace=join(temp,'Trace')
  execFileSync('xcrun',['swiftc','-parse-as-library','-D','AX_TRACE',
    'apps/desktop/mac/SignFlowAX.swift','-o',trace])
  function diagnose(){
    const run=spawnSync(trace,[String(process.pid)],{timeout:5000,
      env:{...process.env,SIGNFLOW_FIXTURE_PID:String(pid)},stdio:['ignore','ignore','inherit']})
    assert.ifError(run.error)
  }

  const page=await browser.newPage()
  await page.route('**/*',route=>route.fulfill({contentType:'text/html',body:
    '<title>Example draft</title><p>Thursday afternoon</p><input id="simple"><textarea></textarea>'+
    '<div contenteditable="true" style="min-height:30px"></div><input type="password">'+
    '<input readonly><input aria-label="Recipient"><input aria-label="Verification code">'}))
  await page.goto('https://example.invalid/')
  await page.bringToFront()

  async function attempt(field,{before,blocked=false}={}){
    await field.click()
    await delay(400)
    assert(await field.evaluate(e=>e===document.activeElement))
    const child=spawn(helper,[String(process.pid),'--context'],{timeout:9000,stdio:['pipe','pipe','inherit']})
    child.stdin.on('error',()=>{})
    const exit=once(child,'exit')
    let header=''
    for await(const chunk of child.stdout){
      header+=chunk
      if(header.includes('\n'))break
    }
    if(header){
      assert(!blocked,'Protected or read-only field offered')
      assert(/^Google Chrome - text field(?: - replace \d+ characters)?\t-?\d+,-?\d+,\d+,\d+\n$/.test(header),
        'Unexpected destination header')
      if(before)await before()
      child.stdin.end(Buffer.from('Hello Mac').toString('base64')+'\n')
    }
    const [code,signal]=await exit
    assert.equal(signal,null)
    const value=await field.evaluate(e=>e.value??e.textContent)
    return {code,value,offered:!!header}
  }

  const writable=[]
  for(const selector of ['#simple','textarea','div']){
    const field=page.locator(selector)
    const {code,value}=await attempt(field)
    if(code===0){
      assert.equal(value,'Hello Mac')
      writable.push(selector)
      console.log('PASS Chrome insertion',selector)
    }else{
      diagnose()
      assert(!value,'Unverified Chrome edit')
      console.log('UNSUPPORTED Chrome field refused safely',selector,code)
    }
  }
  for(const selector of ['[type=password]','[readonly]','[aria-label="Recipient"]','[aria-label="Verification code"]']){
    const {code,value,offered}=await attempt(page.locator(selector),{blocked:true})
    assert(!offered&&code!==0&&!value,'Protected field offered or modified')
    console.log('PASS Chrome refused',selector)
  }
  if(writable.length){
    const field=page.locator(writable[0])
    const {code,value,offered}=await attempt(field,{before:async()=>{
      await page.locator('[readonly]').focus()
      await delay(250)
    }})
    assert(code!==0&&value==='Hello Mac')
    console.log(offered?'PASS Chrome focus change canceled an offered edit':'PASS Chrome refused nonempty editor')
  }
}finally{
  rmSync(temp,{recursive:true,force:true})
  await browser.close()
}
