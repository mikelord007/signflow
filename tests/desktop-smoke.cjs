'use strict'
const {app, BrowserWindow,safeStorage} = require('electron')
const {once} = require('node:events')
const {performance} = require('node:perf_hooks')
const {writeFileSync} = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const {configure} = require('./main.cjs')
function finish(code, text) {
  writeFileSync(path.join(app.getPath('userData'), 'result.txt'), text)
  app.exit(code)
}
const timeout = setTimeout(() => finish(1, 'Renderer timeout'), 24000)
app.whenReady().then(async () => {
  const {panel, page, openBar, prepareBar} = configure()
  const wc = panel.webContents
  let issue
  wc.on('render-process-gone', (event, details) => { issue = details })
  for (const file of ['index.html','style.css','app.js','inter.woff2']) {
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
      controls: document.querySelectorAll('button').length,
      css: document.styleSheets.length
    }
  } + ")()")
  assert.equal(result.origin, 'app://signflow')
  assert.equal(result.platform, 'Windows')
  assert(result.noNode && !result.target && !result.insert && result.controls > 0 && result.css > 0, JSON.stringify(result))
  // Offline, isolated test process. No keyboard registration, field capture,
  // media access or provider. Exercise native show and paint twice.
  assert.equal(await wc.executeJavaScript('window.platform.preview()'),false)
  assert.equal(await wc.executeJavaScript('window.platform.preview(true)'),true)
  assert.equal(await wc.executeJavaScript('window.platform.preview()'),true)
  assert.equal(await wc.executeJavaScript('window.platform.preview(false)'),false)
  assert.equal(await wc.executeJavaScript('window.platform.dismissSeconds()'),5)
  assert.equal(await wc.executeJavaScript('window.platform.dismissSeconds(3)'),3)
  assert.equal(await wc.executeJavaScript('window.platform.dismissSeconds()'),3)
  // Drive the real encrypted settings bridge in a disposable profile. The
  // companion is queried only for local status, never a recognition session.
  assert.equal(await wc.executeJavaScript('window.platform.liveSetup()'),'practice')
  assert.equal(await wc.executeJavaScript("window.platform.liveSetup({key:'fixture-offline-only',confirmed:true,takes:'6'})"),'saved')
  const {liveProfile,launchService}=require('./service-client.cjs')
  const profile=liveProfile(app.getPath('userData'),safeStorage)
  assert.equal(profile.setup(),'configured')
  const installed=await launchService(profile.read())
  try{
    const status=await installed.proxy(new Request('app://signflow/api/local/status',{method:'POST'}),false)
    assert.equal(status.status,200)
    assert.equal((await status.json()).remaining,6)
  }finally{installed.stop()}
  assert.equal(await wc.executeJavaScript('window.platform.liveSetup(null)'),'saved')
  assert.equal(profile.setup(),'practice')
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
        name=>typeof window.quickBar?.[name]==='function') && !window.quickBar.localLive && !window.platform && !window.require,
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
    if(attempt===0)await contents.executeJavaScript("document.querySelector('.quickCancel').click()")
    else {
      // An idle offline error must dismiss itself with the saved delay.
      assert.equal(await contents.executeJavaScript("document.querySelector('.quickBar').dataset.phase"),'error')
    }
    await hidden
    if(attempt===1)assert(performance.now()-started>=2900,'Prompt dismissed prematurely')
  }
  clearTimeout(timeout)
  finish(0, 'Encrypted first-run setup, installed service status, Electron sandbox, preload, destination guards and preloaded and cold offline bar paints passed. Open to show (one sample each): '+timings.join(', '))
}).catch(e => finish(1, e.stack))
