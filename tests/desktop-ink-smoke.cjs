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
const phrase='Click Send'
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
  // Ordinary navigation no longer requires review. Exercise the actual
  // Nova path with an inert WinForms button whose label needs approval.
  // Intercept the service boundary before starting. Never transmit a frame.
  const nova=require('./nova.cjs')
  const native=nova.native
  dive.interpret=dive.launch=()=>assert.fail('Unexpected catalog action')
  let snapshot,frame,approved,invoked=false,verified=false,confirmed=false
  async function target(signal){
    const marker=await ink.locate('Send',signal)
    const [x,y,w,h,window,pid]=marker.split(',')
    assert.equal(pid,fixture)
    if(snapshot)assert.equal(marker,snapshot)
    snapshot=marker
    return {x:Number(x)+Number(w)/2,y:Number(y)+Number(h)/2,window:window+','+pid}
  }
  nova.native=async(data,signal)=>{
    stage='Nova native '+data.op
    const button=await target(signal)
    if(data.op==='look'){
      const seen=await native(data,signal)
      assert.equal(seen.window,button.window)
      frame=seen
      return seen
    }
    assert.equal(data.kind,'click')
    assert.equal(data.window,button.window)
    assert(Math.abs(data.x-button.x)<=4&&Math.abs(data.y-button.y)<=4)
    if(data.op==='prepare'){
      const proposal=await native(data,signal)
      assert.equal(proposal.control,'Send')
      assert.equal(proposal.window,button.window)
      approved=proposal.stamp
      return proposal
    }
    assert.equal(data.op,'apply')
    assert(confirmed&&approved&&!invoked&&overlay.isDestroyed())
    assert.equal(data.stamp,approved)
    invoked=true
    return native(data,signal)
  }
  globalThis.fetch=async(url,options)=>{
    const route=new URL(url).pathname
    stage='Nova simulated '+route
    assert.equal(options.method,'POST')
    if(route==='/desktop/status')return Response.json({},{headers:{'X-SignFlow-Nova':'1'}})
    assert.equal(route,'/desktop/nova')
    const request=JSON.parse(options.body)
    stage='Nova simulated '+request.op
    assert.equal(request.goal,phrase)
    assert(frame?.image&&request.image===frame.image,'Expected a local display observation')
    if(request.op==='verify'){
      assert(invoked&&existsSync(clicked))
      verified=true
      return Response.json({complete:true,show:false})
    }
    assert.equal(request.op,'plan')
    if(invoked){
      await until(()=>existsSync(clicked))
      return Response.json({answer:'[DONE] Fixture clicked.'})
    }
    assert.equal(++proposals,1)
    const button=await target(options.signal)
    return Response.json({actions:[{type:'click',button:'left',
      x:Math.floor((button.x-frame.left)*frame.w/frame.width),
      y:Math.floor((button.y-frame.top)*frame.h/frame.height)}]})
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
  stage='locate WinForms button and enter review'
  await until(async()=>await phase()==='review')
  assert.match(await run("document.querySelector('.novaConfirm li,.diveReview li')?.textContent"),/^Send or share information · Send/)
  stage='review focus'
  assert(!bar.isFocusable()&&!bar.isFocused())
  stage='ink preview'
  assert(overlay.isVisible()&&!overlay.isFocused()&&!overlay.isFocusable())
  await until(()=>overlay.webContents.executeJavaScript(
    "!!document.querySelector('.ink[data-kind=click] .inkMark')&&document.querySelector('.inkLabel')?.textContent==='Nova'"))
  assert(snapshot&&approved&&!invoked&&!existsSync(clicked))
  await capture(bar,typed?'typed-proposal':'signed-proposal')
  stage='review Confirm'
  assert.equal(await run("document.querySelector('.quickPrimary')?.textContent"),'Confirm')
  // The review is mounted before the ResizeObserver commits its native
  // bounds. Only the expanded typed window can accept the confirmation.
  await until(async()=>bar.getBounds().width>200&&await run("!!document.querySelector('.quickPrimary:enabled')"))
  confirmed=true
  stage='native revalidation after review'
  await run("document.querySelector('.quickPrimary').click()")
  await until(async()=>{
    const current=await phase()
    if(current==='error')throw Error('Confirmation failed: '+await run('document.body.innerText'))
    return verified&&current===(typed?'done':'signing')
  }).catch(async error=>{
    throw Error(error.message+'; invoked='+invoked+' clicked='+existsSync(clicked)+' verified='+verified+
      ' phase='+await phase()+' width='+bar.getBounds().width)
  })
  assert(invoked&&overlay.isDestroyed()&&!bar.isFocused())
  assert.equal(proposals,1)
  assert.equal(external,0)
  assert(existsSync(clicked))
  if(typed)assert.equal(signingRequests,0)
  else assert(await run("document.querySelector('.novaLive .novaTurns')?.innerText.includes('Fixture clicked.')"))
  finish(0,'Verified staged '+(typed?'typed':'signed')+' Nova reviewed a visible overlay and clicked once in the foreground WinForms fixture.')
}).catch(error=>finish(1,stage+' '+error.message))
