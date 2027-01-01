'use strict'
const { app, safeStorage, BrowserWindow, globalShortcut, ipcMain, Menu, protocol, session, Tray } = require('electron')
const { spawn } = require('node:child_process')
const { readFileSync, writeFileSync } = require('node:fs')
const path = require('node:path')
const { shortcutName, safeText, doubleCaps, parseTarget, barBounds, canDock, dockPanel } = require('./guard.cjs')
const { createShortcuts, createActionKeys, helperLines } = require('./shortcuts.cjs')

const mac = process.platform === 'darwin' ? require('./mac.cjs') : null
const page = 'app://signflow/index.html'
const localLive = process.argv.includes('--signflow-local-live')
let localProxy
const {signingModels}=require('./local-proxy.cjs')
const {liveProfile,launchService}=require('./service-client.cjs')
let service,setupFailed=false,restartPending=false
const icon = path.join(__dirname, mac ? 'icon.png' : 'icon.ico')
const pref = path.join(app.getPath('userData'), 'shortcut.txt')
const mySigns = require('./my-signs.cjs').createSigns(app.getPath('userData'))
let panel, tray, capture, shortcuts, quitting = false, inserting = false
let manualPlacement = false
const context=require('./screen-context.cjs').createContext({
  displays:()=>require('electron').screen.getAllDisplays().map(({id,label,size},i)=>({
    id,label:(label||'Display '+(i+1))+' · '+size.width+' × '+size.height
  })),
  read:(...args)=>require('./context-source.cjs').captureSource(...args),
  resolve:(...args)=>require('./context-resolver.cjs').resolve(...args)
})

