// My Signs in the real renderer code with the network blocked. Hand tracking
// is replaced by formula-drawn landmark streams, the camera by a canvas, and
// Sign-Speak by simulated transcripts. Storage is the real desktop module in
// a temporary folder. No camera, recording, signer media or paid call is used.
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs'
import {existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {localModules} from '../scripts/bundle.mjs'
import store from '../apps/desktop/my-signs.cjs'
import {signs,perform,wander,rest} from './my-signs-traces.mjs'

async function bundle(){
  mkdirSync('.work',{recursive:true})
  const dir=mkdtempSync(resolve('.work/my-signs-'))
  try{
    const entry=resolve(dir,'index.tsx')
    writeFileSync(entry,`
      import {createRoot} from 'react-dom/client'
      import {QuickBar} from '../../packages/ui/quick-bar'
      import {Workspace} from '../../packages/ui/workspace'
      const root=createRoot(document.querySelector('#root'))
      if(window.quickBar){document.documentElement.classList.add('barWindow');root.render(<QuickBar/>)}
      else{document.body.classList.add('sfDesktop');root.render(<Workspace/>)}
    `)
    const mock={name:'simulated-sources',setup(b){
      b.onResolve({filter:/\/media\/live$/},()=>({path:'camera',namespace:'fixture'}))
      b.onResolve({filter:/\/media\/hand-tracker$/},()=>({path:'hands',namespace:'fixture'}))
      b.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({contents:path==='camera'?'export const Live=window.SyntheticCamera':
        'export const trackHands=(stream,hooks)=>window.SimulatedHands(stream,hooks)'}))
    }}
    const result=await build({entryPoints:[entry],plugins:[mock,localModules],write:false,bundle:true,
      jsx:'automatic',minify:true,define:{API_ORIGIN:'""','process.env.NODE_ENV':'"production"'}})
    return result.outputFiles[0].text
  }finally{rmSync(dir,{recursive:true,force:true})}
}

// Runs in the page before the app. Simulated hand frames carry their own
// timestamps, so a whole gesture can be delivered at once.
function sources(){
  window.tracking={starts:0,stops:0,cameras:0}
  let hooks,clock=1000
  window.SimulatedHands=(stream,next)=>{
    window.tracking.starts++
    hooks=next
    return ()=>{window.tracking.stops++;if(hooks===next)hooks=undefined}
  }
  window.feed=frames=>{
    const target=hooks
    for(const frame of frames){clock+=50;target?.frame({t:clock,hands:frame},window.wideCamera?16/9:4/3)}
    return !!target
  }
  window.failTracking=()=>hooks?.failed()
  Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>{
    window.tracking.cameras++
    if(window.denyCamera)throw new DOMException('denied','NotAllowedError')
    const canvas=document.createElement('canvas')
    canvas.width=160;canvas.height=window.wideCamera?90:120
    canvas.getContext('2d').fillRect(0,0,canvas.width,canvas.height)
    const stream=canvas.captureStream(5)
    window.cameraTrack=stream.getVideoTracks()[0]
    return stream
  }}})
}
function barBridge({name,dive,handsFree,live,label='Notes field'}){
  const calls=window.calls={insert:[],plans:[],stops:0,starts:0,close:0,follow:[]}
  window.fetch=async url=>String(url)==='app://signflow/api/local/status'?
    Response.json({remaining:5,expires:Date.now()+100000}):Promise.reject(Error('offline'))
  window.quickBar={
    name,localLive:true,sounds:async()=>false,
    ready:async()=>({label,autoStart:true,dismissSeconds:0,preview:'always',autoFrame:false,dive,handsFree,followUps:live,live}),
    mySigns:()=>window.savedSigns(),
    resize:async()=>{},preview:async()=>true,dismiss:async()=>true,retake:async()=>true,
    destination:async()=>label,pending:async enabled=>enabled,recover:async text=>{calls.insert.push(text);return true},
    insert:async text=>{calls.insert.push(text);return true},
    close:()=>{calls.close++},editor:()=>{},divePhase:()=>{},
    divePlan:async text=>{calls.plans.push(text);return {message:'Planned: '+text}},
    diveRun:async()=>({count:0}),novaWatch:async()=>true,novaTiming:async()=>{},
    novaFollow:async value=>{calls.follow.push(value);return 'replace'},
    onDestination:()=>()=>{},onCancel:f=>{window.dismiss=f;return ()=>{}},onRepeat:()=>()=>{},onConfirmClick:()=>()=>{}
  }
  window.SyntheticCamera=class{
    constructor(hooks){this.hooks=hooks;window.camera=this}
    async start(){
      calls.starts++
      const canvas=document.createElement('canvas')
      canvas.width=160;canvas.height=120
      canvas.getContext('2d').fillRect(0,0,160,120)
      this.stream=canvas.captureStream(5)
      this.hooks.preview(this.stream)
      this.hooks.status('Signing · finish when ready')
    }
    stop(){calls.stops++;this.hooks.status('Camera off · finalizing')}
    cancel(){this.hooks.preview(null)}
    stalled(){}
  }
}

