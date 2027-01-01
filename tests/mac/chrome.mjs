// Only an ephemeral GitHub-hosted Mac with no personal browser state.
import {chromium} from 'playwright'
import {build} from 'esbuild'
import {spawn,spawnSync,execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {existsSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'

assert(process.platform==='darwin'&&process.env.RUNNER_ENVIRONMENT==='github-hosted'&&process.env.GITHUB_ACTIONS==='true')
const helper='dist/mac/SignFlowAX'
const probe=spawnSync(helper,['--trusted'],{timeout:3000})
if(probe.status===2){
  console.log('::warning::SKIP Chrome AX and Command+V. Accessibility permission unavailable.')
  process.exit(0)
}
assert.equal(probe.status,0)
const browser=await chromium.launch({channel:'chrome',headless:false,
  args:['--force-renderer-accessibility=complete','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']})
const temp=mkdtempSync(join(tmpdir(),'signflow-ax-'))
try{
  const cdp=await browser.newBrowserCDPSession()
  const {processInfo}=await cdp.send('SystemInfo.getProcessInfo')
  const pid=processInfo.find(p=>p.type==='browser')?.id
  assert(Number.isInteger(pid)&&pid>0)
  await cdp.detach()
  // A separate test build reports guard locations only, pinned to the
  // disposable Chrome process. The shipping binary verifies successful edits.
  const trace=join(temp,'Trace')
  execFileSync('xcrun',['swiftc','-parse-as-library','-D','AX_TRACE',
    'apps/desktop/mac/SignFlowAX.swift','-o',trace])
  function diagnose(){
    const run=spawnSync(trace,[String(process.pid)],{timeout:5000,
      env:{...process.env,SIGNFLOW_FIXTURE_PID:String(pid)},stdio:['ignore','ignore','inherit']})
    assert.ifError(run.error)
  }

  const context=await browser.newContext()
  const page=await context.newPage()
  await page.route('**/*',route=>route.fulfill({contentType:'text/html',body:
    '<title>Example draft</title><p>Thursday afternoon</p><input id="simple"><textarea></textarea>'+
    '<div contenteditable="true" style="min-height:30px"></div><input type="password">'+
    '<input readonly><input aria-label="Recipient"><input aria-label="Verification code">'}))
  await page.goto('https://example.invalid/')
  await page.bringToFront()

  async function attempt(field,{select,before,blocked=false,address=false,production=false,paste=false,skipClick=false}={}){
    if(!address&&!skipClick)await field.click()
    if(select)await field.evaluate((e,range)=>e.setSelectionRange(...range),select)
    await delay(400)
    if(!address)assert(await field.evaluate(e=>e===document.activeElement))
    const child=spawn(production?helper:trace,[String(process.pid),paste?'--paste':'--context'],{
      env:{...process.env,SIGNFLOW_FIXTURE_PID:String(pid)},timeout:9000,stdio:['pipe','pipe','pipe']})
    let diagnostic=''
    child.stderr.on('data',chunk=>{if(diagnostic.length<4096)diagnostic+=chunk})
    child.stdin.on('error',()=>{})
    const exit=once(child,'exit')
    let header=''
    for await(const chunk of child.stdout){
      header+=chunk
      if(header.includes('\n'))break
    }
    if(header){
      assert(!blocked,'Protected or read-only field offered')
      const valid=address ? /^Google Chrome - address bar(?: - replace \d+ characters)?\t-?\d+,-?\d+,\d+,\d+\n$/
        : /^Google Chrome - text field(?: - replace \d+ characters)?\t-?\d+,-?\d+,\d+,\d+\n$/
      if(address&&!valid.test(header)){
        child.stdin.end()
        await exit
        return {code:1,offered:false}
      }
      assert(valid.test(header),'Unexpected destination header')
      if(before)await before()
      child.stdin.end(Buffer.from(address?'fixture.invalid':'Hello Mac').toString('base64')+'\n')
    }
    const [code,signal]=await exit
    assert.equal(signal,null)
    if(code!==0&&!blocked&&!before&&diagnostic)console.log(diagnostic.trim())
    const value=address?null:await field.evaluate(e=>e.value??e.textContent)
    return {code,value,offered:!!header}
  }

  const writable=[]
  for(const selector of ['#simple','textarea','div']){
    const field=page.locator(selector)
    const {code,value}=await attempt(field)
    if(code===0){
      assert.equal(value,'Hello Mac')
      // Clearing a contenteditable through fill('') can add a new BR.
      // Recreate the pristine editor for the shipping-binary assertion.
      if(selector==='div')await field.evaluate(e=>e.replaceWith(e.cloneNode(false)))
      else await field.fill('')
      const shipped=await attempt(field,{production:true})
      assert.equal(shipped.code,0)
      assert.equal(shipped.value,'Hello Mac')
      writable.push(selector)
      console.log('PASS Chrome insertion in trace and shipping builds',selector)
    }else{
      assert(!value,'Unverified Chrome edit')
      console.log('UNSUPPORTED Chrome field refused safely',selector,code)
    }
  }
  for(const selector of ['[type=password]','[readonly]','[aria-label="Recipient"]','[aria-label="Verification code"]']){
    const {code,value,offered}=await attempt(page.locator(selector),{blocked:true,production:true})
    assert(!offered&&code!==0&&!value,'Protected field offered or modified')
    const paste=await attempt(page.locator(selector),{blocked:true,production:true,paste:true})
    assert(!paste.offered&&paste.code!==0&&!paste.value,'Protected paste offered or modified')
    console.log('PASS Chrome refused AX and paste',selector)
  }
  if(writable.length){
    const field=page.locator(writable[0])
    const {code,value,offered}=await attempt(field,{before:async()=>{
      await page.locator('[readonly]').focus()
      await delay(250)
    }})
    assert(code!==0&&value==='Hello Mac')
    console.log(offered?'PASS Chrome focus change canceled an offered edit':'PASS Chrome refused nonempty editor')
  }
  const simple=page.locator('#simple')
  // Real tab switch, then a new snapshot after clicking back into the field.
  // The production helper must refuse the stale capture without typing in
  // either tab. Neither a keyboard submission nor a navigation is allowed.
  const other=await context.newPage()
  await other.route('**/*',r=>r.fulfill({contentType:'text/html',
    body:'<title>Other draft</title><input id="elsewhere">'}))
  await other.goto('https://other.invalid/')
  await page.bringToFront()
  await simple.fill('')
  await page.evaluate(()=>{
    window.submitKeys=0
    document.addEventListener('keydown',e=>{if(e.key==='Enter')window.submitKeys++})
  })
  for(const paste of [false,true]){
    const stale=await attempt(simple,{production:true,paste,before:async()=>{
      await other.bringToFront()
      await other.locator('input').click()
      await delay(350)
    }})
    assert(stale.offered&&stale.code!==0&&stale.value==='')
    assert.equal(await other.locator('input').inputValue(),'')
    await page.bringToFront()
  }
  const fresh=await attempt(simple,{production:true})
  assert.equal(fresh.code,0)
  assert.equal(fresh.value,'Hello Mac')
  assert.equal(await page.evaluate(()=>window.submitKeys),0)
  assert.equal(await other.locator('input').inputValue(),'')
  assert.equal(page.url(),'https://example.invalid/')
  await other.close()
  console.log('PASS Chrome tab switch invalidates stale edit, fresh refocus inserts once')
  for(const [initial,select,expected] of [
    ['left chosen item right',[5,16],'left Hello Mac right'],
    ['existing ',[9,9],'existing Hello Mac']
  ]){
    await simple.fill(initial)
    const result=await attempt(simple,{select})
    if(result.code===0){
      assert.equal(result.value,expected)
      console.log('PASS Chrome nonempty input',select[0]===select[1]?'append':'selection')
    }else{
      assert.equal(result.value,initial)
      console.log('UNSUPPORTED Chrome nonempty input refused safely')
    }
  }
  await simple.fill('keep suffix')
  const growing=await attempt(simple,{select:[0,1],production:true})
  assert(growing.code!==0&&growing.value==='keep suffix')
  console.log('PASS Chrome suffix clipping protected')
  // Exercise the same real empty ProseMirror paragraph, schema and ARIA
  // variants as the Windows fixture. DOM text alone is not an edit.
  const editor=await build({
    stdin:{resolveDir:process.cwd(),contents:`
      export {Schema} from 'prosemirror-model'
      export {EditorState,TextSelection} from 'prosemirror-state'
      export {EditorView} from 'prosemirror-view'
    `},
    bundle:true,write:false,format:'iife',globalName:'PM'
  })
  await page.addScriptTag({content:editor.outputFiles[0].text})
  const composers=[]
  for(const id of ['prompt-textarea','textbox']){
    await page.evaluate(id=>{
      const {Schema,EditorState,TextSelection,EditorView}=PM
      const schema=new Schema({nodes:{
        doc:{content:'paragraph+'},
        paragraph:{content:'text*',parseDOM:[{tag:'p'}],toDOM:()=>['p',{'data-placeholder':'Ask anything'},0]},
        text:{}
      }})
      const doc=schema.node('doc',null,schema.node('paragraph'))
      const selection=TextSelection.create(doc,1,1)
      const attributes={id,style:'white-space:pre-wrap'}
      if(id==='textbox')Object.assign(attributes,{role:'textbox','aria-label':'Message body','aria-multiline':'true'})
      const form=document.body.appendChild(document.createElement('form'))
      const counts={changes:0,keys:0,submits:0}
      form.addEventListener('submit',e=>{counts.submits++;e.preventDefault()})
      form.addEventListener('keydown',()=>counts.keys++)
      const view=new EditorView(form,{
        state:EditorState.create({doc,selection}),attributes,
        dispatchTransaction(tr){
          if(tr.docChanged)counts.changes++
          view.updateState(view.state.apply(tr))
        }
      })
      view.focus()
      if(!view.dom.querySelector('p > br.ProseMirror-trailingBreak:only-child'))throw Error('Missing blank paragraph')
      window.probeEditor=()=>({
        ...counts,model:view.state.doc.textContent,dom:view.dom.textContent,
        paragraph:view.dom.childElementCount===1&&view.dom.firstElementChild?.tagName==='P'
      })
    },id)
    const result=await attempt(page.locator('#'+id))
    await delay(300)
    const observed=await page.evaluate(()=>probeEditor())
    if(result.code===0){
      assert.deepEqual(observed,{changes:1,keys:0,submits:0,model:'Hello Mac',dom:'Hello Mac',paragraph:true})
      composers.push(id)
      console.log('PASS Chrome ProseMirror EditorState updated in one transaction',id)
    }else{
      assert.deepEqual(observed,{changes:0,keys:0,submits:0,model:'',dom:'',paragraph:true})
      console.log('UNSUPPORTED Chrome ProseMirror refused without editing',id)
    }
  }
  // A Linux bridge simulation cannot establish whether the foreground
  // Chrome process actually receives Command+V. Exercise a real rich editor.
  const permitted=spawnSync('xcrun',['swift','-e','import ApplicationServices; import Darwin; exit(CGPreflightPostEventAccess() ? 0 : 2)'],
    {timeout:30000,stdio:'inherit'})
  assert.ifError(permitted.error)
  assert([0,2].includes(permitted.status))
  if(permitted.status===0){
    await page.evaluate(()=>{
      window.pasteEvents=0
      document.addEventListener('paste',()=>window.pasteEvents++)
    })
    const rich=page.locator('#textbox')
    await rich.click()
    await page.keyboard.press('Meta+ArrowRight')
    const result=await attempt(rich,{paste:true,production:true,skipClick:true})
    assert.equal(result.code,0,'Expected a real Command+V in ProseMirror')
    const observed=await page.evaluate(()=>probeEditor())
    assert.equal(observed.model,'Hello MacHello Mac')
    assert.equal(observed.dom,observed.model)
    assert.equal(observed.changes,2)
    assert.equal(observed.submits,0)
    assert.equal(await page.evaluate(()=>window.pasteEvents),1)
    assert.equal(await page.evaluate(()=>window.submitKeys),0)
    console.log('PASS native Command+V into nonempty ProseMirror once, no submission')
    await simple.fill('keep suffix')
    const splice=await attempt(simple,{paste:true,production:true,select:[0,1]})
    assert.equal(splice.code,0)
    assert.equal(splice.value,'Hello Maceep suffix')
    console.log('PASS native Command+V preserves the suffix during a growing splice')
    const nova='dist/mac/SignFlowNova'
    if(existsSync(nova)){
      function type(op,stamp){
        const request={op,kind:'type',value:'A short draft',stamp}
        const input=Buffer.from(JSON.stringify(request)).toString('base64')+'\n'
        const child=spawnSync(nova,['--nova',String(process.pid)],{input,encoding:'utf8',timeout:5000})
        assert.ifError(child.error)
        assert.equal(child.signal,null)
        if(child.status!==0){
          if(child.stderr)console.log('Nova fixture refusal:',child.stderr.slice(0,200))
          return null
        }
        return JSON.parse(child.stdout)
      }
      await simple.fill('')
      await delay(300)
      const planned=type('prepare')
      assert(planned?.stamp,'Expected Nova to find an editable Chrome input')
      await page.locator('textarea').focus()
      await delay(300)
      assert.equal(type('apply',planned.stamp),null,'Stale Nova input was accepted')
      assert.equal(await simple.inputValue(),'')
      assert.equal(await page.locator('textarea').inputValue(),'Hello Mac')
      await simple.focus()
      await delay(300)
      const current=type('prepare')
      assert(current?.stamp)
      assert.equal(type('apply',current.stamp)?.ok,true)
      await delay(400)
      assert.equal(await simple.inputValue(),'A short draft')
      assert.equal(await page.evaluate(()=>window.submitKeys),0)
      console.log('::notice::PASS Nova typed into Chrome and refused a stale target')
    }
  }else console.log('::warning::SKIP native Command+V. Event posting permission unavailable.')
  // The browser may consume Meta+L or leave it in the page. Send a test
  // edit only when the native helper identifies Chrome's actual address bar.
  const url=page.url()
  const focus=join(temp,'Focus')
  execFileSync('xcrun',['swiftc','-parse-as-library','-D','AX_LIBRARY',
    'apps/desktop/mac/SignFlowAX.swift','tests/mac/ChromeFocus.swift','-o',focus])
  for(const paste of permitted.status===0?[false,true]:[false]){
    if(paste){
      // Discard the previous edit so verification cannot succeed on stale text.
      await simple.click()
      await page.reload()
      await simple.click()
      await delay(300)
    }
    await page.keyboard.press('Meta+L')
    await delay(300)
    if(await page.evaluate(()=>document.hasFocus())){
      const status=spawnSync(focus,[],{timeout:5000,env:{...process.env,SIGNFLOW_FIXTURE_PID:String(pid)},
        stdio:['ignore','inherit','inherit']})
      assert.ifError(status.error)
    }
    const address=await attempt(null,{address:true,paste,production:paste})
    await delay(250)
    assert.equal(page.url(),url)
    if(address.code===0){
      assert(address.offered)
      execFileSync(focus,['--verify'],{timeout:5000,env:{...process.env,SIGNFLOW_FIXTURE_PID:String(pid)}})
      console.log('PASS Chrome address bar',paste?'Command+V':'AX edit','without navigation')
    }else{
      diagnose()
      console.log('UNSUPPORTED Chrome address bar remained on the original page')
    }
    assert.equal(address.code,0,'Expected an address bar edit without navigation')
  }
  if(permitted.status===0)console.log('::notice::PASS real Chrome Command+V into a nonempty ProseMirror editor, regular input and address bar')
  assert.deepEqual(composers,['prompt-textarea','textbox'],'Expected both empty rich editors to accept one edit')
  assert.deepEqual(writable,["#simple","textarea","div"],"Expected successful edits in the Chrome fixture")
}finally{
  rmSync(temp,{recursive:true,force:true})
  await browser.close()
}
