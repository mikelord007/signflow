// Run the isolated overlay with generated test points, without desktop or provider access.
import assert from 'node:assert/strict'
import {existsSync,mkdirSync,readFileSync} from 'node:fs'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const {outputFiles}=await build({
  stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
    import {createRoot} from 'react-dom/client'
    import {Ink} from './packages/ui/ink'
    const root=createRoot(document.querySelector('#root'))
    let id=0
    window.paint=scene=>{
      window.ink={ready:async()=>scene}
      root.render(<Ink key={++id}/>)
    }
  `},jsx:'automatic',write:false,bundle:true,minify:true,define:{'process.env.NODE_ENV':'"production"'}
})
const font=readFileSync('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2','base64')
const styles=['style','ink'].map(n=>readFileSync('packages/ui/'+n+'.css','utf8'))
  .join('\n').replace('./inter.woff2','data:font/woff2;base64,'+font)
const chrome='C:/Program Files/Google/Chrome/Application/chrome.exe'
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||(existsSync(chrome)?chrome:undefined),
  args:['--disable-background-networking','--disable-gpu']})
try{
  mkdirSync('.work',{recursive:true})
  const page=await browser.newPage({viewport:{width:900,height:640},serviceWorkers:'block'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(4000)
  await page.route('**/*',r=>r.abort())
  await page.setContent('<!doctype html><html class="inkWindow"><body><div id="root"></div></body></html>')
  await page.addStyleTag({content:styles})
  await page.addScriptTag({content:outputFiles[0].text})
  const draw=async scene=>{
    await page.evaluate(s=>paint(s),scene)
    await page.waitForFunction(s=>document.querySelector('.ink')?.dataset.kind===s.kind&&
      document.querySelector('.ink')?.textContent===(s.subject??s.control),scene)
  }
  const shot=name=>page.screenshot({path:'.work/ink-'+name+'.png',omitBackground:true})
  const boat={kind:'draw',subject:'A sailboat',strokes:[
    [[121,272],[477,272],[426,326],[199,326],[121,272]],
    [[295,271],[295,38],[360,54],[295,75]],
    [[279,80],[252,125],[221,170],[183,215],[149,249],[279,249],[279,80]],
    [[314,99],[355,130],[392,168],[427,212],[449,247],[314,247],[314,99]],
    [[75,344],[117,354],[162,343],[206,354],[251,343],[296,354],[341,343],[386,354],[431,343],[476,354],[523,343]]
  ]}
  await draw(boat)
  const frames=await page.locator('.inkStroke').evaluateAll(lines=>lines.map(e=>{
    const timing=e.getAnimations()[0].effect.getTiming()
    return [timing.delay,timing.duration]
  }))
  let time=0
  assert.equal(frames.length,boat.strokes.length)
  for(const [delay,duration] of frames){
    assert.ok(Math.abs(time-delay)<.1&&duration>0)
    time+=duration
  }
  assert.ok(Math.abs(time-2200)<1)
  assert.equal(await page.locator('.ink').evaluate(e=>getComputedStyle(e).pointerEvents),'none')
  await page.evaluate(()=>Promise.all(document.getAnimations().map(a=>a.finished)))
  assert.ok(await page.locator('.inkStroke').evaluateAll(es=>es.every(e=>parseFloat(getComputedStyle(e).strokeDashoffset)===0)))
  await shot('draw')

  const center={kind:'mark',control:'New tab',style:'circle',rect:{x:393,y:295,width:114,height:50}}
  await draw(center)
  assert.equal(await page.locator('.inkMark').evaluate(e=>e.getAnimations().length),1)
  await page.emulateMedia({reducedMotion:'reduce'})
  assert.equal(await page.evaluate(()=>document.getAnimations().length),0)
  await shot('circle')
  await draw({...center,kind:'click',style:'arrow',control:'Open settings'})
  assert.equal(await page.locator('.inkLabel svg').count(),1)
  assert.equal(await page.locator('.inkMark').evaluate(el=>el.parentElement.getAttribute('clip-path')),'url(#outsideControl)')
  await shot('arrow')
  await page.setViewportSize({width:440,height:320})
  for(const x of [0,380]){
    for(const y of [0,288]){
      await draw({...center,control:'Button '+x+' '+y,style:'arrow',rect:{x,y,width:60,height:32}})
      const arrow=await page.locator('.inkMark').boundingBox(),label=await page.locator('.inkLabel').boundingBox()
      for(const b of [arrow,label])assert.ok(b.x>=0&&b.y>=0&&b.x+b.width<=440&&b.y+b.height<=320)
      assert.ok(label.x>=x+60||label.x+label.width<=x||label.y>=y+32||label.y+label.height<=y)
    }
  }
  await shot('corner')
  // Labels must leave the entire control visible, even at 150% text scale.
  await page.evaluate(()=>document.documentElement.style.fontSize='24px')
  const wide={x:18,y:6,width:410,height:54}
  await draw({...center,control:'More options for this account',rect:wide})
  await page.waitForFunction(()=>document.querySelector('.inkLabel').getBoundingClientRect().top>=60)
  const ink=await page.locator('.inkLabel').boundingBox()
  assert.ok(ink.x>=0&&ink.x+ink.width<=440&&ink.y+ink.height<=320)
  await draw({...center,control:'All items',rect:{x:0,y:0,width:440,height:320}})
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('.inkLabel')).opacity==='0')
  await page.evaluate(()=>document.documentElement.style.fontSize='')
  await page.emulateMedia({forcedColors:'active'})
  await draw({...center,control:'Active control',rect:wide})
  assert.equal(await page.locator('.ink').evaluate(e=>getComputedStyle(e).pointerEvents),'none')
  await page.emulateMedia({forcedColors:'none'})
  const unsafe='<img src=x onerror="window.injected=1">'
  await draw({...boat,subject:unsafe,strokes:[...boat.strokes,[[1,2],[unsafe,1]]]})
  assert.equal(await page.locator('.inkStroke').count(),boat.strokes.length)
  assert.equal(await page.evaluate(()=>document.getAnimations().length),0)
  await draw({...center,control:unsafe})
  assert.equal(await page.locator('.ink img').count(),0)
  assert.equal(await page.evaluate(()=>window.injected),undefined)
  assert.deepEqual(errors,[])
  console.log('Ink stroke timing, reduced motion, arrow edges, click-through and plain-text labels passed.')
}finally{await browser.close()}
