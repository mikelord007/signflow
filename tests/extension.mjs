// Real Chrome DOM tests for the active-tab adapter. The manifest, toolbar and
// scripting permission require a separate load-unpacked integration check.
import {test,before,after,beforeEach} from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync, mkdtempSync, rmSync, existsSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {chromium} from 'playwright'

const root=resolve('.work')
const chrome='C:/Program Files/Google/Chrome/Application/chrome.exe'
let browser, page, work
before(async()=>{
  mkdirSync(root,{recursive:true})
  work=mkdtempSync(resolve(root,'chrome-target-'))
  process.env.TMP=process.env.TEMP=process.env.TMPDIR=work
  browser=await chromium.launch({
    executablePath:process.env.CHROME_PATH||(existsSync(chrome)?chrome:undefined),
    headless:true, args:['--disable-background-networking','--no-first-run']
  })
  console.log('Target adapter tested on Chrome '+browser.version())
  page=await browser.newPage()
  await page.route('**/*',route=>route.abort())
})
after(async()=>{
  await browser?.close()
  if(work && dirname(work)===root)rmSync(work,{recursive:true,force:true,maxRetries:3})
})

beforeEach(async()=>{
  await page.goto('about:blank')
  await page.setContent(`
    <form data-conversation-id="1">
      <p id="invitation">Meet on Thursday at 3 PM</p>
      <textarea id="reply">Hello Maya!</textarea>
      <input id="other" value="Hello Maya!">
      <input id="search" type="search" maxlength="12" value="one">
      <div id="simple" contenteditable>abc def</div>
      <div id="complex" contenteditable>abc <b>def</b></div>
      <button>Submit</button>
    </form>
    <script>
      window.events=[]
      for(const event of ['beforeinput','input','keydown','keyup','submit','click']) {
        document.addEventListener(event,e=>{
          events.push([e.type,e.target.id,e.inputType,e.data])
          if(e.type==='submit')e.preventDefault()
        })
      }
    </script>
  `)
  await page.addScriptTag({path:resolve('apps/extension/target.js')})
})
async function target(id='reply',start=6,end=10){
  return page.evaluate(([id,start,end])=>{
    const el=document.getElementById(id)
    el.focus()
    if(el.isContentEditable){
      const selection=getSelection()
      selection.setBaseAndExtent(el.firstChild,start,el.firstChild,end)
    }else if(el.selectionStart!=null)el.setSelectionRange(start,end)
    return signflowTarget('target','take')
  },[id,start,end])
}
const insert=(text='Kai',token='take')=>page.evaluate(([text,token])=>signflowTarget('insert',token,text),[text,token])
const events=()=>page.evaluate(()=>window.events)

test('selected text is replaced exactly once and no key, submit or click occurs',async()=>{
  assert.deepEqual(await target(),{kind:'textarea',replacing:4})
  assert.equal(await insert('Kai','different'),false)
  assert.equal(await insert('Kai\nThursday'),true)
  assert.equal(await insert(),false)
  assert.equal(await page.inputValue('#reply'),'Hello Kai\nThursday!')
  assert.deepEqual(await events(),[
    ['beforeinput','reply','insertText','Kai\nThursday'],
    ['input','reply','insertText','Kai\nThursday']
  ])
})

test('single-line fields support a caret, refuse newlines and honor length limits',async()=>{
  await target('other',5,5)
  assert.equal(await insert(','),true)
  assert.equal(await page.inputValue('#other'),'Hello, Maya!')
  await target('search',0,3)
  assert.equal(await insert('line\nbreak'),false)
  await target('search',0,3)
  assert.equal(await insert('longer than 12'),false)
  assert.equal(await page.inputValue('#search'),'one')
  await target('search',0,3)
  assert.equal(await insert('two'),true)
  assert.equal(await page.inputValue('#search'),'two')
})

