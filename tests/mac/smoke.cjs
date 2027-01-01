// Replaces start.cjs in a disposable, re-signed app on a hosted macOS runner.
// Keep the packaged start path, shortcuts, preload, IPC, renderer and WebRTC.
// No TCC prompts, personal data, real camera, remote API or app launch.
'use strict'
const {app,session,globalShortcut}=require('electron')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const {writeFileSync,readFileSync}=require('node:fs')
const {join}=require('node:path')
const {setTimeout:wait}=require('node:timers/promises')

assert(process.platform==='darwin'&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted')
assert(app.commandLine.hasSwitch('use-fake-device-for-media-stream'))
assert(app.commandLine.hasSwitch('user-data-dir'))
const profile=app.getPath('userData')
let stage='startup'
function finish(code,detail){
  writeFileSync(join(profile,'result.txt'),(code?'FAIL '+stage+' ':'PASS ')+detail+'\n')
  app.exit(code)
}
setTimeout(()=>finish(1,'timed out'),85000)
async function until(label,test){
  stage=label
  for(let n=0;n<240;n++){
    const value=await test()
    if(value)return value
    await wait(60)
  }
  throw Error('condition timed out')
}

// Exercise the real shared broker adapter, stubbing only its HTTP boundary.
const origin=readFileSync(join(__dirname,'signing-origin.txt'),'utf8').trim()
const lease=randomUUID(),requests=[]
let external=0
globalThis.fetch=async(url,options)=>{
  const route=new URL(url).pathname
  requests.push(route)
  assert.equal(options.method,'POST')
  assert.equal(new URL(url).origin,origin)
  if(route==='/desktop/session'){
    assert.equal(options.headers['X-SignFlow-Model'],'iris.5.gaze')
    return Response.json({secret:'fixture',lease,ice:[],model:'iris.5.gaze'})
  }
  if(route==='/desktop/session/release'){
    assert.equal(options.headers.Authorization,'Bearer '+lease)
    return new Response(null,{status:204})
  }
  if(route==='/desktop/status'||route==='/desktop/nova'){
    assert.equal(options.headers['X-SignFlow-Platform'],'macOS')
    if(route==='/desktop/status')return Response.json({remaining:null},{headers:{'X-SignFlow-Nova':'1'}})
    const turn=JSON.parse(options.body)
    assert.equal(turn.op,'talk')
    assert.equal(turn.goal,'Hello Mac')
    assert(!turn.image)
    return Response.json({kind:'reply',reply:turn.history.length?'Welcome back.':'Hello from Nova.'})
  }
  if(route==='/desktop/dive'){
    const command=JSON.parse(options.body)
    assert.equal(command.mode,'command')
    assert.equal(command.text,'Search for ASL')
    return Response.json({kind:'search',engine:'google',query:'ASL'})
  }
  throw Error('Unexpected request')
}

// Only a hidden bar gets this local receiver. Its camera, video sender and
// data channel are the same ones the shipping app creates on activation.
function installPeer(){
  const f=window.fixture={calls:0,frames:0,starts:0,stops:0,deletes:0,tracks:[],unexpected:0}
  const devices=navigator.mediaDevices,capture=devices.getUserMedia.bind(devices)
  devices.getUserMedia=async options=>{
    if(options.audio!==false||!options.video){f.unexpected++;throw Error('Expected video only')}
    const stream=await capture(options)
    f.tracks.push(...stream.getTracks())
    return stream
  }
  const append=document.head.append.bind(document.head)
  document.head.append=(...nodes)=>append(...nodes.filter(n=>n.rel!=='preconnect'))
  const local=window.fetch.bind(window)
  window.fetch=async(url,init)=>{
    const target=new URL(url)
    if(target.host==='signflow'&&target.protocol==='app:')return local(url,init)
    if(target.origin!=='https://api.sign-speak.com'){f.unexpected++;throw Error('Unexpected origin')}
    if(init.method==='DELETE'){f.deletes++;f.peer.close();return new Response(null,{status:204})}
    if(init.method==='PATCH')return new Response(null,{status:204})
    if(target.pathname!=='/v1/realtime/calls'||init.method!=='POST'){f.unexpected++;throw Error('Unexpected request')}
    f.calls++
    const peer=f.peer=new RTCPeerConnection({iceServers:[]})
    peer.ontrack=({track})=>{
      if(track.kind!=='video'){f.unexpected++;return}
      const sink=f.sink=document.createElement('video')
      sink.srcObject=new MediaStream([track])
      sink.muted=true
      sink.requestVideoFrameCallback(()=>f.frames++)
      void sink.play()
    }
    peer.ondatachannel=({channel})=>{
      const send=type=>channel.send(JSON.stringify({type,item_id:'turn-'+f.starts,text:'Hello Mac'}))
      channel.onmessage=event=>{
        const {type}=JSON.parse(event.data)
        if(type==='slr.start'){f.starts++;if(f.starts<=2)send('slr.transcript.delta')}
        else if(type==='slr.stop'){f.stops++;send('slr.transcript.done')}
        else f.unexpected++
      }
      if(channel.readyState==='open')send('session.admitted')
      else channel.onopen=()=>send('session.admitted')
    }
    await peer.setRemoteDescription({type:'offer',sdp:init.body})
    await peer.setLocalDescription(await peer.createAnswer())
    if(peer.iceGatheringState!=='complete')await new Promise(resolve=>{
      peer.onicegatheringstatechange=()=>{if(peer.iceGatheringState==='complete')resolve()}
    })
    return new Response(peer.localDescription.sdp,{status:201,headers:{Location:target.href+'/fixture'}})
  }
  return window.quickBar?.name==='macOS'&&window.quickBar.localLive&&!window.require&&!window.platform
}

// Observe the packaged tracker without replacing its worker, WebAssembly,
// hand model or camera capture. The launch flag supplies synthetic video.
function observeEnrollment(){
  const probe=window.enrollment={tracks:[],workers:0,closed:0,frames:0,failed:false}
  const devices=navigator.mediaDevices,open=devices.getUserMedia.bind(devices)
  devices.getUserMedia=async options=>{
    if(options.audio!==false||!options.video)throw Error('Expected video only')
    const stream=await open(options)
    probe.tracks.push(...stream.getTracks())
    return stream
  }
  const original=window.Worker
  window.Worker=class extends original{
    constructor(url,...args){
      super(url,...args)
      if(new URL(url,location.href).href!=='app://signflow/hands.js')return
      probe.workers++
      this.addEventListener('message',({data})=>{
        if(data.failed||!Array.isArray(data.hands)||!Number.isFinite(data.t))probe.failed=true
        else probe.frames++
      })
      this.addEventListener('error',()=>{probe.failed=true})
    }
    terminate(){probe.closed++;super.terminate()}
  }
  probe.restore=()=>{window.Worker=original;devices.getUserMedia=open}
}

async function selectTab(name){
  stage='open '+name
  await editor(`[...document.querySelectorAll('.panelHeader .tabs button')].find(button=>button.textContent===${JSON.stringify(name)}).click()`)
  await until(name+' selected',()=>editor(`document.querySelector('.panelHeader .tabs button[aria-pressed=true]')?.textContent===${JSON.stringify(name)}`))
}

async function exerciseMySigns(){
  stage='open My Signs'
  await editor('('+observeEnrollment+')()')
  await selectTab('My Signs')
  await until('My Signs empty state',()=>editor("!!document.querySelector('.mySignsPage[open]:not(:modal) .signEmpty button:enabled')"))
  await editor("document.querySelector('.mySigns .signEmpty button').click()")
  await until('My Signs meaning',()=>editor("!!document.querySelector('#signMeaning')"))
  assert(await editor('!enrollment.workers&&!enrollment.tracks.length'))
  await editor(`(()=>{
    const box=document.querySelector('#signMeaning')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(box,'Sample phrase')
    box.dispatchEvent(new Event('input',{bubbles:true}))
  })()`)
  await editor("document.querySelector('.mySigns .signForm .primary').click()")
  await until('My Signs offline worker frames',async()=>{
    const state=await editor("document.querySelector('.signCamera')?.dataset.stage")
    if(state==='error')throw Error(await editor("document.querySelector('.signCamera .signCue').textContent"))
    return state==='waiting'&&editor("enrollment.frames>=3&&document.querySelector('.signCamera video').videoWidth>0")
  })
  assert(await editor(`enrollment.workers===1&&!enrollment.failed&&enrollment.tracks.length===1&&
    enrollment.tracks[0].kind==='video'&&enrollment.tracks[0].readyState==='live'`))
  await capture(panel,'my-signs')
  await editor("document.querySelector('.mySigns .signCamera button').click()")
  await until('My Signs cancel stops worker and camera',()=>editor(`!!document.querySelector('.mySigns .signEmpty')&&
    !document.querySelector('.signCamera')&&enrollment.closed===1&&enrollment.tracks[0].readyState==='ended'`))
  assert.deepEqual(await editor("platform.mySigns({op:'list'}).then(result=>result.signs)"),[])
  await editor('enrollment.restore()')
  await selectTab('Dictation')
  await until('My Signs close',()=>editor("!document.querySelector('.mySigns')&&!!document.querySelector('.winEditorPage:not([hidden]) .winDraft')"))
  assert.deepEqual(requests,[])
  assert.equal(external,0)
  console.log('PASS My Signs opened the packaged offline MediaPipe worker, processed synthetic frames, canceled without saving and stopped the camera')
}

// Capture handlers only for shortcuts the OS really accepted.
const registered=new Map()
const register=globalShortcut.register.bind(globalShortcut)
globalShortcut.register=(key,callback)=>{
  const ok=register(key,callback)
  if(ok)registered.set(key,callback)
  return ok
}
function press(key){
  assert(globalShortcut.isRegistered(key),'Unregistered '+key)
  registered.get(key)()
}
const bars=[]
let panel,mascot
const run=(win,js)=>win.webContents.executeJavaScript(js)
const editor=js=>run(panel,js)
// Save only our own disposable windows. The camera is Chromium's synthetic
// source, the peer and all requests are local, and the installer is untouched.
async function capture(win,name){
  await run(win,'document.fonts.ready.then(()=>true)')
  await wait(250)
  assert(win.isVisible())
  const image=await win.webContents.capturePage()
  assert(!image.isEmpty())
  writeFileSync(join(profile,'fixture-'+name+'.png'),image.toPNG())
}
// Invoke the fallback shortcut callback registered with macOS. Only the
// camera source and remote peer are synthetic. The panel must retain focus,
// preserve both ends of the draft and process the insertion exactly once.
async function exerciseDraft(){
  const bar=await until('draft standby',()=>bars.shift())
  assert(!bar.isVisible()&&await run(bar,'('+installPeer+')()'))
  panel.show()
  panel.focus()
  await until('focus editor for draft',()=>panel.isFocused())
  await editor(`(()=>{
    const box=document.querySelector('.winDraft textarea')
    box.focus()
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(box,'Keep OLD here.')
    box.dispatchEvent(new Event('input',{bubbles:true}))
    box.setSelectionRange(5,8)
  })()`)
  await until('draft selection',()=>editor(`document.activeElement===document.querySelector('.winDraft textarea')&&
    document.activeElement.selectionStart===5&&document.activeElement.selectionEnd===8&&
    !!document.querySelector('.winDraft button[aria-label="Undo"]:enabled')`))
  press('Command+Shift+Space')
  await until('Flowbar targets the editor',()=>bar.isVisible()&&run(bar,`fixture.frames>0&&fixture.starts===1&&fixture.calls===1&&
    !!document.querySelector('.quickFinish:enabled[aria-label="Finish and insert into your draft"]')`))
  assert(panel.isVisible()&&panel.isFocused()&&!bar.isFocused())
  assert(await editor(`document.querySelector('.winDraft textarea').readOnly&&!!document.querySelector('.draftActive')&&
    document.querySelector('.panelHeader').inert`))
  await capture(panel,'draft-active')
  press('Command+Shift+Space')
  await until('draft insertion acknowledged',()=>bar.isDestroyed()&&editor(`document.activeElement===document.querySelector('.winDraft textarea')&&
    !document.activeElement.readOnly&&document.activeElement.value==='Keep Hello Mac here.'`))
  assert(!globalShortcut.isRegistered('Command+Option+Z'))
  await capture(panel,'draft-inserted')
  for(const [action,value] of [['Undo','Keep OLD here.'],['Redo','Keep Hello Mac here.'],['Clear draft','']]){
    await editor(`document.querySelector('.winDraft button[aria-label="${action}"]:enabled').click()`)
    await until('draft '+action,()=>editor(`document.querySelector('.winDraft textarea').value===${JSON.stringify(value)}`))
  }
  console.log('PASS packaged Mac draft selection, shortcut, Flowbar focus, synthetic transcript, undo, redo and clear')
}

app.whenReady().then(async()=>{
  const panelSession=session.fromPartition('persist:signflow',{cache:false})
  const barSession=session.fromPartition('signflow-bar',{cache:false})
  const mascotSession=session.fromPartition('signflow-mascot',{cache:false})
  for(const ses of [panelSession,barSession]){
    ses.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},
      (_,done)=>{external++;done({cancel:true})})
  }
  app.on('browser-window-created',(_,win)=>{
    const ses=win.webContents.session
    if(ses===panelSession)panel=win
    if(ses===mascotSession)mascot=win
    if(ses===barSession)win.once('ready-to-show',()=>bars.push(win))
  })
  await until('editor',()=>panel?.isVisible()&&editor("!!document.querySelector('.winTour[open] .tourExit')"))
  assert.equal(await editor('platform.version'),app.getVersion())
  assert(await editor("!!document.querySelector('.sfDesktop .winTour[open] .sfHello')&&document.querySelector('#tourTitle')?.textContent.includes('Sign in ASL')"))
  assert.equal(await editor('platform.preview()'),true)
  assert.equal(await editor('platform.signingModel()'),'iris.5.view')
  assert.equal(await editor('platform.dismissSeconds()'),5)
  assert(await editor("document.querySelector('.tour[aria-describedby=macPreview] #macPreview')?.innerText.includes('work in progress')"))
  await capture(panel,'first')
  const prefs=panel.webContents.getLastWebPreferences()
  assert(prefs.sandbox&&prefs.contextIsolation&&!prefs.nodeIntegration)
  assert(await editor("platform.name==='macOS'&&platform.localLive&&!window.require&&!window.quickBar"))
  assert.equal(await editor('platform.liveSetup()'),'shared')
  assert.equal(await editor('platform.insert("untargeted")'),false)
  const permissions=await editor('platform.macPermissions()')
  assert.equal(typeof permissions.accessibility,'boolean')
  assert.equal(typeof permissions.camera,'string')
  assert.equal(typeof permissions.screen,'string')
  await editor("document.querySelector('.tourExit').click()")
  await until('settings button',()=>editor('!!document.querySelector("button[aria-label=\'Settings & privacy\']")'))
  await until('Dictation editor',()=>editor(`!document.querySelector('.tour')&&
    !!document.querySelector('.winEditorPage:not([hidden]) .winDraft textarea[aria-label="Your draft"]')&&
    document.querySelector('.winDraft .winDock button.primary:enabled')?.textContent.includes('Start Flowbar')`))
  assert.deepEqual(await editor("[...document.querySelectorAll('.panelHeader .tabs button')].map(b=>b.textContent)"),['Dictation','Flow Dive','My Signs'])
  await capture(panel,'editor')
  await selectTab('Flow Dive')
  await until('Ask Nova',()=>editor(`document.querySelector('.winEditorPage').hidden&&
    document.querySelector('.winDive .winDock button.primary:enabled')?.textContent.includes('Sign a request')&&
    !!document.querySelector('.winDive kbd')`))
  await capture(panel,'flow-dive')
  await editor("document.querySelector('.winDive .novaSamples').click()")
  await until('Mac examples',()=>editor("document.querySelector('.novaRequests[open]')?.innerText.includes('TextEdit')"))
  await editor("document.querySelector('.novaRequests button').click()")
  await exerciseMySigns()
  panelSession.flushStorageData()
  await editor('document.querySelector("button[aria-label=\'Settings & privacy\']").click()')
  await until('settings',()=>editor("document.querySelector('.settingsSheet[open] .macAccess')?.innerText.includes('Screen Recording')"))
  assert.deepEqual(await editor("[...document.querySelectorAll('.winSettings [role=tab]')].map(b=>b.textContent)"),
    ['Camera','Shortcuts','Flow Dive','Display & sound','Writing','Privacy'])
  assert(await editor("!document.querySelector('input[type=password]')"))
  await capture(panel,'settings')
  assert.equal(await editor("platform.signingModel('iris.5.gaze')"),'iris.5.gaze')
  assert.equal(await editor('platform.dismissSeconds(0)'),0)
  assert.equal(await editor('platform.sounds(false)'),false)
  await editor("document.querySelector('.winSettings').close()")
  stage='shortcuts'
  assert.equal(await editor('platform.currentShortcut()'),'Double Caps Lock')
  assert(globalShortcut.isRegistered('Command+Shift+Space'))
  assert(await editor("platform.shortcut('Command+Option+K')"))
  assert(globalShortcut.isRegistered('Command+Option+K'))
  assert(!globalShortcut.isRegistered('Command+Shift+Space'))
  assert(await editor("platform.shortcut('Double Caps Lock')"))
  assert(await editor('platform.diveKey()'))
  assert.deepEqual(await editor('platform.actionKeys()'),{dive:'Ctrl+Option+Space',recover:'Command+Option+Z',confirm:'Ctrl+Option+Enter'})
  assert.equal(await editor("platform.setActionKey('dive','Command+Option+Z')"),false)
  assert.equal(await editor("platform.setActionKey('dive','Ctrl+Shift+Option+Space')"),false)
  assert.equal((await editor("platform.setActionKey('dive','Command+Option+K')")).dive,'Command+Option+K')
  assert.equal((await editor("platform.setActionKey('dive',null)")).dive,'Ctrl+Option+Space')
  assert.equal(await editor('platform.novaFollowUps()'),true)
  assert.equal(await editor('platform.novaFollowUps(false)'),false)
  assert.equal(await editor('platform.novaFollowUps(true)'),true)
  await until('floating mascot',()=>mascot?.isVisible()&&run(mascot,
    "!!document.querySelector('.mascotOrb')&&!!window.mascot&&!window.platform&&!window.quickBar&&!window.require"))
  assert(!mascot.isFocused())
  await capture(mascot,'pip')
  assert.equal(await editor('platform.diveMascot(false)'),false)
  await until('hide mascot',()=>!mascot.isVisible())
  assert.equal(await editor('platform.diveMascot(true)'),true)
  await until('restore mascot',()=>mascot.isVisible())

  const bar=await until('signing standby',()=>bars.shift())
  const quick=js=>run(bar,js)
  assert(!bar.isVisible()&&await quick('('+installPeer+')()'))
  assert.deepEqual(requests,[])
  assert(await quick('fixture.tracks.length===0'))
  press('Command+Shift+Space')
  await until('local camera and WebRTC video',()=>bar.isVisible()&&quick(
    "fixture.frames>0&&fixture.starts===1&&document.querySelector('.quickBar')?.dataset.phase==='signing'"))
  assert(!panel.isVisible()&&!bar.isFocused())
  assert(await quick("fixture.calls===1&&fixture.tracks.length===1&&fixture.tracks[0].readyState==='live'&&!!document.querySelector('.quickPreview video')"))
  await capture(bar,'signing')
  const before=bar.getBounds()
  await quick("document.querySelector('.quickHide').click()")
  await until('hide preview while recording',async()=>bar.getBounds().height<before.height&&
    await quick("!document.querySelector('.quickPreview')&&!!document.querySelector('.quickPreviewNote')"))
  await capture(bar,'preview-hidden')
  const after=bar.getBounds()
  assert(Math.abs(before.y+before.height-after.y-after.height)<=1,'The bottom edge moved while hiding preview')
  assert(await quick("fixture.tracks[0].readyState==='live'"))
  assert.equal(await editor('platform.preview()'),false)
  press('Command+Shift+Space')
  await until('review without target',()=>quick(
    "document.querySelector('[aria-label=Translation]')?.value==='Hello Mac'&&document.body.innerText.includes('Command + Option + Z')"))
  assert(await quick("fixture.unexpected===0&&fixture.stops===1&&fixture.deletes===1&&fixture.tracks[0].readyState==='ended'"))
  await capture(bar,'recovery')
  assert(globalShortcut.isRegistered('Command+Option+Z'))
  const expected=['/desktop/session','/desktop/session/release']
  if(permissions.accessibility){
    const {spawn,execFileSync}=require('node:child_process')
    const draft=spawn(join(profile,'ExampleDraft'),[],{stdio:['ignore','pipe','inherit']})
    let observed=''
    draft.stdout.on('data',data=>{observed+=data})
    const active=()=>{
      const helper=join(process.resourcesPath,'../MacOS/SignFlowLocate')
      const pid=execFileSync(helper,['--foreground',String(process.pid)],{encoding:'utf8',timeout:2000}).split(',')[0]
      assert.equal(pid,String(draft.pid),'Expected isolated draft to keep foreground')
    }
    try{
      await until('focus external Cocoa fixture',()=>observed==='READY\n')
      await wait(300)
      active()
      press('Command+Option+Z')
      await until('recover into Cocoa fixture',()=>observed.includes('RECOVERED')&&bar.isDestroyed())
      const next=await until('another fresh standby',()=>bars.shift())
      assert(await run(next,'('+installPeer+')()'))
      active()
      press('Command+Shift+Space')
      await until('repeat camera with native target',()=>next.isVisible()&&run(next,
        "fixture.frames>0&&fixture.starts===1&&document.querySelector('.quickBar')?.dataset.phase==='signing'"))
      assert(await run(next,"!document.querySelector('.quickPreview,.quickPreviewNote')"))
      active()
      press('Command+Shift+Space')
      await until('direct insertion at Finish',()=>observed==='READY\nRECOVERED\nINSERTED\n'&&next.isDestroyed())
      expected.push('/desktop/session','/desktop/session/release')
      console.log('PASS packaged Flowbar retained focus, recovered a draft and inserted at Finish in a native Mac text view')
    }finally{
      // Wait for macOS to finish terminating the active application before
      // asking the next panel to return focus to a different application.
      draft.kill()
      await until('close external fixture',()=>draft.signalCode||draft.exitCode!==null)
    }
  }else{
    console.log('SKIP packaged native insertion, Accessibility unavailable')
    await quick("document.querySelector('.quickCancel').click()")
  }
  await until('cleanup',()=>bar.isDestroyed()&&!globalShortcut.isRegistered('Command+Option+Z'))
  assert.deepEqual(requests,expected)

  await exerciseDraft()
  expected.push('/desktop/session','/desktop/session/release')
  assert.deepEqual(requests,expected)

  const typed=await until('typed standby',()=>bars.shift())
  assert(await run(typed,'('+installPeer+')()'))
  await until('typed controls mounted',()=>run(typed,"!!document.querySelector('.quickBar')"))
  panel.show()
  panel.focus()
  await until('editor active',()=>panel.isFocused())
  press('Ctrl+Shift+Option+Space')
  await until('typed Flow Dive',()=>typed.isVisible()&&typed.isFocused()&&run(typed,"!!document.querySelector('.diveReview textarea')"))
  await run(typed,`(()=>{
    const box=document.querySelector('.diveReview textarea')
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(box,'Search for ASL')
    box.dispatchEvent(new Event('input',{bubbles:true}))
  })()`)
  await until('typed send enabled',()=>run(typed,"!!document.querySelector('.diveReview button[type=submit]:enabled')"))
  await run(typed,"document.querySelector('.diveReview button[type=submit]').click()")
  await until('search review',()=>run(typed,"document.querySelector('.diveReview li')?.textContent.includes('ASL')"))
  assert(await run(typed,'fixture.tracks.length===0&&fixture.calls===0&&fixture.unexpected===0'))
  await capture(typed,'proposal')
  await run(typed,"document.querySelector('.quickCancel').click()")
  await until('close typed review',()=>typed.isDestroyed())
  assert.deepEqual(requests,[...expected,'/desktop/dive'])
  // Two automatic finishes must retain a single camera, connection and lease.
  const live=await until('Nova standby',()=>bars.shift())
  assert(await run(live,'('+installPeer+')()'))
  assert(await editor('platform.preview(true)'))
  press('Ctrl+Option+Space')
  await until('live caption',()=>live.isVisible()&&run(live,"!!document.querySelector('.novaLive .novaCaption')"))
  assert(!live.isFocused()&&!mascot.isVisible())
  await until('two automatic Nova replies',()=>run(live,
    "fixture.starts===3&&document.querySelector('.novaLive[data-phase=signing] .novaTurns')?.innerText.includes('Welcome back.')"))
  assert(await run(live,"fixture.calls===1&&fixture.stops===2&&fixture.frames>0&&fixture.unexpected===0&&fixture.tracks[0].readyState==='live'"))
  assert.equal(live.getBounds().width,308)
  await capture(live,'nova-live')
  press('Escape')
  await until('Nova shutdown',()=>live.isDestroyed()&&mascot.isVisible())
  assert.deepEqual(requests,[...expected,'/desktop/dive','/desktop/session','/desktop/status','/desktop/nova','/desktop/nova','/desktop/session/release'])
  assert.equal(external,0)
  finish(0,'Packaged Mac tabs and draft insertion, offline My Signs, permissions, shortcuts, mascot, synthetic WebRTC signing, recovery and typed Flow Dive review.')
}).catch(error=>finish(1,error.message))
require('./main.cjs').start()
