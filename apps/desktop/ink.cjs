'use strict'
const {execFile}=require('node:child_process')
const {join}=require('node:path')
const snapshot=/^(-?\d+),(-?\d+),(\d+),(\d+),(-?\d+),(\d+),(-?\d+(?:\.-?\d+)*)$/
function locate(control,signal,verify,run=execFile){
  const args=[control,'--exclude-pid',String(process.pid)]
  if(verify)args.push('--invoke',verify)
  return new Promise((resolve,reject)=>{
    run(process.platform==='darwin'?require('./mac.cjs').helper('SignFlowLocate'):join(__dirname,'SignFlowLocate.exe'),args,
      {windowsHide:true,timeout:2500,maxBuffer:1024,shell:false,signal},(error,stdout)=>{
        const id=stdout?.trim()
        if(error||!snapshot.test(id)||signal.aborted||verify&&verify!==id)
          return reject(Object.assign(Error(),{code:'missing_control'}))
        resolve(id)
      })
  })
}
function layout(screen,visual,id){
  if(visual.kind==='draw')
    return {bounds:screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea,scene:visual}
  if(!snapshot.test(id))throw Error()
  const [x,y,width,height]=id.split(',').map(Number)
  if(![x,y,width,height].every(Number.isSafeInteger)||width<1||height<1)throw Error()
  const rect=process.platform==='darwin'?{x,y,width,height}:screen.screenToDipRect(null,{x,y,width,height})
  const {bounds}=screen.getDisplayMatching(rect)
  if(rect.x+rect.width<=bounds.x||rect.x>=bounds.x+bounds.width||
     rect.y+rect.height<=bounds.y||rect.y>=bounds.y+bounds.height)throw Error()
  return {bounds,scene:{...visual,rect:{...rect,x:rect.x-bounds.x,y:rect.y-bounds.y}}}
}
function createInk(page,prefs){
  const {screen,BrowserWindow,ipcMain}=require('electron')
  let overlay
  ipcMain.handle('signflow:ink-ready',event=>{
    const wc=overlay?.win.webContents
    if(!wc||event.sender!==wc||event.senderFrame!==wc.mainFrame||wc.getURL()!==page)throw Error()
    return overlay.scene
  })
  function clear(){
    if(!overlay)return
    const old=overlay
    overlay=undefined
    if(!old.win.isDestroyed())old.win.destroy()
  }
  async function show(visual,id,signal){
    clear()
    signal.throwIfAborted()
    const {bounds,scene}=layout(screen,visual,id)
    const win=new BrowserWindow({...bounds,show:false,focusable:false,frame:false,transparent:true,
      skipTaskbar:true,hasShadow:false,alwaysOnTop:true,resizable:false,movable:false,
      backgroundColor:'#00000000',webPreferences:prefs})
    if(process.platform==='darwin')require('./mac.cjs').float(win)
    overlay={win,scene}
    win.setIgnoreMouseEvents(true)
    if(process.platform!=='darwin')win.setMenu(null)
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
    for(const event of ['will-navigate','will-frame-navigate','will-attach-webview'])
      win.webContents.on(event,e=>e.preventDefault())
    const close=()=>{if(overlay?.win===win)clear()}
    signal.addEventListener('abort',close,{once:true})
    win.once('closed',()=>{signal.removeEventListener('abort',close);if(overlay?.win===win)overlay=undefined})
    win.webContents.once('render-process-gone',close)
    try{
      await win.loadURL(page)
      signal.throwIfAborted()
      if(win.isDestroyed())throw Error()
      win.showInactive()
    }catch(error){close();throw error}
  }
  return {show,clear}
}
module.exports={locate,layout,createInk}
