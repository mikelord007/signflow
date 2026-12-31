// The real /try UI with a canvas-only camera and simulated RTC peer. All
// network requests are fulfilled locally or rejected, including API requests.
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {existsSync,mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {bundle} from '../scripts/bundle.mjs'

const origin='https://signflow.invalid'
const calls='https://api.sign-speak.com/v1/realtime/calls'
const js=Buffer.from(await bundle(true,origin))
const chrome='C:/Program Files/Google/Chrome/Application/chrome.exe'
mkdirSync('.work',{recursive:true})
process.env.TMP=process.env.TEMP=process.env.TMPDIR=resolve('.work')
const browser=await chromium.launch({headless:true,
  executablePath:process.env.CHROME_PATH||(existsSync(chrome)?chrome:undefined),
  args:['--disable-background-networking','--no-first-run']})
try {
  const p=await browser.newPage({serviceWorkers:'block'})
  p.setDefaultTimeout(4500)
  const errors=[], sessions=[], offers=[], removed=[], released=[]
  p.on('pageerror',err=>errors.push(err.message))
  await p.route('**/*',async route=>{
    const req=route.request(), url=req.url(), method=req.method()
    const headers={'access-control-allow-origin':origin,'access-control-expose-headers':'Location',
      'access-control-allow-headers':'Authorization, Content-Type','access-control-allow-methods':'POST, DELETE'}
    if(method==='OPTIONS')return route.fulfill({status:204,headers})
    if(url===origin+'/try')return route.fulfill({path:'dist/web/index.html'})
    if(url===origin+'/app.js')return route.fulfill({contentType:'text/javascript',body:js})
    for(const file of ['style.css','inter.woff2','icon32.png']){
      if(url===origin+'/'+file)return route.fulfill({path:'dist/web/'+file})
    }
    if(url===origin+'/api/session'&&method==='POST'){
      sessions.push([req.headers().authorization,req.postData()])
      return route.fulfill({json:{secret:'test-'+sessions.length,ice:[],lease:'lease-'+sessions.length}})
    }
    if(url===origin+'/api/session/release'&&method==='POST'){
      released.push(req.headers().authorization)
      return route.fulfill({status:204})
    }
    if(url===calls&&method==='POST'){
      offers.push([req.headers().authorization,req.postData()])
      return route.fulfill({status:201,contentType:'application/sdp',body:'mock-answer',
        headers:{...headers,Location:calls+'/take_'+offers.length}})
    }
    if(url.startsWith(calls+'/take_')&&method==='DELETE'){
      removed.push([url,req.headers().authorization])
      return route.fulfill({status:204,headers})
    }
    errors.push('Unrecognized request '+url)
    return route.abort()
  })
  await p.addInitScript(()=>{
    const f=window.fixture={denied:true,tracks:[],peers:[],constraints:[]}
    navigator.mediaDevices.getUserMedia=async options=>{
      f.constraints.push(options)
      if(f.denied)throw new DOMException('Mock denial','NotAllowedError')
      const canvas=document.createElement('canvas')
      canvas.width=640
      canvas.height=480
      const stream=canvas.captureStream(5)
      canvas.getContext('2d').fillRect(0,0,640,480)
      f.tracks.push(stream.getVideoTracks()[0])
      return stream
    }
    window.RTCPeerConnection=class {
      iceGatheringState='complete'
      sent=[]
      constructor(){ f.peers.push(this) }
      createDataChannel(name){
        if(name!=='sign-speak-events')throw Error('Wrong data channel')
        return this.channel={readyState:'open',
          send:(data)=>this.sent.push(JSON.parse(data).type),
          close:()=>{this.channel.readyState='closed'}}
      }
      addTransceiver(type){this.audioFirst=type==='audio'}
      addTrack(track){if(!this.audioFirst||track.kind!=='video')throw Error('Wrong track order')}
      async createOffer(){return {type:'offer',sdp:'mock-offer'}}
      async setLocalDescription(desc){this.localDescription=desc}
      async setRemoteDescription(desc){
        if(desc.sdp!=='mock-answer')throw Error('Unexpected answer')
        this.channel.onopen()
        this.emit({type:'session.waiting',queue_position:2})
      }
      emit(data){this.channel.onmessage({data:JSON.stringify(data)})}
      close(){this.closed=true}
    }
  })
  const button=name=>p.getByRole('button',{name,exact:true})
  const click=name=>button(name).click()
  const draft=p.getByLabel('Your draft')
  const status=text=>p.locator('.capture [role=status]').filter({hasText:text}).waitFor()
  const emit=(type,text)=>p.evaluate(data=>fixture.peers.at(-1).emit(data),{type,item_id:'utterance',text})
  const final=text=>emit('slr.transcript.done',text)
  async function start(name='Start signing'){
    await click(name)
    await status('Loading…')
    assert.doesNotMatch(await p.locator('.capture').innerText(),/queue/i)
    assert.ok(await button('Finish').isDisabled())
    await p.waitForFunction(()=>document.querySelector('video')?.srcObject?.active)
    await emit('session.admitted')
    await status('Signing')
  }
  async function finish(text){
    await click('Finish')
    await status('Camera off · finalizing')
    assert.equal(await p.evaluate(()=>fixture.tracks.at(-1).readyState),'ended')
    await final(text)
    await status('Translation ready')
  }
  await p.goto(origin+'/try')
  await click('Skip tour')
  await click('Live signing')
  assert.equal(await draft.inputValue(),'')
  await p.getByLabel('SignFlow access code').fill('test-access')
  await click('Start signing')
  await status('Camera access denied')
  assert.equal(sessions.length,0)
  assert.equal(await draft.inputValue(),'')
  await p.evaluate(()=>{fixture.denied=false})
  await draft.fill('Keep this draft')
  await click('Preview camera')
  await status('Local only · move')
  assert.equal(sessions.length,0)
  await click('Close preview')
  assert.equal(await p.evaluate(()=>fixture.tracks.at(-1).readyState),'ended')
  await click('Preview camera')
  await status('Local only · move')
  const opens=await p.evaluate(()=>fixture.constraints.length)
  await start()
  assert.equal(await p.evaluate(()=>fixture.constraints.length),opens)
  await emit('slr.transcript.delta','Unconfirmed')
  await p.getByText('Provisional · Unconfirmed').waitFor()
  await click('Cancel')
  await status('Canceled')
  await final('Late result')
  assert.equal(await draft.inputValue(),'Keep this draft')
  assert.equal(await p.evaluate(()=>fixture.tracks.at(-1).readyState),'ended')
  await p.getByRole('switch').click()
  await start()
  const raw='The second one works for me. Ask if we can meet online.'
  const prefix='Hi Maya, Thursday at 3 PM works for me. '
  const question='Could we meet online?'
  const replacement='Could you send a meeting link?'
  await finish(raw)
  assert.equal(await p.locator('.preview').textContent(),prefix+question)
  assert.ok((await p.locator('.transcript').textContent()).includes(raw))
  await click('Edit')
  await draft.evaluate((el,start)=>{el.focus();el.setSelectionRange(start,start)},prefix.length)
  await draft.press('Control+Shift+End')
  await click('Re-sign selection')
  await start('Sign replacement')
  await finish(replacement)
  await final('Duplicate result')
  assert.equal(await p.locator('del').textContent(),question)
  assert.equal(await p.locator('ins').textContent(),replacement)
  assert.equal(await p.locator('.preview').textContent(),prefix+replacement)
  await click('Undo')
  assert.equal(await p.locator('.preview').textContent(),prefix+question)
  await click('Redo')
  await click('Insert into Maya’s reply')
  assert.equal(await p.getByLabel('Reply to Maya').inputValue(),prefix+replacement)
  assert.ok(await button('Inserted').isDisabled())
  assert.ok(await p.evaluate(()=>fixture.tracks.every(t=>t.readyState==='ended')&&
    fixture.peers.every(pc=>pc.closed&&pc.channel.readyState==='closed')&&
    fixture.constraints.every(c=>c.audio===false&&c.video)))
  assert.deepEqual(await p.evaluate(()=>fixture.peers.map(pc=>pc.sent)),
    [['slr.start'],['slr.start','slr.stop'],['slr.start','slr.stop']])
  assert.deepEqual(sessions,[1,2,3].map(()=>['Bearer test-access',null]))
  assert.deepEqual(offers,[1,2,3].map(n=>['Bearer test-'+n,'mock-offer']))
  assert.deepEqual(removed,[1,2,3].map(n=>[calls+'/take_'+n,'Bearer test-'+n]))
  assert.deepEqual(released,[1,2,3].map(n=>'Bearer lease-'+n))
  // Editor-only countdown spends no session and opens no device if canceled.
  await click('Reset')
  await p.getByLabel('SignFlow access code').fill('test-access')
  await draft.fill('Keep my draft.')
  await click('Camera options')
  const countdown=p.getByLabel('3-second countdown')
  assert.equal(await countdown.isChecked(),false)
  await countdown.check()
  await p.getByLabel('Show final text only').check()
  const before=await p.evaluate(()=>fixture.constraints.length)
  await click('Start signing')
  await status('Camera off · Starting in 3')
  await click('Cancel countdown')
  await status('Camera off · Canceled')
  await p.waitForTimeout(3100)
  assert.equal(await p.evaluate(()=>fixture.constraints.length),before)
  assert.equal(sessions.length,3)
  assert.equal(await draft.inputValue(),'Keep my draft.')
  await click('Preview camera')
  await status('Local only · move')
  await click('Start signing')
  await status('Camera on · Local preview · Starting in')
  await click('Cancel countdown')
  await status('Camera off · Canceled')
  assert.equal(await p.evaluate(()=>fixture.tracks.at(-1).readyState),'ended')
  await start()
  await emit('slr.transcript.delta','First line.')
  assert.equal(await p.locator('.latest').count(),0)
  await click('Pause')
  await status('Camera off · finalizing · Pausing after this turn')
  assert.equal(await p.evaluate(()=>fixture.tracks.at(-1).readyState),'ended')
  assert.equal(await button('Resume').count(),0)
  await final('First line.')
  await button('Resume').waitFor()
  assert.match(await p.locator('.cameraState').innerText(),/Paused.*Resume starts a new turn/s)
  assert.equal(await draft.inputValue(),'First line.')
  await countdown.uncheck()
  await start('Resume')
  await click('Pause')
  await click('Cancel')
  await final('Ignore canceled turn.')
  assert.equal(await draft.inputValue(),'First line.')
  await start('Resume')
  await p.evaluate(()=>fixture.peers.at(-2).emit({type:'slr.transcript.done',item_id:'utterance',text:'Old turn.'}))
  await finish('Next line.')
  await final('Ignore duplicate.')
  assert.equal(await draft.inputValue(),'First line. Next line.')
  await click('Undo')
  assert.equal(await draft.inputValue(),'First line.')
  await click('Reset')
  await p.getByLabel('SignFlow access code').fill('test-access')
  await start()
  const prior='I can’t do Tuesday.'
  await emit('slr.transcript.delta',prior)
  await p.waitForTimeout(275)
  await emit('slr.transcript.delta',prior)
  await finish('I can do Tuesday.')
  await p.getByText('Check a translation change',{exact:true}).waitFor()
  assert(await button('Insert into Maya’s reply').isDisabled())
  await click('Use earlier')
  await click('Apply readings')
  assert.equal(await draft.inputValue(),prior)
  await click('Add a missing thought')
  await click('Re-sign')
  await start('Sign replacement')
  await finish('I might join on Thursday.')
  await click('Add to draft')
  assert.equal(await draft.inputValue(),prior+' I might join on Thursday.')
  await click('Support form')
  await p.getByLabel('SignFlow access code').fill('test-access')
  await start()
  await emit('slr.transcript.delta','Please email me. Do not call.')
  await p.waitForTimeout(275)
  await emit('slr.transcript.delta','Please email me. Do not call.')
  await finish('Please email me. Do call.')
  await p.getByText('Check a translation change',{exact:true}).waitFor()
  assert(await button('Fill selected fields').isDisabled())
  await click('Use earlier')
  await click('Apply readings')
  assert.match(await p.locator('#form-explanation').inputValue(),/Do not call/)
  // Normal dictation, signed selection requests and protected revisions all
  // use the editor. Never contact an assistant or pass the draft as context.
  await click('Email reply')
  await p.getByLabel('SignFlow access code').fill('test-access')
  await start()
  await finish('Make this warmer.')
  assert.equal(await draft.inputValue(),'Make this warmer.')
  const insert='Insert into Maya’s reply'
  const selectText=async value=>{
    await draft.evaluate((el,value)=>{
      el.focus()
      const a=el.value.indexOf(value)
      if(a<0)throw Error('Missing selection')
      el.setSelectionRange(a,a+value.length)
    },value)
    await draft.press('Shift')
    await button('Edit selection').waitFor()
  }
  const body='Hi. I might join. See you.'
  await draft.fill(body)
  await selectText('I might join.')
  await click('Edit selection')
  assert(await button(insert).isDisabled())
  await start()
  await finish('Make this warmer.')
  await final('Late action.')
  const preview=p.locator('#selection-preview')
  assert.equal(await preview.inputValue(),'I might join. Thanks so much!')
  assert.equal(await draft.inputValue(),body)
  await p.locator('.selectionEdit').getByRole('button',{name:'Apply',exact:true}).click()
  assert.equal(await draft.inputValue(),'Hi. I might join. Thanks so much! See you.')
  await click('Undo')
  assert.equal(await draft.inputValue(),body)
  await selectText('I might join.')
  await click('Edit selection')
  await p.getByLabel('Editing request').fill('Open my email')
  assert.equal(await preview.inputValue(),'I might join.')
  assert(await button('Apply').isDisabled())
  await preview.fill('I will join.')
  await p.locator('.selectionEdit').getByRole('button',{name:'Cancel',exact:true}).click()
  assert.equal(await draft.inputValue(),body)
  const badDate='Monday, March 2, 2027'
  await draft.fill(badDate)
  assert.equal(await p.locator('.draftGuard mark').innerText(),badDate)
  assert.match(await p.locator('.draftGuard').innerText(),/Tuesday/)
  assert(await button(insert).isDisabled())
  await click('Keep original date')
  assert(await button(insert).isEnabled())
  await draft.fill(badDate+' at noon.')
  assert(await button(insert).isDisabled())
  await click('Edit date')
  await p.waitForFunction(()=>document.querySelector('[aria-label="Your draft"]').selectionStart===0)
  await draft.fill('Tuesday, March 2, 2027')
  assert(await button(insert).isEnabled())
  await click('Undo')
  assert(await button(insert).isDisabled())
  await click('Reset')
  await p.getByRole('switch').click()
  await p.getByLabel('SignFlow access code').fill('test-access')
  await start()
  await finish(raw)
  await click('Edit')
  const changedTime=(prefix+question).replace('3 PM','4 PM')
  await draft.fill(changedTime)
  assert.match(await p.locator('.draftGuard').innerText(),/Thursday at 3 PM/)
  assert.match(await p.locator('.draftGuard').innerText(),/Thursday at 4 PM/)
  assert(await button(insert).isDisabled())
  await click('Keep original')
  assert.equal(await draft.inputValue(),prefix+question)
  await draft.fill(changedTime)
  await click('Unlock and apply')
  assert.equal(await draft.inputValue(),changedTime)
  await click('Undo')
  await click('Thursday at 3 PM')
  assert.match(await p.locator('.editor').innerText(),/Maya · 2\. Thursday at 3 PM/)
  await click('Edit')
  await start()
  await finish('A different full take.')
  assert.match(await p.locator('.draftGuard').innerText(),/A different full take/)
  assert.equal(await draft.inputValue(),prefix+question)
  await click('Keep original')
  await selectText('Thursday at 3 PM')
  await click('Re-sign selection')
  await start('Sign replacement')
  await finish('Friday at 4 PM')
  await final('Duplicate replacement')
  assert.equal(await draft.inputValue(),prefix+question)
  assert.match(await p.locator('.draftGuard').innerText(),/Friday at 4 PM/)
  assert(await button(insert).isDisabled())
  await click('Keep original')
  assert.equal(await draft.inputValue(),prefix+question)
  await selectText(question)
  await click('Edit selection')
  await preview.fill('I might bring 2 monitors and 3 cables.')
  await click('Apply')
  await click('Edit')
  await selectText('I might bring 2 monitors and 3 cables.')
  await click('Edit selection')
  await preview.fill('I will bring 3 monitors and 2 cables.')
  await click('Apply')
  assert.equal(await p.locator('.sourced').innerText(),'Thursday at 3 PM')
  assert.match(await p.locator('.editor').innerText(),/Review changes.*might.*will/)
  assert.match(await p.locator('.editor').innerText(),/Review changes.*2 monitors.*3 cables/)
  assert.equal(await p.getByLabel('Reply to Maya').inputValue(),'')
  await click('Edit')
  await selectText('I will bring 3 monitors and 2 cables.')
  await click('Edit selection')
  await click('Turn this into a checklist')
  assert.equal(await preview.inputValue(),'- [ ] I will bring 3 monitors and 2 cables.')
  await click('Reset')
  assert.equal(await draft.inputValue(),'')
  assert.equal(await button('Edit selection').count(),0)
  assert.equal(await preview.count(),0)
  await draft.fill('I might bring two monitors and 3 cables.')
  await draft.fill('I will bring 3 monitors and 2 cables.')
  assert.match(await p.locator('.editor').innerText(),/Review changes.*might.*2 monitors.*3 cables.*will/)
  assert.deepEqual(errors,[])
  console.log('Chrome '+browser.version()+': synthetic camera UI, denial, cancellation, late events, simulated final, range re-sign, signed selection, source locks, dates and teardown passed.')
}finally{
  await browser.close()
}
