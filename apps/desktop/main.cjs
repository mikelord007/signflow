'use strict'
const { app, safeStorage, BrowserWindow, globalShortcut, ipcMain, Menu, protocol, session, Tray } = require('electron')
const { spawn } = require('node:child_process')
const { readFileSync, writeFileSync } = require('node:fs')
const path = require('node:path')
const { shortcutName, safeText, doubleCaps, parseTarget, barBounds, canDock, dockPanel } = require('./guard.cjs')
const { createShortcuts, helperLines } = require('./shortcuts.cjs')

const page = 'app://signflow/index.html'
const localLive = process.argv.includes('--signflow-local-live')
let localProxy
const {signingModels}=require('./local-proxy.cjs')
const {liveProfile,launchService}=require('./service-client.cjs')
let service,setupFailed=false,restartPending=false
const icon = path.join(__dirname, 'icon.ico')
const pref = path.join(app.getPath('userData'), 'shortcut.txt')
let panel, tray, capture, shortcuts, quitting = false, inserting = false
let manualPlacement = false

app.enableSandbox()
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: {
  standard: true, secure: true, supportFetchAPI: true, corsEnabled: true
} }])
app.setAppUserModelId('org.signflow.desktop')
function start() {
  if (!app.requestSingleInstanceLock()) return app.quit()
  app.on('second-instance', () => panel && show())
  app.on('before-quit', () => shortcuts?.close())
  app.on('before-quit', () => { quitting = true; bar?.lifetime.abort(); discardStandby(); reset(); globalShortcut.unregisterAll() })
  const profile=liveProfile(app.getPath('userData'),safeStorage)
  app.once('before-quit',()=>service?.stop())
  app.whenReady().then(async()=>{
    let proxy
    try {
      if (localLive) proxy=await require('./local-proxy.cjs').connectLauncher(process.env)
      else {
        const packet=profile.read()
        if (packet?.sharedOrigin) proxy=require('./local-proxy.cjs').connectShared(packet.sharedOrigin)
        else if (packet) {
          service=await launchService(packet)
          if (quitting) return service.stop()
          proxy=service.proxy
        }
      }
    } catch {
      // Invalid local settings must not prevent practice or access to setup.
      setupFailed=true
    }
    configure(proxy,profile)
    activate()
    if (proxy) {
      panel.on('page-title-updated', e => e.preventDefault())
      panel.setTitle('SignFlow')
    }
    panel.once('ready-to-show', () => { if (!bar && !capture) show() })
    return panel.loadURL(page)
  }).catch(() => app.exit(1))
}

// Only claim Escape during a shortcut. The non-activating pill won't
// receive keyboard events while the destination keeps keyboard focus.
let escape
function releaseEscape() {
  if (!escape) return
  escape = undefined
  globalShortcut.unregister('Escape')
}
function watchEscape() {
  const cancel = () => {
    if (escape !== cancel) return
    if (bar) cancelBar()
    else reset()
  }
  try {
    if (globalShortcut.register('Escape', cancel)) escape = cancel
  } catch { /* Another app may own Escape. The cross and shortcut still work. */ }
}

function reset() {
  if (!bar) releaseEscape()
  const old = capture
  capture = undefined
  if (old) {
    clearTimeout(old.timer)
    old.identify()
    old.process.kill()
  }
}

function show() {
  if (bar) return cancelBar(true)
  if (capture && !capture.label) reset()
  if (panel.isMinimized()) panel.restore()
  panel.show()
  panel.focus()
}

function placeBeside(field) {
  // Camera access is restricted to the visible panel. Hiding it cancels
  // capture. Never reposition a visible panel, even after a new shortcut.
  if (!field || !canDock(panel,manualPlacement)) return
  try {
    const { screen } = require('electron')
    const rect = screen.screenToDipRect(null, field)
    const area = screen.getDisplayMatching(rect).workArea
    const next = dockPanel(panel.getBounds(), area, rect)
    if (next) {
      panel.setMinimumSize(Math.min(348,area.width), Math.min(440,area.height))
      panel.setBounds(next)
    }
  } catch { /* Geometry is optional. Keep the panel where the user left it. */ }
}

