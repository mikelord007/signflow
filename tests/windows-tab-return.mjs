// Use a disposable hosted browser, local ProseMirror and the staged desktop
// shell. No browser account, network recognition, or user profile. Paste uses the disposable runner clipboard.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {basename,resolve} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {chromium} from 'playwright'
import {build} from 'esbuild'
import {runBar} from './comet-bar.mjs'

assert(process.platform==='win32'&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted')
const browserName=process.argv[2]
const comet=basename(browserName).toLowerCase()==='comet.exe'
assert(comet||['msedge','chrome'].includes(browserName))
const keys=resolve('.work/desktop-test/DoubleCaps.exe')
execFileSync(resolve(process.env.WINDIR,'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),
  ['/nologo','/platform:x64','/out:'+keys,resolve('tests/windows-caps.cs')],{stdio:'inherit'})
const pm=await build({stdin:{resolveDir:process.cwd(),contents:`
  export {Schema} from 'prosemirror-model'
  export {EditorState} from 'prosemirror-state'
  export {EditorView} from 'prosemirror-view'
`},bundle:true,write:false,format:'iife',globalName:'PM'})
const browser=await chromium.launch({
  ...(comet?{executablePath:browserName}:{channel:browserName}),headless:false,
  args:['--disable-background-networking','--no-first-run','--host-resolver-rules=MAP * ~NOTFOUND','--proxy-server=http://127.0.0.1:9']
})
try{
  const cdp=await browser.newBrowserCDPSession()
  const {processInfo}=await cdp.send('SystemInfo.getProcessInfo')
  const pid=processInfo.find(p=>p.type==='browser')?.id
  assert(Number.isInteger(pid)&&pid>0)
  const native=(...args)=>execFileSync(keys,[String(pid),...args],{stdio:'inherit',windowsHide:true,timeout:5000})
  const ctx=await browser.newContext({serviceWorkers:'block'})
  await ctx.route('**/*',route=>route.abort())
  const page=await ctx.newPage()
  await page.setContent(`<title>SignFlow Composer Fixture</title>
    <style>.ProseMirror{white-space:pre-wrap;border:1px solid;padding:10px;font:20px monospace}
    p.placeholder:has(>br.ProseMirror-trailingBreak:only-child)::before{content:attr(data-placeholder);float:left;height:0;color:gray;pointer-events:none}</style>
    <main><section><div><form><div><div><div id="mount"></div></div></div>
      <button type="submit">Send</button></form></div></section></main>`)
  await page.addScriptTag({content:pm.outputFiles[0].text})
  await page.evaluate(()=>{
    const {EditorView,EditorState,Schema}=PM
    const schema=new Schema({nodes:{
      doc:{content:'paragraph+'},paragraph:{content:'text*',toDOM:()=>['p',
        {class:'placeholder','data-placeholder':'Ask anything'},0]},text:{}
    }})
    window.remount=()=>{
      const old=window.view
      const state=old?.state??EditorState.create({schema})
      old?.destroy()
      window.view=new EditorView(document.getElementById('mount'),{
        attributes:{id:'prompt-textarea','aria-placeholder':'Ask anything'},state
      })
      if(old?.dom.isConnected||!view.dom.isConnected)throw Error('Composer not replaced')
    }
    remount()
    window.reset=empty=>{
      const p=schema.node('paragraph',null,empty?null:schema.text('Hello Maya!'))
      view.updateState(EditorState.create({doc:schema.node('doc',null,p)}))
      window.counts={pastes:0,edits:0,submits:0,enter:0,caps:0,otherKeys:0,sendClicks:0}
    }
    document.addEventListener('submit',e=>{e.preventDefault();counts.submits++})
    document.addEventListener('keydown',e=>{
      if(e.key==='CapsLock')counts.caps++
      else if(e.key==='Enter'||e.keyCode===13)counts.enter++
      else counts.otherKeys++
    })
    document.querySelector('button').addEventListener('click',()=>counts.sendClicks++)
    document.addEventListener('beforeinput',e=>{
      if(['insertLineBreak','insertParagraph'].includes(e.inputType))counts.enter++
    })
    // ProseMirror may consume the paste itself without a DOM input event.
    document.addEventListener('paste',()=>counts.pastes++,true)
    document.addEventListener('input',()=>counts.edits++)
  })
  const away=await ctx.newPage()
  await away.setContent('<title>SignFlow Away Fixture</title><input aria-label="Notes" value="Untouched">')
  await away.evaluate(()=>{
    window.changes=0
    for(const event of ['input','beforeinput','keydown','submit'])
      document.addEventListener(event,()=>changes++)
  })
  // Playwright can report both tabs as visible. Verify the browser window
  // ID here and its native foreground title during each physical switch.
  const windows=await Promise.all([page,away].map(async tab=>{
    const session=await ctx.newCDPSession(tab)
    await session.send('Emulation.setFocusEmulationEnabled',{enabled:false})
    return (await session.send('Browser.getWindowForTarget')).windowId
  }))
  assert.equal(windows[0],windows[1],'Expected two tabs in the same browser window')
  const snapshot=()=>page.evaluate(()=>{
    const sel=getSelection()
    return {focused:document.hasFocus()&&document.activeElement===view.dom,
      dom:view.dom.textContent,model:view.state.doc.textContent,caret:view.state.selection.from,
      placeholder:getComputedStyle(view.dom.querySelector('p'),'::before').content,
      end:view.state.selection.to,collapsed:sel.isCollapsed,
      inside:view.dom.contains(sel.focusNode)&&view.dom.contains(sel.anchorNode),...counts}
  })
  const failures=[]
  for(const scenario of ['placeholder','new caret','remounted placeholder','selection']){
    const empty=scenario.endsWith('placeholder')
    const selected=scenario==='selection'
    const label=basename(browserName)+' Caps tab return '+scenario
    console.log(label)
    try{
      await page.bringToFront()
      await page.evaluate(empty=>reset(empty),empty)
      const editor=page.locator('#prompt-textarea')
      if(empty)assert.equal(await editor.locator('p.placeholder > br.ProseMirror-trailingBreak').count(),1)
      await editor.click()
      const before=await snapshot()
      assert(before.focused&&before.inside&&before.collapsed)
      assert.equal(before.caret,empty?1:12)
      let finish
      await runBar({doubleCaps:()=>native(),move:async()=>{
        await away.bringToFront()
        await away.locator('input').click()
        assert(await away.evaluate(()=>document.hasFocus()&&document.activeElement.tagName==='INPUT'))
        await wait(800)
        native('away')
        if(scenario==='remounted placeholder')await page.evaluate(()=>remount())
        await page.bringToFront()
        // Click at a real text offset or drag over Maya. Do not call
        // focus() or restore the old selection after switching tabs.
        const [point,last]=await page.evaluate(empty=>(empty?[1]:[7,11]).map(pos=>{
          const {left,top,bottom}=view.coordsAtPos(pos)
          return {x:left+1,y:(top+bottom)/2}
        }),empty)
        if(selected){
          await page.mouse.move(point.x,point.y)
          await page.mouse.down()
          await page.mouse.move(last.x,last.y,{steps:6})
          await page.mouse.up()
          await page.waitForFunction(()=>view.state.selection.to===11,null,{timeout:1000})
        }else await page.mouse.click(point.x,point.y)
        finish=await snapshot()
        assert(finish.focused&&finish.inside&&finish.edits===0)
        assert.equal(finish.collapsed,!selected)
        assert.equal(finish.caret,empty?1:7)
        assert.equal(finish.end,selected?11:finish.caret)
        assert.equal(finish.model,before.model)
        assert.equal(finish.placeholder,empty?'"Ask anything"':'none')
        assert.equal(finish.caps,2)
      }})
      const text='signflow example'
      const expected=empty?text:'Hello '+text+(selected?'!':'Maya!')
      const pos=finish.caret+text.length
      await wait(250)
      const actual=await snapshot()
      assert(actual.edits<=1,'Unexpected edit count')
      assert(actual.otherKeys<=text.length,'Unexpected extra keys')
      assert.deepEqual(actual,{focused:true,placeholder:'none',inside:true,collapsed:true,dom:expected,model:expected,caret:pos,end:pos,
        pastes:1,edits:actual.edits,caps:4,otherKeys:actual.otherKeys,enter:0,submits:0,sendClicks:0})
      assert(await away.evaluate(()=>changes===0&&document.querySelector('input').value==='Untouched'))
      console.log(label+' inserted once in the clicked editor, caret and suffix intact, no Enter or submit.')
    }catch(error){
      console.error(label,error.message)
      failures.push(error)
    }
  }
  if(failures.length)throw new AggregateError(failures,'Tab return failed')
}finally{await browser.close()}