test('plain contenteditable uses literal text, while rich text falls back to Copy',async()=>{
  assert.equal(await target('complex',0,3),undefined)
  assert.deepEqual(await target('simple',4,7),{kind:'div',replacing:3})
  assert.equal(await insert('<b>literal</b>'),true)
  assert.equal(await page.textContent('#simple'),'abc <b>literal</b>')
  assert.equal(await page.locator('#simple *').count(),0)
  assert.equal(await insert('second'),false)
})

for(const [description,mutate] of [
  ['focus leaves and returns',()=>{other.focus();reply.focus()}],
  ['the selection changes',()=>reply.setSelectionRange(1,2)],
  ['the value changes',()=>{reply.value='Hello Riya!'; reply.setSelectionRange(6,10)}],
  ['the field is replaced',()=>{reply.replaceWith(reply.cloneNode(true)); reply.focus()}],
  ['the conversation text changes',()=>{invitation.textContent='New thread'}],
  ['the conversation ID changes',()=>{reply.form.dataset.conversationId='2'}],
  ['an input handler cancels the operation',()=>reply.addEventListener('beforeinput',e=>e.preventDefault())],
  ['the page changes the field during beforeinput',()=>reply.addEventListener('beforeinput',()=>{reply.readOnly=true})],
  ['the page hides',()=>window.dispatchEvent(new Event('pagehide'))],
  ['the panel clears the target',()=>signflowTarget('forget')]
]){
  test('insertion pauses when '+description,async()=>{
    await target()
    await page.evaluate(mutate)
    const previous=await page.inputValue('#reply')
    assert.equal(await insert(),false)
    assert.equal(await insert(),false)
    assert.equal(await page.inputValue('#reply'),previous)
    assert.equal(await page.inputValue('#other'),'Hello Maya!')
    assert.ok(!(await events()).some(e=>['input','submit','click','keydown'].includes(e[0])))
  })
}

test('protected, read-only and unsupported fields cannot become a destination',async()=>{
  for(const attrs of ['type="password"','autocomplete="cc-number"','autocomplete="one-time-code"',
    'aria-label="Card number"','placeholder="Security code"','name="cvv"','name="bank_account"',
    'aria-labelledby="paymentHint"','name="pin_code"','style="-webkit-text-security: disc"',
    'readonly','aria-disabled="true"','type="email"','type="number"']){
    await page.evaluate(attrs=>{
      document.body.insertAdjacentHTML('beforeend','<span id="paymentHint">Payment code</span><input id="protectedField" '+attrs+'>')
    },attrs)
    assert.equal(await target('protectedField',0,0),undefined,attrs)
    assert.equal(await insert(),false,attrs)
    await page.evaluate(()=>{protectedField.remove(); paymentHint.remove()})
  }
  assert.deepEqual(await events(),[])
})

test('avatar source is invalidated by a thread change or a new selection',async()=>{
  await page.evaluate(()=>getSelection().selectAllChildren(invitation))
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
  assert.equal(await page.evaluate(()=>signflowTarget('selection','passage')),'Meet on Thursday at 3 PM')
  assert.equal(await page.evaluate(()=>signflowTarget('verify','passage')),true)
  assert.equal(await page.evaluate(()=>signflowTarget('verify','unrelated')),false)
  await page.evaluate(()=>{reply.form.dataset.threadId='9'})
  assert.equal(await page.evaluate(()=>signflowTarget('verify','passage')),false)
  await page.evaluate(()=>{signflowTarget('selection','passage');getSelection().removeAllRanges()})
  await page.waitForFunction(()=>signflowTarget('verify','passage')===false)
})

test('only explicitly selected page text can be pinned',async()=>{
  const chosen=await page.evaluate(()=>{
    const selected=window.getSelection()
    selected.selectAllChildren(invitation)
    return signflowTarget('selection')
  })
  assert.equal(chosen,'Meet on Thursday at 3 PM')
  await target()
  assert.equal(await page.evaluate(()=>signflowTarget('selection')),undefined)
  await target('simple',0,3)
  assert.equal(await page.evaluate(()=>signflowTarget('selection')),undefined)
})