const hands=take=>take.frames.map(frame=>frame.hands)
// A resting hand, the sign, and optionally enough stillness to end it.
const gesture=(sign,seed,end=true)=>[...hands(rest(500,{seed})),...hands(perform(sign,{seed,wobble:.3})),...(end?hands(rest(1600,{seed})):[])]
const unrelated=seed=>[...hands(rest(500)),...hands(perform(wander(700+seed),{seed})),...hands(rest(1600))]
const empty='No translation received. Keep your hands and face in view and try again.'

const desktop=process.argv.includes('--mac')||process.platform==='darwin'?'macOS':'Windows'
const chrome='C:/Program Files/Google/Chrome/Application/chrome.exe'
const executablePath=process.env.CHROME_PATH||[chrome,chromium.executablePath()].find(path=>existsSync(path))
const script=await bundle()
const style=readFileSync('dist/desktop/style.css','utf8')
const dir=mkdtempSync(join(tmpdir(),'signflow-my-signs-ui-'))
const browser=await chromium.launch({executablePath,args:['--disable-background-networking']})
const unexpected=[]
let saved=store.createSigns(dir)
async function open(setup,options){
  const context=await browser.newContext({viewport:{width:480,height:800}})
  const page=await context.newPage()
  page.on('pageerror',error=>unexpected.push('error '+error.message))
  await context.route('**/*',route=>{
    const url=route.request().url()
    if(url==='https://signflow.invalid/')return route.fulfill({contentType:'text/html',
      body:'<!doctype html><html lang="en"><title>SignFlow</title><style>'+style+'</style><div id="root"></div><script src="/app.js"></script>'})
    if(url==='https://signflow.invalid/inter.woff2')return route.fulfill({path:'dist/desktop/inter.woff2'})
    if(url==='https://signflow.invalid/app.js')return route.fulfill({contentType:'text/javascript',body:script})
    if(url.startsWith('data:')||url.startsWith('blob:'))return route.continue()
    unexpected.push(url);return route.abort()
  })
  await page.exposeFunction('signsRequest',request=>saved.request(request))
  await page.exposeFunction('savedSigns',()=>saved.active())
  await page.addInitScript(sources)
  if(setup)await page.addInitScript(setup,{...options,name:desktop})
  else await page.addInitScript(name=>{
    window.capturing=[]
    localStorage.setItem('signflow:tour:1','done')
    window.platform={name,diveStart:async()=>true,mySigns:request=>window.signsRequest(request),setCapturing:active=>window.capturing.push(active)}
  },desktop)
  await page.goto('https://signflow.invalid/')
  if(!setup)await page.getByRole('button',{name:'My Signs',exact:true}).click()
  return page
}
async function photo(page,name){
  if(process.env.SF_SCREENSHOTS)await page.screenshot({path:join(process.env.SF_SCREENSHOTS,'signs-'+name+'.png')})
}
async function checkCamera(page,name){
  await page.locator('.signCamera[data-stage=waiting]').waitFor()
  const original=page.viewportSize()
  for(const [width,height] of [[348,440],[464,694],[940,720]]){
    await page.setViewportSize({width,height})
    const cue=await page.locator('.signCue').boundingBox()
    const preview=await page.locator('.signView').boundingBox()
    const controls=await page.locator('.signCamera .row').boundingBox()
    assert.ok(cue.y>=0&&cue.y+cue.height<=preview.y+1,name+' instruction should precede the preview')
    assert.ok(controls.y+controls.height<=height,name+' controls outside '+width+'×'+height+' at '+(controls.y+controls.height))
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    await photo(page,name+'-'+width)
  }
  await page.setViewportSize(original)
}
const feed=(page,frames)=>page.evaluate(list=>window.feed(list),frames)

