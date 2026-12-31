'use strict'
const {execFile}=require('node:child_process')
const {join}=require('node:path')
const {randomUUID}=require('node:crypto')

// All coordinates passed to the PMv2 helper are physical. Map the centre
// *on that display* rather than multiplying a virtual-desktop origin by DPI.
function displayGeometry(screen,id,mac=process.platform==='darwin'){
  const displays=screen.getAllDisplays()
  const display=displays.find(d=>d.id===id)
  if(!display||!Number.isSafeInteger(id)||id===-1)return null
  const {bounds:b,scaleFactor:s}=display
  if(mac)return {rect:[b.x,b.y,b.width,b.height].join(','),label:'Display '+(displays.indexOf(display)+1)}
  const {x,y}=screen.dipToScreenPoint({x:b.x+Math.floor(b.width/2),y:b.y+Math.floor(b.height/2)})
  const rect=[x,y,Math.round(b.width*s),Math.round(b.height*s)]
  if(!rect.every(Number.isSafeInteger)||rect[2]<1||rect[3]<1)return null
  return {rect:rect.join(','),label:'Display '+(displays.indexOf(display)+1)}
}

const validId=value=>typeof value==='string'&&/^-?\d{1,20},\d{1,10},\d{1,20},[0-9A-F]{64}$/.test(value)
function decode(raw,source,previous){
  const {identity,app,method,lines}=JSON.parse(raw)
  if(!validId(identity)||previous&&previous.identity!==identity||
    !['uia','ocr','ax'].includes(method)||typeof app!=='string'||!app||app.length>128||
    !Array.isArray(lines)||!lines.length||lines.length>160)return null
  const clean=[]
  for(const {text,x,y,width,height} of lines){
    if(typeof text!=='string'||!text.trim()||text.length>4096||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u202a-\u202e\u2066-\u2069]/u.test(text)||
      ![x,y,width,height].every(n=>Number.isFinite(n)&&Math.abs(n)<1000000)||
      width<=0||height<=0)return null
    clean.push({text,x,y,width,height})
  }
  const quote=clean.map(l=>l.text).join('\n')
  if(quote.length>16384)return null
  return {id:randomUUID(),identity,source:source||app,method,quote,lines:clean}
}

// Called only for the chosen scope at invocation or an explicit recheck.
// No clipboard, file, command shell, image IPC or ability to pick another
// window on a failed recheck. An unavailable source never broadens scope.
async function captureSource(options,signal,previous,run=execFile){
  try{
    const {scope,display,crop,ocr}=options
    if(!['selection','window','display'].includes(scope)||signal?.aborted||
      previous&&!validId(previous.identity)||scope==='selection'&&(crop||ocr))return null
    const monitor=scope==='display'?displayGeometry(require('electron').screen,display):null
    if(scope==='display'&&!monitor)return null
    const {x,y,width:w,height:h}=crop??{x:0,y:0,width:1,height:1}
    if(![x,y,w,h].every(Number.isFinite)||x<0||y<0||w<=0||h<=0||x+w>1||y+h>1)return null
    const args=[String(process.pid),scope,monitor?.rect||'-',[x,y,w,h].join(','),
      ocr===true?'ocr':'auto',previous?.identity||'-']
    if(process.platform==='darwin'){
      const raw=await require('./mac.cjs').source(args,signal,run)
      return raw&&!signal?.aborted?decode(raw,monitor?.label,previous):null
    }
    const output=await new Promise(resolve=>{
      run(join(__dirname,'SignFlowSource.exe'),args,
        {windowsHide:true,shell:false,signal,timeout:7000,maxBuffer:196608,encoding:'utf8'},
        (error,stdout)=>resolve(error?null:stdout))
    })
    return !output||signal?.aborted?null:decode(output,monitor?.label,previous)
  }catch{return null}
}
module.exports={captureSource,displayGeometry,decode}
