// Run after npm run build. Desktop bundle, isolated offline browser and scripted Electron bridge.
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||chromium.executablePath()})
try{
 const page=await browser.newPage({viewport:{width:464,height:780},offline:true})
 page.setDefaultTimeout(3500)
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.addInitScript(()=>{
   const pins=[]
   window.calls=[]
   let setting={scope:'off'}
   window.platform={name:'Windows',context:async s=>{
     if(!s&&window.delayPins)await new Promise(resolve=>{window.releasePins=resolve})
     if(s==='clear'){setting={scope:'off'};pins.length=0}
     else if(s)setting=s
     return {setting,once:!!setting.once,base:'off',pins,displays:[{id:135,label:'Left monitor · 1600 × 900'},{id:33,label:'Primary · 1280 × 800'}]}
   },currentShortcut:async()=>'Double Caps Lock',target:async()=>'',reset:()=>{},onTarget:()=>{},shortcut:async()=>true,
   pin:async p=>{pins.push({...p,source:'Pin 1'});return true},
   resolve:async input=>{
     window.calls.push(input)
     return {decision:'resolved',intent:'refer',candidates:[
       {id:'a',source:'s1',quote:'Tuesday at 10 AM',occurrence:0},
       {id:'b',source:'s1',quote:'Thursday at 3 PM',occurrence:0}
     ],fragments:[{replace:'the second one',ids:['b']}]}
   }}
 })
 await page.goto(pathToFileURL(resolve('dist/desktop/index.html')).href)
 const click=n=>page.getByRole('button',{name:n,exact:true}).click()
 await click('Skip tour')
 await page.getByRole('tab',{name:'Context',exact:true}).click()
 const scope=page.getByLabel('Shortcut source')
 await scope.selectOption('display')
 await page.locator('.screenOptions select').nth(1).selectOption('33')
 await page.getByText('Prefer local OCR').click()
 await page.getByText('Next take only').click()
 const chosen=await page.evaluate(()=>window.platform.context())
 assert.equal(chosen.setting.display,33);assert(chosen.setting.ocr);assert.equal(chosen.once,false)
 await click('Clear scope and pins')
 assert.equal(await scope.inputValue(),'off')
 const draft=page.getByLabel('Your draft',{exact:true})
 const raw="I can't do the second one. Can we move it?"
 await draft.fill(raw)
 await page.evaluate(()=>window.delayPins=true)
 await page.getByRole('tab',{name:'References',exact:true}).click()
 const excerpt=page.getByLabel('Excerpt to share')
 await excerpt.fill('Unrelated\nTuesday at 10 AM or Thursday at 3 PM')
 // The paste must survive late pin metadata.
 await page.waitForFunction(()=>!!window.releasePins)
 await page.evaluate(()=>window.releasePins())
 await page.locator('.contextReview>strong').waitFor()
 await excerpt.evaluate(e=>{e.focus();e.setSelectionRange(10,e.value.length)})
 await click('Keep selected lines only')
 assert.deepEqual(await page.evaluate(()=>window.calls),[])
 await click('Approve & resolve')
 await click('Thursday at 3 PM')
 assert.deepEqual(await page.evaluate(()=>window.calls),[{text:raw,sources:[{id:'s1',group:1,quote:'Tuesday at 10 AM or Thursday at 3 PM'}]}])
 assert.equal(await page.locator('.preview').textContent(),"I can't do Thursday at 3 PM. Can we move it?")
 await click('Undo')
 assert.equal(await draft.inputValue(),raw)
 assert.deepEqual(errors,[])
 console.log('Desktop editor scope, display, OCR selection, Clear, trimming, consent, protected negation, source and Undo passed on a mocked Windows bridge.')
}finally{await browser.close()}