try{
  // ── Enrollment, verification, testing and management ──
  let page=await open()
  await page.getByRole('heading',{name:'Make SignFlow understand you.'}).waitFor()
  await page.getByText('Add your own signs for names, phrases, and words you use every day.').waitFor()
  assert.equal(await page.getByRole('button',{name:'My Signs',exact:true}).getAttribute('aria-pressed'),'true')
  assert(await page.locator('.mySignsPage[open]').evaluate(el=>!el.matches(':modal')))
  await page.getByRole('button',{name:'How it works'}).click()
  const help=page.getByRole('dialog',{name:'How My Signs works'})
  await help.waitFor()
  assert.match(await help.innerText(),/works offline/)
  assert.match(await help.innerText(),/No video is saved/)
  if(desktop==='macOS')assert.doesNotMatch(await help.innerText(),/Windows/i)
  await page.keyboard.press('Escape')
  await help.waitFor({state:'hidden'})
  assert.equal(await page.evaluate(()=>window.tracking.cameras),0,'camera opened before any action')
  await page.getByRole('button',{name:'Add a sign'}).click()
  assert.ok(await page.getByLabel('Text to type').evaluate(el=>document.activeElement===el))
  await photo(page,'meaning')
  await page.getByRole('button',{name:'Record the sign'}).click()
  await page.getByRole('alert').filter({hasText:'Enter the text this sign should type.'}).waitFor()
  assert.equal(await page.evaluate(()=>window.tracking.cameras),0)
  await page.getByLabel('Text to type').fill('Manuj')
  await page.keyboard.press('Enter')
  await page.getByRole('heading',{name:'Record “Manuj”'}).waitFor()
  await page.getByText('Loading hand tracking…').waitFor()
  assert.deepEqual(await page.evaluate(()=>[window.tracking.cameras,window.tracking.starts,window.capturing.at(-1)]),[1,1,true])
  // A still hand and a twitch are not a sign.
  await feed(page,hands(rest(3000)))
  await page.getByText('Ready. Make your sign.').waitFor()
  await checkCamera(page,'ready')
  await feed(page,hands(rest(400)).concat(hands(perform(signs.circle,{seed:1}))))
  await page.getByText('Recording your sign…').waitFor()
  await photo(page,'recording')
  await feed(page,hands(rest(1600)))
  await page.getByRole('heading',{name:'Confirm “Manuj”'}).waitFor()
  await checkCamera(page,'verify')
  // Verification fails on a different movement and explains why.
  await feed(page,gesture(signs.zigzag,2))
  await page.getByRole('alert').filter({hasText:'The two takes didn’t match.'}).waitFor()
  await photo(page,'retry')
  assert.equal((await saved.request({op:'list'})).signs.length,0,'an unverified sign was saved')
  await feed(page,gesture(signs.circle,3))
  await page.getByRole('heading',{name:'Sign saved'}).waitFor()
  await photo(page,'saved')
  assert.equal(await page.locator('.signText').textContent(),'Manuj')
  assert.deepEqual(await page.evaluate(()=>[window.tracking.starts,window.tracking.stops,window.capturing.at(-1)]),[1,1,false],'camera stayed on after saving')
  // Immediate test: match, uncertainty about unrelated movement, and no typing.
  await page.getByRole('button',{name:'Test it now'}).click()
  await feed(page,hands(rest(300)))
  await feed(page,gesture(signs.circle,4))
  await page.getByText('Matched “Manuj”.').waitFor()
  await checkCamera(page,'matched')
  await feed(page,unrelated(1))
  await page.locator('.signCue').filter({hasText:'No saved sign matched. Nothing would be typed.'}).waitFor()
  await page.getByRole('button',{name:'Done testing'}).click()
  await page.getByRole('heading',{name:'Saved signs · 1'}).waitFor()
  await page.getByText('2 examples').waitFor()

  // A second sign. Duplicate text and a conflicting movement are refused.
  await page.getByRole('button',{name:'Add a sign'}).click()
  await page.getByLabel('Text to type').fill('manuj')
  await page.keyboard.press('Enter')
  await page.getByRole('alert').filter({hasText:'You already have a sign for “manuj”.'}).waitFor()
  await page.getByLabel('Text to type').fill('PostgreSQL')
  await page.keyboard.press('Enter')
  await feed(page,hands(rest(300)))
  await feed(page,gesture(signs.circle,5))
  await feed(page,gesture(signs.circle,6))
  await page.getByRole('alert').filter({hasText:'That looks too much like your sign for “Manuj”.'}).waitFor()
  await page.getByRole('button',{name:'Start over'}).click()
  await feed(page,gesture(signs.swipe,5))
  await feed(page,gesture(signs.swipe,6))
  await page.getByRole('heading',{name:'Sign saved'}).waitFor()
  await page.getByRole('button',{name:'Done'}).click()
  await page.getByRole('heading',{name:'Saved signs · 2'}).waitFor()
  await page.setViewportSize({width:1000,height:720})
  await page.screenshot({path:'.work/my-signs-list.png'})
  await page.setViewportSize({width:480,height:800})

  // A different saved sign is recognized, without claiming the target passed.
  await page.getByRole('group',{name:'Actions for Manuj'}).getByRole('button',{name:'Test',exact:true}).click()
  await feed(page,hands(rest(300)))
  await feed(page,gesture(signs.swipe,7))
  await page.locator('.signCue[data-tone=retry]').filter({hasText:'Matched “PostgreSQL” instead.'}).waitFor()
  await page.getByRole('button',{name:'Done testing'}).click()
  // Add an example, edit text, then retrain and delete.
  await page.getByRole('group',{name:'Actions for Manuj'}).getByRole('button',{name:'Add example'}).click()
  await feed(page,hands(rest(300)))
  await feed(page,gesture(signs.swipe,7))
  await page.getByRole('alert').filter({hasText:'That looked like your sign for “PostgreSQL”.'}).waitFor()
  await checkCamera(page,'example')
  await feed(page,gesture(signs.circle,7))
  await page.getByText('Added an example for “Manuj”.').waitFor()
  await page.getByText('3 examples').waitFor()
  await page.getByRole('group',{name:'Actions for Manuj'}).getByRole('button',{name:'Edit text'}).click()
  await page.getByLabel('Text for this sign').fill('postgresql')
  await page.keyboard.press('Enter')
  await page.getByText('You already have a sign for “postgresql”.').waitFor()
  await photo(page,'rename')
  await page.getByLabel('Text for this sign').fill('Manuj K')
  await page.keyboard.press('Enter')
  await page.getByRole('group',{name:'Actions for Manuj K'}).waitFor()
  assert.equal((await saved.request({op:'list'})).signs[0].examples.length,3,'editing text discarded examples')
  await page.getByRole('group',{name:'Actions for PostgreSQL'}).getByRole('button',{name:'Retrain'}).click()
  await feed(page,hands(rest(300)))
  await page.getByText('Retrain · Step 1 of 2').waitFor()
  await checkCamera(page,'retrain')
  await feed(page,gesture(signs.drop,8))
  await page.getByText('Retrain · Step 2 of 2').waitFor()
  await feed(page,gesture(signs.drop,9))
  await page.getByRole('heading',{name:'Sign saved'}).waitFor()
  await page.getByRole('button',{name:'Done'}).click()
  await page.getByRole('button',{name:'Test my signs'}).click()
  await feed(page,hands(rest(300)))
  await feed(page,gesture(signs.swipe,10))
  await page.locator('.signCue').filter({hasText:'No saved sign matched'}).waitFor()
  await feed(page,gesture(signs.drop,10))
  await page.locator('.signCue').filter({hasText:'Matched “PostgreSQL”.'}).waitFor()
  // Escape leaves a step without closing My Signs, and releases the camera.
  await page.keyboard.press('Escape')
  await page.getByRole('heading',{name:'Saved signs · 2'}).waitFor()
  assert.deepEqual(await page.evaluate(()=>[window.tracking.starts-window.tracking.stops,window.capturing.at(-1)]),[0,false])
  await page.getByRole('group',{name:'Actions for PostgreSQL'}).getByRole('button',{name:'Delete'}).click()
  await photo(page,'delete')
  assert.ok(await page.getByRole('button',{name:'Keep'}).evaluate(el=>document.activeElement===el))
  await page.keyboard.press('Escape')
  assert.equal((await saved.request({op:'list'})).signs.length,2)
  await page.getByRole('group',{name:'Actions for PostgreSQL'}).getByRole('button',{name:'Delete'}).click()
  await page.getByRole('button',{name:'Delete sign'}).click()
  await page.getByText('Deleted “PostgreSQL”.').waitFor()
  await page.getByRole('button',{name:'Test my signs'}).click()
  await feed(page,hands(rest(300)))
  await feed(page,gesture(signs.drop,11))
  await page.locator('.signCue').filter({hasText:'No saved sign matched'}).waitFor()
  await page.getByRole('button',{name:'Done testing'}).click()
  // Camera and tracking failures are explained.
  await page.evaluate(()=>{window.denyCamera=true})
  await page.getByRole('button',{name:'Test my signs'}).click()
  await page.getByText('SignFlow couldn’t use your camera.').waitFor()
  const error=await page.locator('.signCamera .signCue[role=alert]').innerText()
  if(desktop==='macOS'){
    assert.match(error,/System Settings → Privacy & Security → Camera/)
    assert.doesNotMatch(error,/Windows/i)
  }else assert.match(error,/Windows privacy settings/)
  await photo(page,'camera-error')
  await page.evaluate(()=>{window.denyCamera=false})
  await page.getByRole('button',{name:'Retry camera'}).click()
  await feed(page,hands(rest(300)))
  await page.evaluate(()=>window.failTracking())
  await page.getByText('Hand tracking couldn’t start on this computer.').waitFor()
  assert.deepEqual(await page.evaluate(()=>[window.tracking.starts-window.tracking.stops,window.capturing.at(-1)]),[0,false])
  assert.equal(await page.evaluate(()=>window.cameraTrack.readyState),'ended')
  await page.getByRole('button',{name:'Retry camera'}).click()
  await feed(page,hands(rest(300)))
  await page.getByText('Ready. Make a sign.').waitFor()
  await page.evaluate(()=>window.cameraTrack.dispatchEvent(new Event('ended')))
  await page.getByRole('alert').filter({hasText:'The camera stopped.'}).waitFor()
  await page.getByRole('button',{name:'Done testing'}).click()
  await page.getByRole('button',{name:'Add a sign'}).click()
  await page.evaluate(()=>{window.wideCamera=true})
  await page.getByLabel('Text to type').fill('W'.repeat(200))
  await page.keyboard.press('Enter')
  await page.getByText('Loading hand tracking…').waitFor()
  await feed(page,hands(rest(300)))
  await checkCamera(page,'long-text')
  await page.waitForFunction(()=>document.querySelector('.signView video')?.videoWidth===160)
  const aligned=await page.locator('.signView').evaluate(view=>{
    const video=view.querySelector('video'),trace=view.querySelector('canvas')
    const a=video.getBoundingClientRect(),b=trace.getBoundingClientRect()
    return video.videoHeight===90&&Math.abs(trace.width/trace.height-16/9)<.01&&
      [video,trace].every(el=>getComputedStyle(el).objectFit==='contain')&&
      ['x','y','width','height'].every(key=>Math.abs(a[key]-b[key])<1)
  })
  assert(aligned,'wide camera trace should align with the full preview')
  await page.getByRole('button',{name:'Cancel'}).click()
  await page.getByRole('heading',{name:'Saved signs · 1'}).waitFor()
  assert.equal(await page.evaluate(()=>window.cameraTrack.readyState),'ended')
  const liveSigns='Use my signs during live signing'
  const toggle=page.getByRole('checkbox',{name:liveSigns})
  assert(await toggle.isChecked())
  await toggle.click()
  await page.locator('.signTools input:enabled:not(:checked)').waitFor()
  await page.context().close()

  // ── Restart: a new storage instance and a new window, still offline ──
  saved=store.createSigns(dir)
  page=await open()
  await page.getByRole('heading',{name:'Saved signs · 1'}).waitFor()
  const enabled=page.getByRole('checkbox',{name:liveSigns})
  assert.equal(await enabled.isChecked(),false,'My Signs must retain its preference across restart')
  await enabled.click()
  await page.locator('.signTools input:enabled:checked').waitFor()
  await page.getByRole('group',{name:'Actions for Manuj K'}).getByRole('button',{name:'Test',exact:true}).click()
  await feed(page,hands(rest(300)))
  await feed(page,gesture(signs.circle,12))
  await page.getByText('Matched “Manuj K”.').waitFor()
  await page.context().close()
  saved.request({op:'rename',id:saved.request({op:'list'}).signs[0].id,text:'Manuj'})
  console.log('My Signs page · empty state, enrollment, failed and passed verification, conflict, test, add example, edit, retrain, delete, errors and restart passed offline.')

  // ── Dictation (double Caps Lock) ──
  const bar=async options=>{
    const p=await open(barBridge,options||{})
    await p.waitForFunction(()=>document.querySelector('main')?.dataset.phase==='signing')
    return p
  }
  const finish=p=>p.getByRole('button',{name:/^Finish/}).click()
  // Empty transcript and a strong saved sign: offered, then inserted once.
  page=await bar()
  assert.equal(await page.evaluate(()=>window.tracking.starts),1)
  await feed(page,gesture(signs.circle,20,false))
  await finish(page)
  await page.evaluate(reason=>{window.camera.hooks.preview(null);window.camera.hooks.failed(reason)},empty)
  await page.getByText('SignFlow recognized your saved sign. Check it before inserting.').waitFor()
  assert.equal(await page.getByLabel('Translation').inputValue(),'Manuj')
  assert.deepEqual(await page.evaluate(()=>window.calls.insert),[],'a saved sign was inserted without acceptance')
  const insert=page.getByRole('button',{name:'Insert text'})
  await insert.dblclick()
  await page.waitForFunction(()=>window.calls.close===1)
  // Late tracker output after approval changes nothing.
  await feed(page,gesture(signs.circle,21))
  assert.deepEqual(await page.evaluate(()=>window.calls.insert),['Manuj'])
  await page.context().close()

  // Both paths agree: the ordinary fast insert, once, with no suggestion.
  page=await bar()
  await feed(page,gesture(signs.circle,22))
  await finish(page)
  await page.evaluate(()=>{window.camera.hooks.preview(null);window.camera.hooks.final('Manuj.','item-1')})
  await page.waitForFunction(()=>window.calls.close===1)
  assert.deepEqual(await page.evaluate(()=>window.calls.insert),['Manuj.'])
  await page.context().close()

  // The take was the saved sign alone, and the translator invented a
  // sentence for it: the saved text is the result, inserted once.
  page=await bar()
  await feed(page,gesture(signs.circle,26,false))
  await finish(page)
  await page.evaluate(()=>{window.camera.hooks.preview(null);window.camera.hooks.final('Bifocals are eyeglasses.','item-1')})
  await page.waitForFunction(()=>window.calls.close===1)
  assert.deepEqual(await page.evaluate(()=>window.calls.insert),['Manuj'])
  await page.context().close()

  // Inside a longer signed sentence the transcript is kept. The sign is an
  // optional correction.
  page=await bar()
  await feed(page,unrelated(5))
  await feed(page,gesture(signs.circle,23))
  await feed(page,unrelated(6))
  await feed(page,unrelated(7),false)
  await finish(page)
  await page.evaluate(()=>{window.camera.hooks.preview(null);window.camera.hooks.final('My name is man.','item-1')})
  await page.getByText('Your saved sign:').waitFor()
  assert.equal(await page.getByLabel('Translation').inputValue(),'My name is man.')
  assert.deepEqual(await page.evaluate(()=>window.calls.insert),[],'the fast path wrote over a pending suggestion')
  await page.getByRole('button',{name:'Use my sign'}).click()
  assert.equal(await page.getByLabel('Translation').inputValue(),'Manuj')
  await page.getByRole('button',{name:'Undo'}).click()
  assert.equal(await page.getByLabel('Translation').inputValue(),'My name is man.')
  await page.getByRole('button',{name:'Insert text'}).click()
  await page.waitForFunction(()=>window.calls.close===1)
  assert.deepEqual(await page.evaluate(()=>window.calls.insert),['My name is man.'])
  await page.context().close()

  // Unrelated movement: the existing flow, unchanged.
  page=await bar()
  await feed(page,unrelated(3))
  await finish(page)
  await page.evaluate(()=>{window.camera.hooks.preview(null);window.camera.hooks.final('Hello there.','item-1')})
  await page.waitForFunction(()=>window.calls.close===1)
  assert.deepEqual(await page.evaluate(()=>window.calls.insert),['Hello there.'])
  await page.context().close()
  page=await bar()
  await feed(page,unrelated(4))
  await finish(page)
  await page.evaluate(reason=>{window.camera.hooks.preview(null);window.camera.hooks.failed(reason)},empty)
  await page.getByText('No translation received.').waitFor()
  assert.deepEqual(await page.evaluate(()=>window.calls.insert),[])
  await page.context().close()

  // Cancel discards a recognized sign, and later results are ignored.
  page=await bar()
  await feed(page,gesture(signs.circle,24))
  await page.keyboard.press('Escape')
  await page.waitForFunction(()=>window.calls.close===1)
  await page.evaluate(reason=>{window.camera.hooks.failed(reason);window.camera.hooks.final('Manuj','late')},empty)
  await feed(page,gesture(signs.circle,25))
  assert.deepEqual(await page.evaluate(()=>[window.calls.insert.length,window.tracking.starts-window.tracking.stops]),[0,0])
  await page.context().close()

  // Turned off or nothing saved: tracking never loads.
  saved.request({op:'enable',value:false})
  page=await bar()
  await finish(page)
  await page.evaluate(()=>{window.camera.hooks.preview(null);window.camera.hooks.final('Hello there.','item-1')})
  await page.waitForFunction(()=>window.calls.close===1)
  assert.deepEqual(await page.evaluate(()=>[window.tracking.starts,window.calls.insert]),[0,['Hello there.']])
  await page.context().close()
  saved.request({op:'enable',value:true})
  console.log('Dictation · empty transcript offer with one explicit insert, agreement, conflict with optional correction and Undo, unrelated movement, cancel, stale results and disabled passed.')

  // ── Flow Dive / Nova ──
  // Signed command without follow-ups: a saved sign alone ends the request
  // after the pause and becomes the text checked by Flow Dive.
  page=await bar({dive:'command',handsFree:true})
  await feed(page,gesture(signs.circle,30))
  await page.waitForFunction(()=>window.calls.stops===1,null,{timeout:4000})
  await page.evaluate(reason=>{window.camera.hooks.preview(null);window.camera.hooks.failed(reason)},empty)
  await page.waitForFunction(()=>window.calls.plans.length===1)
  assert.deepEqual(await page.evaluate(()=>window.calls.plans),['Manuj'])
  await page.context().close()

  // Live session: saved sign alone, then a conflict, then agreement.
  page=await bar({dive:'command',handsFree:true,live:true})
  await feed(page,gesture(signs.circle,31))
  await page.locator('.novaCaption').filter({hasText:'Your saved sign'}).filter({hasText:'Manuj'}).waitFor()
  await page.waitForFunction(()=>window.calls.stops===1,null,{timeout:4000})
  await page.evaluate(()=>window.camera.hooks.final('','item-1'))
  await page.waitForFunction(()=>window.calls.plans.length===1)
  await page.getByText('Planned: Manuj').waitFor()
  // Inside a longer signed request the translation stays. The sign is
  // shown beside it.
  await page.evaluate(()=>window.camera.hooks.delta('Open Notepad','item-2'))
  await feed(page,unrelated(8))
  await feed(page,unrelated(9))
  await feed(page,gesture(signs.circle,32))
  await page.evaluate(()=>window.camera.hooks.final('Open Notepad','item-2'))
  await page.waitForFunction(()=>window.calls.plans.length===2)
  await page.locator('.novaCaption').filter({hasText:'Your saved sign'}).filter({hasText:'Manuj'}).waitFor()
  // Agreement sends the words once and shows no second caption.
  await page.evaluate(()=>window.camera.hooks.delta('Manuj','item-3'))
  await feed(page,gesture(signs.circle,33))
  await page.evaluate(()=>window.camera.hooks.final('Manuj','item-3'))
  await page.waitForFunction(()=>window.calls.plans.length===3)
  await page.locator('.novaCaption').filter({hasText:'Your saved sign'}).waitFor({state:'detached'})
  // An empty turn with no saved sign is still ignored.
  await feed(page,unrelated(5))
  await page.evaluate(()=>window.camera.hooks.final('','item-4'))
  await page.waitForTimeout(300)
  // The sign alone with an invented sentence: the saved text is the request.
  await page.evaluate(()=>window.camera.hooks.delta('Bifocals are eyeglasses.','item-5'))
  await feed(page,gesture(signs.circle,34))
  await page.evaluate(()=>window.camera.hooks.final('Bifocals are eyeglasses.','item-5'))
  await page.waitForFunction(()=>window.calls.plans.length===4)
  assert.deepEqual(await page.evaluate(()=>window.calls.plans),['Manuj','Open Notepad','Manuj','Manuj'])
  // Cancel, then a late sign and a late final: nothing is planned.
  await feed(page,gesture(signs.circle,34))
  await page.keyboard.press('Escape')
  await page.evaluate(()=>window.camera.hooks.final('','item-5'))
  await page.waitForTimeout(2200)
  assert.deepEqual(await page.evaluate(()=>[window.calls.plans.length,window.calls.stops]),[4,1])
  await page.context().close()
  console.log('Flow Dive · saved sign as the request (command and live session), conflict keeps the translation, agreement once, empty turn, cancel and stale results passed.')

  // Dismiss inline actions on the last row, then delete it and verify the empty state.
  page=await open()
  await page.setViewportSize({width:348,height:440})
  const actions=page.getByRole('group',{name:'Actions for Manuj'})
  await actions.getByRole('button',{name:'Edit text'}).click()
  await page.getByLabel('Text for this sign').fill('')
  await page.keyboard.press('Enter')
  await page.getByRole('alert').waitFor()
  await page.keyboard.press('Escape')
  await actions.waitFor()
  assert.equal(await page.getByRole('alert').count(),0)
  assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('aria-label')),'Edit text')
  const remove=actions.getByRole('button',{name:'Delete'})
  await remove.click()
  await page.getByRole('button',{name:'Keep'}).click()
  await remove.waitFor()
  assert.ok(await remove.evaluate(el=>el===document.activeElement))
  await remove.click()
  await page.getByRole('button',{name:'Delete sign'}).click()
  await page.getByText('Deleted “Manuj”.').waitFor()
  await page.getByRole('button',{name:'Add a sign'}).waitFor()
  assert.equal((await saved.request({op:'list'})).signs.length,0)
  await page.context().close()

  // Quick tour opens the real trainer and returns to the same step.
  page=await open()
  const click=name=>page.getByRole('button',{name,exact:true}).click()
  await click('Add a sign')
  await page.getByLabel('Text to type').fill('Unfinished')
  await click('Quick tour')
  await page.getByText('Finish or cancel your sign before starting the tour.').waitFor()
  assert.equal(await page.getByLabel('Text to type').inputValue(),'Unfinished')
  await click('Cancel')
  await click('Quick tour')
  await click('Let’s start')
  await click('Continue')
  await page.getByText('Step 2 of 4').waitFor()
  await click('Add a sign')
  await page.getByLabel('Text to type').waitFor()
  assert.equal(await page.evaluate(()=>tracking.cameras),0)
  await page.keyboard.press('Escape')
  await page.locator('.tourEnrollment').waitFor({state:'detached'})
  await page.getByText('Step 2 of 4').waitFor()
  await click('Add a sign')
  await page.getByLabel('Text to type').fill('See you soon!')
  await photo(page,'tour-form')
  await click('Record the sign')
  await page.getByText('Loading hand tracking…').waitFor()
  await feed(page,hands(rest(300)))
  await checkCamera(page,'tour-record')
  await feed(page,gesture(signs.circle,1))
  await page.getByText('Repeat the same sign.').waitFor()
  await feed(page,gesture(signs.circle,3))
  await page.getByRole('heading',{name:'Sign saved'}).waitFor()
  await click('Test it now')
  await page.getByText('Loading hand tracking…').waitFor()
  await feed(page,hands(rest(300)))
  await feed(page,gesture(signs.circle,4))
  await page.getByText('Matched “See you soon!”.').waitFor()
  await click('Done testing')
  await page.locator('.tourEnrollment').waitFor({state:'detached'})
  await page.getByText('Step 2 of 4').waitFor()
  assert.equal(await page.evaluate(()=>window.cameraTrack.readyState),'ended')
  await click('Continue')
  await page.getByText('Step 3 of 4').waitFor()
  await click('Skip tour')
  await page.getByRole('group',{name:'Actions for See you soon!'}).waitFor()
  assert.equal((await saved.request({op:'list'})).signs.length,1)
  await page.context().close()

  assert.deepEqual(unexpected,[],'unexpected network or page errors')
  console.log(desktop+' bridge · My Signs made no network request in any mode.')
}finally{
  await browser.close()
  rmSync(dir,{recursive:true,force:true})
}
