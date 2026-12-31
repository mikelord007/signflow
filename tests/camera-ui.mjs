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
  args:['--mute-audio','--disable-background-networking','--no-first-run']})
try {
  const p=await browser.newPage({serviceWorkers:'block'})
  p.setDefaultTimeout(4500)
  const resolutions=[]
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
    if(url===origin+'/api/context'&&method==='POST'){
      resolutions.push(req.postDataJSON())
      assert.equal(req.headers().authorization,'Bearer test-access')
      return route.fulfill({json:{decision:'resolved',intent:'refer',candidates:[
        {id:'first',source:'s1',quote:'Tuesday at 10 AM',occurrence:0},
        {id:'second',source:'s1',quote:'Thursday at 3 PM',occurrence:0}
      ],fragments:[{replace:'The second one',ids:['second']}]}})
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
    const f=window.fixture={denied:true,tracks:[],peers:[],constraints:[],inserts:[],submits:0}
    document.addEventListener('submit',e=>{e.preventDefault();f.submits++},true)
    const insert=HTMLTextAreaElement.prototype.setRangeText
    HTMLTextAreaElement.prototype.setRangeText=function(...args){
      f.inserts.push(this.getAttribute('aria-label'))
      return insert.apply(this,args)
    }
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
  // Run a clean Maya scenario with simulated recognition and audio muted.
  await click('Reset')
  await p.getByLabel('SignFlow access code').fill('test-access')
  const insert='Insert into Maya’s reply'
  const field=p.getByLabel('Reply to Maya')
  const toggle=p.getByRole('switch')
  const raw='The second one works for me. Ask if we can meet online.'
  const prefix='Thursday at 3 PM works for me. '
  const question='Ask if we can meet online.'
  const replacement='Could you send a meeting link?'
  assert.equal(await toggle.getAttribute('aria-checked'),'false')
  await start()
  await finish(raw)
  assert.equal(await draft.inputValue(),raw)
  assert.equal(await p.locator('.sourced').count(),0)
  await toggle.click()
  assert.equal(await toggle.getAttribute('aria-checked'),'true')
  await start()
  await finish(raw)
  assert.equal(resolutions.length,0)
  assert(await button(insert).isDisabled())
  await click('Approve & resolve')
  const preview=p.locator('.preview')
  assert.equal(await preview.textContent(),prefix+question)
  assert.equal(resolutions.length,1)
  assert.equal(resolutions[0].text,raw)
  assert.ok((await p.locator('.transcript').textContent()).includes(raw))
  await click('Thursday at 3 PM')
  assert.match(await p.locator('.editor').innerText(),/Maya · 2\. Thursday at 3 PM/)
  await click('Preview camera')
  await status('Local only · move')
  assert.equal(await p.evaluate(()=>fixture.tracks.at(-1).readyState),'live')
  await click('New message arrives')
  await p.waitForFunction(()=>fixture.tracks.at(-1).readyState==='ended')
  assert.deepEqual(await p.locator('.questionChange mark').allTextContents(),
    ['Tuesday at 10 AM','Thursday at 3 PM','Friday at 9 AM','Monday at noon'])
  assert.equal(await preview.textContent(),prefix+question)
  assert(await button(insert).isDisabled())
  assert(await button('Copy draft').isDisabled())
  assert.equal(await field.inputValue(),'')
  await click('Reply to original')
  assert.equal(await preview.textContent(),prefix+question)
  assert(await button(insert).isDisabled())
  await click('Approve reply')
  assert(await button(insert).isEnabled())
  await click('Edit')
  await draft.evaluate((el,start)=>{el.focus();el.setSelectionRange(start,start)},prefix.length)
  await draft.press('Control+Shift+End')
  await click('Re-sign selection')
  // The invitation decision must not force a second authentication.
  assert.equal(await p.getByLabel('SignFlow access code').inputValue(),'test-access')
  await start('Sign replacement')
  await finish(replacement)
  await final('Duplicate result')
  assert.equal(await p.locator('del').textContent(),question)
  assert.equal(await p.locator('ins').textContent(),replacement)
  assert.equal(await p.locator('.preview').textContent(),prefix+replacement)
  await click('Undo')
  assert.equal(await p.locator('.preview').textContent(),prefix+question)
  await click('Redo')
  await click('Thursday at 3 PM')
  assert.match(await p.locator('.editor').innerText(),/Maya · 2\. Thursday at 3 PM/)
  assert(await button(insert).isDisabled())
  assert.equal(await field.inputValue(),'')
  await click('Approve reply')
  await button(insert).evaluate(el=>{el.click();el.click()})
  assert.equal(await field.inputValue(),prefix+replacement)
  assert.deepEqual(await p.evaluate(()=>fixture.inserts),['Reply to Maya'])
  assert.equal(await p.evaluate(()=>fixture.submits),0)
  assert.ok(await button('Inserted').isDisabled())
  assert.ok(await p.evaluate(()=>fixture.tracks.every(t=>t.readyState==='ended')&&
    fixture.peers.every(pc=>pc.closed&&pc.channel.readyState==='closed')&&
    fixture.constraints.every(c=>c.audio===false&&c.video)))
  assert.deepEqual(await p.evaluate(()=>fixture.peers.map(pc=>pc.sent)),
    [['slr.start'],['slr.start','slr.stop'],['slr.start','slr.stop'],['slr.start','slr.stop']])
  assert.deepEqual(sessions,[1,2,3,4].map(()=>['Bearer test-access',null]))
  assert.deepEqual(offers,[1,2,3,4].map(n=>['Bearer test-'+n,'mock-offer']))
  assert.deepEqual(removed,[1,2,3,4].map(n=>[calls+'/take_'+n,'Bearer test-'+n]))
  assert.deepEqual(released,[1,2,3,4].map(n=>'Bearer lease-'+n))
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
  // A separate take loses a stable descriptor between the interim and final.
  await click('Reset')
  await p.getByLabel('SignFlow access code').fill('test-access')
  await start()
  const early='Meet me at the blue door after'
  await emit('slr.transcript.delta',early)
  await emit('slr.transcript.delta',early+' lunch')
  await finish('Meet me after lunch.')
  await p.getByText('Possible missing detail',{exact:true}).waitFor()
  assert.equal(await p.locator('.reading mark').innerText(),'blue door')
  assert(await button(insert).isDisabled())
  assert(await button('Apply readings').isDisabled())
  await click('Use earlier')
  await click('Apply readings')
  assert.equal(await draft.inputValue(),early+' lunch')
  assert.equal(await field.inputValue(),'')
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
  assert.deepEqual(await p.evaluate(()=>fixture.inserts),['Reply to Maya'])
  assert.equal(await p.evaluate(()=>fixture.submits),0)
  assert.deepEqual(errors,[])
  console.log('Chrome '+browser.version()+': muted synthetic camera UI, denial, cancellation, late events, simulated final, changed invitation, source, re-sign, one insert, zero sends, missing detail and teardown passed.')
}finally{
  await browser.close()
}
