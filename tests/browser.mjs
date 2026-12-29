import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {server} from '../apps/api/server.mjs'
import {mkdirSync,existsSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {once} from 'node:events'
import {setTimeout as wait} from 'node:timers/promises'
import {exerciseCaret} from './caret-browser.mjs'

const shots='release/screenshots'
mkdirSync(shots,{recursive:true})
mkdirSync('.work',{recursive:true})
process.env.TMP=process.env.TEMP=process.env.TMPDIR=resolve('.work')
const api=server({SIGNFLOW_LEDGER:':memory:'})
api.listen(0,'127.0.0.1')
await once(api,'listening')
const url='http://127.0.0.1:'+api.address().port
const chrome='C:/Program Files/Google/Chrome/Application/chrome.exe'
const ext=resolve(process.env.EXTENSION_DIR||'dist/extension')
let c
try{
 c=await chromium.launchPersistentContext('',{headless:true,
   executablePath:process.env.CHROME_PATH||(existsSync(chrome)?chrome:undefined),
   ignoreDefaultArgs:['--disable-extensions'],
   args:['--enable-unsafe-extension-debugging','--disable-background-networking'],
   viewport:{width:1280,height:800}})
 c.setDefaultTimeout(3500)
 const p=c.pages()[0], errors=[]
 c.on('weberror',error=>errors.push(error.error().message))
 const click=name=>p.getByRole('button',{name,exact:true}).click()
 const toggle=()=>p.getByRole('switch').click()
 const draft=p.getByLabel('Your draft')
 const field=p.getByLabel('Reply to Maya')
 const reply='Hi Maya, Thursday at 3 PM works for me. Could we meet online?'
 const changed=reply.replace('Could we meet online?','Could you send me the meeting link?')
 await p.goto(url)
 await p.evaluate(()=>document.fonts.ready)
 await p.screenshot({path:shots+'/landing.png'})
 await p.locator('.cta .primary').click()
 await p.waitForURL(url+'/try')
 await p.getByRole('dialog').waitFor()
 await p.screenshot({path:shots+'/welcome.png'})
 await click('Skip tour')
 assert.match(await draft.inputValue(),/second one/)
 await toggle()
 assert.equal(await p.locator('.preview').textContent(),reply)
 await click('Thursday at 3 PM')
 await p.getByText('Maya · 2. Thursday at 3 PM',{exact:false}).waitFor()
 await p.screenshot({path:shots+'/practice.png'})
 await click('Edit')
 await draft.evaluate(el=>{el.focus();el.setSelectionRange(el.value.indexOf('Could'),el.value.indexOf('Could'))})
 await draft.press('Control+Shift+End')
 await click('Re-sign selection')
 assert.equal(await p.locator('del').textContent(),'Could we meet online?')
 assert.equal(await p.locator('.preview').textContent(),changed)
 await click('Undo')
 assert.equal(await p.locator('.preview').textContent(),reply)
 await click('Redo')
 await click('Insert into Maya’s reply')
 assert.equal(await field.inputValue(),changed)
 assert(await p.getByRole('button',{name:'Inserted'}).isDisabled())
 await click('Reset')
 await toggle()
 await p.getByLabel('Invitation',{exact:true}).selectOption('1')
 assert.match(await p.locator('.preview').textContent(),/Friday at 11 AM/)
 await p.getByLabel('Invitation',{exact:true}).selectOption('2')
 await click('Kai · Friday at 4 PM')
 assert.match(await p.locator('.preview').textContent(),/Hi Kai, Friday at 4 PM/)
 await click('Restore')
 assert.match(await draft.inputValue(),/second one/)
 await toggle()
 assert.match(await draft.inputValue(),/second one/)
 await field.fill('existing')
 await click('Insert into Maya’s reply')
 assert.equal(await field.inputValue(),'existing')
 await click('Retarget reply')
 await click('Insert into Maya’s reply')
 assert.match(await field.inputValue(),/^existingThe second/)
 await click('AI prompt')
 await click('Pin A')
 await click('Pin B')
 await click('Insert into AI prompt')
 assert.equal(await p.getByLabel('Reply to assistant').inputValue(),'Compare A (Pine Headphones · $129.99) and B (Cove Headphones · $159.00). What are the trade-offs for the price?')
 await click('Email reply')
 await click('Try a translation change')
 await p.getByText('Simulated disagreement',{exact:true}).waitFor()
 assert(await p.getByRole('button',{name:'Insert into Maya’s reply'}).isDisabled())
 assert(await p.getByRole('button',{name:'Copy draft'}).isDisabled())
 await p.screenshot({path:shots+'/review.png',fullPage:true})
 await click('Use earlier')
 await click('Apply readings')
 assert.match(await draft.inputValue(),/can’t do Tuesday/)
 await click('Add a missing thought')
 await p.getByLabel('Insert position').selectOption('1')
 await p.getByLabel('Missing thought').fill('I might join.')
 await click('Preview')
 await click('Add to draft')
 assert.match(await draft.inputValue(),/asking\. I might join\. I can’t/)
 await click('Undo')
 assert.doesNotMatch(await draft.inputValue(),/might/)
 await p.locator('.writing summary').click()
 await draft.fill('Please call me.')
 await p.getByLabel('Communication preference').fill('Please reply by email.')
 await click('Save preference')
 assert.equal(await draft.inputValue(),'Please call me.')
 await click('Preview')
 await click('Keep current request')
 await click('Preview')
 await click('Use preference this time')
 assert.equal(await draft.inputValue(),'Please reply by email.')
 await click('Support form')
 await click('Pin order line')
 await p.screenshot({path:shots+'/support-form.png',fullPage:true})
 await click('Fill selected fields')
 assert.equal(await p.getByLabel('Order number',{exact:true}).inputValue(),'SF-1048')
 await click('Undo fill')
 assert.equal(await p.getByLabel('Order number',{exact:true}).inputValue(),'')
 await p.locator('.writing summary').click()
 await p.locator('.writing').getByText('Please reply by email.',{exact:true}).waitFor()
 await p.locator('.writing').getByText('Delete',{exact:true}).click()
 console.log('Disagreement, missing thought, preference override, support fill and undo passed.')
 for(const path of ['/privacy','/support','/v0.4.0/try','/']){
   await p.goto(url+path)
   await p.locator('main').waitFor()
   for(const width of [320,390,768,1024,1440]){
     await p.setViewportSize({width,height:844})
     assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),path+' overflow at '+width)
     if(width===390&&path==='/')await p.screenshot({path:shots+'/mobile.png'})
   }
 }
 const file='release/SignFlow-0.4.0-Practice.html'
 if(existsSync(file)){
   await p.goto(pathToFileURL(resolve(file)).href)
   await p.locator('.cta .primary').click()
   await click('Skip tour')
   await p.getByText('Try SignFlow',{exact:true}).waitFor()
   await toggle()
   assert.equal(await p.locator('.preview').textContent(),reply)
 }
 console.log('Practice, exact source and edits, ambiguity, guarded insertion, pins, layouts passed.')
 await p.setViewportSize({width:1280,height:800})
 await p.goto(url+'/try')
 await field.focus()
 const cdp=await c.browser().newBrowserCDPSession()
 const {id}=await cdp.send('Extensions.loadUnpacked',{path:ext})
 if(!c.serviceWorkers().length)await c.waitForEvent('serviceworker')
 await wait(700)
 const [tab]=(await cdp.send('Target.getTargets',{filter:[{type:'tab'}]})).targetInfos
 await cdp.send('Extensions.triggerAction',{id,targetId:tab.targetId})
 const panelUrl='chrome-extension://'+id+'/index.html'
 let side
 for(let i=0;i<30&&!side;i++){
   await wait(100)
   side=(await cdp.send('Target.getTargets')).targetInfos.find(t=>t.url===panelUrl)
 }
 assert(side,'side panel missing')
 const {sessionId}=await cdp.send('Target.attachToTarget',{targetId:side.targetId,flatten:false})
 let key=0
 async function command(method,params){
   const id=++key
   const response=new Promise((ok,no)=>{
     const timeout=setTimeout(()=>no(Error('Timed out '+method)),4000)
     const listener=e=>{
       if(e.sessionId!==sessionId)return
       const m=JSON.parse(e.message)
       if(id!==m.id)return
       clearTimeout(timeout);cdp.off('Target.receivedMessageFromTarget',listener)
       if(m.error)no(Error(m.error.message));else ok(m.result)
     }
     cdp.on('Target.receivedMessageFromTarget',listener)
   })
   await cdp.send('Target.sendMessageToTarget',{sessionId,message:JSON.stringify({id,method,params})})
   return response
 }
 const run=async expression=>{
   const r=await command('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true})
   if(r.exceptionDetails)throw Error(r.exceptionDetails.exception.description)
   return r.result.value
 }
 const sideClick=async name=>{
   await run("Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==="+JSON.stringify(name)+").click()")
   await wait(250)
 }
 // The side panel can attach before React mounts on a loaded runner.
 const visible=async pattern=>{
   const deadline=Date.now()+5000
   let content=''
   do{
     content=await run('document.body?.innerText??""')
     if(pattern.test(content))return
     await wait(75)
   }while(Date.now()<deadline)
   assert.match(content,pattern)
 }
 await visible(/Hi, I’m SignFlow/)
 await sideClick('Skip tour')
 await sideClick('Target field')
 await visible(/Destination ready/)
 await run("const el=document.querySelector('[aria-label=\"Your draft\"]');el.focus();document.execCommand('insertText',false,"+JSON.stringify(changed)+")")
 await wait(150)
 await command('Emulation.setDeviceMetricsOverride',{width:1280,height:800,deviceScaleFactor:1,mobile:false})
 const capture=async name=>{
   await wait(200)
   const shot=await command('Page.captureScreenshot',{format:'png'})
   writeFileSync(shots+'/'+name+'.png',Buffer.from(shot.data,'base64'))
 }
 await capture('chrome-review')
 await command('Emulation.setDeviceMetricsOverride',{width:320,height:720,deviceScaleFactor:1,mobile:false})
 assert(await run('document.documentElement.scrollWidth<=innerWidth'))
 await capture('chrome-narrow')
 await command('Emulation.setDeviceMetricsOverride',{width:1280,height:800,deviceScaleFactor:1,mobile:false})
 await sideClick('Insert at cursor')
 await visible(/Inserted once/)
 assert.equal(await field.inputValue(),changed)
 await run("window.scrollTo(0,document.body.scrollHeight)")
 await capture('chrome-insert')
 await field.focus()
 await sideClick('Target field')
 await visible(/Destination ready/)
 await field.fill('new value')
 await sideClick('Insert at cursor')
 assert.equal(await field.inputValue(),'new value')
 await visible(/Destination changed/)
 await p.evaluate(()=>{const input=document.createElement('input');input.type='password';document.body.append(input);input.focus()})
 await sideClick('Target field')
 await visible(/No supported field/)
 // Select exact product text from two real tabs. The extension never reads the clipboard.
 await run("document.querySelector('[aria-label=\"Clear draft\"]').click();document.querySelector('.editor details').open=true")
 async function pinProduct(page,description,id){
   await page.evaluate(description=>{
     const product=document.createElement('p')
     product.tabIndex=0
     product.textContent=description
     document.body.append(product)
     product.focus()
     getSelection().selectAllChildren(product)
   },description)
   await sideClick('Preview selection')
   await visible(/Check the selection/)
   await sideClick('Pin '+id)
 }
 await field.focus()
 await sideClick('Target field')
 await run(`document.querySelector('.writing summary').click()
 const context=document.querySelector('[aria-label="Context"]')
 context.focus()
 document.execCommand('insertText',false,'Dear Maira')
 `)
 await sideClick('Use spelling source')
 await run("el.focus();document.execCommand('insertText',false,'Hi Myra!')")
 await wait(100)
 await visible(/Keep “Myra” or use “Maira”/)
 await sideClick('Use Maira')
 assert.equal(await run('el.value'),'Hi Maira!')
 await sideClick('Remember “Maira” for '+url)
 await visible(/Saved for/)
 await run("document.querySelector('[aria-label=\"Clear draft\"]').click()")
 await pinProduct(p,'Sparrow notebook $15.99','A')
 const prior=new Set((await cdp.send('Target.getTargets',{filter:[{type:'tab'}]})).targetInfos.map(t=>t.targetId))
 const second=await c.newPage()
 await second.goto(url+'/support')
 await second.bringToFront()
 await wait(300)
 const tabs=(await cdp.send('Target.getTargets',{filter:[{type:'tab'}]})).targetInfos
 await cdp.send('Extensions.triggerAction',{id,targetId:tabs.find(t=>!prior.has(t.targetId)).targetId})
 await wait(300)
 assert(!await run("document.querySelector('.writing').textContent.includes('Maira')"))
 await pinProduct(second,'Stone notebook $18.00','B')
 await p.bringToFront()
 await field.focus()
 await wait(300)
 await sideClick('Use an example')
 await visible(/Sparrow notebook \$15.99/)
 await visible(/Stone notebook \$18.00/)
 await sideClick('Target field')
 await visible(/Destination ready/)
 await sideClick('Insert at cursor')
 assert.match(await field.inputValue(),/Compare A \(Sparrow notebook \$15.99\) and B \(Stone notebook \$18.00\)/)
 console.log('Real two-tab selection, pinning and comparison insertion passed.')
 await exerciseCaret(p,url,run,sideClick)
 assert.deepEqual(errors,[])
 console.log('Chrome '+c.browser().version()+': toolbar action, real side panel, targeted insertion, changed field, protected field passed for '+ext)
}finally{
 await c?.close()
 api.close()
}


