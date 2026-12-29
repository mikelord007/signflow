// Offline Windows bar renderer checks. Only this temporary bundle substitutes
// the recognition client. The camera is a canvas, and the field is an array.
import {aslSample} from './asl-sample.mjs'
import assert from 'node:assert/strict'
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {localModules} from '../scripts/bundle.mjs'

async function fixture(){
  mkdirSync('.work',{recursive:true})
  const dir=mkdtempSync(resolve('.work/quick-bar-'))
  try{
    const entry=resolve(dir,'index.tsx')
    writeFileSync(entry,`
      import {createRoot} from 'react-dom/client'
      import {QuickBar} from '../../packages/ui/quick-bar'
      document.documentElement.classList.add('barWindow')
      createRoot(document.querySelector('#root')).render(<QuickBar/>)
    `)
    const mock={name:'synthetic-camera',setup(b){
      b.onResolve({filter:/\/media\/live$/},()=>({path:'camera',namespace:'fixture'}))
      b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export const Live=window.SyntheticCamera'}))
    }}
    const result=await build({entryPoints:[entry],plugins:[mock,localModules],write:false,bundle:true,
      jsx:'automatic',minify:true,define:{API_ORIGIN:'""','process.env.NODE_ENV':'"production"'}})
    return result.outputFiles[0].text
  }finally{rmSync(dir,{recursive:true,force:true})}
}

function install({label,autoStart,localLive,remaining,accepted,holdStatus,denied,aslSample}){
  const calls=window.calls={starts:0,stops:0,insert:[],copy:[],close:0,editor:0,unexpected:[]}
  Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{calls.copy.push(text)}}})
  Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>{calls.unexpected.push('camera');throw Error()}}})
  window.fetch=async(url,init)=>{
    if(String(url)!=='app://signflow/api/local/status'||init?.method!=='POST'){
      calls.unexpected.push('network')
      throw Error()
    }
    if(holdStatus)await new Promise(done=>{window.resume=done})
    return Response.json({remaining,expires:Date.now()+100000})
  }
  window.quickBar={
    localLive,ready:async()=>({label,autoStart}),resize:window.fit,
    insert:async text=>{calls.insert.push(text);return accepted},
    close:()=>{calls.close++},editor:()=>{calls.editor++},
    onCancel:callback=>{window.dismiss=callback;return ()=>{window.dismiss=null}}
  }
  window.SyntheticCamera=class{
    constructor(hooks){this.hooks=hooks;window.camera=this}
    async start(origin,code){
      if(origin!=='app://signflow'||code!=='local')calls.unexpected.push('configuration')
      calls.starts++
      if(denied)return this.hooks.failed('Camera access denied. Check camera permissions.')
      if(aslSample){
        const player=this.player=document.createElement('video')
        player.muted=true
        player.loop=true
        player.src=URL.createObjectURL(new Blob([Uint8Array.from(atob(aslSample),c=>c.charCodeAt(0))],{type:'video/webm'}))
        await player.play()
        this.stream=player.captureStream()
        this.hooks.preview(this.stream)
        this.hooks.status('Signing · up to 45 seconds')
        return
      }
      const canvas=document.createElement('canvas')
      canvas.width=160;canvas.height=120
      const ctx=canvas.getContext('2d')
      // Hold each shade across several video frames. Toggling faster than
      // both the camera and the motion sampler can alias to a still image.
      let n=0
      this.timer=setInterval(()=>{
        ctx.fillStyle=Math.floor(n++/4)%2?'#111':'#eee'
        ctx.fillRect(0,0,160,120)
      },60)
      this.stream=canvas.captureStream(15)
      this.hooks.preview(this.stream)
      this.hooks.status('Signing · up to 45 seconds')
    }
    release(){
      clearInterval(this.timer)
      if(this.player){
        this.player.pause()
        URL.revokeObjectURL(this.player.src)
        this.player=null
      }
      this.stream.getTracks().forEach(t=>t.stop())
      this.hooks.preview(null)
    }
    stop(){calls.stops++;this.release();this.hooks.status('Camera off · finalizing')}
    cancel(){this.release()}
    final(text){this.release();this.hooks.final(text,'sample')}
    fail(){this.release();this.hooks.failed('Camera disconnected.')}
  }
}

