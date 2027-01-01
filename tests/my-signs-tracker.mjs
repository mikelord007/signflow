// Load the packaged hand tracker with the network blocked. The camera is a
// drawn canvas, so this proves offline loading and a well-formed result. It
// cannot prove tracking accuracy on a real hand.
import {build} from 'esbuild'
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {localModules} from '../scripts/bundle.mjs'
const script=(await build({entryPoints:['packages/media/hand-tracker.ts'],plugins:[localModules],bundle:true,write:false,format:'iife',globalName:'S'})).outputFiles[0].text
const types={'hands.js':'text/javascript','vision_wasm_internal.js':'text/javascript','vision_wasm_internal.wasm':'application/wasm','hand_landmarker.task':'application/octet-stream'}
const csp=readFileSync('dist/desktop/index.html','utf8').match(/<meta http-equiv="Content-Security-Policy"[^>]*>/)[0]
const chrome='C:/Program Files/Google/Chrome/Application/chrome.exe'
const executablePath=process.env.CHROME_PATH||[chrome,chromium.executablePath()].find(path=>existsSync(path))
const browser=await chromium.launch({executablePath,args:['--disable-background-networking']})
try{
  const context=await browser.newContext()
  const p=await context.newPage()
  const loaded=[],unexpected=[]
  p.on('pageerror',e=>unexpected.push(e.message))
  await context.route('**/*',r=>{
    const url=new URL(r.request().url()),name=url.pathname.slice(1)
    if(url.origin==='https://signflow.invalid'){
      if(!name)return r.fulfill({contentType:'text/html',body:'<!doctype html>'+csp+'<title>Offline hand tracker</title><script src="/tracker.js"></script>'})
      if(name==='tracker.js')return r.fulfill({contentType:'text/javascript',body:script})
      if(types[name]){loaded.push(name);return r.fulfill({contentType:types[name],body:readFileSync('dist/desktop/'+name)})}
    }
    unexpected.push(url.href);return r.abort()
  })
  await p.goto('https://signflow.invalid/')
  const result=await p.evaluate(()=>new Promise(done=>{
    const canvas=document.createElement('canvas')
    canvas.width=320;canvas.height=240
    const ctx=canvas.getContext('2d')
    let n=0
    const paint=setInterval(()=>{ctx.fillStyle=n++%2?'#667':'#778';ctx.fillRect(0,0,320,240)},40)
    const stream=canvas.captureStream(25)
    const frames=[],began=performance.now()
    let first=0
    const stop=S.trackHands(stream,{
      frame:(frame,aspect)=>{
        first||=performance.now()-began
        frames.push({t:frame.t,hands:frame.hands.length,aspect})
        if(frames.length===12){stop();clearInterval(paint);done({frames,first})}
      },
      failed:()=>{clearInterval(paint);done({failed:true,frames})}
    })
    setTimeout(()=>done({timeout:true,frames}),90000)
  }))
  assert.ok(!result.failed&&!result.timeout,JSON.stringify(result))
  assert.equal(result.frames.length,12)
  assert.ok(result.frames.every((frame,i)=>frame.hands===0&&Math.abs(frame.aspect-4/3)<.01&&(!i||frame.t>result.frames[i-1].t)))
  assert.deepEqual([...new Set(loaded)].sort(),Object.keys(types).sort())
  // Nothing left the page: no vendor statistics, no model download.
  await p.waitForTimeout(1500)
  assert.deepEqual(unexpected,[])
  const gaps=result.frames.slice(1).map((frame,i)=>frame.t-result.frames[i].t).sort((a,b)=>a-b)
  console.log('my-signs tracker: offline cold start '+Math.round(result.first)+' ms, median frame gap '+Math.round(gaps[5])+' ms')
}finally{await browser.close()}
