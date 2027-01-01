// Replaces start.cjs only on a disposable Windows test stage. Exercise the
// packaged renderer, preload, WebRTC data channel, IPC, parser and launcher.
'use strict'
const {app,session}=require('electron')
const {spawn}=require('node:child_process')
const {once}=require('node:events')
const {writeFileSync}=require('node:fs')
const path=require('node:path')
const assert=require('node:assert/strict')
// This test covers command isolation with an unavailable paste target.
// Electron's isFocused() can be true even while another process owns the
// system foreground. Never dispatch Ctrl+V to an arbitrary runner window.
// The native editor and tab-return tests exercise the real paste helper.
let unavailable=0
const childProcess=require('node:child_process')
childProcess.spawn=(file,args,...rest)=>{
  if(file===path.join(__dirname,'SignFlowTarget.exe')&&args.includes('--paste')){
    unavailable++
    throw Error('No destination in this fixture')
  }
  return spawn(file,args,...rest)
}
const {configure,initMascot}=require('./main.cjs')
childProcess.spawn=spawn
const dive=require('./dive.cjs')
const profile=app.getPath('userData')
const phrase='Go to Chrome, open Gmail.'
const gmail='https://mail.google.com/mail/u/0/'
const wait=ms=>new Promise(done=>setTimeout(done,ms))
const requests=[]
let stage='bootstrap',external=0,launches=0,chrome
function finish(code,message){
  chrome?.kill()
  writeFileSync(path.join(profile,'result.txt'),message)
  app.exit(code)
}
async function broker(request,visible){
  const route=new URL(request.url).pathname
  requests.push(route)
  if(route==='/api/session/release')return new Response(null,{status:204})
  if(!visible)return new Response(null,{status:403})
  if(route==='/api/local/status')return Response.json({remaining:4,expires:Date.now()+60000})
  if(route==='/api/session')return Response.json({secret:'fixture',lease:'fixture',ice:[]})
  return new Response(null,{status:404})
}

// Keep the real installed-program lookup. At the final spawn boundary
// restrict Chrome to a temporary profile, failed local proxy and private
// DevTools pipe. The browser can navigate without reaching a Gmail server.
function offlineChrome(file,args,options){
  assert(!chrome&&path.isAbsolute(file)&&/\\Google\\Chrome\\Application\\chrome\.exe$/i.test(file))
  assert.deepEqual(args,[gmail])
  assert.equal(options.shell,false)
  chrome=spawn(file,[
    '--user-data-dir='+path.join(profile,'offline-chrome'),'--no-first-run','--no-default-browser-check',
    '--disable-gpu','--disable-background-networking','--disable-sync','--disable-extensions','--disable-quic',
    '--host-resolver-rules=MAP * ~NOTFOUND','--proxy-server=http://127.0.0.1:9',
    '--remote-debugging-pipe',...args
  ],{...options,detached:false,stdio:['ignore','ignore','ignore','pipe','pipe']})
  return chrome
}
async function verifyChrome(){
  const input=chrome.stdio[3],output=chrome.stdio[4]
  const send=(id,method)=>input.write(JSON.stringify({id,method})+'\0')
  let pending='',urls=[]
  output.setEncoding('utf8').on('data',data=>{
    const frames=(pending+data).split('\0')
    pending=frames.pop()
    for(const frame of frames){
      const targets=JSON.parse(frame).result?.targetInfos
      if(targets)urls=targets.filter(t=>t.type==='page').map(t=>t.url)
    }
  })
  for(let i=1;i<=170&&!urls.includes(gmail);i++){
    assert.equal(chrome.exitCode,null)
    send(i,'Target.getTargets')
    await wait(100)
  }
  assert.deepEqual(urls,[gmail])
  const closed=once(chrome,'exit')
  send(171,'Browser.close')
  await closed
}