const code=await fixture()
const css=['style','review','form','phone','lessons','tour','quick-bar']
  .map(name=>readFileSync('packages/ui/'+name+'.css','utf8')).join('\n')
  .replace('./inter.woff2','data:font/woff2;base64,'+
    readFileSync('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2','base64'))
const chrome='C:/Program Files/Google/Chrome/Application/chrome.exe'
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||(existsSync(chrome)?chrome:undefined),
  args:['--disable-background-networking','--disable-gpu']})
const errors=[]
let page
async function open(options={}){
  if(page){
    assert.deepEqual((await calls()).unexpected,[])
    await page.close()
  }
  page=await browser.newPage({viewport:{width:166,height:46},
    deviceScaleFactor:options.scale||1,serviceWorkers:'block',reducedMotion:options.motion?'no-preference':'reduce'})
  page.setDefaultTimeout(aslSample?10000:4000)
  page.on('pageerror',e=>errors.push(e.name))
  await page.route('**/*',route=>{errors.push('network');return route.abort()})
  await page.exposeFunction('fit',(width,height)=>page.setViewportSize({width,height}))
  await page.setContent('<!doctype html><div id="root"></div>')
  await page.addStyleTag({content:css})
  await page.evaluate(install,{aslSample,label:'Sample - text field',autoStart:true,localLive:true,remaining:null,accepted:true,...options})
  await page.addScriptTag({content:code})
}
const button=name=>page.getByRole('button',{name,exact:true})
const click=name=>button(name).click()
const calls=()=>page.evaluate(()=>window.calls)
const translation=()=>page.getByRole('textbox',{name:'Translation'})
const finish='Finish and insert'
const text='Thursday works for me.'
const final=()=>page.evaluate(value=>camera.final(value),text)
const cameraOff=async()=>assert.equal(await page.evaluate(()=>camera.stream.active),false)
async function compact(){
  await button(finish).waitFor()
  await page.waitForFunction(()=>innerWidth===164&&innerHeight===44&&window.calls.starts>0&&document.querySelector('.quickFinish:enabled'))
  assert.equal((await calls()).starts,1)
  assert.equal(await button('Start signing').count(),0)
  assert.equal(await page.getByRole('checkbox').count(),0)
  assert.deepEqual(await page.locator('.quickPill').boundingBox(),{x:2,y:2,width:160,height:40})
  for(const name of ['Cancel',finish]){
    const r=await button(name).boundingBox()
    assert(r&&r.width>=32&&r.height>=32&&r.x>=0&&r.y>=0&&r.x+r.width<=164&&r.y+r.height<=44)
  }
}
try{
  // A slow broker must leave a visible, cancelable first frame. A late
  // response must never request the camera after the shortcut was canceled.
  await open({holdStatus:true})
  await page.waitForFunction(()=>window.resume&&innerWidth===164)
  await page.getByText('Starting…').waitFor()
  assert(await button(finish).isDisabled())
  await click('Cancel')
  await page.evaluate(()=>window.resume())
  await page.evaluate(()=>new Promise(requestAnimationFrame))
  assert.equal((await calls()).starts,0)
  assert.equal((await calls()).close,1)

  await open({motion:true})
  await compact()
  assert.equal(await page.locator('.quickWave i').first().evaluate(el=>getComputedStyle(el).animationName),'signingPulse')
  await page.waitForFunction(()=>[...document.querySelectorAll('.quickWave i')].some(el=>parseInt(el.style.height)>8))
  await page.evaluate(()=>camera.hooks.delta('Provisional text','sample'))
  await button(finish).evaluate(b=>{b.click();b.click()})
  assert.equal((await calls()).stops,1)
  await cameraOff()
  assert.deepEqual((await calls()).insert,[])
  await final()
  await page.waitForFunction(()=>calls.close===1)
  await final()
  assert.deepEqual((await calls()).insert,[text])
  assert.deepEqual((await calls()).copy,[])

  await open({autoStart:false})
  await button('Open editor').waitFor()
  assert.match(await page.innerText('body'),/shortcut won’t start your camera/)
  assert.equal((await calls()).starts,0)
  assert.equal(await button('Start signing').count(),0)
  await click('Open editor')
  assert.equal((await calls()).editor,1)

  await open({denied:true})
  await button('Open editor').waitFor()
  assert.match(await page.innerText('body'),/Camera access denied/)
  assert.equal((await calls()).starts,1)
  assert.deepEqual((await calls()).insert,[])

  for(const scale of [1.25,1.5,2]){
    await open({scale})
    await compact()
    await page.keyboard.press('Tab')
    assert(await button('Cancel').evaluate(el=>el.matches(':focus-visible')&&getComputedStyle(el).outlineStyle==='solid'))
    await click('Cancel')
    await cameraOff()
  }
  for(const action of ['cross','external','pending','escape']){
    await open()
    await compact()
    if(action==='pending')await click(finish)
    if(action==='external')await page.evaluate(()=>window.dismiss())
    else if(action==='escape')await page.keyboard.press('Escape')
    else await click('Cancel')
    await page.waitForFunction(()=>calls.close===1)
    await cameraOff()
    await final()
    assert.deepEqual((await calls()).insert,[])
    assert.deepEqual((await calls()).copy,[])
  }

  await open({accepted:false})
  await compact()
  await click(finish)
  await final()
  await button('Copy text').waitFor()
  assert.equal(await translation().inputValue(),text)
  assert.equal(await button('Insert text').count(),0)
  assert.deepEqual((await calls()).copy,[])
  await click('Copy text')
  assert.deepEqual((await calls()).copy,[text])
  assert.deepEqual((await calls()).insert,[text])

  await open({label:''})
  await button('Sign for copy').waitFor()
  await page.locator('.quickDetail').waitFor()
  assert.equal((await calls()).starts,0)
  await click('Sign for copy')
  await click('Finish')
  await final()
  await button('Copy text').waitFor()
  assert.equal(await button('Insert text').count(),0)
  assert.deepEqual((await calls()).insert,[])

  await open()
  await compact()
  await final()
  await button('Insert text').waitFor()
  assert.deepEqual((await calls()).insert,[])
  await translation().fill('Friday works.')
  await click('Insert text')
  assert.deepEqual((await calls()).insert,['Friday works.'])

  await open()
  await compact()
  await click(finish)
  await page.evaluate(()=>camera.final('Tuesday works. Actually, Thursday works.'))
  await button('Insert text').waitFor()
  assert.deepEqual((await calls()).insert,[])
  assert.match(await translation().inputValue(),/Tuesday.*Thursday/)

  await open()
  await compact()
  await page.evaluate(()=>camera.fail())
  await button('Open editor').waitFor()
  await cameraOff()
  assert.deepEqual((await calls()).insert,[])
  await click('Open editor')
  assert.equal((await calls()).editor,1)
  for(const options of [{remaining:0},{localLive:false}]){
    await open(options)
    await button('Open editor').waitFor()
    assert.equal((await calls()).starts,0)
    assert.deepEqual((await calls()).unexpected,[])
  }
  assert.deepEqual(errors,[])
  if(aslSample)console.log('Quick bar · 2M-Flores ASL dev 903 · simulated recognition')
  console.log('Quick bar automatic start, opt-out, scaled controls, camera errors, cancellation, one insert, late results, Copy and offline guards passed.')
}finally{await browser.close()}
