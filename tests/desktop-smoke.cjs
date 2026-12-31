'use strict'
const {app, BrowserWindow,safeStorage} = require('electron')
const {once} = require('node:events')
const {performance} = require('node:perf_hooks')
const {mkdirSync,writeFileSync} = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const {configure} = require('./main.cjs')
function finish(code, text) {
  writeFileSync(path.join(app.getPath('userData'), 'result.txt'), text)
  app.exit(code)
}
const timeout = setTimeout(() => finish(1, 'Renderer timeout'), 24000)
app.whenReady().then(async () => {
  const {liveProfile,launchService}=require('./service-client.cjs')
  const {connectShared}=require('./local-proxy.cjs')
  const user=app.getPath('userData')
  const appDir=path.join(user,'resources','app')
  mkdirSync(appDir,{recursive:true})
  writeFileSync(path.join(appDir,'signing-origin.txt'),'https://fixture.example')
  const profile=liveProfile(user,safeStorage,appDir)
  assert.equal(profile.setup(),'shared')
  let network=0
  const shared=connectShared(profile.read().sharedOrigin,()=>{network++;throw Error('Unexpected request')})
  // No real camera or remote service during the offline paint checks.
  const auto=path.join(user,'quick-sign.txt')
  writeFileSync(auto,'no')
  const {panel, page, openBar, prepareBar} = configure((request,visible,lifetime)=>
    lifetime?new Response(null,{status:403}):shared(request,visible),profile)
  const wc = panel.webContents
  let issue
  wc.on('render-process-gone', (event, details) => { issue = details })
  for (const file of ['index.html','style.css','app.js','framing.js','inter.woff2']) {
    const response = await wc.session.fetch(new URL(file, page).href)
    assert(response.ok && (await response.arrayBuffer()).byteLength, 'Asset missing ' + file)
  }
  try {
    await panel.loadURL(page)
  } catch (error) {
    // Distinguish a host sandbox limitation from a broken application route.
    // No preload, no app protocol, same Chromium renderer isolation.
    const blank = new BrowserWindow({show:false, webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}})
    let control
    blank.webContents.on('render-process-gone', (event, details) => { control = details })
    await blank.loadURL('data:text/plain,Renderer%20control').catch(()=>{})
    await new Promise(done => setTimeout(done, 400))
    if (issue || control) return finish(1, 'Bundle assets passed. Renderer failures ' + JSON.stringify({issue,control}))
    throw error
  }
  const prefs = wc.getLastWebPreferences()
  assert(prefs.sandbox && prefs.contextIsolation && !prefs.nodeIntegration)
  assert.equal(panel.isVisible(), false)
  const result = await wc.executeJavaScript("(" + async function check() {
    await new Promise(done => setTimeout(done, 300))
    return {
      origin: location.origin,
      platform: window.platform?.name,
      noNode: !window.require && !window.process,
      target: await window.platform.target().then(()=>true,()=>false),
      insert: await window.platform.insert('untargeted text'),
      desktop: document.body.classList.contains('sfDesktop'),
      firstLaunch: !!document.querySelector('.tour[open] .sfHello'),
      controls: document.querySelectorAll('button').length,
      css: document.styleSheets.length
    }
  } + ")()")
  const detected=await wc.executeJavaScript(`new Promise((done,fail)=>{
    const worker=new Worker('./framing.js')
    worker.onerror=()=>fail(new Error('Framing worker failed to start'))
    worker.onmessage=event=>{worker.terminate();done(event.data.length)}
    worker.postMessage({pixels:new Uint8Array(192*144),width:192,height:144})
  })`)
  assert.equal(detected,0)
  assert.equal(await wc.executeJavaScript('window.platform.signingModel()'),'iris.5.view')
  assert.equal(await wc.executeJavaScript('window.platform.effectiveModel()'),'')
  for(const model of ['iris.5.gaze','iris.5.glimpse','iris.5.glance','iris.5.view']){
    assert.equal(await wc.executeJavaScript('window.platform.signingModel("'+model+'")'),model)
    assert.equal(await wc.executeJavaScript('window.platform.signingModel()'),model)
  }
  assert.equal(await wc.executeJavaScript('window.platform.autoFrame()'),true)
  assert.equal(await wc.executeJavaScript('window.platform.autoFrame(false)'),false)
  assert.equal(await wc.executeJavaScript('window.platform.autoFrame(true)'),true)
  assert.equal(result.origin, 'app://signflow')
  assert.equal(result.platform, 'Windows')
  assert(result.desktop&&result.firstLaunch, 'Expected the redesigned Windows welcome screen')
  assert(result.noNode && !result.target && !result.insert && result.controls > 0 && result.css > 0, JSON.stringify(result))
  // Offline, isolated test process. No keyboard registration, field capture,
  // media access or provider. Exercise native show and paint twice.
  assert.equal(await wc.executeJavaScript('window.platform.preview()'),true)
  assert.equal(await wc.executeJavaScript('window.platform.preview(false)'),false)
  assert.equal(await wc.executeJavaScript('window.platform.preview()'),false)
  assert.equal(await wc.executeJavaScript('window.platform.preview(true)'),true)
  assert.equal(await wc.executeJavaScript('window.platform.dismissSeconds()'),5)
  assert.equal(await wc.executeJavaScript('window.platform.dismissSeconds(3)'),3)
  assert.equal(await wc.executeJavaScript('window.platform.dismissSeconds()'),3)
  assert.equal(await wc.executeJavaScript('window.platform.localLive'),true)
  assert.equal(await wc.executeJavaScript('window.platform.liveSetup()'),'shared')
  assert.equal(await wc.executeJavaScript("window.platform.liveSetup({key:'fixture-offline-only',confirmed:true,takes:'6'})"),'failed')
  assert.equal(await wc.executeJavaScript("fetch('app://signflow/api/local/status',{method:'POST'}).then(r=>r.json()).then(s=>s.remaining)"),null)
  assert.equal(network,0)
  // Simulate an encrypted owner profile from a previous release. Only the
  // test's main process can create it. Query the installed service offline.
  writeFileSync(path.join(user,'signing.dat'),safeStorage.encryptString(JSON.stringify({
    key:'fixture-offline-only',confirmed:true,takes:'6'
  })))
  assert.equal(profile.setup(),'configured')
  let serviceTime=Date.now(),renewals=0
  const installed=await launchService(profile.read(),()=>{
    renewals++
    return profile.read()
  },undefined,()=>serviceTime)
  try{
    const check=async()=>{
      const status=await installed.proxy(new Request('app://signflow/api/local/status',{method:'POST'}),false)
      assert.equal(status.status,200)
      const body=await status.json()
      assert.equal(body.remaining,6)
      return body
    }
    // Simulate resuming after the helper expired. Editor and bar share
    // one fresh helper, with the same ledger and no paid requests.
    serviceTime=(await check()).expires+1
    assert.equal(renewals,0)
    await Promise.all([check(),check()])
    assert.equal(renewals,1)
  }finally{installed.stop()}
  assert.equal(await wc.executeJavaScript('window.platform.liveSetup(null)'),'saved')
  assert.equal(profile.setup(),'shared-disabled')
  assert.equal(await wc.executeJavaScript("window.platform.liveSetup('shared')"),'saved')
  assert.equal(profile.setup(),'shared')
  writeFileSync(auto,'yes')
  const timings=[]
  for (let attempt=0; attempt<2; attempt++) {
    // Exercise the exact hidden-to-active handoff with the offline renderer.
    const standby=attempt===0 ? await prepareBar() : null
    if(attempt===0)assert(standby&&!standby.isVisible()&&!standby.isFocused())
    const started=performance.now()
    const bar=openBar()
    if(standby)assert.equal(bar,standby)
    assert(!bar.isFocusable()&&!bar.isVisible())
    await once(bar,'show')
    timings.push((standby?'preloaded ':'cold ')+(performance.now()-started).toFixed(1)+' ms')
    assert(!panel.isVisible())
    const contents=bar.webContents
    const first=await contents.executeJavaScript(`({
      isolated: ['onRepeat','onDestination','preview','dismiss','pending','destination','recover'].every(
        name=>typeof window.quickBar?.[name]==='function') && window.quickBar.localLive && !window.platform && !window.require,
      controls: document.querySelectorAll('.quickBar button').length
    })`)
    assert(first.isolated && first.controls>=2, 'Bar missing controls or isolation')
    // Inspect the compositor output in memory. DOM layout alone cannot detect
    // a transparent first frame that stays empty until the user resizes it.
    let painted=false
    for(let i=0;i<30&&!painted;i++) {
      const pixels=(await contents.capturePage()).toBitmap()
      let dark=0,light=0
      for(let j=0;j<pixels.length;j+=4) {
        if(pixels[j+3]<200)continue
        if(pixels[j+1]<50)dark++
        if(pixels[j+1]>180)light++
      }
      painted=dark>500&&light>20
      if(!painted)await new Promise(done=>setTimeout(done,50))
    }
    assert(painted,'Empty floating bar')
    const hidden=once(bar,'hide')
    if(attempt===0){
      // Suppress the automatic next preload so the second test stays cold.
      await wc.executeJavaScript('window.platform.autoSign(false)')
      await contents.executeJavaScript("document.querySelector('.quickCancel').click()")
    }
    else {
      // An idle offline error must dismiss itself with the saved delay.
      assert.equal(await contents.executeJavaScript("document.querySelector('.quickBar').dataset.phase"),'error')
    }
    await hidden
    if(attempt===1)assert(performance.now()-started>=2900,'Prompt dismissed prematurely')
  }
  clearTimeout(timeout)
  assert.equal(network,0)
  finish(0, 'Shared startup, encrypted profile migration, installed service status, Electron sandbox, preload, destination guards and preloaded and cold offline bar paints passed. Open to show (one sample each): '+timings.join(', '))
}).catch(e => finish(1, e.stack))