app.enableSandbox()
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: {
  standard: true, secure: true, supportFetchAPI: true, corsEnabled: true
} }])
if(!mac)app.setAppUserModelId('org.signflow.desktop')
function start() {
  if (!app.requestSingleInstanceLock()) return app.quit()
  if(mac)app.on('activate',()=>{if(panel&&!bar)show()})
  app.on('second-instance', () => panel && show())
  app.on('before-quit', () => shortcuts?.close())
  app.on('before-quit',()=>wearPointer(false))
  app.on('before-quit', () => { quitting = true; mascot?.destroy(); bar?.lifetime.abort(); discardStandby(); reset(); globalShortcut.unregisterAll() })
  const profile=liveProfile(app.getPath('userData'),safeStorage)
  app.once('before-quit',()=>service?.stop())
  app.whenReady().then(async()=>{
    restorePointer()
    nova.record(path.join(app.getPath('userData'),'nova-activity.log'))
    let proxy
    try {
      if (localLive) proxy=await require('./local-proxy.cjs').connectLauncher(process.env)
      else {
        const packet=profile.read()
        if (packet?.sharedOrigin) proxy=require('./local-proxy.cjs').connectShared(packet.sharedOrigin)
        else if (packet) {
          service=await launchService(packet,profile.read)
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
  if(mac)app.show()
  panel.show()
  panel.focus()
}

function placeBeside(field) {
  // Camera access is restricted to the visible panel. Hiding it cancels
  // capture. Never reposition a visible panel, even after a new shortcut.
  if (!field || !canDock(panel,manualPlacement)) return
  try {
    const { screen } = require('electron')
    const rect = mac ? field : screen.screenToDipRect(null, field)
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
let draftFocused=false,draftSequence=0

// The in-app draft never uses the OS paste helper, clipboard or screen context.
// Keep the destination fixed for the entire take, including review and retakes.
function endDraft(item){
  if(!item.draft)return
  item.ack?.(false)
  if(!panel.isDestroyed())panel.webContents.send('signflow:draft',{id:item.draft,phase:'end'})
  item.draft=undefined
}
function writeDraft(item,text){
  if(!safeText(text)||item.sent||quitting||!item.ready||!item.win.isVisible()||
    !(item.finishRequested||item.reviewed)||!panel.isVisible()||panel.isMinimized())return false
  item.sent=true
  return new Promise(resolve=>{
    const timer=setTimeout(()=>item.ack?.(false),3000)
    item.ack=ok=>{
      clearTimeout(timer)
      item.ack=undefined
      resolve(ok)
    }
    panel.webContents.send('signflow:draft',{id:item.draft,phase:'insert',text})
  })
}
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
const destinationKey=()=>actionKeys.keys.recover
function disarm(item) {
  if (!item.hotkey) return
  item.hotkey=undefined
  globalShortcut.unregister(destinationKey())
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
  if(item.dive||item.draft)return false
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
    item.recovery={snapshot:captureTarget(item.strict?'retarget':'dictation'),used:false}
    if (item.dismissed) {
      clearTimeout(item.timeout)
      item.dismissed=false
      watchEscape()
      item.win.showInactive()
    }
    item.win.webContents.send('signflow:destination')
  }
  try {
    if (!globalShortcut.register(destinationKey(),trigger)) return false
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
  releaseConfirm(item)
  item.lifetime.abort()
  item.planning?.abort()
  disarm(item)
  endDraft(item)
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
  if(item.dive)syncMascot()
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
  releaseConfirm(item)
  disarm(item)
  item.editor=editor
  if (!item.ready) return disposeBar(item,editor)
  item.canceled=true
  item.lifetime.abort()
  item.planning?.abort()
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
let ink,mascot
function drawingSurface(){
  if(!ink){
    const ses=session.fromPartition('signflow-ink',{cache:false})
    configureSession(ses,()=>undefined,()=>false,false)
    ses.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},
      (_details,done)=>done({cancel:true}))
    ink=require('./ink.cjs').createInk(page,{...preferences(ses),additionalArguments:['--signflow-ink']})
  }
  return ink
}
const mascotEnabled=value=>preference('dive-mascot.txt',value)
function initMascot(){
  if(mascot)return mascot
  const ses=session.fromPartition('signflow-mascot',{cache:false})
  // Only local assets. No service proxy, microphone, camera or field access.
  configureSession(ses,()=>undefined,()=>false,false)
  mascot=require('./mascot.cjs').createMascot({
    panel,page,cancel:()=>cancelBar(),
    enabled:mascotEnabled,
    preferences:()=>({...preferences(ses),additionalArguments:['--signflow-mascot']}),
    active:()=>!!bar?.dive&&!bar.diveComplete,
    start:()=>{
      if(bar?.dive&&!bar.diveComplete)return pickTarget()
      if(!startDive()&&!bar&&!editorCapturing)show()
    }
  })
  return mascot
}
function syncMascot(){
  if(!mascot)return
  if(!quitting&&localProxy&&!restartPending&&autoSign()&&mascotEnabled()&&!bar?.dive)mascot.show()
  else mascot.hide()
}
function releaseConfirm(item){
  if(item?.confirmKey){
    globalShortcut.unregister(confirmShortcut())
    item.confirmKey=false
  }
}
function divePhase(event,phase){
  if(!barEvent(event)||!bar.dive||bar.canceled||!bar.ready)return
  // Use fixed status captions, validated model answers and tool labels.
  // Avoid forwarding the raw transcript or an approved search query.
  switch(phase){
    case 'typing':if(bar.typed)mascot?.say('Type a request in the Flowbar.','waiting','typing');break
    case 'signing':mascot?.say('Sign now. Click me when you’re done.','signing');break
    case 'finishing':if(!bar.typed&&!bar.planning)mascot?.say('Translating your signs…','working');break
    case 'inserting':mascot?.say('Working…','working','executing');break
    case 'review':
      // A reply already has its own answer or error caption. Do not replace it
      // with an approval prompt when the bar expands to show the same text.
      if(!bar.reply&&!bar.plan?.action.review)mascot?.say('Check the Flowbar before I continue.','review','proposal')
      break
    case 'error':mascot?.say(bar.reply||'I couldn’t finish. See the signing bar.','error');break
    case 'done':if(bar.diveComplete&&bar.caption)mascot?.say(bar.caption,'done');break
  }
}
let actionKeys,recordingShortcut=false
// Windows consumes already registered combinations before the input receives
// a keydown. Route them to the recorder instead of opening the camera.
function recorded(key){
  if(!recordingShortcut||!panel.isFocused())return false
  if(key!==typedKey)panel.webContents.send('signflow:recorded',key)
  return true
}
const confirmShortcut=()=>actionKeys.keys.confirm
// Unlisted keyboard entry is an alternate input, never a privilege. Only
// this main-process shortcut can create a command bar without a camera.
const typedKey=mac?'Ctrl+Shift+Option+Space':'Ctrl+Shift+Alt+Space'
let typedRegistered=false
function syncTypedShortcut(){
  const enabled=!!localProxy&&!quitting&&!restartPending&&autoSign()
  if(enabled===typedRegistered)return
  if(!enabled){
    globalShortcut.unregister(typedKey)
    typedRegistered=false
    return
  }
  try{
    typedRegistered=globalShortcut.register(typedKey,()=>!recorded(typedKey)&&startDive('command',true))
  }catch{ /* Never take over a shortcut another app already owns. */ }
}
// The token can only resolve a single built-in destination and browser.
// It holds no transcript. Searches, multi-step requests and failures clear it.
let previousDive,forgetDive
function rememberDive(step){
  clearTimeout(forgetDive)
  previousDive=step&&require('./dive.cjs').contextFor(step)
  if(previousDive)forgetDive=setTimeout(()=>{previousDive=undefined},60000).unref()
}
const keepSigning=value=>preference('nova-follow-ups.txt',value)
const nova=require('./nova.cjs')
function offerConfirmation(item,id){
  try{
    item.confirmKey=globalShortcut.register(confirmShortcut(),()=>{
      if(bar===item&&(item.expanded||item.live)&&!item.canceled&&item.plan?.id===id)
        item.win.webContents.send('signflow:confirm-click')
    })
  }catch{ /* Use the review button. */ }
  return !!item.confirmKey
}
function taskCard(item,task,label,review){
  const id=require('node:crypto').randomUUID()
  item.plan={id,task,action:{review}}
  return {id,labels:[label],review,computer:true,visual:task.visual,goal:task.goal,
    ...(review?{confirmKey:offerConfirmation(item,id)}:{})}
}
// Nova keeps no command list. Whatever was signed becomes the goal, and each
// step is chosen by the model from a fresh screenshot. Only the drawing and
// search overlays, which are not screen control, stay with the catalog.
// Sketches and reviewed web searches keep their own path. Pointing at
// something on screen is Nova's decision, made from what it sees.
const webSearch=/^\s*(?:(?:can|could|would) you )?(?:please )?(?:search\b|look up\b|find\b.+\b(?:on|in) (?:google(?: maps)?|youtube|gmail|bing)\b)/i
const overlay=text=>/^draw\b/i.test(text)||webSearch.test(text)
async function planComputer(item,text,signal){
  if(!item.redirect&&overlay(text))return
  const enabled=await nova.available(signal)
  signal.throwIfAborted()
  nova.trace('goal',enabled?'screen control':'service has no Nova')
  if(!enabled)return
  if(mac){
    const permissions=await mac.permissions()
    signal.throwIfAborted()
    if(!permissions.accessibility||permissions.screen!=='granted'){
      item.reply='For computer control, allow Accessibility and Screen Recording in System Settings → Privacy & Security, then reopen SignFlow.'
      return {message:item.reply}
    }
  }
  const task=nova.createTask(text)
  task.prior=item.redirect
  item.redirect=undefined
  return taskCard(item,task,'Start computer control',false)
}
// A live Flow Dive session is a conversation. Keep a few recent lines so a
// follow-up such as “and close it” has something to refer to. In memory only.
function recall(item,who,text){
  if(typeof text!=='string'||!text.trim())return
  item.chat=[...(item.chat||[]),who+': '+text.replace(/[\p{Cc}\p{Cf}\p{Cs}]/gu,' ').replace(/\s+/g,' ').trim().slice(0,400)].slice(-10)
}
// While a task runs the Windows pointer is drawn as Nova, so there is one
// pointer on screen and it is the one that clicks. The helper restores the
// user's pointers when this pipe closes or SignFlow is gone.
let novaPointer
function wearPointer(on){
  if(!on){
    const child=novaPointer
    novaPointer=undefined
    child?.stdin.end()
    return
  }
  if(novaPointer)return
  try{
    const child=novaPointer=require('node:child_process').spawn(mac?mac.helper('SignFlowNova'):path.join(__dirname,'SignFlowLocate.exe'),
      ['--nova-pointer',String(process.pid)],{windowsHide:true,shell:false,stdio:['pipe','ignore','ignore']})
    child.on('error',()=>{if(novaPointer===child)novaPointer=undefined})
    child.stdin.on('error',()=>{})
    child.once('exit',()=>{if(novaPointer===child)novaPointer=undefined})
  }catch{ /* The task still runs with the ordinary pointer. */ }
}
function restorePointer(){
  if(mac)return
  try{require('node:child_process').execFile(path.join(__dirname,'SignFlowLocate.exe'),['--nova-pointer','0'],
    {windowsHide:true,shell:false,timeout:4000},()=>{})}catch{ /* Nothing to restore. */ }
}
// The Flowbar stays where it is, camera on, while Nova works. It is left out
// of screenshots, so the model can aim at something underneath it. Step
// aside first so the click reaches the app and not the Flowbar.
async function clearOfNova(item,target,signal){
  ink?.clear()
  const win=item.win
  if(!Number.isInteger(target?.x)||!win.getBounds||!item.area)return
  const {screen}=require('electron')
  const at=mac?target:screen.screenToDipPoint({x:target.x,y:target.y})
  const b=win.getBounds()
  if(at.x<b.x-16||at.x>b.x+b.width+16||at.y<b.y-16||at.y>b.y+b.height+16)return
  const area=item.area
  const x=at.x>area.x+area.width/2?area.x+18:area.x+area.width-b.width-18
  if(item.anchor)item.anchor={x:x+b.width/2,y:item.anchor.y}
  if(item.placement)item.placement.x=x
  win.setBounds({...b,x})
  await require('node:timers/promises').setTimeout(140,undefined,{signal})
}
async function runComputer(item,task){
  const signal=item.planning.signal
  const active=()=>bar===item&&!item.canceled&&!quitting&&!signal.aborted
  item.computer=task
  task.started=true
  const {screen}=require('electron')
  let expected,pointed=false
  // Every look, check and input goes through here. Once Nova has placed the
  // pointer, finding it somewhere else means the user took the mouse.
  const run=async(data,quit)=>{
    if(expected){
      const now=screen.getCursorScreenPoint()
      if(Math.hypot(now.x-expected.x,now.y-expected.y)>24)throw Object.assign(Error(),{notice:'You moved the mouse, so I stopped.'})
    }
    if(mac&&data.op==='prepare'&&Number.isInteger(data.x))await clearOfNova(item,data,quit)
    try{
      const reply=await nova.native(data.op==='apply'&&novaPointer?{...data,ripple:true}:data,quit)
      if(reply.uncertain)throw Object.assign(Error(),{notice:'macOS couldn’t verify this input. Check the result before trying again.'})
      if(mac&&data.op==='apply'&&reply.ok&&['click','right_click','double_click'].includes(data.kind))
        novaPointer?.stdin.write('ripple\n')
      return reply
    }
    finally{if(data.op==='apply'&&!['type','key'].includes(data.kind))expected=screen.getCursorScreenPoint()}
  }
  try{
    if(task.visual)item.win.setContentProtection?.(true)
    wearPointer(true)
    const options={signal,run,
      show:target=>clearOfNova(item,target,signal)}
    let result,effect
    while(active()){
      result=await nova.advance(task,options)
      if(!active())return {count:0,superseded:true}
      if(result.done){
        // A new signing turn must not block ongoing navigation. Only defer
        // closing the finished task until we know if there is another goal.
        if(item.hearing)await item.hearing.promise
        if(!active())return {count:0,superseded:true}
        if(await nova.review(task,result,signal,run))continue
        if(!active())return {count:0,superseded:true}
        if(nova.nextGoal(task,result))continue
        if(task.after.length)result.done+=' I didn’t start the queued request. Please check the first task and sign again.'
        break
      }
      effect=await nova.assess(task,result,options)
      if(effect){
        if(task.pending)task.pending.confirmed=true
        // Re-observe after this commitment. No later input from the same
        // model batch inherits an approval or assumes the outcome.
        if(task.visual)task.queue=[]
        break
      }
    }
    if(!active())return {count:0,superseded:true}
    if(result.done){
      item.diveComplete=true
      recall(item,'Nova',result.done)
      if(result.point){
        // Draw a circle around what the user asked to be shown. It stays
        // until the next request, Esc or twenty seconds.
        const {x,y,width,height}=result.point
        pointed=true
        wearPointer(false)
        await drawingSurface().show({kind:'mark',control:'Here',style:'circle'},[x,y,width,height,1,1,1].join(','),signal).catch(()=>{pointed=false})
        setTimeout(()=>{if(bar===item&&item.planning?.signal===signal&&!item.computer)ink?.clear()},20000).unref?.()
      }
      return {count:0,message:result.done}
    }
    const {target,step}=result
    if(Number.isInteger(target.x)&&step.kind!=='key'){
      const point=[target.x-10,target.y-10,20,20,1,1,1].join(',')
      await drawingSurface().show({kind:'click',control:step.kind==='type'?'Type here':'Nova',style:'circle'},point,signal)
    }
    if(!active())return {count:0,superseded:true}
    item.diveRan=false
    return {count:0,next:taskCard(item,task,effect,true)}
  }catch(error){
    if(!active())return {count:0,superseded:true}
    item.diveComplete=true
    nova.trace('task error',error.notice||error.desktopNotice||'Unexpected failure')
    const reason=error.notice||error.desktopNotice||'Nova couldn’t finish this task. Check the result before trying again.'
    recall(item,'Nova',reason)
    return {count:0,error:reason}
  }finally{
    wearPointer(false)
    // A live session keeps its camera connection for the next request.
    if(active()&&item.diveComplete){item.computer=undefined;item.watching=false;if(!item.live)item.lifetime.abort();if(!pointed)ink?.clear()}
  }
}

const diveModes=['command','google','maps','youtube','gmail']
function startDive(mode='command',typed=false) {
  if(!diveModes.includes(mode)||editorCapturing||quitting||inserting||restartPending)return false
  if(bar?.dismissed||bar?.diveComplete&&!bar.live)disposeBar(bar)
  if(bar||!localProxy||!autoSign())return false
  reset()
  watchEscape()
  const opened=!!openBar(undefined,mode,typed)
  return opened
}
function commandReady(item){
  return item.dive && (item.typed ? item.reviewed : item.finishRequested)
}
// Only a dedicated command session can produce a launch. Never accept URLs,
// executable paths or steps from the renderer. Consume each plan at most once.
async function divePlan(item,text){
  // In a live session each finished request leaves the bar ready for another.
  if(item.live&&!item.computer){item.diveRan=item.diveComplete=false;item.caption=undefined}
  if(!commandReady(item)||!item.ready||item.diveRan||!item.win.isVisible()||quitting)return null
  releaseConfirm(item)
  item.plan=item.reply=undefined
  item.planning?.abort()
  if(typeof text!=='string'||text.length>384||!text.trim())return null
  const {interpret,plan,visualFor}=require('./dive.cjs')
  const task=item.planning=new AbortController()
  const context=item.dive==='command'?previousDive:undefined
  const current=()=>!task.signal.aborted&&bar===item&&!item.canceled&&!quitting&&item.win.isVisible()
  mascot?.say('Thinking…','working','thinking')
  let sketch
  try{
    if(item.dive==='command'){
      // Greetings, small talk and general questions get a direct answer
      // without a screenshot. A request that plainly starts with an action
      // skips this and goes straight to the screen.
      let ack
      if(!item.redirect&&!overlay(text)&&await nova.available(task.signal)&&current()&&!/^(?:please )?(?:open|close|click|type|go to|launch|start|scroll|press|turn|switch|maximi[sz]e|minimi[sz]e)\b/i.test(text.trim())){
        const said=await nova.talk(text,item.chat||[],task.signal).catch(()=>undefined)
        if(!current())return null
        if(said?.kind==='reply'){
          recall(item,'User',text)
          recall(item,'Nova',said.reply)
          item.reply=said.reply
          return {message:said.reply}
        }
        // Nova decided the user wants a picture, in whatever words.
        if(said?.kind==='draw'&&said.reply)sketch='draw '+said.reply
        else ack=said?.reply
      }
      recall(item,'User',text)
      const computer=sketch?undefined:await planComputer(item,text,task.signal)
      if(!current())return null
      if(computer)return ack?{...computer,ack}:computer
    }
    const value=await interpret(sketch||text,item.dive,context,task.signal)
    if(!current())return null
    if(nova&&item.dive==='command'&&!sketch&&webSearch.test(text)&&value?.kind!=='search')return null
    const action=plan(value,item.dive,sketch||text)
    if(!action)return null
    if(action.message){
      if(/catalog|can.t (?:open|click|interact)|not supported/i.test(action.message))action.message='Nova screen control isn’t available for this task.'
      item.reply=action.message
      mascot?.say(item.reply,'review','response')
      return action
    }
    const visual=visualFor(action.steps[0])
    let snapshot
    if(visual?.kind==='click'){
      // The shared service can only invoke the navigation buttons in dive.cjs.
      action.review=false
      snapshot=await require('./ink.cjs').locate(visual.control,task.signal)
      await drawingSurface().show(visual,snapshot,task.signal)
    }
    if(!current())return null
    const id=require('node:crypto').randomUUID()
    item.plan={action,id,visual,snapshot}
    if(snapshot&&action.review)offerConfirmation(item,id)
    if(action.review)mascot?.say(snapshot?'Check the highlighted button before choosing Run.':
      'Review the action in the Flowbar.','review',snapshot?'confirmation':'proposal')
    return {id,labels:action.steps.map(step=>step.label),review:action.review,
      ...(snapshot?{click:true,confirmKey:!!item.confirmKey}:{})}
  }catch(error){
    if(!current())return null
    item.reply=error?.code==='missing_control'?'I couldn’t identify one matching control in the active window.':
      error?.code==='unconfigured'?'The SignFlow service isn’t connected. Dictation is still available.':
      error?.code==='limit'?'The Flow Dive usage limit was reached. Dictation is still available.':
      'I couldn’t reach the Flow Dive model. No action ran.'
    mascot?.say(item.reply,'review','error')
    return {message:item.reply}
  }
}
async function diveRun(item,id){
  const saved=item.plan
  if(!commandReady(item)||!saved||saved.id!==id||item.diveRan||
    !item.win.isVisible()||quitting||saved.action.review&&!item.expanded&&!item.live)throw Error('Unavailable')
  releaseConfirm(item)
  rememberDive()
  item.diveRan=true
  item.plan=undefined
  if(saved.task)return runComputer(item,saved.task)
  let count=0
  try{
    for(const step of saved.action.steps){
      if(bar!==item||quitting||item.canceled||!item.win.isVisible())break
      if(saved.visual){
        const v=saved.visual, signal=item.planning.signal
        if(v.kind==='click'){
          ink?.clear()
          // Wait for the transparent overlay to leave hit testing.
          await new Promise(done=>setTimeout(done,80))
          signal.throwIfAborted()
          // Click review already leaves the bar nonactivating. Reapplying
          // setFocusable(false) would ask Windows to change foreground
          // while the target still has its invoke event queued.
          await require('./ink.cjs').locate(v.control,signal,saved.snapshot)
        }else{
          const snapshot=v.kind==='mark'?await require('./ink.cjs').locate(v.control,signal):undefined
          await drawingSurface().show(v,snapshot,signal)
        }
      }else await require('./dive.cjs').launch(step)
      count++
    }
    if(bar===item&&!item.canceled&&count===1&&saved.action.steps.length===1)
      rememberDive(saved.action.steps[0])
    if(count===saved.action.steps.length){
      const labels=saved.action.steps.map(step=>step.label)
      const v=saved.visual
      item.caption=v?.kind==='mark'?'Here’s '+v.control+'.':v?.kind==='draw'?'Here’s my sketch of '+v.subject+'.':
        v?.kind==='click'?'Clicked '+v.control+'.':labels.some(s=>s.startsWith('Search '))?'Opening your search.':
        'Opening '+labels.map(s=>s.replace(/^Open /,'')).join(', ')+'.'
    }
    return {count}
  }catch(error){
    const messages={missing_control:'I couldn’t verify a matching control. Check the active window.',
      browser_missing:'That browser isn’t installed. Try again without naming a browser.',
      app_missing:mac?'That app wasn’t found on this Mac.':'That app wasn’t found on this PC.'}
    item.reply=messages[error?.code]||(mac?'macOS couldn’t complete the action.':'Windows couldn’t complete the action.')
    return {count,error:item.reply}
  }finally{item.diveComplete=true}
}
// The camera-capable surface takes the place of idle Nova. Keep its face
// anchored across preview and review resizes, including on secondary screens.
function surfaceBounds(item,width,height){
  const b=barBounds(item.area,width,height,item.strict&&width>200||item.live&&width>200)
  if(!b||!item.anchor)return b
  const {area,anchor}=item
  const clamp=(v,left,right)=>Math.max(left,Math.min(right,Math.round(v)))
  if(item.placement){
    // Keep the dragged title bar steady as captions and camera preview resize.
    b.x=clamp(item.placement.x,area.x,area.x+area.width-b.width)
    b.y=clamp(item.placement.y,area.y,area.y+area.height-b.height)
    return b
  }
  b.x=clamp(anchor.x-b.width/2,area.x,area.x+area.width-b.width)
  b.y=clamp(anchor.y+47-b.height,area.y,area.y+area.height-b.height)
  return b
}
function openBar(target,dive,typed=false,draft) {
  if (bar||quitting||inserting||editorCapturing) return reset()
  const {screen}=require('electron')
  const area=draft?screen.getDisplayMatching(panel.getBounds()).workArea:
    screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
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
  if(draft){
    item.draft=++draftSequence
    item.manual=draft==='button'
    panel.webContents.send('signflow:draft',{id:item.draft,phase:'start'})
  }
  item.dive=dive
  item.typed=typed
  item.live=dive==='command'&&!typed&&!!keepSigning()
  if(dive){
    item.anchor=mascot?.anchor?.()||screen.getCursorScreenPoint()
    item.area=screen.getDisplayNearestPoint(item.anchor).workArea
    win.setBounds(surfaceBounds(item,164,76))
    // Only native user moves emit will-move. Ignore our own setBounds calls.
    let dragging=false
    win.on('will-move',()=>{dragging=true})
    win.on('moved',()=>{
      if(!dragging||bar!==item||win.isDestroyed())return
      dragging=false
      const bounds=win.getBounds()
      item.area=screen.getDisplayMatching(bounds).workArea
      item.placement={x:bounds.x,y:bounds.y}
      const fitted=surfaceBounds(item,bounds.width,bounds.height)
      if(fitted&&(bounds.x!==fitted.x||bounds.y!==fitted.y))win.setBounds(fitted)
    })
  }
  if(!draft&&!dive&&autoSign()&&context.active()){
    mascot?.hide()
    context.begin(item)
  }
  item.target=target
  target?.found.then(field=>{
    if(!field||bar!==item||item.canceled||capture!==target)return
    item.field=field
    try {
      item.area=screen.getDisplayMatching(mac?field:screen.screenToDipRect(null,field)).workArea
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
    focusable:false,...(mac?{type:'panel',acceptFirstMouse:true}:{}),
    show:false,frame:false,transparent:true,backgroundColor:'#00000000',
    resizable:false,maximizable:false,fullscreenable:false,alwaysOnTop:true,
    skipTaskbar:true,hasShadow:false,autoHideMenuBar:true,
    webPreferences:preferences(session.fromPartition('signflow-bar'),true)
  })
  mac?.float(win)
  // Wait for both React's mounted controls and Chromium's first frame.
  const painted=new Promise(resolve=>{
    win.once('ready-to-show',resolve)
    win.once('closed',resolve)
  })
  const item={win,area,painted,lifetime:new AbortController(),ready:false,canceled:false,expanded:false}
  secureWindow(win)
  if(!mac)win.setMenu(null)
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
    context.cancel(item)
    item.sourceAbort?.abort()
    if(item.setting)syncMascot()
    item.lifetime.abort()
    item.planning?.abort()
    releaseConfirm(item)
    if(standby===item)discardStandby()
    if(bar===item){endDraft(item);disarm(item);clearTimeout(item.timeout);bar=undefined;if(item.dive)syncMascot();reset()}
  })
  // Only the expanded review card can take focus. Compact-mode destination
  // changes are checked by the native helper.
  win.on('blur',()=>{if(bar===item&&item.expanded&&!item.recovery&&!inserting){
    reset()
    if(item.strict){context.cancel(item);win.webContents.send('signflow:context-blur')}
  }})
  const failed=()=>{
    item.failed=true
    releaseConfirm(item)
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
      if(item.draft)return 'Your draft'
      if(item.strict){
        // Preserve the opening helper. It must independently match the same
        // field, selection and document at commit, including after a retake.
        context.finish(item)
      }else{
        reset()
        item.field=undefined
        if(!item.dive)item.target=captureTarget('dictation')
      }
    }
  }else if(action!==undefined||item.finishRequested)return ''
  if(item.draft)return 'Your draft'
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
// Keep the short foreground exchange atomic with the change to focusability.
// Do not send window identity to the bar, a model or persistent storage.
function promptFocus(previous){
  if(mac)return mac.promptFocus(previous)
  if(process.platform!=='win32')return ''
  try{
    const id=require('node:child_process').execFileSync(path.join(__dirname,'SignFlowLocate.exe'),
      previous?['--return',previous]:['--foreground',String(process.pid)],
      {windowsHide:true,timeout:600,shell:false,encoding:'utf8',maxBuffer:256}).trim()
    return /^-?\d+,\d+$/.test(id)?id:''
  }catch{return ''}
}
function configureBar(){
  const handle=(name,fn)=>ipcMain.handle('signflow:bar-'+name,(event,value)=>{
    if(!barEvent(event)||bar.canceled)throw Error('Unavailable')
    return fn(bar,value)
  })
  handle('my-signs',()=>mySigns.active())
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
    if(item.dive)mascot?.hide()
    item.win.showInactive()
    // Draft dictation keeps its editor on screen. For external targets,
    // keep a visible surface through the handoff. On Windows, hiding the
    // only visible window before creating a transparent one can leave the
    // first frame unpainted until a resize, even with controls in the tree.
    if(!item.draft&&panel.isVisible())panel.hide()
    item.win.webContents.invalidate()
    item.dismissSeconds=dismissSeconds()
    item.preview=preview()?'always':'off'
    const custom=actionKeys?.overrides
    return {...(item.dive==='command'&&!item.typed?{handsFree:true,followUps:!!item.live,live:!!item.live}:{}),...(custom&&Object.keys(custom).length?{actionKeys:custom}:{}),...(item.strict?{scope:item.setting.scope}:{}),...(item.dive?{dive:item.dive}:{}),...(item.typed?{typed:true}:{}),label:capture?.label||'',...(item.draft?{draft:true}:{}),autoStart:item.manual||autoSign(),dismissSeconds:item.dismissSeconds,preview:item.preview,autoFrame:autoFrame()}
  })
  handle('sounds',()=>sounds())
  handle('preview',(item,action)=>{
    if (!item.ready||item.expanded||!item.win.isVisible()||action!=='hide'||item.preview!=='always') return false
    item.preview=preview(false)?'always':'off'
    return item.preview==='off'
  })
  handle('destination',destination)
  handle('source',item=>item.strict&&item.reviewed?context.inspect(item):undefined)
  handle('pin',(item,value)=>item.strict&&item.reviewed&&context.pin(item,value))
  handle('resolve',(item,input)=>{
    if(!item.strict||!item.reviewed||item.recovery||!item.win.isFocused())throw Error('Unavailable')
    return context.ask(item,input)
  })
  handle('cancel-resolution',item=>context.cancel(item))
  handle('retake',item=>{
    if(!item.ready||!item.reviewed||!item.expanded||!item.finishRequested||item.dismissed||
       item.recovery||item.canceled||item.typed||item.planning||item.plan||item.diveRan||
       inserting||editorCapturing||quitting||!(item.manual||autoSign()))return false
    disarm(item)
    context.cancel(item)
    if(!item.strict)reset()
    item.lifetime.abort()
    item.lifetime=new AbortController()
    if(!item.strict)item.target=item.field=undefined
    item.finishRequested=item.reviewed=false
    return true
  })
  ipcMain.on('signflow:bar-dive-phase',divePhase)
  function finishHearing(item){
    const pending=item.hearing
    if(!pending)return
    item.hearing=undefined
    clearTimeout(pending.timer)
    pending.signal.removeEventListener('abort',pending.finish)
    pending.resolve()
  }
  handle('nova-watch',(item,id)=>{
    if(id===null){
      if(!item.watching)return false
      finishHearing(item)
      item.watching=false
      return true
    }
    if(item.typed||!item.plan?.task?.visual||item.plan.id!==id||!autoSign()||!keepSigning())return false
    item.watching=true
    return true
  })
  handle('nova-follow',async(item,value)=>{
    const task=item.computer
    if(!item.watching||!task?.visual||!item.dive||item.typed||item.diveComplete)return 'gone'
    const signal=item.planning.signal
    if(signal.aborted)return 'gone'
    // A partial translation only marks a turn in progress. It never cancels
    // an action or enters the planner.
    if(!item.hearing){
      let resolve
      const promise=new Promise(done=>{resolve=done})
      const finish=()=>finishHearing(item)
      item.hearing={signal,promise,resolve,finish,timer:setTimeout(finish,80000),queue:Promise.resolve(),count:0}
      signal.addEventListener('abort',finish,{once:true})
    }
    const turn=item.hearing
    if(value===null){turn.listening=true;return 'listening'}
    turn.listening=false
    // A later utterance may finish before OpenAI classifies the preceding
    // one. Preserve signing order and recheck the active task after waiting.
    const previous=turn.queue
    let release
    turn.queue=new Promise(resolve=>{release=resolve})
    turn.count++
    try{
      await previous
      if(item.hearing!==turn||signal.aborted)return 'gone'
      let intent
      try{intent=await nova.follow(task,value,signal)}
      catch{
        intent=typeof value==='string'&&/^(?:stop|wait|cancel|pause)[.!?]*$/i.test(value.trim())?'stop':'unclear'
      }
      nova.trace('signed during task',intent)
      if(item.hearing!==turn||signal.aborted||item.computer!==task||!item.watching)return 'gone'
      if(intent==='append'){
        if(task.after.length>=4)return 'full'
        task.after.push(value)
      }else if(intent==='replace'||intent==='stop'){
        releaseConfirm(item)
        item.redirect={goal:task.goal,steps:task.history.slice(-6)}
        item.planning.abort()
        item.plan=item.computer=undefined
        item.diveRan=item.watching=false
        ink?.clear()
        releaseConfirm(item)
      }
      return intent
    }finally{
      release()
      turn.count--
      if(item.hearing===turn&&!turn.count&&!turn.listening)finishHearing(item)
    }
  })
  // How long the signing, the pause and the translation of one request took.
  handle('nova-timing',(item,value)=>{
    if(item.dive&&value&&typeof value==='object')nova.trace('signing',Object.fromEntries(Object.entries(value).filter(([k,v])=>/^[a-z]{1,12}$/.test(k)&&Number.isFinite(v)).slice(0,6)))
  })
  handle('dive-plan',divePlan)
  handle('dive-run',diveRun)
  handle('resize',(item,size)=>{
    const bounds=surfaceBounds(item,size?.width,size?.height)
    if(!item.ready||!bounds)return
    item.size=bounds
    item.win.setBounds(bounds)
    // The live panel shows the camera and the conversation beside the work.
    // It never takes the keyboard from the app Nova is using.
    if(size?.live&&item.live){
      if(item.expanded){item.expanded=false;disarm(item);item.win.setFocusable(false)}
      return
    }
    // Compact controls are mouse-only to preserve the caret. Review, Copy
    // and any manual access-code entry need a focusable window.
    const expanded=size.width>200
    if(item.expanded===expanded)return
    item.expanded=expanded
    if (!expanded) disarm(item)
    // A local take expands only after completion or failure (e.g. denied camera).
    else if(localProxy&&!item.watching)item.lifetime.abort()
    // A command receipt must not steal focus back from the app it opened.
    // Review a click without moving focus away from its target. The
    // read-only card has a pointer button and a temporary keyboard command.
    if(expanded&&(item.diveRan||item.plan?.task||item.plan?.snapshot||item.plan?.visual?.kind==='mark'))return
    // Electron on Windows relinquishes focus to the next visible window
    // in Z order. Keep our own topmost mascot out of that handoff.
    const yieldFocus=item.typed&&!expanded&&mascot?.visible()
    if(item.typed&&expanded)item.prior=promptFocus()
    const restore=item.typed&&!expanded&&item.win.isFocused()&&item.prior
    if(yieldFocus)mascot.hide()
    // On macOS BrowserWindow.blur() orders the panel out of view. That
    // sends visibilitychange and cancels the pending command. Keep the
    // nonactivating panel visible through review while yielding key input.
    if(!mac&&item.typed&&!expanded&&item.win.isFocused())item.win.blur()
    // A Nova approval is already non-focusable. Setting false again on
    // Windows can move foreground ownership off the approved control.
    if(expanded||item.win.isFocusable?.()!==false)item.win.setFocusable(expanded)
    if(restore)promptFocus(restore)
    if(yieldFocus)syncMascot()
    if(expanded){
      item.reviewed=true
      item.win.focus()
      // Windows can refuse the foreground change, for example while Start or
      // Search is open. A typing box without the keyboard sends every key to
      // the other app, so ask once more and otherwise close the box.
      if(item.typed)setTimeout(()=>{
        const waiting=()=>bar===item&&!item.win.isDestroyed?.()&&item.expanded&&!item.planning&&!item.plan&&!item.diveRan&&!item.win.isFocused()
        if(!waiting())return
        item.win.show()
        item.win.focus()
        setTimeout(()=>{if(waiting())disposeBar(item)},300).unref?.()
      },200).unref?.()
    }
  })
  handle('pending',pending)
  handle('dismiss',dismissReview)
  handle('recover',recover)
  handle('insert',(item,text)=>{
    // A simultaneous recovery gesture must not authorize the original
    // review button to write to the new field, or leave a stale grant.
    pending(item,false)
    if(item.draft)return writeDraft(item,text)
    if(item.dive||item.recovery||capture!==item.target)return false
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
  if (bar?.dismissed||bar?.diveComplete) disposeBar(bar)
  if (bar) {
    if (!bar.ready) return cancelBar()
    // Only the renderer knows whether a repeat means Finish or Cancel.
    // Finish requests its own foreground snapshot through destination().
    if (!bar.canceled && !bar.win.isDestroyed()) bar.win.webContents.send('signflow:repeat')
    return
  }
  if(editorCapturing){
    if(panel.isVisible())panel.webContents.send('signflow:finish-signing')
    else show()
    return
  }
  if (capture && !capture.label) return reset()
  reset()
  watchEscape()
  if(draftFocused&&panel.isFocused()&&panel.isVisible()){
    return openBar(undefined,undefined,false,'shortcut')
  }
  // Hiding our focused editor can expose a different application's field.
  // That field was never the destination of the user's shortcut.
  openBar(panel.isFocused()?undefined:captureTarget(context.active()?'context':'dictation'))
}

function captureTarget(mode) {
  // Ordinary Windows dictation needs only a foreground window. Context
  // retargeting keeps its existing field snapshot without collecting context.
  const flags=mode==='context'?['--context']:mode==='dictation'?['--paste']:[]
  let helper
  try {
    if(mac&&!mac.trusted())return
    helper = spawn(mac?mac.helper('SignFlowAX'):path.join(__dirname, 'SignFlowTarget.exe'), [String(process.pid),...flags], {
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
  // an always-on-top panel can leave no foreground window at all.
  if (!inPlace) {
    if(mac)app.hide()
    else owner.minimize()
  }
  const success = await new Promise(resolve => {
    const watchdog = setTimeout(() => { target.kill(); resolve(false) }, 3500)
    target.once('exit', code => { clearTimeout(watchdog); resolve(code === 0) })
    target.stdin.end(Buffer.from(text, 'utf8').toString('base64') + '\n')
  })
  inserting = false
  if (!quitting && !owner.isDestroyed()) {
    if(mac&&!inPlace){
      // Unhide only after the accessibility transaction has finished.
      if(success&&owner!==panel)owner.hide()
      app.show()
    }
    if(owner===panel) show()
    else if(bar?.closeAfterWrite)disposeBar(bar)
    else if(!inPlace&&!success){owner.restore();owner.show();owner.focus()}
  }
  return success
}

function configureSession(ses,window,allowVideo=()=>true,serviceAccess=true) {
  const assets = new Map([
    ['/index.html','text/html; charset=utf-8'], ['/app.js','text/javascript; charset=utf-8'],
    ['/framing.js','text/javascript; charset=utf-8'], ['/style.css','text/css'], ['/inter.woff2','font/woff2'], ['/icon.ico','image/x-icon'],
    // Hand tracking for My Signs. Loaded only when that feature is used.
    ['/hands.js','text/javascript; charset=utf-8'], ['/vision_wasm_internal.js','text/javascript; charset=utf-8'],
    ['/vision_wasm_internal.wasm','application/wasm'], ['/hand_landmarker.task','application/octet-stream']
  ])
  ses.protocol.handle('app', request => {
    const url = new URL(request.url)
    if (serviceAccess && localProxy && request.method === 'POST') {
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
      headers: {'Content-Type': assets.get(url.pathname), 'X-Content-Type-Options':'nosniff',
        // The hand tracking worker may only load its own local files.
        ...(url.pathname==='/hands.js'?{'Content-Security-Policy':"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'"}:{})}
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
    ()=>bar?.ready&&!bar.typed&&!bar.canceled&&!bar.dismissed?bar.win:undefined,
    ()=>!!bar?.manual||autoSign())
  configureBar()
  panel = new BrowserWindow({
    title: 'SignFlow', icon, width: 464, height: 780, minWidth: 348, minHeight: 440,
    show: false, alwaysOnTop: false, backgroundColor: '#f6f7fc',
    webPreferences: preferences(ses)
  })
  if(!mac)panel.setMenu(null)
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
  if(mac)handle('mac-permissions',action=>{
    if(action!==undefined&&!panel.isVisible())throw Error('Unavailable')
    return mac.permissions(action)
  })
  handle('context',value=>context.configure(value))
  handle('my-signs',value=>mySigns.request(value))
  handle('pin',value=>context.pin(context.panel,value))
  handle('resolve',input=>{
    if(bar||!panel.isVisible())throw Error('Unavailable')
    return context.ask(context.panel,input)
  })
  handle('cancel-resolution',()=>context.cancel(context.panel))
  panel.on('hide',()=>context.cancel(context.panel))
  handle('live-setup',input=>{
    if(input===undefined)return setupFailed?'unavailable':profile.setup()
    if(bar||editorCapturing||inserting||quitting)return 'failed'
    const result=profile.setup(input)
    if(result==='saved'){
      restartPending=true
      if(shortcuts)syncTypedShortcut()
      syncMascot()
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
  handle('dive-mascot',value=>{
    const enabled=mascotEnabled(value)
    if(typeof value==='boolean')syncMascot()
    return enabled
  })
  handle('draft-focus',active=>{draftFocused=active===true})
  handle('draft-start',()=>{
    if(!draftFocused||!panel.isFocused()||!panel.isVisible()||!localProxy||restartPending||
       editorCapturing||inserting||quitting)return false
    if(bar?.dismissed||bar?.diveComplete&&!bar.live)disposeBar(bar)
    if(bar)return false
    reset()
    watchEscape()
    return !!openBar(undefined,undefined,false,'button')
  })
  handle('draft-received',value=>{
    if(bar?.draft&&value?.id===bar.draft)bar.ack?.(value.ok===true)
  })
  const leaveDraft=()=>{
    draftFocused=false
    if(bar?.draft)cancelBar()
  }
  panel.on('hide',leaveDraft)
  panel.on('minimize',leaveDraft)
  wc.on('render-process-gone',leaveDraft)
  actionKeys=createActionKeys(globalShortcut,app.getPath('userData'),triggerDive,typedKey)
  handle('nova-follow-ups',keepSigning)
  handle('record-shortcut',active=>{recordingShortcut=active===true})
  handle('action-keys',async change=>{
    if(change===undefined)return actionKeys.keys
    const signing=await shortcuts?.current()
    if(bar||quitting||inserting||!panel.isFocused())return false
    return actionKeys.change(change?.id,change?.value,signing)?actionKeys.keys:false
  })
  handle('dive-key',()=>actionKeys.registered)
  handle('dive-start',mode=>panel.isVisible()&&panel.isFocused()&&startDive(mode))
  handle('sounds',sounds)
  handle('dismiss-seconds',dismissSeconds)
  handle('preview',preview)
  handle('auto-frame',autoFrame)
  handle('signing-model',signingModel)
  handle('effective-model',()=>effectiveModel)
  handle('auto-sign',value=>{
    const enabled=autoSign(value)
    if(!enabled){rememberDive();discardStandby()}
    else if(localProxy&&value===true)prepareBar()
    if(shortcuts&&typeof value==='boolean')syncTypedShortcut()
    if(typeof value==='boolean')syncMascot()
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
    const next=shortcutName(keys)
    if(next===typedKey||Object.values(actionKeys.keys).includes(next))return false
    if (!await shortcuts?.register(keys)) return false
    try { writeFileSync(pref, next) } catch { /* active for this session */ }
    return true
  })

  if(localProxy)prepareBar()
  return {panel, page, openBar, pickTarget, prepareBar, startDive, syncTypedShortcut}
}

function activate() {
  initMascot()
  syncMascot()
  if(mac)Menu.setApplicationMenu(Menu.buildFromTemplate([
    {role:'appMenu'},{role:'editMenu'},{role:'windowMenu'}
  ]))
  tray = new Tray(mac?require('electron').nativeImage.createFromPath(icon).resize({width:18}):icon)
  tray.setToolTip('SignFlow · Shortcut unavailable')
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Show SignFlow', click: show },
    { label: 'Flow Dive', click: () => { if(!startDive()&&!bar)show() } },
    { label: 'Hide', click: () => { cancelBar(); reset(); panel.hide() } },
    { type: 'separator' },
    { label: 'Quit SignFlow', click: () => app.quit() }
  ]))
  if(!mac)tray.on('click', show)
  shortcuts = createShortcuts(globalShortcut, key=>{if(!recorded(key))pickTarget()}, label => tray.setToolTip('SignFlow · '+label))
  let saved = doubleCaps
  try { saved = shortcutName(readFileSync(pref, 'utf8')) || saved } catch {}
  void shortcuts.register(saved)
  syncTypedShortcut()
  actionKeys.start()
}
function triggerDive(){
  if(recorded(actionKeys.keys.dive))return
  if(bar?.dive&&!bar.diveComplete)pickTarget()
  else if(!startDive()&&!bar&&!editorCapturing)show()
}
module.exports = {start, configure, initMascot}
