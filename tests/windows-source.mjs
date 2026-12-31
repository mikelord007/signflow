// Only invoked on the isolated Windows runner after the packaged shortcut
// check. No personal profiles, clipboard, external pages or user input.
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {resolve} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {captureSource} from '../apps/desktop/context-source.cjs'

export async function checkSource(page){
  assert(process.platform==='win32'&&process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted')
  const helper=resolve('.work/desktop-test/stage/resources/app/SignFlowSource.exe')
  const run=(_exe,args,options,done)=>execFile(helper,args,options,done)
  const read=(options,previous)=>captureSource(options,undefined,previous,run)
  await page.bringToFront()
  await page.setContent(`<title>Local invitation</title>
    <style>body{margin:48px;font:32px Arial;background:white;color:black}input{display:block;margin:12px 0;font:24px Arial}</style>
    <p>North entrance at noon</p>
    <p hidden>Hidden fixture</p>
    <input id="draft" aria-label="Reply" value="Inspect only this sentence" />
    <input id="locked" type="password" value="Sentinel123">
    <input aria-label="Payment" value="Sensitive fixture">
    <script>window.edits=0;document.oninput=()=>edits++</script>`)
  const draft=page.locator('#draft')
  await draft.focus()
  await draft.selectText()
  await wait(350)
  const visible=await read({scope:'window'})
  assert(visible,'No safe UIA preview')
  assert.equal(visible.method,'uia')
  assert(visible.quote.includes('North entrance at noon'))
  assert(!/Hidden|Inspect|Sentinel|Sensitive/.test(visible.quote),'Ineligible window content reached the preview')
  const selection=await read({scope:'selection'})
  assert.equal(selection?.quote,'Inspect only this sentence','Expected the selected field text only')
  assert.equal(selection.method,'uia')
  const protectedInput=page.locator('#locked')
  await protectedInput.focus()
  await protectedInput.selectText()
  await wait(200)
  assert.equal(await read({scope:'selection'}),null,'Password selection must be declined')
  const pixels=await read({scope:'window',ocr:true})
  if(pixels){
    assert.equal(pixels.method,'ocr')
    assert(!/Hidden|Inspect|Sentinel|Sensitive/i.test(pixels.quote),'Excluded text appeared in OCR')
    assert(/North|entrance|noon/i.test(pixels.quote),'OCR missed the visible line')
    console.log('Windows OCR found the visible label and masked all fields.')
  }else console.warn('::warning::Windows OCR unavailable or no safely isolated line. OCR unverified on this runner.')
  assert.equal(await page.evaluate(()=>window.edits),0)
  const other=await page.context().newPage()
  try{
    await other.setContent('<title>Local invitation</title><p>North entrance at noon</p>')
    await other.bringToFront()
    await wait(450)
    assert.equal(await read({scope:'window'},visible),null,'A different browser document must not satisfy a recheck')
  }finally{await other.close()}
  console.log('Verified staged UIA window, explicit selection, hidden text, password refusal and same-title tab change with zero edits.')
}
