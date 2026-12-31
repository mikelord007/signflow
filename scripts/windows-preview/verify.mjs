// Test an extracted kit without invoking Windows executables, credentials or services.
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,writeFileSync,mkdirSync,cpSync,existsSync} from 'node:fs'
import {join,resolve,dirname} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import {chromium} from 'playwright'
import {auditPayload} from '../desktop-payload.mjs'
import {signingOrigin} from '../desktop-origin.mjs'

const kit=resolve(process.argv[2])
const {default:{stage}}=await import(pathToFileURL(join(kit,'preview.cjs')))
const work=mkdtempSync('.work/preview-check-')
const fixture=resolve(work,'example kit')
cpSync(kit,fixture,{recursive:true})
const checksum=s=>createHash('sha256').update(s).digest('hex')
const local=resolve(work,'local app data')
const base=join(local,'Programs','SignFlow')
function file(name,value){
  const target=join(base,name)
  mkdirSync(dirname(target),{recursive:true})
  writeFileSync(target,value)
}
for (const name of ['SignFlow.exe','chrome_100_percent.pak','chrome_200_percent.pak','d3dcompiler_47.dll',
  'ffmpeg.dll','icudtl.dat','libEGL.dll','libGLESv2.dll','LICENSE','LICENSES.chromium.html','locales/en-US.pak',
  'resources.pak','v8_context_snapshot.bin','vk_swiftshader.dll','vk_swiftshader_icd.json','vulkan-1.dll',
  'resources/app/SignFlowTarget.exe','resources/app/SignFlowSource.exe','resources/app/SignFlowLocate.exe',
  'resources/app/SignFlowCaps.exe','resources/app/LegacyConfig.exe','resources/service/node.exe','resources/service/LICENSE'])
  file(name,name)
file('version','32.3.3')
file('resources/app/app.js','original')
file('SignFlowLauncher.exe','legacy')
file('Uninstall.exe','stub')
file('resources/app/package.json',JSON.stringify({name:'signflow',version:'0.6.3'}))
assert.throws(()=>stage(local,kit,'x64'),/Unexpected SignFlow service runtime/)
writeFileSync(join(fixture,'desktop-node.json'),JSON.stringify({x64:{exe:checksum('resources/service/node.exe')},license:checksum('resources/service/LICENSE')}))
const dest=stage(local,fixture,'x64')
assert.notEqual(dest,base)
assert.equal(readFileSync(join(base,'resources/app/app.js'),'utf8'),'original')
assert(!existsSync(join(dest,'SignFlowLauncher.exe')))
assert(!existsSync(join(dest,'Uninstall.exe')))
auditPayload(dest,signingOrigin({}))
for (const name of ['app.js','style.css','index.html','framing.js','inter.woff2'])
  assert.deepEqual(readFileSync(join(dest,'resources/app',name)),readFileSync(join('dist/desktop',name)))
file('resources/app/package.json',JSON.stringify({name:'signflow',version:'0.7.0'}))
assert.equal(stage(local,fixture,'x64'),dest)
file('version','0')
assert.throws(()=>stage(local,fixture,'x64'),/Windows runtime/)
file('version','32.3.3')
writeFileSync(join(fixture,'resources/app/app.js'),'altered')
assert.throws(()=>stage(local,fixture,'x64'),/Damaged preview/)
console.log('Staging passed with simulated Windows files, including second launch, rejection cases and production payload audit.')

const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||chromium.executablePath()})
try{
  const page=await browser.newPage({viewport:{width:1426,height:870},reducedMotion:'reduce'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,160))})
  page.setDefaultTimeout(4500)
  const tab=name=>page.getByRole('tab',{name,exact:true})
  const click=name=>page.getByRole('button',{name,exact:true}).click()
  await page.route(/^https?:/,r=>{errors.push('Unexpected network request');return r.abort()})
  const preview=join(kit,'Browser Preview.html')
  if(process.argv.includes('--offline-route')){
    // Managed Chromium can disallow file navigation. Fulfill only this HTML in memory.
    await page.route('https://preview.invalid/',r=>r.fulfill({path:preview}))
    await page.goto('https://preview.invalid/')
  }else await page.goto(pathToFileURL(preview).href)
  await click('Skip tour')
  await tab('Spelling').click()
  await tab('Context').click()
  await click('Settings & privacy')
  await tab('Shortcuts').click()
  await click('Change shortcut')
  await page.getByLabel('Global shortcut').press('Control+Shift+k')
  await click('Save')
  await page.getByText('Ctrl+Shift+K',{exact:true}).first().waitFor()
  await tab('Display & sound').click()
  await page.getByRole('checkbox',{name:'Show camera preview'}).uncheck()
  await click('Close settings')
  await click('Use an example')
  assert((await page.getByLabel('Your draft',{exact:true}).inputValue()).length>0)
  await page.setViewportSize({width:464,height:748})
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  assert.deepEqual(errors,[])
  console.log('Offline browser preview passed: tabs, shortcuts, display settings, example, narrow window.')
}finally{await browser.close()}
