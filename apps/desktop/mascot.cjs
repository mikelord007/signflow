'use strict'
const {readFileSync,writeFileSync}=require('node:fs')
const {join}=require('node:path')

const size=56, bubbleWidth=240, gap=8, bubbleHeight=136
const clamp=(value,min,max)=>Math.max(min,Math.min(value,max))
const channels=['move','press','hide','close']
const changes=['display-added','display-removed','display-metrics-changed']

// Persist the circle's top-left in screen DIPs, never the expanded window
// rectangle. Text and state are transient and never written to disk.
function readPosition(file){
  try{
    const {x,y}=JSON.parse(readFileSync(file,'utf8'))
    if([x,y].every(v=>Number.isInteger(v)&&Math.abs(v)<=1000000))return {x,y}
  }catch{ /* First run or an unreadable position. */ }
}

function createMascot({panel,page,preferences,start,active,enabled,cancel}){
  const {app,BrowserWindow,ipcMain,screen}=require('electron')
  const file=join(app.getPath('userData'),'mascot-position.json')
  let point=readPosition(file)
  let win,drag,view,painted=false,ready=false,wanted=false,destroyed=false
  let text='',state='idle',stage='idle',cancelTimer,lastDrop=-Infinity

  function visible(){return !!win&&!win.isDestroyed()&&win.isVisible()}
  function reveal(){
    if(wanted&&painted&&ready&&!visible()&&enabled())win.showInactive()
  }
  function layout(area){
    if(!area){
      if(point)area=screen.getDisplayNearestPoint({x:point.x+size/2,y:point.y+size/2}).workArea
      else{
        area=(panel.isVisible()?screen.getDisplayMatching(panel.getBounds()):screen.getPrimaryDisplay()).workArea
        point={x:area.x+area.width-size-24,y:area.y+Math.round((area.height-size)*.65)}
      }
    }
    const x=clamp(point.x,area.x,area.x+area.width-size)
    const y=clamp(point.y,area.y,area.y+area.height-size)
    point={x,y}
    const left=x-area.x,right=area.x+area.width-x-size
    const side=left>=right?'left':'right'
    const extra=text?Math.min(bubbleWidth+gap,Math.max(left,right)):0
    const height=text?Math.min(bubbleHeight,area.height):size
    const top=clamp(y-Math.floor((height-size)/2),area.y,area.y+area.height-height)
    const offsetY=y-top
    const bounds={x:x-(side==='left'?extra:0),y:top,width:size+extra,height}
    const changed=!view||view.side!==side||view.offsetY!==offsetY||view.text!==text||view.state!==state||view.stage!==stage
    view={text,state,stage,side,offsetY}
    if(win&&!win.isDestroyed()){
      win.setBounds(bounds)
      if(changed&&ready)win.webContents.send('signflow:mascot-update',view)
    }
    return bounds
  }
  function show(){
    if(destroyed||!enabled())return false
    wanted=true
    if(win){layout();reveal();return true}
    const prefs=preferences()
    // This partition is exclusive to the mascot. It has no camera,
    // launcher credentials or reason to open a network connection.
    prefs.session.setPermissionRequestHandler((_wc,_name,done)=>done(false))
    prefs.session.setPermissionCheckHandler(()=>false)
    prefs.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},
      (_details,done)=>done({cancel:true}))
    const current=win=new BrowserWindow({
      ...layout(),title:'Flow Dive',...(process.platform==='darwin'?{type:'panel',acceptFirstMouse:true}:{}),show:false,focusable:false,frame:false,transparent:true,
      backgroundColor:'#00000000',alwaysOnTop:true,skipTaskbar:true,hasShadow:false,
      resizable:false,maximizable:false,minimizable:false,fullscreenable:false,
      webPreferences:{...prefs,sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,
        webviewTag:false,devTools:false}
    })
    if(process.platform==='darwin')require('./mac.cjs').float(current)
    if(process.platform!=='darwin')current.setMenu(null)
    const wc=current.webContents
    wc.setWindowOpenHandler(()=>({action:'deny'}))
    for(const event of ['will-navigate','will-frame-navigate','will-attach-webview'])
      wc.on(event,e=>e.preventDefault())
    current.once('ready-to-show',()=>{
      if(win!==current)return
      painted=true
      reveal()
    })
    current.once('closed',()=>{
      if(win!==current)return
      win=drag=undefined
      ready=painted=wanted=false
      text=''
      clearTimeout(cancelTimer)
      stage=state='idle'
    })
    function failed(){if(!current.isDestroyed())current.destroy()}
    wc.once('render-process-gone',failed)
    current.loadURL(page).catch(failed)
    return true
  }
  function say(message,mood='idle',next=mood){
    clearTimeout(cancelTimer)
    if(!wanted)return
    text=typeof message==='string'?Array.from(message.trim()).slice(0,140).join(''):''
    state=mood
    stage=next
    layout()
  }
  // A cancellation is only certain before execution begins. A fresh request
  // replaces this notice and cancels its timer, including during startup.
  function settle(canceled,seconds=5){
    if(!canceled||stage==='error'||!wanted)return say('')
    say('Canceled.','idle','canceled')
    if(seconds>0)cancelTimer=setTimeout(()=>say(''),seconds*1000)
  }
  function hide(){
    wanted=false
    drag=undefined
    if(visible())win.hide()
    text=''
    clearTimeout(cancelTimer)
    stage=state='idle'
    if(win)layout()
  }
  function trusted(event){
    return !!win&&!win.isDestroyed()&&event.sender===win.webContents&&
      event.senderFrame===win.webContents.mainFrame&&win.webContents.getURL()===page
  }
  function allowed(event){return wanted&&ready&&trusted(event)&&visible()}
  // Cursor coordinates come from Windows. Never accept arbitrary window
  // bounds from a renderer, or integrate per-event deltas while crossing DPIs.
  function move(event,action){
    if(!allowed(event)||!['begin','move','end'].includes(action))return
    const cursor=screen.getCursorScreenPoint()
    if(action==='begin'){
      drag={x:cursor.x-point.x,y:cursor.y-point.y}
      return
    }
    if(!drag)return
    point={x:cursor.x-drag.x,y:cursor.y-drag.y}
    layout(screen.getDisplayNearestPoint(cursor).workArea)
    if(action==='end'){
      drag=undefined
      lastDrop=performance.now()
      try{writeFileSync(file,JSON.stringify(point))}catch{ /* Keep the in-memory position. */ }
    }
  }
  function press(event){
    if(allowed(event)&&!drag&&performance.now()-lastDrop>150&&enabled())start()
  }
  function dismiss(event){
    if(!allowed(event)||active())return
    try{enabled(false)}catch{ /* A read-only profile can still hide this window. */ }
    hide()
  }
  function close(event){
    if(!allowed(event))return
    hide()
    if(active())cancel?.()
  }
  const listeners={move,press,hide:dismiss,close}
  function reposition(){if(win)layout()}
  function destroy(){
    if(destroyed)return
    destroyed=true
    clearTimeout(cancelTimer)
    for(const event of changes)screen.removeListener(event,reposition)
    ipcMain.removeHandler('signflow:mascot-ready')
    for(const name of channels)ipcMain.removeListener('signflow:mascot-'+name,listeners[name])
    if(win&&!win.isDestroyed())win.destroy()
  }
  ipcMain.handle('signflow:mascot-ready',event=>{
    if(!trusted(event))throw Error('Unavailable')
    ready=true
    reveal()
    return view
  })
  for(const name of channels)ipcMain.on('signflow:mascot-'+name,listeners[name])
  for(const event of changes)screen.on(event,reposition)
  function anchor(){
    layout()
    return {x:point.x+size/2,y:point.y+size/2}
  }
  return {show,hide,visible,say,settle,destroy,anchor}
}
module.exports={createMascot}