// 0.5.0 wrote "no" for a disabled shortcut or unchecked remember box,
// and "ask" for a privacy reset. Honor both. Only missing settings default on.
const autoSign=value=>preference('quick-sign.txt',value)
const sounds=value=>preference('quick-sounds.txt',value)
// Preview stays on until explicitly hidden. Preserve all prior opt-outs.
const preview=value=>preference('quick-preview.txt',value)
const autoFrame=value=>preference('quick-frame.txt',value)
let effectiveModel=''
function signingModel(value){
  const file=path.join(app.getPath('userData'),'signing-model.txt')
  if(value!==undefined){
    if(!signingModels.includes(value))throw Error('Unsupported signing model')
    writeFileSync(file,value)
    return value
  }
  try{
    const saved=readFileSync(file,'utf8').trim()
    if(signingModels.includes(saved))return saved
  }catch{ /* First launch or unreadable preference. */ }
  return 'iris.5.view'
}
function dismissSeconds(value) {
  const allowed=[0,3,5,10,15,30,60]
  const file=path.join(app.getPath('userData'),'quick-dismiss.txt')
  if (allowed.includes(value)) writeFileSync(file,String(value))
  try {
    const raw=readFileSync(file,'utf8').trim()
    return allowed.find(seconds=>String(seconds)===raw)??5
  } catch { return 5 }
}
let bar, standby, editorCapturing=false
function preference(name,value) {
  const file=path.join(app.getPath('userData'),name)
  if (typeof value === 'boolean') writeFileSync(file,value?'yes':'no')
  try { return readFileSync(file,'utf8').trim()==='yes' }
  catch (error) { return error.code==='ENOENT' }
}
function secureWindow(win) {
  const wc=win.webContents
  wc.on('will-navigate',e=>e.preventDefault())
  wc.on('will-attach-webview',e=>e.preventDefault())
  wc.setWindowOpenHandler(()=>({action:'deny'}))
}
function trusted(win,sender) {
  return !!win&&!win.isDestroyed()&&sender===win.webContents&&sender.getURL()===page
}
function barEvent(event,item=bar) {
  return item&&trusted(item.win,event.sender)&&event.senderFrame===event.sender.mainFrame
}
// During review only an explicit hotkey authorizes a fresh snapshot. Start
// the helper at the key event, before requesting the edited draft via IPC.
const destinationKey='Alt+Shift+Z'
function disarm(item) {
  if (!item.hotkey) return
  item.hotkey=undefined
  globalShortcut.unregister(destinationKey)
}
// Keep the unsent draft in its existing renderer for a bounded recovery
// window. Only an explicit destination shortcut can initiate insertion.
function dismissReview(item) {
  if (!item.ready||!item.expanded||!item.hotkey||item.recovery||item.dismissed||
      !item.win.isVisible()||capture?.label||inserting||quitting||!item.dismissSeconds) return false
  reset()
  releaseEscape()
  item.dismissed=true
  item.win.hide()
  item.timeout=setTimeout(()=>disposeBar(item),120000)
  return true
}
function pending(item,enabled) {
  if (enabled!==true) {
    disarm(item)
    if (item.recovery&&!item.recovery.used) {
      reset()
      item.recovery=undefined
    }
    return false
  }
  if (!item.ready||!item.expanded||item.recovery||inserting||quitting) return false
  if (item.hotkey) return true
  const trigger=()=>{
    if (bar!==item||item.hotkey!==trigger||item.canceled||inserting||quitting) return
    disarm(item)
    reset()
    item.recovery={snapshot:captureTarget(),used:false}
    if (item.dismissed) {
      clearTimeout(item.timeout)
      item.dismissed=false
      watchEscape()
      item.win.showInactive()
    }
    item.win.webContents.send('signflow:destination')
  }
  try {
    if (!globalShortcut.register(destinationKey,trigger)) return false
  } catch { return false }
  item.hotkey=trigger
  return true
}
async function recover(item,text) {
  const attempt=item.recovery
  if (!attempt||attempt.used) return false
  attempt.used=true
  const rec=attempt.snapshot
  try {
    if (!rec||!safeText(text)) return false
    await rec.found
    if (bar!==item||item.canceled||quitting||capture!==rec||!rec.label) return false
    return await insert(text,item.win,true)
  } finally {
    if (rec&&capture===rec) reset()
    item.recovery=undefined
  }
}
function disposeBar(item,editor=false) {
  if (bar!==item) return
  if (inserting) { item.closeAfterWrite=true; return }
  item.lifetime.abort()
  disarm(item)
  bar=undefined
  releaseEscape()
  clearTimeout(item.timeout)
  if (!editor||item.recovery) reset()
  const win=item.win
  if (!win.isDestroyed()) {
    win.hide()
    // Let the renderer dispatch the session release after stopping its tracks.
    setTimeout(()=>{if(!win.isDestroyed())win.destroy()},600)
  }
  if (editor) {
    if (item.field) placeBeside(item.field)
    show()
    panel.webContents.send('signflow:ready')
  }
  // Every take gets a fresh renderer. Never recycle a window containing text.
  if(localProxy&&item.ready&&!item.failed)prepareBar()
}
function cancelBar(editor=false) {
  if (!bar||bar.canceled) return
  const item=bar
  if (inserting) { item.closeAfterWrite=true; return }
  disarm(item)
  item.editor=editor
  if (!item.ready) return disposeBar(item,editor)
  item.canceled=true
  item.lifetime.abort()
  if(!editor||item.recovery)reset()
  item.win.webContents.send('signflow:cancel')
  clearTimeout(item.timeout)
  item.timeout=setTimeout(()=>disposeBar(item,editor),800)
}
// A standby window renders only local assets. Its ready IPC stays parked
// until a shortcut promotes this exact window. All other IPC and permissions
// require the active bar. A failed preload never starts a background retry.
function discardStandby() {
  const item=standby
  if(!item)return
  standby=undefined
  clearTimeout(item.timeout)
  item.prepared()
  item.activate?.()
  if(!item.win.isDestroyed())item.win.destroy()
}
function prepareBar() {
  if(standby||bar||quitting||!autoSign())return
  try {
    const {screen}=require('electron')
    const item=standby=createBar(screen.getPrimaryDisplay().workArea)
    return new Promise(resolve=>{item.prepared=resolve})
  } catch { discardStandby() } // Use a cold window on the next shortcut.
}
function openBar(target) {
  if (bar||quitting||inserting||editorCapturing) return reset()
  const {screen}=require('electron')
  const area=screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
  // Only consume an already painted window. A stalled preload must never
  // stall the user's shortcut or outlive an opt-out.
  if(standby&&(!standby.activate||standby.win.isDestroyed()||!autoSign()))discardStandby()
  let item=standby
  standby=undefined
  if(item){
    try {
      item.win.setBounds(barBounds(area,166,46))
      item.area=area
    } catch {
      item.activate()
      if(!item.win.isDestroyed())item.win.destroy()
      item=undefined
    }
  }
  try { bar=item=item||createBar(area) }
  catch { reset(); return }
  const win=item.win
  item.target=target
  target?.found.then(field=>{
    if(!field||bar!==item||item.canceled||capture!==target)return
    item.field=field
    try {
      item.area=screen.getDisplayMatching(screen.screenToDipRect(null,field)).workArea
      const {width,height}=item.size||{width:166,height:46}
      win.setBounds(barBounds(item.area,width,height))
    } catch { /* Keep the current display if the target monitor disappeared. */ }
  })
  item.activate?.()
  return win
}
function createBar(area) {
  const win=new BrowserWindow({
    title:'SignFlow',icon,...barBounds(area,166,46),
    focusable:false,
    show:false,frame:false,transparent:true,backgroundColor:'#00000000',
    resizable:false,maximizable:false,fullscreenable:false,alwaysOnTop:true,
    skipTaskbar:true,hasShadow:false,autoHideMenuBar:true,
    webPreferences:preferences(session.fromPartition('signflow-bar'),true)
  })
  // Wait for both React's mounted controls and Chromium's first frame.
  const painted=new Promise(resolve=>{
    win.once('ready-to-show',resolve)
    win.once('closed',resolve)
  })
  const item={win,area,painted,lifetime:new AbortController(),ready:false,canceled:false,expanded:false}
  secureWindow(win)
  win.setMenu(null)
  win.webContents.on('context-menu',()=>{
    if(bar!==item||inserting)return
    Menu.buildFromTemplate([
      {label:'Open editor',click:()=>cancelBar(true)},
      {label:'Cancel',click:()=>cancelBar()}
    ]).popup({window:win})
  })
  win.on('page-title-updated',e=>e.preventDefault())
  win.on('close',e=>{if(!quitting&&bar===item){e.preventDefault();cancelBar()}})
  win.on('closed',()=>{
    item.lifetime.abort()
    if(standby===item)discardStandby()
    if(bar===item){disarm(item);clearTimeout(item.timeout);bar=undefined;reset()}
  })
  // Only the expanded review card can take focus. Compact-mode destination
  // changes are checked by the native helper.
  win.on('blur',()=>{if(bar===item&&item.expanded&&!item.recovery&&!inserting)reset()})
  const failed=()=>{
    item.failed=true
    if(standby===item)discardStandby()
    else if(bar===item)disposeBar(item)
  }
  win.webContents.once('render-process-gone',failed)
  item.timeout=setTimeout(failed,9000)
  win.loadURL(page).catch(failed)
  return item
}
function canFinish(item) {
  return item.ready&&!item.reviewed&&!item.dismissed&&!item.recovery&&item.win.isVisible()&&
    !item.lifetime.signal.aborted&&!inserting&&!quitting
}
async function destination(item,action) {
  const finish=action==='finish'
  if(finish){
    if(!canFinish(item))return ''
    if(!item.finishRequested){
      // Capture at the explicit gesture, before translation completes. Even
      // a failed lookup permanently supersedes the opening field and caret.
      item.finishRequested=true
      reset()
      item.field=undefined
      item.target=captureTarget()
    }
  }else if(action!==undefined||item.finishRequested)return ''
  const target=item.target
  if(!target)return ''
  const field=await target.found
  if(bar!==item||item.canceled||item.target!==target||capture!==target||quitting)return ''
  if(finish){
    if(!canFinish(item)){reset();return ''}
    item.field=field
  }
  return target.label
}
function configureBar(){
  const handle=(name,fn)=>ipcMain.handle('signflow:bar-'+name,(event,value)=>{
    if(!barEvent(event)||bar.canceled)throw Error('Unavailable')
    return fn(bar,value)
  })
  ipcMain.handle('signflow:bar-ready',async event=>{
    const item=bar||standby
    if(!barEvent(event,item)||item.mounting)throw Error('Unavailable')
    item.mounting=true
    // A configured shortcut starts after paint even when no field exists.
    // The separate destination check still gates insertion.
    await item.painted
    if(standby===item){
      clearTimeout(item.timeout)
      await new Promise(resolve=>{
        item.activate=resolve
        item.prepared(item.win)
      })
    }
    if(bar!==item||item.canceled||item.ready)throw Error('Unavailable')
    if(editorCapturing||quitting) {
      disposeBar(item)
      throw Error('Unavailable')
    }
    clearTimeout(item.timeout)
    item.ready=true
    item.win.showInactive()
    // Keep a visible surface through the handoff. On Windows, hiding the
    // only visible window before creating a transparent one can leave the
    // first frame unpainted until a resize, even with controls in the tree.
    if(panel.isVisible())panel.hide()
    item.win.webContents.invalidate()
    item.dismissSeconds=dismissSeconds()
    item.preview=preview()?'always':'off'
    return {label:capture?.label||'',autoStart:autoSign(),dismissSeconds:item.dismissSeconds,preview:item.preview,autoFrame:autoFrame()}
  })
  handle('sounds',()=>sounds())
  handle('preview',(item,action)=>{
    if (!item.ready||item.expanded||!item.win.isVisible()||action!=='hide'||item.preview!=='always') return false
    item.preview=preview(false)?'always':'off'
    return item.preview==='off'
  })
  handle('destination',destination)
  handle('resize',(item,size)=>{
    const bounds=barBounds(item.area,size?.width,size?.height)
    if(!item.ready||!bounds)return
    item.size=bounds
    item.win.setBounds(bounds)
    // Compact controls are mouse-only to preserve the caret. Review, Copy
    // and any manual access-code entry need a focusable window.
    const expanded=size.width>200
    if(item.expanded===expanded)return
    item.expanded=expanded
    if (!expanded) disarm(item)
    // A local take expands only after completion or failure (e.g. denied camera).
    else if(localProxy)item.lifetime.abort()
    item.win.setFocusable(expanded)
    if(expanded){item.reviewed=true;item.win.focus()}
  })
  handle('pending',pending)
  handle('dismiss',dismissReview)
  handle('recover',recover)
  handle('insert',(item,text)=>{
    // A simultaneous recovery gesture must not authorize the original
    // review button to write to the new field, or leave a stale grant.
    pending(item,false)
    if(item.recovery||capture!==item.target)return false
    return insert(text,item.win)
  })
  ipcMain.on('signflow:bar-close',e=>{if(barEvent(e))disposeBar(bar,bar.editor)})
  ipcMain.on('signflow:bar-editor',e=>{if(barEvent(e))disposeBar(bar,true)})
}
function preferences(ses,quick=false) {
  return {session:ses,preload:path.join(__dirname,'preload.cjs'),
    additionalArguments:[...(localProxy?['--signflow-local-mode']:[]),...(quick?['--signflow-bar']:[])],
    sandbox:true,nodeIntegration:false,contextIsolation:true,webSecurity:true,
    webviewTag:false,devTools:false,navigateOnDragDrop:false}
}

