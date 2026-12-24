'use strict'
const { app, BrowserWindow, globalShortcut, ipcMain, Menu, protocol, session, Tray } = require('electron')
const { spawn } = require('node:child_process')
const { createInterface } = require('node:readline')
const { readFileSync, writeFileSync } = require('node:fs')
const path = require('node:path')
const { shortcutName, safeText } = require('./guard.cjs')

const page = 'app://signflow/index.html'
const icon = path.join(__dirname, 'icon.ico')
const pref = path.join(app.getPath('userData'), 'shortcut.txt')
let panel, tray, capture, quitting = false, shortcut = '', inserting = false

app.enableSandbox()
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: {
  standard: true, secure: true, supportFetchAPI: true, corsEnabled: true
} }])
app.setAppUserModelId('org.signflow.desktop')
function start() {
  if (!app.requestSingleInstanceLock()) return app.quit()
  app.on('second-instance', () => panel && show())
  app.on('before-quit', () => { quitting = true; reset(); globalShortcut.unregisterAll() })
  app.whenReady().then(() => {
    configure()
    activate()
    panel.once('ready-to-show', show)
    panel.loadURL(page)
  })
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
  if (panel.isMinimized()) panel.restore()
  panel.show()
  panel.focus()
}

function pickTarget() {
  if (inserting) return
  reset()
  // The helper alone holds the snapshot. Never send the field value to Electron.
  const helper = spawn(path.join(__dirname, 'SignFlowTarget.exe'), [String(process.pid)], {
    windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'ignore']
  })
  const rec = capture = { process: helper, label: '' }
  function notify() {
    show()
    panel.webContents.send('signflow:ready')
  }
  function expired() {
    if (capture !== rec) return
    reset()
    if (!rec.label) notify()
  }
  rec.timer = setTimeout(expired, 3500)
  helper.once('error', expired)
  helper.once('exit', expired)
  helper.stdin.on('error', expired)
  createInterface({ input: helper.stdout }).once('line', label => {
    if (capture !== rec) return
    if (!label || label.length > 120) return expired()
    rec.label = label
    clearTimeout(rec.timer)
    rec.timer = setTimeout(expired, 5 * 60 * 1000)
    notify()
  })
}

async function insert(text) {
  if (inserting || !safeText(text) || !capture?.label || !panel.isFocused()) return false
  const rec = capture
  capture = undefined
  inserting = true
  clearTimeout(rec.timer)
  const target = rec.process
  // Yield focus. The helper will only write if Windows restores the very same
  // foreground app, field, value and selection. It does not activate anything.
  panel.hide()
  const success = await new Promise(resolve => {
    const watchdog = setTimeout(() => { target.kill(); resolve(false) }, 3500)
    target.once('exit', code => { clearTimeout(watchdog); resolve(code === 0) })
    target.stdin.end(Buffer.from(text, 'utf8').toString('base64') + '\n')
  })
  inserting = false
  if (!quitting) show()
  return success
}

function register(value) {
  const next = shortcutName(value)
  if (!next) return false
  if (shortcut === next) return true
  try {
    if (!globalShortcut.register(next, pickTarget)) return false
  } catch { return false }
  if (shortcut) globalShortcut.unregister(shortcut)
  shortcut = next
  tray.setToolTip('SignFlow · ' + shortcut)
  return true
}

function configure() {
  const ses = session.fromPartition('persist:signflow', {cache:false})
  const assets = new Map([
    ['/index.html','text/html; charset=utf-8'], ['/app.js','text/javascript; charset=utf-8'],
    ['/style.css','text/css'], ['/inter.woff2','font/woff2'], ['/icon.ico','image/x-icon']
  ])
  ses.protocol.handle('app', request => {
    const url = new URL(request.url)
    if (request.method !== 'GET' || url.host !== 'signflow' || !assets.has(url.pathname)) {
      return new Response('', {status: 404})
    }
    return new Response(readFileSync(path.join(__dirname, url.pathname.slice(1))), {
      headers: {'Content-Type': assets.get(url.pathname), 'X-Content-Type-Options':'nosniff'}
    })
  })
  panel = new BrowserWindow({
    title: 'SignFlow', icon, width: 464, height: 780, minWidth: 348, minHeight: 440,
    show: false, alwaysOnTop: true, backgroundColor: '#fffaf0',
    webPreferences: { session: ses, preload: path.join(__dirname, 'preload.cjs'),
      sandbox: true, nodeIntegration: false, contextIsolation: true, webSecurity: true,
      webviewTag: false, devTools: false, navigateOnDragDrop: false }
  })
  panel.setMenu(null)
  panel.on('close', e => { if (!quitting) { e.preventDefault(); reset(); panel.hide() } })
  panel.on('blur', reset)
  const wc = panel.webContents
  wc.on('will-navigate', e => e.preventDefault())
  wc.on('will-attach-webview', e => e.preventDefault())
  wc.setWindowOpenHandler(() => ({action:'deny'}))
  ses.on('will-download', e => e.preventDefault())
  const trusted = sender => sender === wc && sender.getURL() === page
  ses.setPermissionCheckHandler((sender, permission, origin, info) =>
    trusted(sender) && info.isMainFrame && (permission === 'clipboard-sanitized-write' ||
      permission === 'media' && info.mediaType === 'video'))
  ses.setPermissionRequestHandler((sender, permission, done, info) =>
    done(trusted(sender) && panel.isVisible() && info.isMainFrame &&
      (permission === 'clipboard-sanitized-write' || permission === 'media' &&
       info.mediaTypes?.length === 1 && info.mediaTypes[0] === 'video')))
  const handle = (method, fn) => ipcMain.handle('signflow:' + method, (event, value) => {
    if (!trusted(event.sender) || event.senderFrame !== wc.mainFrame) throw Error('Unavailable')
    return fn(value)
  })
  handle('target', () => {
    if (!capture?.label) throw Error('No eligible field. Use the shortcut or copy.')
    return capture.label
  })
  handle('insert', insert)
  handle('reset', reset)
  handle('currentShortcut', () => shortcut)
  handle('shortcut', keys => {
    if (!register(keys)) return false
    try { writeFileSync(pref, shortcut) } catch { /* active for this session */ }
    return true
  })

  return {panel, page}
}

function activate() {
  tray = new Tray(icon)
  tray.setToolTip('SignFlow · Shortcut unavailable')
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Show SignFlow', click: show },
    { label: 'Hide', click: () => { reset(); panel.hide() } },
    { type: 'separator' },
    { label: 'Quit SignFlow', click: () => app.quit() }
  ]))
  tray.on('click', show)
  let saved = 'Ctrl+Shift+Space'
  try { saved = shortcutName(readFileSync(pref, 'utf8')) || saved } catch {}
  register(saved)
}
module.exports = {start, configure}
