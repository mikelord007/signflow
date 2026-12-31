// Run through the same toolbar grant, extension panel and tab as browser.mjs.
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'

export async function exerciseCaret(page,origin,run,click){
  const destination=origin+'/drafts'
  await page.route(destination,route=>route.fulfill({contentType:'text/html',body:`
    <form data-thread-id="1">
      <input aria-label="To" id="recipient">
      <p id="question">Choose Tuesday at 10 AM or Thursday at 3 PM.</p>
      <div id="composer" contenteditable><p>Original</p></div>
    </form>
    <form data-thread-id="2"><div id="other" contenteditable>Other</div></form>
    <script>
      window.writes=0;window.submits=0
      document.addEventListener('input',()=>writes++)
      document.addEventListener('submit',e=>{e.preventDefault();submits++})
    </script>`}))
  await page.goto(destination)
  const status=async expected=>{
    for(let i=0;i<50;i++){
      if(await run('platform.caret.state()')===expected)return
      await wait(80)
    }
    assert.fail('Expected placement '+expected+' but found '+await run('platform.caret.state()'))
  }
  const edit=async(text="!")=>{
    await run('document.querySelector(\'[aria-label="Clear draft"]\').click()')
    await wait(90)
    await run(`document.querySelector('textarea[aria-label="Your draft"]').focus();document.execCommand("insertText",false,${JSON.stringify(text)})`)
    await wait(80)
  }
  const capture=async()=>{
    await page.locator('#composer').click()
    await click('Target field')
    await status('available')
  }
  const draft=()=>run('document.querySelector(\'textarea[aria-label="Your draft"]\').value')
  await edit()
  await capture()
  await page.evaluate(()=>getSelection().removeAllRanges())
  await click('Insert at cursor')
  await status('lost')
  await click('Place cursor again')
  await status('waiting')
  await page.keyboard.press('End')
  await status('ready')
  assert.equal(await page.textContent('#composer'),'Original')
  await run('[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==="Insert here")?.click()')
  await page.waitForFunction(()=>window.writes===1)
  await status('off')
  assert.equal(await page.innerHTML('#composer'),'<p>Original!</p>')
  await edit()
  for(const action of [
    ()=>page.keyboard.press('Escape'),
    ()=>page.locator('#other').click(),
    ()=>page.locator('#recipient').click(),
    ()=>click('Cancel placement'),
    ()=>page.evaluate(()=>{composer.firstChild.firstChild.data='Edited'}),
    ()=>run("dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))")
  ]){
    await capture()
    await click('Place cursor again')
    await status('waiting')
    await action()
    await status('canceled')
    assert.equal(await draft(),'!')
    assert.equal(await page.evaluate(()=>writes),1)
  }
  await page.locator('#recipient').focus()
  await click('Target field')
  await status('off')
  assert.equal(await run('platform.insert("!")'),false)
  assert.equal(await page.inputValue('#recipient'),'')
  await capture()
  await click('Place cursor again')
  await page.locator('#composer p').click()
  await status('ready')
  assert.equal(await page.evaluate(()=>writes),1)
  await run('[...document.querySelectorAll("button")].filter(b=>b.textContent.trim()==="Insert here").forEach(b=>{b.click();b.click()})')
  await page.waitForFunction(()=>window.writes===2)
  await status('off')
  assert.equal(await page.textContent('#composer'),'Edited!')
  assert.equal(await page.textContent('#other'),'Other')
  assert.equal(await page.evaluate(()=>submits),0)

  // A new selection does not erase the original quote. Retargeting must
  // still confirm that both the quote and the composer belong to that thread.
  await page.locator('#question').click()
  await page.evaluate(()=>{getSelection().selectAllChildren(question)})
  assert(await run('platform.selection().then(s=>{window.sourceCheck=s.verifySource;return !!s.identity&&!!s.quote})'))
  await page.locator('#other').click()
  await run('platform.target()')
  assert.equal(await run('sourceCheck()'),false)
  await page.locator('#composer p').click()
  await run('platform.target()')
  assert.equal(await run('sourceCheck()'),true)
  await page.evaluate(()=>{question.textContent='Another invitation'})
  assert.equal(await run('sourceCheck()'),false)
  assert.equal(await run('platform.insert("!")'),false)
  if(await run('document.querySelector(".hint")!==null')){
    await run('document.querySelector(".editor details").open=true')
    const choose=async selector=>{
      await page.locator(selector).click()
      await page.locator(selector).evaluate(el=>getSelection().selectAllChildren(el))
      await click('Preview selection')
    }
    for(const updated of [false,true]){
      await run('document.querySelector(\'[aria-label="Clear draft"]\').click()')
      await page.evaluate(()=>{
        question.textContent='Choose Tuesday at 10 AM or Thursday at 3 PM.'
        document.getElementById('follow')?.remove()
        composer.innerHTML='<p>Start: </p>'
      })
      await choose('#question')
      await click('Use two times')
      await click('Use an example')
      assert.match(await run('document.querySelector(".preview").textContent'),/Thursday at 3 PM/)
      await page.evaluate(()=>{
        const el=document.createElement('p')
        el.id='follow'
        el.textContent='Actually, would Friday at 9 AM or Monday at noon work instead?'
        question.after(el)
      })
      await choose('#follow')
      await click('Refresh invitation')
      assert.equal(await run('document.querySelector(".actions .primary").disabled'),true)
      await click(updated?'Use new options':'Reply to original')
      const slot=updated?'Monday at noon':'Thursday at 3 PM'
      assert((await run('document.querySelector(".preview").textContent')).includes(slot))
      await capture()
      assert.equal(await run('document.querySelector(".actions .primary").disabled'),true)
      await click('Approve reply')
      await click('Place cursor again')
      await page.keyboard.press('End')
      await status('ready')
      await click('Insert here')
      await status('off')
      assert((await page.textContent('#composer')).includes(slot))
    }
    assert.equal(await page.evaluate(()=>writes),4)
    assert.equal(await page.evaluate(()=>submits),0)
    // Leaving and returning emits two change events. Neither should make
    // a reply usable in a conversation whose original proof is gone.
    await run('document.querySelector(\'[aria-label="Clear draft"]\').click()')
    await wait(100)
    await choose('#question')
    await click('Use two times')
    await click('Use an example')
    const elsewhere=await page.context().newPage()
    try{
      await elsewhere.bringToFront()
      await wait(200)
      await page.bringToFront()
      await wait(200)
      await capture()
      assert.match(await run('document.body.innerText'),/Insertion paused/)
      assert.equal(await run('document.querySelector(".actions .primary").disabled'),true)
      assert.match(await run('document.querySelector(".preview")?.textContent || document.querySelector(\'[aria-label="Your draft"]\').value'),/Thursday at 3 PM/)
      assert.equal(await page.evaluate(()=>writes),4)
    }finally{await elsewhere.close()}
    console.log('Chrome two-message refresh with both source choices, explicit approval, caret recovery and one insert each passed.')
  }
  // The page can show writing-model output. SignFlow has no model bridge
  // for ordinary dictation. Only the user’s own request may be inserted.
  const request='Could you explain why the sky is blue?'
  for(const output of ['Air molecules scatter blue light.', 'I’m unable to help with that request.']){
    await page.evaluate(()=>{
      composer.innerHTML='<p><br></p>'
      composer.setAttribute('aria-label','Ask anything')
      composer.className='ProseMirror'
    })
    await edit(request)
    const before=await page.evaluate(()=>writes)
    await page.evaluate(output=>{
      question.textContent=output
      window.postMessage({type:'writing.result',text:output},location.origin)
    },output)
    await capture()
    assert.equal(await draft(),request)
    await click('Insert at cursor')
    await status('off')
    assert.equal(await page.textContent('#composer'),request)
    assert.equal(await page.evaluate(()=>writes),before+1)
    assert.equal(await page.evaluate(()=>submits),0)
  }
  console.log('AI composer kept the request intact with a simulated answer and refusal. No submits.')
  await edit()
  await capture()
  await click('Place cursor again')
  await page.goto(origin+'/support')
  await status('off')
  assert.equal(await draft(),'!')
  assert.equal(await run('platform.insert("!")'),false)
  console.log('Chrome panel cursor recovery, keyboard and mouse approval, cancellation, recipient, thread, duplicate and navigation guards passed.')
}
