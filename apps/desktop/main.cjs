'use strict'
const { app, BrowserWindow, globalShortcut, ipcMain, Menu, protocol, session, Tray } = require('electron')
const { spawn } = require('node:child_process')
const { readFileSync, writeFileSync } = require('node:fs')
const path = require('node:path')
const { shortcutName, safeText, doubleCaps, parseTarget, barBounds, canDock, dockPanel } = require('./guard.cjs')
const { createShortcuts, helperLines } = require('./shortcuts.cjs')

const page = 'app://signflow/index.html'
const localLive = process.argv.includes('--signflow-local-live')
let localProxy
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
  app.on('before-quit', () => { quitting = true; reset(); globalShortcut.unregisterAll() })
  const broker = localLive ? require('./local-proxy.cjs').connectLauncher(process.env) : null
  Promise.all([app.whenReady(), broker]).then(([, proxy]) => {
    localProxy = proxy
    configure()
    activate()
    if (localLive) {
      panel.on('page-title-updated', e => e.preventDefault())
      panel.setTitle('SignFlow')
    }
    panel.once('ready-to-show', show)
    return panel.loadURL(page)
  }).catch(() => app.exit(1))
}

function reset() {
  const old = capture
  capture = undefined
  if (old) {
    clearTimeout(old.timer)
    old.process.kill()
  }
}

