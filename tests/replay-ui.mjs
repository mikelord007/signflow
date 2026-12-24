// No hardware or remote services. A generated color pattern exercises the real
// Chromium MediaRecorder, blob playback and local review components.
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {readFileSync,mkdirSync,existsSync} from 'node:fs'
import {resolve} from 'node:path'
import {localModules} from '../scripts/bundle.mjs'

const harness={name:'review-fixture',setup(b){
  b.onResolve({filter:/review-fixture\.tsx$/},()=>({path:resolve('tests/review-fixture.tsx'),namespace:'fixture'}))
  b.onLoad({filter:/.*/,namespace:'fixture'},()=>({loader:'tsx',contents:`
    import {useState} from 'react'
    import {createRoot} from 'react-dom/client'
    import {ReviewPanel,KeepTake,useReview} from '../packages/ui/review'
    function App(){
      const review=useReview(), [text,set]=useState('First. Second.')
      window.review=review
      window.commit=set
      return <div className="workspace">
        <p id="text">{text}</p>
        <KeepTake review={review}/>
        <ReviewPanel review={review} busy={false} text={text} revision={1}
          live={true} practice={true} onResolved={set} onChange={set}/>
      </div>
    }
    createRoot(document.querySelector('#root')).render(<App/>)
  `}))
}}
const output=await build({entryPoints:['review-fixture.tsx'],plugins:[harness,localModules],
  bundle:true,write:false,jsx:'automatic',minify:true,define:{'process.env.NODE_ENV':'"production"'}})
mkdirSync('.work',{recursive:true})
process.env.TMP=process.env.TEMP=process.env.TMPDIR=resolve('.work')
const chrome='C:/Program Files/Google/Chrome/Application/chrome.exe'
const browser=await chromium.launch({headless:true,
  executablePath:process.env.CHROME_PATH||(existsSync(chrome)?chrome:undefined),
  args:['--disable-background-networking','--disable-accelerated-2d-canvas','--disable-gpu']})
try{
  const page=await browser.newPage({viewport:{width:320,height:900},serviceWorkers:'block'})
  const errors=[]
  page.on('pageerror',err=>errors.push(err.message))
  page.setDefaultTimeout(5000)
  await page.route('**/*',r=>{
    if(r.request().url()==='https://review.invalid/')return r.fulfill({contentType:'text/html',body:'<div id="root"></div>'})
    errors.push('Unexpected network request '+r.request().url())
    return r.abort()
  })
  await page.goto('https://review.invalid/')
  await page.addStyleTag({content:readFileSync('packages/ui/style.css','utf8').replace(/@font-face[^}]*}/,'')+
    readFileSync('packages/ui/review.css','utf8')})
  await page.addScriptTag({content:output.outputFiles[0].text})
  const button=name=>page.getByRole('button',{name,exact:true})
  const click=name=>button(name).click()
  const keep=page.getByLabel('Keep this take for review')
  assert.equal(await keep.isChecked(),false)
  await click('Try a translation change')
  assert.ok(await page.evaluate(()=>review.blocked))
  await click('Use earlier')
  await click('Apply readings')
  assert.equal(await page.textContent('#text'),'Thanks for asking. I can’t do Tuesday. Please send the link.')
  await click('Add a missing thought')
  await page.getByLabel('Insert position').selectOption('1')
  await page.getByLabel('Missing thought').fill('I am glad.')
  await click('Preview')
  await click('Add to draft')
  assert.equal(await page.textContent('#text'),'Thanks for asking. I am glad. I can’t do Tuesday. Please send the link.')
  await page.evaluate(()=>{
    window.revoked=[]
    const revoke=URL.revokeObjectURL
    URL.revokeObjectURL=url=>{revoked.push(url);revoke(url)}
    navigator.mediaDevices.getUserMedia=()=>{throw Error('Unexpected camera request')}
    window.capture=async(retain)=>{
      const canvas=document.createElement('canvas')
      canvas.width=640;canvas.height=480
      const context=canvas.getContext('2d',{willReadFrequently:true})
      const stream=canvas.captureStream(0)
      const [track]=stream.getVideoTracks()
      const text='Can we meet?'
      review.begin(stream)
      review.delta(text,'one')
      if(retain){
        for(let frame=0;frame<15;frame++){
          context.fillStyle='rgb('+frame*16+',70,70)'
          context.fillRect(0,0,640,480)
          track.requestFrame()
          await new Promise(resolve=>setTimeout(resolve,90))
        }
      }
      review.stop()
      commit(review.finish(text,'one',[{text,start:.1,end:.8}]))
      track.stop()
    }
  })
  await page.evaluate(()=>capture(false))
  assert.equal(await page.evaluate(()=>review.clips.ids.length),0)
  assert.equal(await button('Replay take').count(),0)
  await keep.check()
  await page.evaluate(()=>capture(true))
  assert.equal(await keep.isChecked(),false,'the next take needs fresh consent')
  await click('Replay take')
  await page.waitForFunction(()=>document.querySelector('video')?.readyState>=2)
  await page.getByLabel('Speed').selectOption('0.75')
  await page.getByLabel('Loop').check()
  await click('Replay')
  await page.waitForFunction(()=>document.querySelector('video')?.currentTime>0)
  assert.equal(await page.locator('video').evaluate(el=>el.playbackRate),.75)
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await click('Delete recording')
  await page.locator('video').waitFor({state:'detached'})
  assert.equal(await page.evaluate(()=>review.clips.ids.length),0)
  assert.equal(await page.evaluate(()=>revoked.length),1)
  assert.equal(await page.textContent('#text'),'Can we meet?')
  await keep.check()
  await page.evaluate(()=>capture(true))
  await click('Local recordings (1)')
  await click('Replay sentence')
  await page.getByText(/Approximate interval/).waitFor()
  await page.evaluate(()=>review.clear())
  await page.locator('video').waitFor({state:'detached'})
  assert.equal(await page.evaluate(()=>revoked.length),2)
  assert.deepEqual(errors,[])
  console.log('Chrome '+browser.version()+': isolated review, gap, opt-in MediaRecorder, playback, deletion and clear passed.')
}finally{await browser.close()}
