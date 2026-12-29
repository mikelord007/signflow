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
      import {CameraPanel} from '../../packages/ui/camera'
      const root=createRoot(document.querySelector('#root'))
      if(window.platform)root.render(<CameraPanel busy={false}/>)
      else {
        document.documentElement.classList.add('barWindow')
        root.render(<QuickBar/>)
      }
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

function install({panel,waiting,sounds=false,label,autoStart,localLive,remaining,accepted,holdInsert,holdStatus,holdAdmission,rejectStart,denied,aslSample,holdTarget,unavailable,recovered=true,holdRecover}){
  if(panel)window.platform={localLive}
  const calls=window.calls={checks:0,starts:0,stops:0,cues:[],insert:[],recover:[],pending:[],copy:[],close:0,editor:0,unexpected:[]}
  Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{calls.copy.push(text)}}})
  Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>{calls.unexpected.push('camera');throw Error()}}})
  window.fetch=async(url,init)=>{
    if(String(url)!=='app://signflow/api/local/status'||init?.method!=='POST'){
      calls.unexpected.push('network')
      throw Error()
    }
    if(holdStatus)await new Promise(done=>{window.resume=done})
    calls.checks++
    const wait=waiting&&calls.checks===1?{waiting,retryAt:Date.now()+30000}:{}
    return Response.json({remaining,expires:Date.now()+100000,...wait})
  }
  // Inspect actual Web Audio buffers on an offline sink, never the speakers.
  window.AudioContext=class{
    constructor(){
      const offline=new OfflineAudioContext(1,48000,48000)
      return {
        state:'running',sampleRate:48000,destination:offline.destination,
        createBuffer:(...args)=>offline.createBuffer(...args),
        createBufferSource(){
          const source=offline.createBufferSource()
          const start=source.start.bind(source)
          source.start=()=>{calls.cues.push(Math.round(source.buffer.duration*1000));start()}
          return source
        }
      }
    }
  }
  window.quickBar={
    localLive,sounds:async()=>sounds,ready:async()=>({label:holdTarget?'':label,autoStart}),resize:window.fit,
    destination:async()=>holdTarget?new Promise(done=>{window.detect=()=>done(label)}):label,
    pending:async enabled=>{calls.pending.push(enabled);return enabled&&!unavailable},
    onDestination:callback=>{window.retarget=callback;return ()=>{window.retarget=null}},
    recover:async value=>{
      calls.recover.push(value)
      if(holdRecover)await new Promise(done=>{window.allowRecover=done})
      return recovered
    },
    insert:async text=>{
      calls.insert.push(text)
      if(holdInsert)await new Promise(done=>{window.completeInsert=done})
      return accepted
    },
    close:()=>{calls.close++},editor:()=>{calls.editor++},
    onRepeat:callback=>{window.repeat=callback;return ()=>{window.repeat=null}},
    onCancel:callback=>{window.dismiss=callback;return ()=>{window.dismiss=null}}
  }
  window.SyntheticCamera=class{
    constructor(hooks){this.hooks=hooks;window.camera=this}
    async start(origin,code,preview,parallelSession){
      if(origin!=='app://signflow'||code!=='local'||preview||!parallelSession)calls.unexpected.push('configuration')
      calls.starts++
      if(denied)return this.hooks.failed('Camera access denied. Check camera permissions.')
      if(rejectStart){
        this.stream=document.createElement('canvas').captureStream(10)
        this.hooks.preview(this.stream)
        throw Error('private fixture details')
      }
      if(aslSample){
        const player=this.player=document.createElement('video')
        player.muted=true
        player.loop=true
        player.src=URL.createObjectURL(new Blob([Uint8Array.from(atob(aslSample),c=>c.charCodeAt(0))],{type:'video/webm'}))
        await player.play()
        this.stream=player.captureStream()
        this.hooks.preview(this.stream)
        this.hooks.status(holdAdmission?'Waiting for camera permission':'Signing · up to 45 seconds')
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
      this.hooks.status(holdAdmission?'Waiting for camera permission':'Signing · up to 45 seconds')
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
  if(options.waiting)await page.clock.install()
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
async function appearance(color,animation='none'){
  const visual=await page.locator('.quickPill').evaluate(el=>{
    const css=getComputedStyle(el)
    const state=el.querySelector('.quickState')
    return {color:css.backgroundColor,animation:css.animationName,iterations:css.animationIterationCount,
      fits:state.offsetHeight<=32&&state.offsetWidth<=88&&state.scrollWidth<=state.clientWidth}
  })
  assert.deepEqual(visual,{color,animation,iterations:'1',fits:true})
}
async function processing(motion){
  await appearance('rgb(20, 21, 24)')
  assert(await button(finish).isDisabled())
  assert(!await page.locator('.quickWave').isVisible())
  const spiral=page.locator('.quickSpiral')
  assert(await spiral.isVisible())
  assert.equal(await spiral.evaluate(el=>getComputedStyle(el).animationName),motion?'processingSpin':'none')
}
async function compact(){
  await button(finish).waitFor()
  await page.waitForFunction(()=>innerWidth===164&&innerHeight===44&&window.calls.starts>0&&document.querySelector('.quickFinish:enabled'))
  assert.equal((await calls()).starts,1)
  assert.equal(await button('Start signing').count(),0)
  assert.equal(await page.getByRole('checkbox').count(),0)
  await page.getByText('Sign now',{exact:true}).waitFor()
  assert(await page.locator('.quickWave').isVisible())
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
  await page.getByText('Loading…').waitFor()
  assert(await button(finish).isDisabled())
  await appearance('rgb(71, 74, 81)')
  await page.evaluate(()=>window.repeat())
  await page.evaluate(()=>window.resume())
  await page.evaluate(()=>new Promise(requestAnimationFrame))
  assert.equal((await calls()).starts,0)
  assert.equal((await calls()).close,1)

  // Camera preview and queue status do not mean the signer can begin.
  assert.deepEqual((await calls()).cues,[])
  await open({holdAdmission:true,scale:1.25,sounds:true})
  await page.getByText('Camera…').waitFor()
  const status=value=>page.evaluate(s=>camera.hooks.status(s),value)
  for(const event of ['Starting live signing','Preparing video','Connecting to Sign-Speak','Loading…']){
    await status(event)
    await page.getByText('Loading…',{exact:true}).waitFor()
    const state=page.getByRole('status')
    assert.equal(await state.getAttribute('aria-label'),'Loading… Wait for “Sign now”.')
    assert.equal(await state.innerText(),'Loading…')
    const label=await page.getByText('Loading…',{exact:true}).boundingBox()
    assert(label&&Math.abs(label.x+label.width/2-82)<1&&Math.abs(label.y+label.height/2-22)<1)
    assert.equal(await page.locator('.quickWave').isVisible(),false)
    assert(await button(finish).isDisabled())
    const box=await page.locator('.quickState').boundingBox()
    assert(box&&box.width<=88&&box.height<=32)
  }
  assert.equal((await calls()).stops,0)
  await appearance('rgb(71, 74, 81)')
  assert.deepEqual((await calls()).cues,[46])
  await status('Signing · up to 45 seconds')
  await compact()
  await appearance('rgb(0, 115, 64)')
  await click(finish)
  await page.getByText('Translating…').waitFor()
  await processing(false)
  await page.waitForFunction(()=>calls.cues.length===3)
  await page.emulateMedia({forcedColors:'active'})
  assert(await page.locator('.quickSpiral').isVisible())
  assert(await button('Cancel').isEnabled())
  await click('Cancel')
  await cameraOff()

  assert.deepEqual((await calls()).cues,[46,161,73])
  await open({holdAdmission:true})
  await page.getByText('Camera…').waitFor()
  await status('Loading…')
  await page.getByText('Loading…').waitFor()
  await page.evaluate(()=>window.repeat())
  assert.equal((await calls()).close,1)
  await cameraOff()
  await status('Signing · up to 45 seconds')
  await final()
  assert(await button(finish).isDisabled())
  assert.deepEqual((await calls()).insert,[])

  // An early provider final can be incomplete even after the user clicked finish.
  await open()
  await compact()
  await page.evaluate(()=>window.repeat())
  await page.evaluate(()=>camera.hooks.final('Early text','sample',undefined,undefined,'Check for missing words.'))
  await page.getByText('Check for missing words.').waitFor()
  assert.deepEqual((await calls()).insert,[])
  await cameraOff()

  // A repeated shortcut during live signing accepts exactly once. Repeats
  // while translating or awaiting the native write must be harmless.
  await open({holdInsert:true,motion:true})
  await compact()
  await appearance('rgb(0, 115, 64)','readyGlow')
  await page.evaluate(()=>{window.repeat();window.repeat()})
  await page.getByText('Translating…').waitFor()
  await processing(true)
  assert(await button('Cancel').isEnabled())
  await cameraOff()
  assert.equal((await calls()).stops,1)
  assert.equal((await calls()).close,0)
  await final()
  await page.getByText('Inserting…').waitFor()
  await processing(true)
  await page.evaluate(()=>window.repeat())
  await final()
  assert.deepEqual((await calls()).insert,[text])
  assert.equal((await calls()).close,0)
  await page.evaluate(()=>window.completeInsert())
  await page.waitForFunction(()=>calls.close===1)
  assert.deepEqual((await calls()).copy,[])

  await open({motion:true})
  await compact()
  assert.equal(await page.locator('.quickWave i').first().evaluate(el=>getComputedStyle(el).animationName),'signingPulse')
  await page.waitForFunction(()=>[...document.querySelectorAll('.quickWave i')].some(el=>parseInt(el.style.height)>8),null,{polling:50,timeout:10000})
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

  await open({rejectStart:true})
  await button('Open editor').waitFor()
  await cameraOff()
  assert.match(await page.innerText('body'),/Reopen the bar to try again/)
  assert.doesNotMatch(await page.innerText('body'),/private fixture|queue|Loading/i)
  await final()
  assert.deepEqual((await calls()).insert,[])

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
  for(const action of ['cross','external','pending','repeatPending','escape']){
    await open()
    await compact()
    if(action==='pending')await click(finish)
    if(action==='repeatPending')await page.evaluate(()=>window.repeat())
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

  assert.match(await page.innerText('body'),/avoid inserting twice/)
  await page.getByText('Alt + Shift + Z',{exact:true}).waitFor()
  await page.evaluate(()=>window.retarget())
  await page.waitForFunction(()=>calls.close===1)
  assert.deepEqual((await calls()).recover,[text])

  // No initial destination: start immediately and arm a fresh user gesture
  // only after the translation is visible. A repeat must not discard edits.
  await open({label:''})
  await page.getByText('Sign now').waitFor()
  assert.equal((await calls()).starts,1)
  assert.deepEqual((await calls()).pending,[])
  await click('Finish')
  await final()
  await button('Copy text').waitFor()
  await page.getByText('Alt + Shift + Z',{exact:true}).waitFor()
  assert.equal(await page.locator('.quickTarget').innerText(),
    'You forgot to select the input box. Click a text box, then press Alt + Shift + Z to insert your text.')
  assert.equal(await button('Insert text').count(),0)
  assert.deepEqual((await calls()).insert,[])
  assert.deepEqual((await calls()).copy,[])
  await translation().fill('')
  await page.waitForFunction(()=>calls.pending.at(-1)===false)
  await translation().fill('Edited reply.')
  await page.waitForFunction(()=>calls.pending.at(-1)===true)
  await page.evaluate(()=>window.repeat())
  assert.equal((await calls()).close,0)
  await page.evaluate(()=>{window.retarget();window.retarget()})
  await page.waitForFunction(()=>calls.close===1)
  assert.deepEqual((await calls()).recover,['Edited reply.'])

  await open({label:'',unavailable:true})
  await click('Finish')
  await final()
  await page.getByText(/Alt \+ Shift \+ Z is unavailable/).waitFor()
  await click('Copy text')
  assert.deepEqual((await calls()).copy,[text])
  assert.deepEqual((await calls()).recover,[])

  await open({label:'',recovered:false})
  await click('Finish')
  await final()
  await page.getByText('Alt + Shift + Z',{exact:true}).waitFor()
  await page.evaluate(()=>window.retarget())
  await page.waitForFunction(()=>calls.pending.length===2)
  assert.match(await page.innerText('body'),/avoid inserting twice/)
  assert.equal(await translation().inputValue(),text)
  await click('Cancel')
  await page.evaluate(()=>window.retarget())
  assert.deepEqual((await calls()).recover,[text])

  await open({label:'',holdRecover:true})
  await click('Finish')
  await final()
  await page.getByText('Alt + Shift + Z',{exact:true}).waitFor()
  await page.evaluate(()=>window.retarget())
  await page.getByText('Checking the selected text box…').waitFor()
  await click('Cancel')
  await page.evaluate(()=>window.allowRecover())
  assert.equal((await calls()).close,1)

  for(const cancel of [true,false]){
    await open({holdTarget:true})
    await page.getByText('Sign now').waitFor()
    await click('Finish')
    await final()
    assert.deepEqual((await calls()).insert,[])
    if(cancel)await click('Cancel')
    await page.evaluate(()=>window.detect())
    await page.waitForFunction(()=>calls.close===1)
    assert.deepEqual((await calls()).insert,cancel?[]:[text])
  }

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
  for(const panel of [false,true])for(const [waiting,remaining,message] of [
    ['rate',null,/Update your local SignFlow service/],
    ['busy',2,/Another signing session is still active/],
    ['rate',0,/reached your live signing limit/]
  ]){
    await open({panel,waiting,remaining})
    await page.getByRole('status').filter({hasText:message}).waitFor()
    assert.doesNotMatch(await page.innerText('body'),/\d+\s*(s|seconds?)\b|try again in/i)
    if(panel){
      assert(await button('Start signing').isDisabled())
      assert(await button('Preview camera').isEnabled())
    }else await button('Open editor').waitFor()
    await page.clock.fastForward(2000)
    if(waiting==='rate')assert.equal((await calls()).checks,1)
    if(panel&&remaining!==0){
      if(waiting==='rate')await page.clock.fastForward(30000)
      await page.locator('.capture button.primary:enabled').waitFor()
      assert.equal((await calls()).checks,2)
    }else{
      await page.clock.fastForward(30000)
      assert.equal((await calls()).checks,1)
      if(panel)assert(await button('Start signing').isDisabled())
    }
    assert.equal((await calls()).starts,0)
  }
  for(const options of [{remaining:0},{localLive:false}]){
    await open(options)
    await button('Open editor').waitFor()
    assert.equal((await calls()).starts,0)
    assert.deepEqual((await calls()).unexpected,[])
  }
  assert.deepEqual(errors,[])
  if(aslSample)console.log('Quick bar · 2M-Flores ASL dev 903 · simulated recognition')
  console.log('Quick bar automatic start, provider queue, admission, repeat to finish, opt-out, scaled controls, camera errors, cancellation, one insert, deferred destination, late results, Copy and offline guards passed.')
}finally{await browser.close()}