// Wait for both the native window and React. A ready-to-show event can
// precede the orb, and the visible caption types in after its live region.
async function mascotView(win){
  if(!win?.isVisible()||win.webContents.isLoadingMainFrame())return
  return win.webContents.executeJavaScript(`(()=>{
    const root=document.querySelector('.mascot')
    const orb=root?.querySelector('.mascotOrb')
    if(!orb)return
    const {x,y,width,height}=orb.getBoundingClientRect()
    const center={x:Math.round(x+width/2),y:Math.round(y+height/2)}
    return {
      state:root.dataset.state,
      status:root.querySelector('[role=status]')?.textContent,
      typed:root.querySelector('.mascotTyped')?.textContent,
      point:!orb.disabled&&orb.contains(document.elementFromPoint(center.x,center.y))?center:null,
      isolated:!!window.mascot&&!window.quickBar&&!window.platform&&!window.require
    }
  })()`)
}
async function waitForMascot(win,ready){
  let view
  for(let i=0;i<100;i++){
    view=await mascotView(win)
    if(view&&ready(view)){
      assert(view.isolated&&!win.isFocusable()&&!win.isFocused())
      return view
    }
    await wait(40)
  }
  assert.fail('Unexpected mascot view '+JSON.stringify(view))
}
async function clickOrb(win){
  const {point}=await waitForMascot(win,view=>view.point)
  const wc=win.webContents
  wc.sendInputEvent({type:'mouseMove',...point})
  wc.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,...point})
  wc.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,...point})
}
// This function runs only in a hidden test renderer. The browser captures
// its synthetic camera and sends video to a real, local peer.
function installPeer(text){
  const f=window.fixture={starts:0,stops:0,video:false,calls:0,unexpected:0}
  const append=document.head.append.bind(document.head)
  document.head.append=(...nodes)=>append(...nodes.filter(n=>n.rel!=='preconnect'))
  const local=window.fetch.bind(window)
  window.fetch=async(url,init)=>{
    const target=new URL(url)
    if(target.host==='signflow'&&target.protocol==='app:')return local(url,init)
    if(target.origin!=='https://api.sign-speak.com'){f.unexpected++;throw Error('Unexpected origin')}
    if(init.method==='DELETE'){f.peer.close();return new Response(null,{status:204})}
    if(init.method==='PATCH')return new Response(null,{status:204})
    if(target.pathname!=='/v1/realtime/calls'||init.method!=='POST'){f.unexpected++;throw Error('Unexpected request')}
    f.calls++
    const peer=f.peer=new RTCPeerConnection({iceServers:[]})
    peer.ontrack=({track})=>{
      if(track.kind!=='video'){f.unexpected++;return}
      const sink=f.sink=document.createElement('video')
      sink.srcObject=new MediaStream([track])
      sink.muted=true
      sink.requestVideoFrameCallback(()=>{f.video=true})
      void sink.play()
    }
    peer.ondatachannel=({channel})=>{
      const reply=type=>channel.send(JSON.stringify({type,item_id:'turn',text}))
      channel.onmessage=event=>{
        const {type}=JSON.parse(event.data)
        if(type==='slr.start'){
          f.starts++
          reply('slr.transcript.delta')
        }else if(type==='slr.stop'){
          f.stops++
          reply('slr.transcript.done')
          reply('slr.transcript.done')
        }else f.unexpected++
      }
      const admit=()=>channel.send(JSON.stringify({type:'session.admitted'}))
      if(channel.readyState==='open')admit()
      else channel.onopen=admit
    }
    await peer.setRemoteDescription({type:'offer',sdp:init.body})
    await peer.setLocalDescription(await peer.createAnswer())
    if(peer.iceGatheringState!=='complete')await new Promise(resolve=>{
      peer.onicegatheringstatechange=()=>{if(peer.iceGatheringState==='complete')resolve()}
    })
    return new Response(peer.localDescription.sdp,{status:201,headers:{Location:target.href+'/fixture'}})
  }
  return window.quickBar?.localLive&&!window.require&&!window.platform
}

