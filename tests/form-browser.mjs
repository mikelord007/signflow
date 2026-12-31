import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
import {chromium} from 'playwright'
import {existsSync,readFileSync,writeFileSync,copyFileSync,mkdirSync,mkdtempSync,rmSync} from 'node:fs'
import {resolve,dirname,join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'

const root=resolve('.work')
mkdirSync(root,{recursive:true})
const scratch=mkdtempSync(join(root,'form-test-'))
process.env.TMP=process.env.TEMP=process.env.TMPDIR=scratch
const chrome='C:/Program Files/Google/Chrome/Application/chrome.exe'
let context
try{
  const files={name:'local-resolver',setup(ctx){
    ctx.onResolve({filter:/.*/},({path,importer})=>{
      const from=importer==='<stdin>'?resolve('entry.tsx'):importer
      const name=path==='./packages/ui/form'?'./packages/ui/form.tsx':path==='../core/form'?'../core/form.ts':path==='./avatar'?'./avatar.tsx':path
      return {path:createRequire(from).resolve(name),namespace:'test'}
    })
    ctx.onLoad({filter:/.*/,namespace:'test'},({path})=>({contents:readFileSync(path),loader:path.split('.').at(-1)}))
  }}
  const source=await build({define:{API_ORIGIN:'""'},bundle:true,jsx:'automatic',write:false,plugins:[files],stdin:{loader:'tsx',resolveDir:process.cwd(),contents:
    'import {createRoot} from "react-dom/client"; import {SupportForm} from "./packages/ui/form";'+
    'createRoot(document.querySelector("main")).render(<div className={window.platform?"workspace panel":"workspace demo"}><SupportForm live={false} app={window.platform} extras={({applyPreference})=><button onClick={()=>applyPreference("Call me.")}>Apply test preference</button>}/></div>)'
  }})
  const css=['style','form'].map(f=>readFileSync('packages/ui/'+f+'.css','utf8')).join('\n')
  const html='<meta charset="utf-8"><link rel="stylesheet" href="/style.css"><main></main><script src="/app.js"></script>'
  const fixture=join(scratch,'extension')
  mkdirSync(fixture)
  for(const script of ['worker.js','form.js','platform.js'])copyFileSync('apps/extension/'+script,join(fixture,script))
  writeFileSync(join(fixture,'manifest.json'),JSON.stringify({
    manifest_version:3,name:'SignFlow form integration test',version:'1.0.0',permissions:['activeTab','scripting','sidePanel'],
    background:{service_worker:'worker.js'},action:{default_title:'Open form'},side_panel:{default_path:'index.html'}
  }))
  writeFileSync(join(fixture,'index.html'),html.replace('<main>','<script src="platform.js"></script><script src="form.js"></script><main>'))
  writeFileSync(join(fixture,'app.js'),source.outputFiles[0].contents)
  writeFileSync(join(fixture,'style.css'),css)
  const extension=process.env.EXTENSION_DIR?resolve(process.env.EXTENSION_DIR):fixture
  context=await chromium.launchPersistentContext('',{headless:true,executablePath:process.env.CHROME_PATH||(existsSync(chrome)?chrome:undefined),
    ignoreDefaultArgs:['--disable-extensions'],args:['--enable-unsafe-extension-debugging','--disable-background-networking'],
    viewport:{width:1200,height:850}})
  context.setDefaultTimeout(3500)
  const p=context.pages()[0],errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  await p.route('**/*',route=>{
    const path=new URL(route.request().url()).pathname
    if(path==='/try')return route.fulfill({body:html,contentType:'text/html'})
    if(path==='/style.css')return route.fulfill({body:css,contentType:'text/css'})
    if(path==='/app.js')return route.fulfill({body:source.outputFiles[0].text,contentType:'text/javascript'})
    if(path==='/fields')return route.fulfill({contentType:'text/html',body:
      '<form><label>Issue<select id="issue"><option value="">Select</option><option value="damaged">Damaged product</option><option value="missing">Missing item</option></select></label>'+
      '<textarea id="description" aria-label="Description"></textarea><input aria-label="Order number" id="order" maxlength="12">'+
      '<input id="protected" type="password" aria-label="Description"><input id="sensitive" aria-label="Description" autocomplete="cc-number">'+
      '<input id="consent" aria-label="Description"><input id="masked" aria-label="Description" style="-webkit-text-security:disc">'+
      '<input id="mail" name="bcc" aria-label="Description"><button id="send">Send</button></form>'+
      '<script>window.events=[];for(const name of ["submit","keydown","keyup","click","input"])document.addEventListener(name,e=>{events.push(name);if(name==="submit")e.preventDefault()})</script>'})
    return route.abort()
  })
  const label=name=>p.getByLabel(name,{exact:true})
  const click=name=>p.getByRole('button',{name,exact:true}).click()
  await p.goto('https://signflow.invalid/try')
  await label('Order line').waitFor()
  for(const width of [320,400,768,1220]){
    await p.setViewportSize({width,height:850})
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow at '+width)
  }
  const check=name=>p.getByRole('button',{name,exact:true})
  await click('Try a missing answer')
  await click('Check answers')
  assert.equal(await label('Proposed Description').inputValue(),'')
  assert.equal(await label('Proposed Order number').inputValue(),'SF-1048')
  assert.equal(await label('Proposed Requested resolution').inputValue(),'Replacement')
  assert.equal(await label('Proposed Contact instructions').inputValue(),'Please email me. Don’t call.')
  assert.equal(await p.locator('[data-state="Ready"]').count(),4)
  assert(await check('Fill selected fields').isDisabled())
  await p.locator('.answerJump').filter({hasText:'Description'}).click()
  assert(await label('Proposed Description').evaluate(el=>el===document.activeElement))
  await p.getByText('Please describe what went wrong with your item.').waitFor()
  await click('View error in ASL')
  await p.getByText(/Practice preview only/).waitFor()
  assert.equal(await check('Send excerpt to Sign-Speak').count(),0)
  await p.setViewportSize({width:320,height:840})
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await click('Cancel')
  await click('Edit')
  await p.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Proposed Description')
  await label('Proposed Description').fill('The case broke.')
  assert(await check('Fill selected fields').isDisabled())
  await click('Recheck this answer')
  assert.equal(await p.locator('[data-state="Ready"]').count(),5)
  await label('Proposed Description').fill('')
  await click('Recheck this answer')
  await click('Re-sign this answer')
  await click('Recheck this answer')
  assert.equal(await p.locator('[data-state="Ready"]').count(),5)
  await click('Fill selected fields')
  assert.equal(await label('Description').inputValue(),'The monitor has a crack in the upper corner.')
  assert.equal(await label('Order number').inputValue(),'SF-1048')
  assert.equal(await label('Requested resolution').inputValue(),'Replacement')
  assert.equal(await label('Contact instructions').inputValue(),'Please email me. Don’t call.')
  await click('Undo fill')
  assert.equal(await label('Description').inputValue(),'')
  await p.setViewportSize({width:1220,height:850})
  await p.reload()
  assert.equal(await label('Proposed Order number').inputValue(),'')
  await label('Sample explanation').waitFor()
  const issueCard=p.locator('.answer').filter({hasText:'Issue'})
  await issueCard.getByRole('button',{name:'Why this suggestion?'}).click()
  assert.match(await issueCard.locator('.formEvidence').innerText(),/cracked/)
  await issueCard.getByRole('button',{name:'Hide source'}).click()
  assert.equal(await issueCard.locator('.formEvidence').count(),0)
  await click('Pin order line')
  assert.equal(await label('Proposed Order number').inputValue(),'SF-1048')
  await label('Order line').fill('Customer order SF-5573')
  await click('Replace pin')
  assert.equal(await label('Proposed Order number').inputValue(),'SF-5573')
  await click('Remove pin')
  assert.equal(await label('Proposed Order number').inputValue(),'')
  await click('Pin order line')
  await click('Apply test preference')
  assert(await p.getByRole('button',{name:'Fill selected fields'}).isDisabled())
  await click('Please email me. Don’t call. · Explanation')
  await click('Try another sample · Requested resolution')
  assert.equal(await label('Proposed Requested resolution').inputValue(),'Refund')
  await label('Include Contact instructions').uncheck()
  assert.equal(await label('Issue').inputValue(),'')
  await click('Fill selected fields')
  assert.equal(await label('Issue').inputValue(),'Damaged product')
  assert.equal(await label('Description').inputValue(),'My monitor arrived cracked yesterday.')
  assert.equal(await label('Order number').inputValue(),'SF-5573')
  assert.equal(await label('Requested resolution').inputValue(),'Refund')
  assert.equal(await label('Contact instructions').inputValue(),'')
  await label('Description').fill('Manual edit')
  await click('Undo fill')
  assert.equal(await label('Description').inputValue(),'Manual edit')
  assert.equal(await label('Order number').inputValue(),'')
  await p.getByText(/Stopped at Description/).waitFor()
  await p.reload()
  await label('Order number').fill('existing')
  await click('Pin order line')
  await click('Fill selected fields')
  await p.getByText(/Stopped at Order number/).waitFor()
  assert.equal(await label('Issue').inputValue(),'Damaged product')
  assert.equal(await label('Order number').inputValue(),'existing')
  await p.locator('.answer').filter({hasText:'Order number'}).getByText('Check current value').click()
  await p.getByLabel(/Replace “existing”/).check()
  await click('Fill selected fields')
  assert.equal(await label('Order number').inputValue(),'SF-1048')
  await click('Undo fill')
  assert.equal(await label('Order number').inputValue(),'existing')
  assert.deepEqual(errors,[])
  console.log('Practice form mapping, replacement approvals, exclusion, conflict, pin changes, retry and guarded undo passed.')

  // Activate the real extension in a fresh Chrome profile. Calls are made by
  // the actual panel into its isolated world via chrome.scripting.executeScript.
  await p.goto('https://signflow.invalid/fields')
  const cdp=await context.browser().newBrowserCDPSession()
  const {id}=await cdp.send('Extensions.loadUnpacked',{path:extension})
  if(!context.serviceWorkers().length)await context.waitForEvent('serviceworker')
  await wait(900)
  const [tab]=(await cdp.send('Target.getTargets',{filter:[{type:'tab'}]})).targetInfos
  await cdp.send('Extensions.triggerAction',{id,targetId:tab.targetId})
  let panel
  for(let i=0;i<12&&!panel;i++){
    await wait(100)
    panel=(await cdp.send('Target.getTargets')).targetInfos.find(t=>t.url==='chrome-extension://'+id+'/index.html')
  }
  if(!panel){
    console.log('Headless toolbar did not expose a side panel. Exercising its bundled HTML in a background extension tab.')
    const page=await context.newPage()
    await page.goto('chrome-extension://'+id+'/index.html')
    await p.bringToFront()
    await wait(200)
    panel=(await cdp.send('Target.getTargets')).targetInfos.find(t=>t.url==='chrome-extension://'+id+'/index.html')
  }
  assert(panel,'Expected extension panel document')
  const {sessionId}=await cdp.send('Target.attachToTarget',{targetId:panel.targetId,flatten:false})
  let key=0
  async function run(expression){
    const id=++key
    const response=new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('No panel result')),3500)
      const listen=e=>{
        if(e.sessionId!==sessionId)return
        const m=JSON.parse(e.message)
        if(m.id!==id)return
        clearTimeout(timer);cdp.off('Target.receivedMessageFromTarget',listen)
        if(m.error||m.result.exceptionDetails)reject(Error(m.error?.message||m.result.exceptionDetails.exception.description))
        else resolve(m.result.result.value)
      }
      cdp.on('Target.receivedMessageFromTarget',listen)
    })
    await cdp.send('Target.sendMessageToTarget',{sessionId,message:JSON.stringify({id,method:'Runtime.evaluate',params:{expression,awaitPromise:true,returnByValue:true}})})
    return response
  }
  await wait(300)
  const buttonExpr=name=>'[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==='+JSON.stringify(name)+')'
  const panelClick=async name=>{
    assert(await run('!!'+buttonExpr(name)+' && !'+buttonExpr(name)+'.disabled'),name)
    await run(buttonExpr(name)+'.click()')
    await wait(140)
  }
  if(await run('!!'+buttonExpr('Skip tour')))await panelClick('Skip tour')
  if(await run('!!'+buttonExpr('Support form')))await panelClick('Support form')
  if(await run('!!'+buttonExpr('Try a sample order'))){
    await panelClick('Try a sample order')
    await panelClick('Pin order line')
    for(const field of ['issue','description','order']){
      await p.locator('#'+field).focus()
      await panelClick('Add focused field')
    }
    assert.equal(await p.inputValue('#order'),'')
    await panelClick('Fill selected fields')
    await p.waitForFunction(()=>document.querySelector('#order').value==='SF-1048')
    assert.equal(await p.inputValue('#issue'),'damaged')
    assert.equal(await p.inputValue('#description'),'My monitor arrived cracked yesterday.')
    await panelClick('Undo fill')
    await p.waitForFunction(()=>document.querySelector('#issue').value==='')
    assert.equal(await p.inputValue('#order'),'')
    assert.deepEqual(await p.evaluate(()=>window.events.splice(0)),Array(6).fill('input'))
    await panelClick('Clear form')
    console.log('Chrome extension UI focused three real fields, previewed, filled and undid all three.')
  }
  const capture=async selector=>{
    await p.locator('#'+selector).focus()
    return run('window.signflowForm.capture()'+(['protected','sensitive','consent','masked','mail','send'].includes(selector)?'.catch(()=>null)':''))
  }
  const write=(id,value,undo=false)=>run('window.signflowForm.write('+[id,value,undo].map(x=>JSON.stringify(x)).join(',')+')')
  for(const field of ['protected','sensitive','consent','masked','mail','send'])assert.equal(await capture(field),null,field)
  // Only a visible, unambiguous message for a selected control qualifies.
  await p.evaluate(()=>{
    window.invalidCount=0
    document.addEventListener('invalid',()=>invalidCount++,true)
    const el=document.querySelector('#description')
    el.setAttribute('aria-invalid','true')
    el.setAttribute('aria-errormessage','problem')
    el.required=true
    document.body.insertAdjacentHTML('beforeend','<p id="problem">Describe the damage.</p><div role="alert">Unrelated private alert</div>')
  })
  const idError=(await capture('description')).field.id
  const read=()=>run('window.signflowForm.check('+JSON.stringify(idError)+')')
  const verify=rev=>run('window.signflowForm.verifyError('+JSON.stringify(idError)+','+JSON.stringify(rev)+')')
  const checked=await read()
  assert.equal(checked.error,'Describe the damage.')
  assert.equal(await verify(checked.revision),true)
  await p.evaluate(()=>document.querySelector('#problem').replaceWith(document.querySelector('#problem').cloneNode(true)))
  assert.equal(await verify(checked.revision),false)
  assert.equal(await write(idError,'Anything'),false)
  await p.evaluate(()=>document.querySelector('#problem').hidden=true)
  assert.equal((await read()).error,undefined)
  await p.evaluate(()=>{
    document.querySelector('#problem').hidden=false
    document.querySelector('#sensitive').setAttribute('aria-describedby','problem')
  })
  assert.equal((await read()).error,undefined)
  await p.evaluate(()=>{
    document.querySelector('#sensitive').removeAttribute('aria-describedby')
    document.querySelector('#description').setAttribute('aria-errormessage','problem other')
  })
  assert.equal((await read()).error,undefined)
  await p.evaluate(()=>{
    document.querySelector('#description').removeAttribute('aria-errormessage')
    document.querySelector('#description').setAttribute('aria-describedby','problem')
  })
  assert.equal((await read()).error,undefined)
  await p.evaluate(()=>document.querySelector('#problem').setAttribute('role','alert'))
  assert.equal((await read()).error,'Describe the damage.')
  await p.evaluate(()=>document.querySelector('#problem').after(document.querySelector('#problem').cloneNode(true)))
  assert.equal((await read()).error,undefined)
  await p.evaluate(()=>document.querySelector('#description').setAttribute('autocomplete','cc-number'))
  assert.equal(await read(),null)
  await p.evaluate(()=>{
    const el=document.querySelector('#description')
    el.removeAttribute('autocomplete')
    el.removeAttribute('aria-invalid')
    el.removeAttribute('aria-describedby')
    el.required=false
  })
  assert.equal(await p.evaluate(()=>window.invalidCount),0)
  assert.deepEqual(await p.evaluate(()=>window.events),[])
  const issue=(await capture('issue')).field
  const description=(await capture('description')).field
  const order=(await capture('order')).field
  assert.deepEqual(issue.options,['Damaged product','Missing item'])
  assert.equal(order.max,12)
  assert.equal(await write(issue.id,'Invalid'),false)
  assert.equal(await write(order.id,'SF-987654321000'),false)
  await p.evaluate(()=>document.querySelector('#issue').addEventListener('input',()=>{
    const field=document.querySelector('#description')
    field.replaceWith(field.cloneNode())
  },{once:true}))
  assert.equal(await write(issue.id,'Damaged product'),true)
  assert.equal(await write(issue.id,'Damaged product'),false)
  assert.equal(await write(description.id,'Stale'),false)
  assert.equal(await p.inputValue('#issue'),'damaged')
  assert.equal(await p.inputValue('#description'),'')
  assert.equal(await write(issue.id,'',true),true)
  assert.equal(await p.inputValue('#issue'),'')
  assert.equal(await write(order.id,'SF-1048'),true)
  await p.evaluate(()=>document.querySelector('#order').value='changed')
  assert.equal(await write(order.id,'',true),false)
  assert.equal(await p.inputValue('#order'),'changed')
  const current=(await capture('description')).field
  await p.evaluate(()=>document.querySelector('#description').hidden=true)
  assert.equal(await write(current.id,'Hidden'),false)
  await p.evaluate(()=>{document.querySelector('#description').hidden=false;history.pushState({},'','/another')})
  assert.equal(await write(current.id,'Moved'),false)
  assert.deepEqual(await p.evaluate(()=>window.events),['input','input','input'])
  assert.deepEqual(errors,[])
  console.log('Chrome '+context.browser().version()+' selected fields, protected controls, navigation, rerender, no submit and guarded undo passed.')
} finally {
  await context?.close()
  if(dirname(scratch)===root)rmSync(scratch,{recursive:true,force:true,maxRetries:3})
}
