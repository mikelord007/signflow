// Isolated React harness. The MP4 is a solid-color test pattern, never ASL footage.
// Route every request locally and substitute a deterministic generation service.
import assert from 'node:assert/strict'
import {readFileSync,existsSync,mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {localModules} from '../scripts/bundle.mjs'

const origin='https://avatar.invalid'
const source='  Will Tuesday work?\nPlease confirm by email.  '
const harness={name:'avatar-fixture',setup(b){
  b.onResolve({filter:/avatar-fixture\.tsx$/},()=>({path:resolve('tests/avatar-fixture.tsx'),namespace:'fixture'}))
  b.onLoad({filter:/.*/,namespace:'fixture'},()=>({loader:'tsx',contents:`
    import {createRoot} from 'react-dom/client'
    import {AvatarReader} from '../packages/ui/avatar'
    import {SupportForm} from '../packages/ui/form'
    const root=createRoot(document.querySelector('#root'))
    window.valid=true
    window.replies=0
    window.revocations=0
    const revoke=URL.revokeObjectURL
    URL.revokeObjectURL=url=>{window.revocations++; revoke(url)}
    window.show=text=>root.render(<AvatarReader text={text} verify={async()=>window.valid}
      onReply={()=>{window.replies++}}/>)
    window.showForm=()=>{
      let fields=[
        {id:'order',kind:'order',label:'Order number',previous:'SF-3456'},
        {id:'description',kind:'description',label:'Description',multiline:true,previous:'',required:true}
      ]
      window.checked=[]
      window.filled=[]
      window.signflowForm={
        capture:async()=>({field:fields.shift(),origin:'https://support.invalid'}),
        check:async id=>{
          window.checked.push(id)
          return {revision:id+'-a',error:id==='description'?'Please describe the damage to item XYZ.':undefined}
        },
        verifyError:async(id,revision)=>id==='description'&&revision==='description-a'&&window.valid,
        write:async(id,value)=>{window.filled.push([id,value]);return true},
        reset:()=>{}
      }
      root.render(<SupportForm live app={{name:'Chrome',reset:()=>{}}} camera={p=>p.replacing?
        <button onClick={()=>p.onText('A corner cracked.')}>Simulate answer</button>:null}/>)
    }
    show(${JSON.stringify(source)})
  `}))
}}
async function bundle(origin){
  const result=await build({entryPoints:['avatar-fixture.tsx'],plugins:[harness,localModules],write:false,
    bundle:true,minify:true,jsx:'automatic',define:{API_ORIGIN:JSON.stringify(origin),'process.env.NODE_ENV':'"production"'}})
  return result.outputFiles[0].text
}
mkdirSync('.work',{recursive:true})
process.env.TMP=process.env.TEMP=process.env.TMPDIR=resolve('.work')
const chrome='C:/Program Files/Google/Chrome/Application/chrome.exe'
const browser=await chromium.launch({headless:true,
  executablePath:process.env.CHROME_PATH||(existsSync(chrome)?chrome:undefined),
  args:['--disable-background-networking','--disable-accelerated-2d-canvas','--disable-gpu']})
try{
  const p=await browser.newPage({serviceWorkers:'block',viewport:{width:320,height:840}})
  p.setDefaultTimeout(4500)
  const requests=[],errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  let media,mode='ok',wake
  await p.route('**/*',async route=>{
    const req=route.request()
    if(req.url()===origin+'/')return route.fulfill({contentType:'text/html',body:'<div id="root"></div>'})
    if(req.url()!==origin+'/api/avatar'||req.method()!=='POST'){
      errors.push('Unexpected request '+req.url())
      return route.abort()
    }
    requests.push({body:req.postDataJSON(),auth:req.headers().authorization})
    if(mode==='error')return route.fulfill({status:429,json:{error:'budget'}})
    if(mode==='pending')await new Promise(resolve=>{wake=resolve})
    return route.fulfill({contentType:'video/mp4',body:media}).catch(()=>{})
  })
  await p.goto(origin)
  await p.addScriptTag({content:await bundle('')})
  await p.waitForFunction(()=>!!window.show)
  await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
  assert.equal(await p.locator('button').count(),0,'disabled builds hide the reader')
  await p.reload()
  await p.addStyleTag({content:readFileSync('packages/ui/review.css','utf8')})
  await p.addScriptTag({content:await bundle(origin)})
  media=Buffer.from(await p.evaluate(async()=>{
    const c=document.createElement('canvas')
    c.width=160;c.height=120
    const ctx=c.getContext('2d')
    const stream=c.captureStream(0)
    const [track]=stream.getVideoTracks()
    const recorder=new MediaRecorder(stream,{mimeType:'video/mp4;codecs=vp9'})
    const chunks=[]
    const done=new Promise((resolve,reject)=>{
      recorder.ondataavailable=e=>chunks.push(e.data)
      recorder.onstop=resolve
      recorder.onerror=()=>reject(Error('Test pattern unavailable'))
    })
    recorder.start()
    for(let i=0;i<12;i++){
      ctx.fillStyle='rgb('+i*20+',60,80)'
      ctx.fillRect(0,0,c.width,c.height)
      track.requestFrame()
      await new Promise(resolve=>setTimeout(resolve,60))
    }
    recorder.stop()
    await done
    track.stop()
    return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()))
  }))
  assert.equal(media.toString('ascii',4,8),'ftyp')
  const button=name=>p.getByRole('button',{name,exact:true})
  const click=name=>button(name).click()
  const consent='Send selection to Sign-Speak'
  const status=value=>p.getByRole('status').filter({hasText:value}).waitFor()
  const preview=async()=>{
    await click('View in ASL')
    assert.equal(await p.locator('.newLine').textContent(),source)
    assert.ok(await button(consent).isDisabled())
    await p.getByLabel('Avatar access code').fill('test-access')
  }
  await preview()
  await click('Cancel')
  assert.equal(requests.length,0)
  await preview()
  await p.evaluate(()=>{window.valid=false})
  await click(consent)
  await status('source changed')
  assert.equal(requests.length,0)
  await click('Close')
  await p.evaluate(()=>{window.valid=true})
  mode='error'
  await preview()
  await click(consent)
  await status('allowance')
  assert.equal(await p.locator('.newLine').textContent(),source)
  await click('Cancel')
  mode='pending'
  for(const cancel of [true,false]){
    await preview()
    const received=p.waitForRequest(origin+'/api/avatar')
    await click(consent)
    await received
    if(cancel)await click('Cancel')
    else{
      await p.evaluate(()=>{window.valid=false})
      await status('source changed')
      await click('Close')
    }
    wake()
    await p.evaluate(()=>{window.valid=true})
    assert.equal(await p.locator('video').count(),0)
  }
  mode='ok'
  for(const action of ['poll','reply-invalid','selection','reply']){
    await preview()
    await click(consent)
    await p.waitForFunction(()=>document.querySelector('video')?.readyState>=1)
    await p.getByLabel('Speed').selectOption('0.75')
    await click('Replay')
    await p.waitForFunction(()=>document.querySelector('video')?.currentTime>0)
    assert.equal(await p.locator('video').evaluate(el=>el.playbackRate),.75)
    assert.equal(await p.locator('.newLine').textContent(),source)
    if(action==='selection'){
      await p.evaluate(()=>window.show('Different text.'))
      await button('View in ASL').waitFor()
      await p.evaluate(text=>window.show(text),source)
    }else if(action==='reply')await click('Sign a reply')
    else{
      await p.evaluate(()=>{window.valid=false})
      if(action==='reply-invalid')await click('Sign a reply')
      await status('source changed')
      await click('Close')
      await p.evaluate(()=>{window.valid=true})
    }
    await p.locator('video').waitFor({state:'detached'})
    assert.equal(await p.evaluate(()=>window.replies),action==='reply'?1:0)
  }
  assert.equal(await p.evaluate(()=>window.revocations),4)
  assert.deepEqual(requests,Array.from({length:7},()=>({body:{text:source},auth:'Bearer test-access'})))
  await p.evaluate(()=>window.show('a'.repeat(241)))
  await click('View in ASL')
  await p.getByText(/240 characters/).waitFor()
  assert.equal(await button(consent).count(),0)
  await p.evaluate(()=>window.showForm())
  await click('Add focused field')
  await click('Add focused field')
  await p.getByLabel('Proposed Order number').fill('SF-1048')
  await p.getByLabel(/Replace “SF-3456”/).check()
  await click('Check answers')
  const submitExcerpt='Send excerpt to Sign-Speak'
  const openError=async()=>{
    await click('View error in ASL')
    const excerpt=p.getByLabel('Text for generated ASL')
    assert.equal(await excerpt.inputValue(),'Please describe the damage to item XYZ.')
    await p.getByLabel('Avatar access code').fill('test-access')
    await excerpt.fill('Order SF-1048')
    assert(await button(submitExcerpt).isDisabled())
    await excerpt.fill('Please describe the damage.')
    assert(await button(submitExcerpt).isEnabled())
  }
  requests.length=0
  await openError()
  await click('Cancel')
  assert.equal(requests.length,0)
  await openError()
  await p.evaluate(()=>{window.valid=false})
  await click(submitExcerpt)
  await status('source changed')
  assert.equal(requests.length,0)
  await click('Close')
  await p.evaluate(()=>{window.valid=true})
  mode='pending'
  await openError()
  const sent=p.waitForRequest(origin+'/api/avatar')
  await click(submitExcerpt)
  await sent
  await p.evaluate(()=>{window.valid=false})
  wake()
  await status('source changed')
  assert.equal(await p.locator('video').count(),0)
  await click('Close')
  await p.evaluate(()=>{window.valid=true})
  mode='error'
  await openError()
  await click(submitExcerpt)
  await status('allowance')
  await click('Edit')
  await p.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Proposed Description')
  await click('Cancel')
  mode='ok'
  await openError()
  await click(submitExcerpt)
  await p.waitForFunction(()=>document.querySelector('video')?.readyState>=1)
  await p.locator('video').dispatchEvent('error')
  await status('Playback unavailable')
  assert(await button('Edit').isEnabled())
  await click('Cancel')
  await openError()
  await click(submitExcerpt)
  await p.waitForFunction(()=>document.querySelector('video')?.readyState>=1)
  await click('Edit answer')
  await click('Re-sign this answer')
  await click('Simulate answer')
  await click('Recheck this answer')
  assert.deepEqual(await p.evaluate(()=>window.checked),['order','description','description'])
  assert(await p.getByLabel(/Replace “SF-3456”/).isChecked())
  assert.deepEqual(await p.evaluate(()=>window.filled),[])
  await click('Fill selected fields')
  assert.deepEqual(await p.evaluate(()=>window.filled),[['order','SF-1048'],['description','A corner cracked.']])
  assert.deepEqual(requests,Array.from({length:4},()=>({body:{text:'Please describe the damage.'},auth:'Bearer test-access'})))
  assert.deepEqual(errors,[])
  console.log('Form error preview, exact redaction, consent, stale source, retry, edit, one-field re-sign and recheck passed.')
  console.log('Chrome '+browser.version()+': avatar preview, exact consent, cancellation, source validation, synthetic MP4 playback, cleanup and reply passed.')
}finally{await browser.close()}