function pickTarget() {
  if (inserting||quitting) return
  if (bar?.dismissed) disposeBar(bar)
  if (bar) {
    if (!bar.ready) return cancelBar()
    // Only the renderer knows whether a repeat means Finish or Cancel.
    // Finish requests its own foreground snapshot through destination().
    if (!bar.canceled && !bar.win.isDestroyed()) bar.win.webContents.send('signflow:repeat')
    return
  }
  if (editorCapturing) return show()
  if (capture && !capture.label) return reset()
  reset()
  watchEscape()
  // Hiding our focused editor can expose a different application's field.
  // That field was never the destination of the user's shortcut.
  openBar(panel.isFocused()?undefined:captureTarget())
}

function captureTarget() {
  // The helper alone holds the snapshot. Never send the field value to Electron.
  let helper
  try {
    helper = spawn(path.join(__dirname, 'SignFlowTarget.exe'), [String(process.pid)], {
      windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'ignore']
    })
  } catch { return }
  const rec = capture = { process: helper, label: '' }
  rec.found = new Promise(resolve=>{ rec.identify=resolve })
  function expired() {
    if (capture === rec) reset()
  }
  // Cold Chromium accessibility trees can take several seconds. Exit,
  // a malformed reply or cancellation still ends the wait immediately.
  rec.timer = setTimeout(expired, 5000)
  helper.once('exit', expired)
  helperLines(helper, expired).once('line', line => {
    if (capture !== rec) return
    const info = parseTarget(line)
    if (!info) return expired()
    rec.label = info.label
    clearTimeout(rec.timer)
    rec.timer = setTimeout(expired, 5 * 60 * 1000)
    rec.identify(info.field)
  })
  return rec
}

