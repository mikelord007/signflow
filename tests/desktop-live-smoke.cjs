// Disposable entry point on GitHub-hosted Windows only. The renderer, IPC,
// camera permission gate and WebRTC stack are the shipping implementation.
'use strict'
const {app,session}=require('electron')
const {once}=require('node:events')
const {existsSync,writeFileSync}=require('node:fs')
const path=require('node:path')
const assert=require('node:assert/strict')
const {configure}=require('./main.cjs')

function finish(code,message){
  writeFileSync(path.join(app.getPath('userData'),'result.txt'),message)
  app.exit(code)
}
const wait=ms=>new Promise(done=>setTimeout(done,ms))
const requests=[]
const greenTimes=[]
async function broker(request,visible){
  const route=new URL(request.url).pathname
  requests.push(route)
  if(route==='/api/session/release')return new Response(null,{status:204})
  if(!visible)return new Response(null,{status:403})
  if(route==='/api/local/status')return Response.json({remaining:2,expires:Date.now()+60000})
  if(route==='/api/session')return Response.json({secret:'fixture',lease:'fixture',ice:[]})
  return new Response(null,{status:404})
}

// Injected only into the parked, disposable renderer. Answer the actual
// offer locally, receive video, and admit the call via its data channel.
function installPeer(deliver){
  const f=window.fixture={tracks:[],starts:0,calls:0,deletes:0,frames:0,violations:0}
  const devices=navigator.mediaDevices
  const capture=devices.getUserMedia.bind(devices)
  devices.getUserMedia=async options=>{
    if(options.audio!==false||!options.video){f.violations++;throw Error('Expected video only')}
    const stream=await capture(options)
    f.tracks.push(...stream.getTracks())
    return stream
  }
  const append=document.head.append.bind(document.head)
  document.head.append=(...nodes)=>append(...nodes.filter(node=>node.rel!=='preconnect'))
  const local=window.fetch.bind(window)
  window.fetch=async(url,init)=>{
    const target=new URL(url)
    if(target.protocol==='app:'&&target.host==='signflow')return local(url,init)
    if(target.origin!=='https://api.sign-speak.com'){f.violations++;throw Error('Unexpected origin')}
    if(init.method==='DELETE'){
      f.deletes++
      f.peer.close()
      return new Response(null,{status:204})
    }
    if(init.method==='PATCH')return new Response(null,{status:204})
    if(target.pathname!=='/v1/realtime/calls'||init.method!=='POST'){
      f.violations++
      throw Error('Unexpected call')
    }
    f.calls++
    const peer=f.peer=new RTCPeerConnection({iceServers:[]})
    peer.ontrack=({track})=>{
      if(track.kind!=='video'){f.violations++;return}
      const sink=f.sink=document.createElement('video')
      sink.srcObject=new MediaStream([track])
      sink.muted=true
      sink.requestVideoFrameCallback(()=>f.frames++)
      void sink.play()
    }
    peer.ondatachannel=({channel})=>{
      if(channel.label!=='sign-speak-events'){f.violations++;return}
      channel.onmessage=event=>{
        if(JSON.parse(event.data).type==='slr.start')f.starts++
        else if(deliver&&JSON.parse(event.data).type==='slr.stop'){
          channel.send(JSON.stringify({type:'slr.transcript.done',item_id:'test',text:f.reading||'signflow example'}))
        }else f.violations++
      }
      // Keep the server waiting until the real bar confirms local capture.
      f.channel=channel
      f.admit=()=>channel.send(JSON.stringify({type:'session.admitted'}))
    }
    await peer.setRemoteDescription({type:'offer',sdp:init.body})
    await peer.setLocalDescription(await peer.createAnswer())
    if(peer.iceGatheringState!=='complete')await new Promise(resolve=>{
      peer.onicegatheringstatechange=()=>{if(peer.iceGatheringState==='complete')resolve()}
    })
    return new Response(peer.localDescription.sdp,{status:201,headers:{Location:target.href+'/fixture'}})
  }
  return window.quickBar?.localLive && !window.require && !window.platform
}