function show() {
  if (bar) return cancelBar(true)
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

const autoFile=path.join(app.getPath('userData'),'quick-sign.txt')
let bar, editorCapturing=false
function barPreference() {
  try { return readFileSync(autoFile,'utf8') } catch { return '' }
}
function autoSign(value) {
  if (value===true||value===false||value==='ask') writeFileSync(autoFile,value==='ask'?'ask':value?'yes':'no')
  return barPreference()==='yes'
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
function barEvent(event) {
  return bar&&trusted(bar.win,event.sender)&&event.senderFrame===event.sender.mainFrame
}
function disposeBar(item,editor=false) {
  if (bar!==item || inserting) return
  bar=undefined
  clearTimeout(item.timeout)
  if (!editor) reset()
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
}
function cancelBar(editor=false) {
  if (!bar||inserting) return
  const item=bar
  item.editor=editor
  if (!item.ready) return disposeBar(item,editor)
  item.canceled=true
  if(!editor)reset()
  item.win.webContents.send('signflow:cancel')
  clearTimeout(item.timeout)
  item.timeout=setTimeout(()=>disposeBar(item,editor),800)
}
function openBar(field) {
  if (bar||quitting||inserting||editorCapturing) return reset()
  const {screen}=require('electron')
  let display=screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  if(field) {
    try { display=screen.getDisplayMatching(screen.screenToDipRect(null,field)) } catch {}
  }
  const area=display.workArea
  const win=new BrowserWindow({
    title:'SignFlow',icon,...barBounds(area,206,60),
    show:false,frame:false,transparent:true,backgroundColor:'#00000000',
    resizable:false,maximizable:false,fullscreenable:false,alwaysOnTop:true,
    skipTaskbar:true,hasShadow:false,autoHideMenuBar:true,
    webPreferences:preferences(session.fromPartition('signflow-bar'),true)
  })
  const item=bar={win,field,area,ready:false,canceled:false}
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
  win.on('closed',()=>{if(bar===item){clearTimeout(item.timeout);bar=undefined;reset()}})
  win.webContents.once('render-process-gone',()=>disposeBar(item))
  // Switching apps while signing invalidates the destination. A failed insert
  // can still be copied. Never target whichever app happens to be in front.
  win.on('blur',()=>{if(bar===item&&!inserting)reset()})
  const failed=()=>{if(bar===item)disposeBar(item,true)}
  item.timeout=setTimeout(failed,9000)
  win.loadURL(page).catch(failed)
}
function configureBar(){
  const handle=(name,fn)=>ipcMain.handle('signflow:bar-'+name,(event,value)=>{
    if(!barEvent(event)||bar.canceled)throw Error('Unavailable')
    return fn(bar,value)
  })
  handle('ready',item=>{
    if(item.ready)throw Error('Already opened')
    clearTimeout(item.timeout)
    item.ready=true
    item.win.show()
    item.win.focus()
    // Keep a visible surface through the handoff. On Windows, hiding the
    // only visible window before creating a transparent one can leave the
    // first frame unpainted until a resize, even with controls in the tree.
    if(panel.isVisible())panel.hide()
    item.win.webContents.invalidate()
    return {label:capture?.label||'',autoStart:autoSign(),consented:['yes','no'].includes(barPreference())}
  })
  handle('resize',(item,size)=>{
    const bounds=barBounds(item.area,size?.width,size?.height)
    if(bounds)item.win.setBounds(bounds)
  })
  handle('remember',(item,value)=>{if(item.win.isFocused())autoSign(value)})
  handle('insert',(item,text)=>insert(text,item.win))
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
  if (bar) return cancelBar()
  if (editorCapturing) return show()
  if (inserting) return
  reset()

  // The helper alone holds the snapshot. Never send the field value to Electron.
  let helper
  try {
    helper = spawn(path.join(__dirname, 'SignFlowTarget.exe'), [String(process.pid)], {
      windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'ignore']
    })
  } catch { return notify() }
  const rec = capture = { process: helper, label: '' }
  function notify(field) { openBar(field) }
  function expired() {
    if (capture !== rec) return
    reset()
    if (!rec.label) notify()
  }
  rec.timer = setTimeout(expired, 3500)
  helper.once('exit', expired)
  helperLines(helper, expired).once('line', line => {
    if (capture !== rec) return
    const info = parseTarget(line)
    if (!info) return expired()
    rec.label = info.label
    clearTimeout(rec.timer)
    rec.timer = setTimeout(expired, 5 * 60 * 1000)
    notify(info.field)
  })
}

async function insert(text,owner=panel) {
  if (inserting || !safeText(text) || !capture?.label || !owner.isFocused()) return false
  const rec = capture
  capture = undefined
  inserting = true
  clearTimeout(rec.timer)
  const target = rec.process
  // Minimize to let Windows restore the previous foreground window. Hiding
  // an always-on-top panel can leave no foreground window at all. The helper
  // still requires the same app, field, value and selection before writing.
  owner.minimize()
  const success = await new Promise(resolve => {
    const watchdog = setTimeout(() => { target.kill(); resolve(false) }, 3500)
    target.once('exit', code => { clearTimeout(watchdog); resolve(code === 0) })
    target.stdin.end(Buffer.from(text, 'utf8').toString('base64') + '\n')
  })
  inserting = false
  if (!quitting && !owner.isDestroyed()) {
    if(owner===panel) show()
    else if(!success){owner.restore();owner.show();owner.focus()}
  }
  return success
}

function configureSession(ses,window) {
  const assets = new Map([
    ['/index.html','text/html; charset=utf-8'], ['/app.js','text/javascript; charset=utf-8'],
    ['/style.css','text/css'], ['/inter.woff2','font/woff2'], ['/icon.ico','image/x-icon']
  ])
  ses.protocol.handle('app', request => {
    const url = new URL(request.url)
    if (localProxy && request.method === 'POST') {
      const win=window()
      const visible=win&&!win.isDestroyed()&&win.webContents.getURL()===page&&win.isVisible()
      return localProxy(request,!!visible)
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
      permission === 'media' && info.mediaType === 'video'))
  ses.setPermissionRequestHandler((sender, permission, done, info) =>
    done(trusted(window(),sender) && window().isVisible() && info.isMainFrame &&
      (permission === 'clipboard-sanitized-write' || permission === 'media' &&
       info.mediaTypes?.length === 1 && info.mediaTypes[0] === 'video')))
}
function configure(){
  const ses=session.fromPartition('persist:signflow',{cache:false})
  configureSession(ses,()=>panel)
  configureSession(session.fromPartition('signflow-bar',{cache:false}),()=>bar?.win)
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
  handle('auto-sign',autoSign)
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

  return {panel, page}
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
