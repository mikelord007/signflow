// Unmodified production renderer. Platform, camera, network, readings and actions are synthetic.
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {mkdirSync} from 'node:fs'
const before=process.argv.includes('--before')
const path=before?'.work/before/desktop':'dist/desktop'
const out=process.env.SF_SCREENSHOTS||'.work/design'
mkdirSync(out,{recursive:true})
const origin='https://signflow.invalid/'
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||chromium.executablePath(),args:['--mute-audio']})
const errors=[]
async function fixture(scale=1){
 const p=await browser.newPage({viewport:{width:464,height:748},deviceScaleFactor:scale,reducedMotion:'reduce',serviceWorkers:'block'})
 p.setDefaultTimeout(5000)
 p.on('pageerror',err=>errors.push(err.message))
 await p.route('**/*',r=>{
   const file=new URL(r.request().url()).pathname.slice(1)||'index.html'
   if(r.request().url().startsWith(origin)&&['index.html','app.js','style.css','inter.woff2','framing.js'].includes(file))return r.fulfill({path:path+'/'+file})
   errors.push('Unexpected request');return r.abort()
 })
 await p.addInitScript(()=>{
   const query=new URLSearchParams(location.search)
   const name=query.get('mac')?'macOS':'Windows'
   const live=!query.has('practice')
   const listen=()=>()=>{}
   const flag=(v=true)=>async value=>v=value??v
   const defaults={dive:'Ctrl+Alt+Space',recover:'Alt+Shift+Z',confirm:'Ctrl+Alt+Enter'}
   const bindings={...defaults}
   let scope={scope:'off'},shortcut='Double Caps Lock',enabled=true
   window.edits=[]
   window.fetch=async(url,opt)=>{
     if(url==='app://signflow/api/local/status')return Response.json({remaining:null,expires:Date.now()+60000})
     if(url==='app://signflow/api/session'){
       if(window.waitForSession)await new Promise(resolve=>window.releaseSession=resolve)
       return Response.json({secret:'fixture',lease:'lease',ice:[]})
     }
     if(url==='https://api.sign-speak.com/v1/realtime/calls')return new Response('mock-answer',{status:201,headers:{Location:url+'/test'}})
     if(opt.method==='DELETE'||url==='app://signflow/api/session/release')return new Response(null,{status:204})
     throw Error('Unexpected request')
   }
   navigator.mediaDevices.enumerateDevices=async()=>[{deviceId:'camera-a',kind:'videoinput',label:'Test camera'}]
   navigator.mediaDevices.getUserMedia=async options=>{
     if(options.audio!==false)throw Error('Audio requested')
     if(window.deny)throw new DOMException('fixture','NotAllowedError')
     window.device=options.video.deviceId?.exact
     const c=document.createElement('canvas')
     c.width=640;c.height=480
     const s=window.stream=c.captureStream(10)
     const g=c.getContext('2d')
     const draw=()=>{
       g.fillStyle='#dfdbff';g.fillRect(0,0,640,480)
       g.fillStyle='#4c4684';g.beginPath();g.arc(320,165,74,0,7);g.fill()
       g.beginPath();g.roundRect(172,264,296,274,106);g.fill()
       g.fillStyle='#fff';g.textAlign='center';g.font='bold 26px sans-serif';g.save();g.translate(320,395);g.scale(-1,1);g.fillText('Simulated camera',0,0);g.restore()
     }
     draw()
     const timer=setInterval(()=>s.active?draw():clearInterval(timer),100)
     return s
   }
   // Use the standard capture path in this synthetic camera profile.
   delete window.MediaStreamTrackProcessor
   window.RTCPeerConnection=class{
     iceGatheringState='complete'
     constructor(){window.peer=this}
     createDataChannel(){return this.channel={readyState:'open',send:()=>{},close:()=>{}}}
     addTransceiver(){}
     addTrack(){return {replaceTrack:async()=>{}}}
     async createOffer(){return {type:'offer',sdp:'mock-offer'}}
     async setLocalDescription(desc){this.localDescription=desc}
     async setRemoteDescription(){this.channel.onopen();this.emit('session.admitted')}
     emit(type,text){this.channel.onmessage({data:JSON.stringify({type,item_id:'one',text})})}
     close(){}
   }
   if(query.has('bar')){
     const draft=query.has('draft')
     window.quickBar={name,localLive:true,ready:async()=>({draft,autoStart:true,preview:'always',dismissSeconds:5,autoFrame:false}),
       sounds:async()=>false,resize:async(w,h)=>{window.size=[w,h]},preview:async()=>true,onCancel:listen,onDestination:listen,
       destination:async()=>draft?'Your draft':'',onRepeat:cb=>{window.repeat=cb;return ()=>{}},
       pending:async()=>true,insert:value=>window.deliver(value),close(){window.finished=true},editor(){}}
   }else window.platform={name,localLive:live,version:'fixture',liveSetup:async()=>live?'shared':'practice',
     mySigns:async request=>{
       if(request.op==='enable')enabled=request.value
       return {enabled,skipped:0,locked:false,signs:['a beautiful scenery','I’d like to reschedule our appointment'].map((text,id)=>
         ({id:String(id),text,examples:[{},{}]}))}
     },
     draftFocus:async value=>{window.draftFocused=value},
     onDraft:cb=>{window.draftEvent=cb;return ()=>{delete window.draftEvent}},
     startDraft:async()=>draftFocused&&draftEvent({id:1,phase:'start'}),
     recordShortcut:callback=>{window.record=callback;return ()=>{delete window.record}},
     novaFollowUps:async value=>value===undefined?true:value,
     actionKeys:async()=>({...bindings}),setActionKey:async(id,value)=>{
       if(value===shortcut||Object.values(bindings).includes(value))return false
       bindings[id]=value??defaults[id]
       return {...bindings}
     },
     currentShortcut:async()=>shortcut,shortcut:async value=>{if(value==='Ctrl+Shift+1')return false;shortcut=value;return true},diveStart:async()=>true,diveKey:async()=>true,
     preview:flag(),autoSign:flag(),autoFrame:flag(),diveMascot:flag(),sounds:flag(false),dismissSeconds:async()=>5,
     signingModel:async()=>'iris.5.view',context:async v=>({setting:scope=v||scope,base:'off',pins:[],displays:[]}),
     target:async()=>'',reset(){},onTarget:listen,insert:async t=>{edits.push(t);return true}}
 })
 return p
}
const button=(p,name)=>p.getByRole('button',{name,exact:true})
const click=(p,name)=>button(p,name).click()
async function photo(p,file){
 await p.mouse.move(1,1)
 await p.evaluate(()=>document.fonts.ready)
 await p.waitForTimeout(140)
 await p.screenshot({path:out+'/'+file+'.png',animations:'disabled'})
}
async function fit(p){
 assert(await p.evaluate(()=>[document.documentElement,...document.querySelectorAll('dialog[open],.tourBody,.editor,.cameraActions,.quickDetail,.winDraft,.winDive,.winTabs,.winSettings [role=tabpanel]:not([hidden])')].every(el=>el.scrollWidth<=el.clientWidth+1)),'Overflow at '+p.viewportSize().width)
}
async function checkCameraJoin(p){
 const join=await p.locator('.tourCue').evaluate(cue=>{
   const video=cue.nextElementSibling.querySelector('video')
   const a=cue.getBoundingClientRect(),b=video.getBoundingClientRect()
   const top=getComputedStyle(cue),bottom=getComputedStyle(video)
   return [b.top-a.bottom,b.left-a.left,b.right-a.right,top.borderBottomLeftRadius,top.borderBottomRightRadius,
     bottom.borderTopLeftRadius,bottom.borderTopRightRadius]
 })
 assert.deepEqual(join,[0,0,0,'0px','0px','0px','0px'],'The status and video must share one straight edge')
}
try{
 const p=await fixture()
 await p.goto(origin)
 await button(p,'Skip tour').waitFor()
 if(!before)await p.locator('.sfHello').waitFor()
 await photo(p,'welcome')
 if(!before){
   await click(p,'Let’s start')
   await p.getByText('Meet Nova',{exact:true}).waitFor()
   await p.getByText('Ctrl + Alt + Space',{exact:true}).waitFor()
   await fit(p)
   await photo(p,'nova')
   await click(p,'Back')
 }
 await p.keyboard.press('Tab')
 assert(await button(p,'Skip tour').evaluate(el=>el===document.activeElement)||await button(p,'Let’s start').evaluate(el=>el===document.activeElement))
 await p.keyboard.press('Escape')
 await p.locator('dialog[open]').waitFor({state:'detached'})
 await p.reload()
 const start=before?button(p,'Start signing'):p.getByRole('button',{name:/^Start Flowbar/})
 await start.waitFor()
 assert.equal(await p.locator('dialog[open]').count(),0)
 await photo(p,'editor')
 if(!before){
   for(const [width,height] of [[1426,870],[1920,1080],[900,650],[464,748],[348,440]]){
     await p.setViewportSize({width,height})
     await fit(p)
     assert.deepEqual(await p.locator('.panelHeader .tabs button').allTextContents(),['Dictation','Flow Dive','My Signs'])
     const editor=await p.locator('.draftPaper').boundingBox()
     assert.equal(await p.locator('.winTools').count(),0)
     assert(editor.width>=width*.9)
     if(width>=900)assert(await p.evaluate(()=>document.documentElement.scrollHeight<=innerHeight))
     if(width>=1426)assert((await p.getByLabel('Your draft',{exact:true}).boundingBox()).height>240)
   }
   await p.setViewportSize({width:464,height:748})
   const draft=p.getByLabel('Your draft',{exact:true})
   await draft.fill('Keep my draft.')
   await click(p,'Flow Dive')
   assert(!await draft.isVisible())
   assert.equal(await button(p,'Flow Dive').getAttribute('aria-pressed'),'true')
   for(const label of ['Connect OpenAI','Command','Search'])assert.equal(await button(p,label).count(),0)
   await p.getByRole('button',{name:/^Sign a request/}).waitFor()
   await p.getByText(/Screen tasks also share your active display/).waitFor()
   await photo(p,'flow-dive')
   await click(p,'Examples')
   await p.getByText(/Show me where the Bluetooth settings/).waitFor()
   await photo(p,'examples')
   await p.keyboard.press('Escape')
   await click(p,'My Signs')
   const personal=p.getByRole('checkbox',{name:'Use my signs during live signing'})
   await personal.waitFor()
   for(const width of [348,464,511,942]){
     await p.setViewportSize({width,height:748})
     await fit(p)
     const tools=await p.locator('.signTools').boundingBox()
     const row=await p.locator('.signTools .winSwitch').boundingBox()
     const toggle=await personal.boundingBox()
     assert.equal(row.width,tools.width)
     assert(Math.abs(row.y+row.height/2-toggle.y-toggle.height/2)<1)
     const phrase=await p.locator('.signText').last().boundingBox()
     const actions=await p.locator('.signActions').last().boundingBox()
     if(width<=464)assert(actions.y>=phrase.y+phrase.height)
     if(width===464)await photo(p,'my-signs')
   }
   await p.setViewportSize({width:348,height:440})
   await personal.uncheck()
   await click(p,'How it works')
   await p.getByRole('heading',{name:'How My Signs works'}).waitFor()
   await fit(p)
   await click(p,'Close help')
   assert(await personal.isVisible())
   await click(p,'Dictation')
   await click(p,'My Signs')
   await personal.waitFor()
   assert(!await personal.isChecked())
   await personal.check()
   await click(p,'Dictation')
   assert.equal(await button(p,'Dictation').getAttribute('aria-pressed'),'true')
   assert.equal(await draft.inputValue(),'Keep my draft.')
   await draft.fill('')
   await p.setViewportSize({width:1426,height:870})
   await photo(p,'maximized')
   await p.setViewportSize({width:464,height:748})
 }
 await click(p,'Settings & privacy')
 await photo(p,'settings')
 if(!before){
   const settings=p.getByRole('dialog')
   const camera=settings.getByRole('tab',{name:'Camera'})
   const shortcuts=settings.getByRole('tab',{name:'Shortcuts'})
   await settings.getByRole('tab',{name:'Writing'}).click()
   await settings.getByLabel('New spelling').fill('Eloise')
   await click(p,'Save spelling')
   await button(p,'Edit Eloise').waitFor()
   await settings.getByRole('tab',{name:'Privacy'}).click()
   await settings.getByLabel('Shortcut source').waitFor()
   await camera.click()
   await camera.press('ArrowRight')
   assert(await shortcuts.evaluate(el=>el===document.activeElement))
   assert.equal(await settings.getByRole('tabpanel').count(),1)
   assert.equal(await settings.locator('details').count(),0)
   await photo(p,'shortcuts')
   await click(p,'Change shortcut')
   const keys=p.getByLabel('Global shortcut')
   await p.waitForFunction(()=>document.activeElement.id==='winKeys')
   await keys.press('Control+Shift+k')
   assert.equal(await keys.inputValue(),'Ctrl+Shift+K')
   await keys.press('Escape')
   await button(p,'Change shortcut').waitFor()
   assert.equal(await p.evaluate(()=>platform.currentShortcut()),'Double Caps Lock')
   await click(p,'Change shortcut')
   await keys.press('Control+Shift+Digit1')
   assert.equal(await keys.inputValue(),'Ctrl+Shift+1')
   await click(p,'Save')
   await settings.getByText('Unavailable. Try another shortcut.').waitFor()
   assert.equal(await p.evaluate(()=>platform.currentShortcut()),'Double Caps Lock')
   await keys.press('Control+Shift+k')
   await click(p,'Save')
   await settings.getByText('Ctrl+Shift+K',{exact:true}).waitFor()
   await click(p,'Change shortcut')
   await click(p,'Restore double Caps Lock')
   await button(p,'Change shortcut').waitFor()
   assert.equal(await p.evaluate(()=>platform.currentShortcut()),'Double Caps Lock')
   for(const [action,field,letter] of [['dive','Start or finish Flow Dive','g'],['recover','Insert a pending draft','p'],['confirm','Confirm a Nova action','y']]){
     const original=await p.evaluate(id=>platform.actionKeys().then(keys=>keys[id]),action)
     await click(p,'Change shortcut for '+field)
     const input=settings.getByLabel(field+' shortcut',{exact:true})
     await input.waitFor()
     await p.waitForFunction(()=>!!window.record)
     await p.evaluate(()=>window.record('Ctrl+Alt+Space'))
     await p.waitForFunction(el=>el.value==='Ctrl+Alt+Space',await input.elementHandle())
     assert.equal(await input.inputValue(),'Ctrl+Alt+Space')
     await click(p,'Save')
     await settings.getByText('Unavailable. Try another shortcut.').waitFor()
     await input.press('Control+Shift+'+letter)
     await click(p,'Save')
     await settings.getByText('Ctrl + Shift + '+letter.toUpperCase(),{exact:true}).waitFor()
     await click(p,'Change shortcut for '+field)
     await click(p,'Restore default')
     await button(p,'Change shortcut for '+field).waitFor()
     assert.equal(await p.evaluate(id=>platform.actionKeys().then(keys=>keys[id]),action),original)
   }
   await settings.getByRole('tab',{name:'Flow Dive'}).click()
   const secret=settings.getByLabel('OpenAI API key',{exact:true})
   assert.equal(await secret.count(),0)
   const follow=settings.getByRole('checkbox',{name:'Keep signing while Nova works'})
   assert(await follow.isChecked())
   await photo(p,'nova-connection')
   await follow.uncheck()
   assert(!await follow.isChecked())
   await shortcuts.click()
   await p.emulateMedia({forcedColors:'active'})
   for(const [width,height] of [[464,748],[348,440],[320,568]]){
     await p.setViewportSize({width,height})
     await fit(p)
     await shortcuts.press('End')
     await fit(p)
     await settings.getByRole('tab',{name:'Privacy'}).press('Home')
     await fit(p)
     await camera.press('ArrowRight')
   }
   await p.emulateMedia({forcedColors:'none'})
   await p.setViewportSize({width:464,height:748})
   await camera.click()
   await p.getByLabel('Editor camera').selectOption('camera-a')
 }
 await click(p,'Close settings')
 await p.evaluate(()=>window.deny=true)
 await click(p,'Preview camera')
 await p.getByText(/Allow camera access|Preview unavailable/).waitFor()
 await photo(p,'denied')
 await p.evaluate(()=>window.deny=false)
 const draft=p.getByLabel('Your draft',{exact:true})
 if(!before){
   await click(p,'Preview camera')
   await p.locator('.frame video').waitFor()
   assert.equal(await p.evaluate(()=>window.device),'camera-a')
   await click(p,'Flow Dive')
   await p.getByText('Close the preview or finish your take before opening Flow Dive.').waitFor()
   await click(p,'Close preview')
   await draft.fill('Hello Maya, let’s meet.')
   await draft.evaluate(el=>el.setSelectionRange(6,10))
   await start.click()
   await click(p,'Continue')
   await p.getByText(/Flowbar open/).waitFor()
   assert(!await draft.isEditable())
   assert.equal(await p.evaluate(()=>draftEvent({id:0,phase:'insert',text:'Wrong'})),false)
   assert(await p.evaluate(()=>draftEvent({id:1,phase:'insert',text:'Ada'})))
   assert(!await p.evaluate(()=>draftEvent({id:1,phase:'insert',text:'Duplicate'})))
   await p.evaluate(()=>draftEvent({id:1,phase:'end'}))
   assert.equal(await draft.inputValue(),'Hello Ada, let’s meet.')
   assert.equal(await draft.evaluate(el=>el.selectionStart),9)
   await click(p,'Undo')
   assert.equal(await draft.inputValue(),'Hello Maya, let’s meet.')
   await click(p,'Redo')
   await draft.focus()
   await draft.press('End')
   await p.evaluate(()=>draftEvent({id:2,phase:'start'}))
   await p.evaluate(()=>draftEvent({id:2,phase:'end'}))
   assert.equal(await draft.inputValue(),'Hello Ada, let’s meet.')
   await p.evaluate(()=>draftEvent({id:3,phase:'start'}))
   await p.evaluate(()=>draftEvent({id:3,phase:'insert',text:'Tomorrow?'}))
   await p.evaluate(()=>draftEvent({id:3,phase:'end'}))
   assert.equal(await draft.inputValue(),'Hello Ada, let’s meet. Tomorrow?')
   // Exercise both shipped renderers together. Substitute only the desktop IPC
   // bridge and camera/provider, leaving Finish and the editor commit intact.
   const bar=await fixture()
   const delivered=[]
   await bar.exposeFunction('deliver',async text=>{
     delivered.push(text)
     return p.evaluate(text=>draftEvent({id:4,phase:'insert',text}),text)
   })
   await p.evaluate(()=>draftEvent({id:4,phase:'start'}))
   await bar.setViewportSize({width:164,height:170})
   await bar.goto(origin+'?bar&draft')
   await bar.locator('.quickLive').waitFor()
   assert(await draft.isVisible())
   await bar.evaluate(()=>window.repeat())
   await bar.evaluate(()=>peer.emit('slr.transcript.done','Thursday works.'))
   await bar.waitForFunction(()=>window.finished)
   await p.evaluate(()=>draftEvent({id:4,phase:'end'}))
   assert.deepEqual(delivered,['Thursday works.'])
   assert.equal(await draft.inputValue(),'Hello Ada, let’s meet. Tomorrow? Thursday works.')
   await bar.close()
 }
 if(!before){
   // Run the real tour and Flowbar views together. Keep the underlying draft intact.
   const original=await draft.inputValue()
   await click(p,'Quick tour')
   await p.emulateMedia({reducedMotion:'no-preference'})
   await click(p,'Pause animation')
   assert.equal(await p.locator('.waveHand').evaluate(el=>getComputedStyle(el).animationPlayState),'paused')
   await click(p,'Play animation')
   await click(p,'Let’s start')
   await p.locator('.novaFlight').waitFor()
   await click(p,'Continue')
   await p.locator('.personalHand').waitFor()
   await click(p,'Pause animation')
   assert.equal(await p.locator('.takeTwo').evaluate(el=>getComputedStyle(el).animationPlayState),'paused')
   await p.emulateMedia({reducedMotion:'reduce'})
   assert.equal(await p.locator('.personalArm').evaluate(el=>el.getAnimations().length),0)
   await photo(p,'tour-signs')
   await click(p,'Continue')
   await p.evaluate(()=>window.waitForSession=true)
   await click(p,'Start signing')
   const cue=p.locator('.tourCue')
   await cue.filter({hasText:'Starting live signing'}).waitFor()
   await checkCameraJoin(p)
   await photo(p,'tour-starting')
   await p.evaluate(()=>window.releaseSession())
   await p.locator('.tourCue[data-ready=true]').waitFor()
   await checkCameraJoin(p)
   await photo(p,'tour-camera')
   await click(p,'Finish')
   await p.evaluate(()=>peer.emit('slr.transcript.done','Hello there!'))
   await p.locator('.tourResult').waitFor()
   assert.equal(await p.getByRole('dialog').getByText('Add a missing thought').count(),0)
   await click(p,'Continue')
   const reply=p.getByLabel('Practice reply')
   await reply.click()
   assert(await p.evaluate(()=>draftFocused&&draftEvent({id:20,phase:'start'})))
   const practice=await fixture()
   await practice.exposeFunction('deliver',text=>p.evaluate(text=>draftEvent({id:20,phase:'insert',text}),text))
   await practice.setViewportSize({width:164,height:170})
   await practice.goto(origin+'?bar&draft')
   await practice.locator('.quickLive').waitFor()
   assert(await reply.isVisible())
   await practice.evaluate(()=>window.repeat())
   await practice.evaluate(()=>peer.emit('slr.transcript.done','This is my practice reply.'))
   await practice.waitForFunction(()=>window.finished)
   await p.evaluate(()=>draftEvent({id:20,phase:'end'}))
   await practice.close()
   assert.equal(await reply.inputValue(),'This is my practice reply.')
   await photo(p,'tour-practice')
   await click(p,'Continue')
   await photo(p,'tour-ready')
   assert.equal(await p.locator('.tourExtras,.tour .exampleReply').count(),0)
   await click(p,'Open editor')
   assert.equal(await draft.inputValue(),original)
   await draft.focus()
   assert(await p.evaluate(()=>draftFocused&&draftEvent({id:21,phase:'start'})))
   assert(await p.evaluate(()=>draftEvent({id:21,phase:'end'})))
 }
 await draft.fill('A long editable draft. '.repeat(250))
 for(const [width,height] of [[348,440],[464,748],[1024,760]]){
   await p.setViewportSize({width,height});await fit(p)
 }
 assert.deepEqual(await p.evaluate(()=>edits),[])
 await p.goto(origin+'?practice')
 await button(p,'Use an example').waitFor()
 assert.equal(await start.count(),0)
 await click(p,'Use an example')
 assert((await draft.inputValue()).includes('second one'))
 await p.close()
 for(const scale of [1,1.25,1.5,2]){
   if(!before){
     const tour=await fixture(scale)
     await tour.setViewportSize(scale===1?{width:348,height:440}:{width:464,height:694})
     await tour.goto(origin)
     await click(tour,'Let’s start')
     await click(tour,'Continue')
     await tour.getByText('Step 2 of 4').waitFor()
     await fit(tour)
     await click(tour,'Continue')
     await tour.evaluate(()=>window.waitForSession=true)
     await click(tour,'Start signing')
     const actions=await tour.locator('.cameraConsent .row').boundingBox()
     const guide=await tour.locator('.tour .framingGuide').boundingBox()
     assert(guide.y-actions.y-actions.height>=14,'Camera framing guide needs space below consent buttons')
     await fit(tour)
     if(scale===1||scale===2)await photo(tour,'tour-consent-'+scale)
     await click(tour,'Continue')
     await tour.locator('.tourCue').filter({hasText:'Starting live signing'}).waitFor()
     await checkCameraJoin(tour)
     await tour.evaluate(()=>window.releaseSession())
     await tour.locator('.tourCue[data-ready=true]').waitFor()
     await checkCameraJoin(tour)
     await fit(tour)
     if(scale===2)await photo(tour,'tour-camera-2x')
     await click(tour,'Cancel')
     await tour.close()
   }
   const bar=await fixture(scale)
   await bar.setViewportSize({width:164,height:170})
   await bar.goto(origin+'?bar&mac='+(scale===2?'yes':''))
   await bar.locator('.quickLive').waitFor()
   await bar.evaluate(()=>document.body.style.background=innerWidth&&devicePixelRatio===1?'#eeeefa':'#131323')
   const pill=bar.locator('.quickPill'),preview=bar.locator('.quickPreview')
   assert.equal((await pill.boundingBox()).width,(await preview.boundingBox()).width)
   if(scale===1||scale===2)await photo(bar,'bar-'+scale)
   await click(bar,'Hide camera preview')
   await bar.locator('.quickPreviewNote').waitFor()
   await bar.setViewportSize({width:164,height:86})
   assert.equal(await bar.evaluate(()=>stream.active),true)
   if(scale===1)await photo(bar,'hidden')
   await bar.locator('.quickFinish').click()
   await bar.evaluate(()=>peer.emit('slr.transcript.done','Thursday works for me.'))
   await bar.getByText(scale===2?'Command + Option + Z':'Alt + Shift + Z',{exact:true}).waitFor()
   await bar.setViewportSize({width:356,height:358})
   await fit(bar)
   if(scale===1||scale===2)await photo(bar,'recovery-'+scale)
   await bar.close()
 }
 assert.deepEqual(errors,[])
 console.log('Desktop bundle · synthetic camera, consent, denied access, floating draft insertion, Nova examples, long draft, practice, recovery and 1–2× overlays passed')
}finally{await browser.close()}
