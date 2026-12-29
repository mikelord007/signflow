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

test('contenteditable writes only literal text within the selected run',async()=>{
  assert.deepEqual(await target('complex',0,3),{kind:'div',replacing:3})
  assert.equal(await insert('xyz'),true)
  assert.equal(await page.innerHTML('#complex'),'xyz <b>def</b>')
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

const placement=action=>page.evaluate(action=>signflowTarget(action,'take'),action)

test('a lost selection is recoverable by keyboard, only after explicit approval',async()=>{
  await target('simple',1,1)
  await page.evaluate(()=>getSelection().removeAllRanges())
  assert.equal(await insert(),false)
  assert.equal(await placement('caret'),'lost')
  assert.equal(await placement('place'),true)
  assert.equal(await placement('caret'),'waiting')
  assert.equal(await insert(),false)
  await page.keyboard.press('End')
  assert.equal(await placement('caret'),'ready')
  assert.equal(await page.textContent('#simple'),'abc def')
  assert.equal(await insert(),true)
  assert.equal(await insert(),false)
  assert.equal(await page.textContent('#simple'),'abc defKai')
  assert.equal((await events()).filter(([type])=>type==='input').length,1)
})

test('clicking a single paragraph preserves its markup and never inserts on click',async()=>{
  await page.evaluate(()=>{
    simple.innerHTML='<p>only one</p>'
    simple.focus()
    getSelection().collapse(simple.firstChild.firstChild,0)
    signflowTarget('target','take')
  })
  assert.equal(await placement('place'),true)
  await page.locator('#simple p').click()
  assert.equal(await placement('caret'),'ready')
  assert.equal(await page.textContent('#simple'),'only one')
  assert.equal(await insert('!'),true)
  assert.equal(await page.innerHTML('#simple'),'<p>only one!</p>')
})

test('placement expires even if the caret is ready',async()=>{
  await page.clock.install()
  await target('simple',0,0)
  assert.equal(await placement('place'),true)
  await page.keyboard.press('End')
  assert.equal(await placement('caret'),'ready')
  await page.clock.fastForward(15001)
  assert.equal(await placement('caret'),'canceled')
  assert.equal(await insert(),false)
})

for(const [reason,change] of [
  ['Escape',()=>page.keyboard.press('Escape')],
  ['another draft',()=>page.locator('#other').click()],
  ['a new body',()=>page.evaluate(()=>{simple.textContent='Changed'})],
  ['a stale selection',()=>page.evaluate(()=>getSelection().collapse(simple.firstChild,1))],
  ['a replacement composer',()=>page.evaluate(()=>simple.replaceWith(simple.cloneNode(true)))],
  ['the composer becomes a recipient',()=>page.evaluate(()=>simple.setAttribute('aria-label','To'))],
  ['an explicit cancellation',()=>placement('forget')],
  ['a changed thread',()=>page.evaluate(()=>{reply.form.dataset.conversationId='different'})],
  ['a hidden page',()=>page.evaluate(()=>window.dispatchEvent(new Event('pagehide')))]
]){
  test('recovered placement is canceled by '+reason,async()=>{
    await target('simple',1,1)
    assert.equal(await placement('place'),true)
    await page.locator('#simple').click()
    assert.equal(await placement('caret'),'ready')
    await change()
    assert.equal(await placement('caret'),'canceled')
    assert.equal(await insert(),false)
    assert(!(await events()).some(([type])=>['input','beforeinput','submit'].includes(type)))
  })
}

test('To, Cc, Bcc and recipient chips are not draft fields',async()=>{
  for(const [name,value] of [
    ['aria-label','To:'],['aria-label','Ｔｏ'],['aria-label','B\u200bcc'],['aria-label','Blind copy'],['aria-label','Cc'],['data-placeholder','Bcc'],
    ['name','composeTo'],['data-testid','add-recipients-input'],['role','combobox'],
    ['aria-description','Email address (recipient)'],['autocomplete','email']
  ]){
    await page.evaluate(([name,value])=>simple.setAttribute(name,value),[name,value])
    assert.equal(await target('simple',1,1),undefined,value)
    assert.equal(await insert(),false)
    await page.evaluate(name=>simple.removeAttribute(name),name)
  }
})

test('explicitly selected evidence survives a new selection but stays bound to its exact source',async()=>{
  await page.evaluate(()=>{
    getSelection().selectAllChildren(invitation)
    signflowTarget('selection','first')
    const p=document.createElement('p')
    p.textContent='Actually, Monday at noon?'
    reply.form.append(p)
    getSelection().selectAllChildren(p)
    signflowTarget('selection','second')
  })
  await target()
  const verify=id=>page.evaluate(id=>signflowTarget('source',id,'take'),id)
  assert.equal(await verify('second'),true)
  assert.equal(await verify('first'),true)
  await page.evaluate(()=>{invitation.textContent='Changed'})
  assert.equal(await insert(),false)
  await target()
  assert.equal(await verify('first'),false)
  assert.equal(await verify('second'),true)
  await page.evaluate(()=>{reply.form.dataset.conversationId='2'})
  await target()
  assert.equal(await verify('second'),false)
  await page.evaluate(()=>signflowTarget('clearSources'))
  assert.equal(await page.evaluate(()=>signflowTarget('source','second')),false)
})

test('a rich selection edits a single formatted run and preserves siblings, literal text and caret',async()=>{
  const capture=()=>page.evaluate(()=>{
    complex.innerHTML='<div>Hi <strong><i>Maya</i></strong>!</div><p>Friday</p>'
    complex.focus()
    const node=complex.querySelector('i').firstChild
    getSelection().setBaseAndExtent(node,0,node,4)
    return signflowTarget('target','take')
  })
  assert.deepEqual(await capture(),{kind:'div',replacing:4})
  assert.equal(await insert('<Kai>'),true)
  assert.equal(await insert('again'),false)
  assert.equal(await page.innerHTML('#complex'),'<div>Hi <strong><i>&lt;Kai&gt;</i></strong>!</div><p>Friday</p>')
  assert(await page.evaluate(()=>getSelection().isCollapsed&&getSelection().anchorNode===complex.querySelector('i').firstChild&&getSelection().anchorOffset===5))
  assert.deepEqual(await events(),[['beforeinput','complex','insertText','<Kai>'],['input','complex','insertText','<Kai>']])
  await capture()
  await page.evaluate(()=>{
    const otherRun=complex.querySelector('p').firstChild
    getSelection().setBaseAndExtent(otherRun,0,otherRun,4)
  })
  assert.equal(await insert(),false)
  assert.equal(await page.textContent('#complex'),'Hi Maya!Friday')
})

test('an empty editable paragraph accepts a caret with a BR placeholder',async()=>{
  assert.deepEqual(await page.evaluate(()=>{
    simple.innerHTML='<p><br></p>'
    simple.focus()
    getSelection().collapse(simple.firstChild,0)
    return signflowTarget('target','take')
  }),{kind:'div',replacing:0})
  assert.equal(await insert('One'),true)
  assert.equal(await page.innerHTML('#simple'),'<p>One</p>')
})

test('cross-run selections, nested fields and a change during beforeinput never write',async()=>{
  assert.equal(await page.evaluate(()=>{
    complex.focus()
    getSelection().setBaseAndExtent(complex.firstChild,1,complex.lastChild.firstChild,1)
    return signflowTarget('target','take')
  }),undefined)
  for(const child of ['<img>','<span contenteditable="false">name</span>','<b aria-label="Bcc">a</b>']){
    await page.evaluate(child=>{complex.innerHTML='abc '+child},child)
    assert.equal(await target('complex',0,3),undefined)
  }
  await page.evaluate(()=>{complex.innerHTML='abc <b>def</b>'})
  await target('complex',0,3)
  await page.evaluate(()=>complex.addEventListener('beforeinput',()=>{
    const node=complex.lastChild.firstChild
    getSelection().setBaseAndExtent(node,0,node,3)
  }))
  assert.equal(await insert(),false)
  assert.equal(await insert(),false)
  assert.equal(await page.innerHTML('#complex'),'abc <b>def</b>')
  assert.deepEqual(await events(),[['beforeinput','complex','insertText','Kai']])
})
