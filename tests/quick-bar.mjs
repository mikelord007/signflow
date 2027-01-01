// Offline Windows bar renderer checks. Only this temporary bundle substitutes
// the recognition client. The camera is a canvas, and the field is an array.
import {aslSample} from './asl-sample.mjs'
import divePlanner from '../apps/desktop/dive.cjs'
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

function install({live,handsFree,name,actionKeys,scope,dive,typed,holdPlanAt,holdRun,runResult,preview,autoFrame,savePreview=true,holdFrames,dismissSeconds,park=true,holdPending,holdCopy,panel,waiting,sounds=false,label,autoStart,localLive,remaining,accepted,holdInsert,holdStatus,holdAdmission,rejectStart,denied,aslSample,holdTarget,holdFinish,rejectFinish,unavailable,recovered=true,holdRecover}){
  if(panel)window.platform={localLive}
  window.focusedField=label
  let captured=''
  const calls=window.calls={plans:[],runs:[],framing:[],lookups:[],fields:[],preview:[],parks:0,checks:0,starts:0,stops:0,cues:[],insert:[],recover:[],pending:[],copy:[],close:0,editor:0,unexpected:[]}
  Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{
    calls.copy.push(text)
    if(holdCopy)await new Promise(resolve=>{window.finishCopy=resolve})
  }}})
  Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>{calls.unexpected.push('camera');throw Error()}}})
  window.fetch=async(url,init)=>{
    if(String(url)!=='app://signflow/api/local/status'||init?.method!=='POST'){
      calls.unexpected.push('network')
      throw Error()
    }
    if(holdStatus)await new Promise(done=>{window.resume=done})
    calls.checks++
    const failure=window.statusFailures?.shift()
    if(failure==='expired')return Response.json({remaining,expires:Date.now()-1})
    if(failure==='down')return Response.json({error:'private error'},{status:503})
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
  const planSizes=new Map()
  window.quickBar={
    name,localLive,sounds:async()=>sounds,ready:async()=>({live,handsFree,followUps:handsFree,actionKeys,scope,dive,typed,label:holdTarget?'':label,autoStart,dismissSeconds,preview,autoFrame}),resize:window.fit,
    onConfirmClick:callback=>{window.confirmButton=callback;return ()=>{delete window.confirmButton}},
    novaWatch:async()=>true,
    novaFollow:async value=>{
      if(value===null){calls.listening=true;return 'listening'}
      calls.latest=value
      return value.includes('YouTube')?'append':value.includes('cancel')?'stop':'replace'
    },
    divePlan:async value=>{
      const seq=calls.plans.push(value)
      const action=value==='Hi'?{message:'Hello!'}:value==='Find the Bluetooth switch'?{labels:['Start computer control'],computer:true,visual:true,review:false}:await window.planForDive(value)
      if(seq===holdPlanAt)await new Promise(done=>{window.releasePlan=done})
      if(!action||action.message)return action
      const id='plan-'+seq
      planSizes.set(id,action.labels.length)
      return {id,...action}
    },
    diveRun:async id=>{
      calls.runs.push(id)
      if(!planSizes.has(id))throw Error('Unknown plan')
      if(holdRun)await new Promise(done=>{window.releaseRun=done})
      return runResult??{count:planSizes.get(id)}
    },
    source:async()=>({scope,pins:[],original:{quote:'Tuesday at 10 AM or Thursday at 3 PM',source:'Maya'},
      changed:{quote:'Friday at 11 AM or Saturday at 2 PM',source:'Maya'}}),
    onContextBlur:f=>{window.blurSource=f;return ()=>{}},
    resolve:async input=>{
      calls.model=input
      if(window.delayModel)await new Promise(r=>{window.releaseModel=r})
      return {decision:'resolved',intent:'refer',candidates:[
        {id:'a',source:'s1',quote:'Tuesday at 10 AM',occurrence:0},
        {id:'b',source:'s1',quote:'Thursday at 3 PM',occurrence:0}],
        fragments:[{replace:'the second one',ids:['b']}]}
    },
    preview:async action=>{calls.preview.push(action);return savePreview},
    dismiss:async()=>{calls.parks++;return park},
    retake:async()=>true,
    destination:async when=>{
      const field=captured=window.focusedField
      calls.lookups.push([when??'open',field,calls.stops])
      if(when==='finish'){
        if(rejectFinish)throw Error('field unavailable')
        if(holdFinish)await new Promise(done=>{window.resolveFinish=done})
      }else if(holdTarget)await new Promise(done=>{window.detect=done})
      return field
    },
    pending:async enabled=>{
      calls.pending.push(enabled)
      if(holdPending)await new Promise(resolve=>{window.allowPending=resolve})
      return enabled&&!unavailable
    },
    onDestination:callback=>{window.retarget=callback;return ()=>{window.retarget=null}},
    recover:async value=>{
      calls.recover.push(value)
      if(holdRecover)await new Promise(done=>{window.allowRecover=done})
      return recovered
    },
    insert:async text=>{
      calls.fields.push(captured)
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
    async start(origin,code,preview,parallelSession,frame){
      calls.framing.push(frame)
      if(origin!=='app://signflow'||code!=='local'||preview||(!parallelSession&&!handsFree))calls.unexpected.push('configuration')
      calls.starts++
      if(denied)return this.hooks.failed('Camera access denied. Check camera permissions.')
      if(rejectStart){
        this.stream=document.createElement('canvas').captureStream(10)
        this.hooks.preview(this.stream)
        throw Error('private fixture details')
      }
      if(aslSample&&!holdFrames){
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
      window.startFrames=()=>{holdFrames=false}
      this.timer=setInterval(()=>{
        if(holdFrames)return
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
    stop(){calls.stops++;if(!this.hooks.followUps)this.release();this.hooks.status(this.hooks.followUps?'Camera on · finalizing':'Camera off · finalizing')}
    cancel(){this.release()}
    final(text){if(!this.hooks.followUps)this.release();this.hooks.final(text,'sample')}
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
  if(options.dive)await page.exposeFunction('planForDive',text=>{
    // Only substitute the model response. Keep the shipping validator.
    const responses=new Map([
      ['Go to Chrome, open Gmail.',{kind:'open',destinations:['Gmail'],browser:'Chrome'}],
      ['Find coffee shops on Google Maps',{kind:'search',engine:'maps',query:'coffee shops',browser:''}],
      ['Open Notepad and Calculator',{kind:'open',destinations:['Notepad','Calculator'],browser:''}],
      ['What can I do?',{kind:'answer',message:'Try asking for a drawing.'}],
      ['Choose settings',{kind:'click',control:'Settings',style:'circle'}]
    ])
    const response=options.dive==='command'?responses.get(text):{kind:'search',engine:options.dive,query:text,browser:''}
    const action=divePlanner.plan(response,options.dive,text)
    return action?.steps?{labels:action.steps.map(step=>step.label),review:action.review,click:response?.kind==='click',confirmKey:true}:action
  })
  if(options.clock){
    const time=Date.now()
    await page.clock.install({time})
    await page.clock.pauseAt(time+10000)
  }else if(options.waiting)await page.clock.install()
  await page.setContent('<!doctype html><div id="root"></div>')
  await page.addStyleTag({content:css})
  await page.evaluate(install,{aslSample,label:'Sample - text field',autoStart:true,localLive:true,remaining:null,accepted:true,preview:'off',...options})
  if(options.statusFailures)await page.evaluate(values=>{window.statusFailures=values},options.statusFailures)
  await page.addScriptTag({content:code})
}
const button=name=>page.getByRole('button',{name,exact:true})
const click=name=>button(name).click()
const calls=()=>page.evaluate(()=>window.calls)
const translation=()=>page.getByRole('textbox',{name:'Translation'})
const finish='Finish and insert into the active text box'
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
  await appearance('rgb(36, 36, 86)')
  assert(await button(finish).isDisabled())
  assert(!await page.locator('.quickHand').isVisible())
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
  assert(await page.locator('.quickHand').isVisible())
  assert.deepEqual(await page.locator('.quickPill').boundingBox(),{x:2,y:2,width:160,height:40})
  for(const name of ['Cancel',finish]){
    const r=await button(name).boundingBox()
    assert(r&&r.width>=32&&r.height>=32&&r.x>=0&&r.y>=0&&r.x+r.width<=164&&r.y+r.height<=44)
  }
}
async function reviewPrompt(options={}){
  await open({clock:true,label:'',...options})
  await page.getByText('Sign now').waitFor()
  await page.evaluate(()=>window.repeat())
  await final()
  await button('Copy text').waitFor()
}
async function border(progress,host='.quickDetail'){
  const line=page.locator('.quickCountdown rect')
  if(progress===null){assert.equal(await line.count(),0);return}
  const [offset,correct]=await line.evaluate((rect,host)=>{
    const style=getComputedStyle(rect)
    const box=rect.getBoundingClientRect(),card=rect.closest(host)?.getBoundingClientRect()
    return [parseFloat(style.strokeDashoffset),card&&rect.pathLength.baseVal===1&&
      rect.parentElement.getAttribute('aria-hidden')==='true'&&style.pointerEvents==='none'&&
      style.stroke==='rgb(255, 255, 255)'&&rect.rx.baseVal.value>12&&
      Math.abs(card.width-box.width-4)<1&&Math.abs(card.height-box.height-4)<1]
  },host)
  assert(correct)
  assert(Math.abs(offset-progress)<.01,offset+' vs '+progress)
}
async function idle(ms,parks=0,closed=0){
  await page.clock.fastForward(ms)
  const log=await calls()
  assert.equal(log.parks,parks)
  assert.equal(log.close,closed)
}
async function diveChecks(){
  const command='Go to Chrome, open Gmail.'
  const finishDive='Finish signing a Flow Dive command'
  const instruction=()=>page.getByRole('textbox',{name:'Flow Dive instruction'})
  const receive=value=>page.evaluate(text=>camera.final(text),value)
  const typeRequest=async(value,options={})=>{
    await open({dive:'command',typed:true,...options})
    await button('Send').waitFor()
    assert(await button('Send').isDisabled())
    assert(await instruction().evaluate(el=>el===document.activeElement))
    await page.keyboard.press('Enter')
    await page.keyboard.insertText(value)
    const log=await calls()
    assert.equal(log.starts+log.checks,0)
    for(const key of ['plans','runs','lookups','insert','unexpected'])assert.deepEqual(log[key],[])
  }
  await typeRequest(command,{holdPlanAt:1})
  await page.keyboard.press('Enter')
  await page.getByText('Thinking…').waitFor()
  await page.waitForFunction(()=>!!window.releasePlan)
  await page.keyboard.press('Enter')
  await page.evaluate(()=>window.releasePlan())
  await page.getByText('Open Gmail in Chrome').waitFor()
  assert.deepEqual((await calls()).plans,[command])
  assert.deepEqual((await calls()).runs,['plan-1'])
  assert.equal((await calls()).starts,0)

  const typedQuery='Find coffee shops on Google Maps'
  await typeRequest(typedQuery)
  await click('Send')
  await button('Run').waitFor()
  await instruction().press('Enter')
  assert.deepEqual((await calls()).runs,[])
  assert.deepEqual((await calls()).plans,[typedQuery])
  await click('Run')
  await page.locator('.diveReceipt').waitFor()
  assert.deepEqual((await calls()).runs,['plan-1'])

  await typeRequest('Choose settings')
  await page.keyboard.press('Escape')
  await page.waitForFunction(()=>calls.close===1)
  assert.deepEqual((await calls()).plans,[])

  const start=async(options={})=>{
    await open({dive:'command',...options})
    await page.locator('.quickBar[data-dive][data-phase=signing]').waitFor()
    assert(await button(finishDive).isEnabled())
    assert.equal((await calls()).lookups.length,0)
  }
  const check=async(plans,runs=[])=>{
    const log=await calls()
    assert.deepEqual(log.plans,plans)
    assert.deepEqual(log.runs,runs)
    for(const key of ['insert','fields','pending','recover','copy','unexpected'])assert.deepEqual(log[key],[],key)
    assert.equal(log.parks,0)
    await cameraOff()
  }

  await start({handsFree:true,runResult:{count:0,next:{id:'pending',review:true,computer:true,visual:true,
    labels:['Send the message to Sam'],goal:'Message Sam'}}})
  await click('Finish with Nova')
  await receive('Find the Bluetooth switch')
  await button('Confirm').waitFor()
  await page.getByText('Send the message to Sam',{exact:true}).waitFor()
  assert.deepEqual((await calls()).runs,['plan-1'])
  await button('Cancel').last().click()
  await cameraOff()
  assert.deepEqual((await calls()).runs,['plan-1'])

  await start({preview:'always',scale:2,holdRun:true,handsFree:true})
  await page.waitForFunction(()=>innerHeight===202)
  assert(await page.locator('.quickState .pip').isVisible())
  const box=await page.locator('.quickPreview').boundingBox()
  const face=await button('Finish with Nova').boundingBox()
  assert(box.y+box.height<=face.y&&Math.abs(box.x+box.width/2-face.x-face.width/2)<2)
  await page.screenshot({path:'.work/nova-active.png',omitBackground:true})
  await click('Finish with Nova')
  await receive('Find the Bluetooth switch')
  await page.waitForFunction(()=>calls.starts===1&&!!window.releaseRun)
  assert.equal(await button('Share & start').count(),0)
  await page.evaluate(()=>camera.hooks.delta('Actually show me something different','new'))
  await page.waitForFunction(()=>calls.listening)
  assert.equal((await calls()).latest,undefined)
  await page.locator('.quickBar[data-phase=inserting]').waitFor()
  await receive('Find coffee shops on Google Maps')
  await button('Run').waitFor()
  await page.evaluate(()=>releaseRun())
  assert.equal(await page.locator('.diveReceipt').count(),0)
  await button('Run').waitFor()
  assert.deepEqual((await calls()).plans,['Find the Bluetooth switch','Find coffee shops on Google Maps'])
  assert.deepEqual((await calls()).runs,['plan-1'])
  await cameraOff()

  // A queued follow-up keeps the active task and camera running for
  // another instruction. A later cancellation can still end it.
  await start({holdRun:true,clock:true,handsFree:true})
  await page.evaluate(()=>camera.hooks.delta('Find the Bluetooth switch','first'))
  await page.clock.fastForward(1799)
  assert.equal((await calls()).stops,0)
  await page.clock.fastForward(1)
  assert.equal((await calls()).stops,1)
  await receive('Find the Bluetooth switch')
  await page.waitForFunction(()=>calls.starts===1&&!!window.releaseRun)
  await page.evaluate(()=>camera.hooks.delta('After this','new'))
  await page.waitForFunction(()=>calls.listening)
  await receive('After this open YouTube in Chrome')
  await page.getByText('Camera on · Queued',{exact:true}).waitFor()
  assert.deepEqual((await calls()).runs,['plan-1'])
  await page.clock.fastForward(50000)
  assert.equal((await calls()).starts,1)
  await page.locator('.quickBar[data-phase=inserting]').waitFor()
  await page.evaluate(()=>camera.hooks.delta('Actually','new'))
  await page.clock.fastForward(1500)
  await page.evaluate(()=>camera.hooks.delta('Wait, cancel','new'))
  await page.clock.fastForward(1500)
  assert.equal((await calls()).stops,1)
  await page.clock.fastForward(300)
  assert.equal((await calls()).stops,2)
  await receive('Wait, wait, cancel.')
  await page.evaluate(()=>releaseRun())
  await page.getByText('Stopped.').waitFor()
  await check(['Find the Bluetooth switch'],['plan-1'])

  // A live session keeps the camera and the conversation on screen. It
  // answers, works and goes back to listening in the same bar.
  await start({handsFree:true,live:true,preview:'always'})
  await page.locator('.quickBar.novaLive .novaCamera video').waitFor()
  const header=page.locator('.novaLive .quickHead')
  await header.locator('.novaGrip').waitFor()
  assert.equal(await header.evaluate(el=>getComputedStyle(el).webkitAppRegion),'drag')
  assert(await header.locator('button').evaluateAll(buttons=>buttons.every(el=>getComputedStyle(el).webkitAppRegion==='no-drag')))
  await click('Finish with Nova')
  await receive('Hi')
  await page.locator('.novaTurns li[data-who=nova]',{hasText:'Hello!'}).waitFor()
  await page.locator('.quickBar.novaLive[data-phase=signing]').waitFor()
  assert(await page.locator('.novaCamera video').isVisible())
  await page.evaluate(()=>camera.hooks.delta('Find the','new'))
  await page.locator('.novaCaption',{hasText:'Find the'}).waitFor()
  await receive('Find the Bluetooth switch')
  await page.locator('.novaTurns li[data-who=nova]',{hasText:'Done: Start computer control.'}).waitFor()
  await page.locator('.quickBar.novaLive[data-phase=signing]').waitFor()
  assert.equal(await page.locator('.novaCaption').count(),0)
  await receive('Hi')
  await page.waitForFunction(()=>calls.plans.length===3)
  assert.deepEqual((await calls()).plans,['Hi','Find the Bluetooth switch','Hi'])
  assert.deepEqual((await calls()).runs,['plan-2'])
  assert.equal((await calls()).latest,undefined)
  assert.equal(await page.evaluate(()=>camera.stream.active),true)
  assert.equal((await calls()).starts,1)
  await page.screenshot({path:'.work/nova-live.png',omitBackground:true})
  await page.keyboard.press('Escape')
  await cameraOff()

  // Signing while Nova works still redirects the task, and the bar stays.
  await start({handsFree:true,live:true,holdRun:true})
  await click('Finish with Nova')
  await receive('Find the Bluetooth switch')
  await page.waitForFunction(()=>calls.starts===1&&!!window.releaseRun)
  await page.locator('.quickBar.novaLive[data-phase=inserting]').waitFor()
  await receive('Wait, cancel that')
  await page.locator('.novaTurns li[data-who=nova]',{hasText:'Stopped.'}).waitFor()
  await page.locator('.quickBar.novaLive[data-phase=signing]').waitFor()
  assert.equal((await calls()).latest,'Wait, cancel that')
  assert.equal(await page.evaluate(()=>camera.stream.active),true)
  await page.keyboard.press('Escape')
  await cameraOff()

  async function omission(label){
    await page.evaluate(()=>{
      camera.hooks.delta('Meet me at the blue door after','sample')
      camera.hooks.delta('Meet me at the blue door after lunch','sample')
    })
    if(label)await click(label) // An early provider stop always requires review.
    await receive('Meet me after lunch.')
    await page.getByText('Possible missing detail').waitFor()
    await page.evaluate(()=>{window.retarget();window.repeat()})
    assert.equal(await page.locator('mark').innerText(),'blue door')
    await check([])
  }
  await open({name:'macOS'})
  await compact()
  await omission()
  await click('Use earlier')
  await click('Insert text')
  assert.deepEqual((await calls()).insert,['Meet me at the blue door after lunch'])
  await start()
  await omission(finishDive)
  await click('Keep final')
  assert.equal(await instruction().inputValue(),'Meet me after lunch.')
  await check([])
  await open({name:'macOS'})
  await compact()
  await omission()
  await click('Re-sign')
  await page.locator('.quickBar[data-phase=signing]').waitFor()
  await click(finish)
  await receive('Meet me after lunch.')
  await button('Insert text').waitFor()
  assert.deepEqual((await calls()).insert,[])
  await click('Insert text')
  assert.deepEqual((await calls()).insert,['Meet me after lunch.'])

  // Instructions signed during ordinary dictation are still ordinary text.
  await open()
  await compact()
  await click(finish)
  await receive(command)
  await page.waitForFunction(()=>calls.close===1)
  assert.deepEqual((await calls()).insert,[command])
  assert.deepEqual((await calls()).plans,[])
  assert.deepEqual((await calls()).runs,[])

  // Only an explicit Finish authorizes a final. Ignore partial transcripts,
  // repeated shortcuts, duplicate finals and cancellation during planning.
  await start({holdRun:true})
  await page.evaluate(text=>camera.hooks.delta(text,'sample'),command)
  assert.deepEqual((await calls()).plans,[])
  await page.evaluate(()=>{window.repeat();window.repeat()})
  await receive(command)
  await page.getByText('Working…').waitFor()
  await page.evaluate(()=>{window.repeat();camera.final('Open Notepad')})
  assert.equal((await calls()).stops,1)
  await check([command],['plan-1'])
  await page.evaluate(()=>window.releaseRun())
  await page.getByText('Open Gmail in Chrome').waitFor()
  await page.evaluate(()=>window.repeat())
  assert.equal((await calls()).close,1)
  await check([command],['plan-1'])

  await start()
  await receive(command)
  await page.getByText(/No command ran/).waitFor()
  await check([])

  await start()
  await page.evaluate(text=>{camera.hooks.delta(text,'sample');window.dismiss();camera.final(text)},command)
  await page.waitForFunction(()=>calls.close===1)
  await check([])

  await start({holdPlanAt:1})
  await click(finishDive)
  await receive(command)
  await page.waitForFunction(()=>!!window.releasePlan)
  await page.evaluate(()=>{window.dismiss();window.releasePlan();camera.final('Open Notepad')})
  await page.waitForFunction(()=>calls.close===1)
  await check([command])

  // An incomplete provider result and a search both require review. A stale
  // destination shortcut must never turn a command into typed text.
  await start()
  await click(finishDive)
  await page.evaluate(text=>camera.hooks.final(text,'sample',undefined,undefined,'Missing words.'),command)
  await button('Run').waitFor()
  await page.evaluate(()=>{window.retarget();window.repeat()})
  await check([command])
  await page.keyboard.press('Escape')
  await page.waitForFunction(()=>calls.close===1)
  await check([command])

  const query='Find coffee shops on Google Maps'
  await start({clock:true,dismissSeconds:5})
  await page.evaluate(()=>window.repeat())
  await receive(query)
  await button('Run').waitFor()
  await idle(6000)
  await check([query])
  await button('Run').evaluate(b=>b.click())
  await page.locator('.diveReceipt').waitFor()
  await border(0)
  await idle(4999)
  await idle(1,0,1)
  await check([query],['plan-1'])

  await start({dive:'youtube',holdPlanAt:2})
  await page.getByText('YouTube',{exact:true}).waitFor()
  await click(finishDive)
  await receive(command)
  await button('Run').waitFor()
  assert.equal(await instruction().inputValue(),command)
  assert.equal(await page.locator('.diveReview li').innerText(),'Search YouTube for “'+command+'”')
  assert.equal(await button('Copy text').count(),0)
  await border(null)
  await check([command])
  await instruction().fill('old search')
  assert.equal(await button('Run').count(),0)
  await click('Check command')
  await page.waitForFunction(()=>!!window.releasePlan)
  await instruction().fill('beginner ASL')
  await click('Check command')
  await button('Run').waitFor()
  await page.evaluate(()=>window.releasePlan())
  assert.equal(await page.locator('.diveReview li').innerText(),'Search YouTube for “beginner ASL”')
  await button('Run').evaluate(b=>{b.click();b.click()})
  await page.locator('.diveReceipt').waitFor()
  await check([command,'old search','beginner ASL'],['plan-3'])

  await start()
  await click(finishDive)
  await receive('Choose settings')
  await button('Run').waitFor()
  assert.equal(await page.locator('.diveReview li').innerText(),'Click Settings')
  await check(['Choose settings'])
  await page.keyboard.press('Escape')
  await page.waitForFunction(()=>calls.close===1)
  await check(['Choose settings'])

  await start({actionKeys:{confirm:'Ctrl+Alt+H'}})
  await click(finishDive)
  await receive('Choose settings')
  await button('Run').waitFor()
  await page.getByText('Choose Run or press Ctrl + Alt + H.').waitFor()
  assert.equal(await instruction().count(),0)
  await page.waitForFunction(()=>!!window.confirmButton)
  await page.evaluate(()=>{window.confirmButton();window.confirmButton()})
  await page.locator('.diveReceipt').waitFor()
  await check(['Choose settings'],['plan-1'])

  await start({clock:true,dismissSeconds:5})
  await click(finishDive)
  await receive('What can I do?')
  await page.getByText('Try asking for a drawing.').waitFor()
  assert.equal(await button('Run').count(),0)
  await check(['What can I do?'])
  await idle(5000,0,1)

  // An unknown instruction stays editable. A corrected command needs a
  // separate Run, and a partially completed run lists only actual handoffs.
  await start({runResult:{count:1,error:'Calculator wasn’t found.'}})
  await click(finishDive)
  await receive('Do not open Gmail')
  await button('Check command').waitFor()
  await check(['Do not open Gmail'])
  await instruction().fill('Open Notepad and Calculator')
  await click('Check command')
  await button('Run').waitFor()
  assert.deepEqual(await page.locator('.diveReview li').allInnerTexts(),['Open Notepad','Open Calculator'])
  await check(['Do not open Gmail','Open Notepad and Calculator'])
  await click('Run')
  await page.getByText('Calculator wasn’t found.').waitFor()
  assert.deepEqual(await page.locator('.diveReceipt span').allInnerTexts(),['Open Notepad'])
  await check(['Do not open Gmail','Open Notepad and Calculator'],['plan-2'])
}
async function contextChecks(){
  const raw='I can do the second one. Could we meet online?'
  async function complete(value){
    await click('Finish and review with context')
    await page.evaluate(s=>camera.final(s),value)
    await translation().waitFor()
  }
  await open({scope:'window'})
  await complete(raw)
  await page.getByText('Message changed.',{exact:false}).waitFor()
  assert.equal((await calls()).model,undefined)
  assert.deepEqual((await calls()).insert,[])
  assert.equal(await button('Insert text').count(),0)
  await click('Use new options')
  assert.match(await page.getByLabel('Excerpt to share').inputValue(),/Friday/)
  await click('Keep original')
  await click('Approve & resolve')
  await page.locator('mark').waitFor()
  assert.equal(await page.locator('mark').textContent(),'Thursday at 3 PM')
  assert.deepEqual((await calls()).model,{text:raw,sources:[{id:'s1',group:1,quote:'Tuesday at 10 AM or Thursday at 3 PM'}]})
  await page.locator('summary').filter({hasText:'Source'}).click()
  await page.getByText('Maya · Tuesday',{exact:false}).waitFor()
  const before='I can do Thursday at 3 PM. Could we meet online?'
  assert.equal(await translation().inputValue(),before)
  const resign='Re-sign last sentence or selection'
  await click(resign)
  await complete('Could you send me the meeting link?')
  assert.equal(await translation().inputValue(),'I can do Thursday at 3 PM. Could you send me the meeting link?')
  await click('Undo')
  assert.equal(await translation().inputValue(),before)
  await click(resign)
  await complete('Could you send me the meeting link?')
  await click('Insert text')
  assert.deepEqual((await calls()).insert,['I can do Thursday at 3 PM. Could you send me the meeting link?'])
  await open({scope:'window'})
  await complete(raw)
  await page.evaluate(()=>{window.delayModel=true})
  await click('Approve & resolve')
  await translation().fill('An edited reply.')
  await page.evaluate(()=>{releaseModel();blurSource()})
  await click('Use original')
  assert.equal(await translation().inputValue(),raw)
  assert.equal(await button('Insert text').count(),0)
  assert.deepEqual((await calls()).insert,[])
  assert.deepEqual(errors,[])
  console.log('Screen context · changed source, explicit sharing, correction, Undo, one insert and stale cancellation passed.')
}
try{
  await contextChecks()
  await diveChecks()
  console.log('Flow Dive renderer verified command isolation, cancellation, review, edits, stale plans and one handoff.')
  const hidePreview='Hide camera preview'
  // Missing preference has the same behavior as explicitly enabled.
  // Neither receiving a video frame nor finishing a take changes it.
  await open({preview:undefined,holdFrames:true,holdAdmission:true})
  await button(hidePreview).waitFor()
  await page.waitForFunction(()=>innerHeight===170)
  assert.deepEqual((await calls()).framing,[true])
  assert.deepEqual((await calls()).preview,[])
  await page.evaluate(()=>window.startFrames())
  await page.waitForFunction(()=>document.querySelector('.quickPreview video').readyState>=2)
  assert(await button(finish).isDisabled())
  await page.evaluate(()=>camera.hooks.status('Signing'))
  await page.getByText('Sign now').waitFor()
  assert.deepEqual((await calls()).preview,[])
  assert.equal(await page.locator('.quickPreview p,.quickPreviewNote').count(),0)
  assert.deepEqual(await page.locator('.quickPreview').boundingBox(),{x:2,y:2,width:160,height:120})
  assert.deepEqual(await page.locator('.quickPill').boundingBox(),{x:2,y:128,width:160,height:40})
  assert.equal(await button(hidePreview).innerText(),'Hide preview')
  assert(await page.evaluate(()=>{
    const el=window.original=document.querySelector('.quickPreview video')
    const style=getComputedStyle(el)
    const radius=getComputedStyle(document.querySelector('.quickPill')).borderRadius
    const corners=[[3,3],[160,3],[3,120],[160,120]]
    return el.srcObject===camera.stream&&el.muted&&el.videoWidth>0&&
      new DOMMatrix(style.transform).a===-1&&style.borderRadius===radius&&radius==='20px'&&
      style.clipPath.includes('round 20px')&&getComputedStyle(el.parentElement).borderRadius===radius&&
      corners.every(([x,y])=>!document.elementFromPoint(x,y)?.closest('.quickPreview'))
  }))
  await border(null)
  await page.clock.install()
  await click(hidePreview)
  await page.getByText('Preview hidden. Turn it back on in Settings.').waitFor()
  await page.waitForFunction(()=>innerHeight===86)
  assert.deepEqual(await page.locator('.quickPill').boundingBox(),{x:2,y:44,width:160,height:40})
  await page.clock.fastForward(5100)
  await compact()
  assert.deepEqual((await calls()).preview,['hide'])
  assert(await page.evaluate(()=>document.querySelector('video')===original&&camera.stream.active&&original.srcObject===camera.stream))
  assert.equal((await calls()).stops,0)
  await click(finish)
  await cameraOff()

  for(const hide of [true,false]){
    await open({preview:'always',autoFrame:false,scale:1.5,dismissSeconds:0})
    await button(hidePreview).waitFor()
    assert.deepEqual((await calls()).framing,[false])
    await page.waitForFunction(()=>innerHeight===170)
    assert.deepEqual(await page.locator('.quickPreview').boundingBox(),{x:2,y:2,width:160,height:120})
    assert.equal(await page.locator('.quickPreview p,.quickPreviewNote').count(),0)
    if(hide){
      await page.clock.install()
      await click(hidePreview)
      await page.waitForFunction(()=>innerHeight===86)
      await page.clock.fastForward(6000)
      assert(await page.locator('.quickPreviewNote').isVisible())
      await border(null)
    }else{
      await page.evaluate(()=>window.repeat())
      await page.waitForFunction(()=>innerHeight===44)
    }
    assert.equal(await button(hidePreview).count(),0)
    assert.deepEqual((await calls()).preview,hide?['hide']:[])
    assert.equal(await page.evaluate(()=>camera.stream.active),hide)
    await click('Cancel')
    await cameraOff()
  }
  await open({preview:'off',autoFrame:true})
  await compact()
  assert.deepEqual((await calls()).framing,[true])
  assert.equal(await page.locator('.quickPreview,.quickPreviewNote').count(),0)
  assert.deepEqual((await calls()).preview,[])
  await click('Cancel')

  await open({preview:'always',savePreview:false})
  await click(hidePreview)
  await page.getByText('Preview hidden for now. Check Settings.').waitFor()
  assert.equal(await button(hidePreview).count(),0)
  assert.deepEqual((await calls()).preview,['hide'])
  await click('Cancel')
  await cameraOff()

  await open({preview:'always',denied:true})
  await button('Open editor').waitFor()
  assert.deepEqual((await calls()).preview,[])
  assert.equal(await button(hidePreview).count(),0)

  // Only the visual close can lag. Capture must end in the event handler.
  await open({motion:true,clock:true,preview:'always',dismissSeconds:3})
  await button(hidePreview).waitFor()
  const animations=await page.evaluate(()=>{
    const preview=document.querySelector('.quickPreview')
    const appear=getComputedStyle(preview).animationName
    preview.querySelector('button').click()
    const collapsing=preview.getAnimations().some(a=>a.effect.getKeyframes().some(f=>f.clipPath?.includes('36px')))
    return [appear,collapsing,camera.stream.active]
  })
  assert.deepEqual(animations,['previewIn',true,true])
  await idle(140)
  await page.locator('.quickPreviewNote').waitFor()
  await border(0,'.quickPreviewNote')
  await idle(1500)
  await border(.5,'.quickPreviewNote')
  await idle(1500)
  await border(1,'.quickPreviewNote')
  assert(await page.locator('.quickPreviewNote').isVisible())
  await idle(139)
  assert.equal(await page.locator('.quickPreviewNote').count(),1)
  await idle(1)
  await page.locator('.quickPreviewNote').waitFor({state:'detached'})
  await page.evaluate(()=>{document.querySelector('.quickCancel').click();window.repeat()})
  await cameraOff()
  await idle(139)
  await idle(1,0,1)

  const copyDraft=()=>button('Copy text').evaluate(b=>b.click())
  const unsaved=()=>page.getByText(/Your draft stays here/).waitFor()
  await reviewPrompt({motion:true,dismissSeconds:3})
  await unsaved()
  await copyDraft()
  await page.getByText(/up to 2 minutes/).waitFor()
  await border(0)
  await idle(750)
  await border(.25)
  await idle(2250)
  await border(1)
  await idle(139)
  await idle(1,1)

  // Automatic dismissal is for idle information, never an active take.
  for(const dismissSeconds of [undefined,10,0]){
    await open({clock:true,denied:true,dismissSeconds})
    await button('Open editor').waitFor()
    if(dismissSeconds===0){await border(null);await idle(120000)}
    else{
      // Reduced motion changes only on whole-second boundaries.
      await idle(999)
      await border(0)
      await idle(1)
      await border(1/(dismissSeconds??5))
      await idle((dismissSeconds??5)*1000-1001)
      await idle(1,0,1)
    }
  }

  // Finishing without a destination leaves the only copy on screen,
  // including after the old five-second prompt and two-minute expiry.
  await open({clock:true,label:''})
  await page.getByText('Sign now').waitFor()
  const check=await button(finish).boundingBox()
  await page.mouse.click(check.x+check.width/2,check.y+check.height/2)
  await final()
  await unsaved()
  await border(null)
  await idle(130000)
  assert.equal(await translation().inputValue(),text)
  assert.deepEqual((await calls()).copy,[])
  await page.evaluate(()=>window.retarget())
  assert.deepEqual((await calls()).recover,[text])

  // Explicit Copy leaves the shortcut available after the prompt hides.
  await reviewPrompt({holdPending:true})
  await page.getByText('Preparing shortcut…').waitFor()
  await copyDraft()
  await button('Copied').waitFor()
  await border(null)
  await idle(6000)
  await page.evaluate(()=>window.allowPending())
  await page.getByText(/up to 2 minutes/).waitFor()
  await idle(4999)
  await idle(1,1)
  assert.deepEqual((await calls()).copy,[text])
  assert.deepEqual((await calls()).pending,[true])
  await page.evaluate(()=>window.retarget())
  assert.deepEqual((await calls()).recover,[text])
  await idle(5000,1,1)

  await reviewPrompt({dismissSeconds:3,holdCopy:true})
  await unsaved()
  await copyDraft()
  await idle(4000)
  await border(null)
  await translation().fill('New text during Copy.')
  await page.evaluate(()=>window.finishCopy())
  await page.waitForFunction(()=>!document.querySelector('.quickActions button').disabled)
  await translation().blur()
  await idle(6000)
  await border(null)
  assert.equal(await translation().inputValue(),'New text during Copy.')
  await copyDraft()
  await page.evaluate(()=>window.finishCopy())
  await button('Copied').waitFor()
  await page.mouse.move(0,0)
  await page.mouse.move(70,25)
  await idle(4000)
  await border(0)
  await page.mouse.move(0,0)
  await idle(2000)
  await border(2/3)
  await translation().focus()
  await idle(4000)
  await border(0)
  await translation().fill('Edited reply.')
  await translation().blur()
  await idle(4000)
  await border(null)
  await copyDraft()
  await page.evaluate(()=>window.finishCopy())
  await button('Copied').waitFor()
  await border(0)
  await idle(2999)
  await idle(1,1)
  await page.evaluate(()=>window.retarget())
  assert.deepEqual((await calls()).recover,['Edited reply.'])

  await reviewPrompt({park:false})
  await unsaved()
  await copyDraft()
  await page.getByText(/up to 2 minutes/).waitFor()
  await idle(5000,1)
  await page.getByText(/up to 2 minutes/).waitFor({state:'detached'})
  await idle(10000,1)
  assert.equal(await translation().inputValue(),text)
  assert(await button('Copied').isEnabled())

  for(const options of [{dismissSeconds:0},{unavailable:true},{label:'Sample - text field',accepted:false}]){
    await reviewPrompt(options)
    await idle(61000)
    await border(null)
    assert.equal(await translation().inputValue(),text)
    assert.equal(await page.getByText(/up to 2 minutes/).count(),0)
  }

  await reviewPrompt({holdRecover:true,recovered:false})
  await unsaved()
  await idle(4000)
  await page.evaluate(()=>window.retarget())
  await idle(6000)
  await page.evaluate(()=>window.allowRecover())
  await page.getByText(/avoid inserting twice/).waitFor()
  await border(null)
  await idle(6000)
  assert.equal(await translation().inputValue(),text)

  await open({clock:true,holdAdmission:true,label:''})
  await page.getByText('Camera…').waitFor()
  await idle(6000)
  await page.evaluate(()=>camera.hooks.status('Signing'))
  await page.getByText('Sign now').waitFor()
  await idle(6000)
  await page.evaluate(()=>window.repeat())
  await page.getByText('Translating…').waitFor()
  await idle(6000)
  await page.evaluate(()=>camera.hooks.final('Early text','sample',undefined,undefined,'Check for missing words.'))
  await page.getByText('Check for missing words.').waitFor()
  await border(null)
  await idle(6000)

  // A slow broker must leave a visible, cancelable first frame. A late
  // response must never request the camera after the shortcut was canceled.
  await open({holdStatus:true})
  await page.waitForFunction(()=>window.resume&&innerWidth===164)
  await page.getByText('Loading…').waitFor()
  assert(await button(finish).isDisabled())
  await appearance('rgb(67, 70, 94)')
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
    assert(await page.locator('.prepareCamera').isVisible())
    const label=await state.boundingBox()
    assert(label&&Math.abs(label.x+label.width/2-82)<1&&Math.abs(label.y+label.height/2-22)<1)
    assert.equal(await page.locator('.quickHand').isVisible(),false)
    assert(await button(finish).isDisabled())
    const box=await page.locator('.quickState').boundingBox()
    assert(box&&box.width<=88&&box.height<=32)
  }
  assert.equal((await calls()).stops,0)
  await appearance('rgb(67, 70, 94)')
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
  assert.equal(await page.locator('.quickHand .lucide-hand').count(),1)
  await page.waitForFunction(()=>parseFloat(getComputedStyle(document.querySelector('.quickMarks')).opacity)>0,
    null,{polling:50,timeout:10000})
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

  await reviewPrompt({actionKeys:{recover:'Ctrl+Shift+P'}})
  await page.getByText('Ctrl + Shift + P',{exact:true}).waitFor()

  // No initial destination: start immediately and arm a fresh user gesture
  // only after the translation is visible. A repeat must not discard edits.
  await open({label:''})
  await page.getByText('Sign now').waitFor()
  assert.equal((await calls()).starts,1)
  assert.deepEqual((await calls()).pending,[])
  await click(finish)
  await final()
  await button('Copy text').waitFor()
  await page.getByText('Alt + Shift + Z',{exact:true}).waitFor()
  assert.equal(await page.locator('.quickTarget').innerText(),
    'No active window for paste. Click a text box, then press Alt + Shift + Z to insert your text.')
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
  await click(finish)
  await final()
  await page.getByText(/Alt \+ Shift \+ Z is unavailable/).waitFor()
  await click('Copy text')
  assert.deepEqual((await calls()).copy,[text])
  assert.deepEqual((await calls()).recover,[])

  await open({label:'',recovered:false})
  await click(finish)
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
  await click(finish)
  await final()
  await page.getByText('Alt + Shift + Z',{exact:true}).waitFor()
  await page.evaluate(()=>window.retarget())
  await page.getByText('Pasting…').waitFor()
  await click('Cancel')
  await page.evaluate(()=>window.allowRecover())
  assert.equal((await calls()).close,1)

  // Use the field active on the gesture, even if it was selected after
  // opening, switched away and back, or changed again during translation.
  const first='First tab - text field',second='Second tab - text field'
  for(const [initial,atFinish,trigger] of [[first,first,'repeat'],[first,second,'click'],['',second,'repeat']]){
    await open({label:initial})
    await compact()
    assert.equal(await page.getByRole('status').getAttribute('aria-label'),'Sign now. Select a text box before finishing.')
    await page.evaluate(field=>{window.focusedField=field},second)
    await page.evaluate(field=>{window.focusedField=field},atFinish)
    if(trigger==='repeat')await page.evaluate(()=>{window.repeat();window.repeat()})
    else await click(finish)
    await page.evaluate(()=>{window.focusedField='Third tab - text field'})
    await final()
    await page.waitForFunction(()=>calls.close===1)
    assert.deepEqual((await calls()).lookups,[['open',initial,0],['finish',atFinish,0]])
    assert.deepEqual((await calls()).fields,[atFinish])
  }

  // A late opening lookup cannot revive a lost field, change a review
  // prompt or make a failed finish lookup eligible for auto-insertion.
  for(const [atFinish,rejectFinish] of [['',false],[second,true],[second,false]]){
    await open({label:first,holdTarget:true,rejectFinish})
    await compact()
    await page.evaluate(field=>{window.focusedField=field;window.repeat()},atFinish)
    if(atFinish&&!rejectFinish)await page.evaluate(()=>camera.hooks.final('Early text','sample',undefined,undefined,'Check for missing words.'))
    else await final()
    await page.getByText('Alt + Shift + Z',{exact:true}).waitFor()
    await page.evaluate(()=>window.detect())
    await page.evaluate(()=>new Promise(requestAnimationFrame))
    assert.deepEqual((await calls()).insert,[])
    const prompt=await page.locator('.quickTarget').innerText()
    assert(!prompt.includes(first))
    if(atFinish&&!rejectFinish){
      assert(prompt.includes(second))
      await click('Insert text')
      assert.deepEqual((await calls()).fields,[second])
    }else{
      assert.match(prompt,/No active window for paste/)
      assert.doesNotMatch(prompt,/you forgot/i)
      assert.equal(await button('Insert text').count(),0)
      await click('Cancel')
    }
  }

  for(const cancel of [true,false]){
    await open({holdFinish:true})
    await compact()
    await click(finish)
    await final()
    assert.deepEqual((await calls()).insert,[])
    if(cancel)await click('Cancel')
    await page.evaluate(()=>window.resolveFinish())
    await page.waitForFunction(()=>calls.close===1)
    assert.deepEqual((await calls()).insert,cancel?[]:[text])
  }

  await open()
  await compact()
  await final()
  await button('Insert text').waitFor()
  assert.deepEqual((await calls()).lookups,[['open','Sample - text field',0]])
  assert.deepEqual((await calls()).insert,[])
  await translation().fill('Friday works.')
  await click('Insert text')
  assert.deepEqual((await calls()).insert,['Friday works.'])

  for(const [first,last] of [
    ['I can’t come Friday.','I can come Friday.'],
    ['Tuesday works.','Tuesday works. Actually, Thursday works.'],
    ['Hello','Please meet me outside after lunch. '.repeat(3).trim()]
  ]){
    await open()
    await compact()
    await page.evaluate(first=>camera.hooks.delta(first,'sample'),first)
    await page.waitForTimeout(700)
    await click(finish)
    await page.evaluate(last=>camera.final(last),last)
    await page.waitForFunction(()=>calls.close===1)
    assert.deepEqual((await calls()).insert,[last])
  }
  await open({name:'macOS'})
  await compact()
  await click(finish)
  await page.evaluate(()=>camera.final('Tuesday works. Actually, Thursday works.'))
  await page.waitForFunction(()=>calls.close===1)
  assert.deepEqual((await calls()).insert,['Tuesday works. Actually, Thursday works.'])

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
  // On wake the free status check can be stale. Recover before starting
  // video, stop after one recheck and never blame the user's internet.
  await open({statusFailures:['expired']})
  await compact()
  assert.equal((await calls()).checks,2)
  await click('Cancel')
  await open({statusFailures:['down','down']})
  await button('Open editor').waitFor()
  assert.equal((await calls()).checks,2)
  assert.equal((await calls()).starts,0)
  assert.doesNotMatch(await page.innerText('body'),/connection|internet|private|quit/i)
  await open({panel:true,clock:true,statusFailures:['expired']})
  await button('Check again').waitFor()
  assert(await button('Start signing').isDisabled())
  await page.clock.fastForward(1000)
  await page.locator('.capture button.primary:enabled').waitFor()
  assert.equal((await calls()).checks,2)
  assert.equal((await calls()).starts,0)
  for(const event of ['online','pageshow','visibilitychange','manual']){
    await open({panel:true,clock:true,statusFailures:['down','down','down','down']})
    await button('Check again').waitFor()
    for(const ms of [1000,4000,15000,30000])await page.clock.fastForward(ms)
    assert.equal((await calls()).checks,4)
    assert(await button('Start signing').isDisabled())
    if(event==='manual')await button('Check again').evaluate(button=>button.click())
    else await page.evaluate(name=>(name==='visibilitychange'?document:window).dispatchEvent(new Event(name)),event)
    await page.locator('.capture button.primary:enabled').waitFor()
    assert.equal((await calls()).checks,5)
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
  console.log('Quick bar automatic start, provider queue, admission, repeat to finish, opt-out, scaled controls, camera errors, cancellation, one insert, finish-time destination, late results, Copy and offline guards passed.')
}finally{await browser.close()}
