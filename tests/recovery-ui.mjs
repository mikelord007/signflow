// Isolated 320px review flow. No camera, credentials or external requests.
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {readFileSync,existsSync} from 'node:fs'
import {resolve} from 'node:path'
import {localModules} from '../scripts/bundle.mjs'

const fixture={name:'recovery',setup(b){
  b.onResolve({filter:/review-recovery\.tsx$/},()=>({path:resolve('tests/review-recovery.tsx'),namespace:'fixture'}))
  b.onLoad({filter:/.*/,namespace:'fixture'},()=>({loader:'tsx',contents:`
    import {useState} from 'react'
    import {createRoot} from 'react-dom/client'
    import {ReviewPanel,useReview} from '../packages/ui/review'
    function App(){
      const review=useReview(),[text,set]=useState('Existing draft.')
      window.review=review
      return <main className="workspace panel">
        <p id="draft">{text}</p>
        <ReviewPanel review={review} text={text} practice busy={false} live={false}
          onChange={set} onResolved={set}/>
        <button disabled={review.blocked}>Continue to draft</button>
      </main>
    }
    createRoot(document.querySelector('#root')).render(<App/>)
  `}))
}}
const bundle=await build({entryPoints:['review-recovery.tsx'],plugins:[fixture,localModules],
  bundle:true,write:false,jsx:'automatic',minify:true,define:{'process.env.NODE_ENV':'"production"'}})
const chrome='C:/Program Files/Google/Chrome/Application/chrome.exe'
const browser=await chromium.launch({headless:true,
  executablePath:process.env.CHROME_PATH||(existsSync(chrome)?chrome:undefined),
  args:['--disable-background-networking','--disable-gpu']})
try{
  const page=await browser.newPage({viewport:{width:320,height:800},serviceWorkers:'block'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.name))
  page.setDefaultTimeout(4000)
  await page.route('**/*',route=>{
    if(route.request().url()==='https://review.invalid/')return route.fulfill({contentType:'text/html',body:'<!doctype html><div id="root"></div>'})
    errors.push('unexpected network request')
    return route.abort()
  })
  await page.goto('https://review.invalid/')
  await page.addStyleTag({content:readFileSync('packages/ui/style.css','utf8').replace(/@font-face[^}]*}/,'')+
    readFileSync('packages/ui/review.css','utf8')})
  await page.addScriptTag({content:bundle.outputFiles[0].text})
  const button=name=>page.getByRole('button',{name,exact:true})
  const click=name=>button(name).click()
  const draft=()=>page.textContent('#draft')
  const noOverflow=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  const fixtureMenu=page.getByText('More scripted examples',{exact:true})
  async function example(name){
    if(!await button(name).isVisible())await fixtureMenu.click()
    await click(name)
    assert.ok(await button('Continue to draft').isDisabled())
    await noOverflow()
  }
  await example('Try a missing detail')
  assert.equal(await page.locator('mark').first().innerText(),'blue door')
  await click('Use earlier')
  await click('Apply readings')
  assert.equal(await draft(),'Meet me at the blue door after lunch')
  await example('Try a restart')
  assert.equal(await button('Keep both').getAttribute('aria-pressed'),'true')
  await click('Keep first')
  await click('Undo choice')
  await click('Apply readings')
  assert.equal(await draft(),'Thanks for asking. Tuesday works. Actually, Thursday works. Please send the link.')
  await example('Try a restart')
  await click('Keep second')
  await click('Apply readings')
  assert.equal(await draft(),'Thanks for asking. Actually, Thursday works. Please send the link.')
  await example('Try a restart')
  await click('Edit')
  await page.getByLabel('Edit passage').fill('Friday works.')
  await click('Preview')
  await click('Use correction')
  await click('Apply readings')
  assert.equal(await draft(),'Thanks for asking. Friday works. Please send the link.')

  await example('Try a long result')
  await page.getByText('32 words in 2 seconds',{exact:true}).waitFor()
  assert.equal(await draft(),'Thanks for asking. Friday works. Please send the link.')
  assert.ok(await button('Apply readings').isDisabled())
  const raw=await page.textContent('.rawReading')
  await click('Review')
  assert.equal(await page.getByLabel('Edit passage').inputValue(),raw)
  await page.getByLabel('Edit passage').fill('Thursday works.')
  await click('Preview')
  await click('Use correction')
  await click('Apply readings')
  assert.equal(await draft(),'Thursday works.')
  assert.equal(await page.evaluate(()=>review.raw),raw)
  await example('Try a long result')
  await click('Re-sign')
  await page.getByText('Simulated correction',{exact:true}).waitFor()
  await click('Use correction')
  await click('Undo choice')
  await click('Keep anyway')
  assert.equal(await draft(),raw)
  assert.equal(await button('Continue to draft').isDisabled(),false)

  // Dispatch finalized provider-shaped events directly to the production
  // controller. The fixture clock counts only the explicit start-stop period.
  const result=await page.evaluate(raw=>{
    const first={itemId:'item1',text:'Tuesday works.'}
    const second={itemId:'item2',text:'Actually, Thursday works.'}
    const pair=first.text+' '+second.text
    const r=window.review
    r.begin();r.stop();r.nextTurn();r.stop()
    const distinct=r.finish(pair,'item2',[],undefined,[first,second,second])
    r.begin();r.stop();r.nextTurn();r.stop()
    const firstOnly=r.finish(first.text,'item1',[],undefined,[first])
    r.begin();r.stop();r.nextTurn();r.stop()
    const secondOnly=r.finish(second.text,'item2')
    r.begin()
    const unknown=r.finish(raw,'untimed')
    const original=performance.now
    let t=0
    performance.now=()=>t
    try{
      r.begin();t=2000;r.stop();t=15000
      const held=r.finish(raw,'single')===undefined&&r.blocked
      const flag=r.reading?.checks[0]?.flag
      r.discard()
      r.begin()
      const earlier='I can’t attend. '+pair
      r.delta(earlier,'mixed')
      t+=400
      r.delta(earlier,'mixed')
      t+=1500
      r.stop()
      r.finish('I can attend. '+pair,'mixed')
      return {distinct:distinct===pair,firstOnly:firstOnly===first.text,secondOnly:secondOnly===second.text,
        unknown:unknown===raw,held,flag}
    }finally{performance.now=original}
  },raw)
  assert.deepEqual(result,{distinct:true,firstOnly:true,secondOnly:true,unknown:true,held:true,
    flag:{kind:'length',count:32,seconds:2}})
  await click('Use earlier')
  await click('Keep second')
  await click('Undo choice')
  await click('Keep first')
  await click('Apply readings')
  assert.equal(await draft(),'I can’t attend. Tuesday works.')
  await noOverflow()
  assert.deepEqual(errors,[])
  console.log('Scripted restart, Undo, edit, long output, preserved raw, duration, distinct turns and unrelated approvals passed at 320px.')
}finally{await browser.close()}
