'use strict'
const {app, BrowserWindow} = require('electron')
const {writeFileSync} = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const {configure} = require('./main.cjs')
function finish(code, text) {
  writeFileSync(path.join(app.getPath('userData'), 'result.txt'), text)
  app.exit(code)
}
const timeout = setTimeout(() => finish(1, 'Renderer timeout'), 14000)
app.whenReady().then(async () => {
  const {panel, page} = configure()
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
  clearTimeout(timeout)
  finish(0, 'Hidden Electron renderer, preload and destination guards passed.')
}).catch(e => finish(1, e.stack))