setTimeout(()=>finish(1,'Timed out during '+stage),57000)
app.whenReady().then(async()=>{
  assert(process.platform==='win32'&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted')
  const capture=require(path.join(process.env.GITHUB_WORKSPACE,'tests/windows-fixture.cjs'))
  assert(app.commandLine.hasSwitch('use-fake-device-for-media-stream')&&profile.toLowerCase()===process.cwd().toLowerCase())
  // Exercise the one-shot catalog fallback and its completed receipt.
  // desktop-ink-smoke covers the default live panel and Nova confirmation.
  writeFileSync(path.join(profile,'nova-follow-ups.txt'),'no')
  require('./nova.cjs').available=async()=>false
  dive.interpret=async text=>{
    assert.equal(text,phrase)
    return {kind:'open',destinations:['Gmail'],browser:'Chrome'}
  }
  const launch=dive.launch
  dive.launch=step=>{
    launches++
    return launch(step,{spawn:offlineChrome,openExternal:()=>assert.fail('Expected an explicit Chrome launch')})
  }
  for(const partition of ['signflow-bar','persist:signflow']){
    const ses=session.fromPartition(partition,{cache:false})
    ses.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,done)=>{external++;done({cancel:true})})
  }
  const standby=[],barSession=session.fromPartition('signflow-bar')
  const mascotSession=session.fromPartition('signflow-mascot',{cache:false})
  let orb
  app.on('browser-window-created',(_,win)=>{
    if(win.webContents.session===barSession)standby.push(once(win,'ready-to-show').then(()=>win))
    if(win.webContents.session===mascotSession)orb=win
  })
  const {startDive,pickTarget,openBar}=configure(broker)
  const mascot=initMascot()
  for(const scenario of ['dictation','cancel','command']){
    stage=scenario+' standby'
    for(let i=0;i<100&&!standby.length;i++)await wait(40)
    const bar=await standby.shift()
    assert(bar&&!bar.isVisible())
    const run=js=>bar.webContents.executeJavaScript(js)
    assert(await run('('+installPeer+')('+JSON.stringify(phrase)+')'))
    await wait(180)
    const shown=once(bar,'show')
    if(scenario==='dictation')assert.equal(openBar(),bar)
    else if(scenario==='cancel')assert.equal(startDive(),true)
    else{
      stage='mascot startup'
      assert(mascot.show()&&orb&&!mascotSession.isPersistent())
      await waitForMascot(orb,view=>view.state==='idle'&&view.point)
      assert(mascot.visible())
      await capture(orb,'pip')
      stage='mascot start click'
      await clickOrb(orb)
    }
    await shown
    stage=scenario+' video'
    const phase=()=>run("document.querySelector('.quickBar')?.dataset.phase")
    for(let i=0;i<220&&!await run('fixture.video&&fixture.starts===1');i++)await wait(60)
    assert.equal(await phase(),'signing')
    assert(await run('fixture.video&&fixture.starts===1&&fixture.calls===1&&!fixture.unexpected'))
    assert.equal(await run("document.querySelector('.quickBar').dataset.dive"),scenario==='dictation'?undefined:'command')
    assert.equal(launches,0)
    stage=scenario+' finish'
    const hidden=once(bar,'hide')
    if(scenario==='cancel')await run("document.querySelector('.quickCancel').click()")
    else{
      if(scenario==='command'){
        assert(!orb.isVisible())
        assert.equal(await run("document.querySelector('.quickLabel').textContent"),'Sign now')
        stage='mascot finish click'
        const point=await run(`(()=>{
          const r=document.querySelector('.novaFace').getBoundingClientRect()
          return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}
        })()`)
        for(const type of ['mouseDown','mouseUp'])
          bar.webContents.sendInputEvent({type,button:'left',clickCount:1,...point})
      }else pickTarget()
      const expected=scenario==='dictation'?'review':'done'
      for(let i=0;i<180&&await phase()!==expected;i++){
        assert.notEqual(await phase(),'error')
        await wait(60)
      }
      assert.equal(await phase(),expected)
      assert(await run('fixture.stops===1&&!fixture.unexpected'))
      if(scenario==='dictation'){
        assert.equal(await run("document.querySelector('textarea').value"),phrase)
        await capture(bar,'recovery')
        await run("document.querySelector('.quickCancel').click()")
      }else{
        assert(!bar.isFocused())
        assert.match(await run("document.querySelector('.diveReceipt').textContent"),/Open Gmail in Chrome/)
        assert(!orb.isVisible())
        stage='Chrome destination'
        await verifyChrome()
      }
    }
    await hidden
    if(scenario==='command'){
      stage='mascot reset'
      await waitForMascot(orb,view=>view.state==='idle'&&!view.typed&&!view.status)
    }
    assert.equal(unavailable,1,'Only ordinary dictation should request a destination')
    assert.equal(launches,scenario==='command'?1:0)
    for(let i=0;i<50&&requests.length<3;i++)await wait(40)
    assert.deepEqual(requests.splice(0),['/api/local/status','/api/session','/api/session/release'])
    assert.equal(external,0)
  }
  mascot.destroy()
  finish(0,'Flow Dive passed with local WebRTC. Mascot clicks started and finished signing with visible captions. Dictation, interim text and cancel opened nothing. Duplicate finals opened exactly one Gmail URL in isolated offline Chrome.')
}).catch(error=>finish(1,stage+' '+error.message))
