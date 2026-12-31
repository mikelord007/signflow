// Disposable stage only. Model and remote peer are simulated. The shipped
// renderer, IPC, native locator, overlay and reviewed invocation are real.
'use strict'
const {app,session,globalShortcut}=require('electron')
const {once}=require('node:events')
const {writeFileSync,existsSync}=require('node:fs')
const {join}=require('node:path')
const assert=require('node:assert/strict')
const {configure,initMascot}=require('./main.cjs')
const dive=require('./dive.cjs')
const ink=require('./ink.cjs')
const wait=ms=>new Promise(done=>setTimeout(done,ms))
const profile=app.getPath('userData')
const clicked=join(profile,'clicked')
const phrase='Click Settings'
const typed=process.env.SIGNFLOW_FIXTURE_INPUT==='typed'
let stage='startup',external=0,proposals=0,signingRequests=0
function finish(code,detail){
  writeFileSync(join(profile,'result.txt'),detail)
  app.exit(code)
}
async function until(check){
  for(let i=0;i<200;i++){
    if(await check())return
    await wait(50)
  }
  throw Error('Timed out')
}
async function broker(request,visible){
  signingRequests++
  const route=new URL(request.url).pathname
  if(route==='/api/session/release')return new Response(null,{status:204})
  if(visible&&route==='/api/local/status')return Response.json({remaining:1,expires:Date.now()+60000})
  if(visible&&route==='/api/session')return Response.json({secret:'fixture',lease:'fixture',ice:[]})
  return new Response(null,{status:403})
}
function installPeer(text){
  const local=window.fetch.bind(window)
  const append=document.head.append.bind(document.head)
  document.head.append=(...nodes)=>append(...nodes.filter(n=>n.rel!=='preconnect'))
  window.fetch=async(url,init)=>{
    const target=new URL(url)
    if(target.protocol==='app:'&&target.host==='signflow')return local(url,init)
    if(target.origin!=='https://api.sign-speak.com')throw Error('Unexpected endpoint')
    if(init.method==='PATCH')return new Response(null,{status:204})
    if(init.method==='DELETE'){window.peer.close();return new Response(null,{status:204})}
    if(init.method!=='POST'||target.pathname!=='/v1/realtime/calls')throw Error('Unexpected request')
    const peer=window.peer=new RTCPeerConnection({iceServers:[]})
    peer.ondatachannel=({channel})=>{
      channel.onmessage=event=>{
        const {type}=JSON.parse(event.data)
        if(type==='slr.start')window.started=true
        if(type==='slr.stop')channel.send(JSON.stringify({type:'slr.transcript.done',item_id:'turn',text}))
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
  return window.quickBar?.localLive&&!window.require
}
setTimeout(()=>finish(1,stage+' timeout'),44000)
app.whenReady().then(async()=>{
  assert(process.platform==='win32'&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted')
  const capture=require(join(process.env.GITHUB_WORKSPACE,'tests/windows-fixture.cjs'))
  assert(app.commandLine.hasSwitch('use-fake-device-for-media-stream')&&profile.toLowerCase()===process.cwd().toLowerCase())
  const fixture=process.env.SIGNFLOW_FIXTURE_PID
  assert.equal(fixture,String(process.ppid))
  dive.interpret=async value=>{
    assert.equal(value,phrase)
    proposals++
    return {kind:'click',control:'Settings',style:'circle'}
  }
  dive.launch=()=>assert.fail('Unexpected launch')
  const locate=ink.locate
  let snapshot,observedFocus=false,invoked=false
  ink.locate=async(control,signal,verify)=>{
    assert.equal(control,'Settings')
    assert.equal(verify,snapshot)
    if(verify){
      assert(observedFocus&&!invoked)
      assert.equal(verify.split(',')[5],fixture)
      assert(!overlay||overlay.isDestroyed())
      invoked=true
    }
    const result=await locate(control,signal,verify)
    assert.equal(result.split(',')[5],fixture)
    snapshot=result
    return result
  }
  const barSession=session.fromPartition('signflow-bar',{cache:false})
  const inkSession=session.fromPartition('signflow-ink',{cache:false})
  for(const ses of [barSession,session.fromPartition('persist:signflow')]){
    ses.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},(_,done)=>{
      external++
      done({cancel:true})
    })
  }
  let standby,overlay
  app.on('browser-window-created',(_,win)=>{
    if(win.webContents.session===barSession)standby=once(win,'ready-to-show').then(()=>win)
    if(win.webContents.session===inkSession)overlay=win
  })
  const {startDive,pickTarget,syncTypedShortcut}=configure(broker)
  stage='standby'
  await until(()=>!!standby)
  const bar=await standby
  const run=js=>bar.webContents.executeJavaScript(js)
  const phase=()=>run("document.querySelector('.quickBar')?.dataset.phase")
  if(typed){
    stage='keyboard prompt'
    const mascot=initMascot()
    mascot.show()
    await until(mascot.visible)
    syncTypedShortcut()
    assert(globalShortcut.isRegistered('Ctrl+Shift+Alt+Space'))
    writeFileSync(join(profile,'hotkey-ready'),'ready')
    await until(async()=>await phase()==='typing')
    stage='window focus'
    await until(()=>bar.isFocused())
    stage='textarea autofocus'
    await until(()=>run("document.activeElement.matches('.diveReview textarea')"))
    stage='keyboard input'
    await bar.webContents.insertText(phrase)
    await until(()=>run("document.querySelector('.diveReview textarea').value==="+JSON.stringify(phrase)))
    assert.equal(proposals,0)
    bar.webContents.sendInputEvent({type:'keyDown',keyCode:'Enter'})
    bar.webContents.sendInputEvent({type:'keyUp',keyCode:'Enter'})
  }else{
    assert(await run('('+installPeer+')('+JSON.stringify(phrase)+')'))
    await wait(200)
    stage='local recognition'
    assert(startDive())
    await until(async()=>await phase()==='signing'&&await run('window.started'))
    assert(!bar.isFocused())
    pickTarget()
  }
  stage='locate WinForms Settings and enter review'
  await until(async()=>await phase()==='review')
  assert.equal(await run("document.querySelector('.diveReview li')?.textContent"),phrase,await run('document.body.innerText'))
  stage='review focus'
  assert(!bar.isFocusable()&&!bar.isFocused())
  observedFocus=true
  stage='ink preview'
  assert(overlay.isVisible()&&!overlay.isFocused()&&!overlay.isFocusable())
  await until(()=>overlay.webContents.executeJavaScript(
    "!!document.querySelector('.ink[data-kind=click] .inkMark')&&document.querySelector('.inkLabel')?.textContent==='Settings'"))
  assert(snapshot&&!invoked&&!existsSync(clicked))
  await capture(bar,typed?'typed-proposal':'signed-proposal')
  stage='review Run'
  assert.equal(await run("document.querySelector('.diveReview .quickPrimary')?.textContent"),'Run')
  await run("document.querySelector('.diveReview .quickPrimary').click()")
  stage='native revalidation after review'
  await until(async()=>['done','error'].includes(await phase()))
  assert.equal(await phase(),'done','Reviewed click failed. Bar still focused: '+bar.isFocused()+'; '+await run('document.body.innerText'))
  assert(invoked&&overlay.isDestroyed()&&!bar.isFocused())
  assert.equal(proposals,1)
  assert.equal(external,0)
  await until(()=>existsSync(clicked))
  if(typed)assert.equal(signingRequests,0)
  finish(0,'Verified staged '+(typed?'typed':'signed')+' Flow Dive reviewed a visible Settings overlay and had focus on WinForms before invoking once.')
}).catch(error=>finish(1,stage+' '+error.message))
