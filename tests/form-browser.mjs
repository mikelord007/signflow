import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
import {chromium} from 'playwright'
import {existsSync,readFileSync,mkdirSync,mkdtempSync,rmSync} from 'node:fs'
import {resolve,dirname,join} from 'node:path'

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
    'createRoot(document.querySelector("main")).render(<div className="workspace demo"><SupportForm live={false} extras={({applyPreference})=><button onClick={()=>applyPreference("Call me.")}>Apply test preference</button>}/></div>)'
  }})
  const css=['style','form'].map(f=>readFileSync('packages/ui/'+f+'.css','utf8')).join('\n')
  const html='<meta charset="utf-8"><link rel="stylesheet" href="/style.css"><main></main><script src="/app.js"></script>'
  context=await chromium.launchPersistentContext('',{headless:true,executablePath:process.env.CHROME_PATH||(existsSync(chrome)?chrome:undefined),
    args:['--disable-background-networking'],
    viewport:{width:1200,height:850}})
  context.setDefaultTimeout(3500)
  const p=context.pages()[0],errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  await p.route('**/*',route=>{
    const path=new URL(route.request().url()).pathname
    if(path==='/try')return route.fulfill({body:html,contentType:'text/html'})
    if(path==='/style.css')return route.fulfill({body:css,contentType:'text/css'})
    if(path==='/app.js')return route.fulfill({body:source.outputFiles[0].text,contentType:'text/javascript'})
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

} finally {
  await context?.close()
  if(dirname(scratch)===root)rmSync(scratch,{recursive:true,force:true,maxRetries:3})
}
