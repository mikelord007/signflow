// Use only on an isolated Windows-hosted runner. No local profiles, browser
// extension, live recognition or external pages. The caret test uses the runner clipboard.
import assert from 'node:assert/strict'
import {spawn,execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {resolve, basename} from 'node:path'
import {createInterface} from 'node:readline'
import {mkdtemp,rm} from 'node:fs/promises'
import {chromium,_electron} from 'playwright'
import {build} from 'esbuild'
import {runBar} from './comet-bar.mjs'

assert(process.platform==='win32' && process.env.GITHUB_ACTIONS==='true' &&
  process.env.RUNNER_ENVIRONMENT==='github-hosted','Requires a GitHub-hosted Windows runner')
const helper=resolve(process.argv[2])
assert.equal(basename(helper),'SignFlowTarget.exe')
const args=['--disable-background-networking','--no-first-run','--host-resolver-rules=MAP * ~NOTFOUND']

// Build the real editor only for these isolated local documents. No third-party
// page, extension or dependency in the installer is required.
const editorBundle=await build({
  stdin:{resolveDir:process.cwd(),contents:`
    export {Schema} from 'prosemirror-model'
    export {EditorState,TextSelection} from 'prosemirror-state'
    export {EditorView} from 'prosemirror-view'
  `},
  bundle:true,write:false,format:'iife',globalName:'PM'
})
let verified=0,missing=0
async function exercise(page,app){
  await page.route('**/*',r=>r.abort())
  const fields=['search','subject','url','phone','comment','message','query','composer','blank-edit']
  const composers=['prompt-textarea','textbox']
  const blocked=['picker','cc','pin','protected','addressee','locked','readonly-composer','fake-composer']
  await page.setContent('<title>SignFlow UIA fixture</title><form>'+
    '<input type="search" id="search" placeholder="Search"><input id="subject" aria-label="Subject" maxlength="120">'+
    '<input type="url" id="url" aria-label="Website"><input type="tel" id="phone" aria-label="Phone">'+
    '<textarea id="comment" placeholder="Write a comment"></textarea><input enterkeyhint="send" id="message" placeholder="Message">'+
    '<textarea id="query" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-label="Search"></textarea>'+
    '<div contenteditable="true" role="textbox" id="blank-edit" aria-label="Reply"></div>'+
    '<input id="picker" role="combobox" aria-label="Pick one" aria-expanded="false">'+
    '<input id="cc" aria-label="Bcc"><input id="pin" aria-label="One-time code">'+
    '<input id="notes" aria-label="Message body"><div role="group" aria-label="Maya" id="thread"><textarea id="reply" aria-label="Reply body"></textarea></div>'+
    '<input id="other" aria-label="Other notes"><input id="addressee" aria-label="To">'+
    '<input id="protected" type="password"><input id="locked" readonly>'+
    '<input data-case="unnamed"><textarea data-case="empty" placeholder="Message body"></textarea>'+
    '<div role="textbox" aria-label="Draft body" data-case="composer" contenteditable="true"><br></div>'+
    '<div id="readonly-composer" class="ProseMirror" role="textbox" tabindex="0" contenteditable="false" aria-readonly="true"><p><br></p></div>'+
    '<div id="fake-composer" class="ProseMirror" tabindex="0" contenteditable="false"><p><br></p></div></form>')
  await page.addScriptTag({content:editorBundle.outputFiles[0].text})
  await page.evaluate(composers=>{
    const {Schema,EditorState,TextSelection,EditorView}=PM
    const schema=new Schema({nodes:{
      doc:{content:'paragraph+'},
      paragraph:{content:'text*',parseDOM:[{tag:'p'}],toDOM:()=>['p',{'data-placeholder':'Ask anything'},0]},
      text:{}
    }})
    window.editors={}
    for(const id of composers){
      const attributes={id,style:'white-space:pre-wrap'}
      if(id==='textbox')Object.assign(attributes,{role:'textbox','aria-label':'Message body','aria-multiline':'true'})
      editors[id]=new EditorView(document.querySelector('form'),{state:EditorState.create({schema}),attributes})
    }
    window.prepareEditor=(id,mode)=>{
      const view=editors[id]
      const empty=mode==='empty'
      const paragraph=schema.node('paragraph',null,empty?null:schema.text('Hello Maya!'))
      const doc=schema.node('doc',null,paragraph)
      // Positions include the opening paragraph token.
      const selection=TextSelection.create(doc,empty?1:7,empty?1:mode==='caret'?7:11)
      view.updateState(EditorState.create({doc,selection}))
      view.focus()
      if(empty&&!view.dom.querySelector('p > br.ProseMirror-trailingBreak'))throw Error('Missing empty paragraph')
    }
    window.counts={submits:0,keys:0,enter:0,edits:0}
    document.addEventListener('submit',e=>{e.preventDefault();counts.submits++})
    document.addEventListener('keydown',e=>{
      counts.keys++
      if(e.key==='Enter'||e.keyCode===13)counts.enter++
    })
    document.addEventListener('beforeinput',e=>{
      if(['insertParagraph','insertLineBreak'].includes(e.inputType))counts.enter++
    })
    document.addEventListener('input',()=>counts.edits++)
    window.pastes=0
    document.addEventListener('paste',()=>window.pastes++)
  },composers)
  await page.bringToFront()
  const wait=ms=>new Promise(done=>setTimeout(done,ms))
  const snapshot=()=>page.evaluate(()=>({
    values:Object.fromEntries([...document.querySelectorAll('input,textarea,[contenteditable]')]
      .map(el=>[el.id||el.dataset.case,el.value??el.textContent])), ...counts
  }))
  const editorState=id=>page.locator('#'+id).evaluate(field=>{
    const state=editors[field.id].state
    const selection=getSelection()
    if(document.activeElement!==field||!selection.isCollapsed||!field.contains(selection.focusNode)||
        field.childElementCount!==1||field.firstElementChild.tagName!=='P')return null
    const prefix=document.createRange()
    prefix.selectNodeContents(field)
    prefix.setEnd(selection.focusNode,selection.focusOffset)
    return {prefix:prefix.toString(),model:state.doc.textContent,from:state.selection.from,to:state.selection.to}
  })
  async function prepare(id,mode='selection'){
    await page.evaluate(({id,mode})=>{
      const field=document.getElementById(id)||document.querySelector('[data-case="'+id+'"]')
      if(editors[id])prepareEditor(id,mode)
      else{
        field.focus()
        if(field.hasAttribute('contenteditable'))getSelection().collapse(field,0)
        else{
          field.value=mode==='empty'?'':mode==='append'?'Hello ':'Hello Maya!'
          field.setSelectionRange(mode==='empty'?0:6,mode==='empty'?0:mode==='append'||mode==='caret'?6:10)
        }
      }
      if(document.activeElement!==field)throw Error('Fixture did not focus '+id)
      counts.edits=0
    },{id,mode})
    await wait(200)
  }
  async function attempt(id,change,mode='selection',context=false){
    await prepare(id,mode)
    const rich=composers.includes(id)
    const text=rich?'Zoë':'Kai'
    const initial=await snapshot()
    const proc=spawn(helper,[String(process.pid),...(context?['--context']:[])],{windowsHide:true,stdio:['pipe','pipe','inherit']})
    // Initial activation can start the runner's UIA service. Production
    // continues to use the shorter deadline and falls back to explicit Copy.
    const timer=setTimeout(()=>proc.kill(),id==='protected'?30000:10000)
    const closed=once(proc,'close').then(([code])=>{
      assert([0,1].includes(code),app+' '+id+' helper '+(proc.killed?'timed out':'failure '+code))
      return code
    })
    proc.stdin.on('error',e=>{if(e.code!=='EPIPE')throw e})
    const lines=createInterface({input:proc.stdout})
    try {
      const target=await Promise.race([once(lines,'line').then(([line])=>line),closed.then(()=>null)])
      if(!target){
        assert.equal(await closed,1)
        assert.deepEqual(await snapshot(),initial)
        return false
      }
      assert(!blocked.includes(id),app+' accepted blocked field '+id)
      assert.equal(target.split('\t')[0].toLowerCase(),app+' - text field'+(mode==='selection'?' - replace 4 characters':''))
      if(change)await change()
      const expected=await snapshot()
      if(proc.exitCode===null)proc.stdin.end(Buffer.from(text).toString('base64')+'\n')
      const code=await closed
      await wait(200)
      if(fields.includes(id) && code===1){
        assert.deepEqual(await snapshot(),initial)
        return false
      }
      const actual=await snapshot()
      if(change)assert.equal(code,1,'A changed destination must invalidate the capture')
      else {
        expected.values[id]=mode==='empty'?text:'Hello '+text+(mode==='caret'?'Maya!':mode==='selection'?'!':'')
        expected.edits=1
        if(rich||fields.includes(id)||mode==='empty'||mode==='caret'){
          // A single edit, or a Unicode input event per character. The final
          // content must still be exact and no Enter/submit may be emitted.
          assert([1,text.length].includes(actual.edits),app+' '+id+' unexpected edit count '+actual.edits)
          assert(actual.keys-expected.keys<=text.length,app+' '+id+' unexpected keystrokes')
          expected.keys=actual.keys
          expected.edits=actual.edits
        }
        if(rich){
          const result=await editorState(id)
          const prefix=(mode==='empty'?'':'Hello ')+text
          const pos=prefix.length+1
          assert.deepEqual(result,{prefix,model:expected.values[id],from:pos,to:pos},app+' '+id+' '+mode+' editor state')
        }
      }
      assert.deepEqual(actual,expected)
      if(!change)assert.equal(code,0,'The selected UIA field did not confirm its write')
      return true
    } finally {
      clearTimeout(timer)
      lines.close()
      if(proc.exitCode===null)proc.kill()
    }
  }
  for(const id of blocked)assert.equal(await attempt(id),false)
  for(const id of fields){
    for(const mode of (['composer','blank-edit'].includes(id)?['empty']:['empty','selection'])){
      if(await attempt(id,null,mode))console.log(app+' '+id+' '+mode+' verified.')
      else {missing++;console.warn('::warning::'+app+' '+id+' '+mode+' declined without editing.')}
    }
  }
  for(const id of ['unnamed','empty']){
    if(await attempt(id,null,'empty'))console.log(app+' empty '+id+' insertion verified.')
    else {
      console.warn('::warning::'+app+' '+id+' not writable by UIA. No edit.')
      missing++
    }
  }
  for(const id of ['notes','reply']){
    if(!await attempt(id)){
      // A noninteractive desktop or a provider without a verifiable range
      // must not be counted as a direct insertion test.
      const focused=await page.evaluate(()=>document.hasFocus())
      console.warn('::warning::'+app+' '+id+' declined without a write. '+(focused?
        'UIA capture unavailable.':'No browser foreground focus.')+' Direct insertion unverified for this field.')
      missing++
      continue
    }
    assert(await attempt(id,null,'append'),'Expected an append at the captured caret')
    const pastes=await page.evaluate(()=>window.pastes)
    assert(await attempt(id,null,'caret'),'Expected a paste before the existing suffix')
    assert.equal(await page.evaluate(()=>window.pastes),pastes+1)
    assert(await attempt(id,()=>page.evaluate(()=>document.activeElement.setSelectionRange(0,0)),'caret'))
    assert.equal(await page.evaluate(()=>window.pastes),pastes+1,'No paste after a caret move')
    for(const mutate of [
      ()=>page.evaluate(()=>document.activeElement.setSelectionRange(1,3)),
      ()=>page.evaluate(()=>{const el=document.activeElement;el.value='Hello Riya!';el.setSelectionRange(6,10)}),
      async()=>{
        await page.locator('#other').focus()
        await wait(400)
        await prepare(id) // Restore exact selection and value after moving away.
      }
    ])assert(await attempt(id,mutate),'Expected repeat capture')
    // Recheck visibility and writable state at submission of the edit.
    for(const property of ['hidden','disabled']){
      try{
        assert(await attempt(id,async()=>{
          await page.evaluate(key=>{document.activeElement[key]=true},property)
          await wait(250)
        }),'Expected repeat capture before '+property)
      }finally{
        await page.locator('#'+id).evaluate((field,key)=>{field[key]=false},property)
      }
    }
    if(id==='reply'&&app!=='electron'){
      // A single-page client can recycle the very same focused text box.
      // Keep value, focus, selection and window constant. Only the exposed
      // conversation changes. The context-bound write must be refused.
      assert(await attempt(id,null,'selection',true),app+' strict capture')
      assert(await attempt(id,async()=>{
        await page.locator('#thread').evaluate(el=>el.setAttribute('aria-label','Kai'))
        await wait(400)
        assert(await page.locator('#reply').evaluate(el=>document.activeElement===el))
      },'selection',true),app+' capture before conversation change')
    }
    verified++
    console.log(app+' '+id+' caret append, selection, one edit, unchanged suffix, stale value, focus and selection checks passed.')
  }
  for(const id of composers){
    const label=app+' '+id+' ProseMirror'
    // Electron 32 can expose no TextPattern on a roleless editor. Only
    // populated fields may then decline, with no write to any destination.
    const mayDecline=app==='electron'&&id==='prompt-textarea'
    for(const mode of ['empty','caret','selection']){
      if(await attempt(id,null,mode)){
        console.log(label+' '+mode+' inserted exactly once, model and caret verified, no Enter or submit.')
      }else{
        console.warn('::warning::'+label+' '+mode+' declined without a write.')
        if(mode==='empty'||!mayDecline)missing++
      }
    }
    for(const mutate of [
      ()=>page.evaluate(()=>getSelection().collapse(document.activeElement.firstChild.firstChild,1)),
      ()=>page.locator('#other').focus()
    ])assert(await attempt(id,mutate)||mayDecline,label+' expected repeat capture')
    assert(await attempt(id,()=>page.locator('#other').focus(),'empty'),label+' expected empty capture')
    // Recreate a lookalike editor with the same ID, label and selection.
    // The old native snapshot cannot authorize an edit to its replacement.
    try{
      assert(await attempt(id,async()=>{
        await page.evaluate(id=>{
          const old=editors[id].dom
          const fresh=old.cloneNode(true)
          old.replaceWith(fresh)
          fresh.focus()
          const line=fresh.firstElementChild.firstChild
          getSelection().setBaseAndExtent(line,6,line,10)
        },id)
        await wait(350)
      },'selection',true)||mayDecline,label+' capture before rerender')
    }finally{
      await page.evaluate(id=>{
        const old=editors[id].dom
        if(!old.isConnected)document.getElementById(id).replaceWith(old)
      },id)
    }
  }
  if(app==='msedge'){
    // Real staged shell + Ctrl+V helper, mocked local WebRTC peer. Move focus
    // after capture starts, while the original native helper is watching it.
    const away=await page.context().newPage()
    await away.route('**/*',r=>r.abort())
    await away.setContent('<title>Other fixture</title><input aria-label="Notes" value="Unchanged">')
    await away.evaluate(()=>{
      window.changes=0
      document.addEventListener('input',()=>changes++)
    })
    const text='signflow example'
    const original='prompt-textarea'
    for(const button of [false,true]){
      const target=button?'textbox':original
      await page.bringToFront()
      await prepare(original,'selection')
      const before=await snapshot()
      const beforePastes=await page.evaluate(()=>window.pastes)
      let expected
      await runBar({button,move:async()=>{
        await away.bringToFront()
        await away.locator('input').focus()
        await wait(800)
        await page.bringToFront()
        assert.deepEqual(await snapshot(),before,'Unexpected edit before Finish')
        // Back to the same role-less editor with the selection collapsed,
        // or choose a different blank editor in the original tab.
        await prepare(target,button?'empty':'caret')
        expected=await snapshot()
      }})
      const prefix=(button?'':'Hello ')+text
      const pos=prefix.length+1
      const model=prefix+(button?'':'Maya!')
      const actual=await snapshot()
      assert.equal(await page.evaluate(()=>window.pastes),beforePastes+1)
      // ProseMirror can apply the paste without a DOM input event.
      assert(actual.edits<=1,'Unexpected extra edits')
      assert(actual.keys-expected.keys<=text.length,'Unexpected extra keys')
      expected.keys=actual.keys
      expected.edits=actual.edits
      expected.values[target]=model
      assert.deepEqual(actual,expected,'Only the Finish destination may change')
      assert.deepEqual(await editorState(target),{prefix,model,from:pos,to:pos})
      assert(await away.evaluate(()=>changes===0&&document.querySelector('input').value==='Unchanged'))
      console.log('Edge tab switch and '+(button?'Finish button in a different editor':'repeat at the new ProseMirror caret')+' verified.')
    }
    await away.close()
  }

  // Generated text is visible to UIA in a visually empty composer. Check
  // both accessible roles, then reject protected prompts, non-editable
  // lookalikes and actual child content with the same trailing break.
  await page.addStyleTag({content:`
    .ProseMirror p[data-placeholder]:has(>br.ProseMirror-trailingBreak:only-child)::before{
      content:attr(data-placeholder);float:left;height:0;color:gray;pointer-events:none
    }`})
  if(app!=='electron'){
    for(const id of composers){
      assert(await attempt(id,null,'empty'),app+' '+id+' generated placeholder declined')
      assert(await attempt(id,()=>page.locator('#other').focus(),'empty'),app+' '+id+' generated placeholder stale focus')
    }
    // The same editor can change modes while signing. Neither its DOM
    // text nor its collapsed selection changes when only the prompt changes.
    const id='prompt-textarea'
    let override
    try{
      assert(await attempt(id,async()=>{
        override=await page.addStyleTag({content:'#prompt-textarea p::before{content:"Say anything"!important}'})
        assert.equal(await page.locator('#prompt-textarea p').evaluate(p=>getComputedStyle(p,'::before').content),'"Say anything"')
        await wait(350)
      },'empty'),app+' expected generated prompt capture')
    }finally{if(override)await override.evaluate(style=>style.remove())}
    console.log(app+' generated placeholders replaced in both composer roles and stale focus or changed prompts rejected.')
  }
  const unsafe=await page.evaluate(()=>{
    const blocked=[]
    for(const [id,hint] of [['example-a','Password'],['example-b','To'],['example-c','Ask anything'],['example-d','Ask anything']]){
      const field=document.createElement('div')
      field.id=id
      field.className='ProseMirror'
      field.contentEditable=id==='example-c'?'false':'true'
      field.tabIndex=0
      field.innerHTML='<p><br class="ProseMirror-trailingBreak"></p>'
      const p=field.firstElementChild
      p.dataset.placeholder=hint
      if(id==='example-d')p.insertAdjacentHTML('afterbegin','<a href="#fixture">Ask anything</a>')
      document.querySelector('form').append(field)
      if(id!=='example-d'&&getComputedStyle(p,'::before').content!==JSON.stringify(hint))
        throw Error('Missing generated placeholder')
      blocked.push(id)
    }
    return blocked
  })
  blocked.push(...unsafe)
  for(const id of unsafe)assert.equal(await attempt(id,null,'empty'),false,app+' unsafe placeholder '+id)
  console.log(app+' declined sensitive, recipient, non-editable and linked content lookalikes without writing.')
}

if(process.argv[3]==='chrome'){
  const chrome=await chromium.launch({channel:'chrome',headless:false,args})
  try {
    await exercise(await chrome.newPage(),'chrome')
  } finally {
    await chrome.close()
  }
} else {
const browser=await chromium.launch({channel:'msedge',headless:false,args})
try {
  const probe=resolve('.work/omnibox.exe')
  execFileSync(resolve(process.env.WINDIR,'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),
    ['/nologo','/platform:x64','/link:'+resolve('.work/desktop-test/uia.dll'),'/out:'+probe,resolve('tests/windows-omnibox.cs')],{stdio:'inherit'})
  const page=await browser.newPage()
  await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<title>SignFlow Omnibox Fixture</title><p>Local fixture</p>'}))
  await page.goto('https://signflow.invalid/fixture')
  await page.bringToFront()
  await page.waitForTimeout(400)
  const fixture=(mode)=>execFileSync(probe,[mode],{stdio:'inherit',windowsHide:true,timeout:25000})
  for(const caret of [false,true]){
    fixture(caret?'caret':'focus')
    const target=spawn(helper,[String(process.pid)],{windowsHide:true,stdio:['pipe','pipe','inherit']})
    const closed=once(target,'close')
    const lines=createInterface({input:target.stdout})
    const deadline=setTimeout(()=>target.kill(),10000)
    try {
      const label=await Promise.race([once(lines,'line').then(([s])=>s),closed.then(()=>null)])
      assert.equal(label?.split('\t')[0].toLowerCase(),'msedge - address bar'+(caret?'':' - replace '+page.url().length+' characters'))
      target.stdin.end(Buffer.from(caret?'new ':'signflow fixture text').toString('base64')+'\n')
      const [code]=await closed
      assert.equal(code,0,'Edge address insertion not confirmed')
      await page.waitForTimeout(350)
      fixture(caret?'verify-caret':'verify')
      assert.equal(page.url(),'https://signflow.invalid/fixture')
      console.log('Edge address bar '+(caret?'mid-text caret':'selected text')+' insertion verified, no navigation.')
    }finally{
      clearTimeout(deadline)
      lines.close()
      if(target.exitCode===null)target.kill()
    }
  }
  const context=await browser.newContext({serviceWorkers:'block'})
  await exercise(await context.newPage(),'msedge')
} finally {
  await browser.close()
}

const profile=await mkdtemp(resolve('.work','uia-electron-'))
try {
  const electron=await _electron.launch({
    args:[...args,'--force-renderer-accessibility=complete','--enable-features=UiaProvider','--user-data-dir='+profile,resolve('tests/windows-electron.cjs')]
  })
  try {
    await exercise(await electron.firstWindow(),'electron')
  } finally {
    await electron.close()
  }
} finally {
  await rm(profile,{recursive:true,force:true,maxRetries:3})
}
}
assert.equal(missing,0,'Unverified browser fields')
assert(verified>0,'No verified Windows browser insertion')
