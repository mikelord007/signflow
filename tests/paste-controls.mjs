// Exercise the receiving side independently of any accessibility provider.
import assert from 'node:assert/strict'

export async function pasteControls(page,paste){
  const frame=await page.evaluateHandle(()=>{
    const frame=document.createElement('iframe')
    frame.style='position:fixed;inset:0;margin:auto;width:520px;height:220px'
    document.body.appendChild(frame)
    return frame
  })
  try{
    const doc=await frame.asElement().contentFrame()
    await doc.setContent(`<div contenteditable role="combobox" aria-autocomplete="list"
      aria-placeholder="Type @ for connectors" style="height:100px"></div>
      <input readonly value="unchanged">`)
    await doc.evaluate(()=>{
      window.events={paste:0,input:0,shortcut:0,enter:0}
      document.addEventListener('paste',()=>events.paste++)
      document.addEventListener('input',()=>events.input++)
      document.addEventListener('keydown',e=>{
        // Win32 SendInput can omit the physical scan code. The virtual key still identifies V.
        if(e.ctrlKey&&(e.code==='KeyV'||e.key.toLowerCase()==='v'||e.keyCode===86))events.shortcut++
        if(e.key==='Enter')events.enter++
      })
    })
    const editor=doc.getByRole('combobox')
    await editor.click()
    await paste()
    await doc.waitForFunction(()=>window.events.input>0,null,{timeout:3000})
    assert.equal(await editor.textContent(),'signflow example')
    assert.deepEqual(await doc.evaluate(()=>window.events),{paste:1,input:1,shortcut:1,enter:0})

    const locked=doc.locator('input')
    await locked.click()
    await paste()
    await doc.waitForFunction(()=>window.events.shortcut>=2,null,{timeout:3000})
    assert.equal(await locked.inputValue(),'unchanged')
    assert.equal(await editor.textContent(),'signflow example')
    const events=await doc.evaluate(()=>window.events)
    assert.equal(events.input,1)
    assert.equal(events.shortcut,2)
    assert.equal(events.enter,0)
  }finally{
    await frame.evaluate(el=>el.remove())
    await frame.dispose()
  }
}
