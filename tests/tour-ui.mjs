// Fresh /try visits with a synthetic canvas track and a mocked RTC peer.
// All HTTP requests, including the provider's SDP endpoint, stay in Playwright.
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {existsSync,mkdirSync,readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {bundle} from '../scripts/bundle.mjs'

const origin='https://tour.invalid'
const calls='https://api.sign-speak.com/v1/realtime/calls'
const css=['style','review','form','phone','lessons','tour','desktop','windows'].map(name=>readFileSync('packages/ui/'+name+'.css','utf8')).join('\n')
let script=Buffer.from(await bundle(true,origin))
const chrome='C:/Program Files/Google/Chrome/Application/chrome.exe'
mkdirSync('.work',{recursive:true})
process.env.TMP=process.env.TEMP=process.env.TMPDIR=resolve('.work')
const browser=await chromium.launch({headless:true,
  executablePath:process.env.CHROME_PATH||(existsSync(chrome)?chrome:undefined),
  args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND','--disable-accelerated-2d-canvas','--disable-gpu']})
try{
  const p=await browser.newPage({serviceWorkers:'block',viewport:{width:320,height:650},reducedMotion:'reduce'})
  p.setDefaultTimeout(4500)
  const errors=[],deleted=[],released=[]
  let sessions=0
  p.on('pageerror',err=>errors.push(err.message))
  await p.route('**/*',route=>{
    const req=route.request(),url=req.url(),method=req.method()
    const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Expose-Headers':'Location',
      'Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Allow-Methods':'POST, DELETE'}
    if(method==='OPTIONS')return route.fulfill({status:204,headers})
    if(url===origin+'/'||url===origin+'/try')return route.fulfill({contentType:'text/html',body:
      '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link href="/style.css" rel="stylesheet"><div id="root"></div><script src="/app.js"></script>'})
    if(url===origin+'/style.css')return route.fulfill({contentType:'text/css',body:css})
    if(url===origin+'/app.js')return route.fulfill({contentType:'text/javascript',body:script})
    if(url===origin+'/inter.woff2')return route.fulfill({path:'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'})
    if(url===origin+'/api/session'&&method==='POST'){
      if(req.headers().authorization!=='Bearer tour-test'||req.postData())errors.push('Unexpected session payload')
      sessions++
      return route.fulfill({json:{secret:'test-'+sessions,ice:[],lease:'lease-'+sessions}})
    }
    if(url===calls&&method==='POST')return route.fulfill({status:201,headers:{...headers,Location:calls+'/tour_'+sessions},body:'mock-answer'})
    if(method==='DELETE'&&url.startsWith(calls+'/tour_')){
      deleted.push(url)
      return route.fulfill({status:200,headers,json:{deleted:true}})
    }
    if(url===origin+'/api/session/release'&&method==='POST'){
      released.push(req.headers().authorization)
      return route.fulfill({status:204})
    }
    errors.push('Unexpected request '+url)
    return route.abort()
  })
  await p.addInitScript(()=>{
    const f=window.fixture={tracks:[],peers:[]}
    navigator.mediaDevices.getUserMedia=async options=>{
      if(options.audio!==false||!options.video)throw Error('Expected video only')
      const canvas=document.createElement('canvas')
      const stream=canvas.captureStream(5)
      canvas.getContext('2d').fillRect(0,0,300,150)
      f.tracks.push(stream.getVideoTracks()[0])
      return stream
    }
    window.RTCPeerConnection=class {
      iceGatheringState='complete'
      sent=[]
      constructor(){f.peers.push(this)}
      createDataChannel(){
        return this.channel={readyState:'open',send:data=>this.sent.push(JSON.parse(data).type),
          close:()=>{this.channel.readyState='closed'}}
      }
      addTransceiver(){}
      addTrack(){return {replaceTrack:async()=>{}}}
      async createOffer(){return {type:'offer',sdp:'mock-offer'}}
      async setLocalDescription(desc){this.localDescription=desc}
      async setRemoteDescription(){
        this.channel.onopen()
        this.emit({type:'session.created',session:{status:'active'}})
      }
      emit(event){this.channel.onmessage({data:JSON.stringify(event)})}
      close(){this.closed=true}
    }
  })

  const tour=p.getByRole('dialog')
  const button=name=>tour.getByRole('button',{name,exact:true})
  const click=name=>button(name).click()
  const status=text=>tour.locator('.cameraState [role=status]').filter({hasText:text}).waitFor()
  const text=value=>tour.getByText(value,{exact:true}).waitFor()
  const emit=(type,value)=>p.evaluate(data=>fixture.peers.at(-1).emit(data),{type,item_id:'one',text:value})
  const reopen=()=>p.getByRole('button',{name:'Quick tour',exact:true}).click()
  const closed=()=>tour.waitFor({state:'detached'})
  const ready=()=>p.locator('#workspace').waitFor()
  const fit=async()=>{
    await p.evaluate(()=>document.fonts.ready)
    const problems=await tour.evaluate(el=>[el,el.querySelector('.tourBody'),el.querySelector('.tourFoot')].filter(node=>{
      const r=node.getBoundingClientRect()
      return r.left<-.5||r.right>innerWidth+.5||r.top<-.5||r.bottom>innerHeight+.5||node.scrollWidth>node.clientWidth+1
    }).map(node=>node.className))
    assert.deepEqual(problems,[],await tour.locator('h2').innerText())
  }
  const all=async()=>{
    await fit()
    await tour.locator('.tourFoot').getByRole('button',{name:'All tools'}).click()
  }
  const next=async()=>{await fit();await click('Continue')}
  async function start(){
    await tour.getByLabel('SignFlow access code').fill('tour-test')
    await click('Start signing')
    await status(/^Signing/)
    await fit()
  }
  async function cleanup(){
    await p.waitForFunction(()=>fixture.tracks.every(t=>t.readyState==='ended')&&
      fixture.peers.every(pc=>pc.closed&&pc.channel.readyState==='closed'))
  }

  await p.goto(origin+'/')
  await ready()
  assert.equal(await tour.count(),0,'landing page should stay open')
  await p.goto(origin+'/try')
  await tour.waitFor()
  await fit()
  assert.equal(await p.evaluate(()=>fixture.tracks.length),0)
  await click('Skip tour')
  await closed()
  assert.equal(await p.evaluate(()=>localStorage.getItem('signflow:tour:1')),'done')
  await p.reload()
  await ready()
  assert.equal(await tour.count(),0,'skip should persist')
  await reopen()
  await click('Let’s start')
  await click('Yes')
  assert.match(await tour.locator('.practiceSigns p').innerText(),/fist nods/)
  await click('Thank you')
  assert.match(await tour.locator('.practiceSigns p').innerText(),/fingertips/)
  await click('Hello')
  assert.equal(sessions,0)
  assert.equal(await tour.locator('.cameraState [role=status]').count(),0)
  await click('Preview camera')
  await status('Local only')
  assert.equal(sessions,0)
  await click('Skip step')
  await cleanup()
  await click('Back')
  await start()
  await click('Cancel')
  await status('Camera off · Canceled')
  await cleanup()
  await emit('slr.transcript.done','Canceled result')
  assert.equal(await tour.locator('.tourResult').count(),0)
  await start()
  await click('Skip tour')
  await closed()
  await cleanup()
  await emit('slr.transcript.done','Late result')
  assert.equal(await p.getByText('Late result',{exact:true}).count(),0)

  await reopen()
  await click('Let’s start')
  await start()
  const greeting='Hello from my practice take.'
  await emit('slr.transcript.delta','Hello')
  await text('Provisional · Hello')
  await click('Finish')
  await status('finalizing')
  await emit('slr.transcript.done',greeting)
  await text(greeting)
  await cleanup()
  await next()
  await click('Use invitation')
  await text('Thursday at 3 PM')
  assert.match(await tour.getByRole('status').innerText(),/Thursday at 3 PM works for me/)
  await next()
  await click('Use Maira')
  assert.match(await tour.getByRole('status').innerText(),/Thanks, Maira/)
  await next()
  await text('Practice translation')
  await click('Use earlier')
  assert.match(await tour.getByRole('status').innerText(),/I can’t do Tuesday/)
  await next()
  await click('Insert sample')
  assert.equal(await tour.getByLabel('Reply').inputValue(),'Thursday works for me.')
  assert.ok(await button('Inserted once').isDisabled())
  await next()
  await text(greeting)
  await fit()

  await click('Fill a support form')
  assert.ok(await button('Fill selected fields').isDisabled())
  await click('Pin order')
  await click('Fill selected fields')
  assert.match(await tour.getByRole('status').innerText(),/SF-1048/)
  await all()
  await click('Compare two tabs')
  await click('Pin A')
  await click('Pin B')
  assert.match(await tour.getByRole('status').innerText(),/Pine Mini · \$89.*Cove Pro · \$129/s)
  await all()
  await click('Try a preference')
  await click('Preview preference')
  await click('Include once')
  assert.match(await tour.getByRole('status').innerText(),/Please reply by email/)
  await all()
  await click('Add a missing thought')
  await click('Add a missing thought')
  await tour.getByLabel('Insert position').selectOption('1')
  await tour.getByLabel('Missing thought').fill('I can join.')
  await click('Preview')
  await click('Add to draft')
  await text('Thanks for inviting me. I can join. See you soon.')
  await click('Undo')
  await text('Thanks for inviting me. See you soon.')
  await all()
  await click('Read in ASL')
  await click('View in ASL')
  assert.ok(await button('Send selection to Sign-Speak').isDisabled())
  await all()
  await click('Use a phone camera')
  assert.ok(await button('Use phone camera').isDisabled())
  await all()
  await click('Open editor')
  await closed()
  await reopen()
  await p.keyboard.press('Escape')
  await closed()
  assert.equal(sessions,3)
  assert.deepEqual(deleted,[1,2,3].map(n=>calls+'/tour_'+n))
  assert.deepEqual(released,[1,2,3].map(n=>'Bearer lease-'+n))
  assert.deepEqual(await p.evaluate(()=>fixture.peers.map(pc=>pc.sent)),[['slr.start'],['slr.start'],['slr.start','slr.stop']])
  assert.ok(await p.evaluate(()=>!JSON.stringify(localStorage).includes('practice take')))

  await p.getByRole('button',{name:'Live signing',exact:true}).click()
  await reopen()
  await click('Let’s start')
  await start()
  await click('Finish')
  await status('finalizing')
  await emit('slr.transcript.done',greeting)
  await text(greeting)
  await cleanup()
  await next()
  for(let i=0;i<4;i++)await click('Skip step')
  await click('Use in editor')
  await closed()
  assert.equal(await p.getByLabel('Your draft').inputValue(),greeting)
  assert.equal(await p.getByLabel('Reply to Maya').inputValue(),'')
  await p.reload()
  await ready()
  assert.equal(await tour.count(),0,'completion should persist')
  assert.equal(await p.getByText(greeting,{exact:true}).count(),0)

  // Run the actual desktop entry with an isolated settings fixture. Practicing the
  // signing bar must not start a camera or request a real field insertion.
  const sessionsBeforeDesktop=sessions
  // A configured website origin must never enable hosted credential prompts
  // in a Windows panel, even if the app also ships a web build.
  script=Buffer.from(await bundle(false,origin))
  await p.addInitScript(()=>{
    const mode=location.hash.slice(1)||'shared'
    if(mode==='shared'||mode==='practice')localStorage.removeItem('signflow:tour:1')
    else localStorage.setItem('signflow:tour:1','done')
    window.diveStarts=[]
    window.showMascot=true
    let sounds=true,automatic=true,dismissSeconds=5,preview=true,autoFrame=true
    window.platform={name:'Windows',localLive:true,
      sounds:async value=>sounds=value??sounds,
      diveMascot:async value=>window.showMascot=value??window.showMascot,
      diveStart:async mode=>{window.diveStarts.push(mode);return true},diveKey:async()=>true,
      currentShortcut:async()=> 'Double Caps Lock',
      shortcut:async()=>true,autoSign:async value=>{
        if(value!==undefined)automatic=value
        return automatic
      },preview:async value=>{
        if(value!==undefined){
          if(typeof value!=='boolean')throw Error('Expected a boolean preview setting')
          preview=value
        }
        return preview
      },autoFrame:async value=>{
        if(value!==undefined){
          if(typeof value!=='boolean')throw Error('Expected a boolean framing setting')
          autoFrame=value
        }
        return autoFrame
      },dismissSeconds:async value=>{
        if(value!==undefined){
          if(typeof value!=='number')throw Error('Expected a numeric delay')
          dismissSeconds=value
        }
        return dismissSeconds
      }}
    let model='iris.5.view'
    window.modelWrites=[]
    window.platform.signingModel=async id=>{
      if(window.rejectModel)throw Error('private fixture response')
      if(id!==undefined){
        window.modelWrites.push(id)
        if(window.holdModel)await new Promise(done=>{window.continueModel=done})
        model=id
      }
      return model
    }
    if(mode!=='legacy')window.platform.effectiveModel=async()=>window.lastModel||''
    window.platform.localLive=['shared','configured','legacy'].includes(mode)
    window.setupCalls=[]
    window.platform.liveSetup=async input=>{
      if(input===undefined)return mode
      if(![null,'shared','legacy'].includes(input))throw Error('Unexpected setup data')
      setupCalls.push(input)
      if(window.rejectSetup)throw Error('private fixture response')
      return 'saved'
    }
    window.platform.restart=async()=>{setupCalls.push('restart')}
    window.desktopCalls=[]
    window.statusChecks=0
    window.fetch=async (url,options={})=>{
      if(url==='app://signflow/api/local/status'){
        statusChecks++
        const remaining=mode==='legacy'?4:null
        const expires=location.hash==='#shared'?Date.now()+86400000:Number.MAX_SAFE_INTEGER
        return Response.json({remaining,expires})
      }
      const calls='https://api.sign-speak.com/v1/realtime/calls'
      const token=new Headers(options.headers).get('authorization')
      if(url==='app://signflow/api/session'&&options.method==='POST'&&token==='Bearer local'){
        desktopCalls.push('start')
        if(window.failure)return Response.json({error:window.failure},{status:503})
        return Response.json({secret:'synthetic',ice:[],lease:'fixture'})
      }
      if(url===calls&&options.method==='POST'&&token==='Bearer synthetic'){
        desktopCalls.push('call')
        return new Response('mock-answer',{status:201,headers:{Location:calls+'/desktop'}})
      }
      if(url===calls+'/desktop'&&options.method==='DELETE'||
          url==='app://signflow/api/session/release'&&options.method==='POST'){
        desktopCalls.push(options.method==='DELETE'?'delete':'release')
        return new Response(null,{status:204})
      }
      desktopCalls.push('unexpected')
      throw Error('Unexpected request')
    }
  })
  await p.reload()
  await text('Sign in ASL.')
  await fit()
  const noCredentials=async()=>{
    assert.equal(await p.locator('input[type=password]').count(),0)
    assert.doesNotMatch(await p.locator('body').innerText(),/API key|spending cap|sign with code|credit|one hour|check your account/i)
  }
  await noCredentials()
  assert.match(await tour.innerText(),/No sign-in or access code needed.*camera video to Sign-Speak.*microphone stays off/s)
  await click('Let’s start')
  await text('Meet Nova')
  await text('Ctrl + Alt + Space')
  await fit()
  assert.equal(await p.evaluate(()=>fixture.tracks.length),0)
  assert.deepEqual(await p.evaluate(()=>[desktopCalls,diveStarts]),[[],[]])
  await p.screenshot({path:'.work/nova-tour.png'})
  await click('Continue')
  await fit()
  const preview=await button('Preview camera').boundingBox()
  assert(preview&&preview.width>=120&&preview.height<64)
  await click('Start signing')
  await tour.getByRole('group',{name:'Camera privacy'}).waitFor()
  assert.equal(await p.evaluate(()=>fixture.tracks.length),0)
  assert.deepEqual(await p.evaluate(()=>desktopCalls),[])
  await noCredentials()
  await click('Cancel')
  for(let i=0;i<4;i++)await click('Skip step')
  await fit()
  await text('Caps Lock')
  await text('Ctrl + Shift + Space')
  assert.match(await tour.innerText(),/shortcut starts your camera immediately/)
  const pill=tour.getByRole('group',{name:'Practice signing bar'})
  const bounds=await pill.boundingBox()
  assert(bounds&&bounds.width===160&&bounds.height===40)
  await button('Cancel sample').press('Enter')
  await text('Canceled. Your reply is empty.')
  assert.equal(await tour.getByLabel('Reply').inputValue(),'')
  await click('Try again')
  await button('Insert sample').press('Space')
  await text('Inserted once. Nothing sent.')
  assert.equal(await tour.getByLabel('Reply').inputValue(),'Thursday works for me.')
  assert.equal(await p.evaluate(()=>fixture.tracks.length),0)
  await next()
  await click('Open editor')
  await closed()
  assert.deepEqual(await p.locator('.panelHeader .tabs button').allTextContents(),['Dictation','Flow Dive'])
  const openDive=p.getByRole('button',{name:'Flow Dive',exact:true})
  const dive=p.getByRole('region',{name:'Flow Dive'})
  const dictation=p.getByRole('button',{name:'Dictation',exact:true})
  const originalDraft=p.getByLabel('Your draft',{exact:true})
  await originalDraft.fill('Keep me while exploring Flow Dive.')
  for(const width of [320,460,1426]){
    await p.setViewportSize({width,height:650})
    await openDive.click()
    await dive.getByText('Ctrl + Alt + Space',{exact:true}).waitFor()
    assert.equal(await p.locator('dialog[open]').count(),0)
    assert.equal(await openDive.getAttribute('aria-pressed'),'true')
    assert.equal(await dictation.getAttribute('aria-pressed'),'false')
    assert(!await originalDraft.isVisible())
    assert(await dive.evaluate(node=>node.scrollWidth<=node.clientWidth+1))
    await p.screenshot({path:'.work/dive-'+width+'.png'})
    await dictation.click()
    assert.equal(await originalDraft.inputValue(),'Keep me while exploring Flow Dive.')
  }
  await originalDraft.fill('')
  await openDive.click()
  await dive.getByRole('button',{name:'Sign a command'}).click()
  await dive.getByRole('button',{name:'Search',exact:true}).click()
  for(const value of ['google','maps','gmail','youtube']){
    await dive.getByRole('combobox',{name:'Search in'}).selectOption(value)
    await dive.getByRole('button',{name:'Sign a search'}).click()
  }
  await dictation.click()
  assert.deepEqual(await p.evaluate(()=>window.diveStarts),['command','google','maps','gmail','youtube'])
  assert.deepEqual(await p.evaluate(()=>desktopCalls),[])
  await p.setViewportSize({width:320,height:650})
  const settings=p.getByRole('button',{name:'Settings & privacy'})
  await settings.click()
  await tour.getByText(/SignFlow connects automatically/).waitFor()
  await noCredentials()
  assert.doesNotMatch(await tour.innerText(),/sessions remaining|session limit|usage limit/)
  const category=name=>tour.getByRole('tab',{name,exact:true}).click()
  await category('Flow Dive')
  const mascot=tour.getByRole('checkbox',{name:'Show Nova on the desktop'})
  await mascot.uncheck()
  assert.equal(await p.evaluate(()=>window.showMascot),false)
  await mascot.check()
  assert.equal(await p.evaluate(()=>window.showMascot),true)
  await category('Camera')
  const model=tour.getByRole('combobox',{name:'Signing model',exact:true})
  const modelStatus=tour.locator('#modelStatus')
  assert.equal(await model.inputValue(),'iris.5.view')
  assert.deepEqual(await model.locator('option').evaluateAll(options=>options.map(o=>o.value)),
    ['iris.5.glimpse','iris.5.glance','iris.5.view','iris.5.gaze'])
  assert.match(await tour.innerText(),/next session in the editor or signing bar/)
  assert.equal(await modelStatus.textContent(),'')
  assert.deepEqual(await p.evaluate(()=>window.modelWrites),[])
  // An in-flight write must not drop a keyboard change or move focus.
  await p.evaluate(()=>{window.holdModel=true})
  await model.press('Home')
  await tour.getByText('Saving…',{exact:true}).waitFor()
  assert.equal(await model.inputValue(),'iris.5.glimpse')
  await p.keyboard.press('ArrowDown')
  assert.equal(await model.inputValue(),'iris.5.glance')
  await p.evaluate(()=>{window.holdModel=false;window.continueModel()})
  await modelStatus.waitFor({state:'hidden'})
  assert.deepEqual(await p.evaluate(()=>window.modelWrites),['iris.5.glimpse','iris.5.glance'])
  assert.equal(await p.evaluate(()=>window.platform.signingModel()),'iris.5.glance')
  await p.evaluate(()=>{window.rejectModel=true})
  await model.selectOption('iris.5.gaze')
  await tour.getByText(/Couldn’t save this model/).waitFor()
  assert.equal(await model.inputValue(),'iris.5.glance')
  assert.doesNotMatch(await tour.innerText(),/private fixture response/)
  await p.evaluate(()=>{window.rejectModel=false;window.lastModel='iris.5.glance'})
  await model.selectOption('iris.5.gaze')
  assert.equal(await p.evaluate(()=>window.platform.signingModel()),'iris.5.gaze')
  await category('Shortcuts')
  const option=p.getByRole('checkbox',{name:'Start the camera with the shortcut'})
  assert(await option.isChecked())
  assert.match(await tour.innerText(),/Alt \+ Shift \+ Z/)
  await option.uncheck()
  await category('Display & sound')
  const showPreview=p.getByRole('checkbox',{name:'Show camera preview',exact:true})
  assert(await showPreview.isChecked())
  assert.equal(await tour.locator('details').count(),0)
  await showPreview.uncheck()
  assert.equal(await p.evaluate(()=>window.platform.preview()),false)
  const frame=p.getByRole('checkbox',{name:'Keep face and hands in frame',exact:true})
  assert(await frame.isChecked())
  assert.equal(await tour.getByRole('tabpanel').count(),1)
  await frame.uncheck()
  assert.equal(await p.evaluate(()=>window.platform.autoFrame()),false)
  const delay=p.getByRole('combobox',{name:'Hide messages after'})
  assert.equal(await delay.inputValue(),'5')
  assert.deepEqual(await delay.locator('option').allTextContents(),
    ['Never','3 seconds','5 seconds','10 seconds','15 seconds','30 seconds','60 seconds'])
  await tour.getByRole('checkbox',{name:'Play Flowbar sounds'}).uncheck()
  assert.equal(await p.evaluate(()=>window.platform.sounds()),false)
  assert.ok(await tour.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
  await delay.selectOption('0')
  assert.equal(await p.evaluate(()=>window.platform.dismissSeconds()),0)
  await category('Privacy')
  assert.match(await p.getByRole('dialog').innerText(),/camera video to Sign-Speak.*training.*microphone stays off/)
  await p.getByRole('button',{name:'Close settings'}).click()
  await settings.click()
  await category('Shortcuts')
  assert.equal(await option.isChecked(),false)
  await category('Camera')
  assert.equal(await model.inputValue(),'iris.5.gaze')
  await tour.getByText('Last session used Glance.').waitFor()
  await model.selectOption('iris.5.glance')
  await modelStatus.waitFor({state:'hidden'})
  assert.equal(await modelStatus.textContent(),'')
  await model.selectOption('iris.5.view')
  assert.equal(await p.evaluate(()=>window.platform.signingModel()),'iris.5.view')
  await category('Display & sound')
  assert.equal(await showPreview.isChecked(),false)
  await showPreview.check()
  assert.equal(await p.evaluate(()=>window.platform.preview()),true)
  assert.equal(await frame.isChecked(),false)
  await frame.check()
  assert.equal(await p.evaluate(()=>window.platform.autoFrame()),true)
  assert.equal(await delay.inputValue(),'0')
  await delay.selectOption('30')
  assert.equal(await p.evaluate(()=>window.platform.dismissSeconds()),30)
  await category('Shortcuts')
  await option.check()
  await category('Privacy')
  await p.getByRole('button',{name:/Disable camera shortcuts/}).click()
  await category('Shortcuts')
  assert.equal(await option.isChecked(),false)
  assert.equal(await p.evaluate(()=>fixture.tracks.length),0)
  await click('Close settings')
  await closed()

  await p.evaluate(()=>{window.rejectModel=true})
  await settings.click()
  await tour.getByText(/Couldn’t load your signing model/).waitFor()
  assert.equal(await model.count(),0)
  assert.doesNotMatch(await tour.innerText(),/private fixture response/)
  await click('Close settings')
  await closed()
  await p.evaluate(()=>{window.rejectModel=false})

  // No session request before consent. The editor receives only an ephemeral
  // credential through the local bridge. Server errors do not send people to
  // a sign-in form or tell them they need to purchase credits.
  const startSigning=p.getByRole('button',{name:'Start signing',exact:true})
  const editorStatus=pattern=>p.locator('.cameraState [role=status]').filter({hasText:pattern}).waitFor()
  await startSigning.click()
  await p.getByRole('group',{name:'Camera privacy'}).waitFor()
  await noCredentials()
  assert.deepEqual(await p.evaluate(()=>desktopCalls),[])
  await p.getByRole('button',{name:'Continue',exact:true}).click()
  await editorStatus(/^Signing/)
  assert.deepEqual(await p.evaluate(()=>desktopCalls),['start','call'])
  await p.getByRole('button',{name:'Cancel',exact:true}).click()
  assert.deepEqual((await p.evaluate(()=>desktopCalls)).sort(),['call','delete','release','start'])
  for(const [failure,pattern] of [
    ['provider',/couldn’t connect/],['access',/couldn’t connect/],
    ['quota_exceeded',/service has reached/],['insufficient_credits',/service has reached/],['budget',/service has reached/]
  ]){
    await p.evaluate(code=>{window.failure=code},failure)
    await startSigning.click()
    await editorStatus(pattern)
    await noCredentials()
  }
  // A failed continuation can return a completed first turn with a notice.
  await p.evaluate(()=>{window.failure=''})
  await startSigning.click()
  await editorStatus(/^Signing/)
  await emit('slr.transcript.delta','Thursday works.')
  await p.getByRole('button',{name:'Finish',exact:true}).click()
  await emit('slr.stopped','')
  await p.getByRole('button',{name:'Continue signing'}).click()
  await editorStatus(/second turn/)
  await emit('slr.transcript.done','Thursday works.')
  await p.evaluate(()=>fixture.peers.at(-1).emit({type:'session.error',error:{code:'access'}}))
  await editorStatus(/couldn’t connect.*completed translation is still here/)
  assert.equal(await p.getByLabel('Your draft').inputValue(),'Thursday works.')
  assert.doesNotMatch(await p.locator('.cameraState').innerText(),/access code/i)
  assert.equal(await p.evaluate(()=>fixture.tracks.every(track=>track.readyState==='ended')),true)

  const profile=async mode=>{
    await p.evaluate(value=>{location.hash=value},mode)
    await p.reload()
    await ready()
  }
  const entered=()=>p.evaluate(()=>window.setupCalls)
  const openLive=p.getByRole('button',{name:'Live signing settings',exact:true})
  await profile('practice')
  await text('Sign in ASL.')
  assert.equal(await p.locator('.setupPrompt').count(),0)
  await click('Skip tour')
  await closed()
  assert.equal(await p.locator('.quickHint').count(),0)
  assert.equal(await startSigning.count(),0)
  await openLive.click()
  await tour.getByText(/installation is offline/).waitFor()
  await noCredentials()
  assert.equal(await button('Re-enable live signing').count(),0)
  assert.equal(await button('Disable live signing').count(),0)
  assert.deepEqual(await entered(),[])

  await p.clock.install()
  for(const mode of ['shared','configured','unavailable','legacy','shared-disabled','legacy-disabled']){
    await profile(mode)
    if(mode==='shared'){
      await click('Skip tour')
      await closed()
      const before=await p.evaluate(()=>statusChecks)
      await p.clock.fastForward(86400500)
      await p.waitForFunction(n=>statusChecks>n,before)
      assert(await startSigning.isEnabled())
      assert.deepEqual(await p.evaluate(()=>desktopCalls),[])
    }
    const disabled=mode.endsWith('-disabled')
    await p.getByLabel('Your draft').fill('Keep this draft.')
    if(disabled)await openLive.click()
    else await settings.click()
    if(mode==='legacy'){
      await tour.getByText(/4 live sessions remaining/).waitFor()
      assert.equal(await model.inputValue(),'iris.5.view')
      assert.equal(await modelStatus.textContent(),'')
    }
    await noCredentials()
    if(disabled){
      if(mode==='shared-disabled'){
        await p.evaluate(()=>{window.rejectSetup=true})
        await click('Re-enable live signing')
        await tour.getByRole('alert').waitFor()
        assert.doesNotMatch(await tour.innerText(),/private fixture response/)
        await p.evaluate(()=>{window.rejectSetup=false;setupCalls.length=0})
      }
      await click('Re-enable live signing')
    }else{
      await click('Disable live signing')
      assert.deepEqual(await entered(),[])
      if(mode==='configured')assert.match(await tour.innerText(),/removes any connection saved/)
      await click('Confirm disable')
    }
    await button('Restart SignFlow').waitFor()
    assert.deepEqual(await entered(),[disabled?mode.split('-')[0]:null])
    await click('Close settings')
    await closed()
    assert.equal(await p.getByLabel('Your draft').inputValue(),'Keep this draft.')
    assert.equal(await startSigning.count(),0)
    await p.getByRole('button',{name:'Review changes'}).click()
    await click('Restart SignFlow')
    assert.equal((await entered()).at(-1),'restart')
    assert.equal(await p.evaluate(()=>fixture.tracks.length),0)
    assert.deepEqual(await p.evaluate(()=>desktopCalls),[])
  }
  assert.equal(sessions,sessionsBeforeDesktop)
  assert.deepEqual(errors,[])
  console.log('Chrome '+browser.version()+': first-visit tour, skip/reopen, all lessons, synthetic camera, cleanup, narrow layout and Windows practice bar and automatic Windows signing passed.')
}finally{await browser.close()}
