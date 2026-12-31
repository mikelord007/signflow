// Isolated renderer. No microphone, camera, credentials, provider or OS input.
import assert from 'node:assert/strict'
import {existsSync,mkdirSync,readFileSync} from 'node:fs'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const {outputFiles}=await build({
  stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
    import {createRoot} from 'react-dom/client'
    import {Mascot} from './packages/ui/mascot'
    createRoot(document.querySelector('#root')).render(<Mascot/>)
  `},jsx:'automatic',write:false,bundle:true,minify:true,define:{'process.env.NODE_ENV':'"production"'}
})
const font=readFileSync('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2','base64')
const styles=['style','quick-bar','mascot'].map(n=>readFileSync('packages/ui/'+n+'.css','utf8'))
  .join('\n').replace('./inter.woff2','data:font/woff2;base64,'+font)
const chrome='C:/Program Files/Google/Chrome/Application/chrome.exe'
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||(existsSync(chrome)?chrome:undefined),
  args:['--disable-background-networking','--disable-gpu']})
try{
  mkdirSync('.work',{recursive:true})
  const page=await browser.newPage({viewport:{width:56,height:56},deviceScaleFactor:2,serviceWorkers:'block'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(4000)
  await page.route('**/*',r=>r.abort())
  await page.setContent('<!doctype html><html class="mascotWindow"><body><div id="root"></div></body></html>')
  await page.addStyleTag({content:styles})
  await page.evaluate(()=>{
    window.calls=[]
    window.mascot={
      ready:()=>new Promise(resolve=>window.resolveReady=resolve),
      onUpdate:fn=>{window.update=fn;return ()=>{delete window.update}},
      move:name=>calls.push(name),press:()=>calls.push('press'),hide:()=>calls.push('hide'),close:()=>calls.push('close')
    }
  })
  await page.addScriptTag({content:outputFiles[0].text})
  const orb=page.locator('.mascotOrb'),message=page.locator('.mascotMessage')
  const events=()=>page.evaluate(()=>calls.splice(0))
  const shot=name=>page.screenshot({path:'.work/mascot-'+name+'.png',omitBackground:true})
  const say=async(state,text,side='left',offsetY=40,stage=state)=>{
    await page.evaluate(s=>window.update(s),{state,text,side,offsetY,stage})
    await page.waitForFunction(s=>document.querySelector('.mascot').dataset.state===s.state&&
      document.querySelector('[role=status]').textContent===s.text&&
      document.querySelector('.mascot').dataset.side===s.side&&document.querySelector('.mascot').dataset.stage===s.stage,{state,text,side,stage})
  }
  await page.waitForFunction(()=>!!window.resolveReady)
  assert.deepEqual(await orb.boundingBox(),{x:0,y:0,width:56,height:56})
  assert.match(await orb.getAttribute('title'),/Drag to move .* Right-click to hide/)
  const art=orb.locator('svg.pip')
  assert.equal(await art.getAttribute('aria-hidden'),'true')
  assert.deepEqual(await art.boundingBox(),{x:4,y:4,width:48,height:48})
  await shot('idle')
  const close=page.getByRole('button',{name:'Close Nova'})
  await close.click()
  assert.deepEqual(await events(),['close'])
  await orb.click()
  await page.mouse.down()
  await page.mouse.move(30,30)
  await page.mouse.up()
  assert.deepEqual(await events(),['press','press'])
  await page.mouse.down()
  await page.mouse.move(49,43)
  await page.mouse.move(28,28)
  await page.mouse.up()
  assert.deepEqual(await events(),['begin','move','end'],'dropping on the button must not activate it')
  await page.mouse.down()
  await page.mouse.move(4,28)
  await orb.dispatchEvent('pointercancel',{pointerId:1,isPrimary:true})
  await page.mouse.up()
  assert.deepEqual(await events(),['begin','end'])
  await orb.press('Enter')
  await orb.press('Space')
  await orb.click({button:'right'})
  assert.deepEqual(await events(),['press','press','hide'])

  await page.setViewportSize({width:304,height:136})
  await page.mouse.move(5,5)
  await orb.evaluate(e=>e.blur())
  const signing='Sign now. Click me when you’re done.'
  await say('signing',signing)
  // The cue must be immediate, including for people signing with sound off.
  assert.equal(await art.locator('.pipWings').evaluate(e=>getComputedStyle(e).animationName),'none')
  assert.equal(await page.locator('.pipBadge .lucide-hand').count(),1)
  // A late IPC ready snapshot must not replace an update already displayed.
  await page.evaluate(()=>resolveReady({state:'idle',side:'right',text:''}))
  assert.equal(await page.locator('.mascotTyped').textContent(),signing)
  assert.equal(await orb.getAttribute('aria-label'),'Finish signing')
  assert.deepEqual(await orb.boundingBox(),{x:248,y:40,width:56,height:56})
  assert.equal(await message.evaluate(e=>e.clientHeight===e.scrollHeight),true)
  await shot('signing')
  await close.click()
  assert.deepEqual(await events(),['close'])
  const response='The wind pushes against the sails. The rudder helps steer the boat.'
  await say('review',response,'left',40,'response')
  const first=await page.locator('.mascotTyped').textContent()
  assert.ok(first.length>0&&first.length<response.length&&response.startsWith(first))
  assert.equal(await page.locator('[role=status]').textContent(),response)
  const bounds=await message.boundingBox()
  await page.waitForFunction(t=>document.querySelector('.mascotTyped')?.textContent===t,response)
  assert.deepEqual(await message.boundingBox(),bounds)
  await shot('response')
  await page.emulateMedia({reducedMotion:'reduce'})
  for(const [state,text,side,y,label] of [
    ['done','Opening Gmail in Chrome.','right',40,'Start Flow Dive'],
    ['waiting','Getting the camera ready…','left',0,'Cancel'],
    ['working','Translating your signs…','right',80,'Translating'],
    ['error','I couldn’t finish. See the signing bar.','right',0,'Start Flow Dive'],
    ['review','Check the signing bar before I continue.','left',80,'Check the signing bar']
  ]){
    await say(state,text,side,y)
    assert.equal(await orb.getAttribute('aria-label'),label)
    assert.equal(await page.locator('.mascotTyped').textContent(),text)
    assert.equal(await page.evaluate(()=>document.getAnimations().length),0)
    assert.deepEqual(await orb.boundingBox(),{x:side==='left'?248:0,y,width:56,height:56})
    const box=await page.locator('.mascotReply').boundingBox()
    assert.ok(box.x>=0&&box.x+box.width<=304&&box.y>=0&&box.y+box.height<=136)
    assert.equal(await message.evaluate(e=>e.scrollHeight===e.clientHeight&&e.scrollWidth===e.clientWidth),true)
    await shot(state)
  }
  const symbols=new Set()
  for(const [state,stage,text] of [
    ['waiting','typing','Type a request in the Flowbar.'],
    ['working','thinking','Thinking…'],
    ['review','proposal','Review the action in the Flowbar.'],
    ['review','confirmation','Check the highlighted button before choosing Run.'],
    ['working','executing','Working…'],
    ['idle','canceled','Canceled.']
  ]){
    await say(state,text,'left',80,stage)
    assert.equal(await page.locator('.mascotTyped').textContent(),text)
    assert.equal(await page.evaluate(()=>document.getAnimations().length),0)
    symbols.add(await page.locator('.pipBadge svg').getAttribute('class'))
    assert(await message.evaluate(e=>e.scrollWidth===e.clientWidth&&e.scrollHeight===e.clientHeight))
    await shot(stage)
  }
  assert.equal(symbols.size,6,'each stage has a distinct still symbol')
  await page.emulateMedia({forcedColors:'active'})
  await say('review',response,'right',0,'response')
  assert.equal(await page.locator('.mascotTyped').textContent(),response)
  await page.emulateMedia({forcedColors:'none'})
  const long='I couldn’t find that control. Make sure its window is in front, then try signing the exact name shown on the button you want me to highlight.'
  await say('review',long,'left',0)
  assert.ok(await message.evaluate(e=>e.scrollHeight===e.clientHeight))
  await page.setViewportSize({width:215,height:136})
  await say('review','👩🏾‍💻 '+'x'.repeat(130),'right',0)
  assert.ok((await page.locator('.mascotReply').boundingBox()).width<=151)
  assert.ok(await message.evaluate(e=>e.scrollWidth===e.clientWidth))
  await page.setViewportSize({width:56,height:56})
  await say('idle','','right',0)
  assert.equal(await message.count(),0)
  assert.deepEqual(await orb.boundingBox(),{x:0,y:0,width:56,height:56})
  assert.deepEqual(await events(),[])
  assert.deepEqual(errors,[])
  console.log('Mascot click, keyboard, hide, drag, cancel, captions, motion and screen edges passed.')
}finally{await browser.close()}
