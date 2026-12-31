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
   let scope={scope:'off'},shortcut='Double Caps Lock'
   window.edits=[]
   window.fetch=async(url,opt)=>{
     if(url==='app://signflow/api/local/status')return Response.json({remaining:null,expires:Date.now()+60000})
     if(url==='app://signflow/api/session')return Response.json({secret:'fixture',lease:'lease',ice:[]})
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
     window.quickBar={name,localLive:true,ready:async()=>({autoStart:true,preview:'always',dismissSeconds:5,autoFrame:false}),
       sounds:async()=>false,resize:async(w,h)=>{window.size=[w,h]},preview:async()=>true,onCancel:listen,onDestination:listen,
       destination:async()=>'',onRepeat:listen,pending:async()=>true,close(){},editor(){}}
   }else window.platform={name,localLive:live,version:'fixture',liveSetup:async()=>live?'shared':'practice',
     recordShortcut:callback=>{window.record=callback;return ()=>{delete window.record}},
     novaFollowUps:async value=>value===undefined?true:value,
     novaKey:async value=>value===undefined?!!window.savedKey:window.savedKey=!!value,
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
 assert(await p.evaluate(()=>[document.documentElement,...document.querySelectorAll('dialog[open],.tourBody,.editor,.cameraActions,.quickDetail,.winTools,.winTabs,.winSettings [role=tabpanel]:not([hidden])')].every(el=>el.scrollWidth<=el.clientWidth+1)),'Overflow at '+p.viewportSize().width)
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
 await button(p,'Start signing').waitFor()
 assert.equal(await p.locator('dialog[open]').count(),0)
 await photo(p,'editor')
 if(!before){
   for(const [width,height] of [[1426,870],[1920,1080],[900,650],[464,748],[348,440]]){
     await p.setViewportSize({width,height})
     await fit(p)
     const editor=await p.locator('.editor').boundingBox()
     const tools=await p.locator('.winTools').boundingBox()
     assert.equal((await p.locator('#workspace').boundingBox()).width,width)
     if(width>=900){
       assert(tools.x>=editor.x+editor.width-1)
       assert(await p.evaluate(()=>document.documentElement.scrollHeight<=innerHeight))
       if(width>=1426)assert((await p.getByLabel('Your draft',{exact:true}).boundingBox()).height>240)
     }else assert(tools.y>=editor.y+editor.height-1)
   }
   await p.setViewportSize({width:1426,height:870})
   const passage=p.getByRole('textbox',{name:'Context',exact:true})
   await passage.fill('Ada')
   await p.getByRole('tab',{name:'Spelling'}).click()
   assert(!await passage.isVisible())
   await p.getByRole('tab',{name:'Context'}).click()
   assert.equal(await passage.inputValue(),'Ada')
   await click(p,'Flow Dive')
   assert(!await passage.isVisible())
   await click(p,'Connect OpenAI')
   const connection=p.getByRole('dialog')
   await connection.getByLabel('OpenAI API key',{exact:true}).fill('synthetic')
   await click(p,'Save key')
   await connection.getByText('API key saved').waitFor()
   await click(p,'Close settings')
   await p.getByText('OpenAI API key saved').waitFor()
   await click(p,'Manage key')
   await click(p,'Remove key')
   await connection.getByLabel('OpenAI API key',{exact:true}).waitFor()
   await click(p,'Close settings')
   await button(p,'Connect OpenAI').waitFor()
   await click(p,'Dictation')
   assert.equal(await passage.inputValue(),'Ada')
   await passage.fill('')
   await photo(p,'maximized')
   await click(p,'Support form')
   await fit(p)
   assert((await p.locator('.formAnswers').boundingBox()).x>(await p.locator('.formTarget').boundingBox()).x)
   const explanation=p.locator('.supportForm textarea').first()
   await explanation.fill('Keep my answer.')
   await click(p,'Flow Dive')
   assert(!await explanation.isVisible())
   await click(p,'Support form')
   assert.equal(await explanation.inputValue(),'Keep my answer.')
   await click(p,'Dictation')
 }
 await click(p,'Settings & privacy')
 await photo(p,'settings')
 if(!before){
   const settings=p.getByRole('dialog')
   const camera=settings.getByRole('tab',{name:'Camera'})
   const shortcuts=settings.getByRole('tab',{name:'Shortcuts'})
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
   assert.equal(await secret.getAttribute('type'),'password')
   const follow=settings.getByRole('checkbox',{name:'Keep signing while Nova works'})
   assert(await follow.isChecked())
   await photo(p,'nova-connection')
   await follow.uncheck()
   assert(!await follow.isChecked())
   await secret.fill('synthetic')
   await click(p,'Save key')
   await settings.getByText('API key saved').waitFor()
   assert.equal(await secret.count(),0)
   await click(p,'Remove key')
   assert.equal(await secret.inputValue(),'')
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
 await click(p,'Start signing')
 await click(p,'Continue')
 await button(p,'Finish').waitFor()
 await p.waitForFunction(()=>window.peer?.channel?.onmessage)
 await p.evaluate(()=>peer.emit('slr.transcript.delta','I can’t do Tuesday.'))
 if(!before)assert.equal(await p.evaluate(()=>window.device),'camera-a')
 await photo(p,'signing')
 await p.waitForTimeout(700) // Recognition must sustain the earlier reading.
 if(!before){
   await click(p,'Flow Dive')
   await p.getByText('Close the preview or finish your take before opening Flow Dive.').waitFor()
   assert(!await p.locator('.winDive').isVisible())
   await click(p,'Hide preview')
   assert.equal(await p.locator('.frame').isVisible(),false)
   assert(await p.evaluate(()=>stream.active))
   await click(p,'Show preview')
 }
 await click(p,'Finish')
 assert(!await p.evaluate(()=>stream.active))
 await p.evaluate(()=>peer.emit('slr.transcript.done','I can do Tuesday.'))
 await p.getByRole('button',{name:before?'Use earlier':/^Earlier/}).first().waitFor()
 await photo(p,'review')
 await p.getByRole('button',{name:before?'Use earlier':/^Earlier/}).first().click()
 await click(p,'Apply readings')
 const draft=p.getByLabel('Your draft',{exact:true})
 assert.match(await draft.inputValue(),/can’t/)
 if(!before){
   await p.setViewportSize({width:1426,height:870})
   await click(p,'How this worked')
   await click(p,'Close report')
   assert.equal(await p.locator('.editor>details').count(),0)
 }
 await draft.fill('A long editable draft. '.repeat(250))
 for(const [width,height] of [[348,440],[464,748],[1024,760]]){
   await p.setViewportSize({width,height});await fit(p)
 }
 assert.deepEqual(await p.evaluate(()=>edits),[])
 await p.goto(origin+'?practice')
 await button(p,'Use an example').waitFor()
 assert.equal(await button(p,'Start signing').count(),0)
 await click(p,'Use an example')
 assert((await draft.inputValue()).includes('second one'))
 await p.close()
 for(const scale of [1,1.25,1.5,2]){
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
 console.log('Desktop bundle · synthetic camera, consent, denied access, review, long draft, practice, recovery and 1–2× overlays passed')
}finally{await browser.close()}