let stage='bootstrap'
const timeout=setTimeout(()=>finish(1,'Live smoke timed out during '+stage),38000)
app.whenReady().then(async()=>{
  assert(process.platform==='win32'&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted')
  const capture=require(path.join(process.env.GITHUB_WORKSPACE,'tests/windows-fixture.cjs'))
  assert(app.commandLine.hasSwitch('use-fake-device-for-media-stream'))
  let external=0
  const ses=session.fromPartition('signflow-bar',{cache:false})
  ses.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_details,done)=>{
    external++
    done({cancel:true})
  })
  const standby=[]
  app.on('browser-window-created',(_,win)=>{
    if(!win.isFocusable())standby.push(once(win,'ready-to-show').then(()=>win))
  })
  const mode=process.env.SIGNFLOW_COMET_TEST
  const edge=mode==='edge-button'||mode==='edge-repeat'
  const contextual=mode==='chrome-context'||mode==='native-context'
  const caps=mode==='tab-caps'||contextual
  const deliver=mode==='1'||edge||caps
  const {panel,openBar,pickTarget}=configure(broker)
  let resolutions=0
  if(contextual){
    await panel.loadURL('app://signflow/index.html')
    const pins=mode==='native-context'
    if(pins)assert(await panel.webContents.executeJavaScript("window.platform.pin({quote:'Tuesday at 10 AM or Thursday at 3 PM'})"))
    await panel.webContents.executeJavaScript("window.platform.context({once:true,scope:'"+(pins?'pins':'window')+"'})")
    require('./context-resolver.cjs').resolve=async({text,sources})=>{
      resolutions++
      assert.equal(sources.length,1)
      assert(sources[0].quote.includes('Thursday at 3 PM'))
      assert(!sources[0].quote.includes('Saturday'))
      return {decision:'resolved',intent:'refer',candidates:[
        {id:'a',source:'s1',quote:'Tuesday at 10 AM',occurrence:0},
        {id:'b',source:'s1',quote:'Thursday at 3 PM',occurrence:0}],
        fragments:[{replace:'the second one',ids:['b']}]}
    }
  }
  for(let i=0;i<2;i++){
    stage='preload '+(i+1)
    const bar=await standby[i]
    assert(bar&&!bar.isVisible()&&!bar.isFocused())
    const wc=bar.webContents
    assert(await wc.executeJavaScript('('+installPeer+')('+deliver+')'))
    await wait(180)
    assert.equal(await wc.executeJavaScript('fixture.tracks.length+fixture.calls'),0)
    // Loading the real editor also performs local readiness checks.
    // No window may mint a session before the activation gesture.
    if(contextual)assert(requests.every(path=>path==='/api/local/status'),'Unexpected startup call')
    else assert.equal(requests.length,3*i)
    stage='activation '+(i+1)
    const shown=once(bar,'show')
    const started=Date.now()
    if(caps){
      const {createShortcuts}=require('./shortcuts.cjs')
      const shortcuts=createShortcuts(require('electron').globalShortcut,pickTarget,()=>{})
      assert(await shortcuts.register('Double Caps Lock'),'Could not start Caps listener')
      app.once('will-quit',()=>shortcuts.close())
      writeFileSync(path.join(app.getPath('userData'),'caps-ready'),'')
    }else if(deliver)pickTarget()
    else assert.equal(openBar(),bar)
    await shown
    assert(!panel.isVisible()&&!bar.isFocused())
    stage='video '+(i+1)
    let ready=false,green=0,admitted=false
    for(let step=0;step<220;step++){
      const state=await wc.executeJavaScript(`({
        phase:document.querySelector('.quickBar')?.dataset.phase,
        failure:document.querySelector('.quickBar[data-phase=error] p')?.textContent,
        status:document.querySelector('.quickState span')?.textContent,
        color:getComputedStyle(document.querySelector('.quickBar')).backgroundColor,
        live:fixture.tracks.length===1&&fixture.tracks[0].kind==='video'&&fixture.tracks[0].readyState==='live',
        connected:fixture.channel?.readyState==='open',starts:fixture.starts,calls:fixture.calls,frames:fixture.frames,violations:fixture.violations
      })`)
      assert.equal(state.violations,0)
      stage='video '+(i+1)+' '+JSON.stringify(state)
      assert.notEqual(state.phase,'error',stage)
      if(state.phase==='signing'&&!admitted){
        assert(state.live&&state.starts===0&&state.status==='Sign now'&&state.color==='rgb(0, 115, 64)',stage)
        if(!green)green=Date.now()-started
        if(state.connected){
          await wc.executeJavaScript('fixture.admit()')
          admitted=true
        }
      }
      if(admitted&&state.phase==='signing'&&state.frames>0&&state.starts===1){
        assert(state.live&&state.calls===1&&state.status==='Sign now'&&state.color==='rgb(0, 115, 64)',stage)
        ready=true
        break
      }
      await wait(60)
    }
    assert(ready,stage)
    greenTimes.push(green)
    stage='camera preview '+(i+1)
    const shownPreview=await wc.executeJavaScript(`(()=>{
      const card=document.querySelector('.quickPreview')
      if(!card)return false
      const video=card.querySelector('video')
      const rect=card.getBoundingClientRect(),pill=document.querySelector('.quickPill').getBoundingClientRect()
      return rect.top>=0&&rect.bottom<pill.top&&rect.width===pill.width&&video.readyState>=2&&
        video.srcObject?.getVideoTracks()[0]===fixture.tracks[0]&&fixture.tracks.length===1&&
        !!card.querySelector('button[aria-label="Hide camera preview"]')
    })()`)
    assert(shownPreview,stage)
    assert.equal(bar.isFocusable(),false)
    if(!deliver&&i===0)await capture(bar,'sign-now')
    if(i===1&&!deliver){
      await wc.executeJavaScript("document.querySelector('.quickHide').click()")
      await wait(450)
      assert(await wc.executeJavaScript("!document.querySelector('.quickPreview')&&fixture.tracks[0].readyState==='live'&&fixture.starts===1"))
      assert.equal(bar.getBounds().height,86)
      await capture(bar,'preview-hidden')
      assert(await wc.executeJavaScript("!!document.querySelector('.quickPreviewNote')"))
    }
    if(deliver){
      stage='initial browser destination'
      const initial=await wc.executeJavaScript('window.quickBar.destination()')
      if(edge||caps){
        if(edge)assert(/^msedge - text field - replace 4 characters$/i.test(initial),stage)
        if(contextual){
          assert(initial,'Opening field not found')
          await wc.executeJavaScript("fixture.reading='I can do the second one. Could we meet online?'")
          await wait(1600)
        }
        stage=caps?'Caps tab switch':'Edge tab switch'
        const profile=app.getPath('userData')
        writeFileSync(path.join(profile,'switch-tabs'),'')
        while(!existsSync(path.join(profile,'finish-now')))await wait(40)
        if(contextual){
          const run=s=>wc.executeJavaScript(s)
          const until=async test=>{
            for(let n=0;n<120;n++){if(await run(test))return;await wait(60)}
            throw Error('Timed out: '+stage)
          }
          const press=async label=>{
            const btn="Array.from(document.querySelectorAll('button')).find(e=>e.innerText.trim()==="+JSON.stringify(label)+"&&!e.disabled)"
            stage='Press '+label;await until('!!'+btn)
            await run(btn+'.click()')
          }
          stage='context local source'
          await until("!!document.querySelector('.contextReview')")
          if(mode==='native-context')await run("document.querySelector('.contextReview input').click()")
          else{
            stage='UIA initial invitation'
            await until("document.querySelector('.contextReview textarea')?.value.includes('Thursday at 3 PM')")
            stage='UIA changed invitation'
            await until("document.querySelector('.sourceChange')?.innerText.includes('Message changed')")
          }
          assert.equal(resolutions,0)
          await press('Approve & resolve')
          stage='review protected time'
          await until("document.querySelector('mark')?.innerText==='Thursday at 3 PM'")
          await run("document.querySelector('summary').click()")
          assert(await run("document.querySelector('details p').innerText.includes('Thursday at 3 PM')"))
          await capture(bar,mode+'-review')
          // One fresh simulated take uses the same WebRTC fixture.
          await run("fixture.reading='Could you send me the meeting link?'")
          await press('Re-sign last sentence or selection')
          stage='second camera'
          await until("fixture.tracks.length===2 && fixture.channel.readyState==='open'&&document.querySelector('.quickFinish:enabled')!==null")
          await run('fixture.admit()')
          await until('fixture.starts===2')
          await wait(500)
          await run("document.querySelector('.quickFinish').click()")
          stage='corrected question'
          await until("document.querySelector('[aria-label=Translation]')?.value==='I can do Thursday at 3 PM. Could you send me the meeting link?'")
          await press('Undo')
          stage='undo preserves time'
          await until("document.querySelector('[aria-label=Translation]')?.value==='I can do Thursday at 3 PM. Could we meet online?'")
          assert.equal(requests.filter(x=>x==='/api/session').length,2)
          const closed=once(bar,'closed')
          await press('Insert text')
          await Promise.race([closed,wait(6000)])
          assert(bar.isDestroyed(),'Did not verify insertion')
          assert.equal(resolutions,1);assert.equal(external,0)
          return finish(0,mode+' · double Caps, approved excerpt, scripted model, re-sign, Undo and Insert')
        }
        assert(!await wc.executeJavaScript('window.quickBar.destination()'),'Opening target did not expire')
        assert(await wc.executeJavaScript("fixture.tracks[0].readyState==='live'&&fixture.starts===1"))
      }else{
        assert(/^comet - address bar/i.test(initial),stage)
        await wait(2300)
      }
      stage=edge||caps?mode:'repeat shortcut to finish in Comet'
      const hidden=once(bar,'hide')
      if(mode==='edge-button')await wc.executeJavaScript('document.querySelector(".quickFinish").click()')
      else if(!caps)pickTarget()
      if(caps){
        // A five-second fallback dismissal also hides the window. Ensure
        // it was real insertion, never review or shortcut recovery.
        for(let i=0;i<160&&bar.isVisible();i++){
          const phase=await wc.executeJavaScript("document.querySelector('.quickBar')?.dataset.phase")
          if(phase==='review'||phase==='error')
            throw Error('Unexpected '+phase+' after double Caps. Initial field '+(initial?'found':'missing'))
          await wait(50)
        }
        assert(!bar.isVisible(),'Repeated double Caps never closed the bar')
      }
      await hidden
      assert.deepEqual(requests,['/api/local/status','/api/session','/api/session/release'])
      assert.equal(external,0)
      return finish(0,stage+' reached green, received video and closed with one session request.')
    }
    stage='cancel '+(i+1)
    const hidden=once(bar,'hide')
    const stopped=await wc.executeJavaScript(`(()=>{
      document.querySelector('.quickCancel').click()
      return fixture.tracks.every(t=>t.readyState==='ended')&&fixture.deletes===1&&fixture.starts===1
    })()`)
    assert(stopped,'Cancel failed to stop capture or close the call')
    await hidden
    for(let j=0;j<50&&requests.length<3*(i+1);j++)await wait(40)
    assert.deepEqual(requests.slice(3*i),['/api/local/status','/api/session','/api/session/release'])
    assert.equal(external,0)
  }
  clearTimeout(timeout)
  finish(0,'Two shortcuts reached green Sign now before admission ('+greenTimes.join(', ')+' ms with a synthetic camera), received local WebRTC video, canceled and released once each.')
}).catch(error=>finish(1,stage+' '+error.message))
