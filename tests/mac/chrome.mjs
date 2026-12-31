// Only an ephemeral GitHub-hosted Mac with no personal browser state.
import {chromium} from 'playwright'
import {spawn,spawnSync} from 'node:child_process'
import {once} from 'node:events'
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
try{
  const page=await browser.newPage()
  await page.route('**/*',route=>route.fulfill({contentType:'text/html',body:
    '<title>Example draft</title><p>Thursday afternoon</p><input id="simple"><textarea></textarea><div contenteditable="true"></div><input type="password">'}))
  await page.goto('https://example.invalid/')
  await page.bringToFront()
  for(const selector of ['#simple','textarea','div','[type=password]']){
    const field=page.locator(selector)
    await field.click()
    await delay(400)
    const child=spawn(helper,[String(process.pid)],{timeout:9000,stdio:['pipe','pipe','inherit']})
    child.stdin.on('error',()=>{})
    let ready=false
    child.stdout.once('data',line=>{
      // Exercise a write only after checking the disposable Chrome field.
      ready=/^Google Chrome - text field\t/.test(String(line))
      child.stdin.end(ready&&selector!=='[type=password]'?Buffer.from('Hello Mac').toString('base64')+'\n':'')
    })
    const [code]=await once(child,'exit')
    const value=await field.evaluate(e=>e.value??e.textContent)
    if(selector==='[type=password]'){
      assert(!ready&&code!==0&&!value,'Secure fields must never be offered')
      console.log('PASS Chrome password refused')
    }else if(code===0){
      assert(ready&&value==='Hello Mac')
      console.log('PASS Chrome insertion',selector)
    }else{
      assert(!value,'Unverified Chrome edit')
      console.log('UNSUPPORTED Chrome field refused safely',selector,code)
    }
  }
}finally{await browser.close()}