async function insert(text,owner=panel,recovery=false) {
  // The field already has focus for a compact bar or an explicit recovery.
  const inPlace=owner===bar?.win && (!bar.expanded||recovery)
  if (inserting || !safeText(text) || !capture?.label ||
      (inPlace ? !bar.ready || !owner.isVisible() : !owner.isFocused())) return false
  const rec = capture
  capture = undefined
  inserting = true
  clearTimeout(rec.timer)
  const target = rec.process
  // Minimize to let Windows restore the previous foreground window. Hiding
  // an always-on-top panel can leave no foreground window at all. The helper
  // still requires the same app, field, value and selection before writing.
  if (!inPlace) owner.minimize()
  const success = await new Promise(resolve => {
    const watchdog = setTimeout(() => { target.kill(); resolve(false) }, 3500)
    target.once('exit', code => { clearTimeout(watchdog); resolve(code === 0) })
    target.stdin.end(Buffer.from(text, 'utf8').toString('base64') + '\n')
  })
  inserting = false
  if (!quitting && !owner.isDestroyed()) {
    if(owner===panel) show()
    else if(bar?.closeAfterWrite)disposeBar(bar)
    else if(!inPlace&&!success){owner.restore();owner.show();owner.focus()}
  }
  return success
}

function configureSession(ses,window,allowVideo=()=>true) {
  const assets = new Map([
    ['/index.html','text/html; charset=utf-8'], ['/app.js','text/javascript; charset=utf-8'],
    ['/framing.js','text/javascript; charset=utf-8'], ['/style.css','text/css'], ['/inter.woff2','font/woff2'], ['/icon.ico','image/x-icon']
  ])
  ses.protocol.handle('app', request => {
    const url = new URL(request.url)
    if (localProxy && request.method === 'POST') {
      const win=window()
      const visible=win&&!win.isDestroyed()&&win.webContents.getURL()===page&&win.isVisible()
      // A closed renderer may still release its lease. Standby has no
      // authority to check status or obtain a session.
      if((!win||restartPending)&&url.pathname!=='/api/session/release')return new Response('',{status:403})
      const lifetime=win&&win===bar?.win ? bar.lifetime.signal : undefined
      if(url.pathname==='/api/session'){
        return localProxy(request,!!visible,lifetime,signingModel(),model=>{effectiveModel=model})
      }
      return localProxy(request,!!visible,lifetime)
    }
    if (request.method !== 'GET' || url.host !== 'signflow' || !assets.has(url.pathname)) {
      return new Response('', {status: 404})
    }
    return new Response(readFileSync(path.join(__dirname, url.pathname.slice(1))), {
      headers: {'Content-Type': assets.get(url.pathname), 'X-Content-Type-Options':'nosniff'}
    })
  })
  ses.on('will-download', e => e.preventDefault())
  ses.setPermissionCheckHandler((sender, permission, origin, info) =>
    trusted(window(),sender) && info.isMainFrame && (permission === 'clipboard-sanitized-write' ||
      permission === 'media' && info.mediaType === 'video' && allowVideo()))
  ses.setPermissionRequestHandler((sender, permission, done, info) =>
    done(trusted(window(),sender) && window().isVisible() && info.isMainFrame &&
      (permission === 'clipboard-sanitized-write' || permission === 'media' &&
       info.mediaTypes?.length === 1 && info.mediaTypes[0] === 'video' && allowVideo())))
}
function configure(proxy,profile=liveProfile(app.getPath('userData'),safeStorage)){
  localProxy=proxy
  const ses=session.fromPartition('persist:signflow',{cache:false})
  configureSession(ses,()=>panel)
  configureSession(session.fromPartition('signflow-bar',{cache:false}),
    ()=>bar?.ready&&!bar.canceled&&!bar.dismissed?bar.win:undefined,autoSign)
  configureBar()
  panel = new BrowserWindow({
    title: 'SignFlow', icon, width: 464, height: 780, minWidth: 348, minHeight: 440,
    show: false, alwaysOnTop: true, backgroundColor: '#fffaf0',
    webPreferences: preferences(ses)
  })
  panel.setMenu(null)
  panel.on('will-move', () => { manualPlacement = true })
  panel.on('will-resize', () => { manualPlacement = true })
  panel.on('close', e => { if (!quitting) { e.preventDefault(); reset(); panel.hide() } })
  panel.on('blur',()=>{if(!bar&&capture?.label)reset()})
  const wc = panel.webContents
  secureWindow(panel)
  ipcMain.on('signflow:capturing',(event,active)=>{
    if(trusted(panel,event.sender)&&event.senderFrame===wc.mainFrame)editorCapturing=active===true
  })
  const handle = (method, fn) => ipcMain.handle('signflow:' + method, (event, value) => {
    if (!trusted(panel,event.sender) || event.senderFrame !== wc.mainFrame) throw Error('Unavailable')
    return fn(value)
  })
  handle('live-setup',input=>{
    if(input===undefined)return setupFailed?'unavailable':profile.setup()
    if(bar||editorCapturing||inserting||quitting)return 'failed'
    const result=profile.setup(input)
    if(result==='saved'){
      restartPending=true
      setupFailed=false
      // Stop accepting new starts immediately, including if restart is deferred.
      service?.stop()
    }
    return result
  })
  handle('restart',()=>{
    if(!restartPending||bar||editorCapturing||inserting||quitting)throw Error('Unavailable')
    restartPending=false
    app.relaunch({args:[]})
    app.quit()
  })
  handle('sounds',sounds)
  handle('dismiss-seconds',dismissSeconds)
  handle('preview',preview)
  handle('auto-frame',autoFrame)
  handle('signing-model',signingModel)
  handle('effective-model',()=>effectiveModel)
  handle('auto-sign',value=>{
    const enabled=autoSign(value)
    if(!enabled)discardStandby()
    else if(localProxy&&value===true)prepareBar()
    return enabled
  })
  handle('target', () => {
    if (bar||!capture?.label) throw Error('No eligible field. Use the shortcut or copy.')
    return capture.label
  })
  handle('insert', text=>bar?false:insert(text))
  handle('reset', ()=>{if(!bar)reset()})
  handle('currentShortcut', () => shortcuts?.current() || '')
  handle('shortcut', async keys => {
    if (!await shortcuts?.register(keys)) return false
    try { writeFileSync(pref, shortcutName(keys)) } catch { /* active for this session */ }
    return true
  })

  if(localProxy)prepareBar()
  return {panel, page, openBar, pickTarget, prepareBar}
}

function activate() {
  tray = new Tray(icon)
  tray.setToolTip('SignFlow · Shortcut unavailable')
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Show SignFlow', click: show },
    { label: 'Hide', click: () => { cancelBar(); reset(); panel.hide() } },
    { type: 'separator' },
    { label: 'Quit SignFlow', click: () => app.quit() }
  ]))
  tray.on('click', show)
  shortcuts = createShortcuts(globalShortcut, pickTarget, label => tray.setToolTip('SignFlow · '+label))
  let saved = doubleCaps
  try { saved = shortcutName(readFileSync(pref, 'utf8')) || saved } catch {}
  void shortcuts.register(saved)
}
module.exports = {start, configure}
