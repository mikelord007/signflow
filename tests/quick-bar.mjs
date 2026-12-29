// Offline Windows bar renderer checks. Only this temporary bundle substitutes
// the recognition client. The camera is a canvas, and the field is an array.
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

function install({label,autoStart,localLive,remaining,accepted,consented}){
  const calls=window.calls={starts:0,stops:0,insert:[],copy:[],close:0,remember:[],editor:0,unexpected:[]}
  Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{calls.copy.push(text)}}})
  Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>{calls.unexpected.push('camera');throw Error()}}})
  window.fetch=async(url,init)=>{
    if(String(url)!=='app://signflow/api/local/status'||init?.method!=='POST'){
      calls.unexpected.push('network')
      throw Error()
    }
    return Response.json({remaining,expires:Date.now()+100000})
  }
  window.quickBar={
    localLive,ready:async()=>({label,autoStart,consented}),resize:window.fit,
    remember:async value=>{calls.remember.push(value)},
    insert:async text=>{calls.insert.push(text);return accepted},
    close:()=>{calls.close++},editor:()=>{calls.editor++},
    onCancel:callback=>{window.dismiss=callback;return ()=>{window.dismiss=null}}
  }
  window.SyntheticCamera=class{
    constructor(hooks){this.hooks=hooks;window.camera=this}
    async start(origin,code){
      if(origin!=='app://signflow'||code!=='local')calls.unexpected.push('configuration')
      calls.starts++
      const canvas=document.createElement('canvas')
      canvas.width=160;canvas.height=120
      const ctx=canvas.getContext('2d')
      let n=0
      this.timer=setInterval(()=>{
        ctx.fillStyle=n++%2?'#111':'#eee'
        ctx.fillRect(0,0,160,120)
      },60)
      this.stream=canvas.captureStream(15)
      this.hooks.preview(this.stream)
      this.hooks.status('Signing · up to 45 seconds')
    }
    release(){
      clearInterval(this.timer)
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
  page=await browser.newPage({viewport:{width:204,height:58},serviceWorkers:'block',reducedMotion:'reduce'})
  page.setDefaultTimeout(4000)
  page.on('pageerror',e=>errors.push(e.name))
  await page.route('**/*',route=>{errors.push('network');return route.abort()})
  await page.exposeFunction('fit',(width,height)=>page.setViewportSize({width,height}))
  await page.setContent('<!doctype html><div id="root"></div>')
  await page.addStyleTag({content:css})
  await page.evaluate(install,{label:'Sample - text field',autoStart:true,localLive:true,remaining:null,accepted:true,...options})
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
  await page.waitForFunction(()=>innerWidth===204&&innerHeight===58&&window.calls.starts>0&&document.querySelector('.quickFinish:enabled'))
  assert.equal((await calls()).starts,1)
  for(const name of ['Cancel',finish]){
    const r=await button(name).boundingBox()
    assert(r&&r.width>=32&&r.height>=32&&r.x>=0&&r.y>=0&&r.x+r.width<=204&&r.y+r.height<=58)
  }
}
try{
  await open({autoStart:false})
  await button('Start signing').waitFor()
  assert.equal(await page.evaluate(()=>innerHeight),58)
  assert.equal((await calls()).starts,0)
  await click('Start signing')
  const optIn=page.getByRole('checkbox',{name:'Start automatically on future shortcuts'})
  assert.equal(await optIn.isChecked(),false)
  assert.match(await page.innerText('body'),/Sign-Speak/)
  assert.equal((await calls()).starts,0)
  await optIn.check()
  await click('Start signing')
  await compact()
  assert.deepEqual((await calls()).remember,[true])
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

  await open({autoStart:false,consented:true})
  await click('Start signing')
  await compact()
  await click('Cancel')
  await cameraOff()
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
  await click('Sign for copy')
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
  console.log('Quick bar consent, automatic start, compact controls, cancellation, one insert, late results, Copy and offline guards passed.')
}finally{await browser.close()}
