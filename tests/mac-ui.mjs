// Run after npm run build. Use the shipping renderer with an isolated macOS bridge.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {chromium} from 'playwright'

const origin='https://mac-ui.invalid'
const code=readFileSync('dist/desktop/app.js')
const css=readFileSync('dist/desktop/style.css','utf8')
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||chromium.executablePath()})
try{
  const page=await browser.newPage({viewport:{width:348,height:540},deviceScaleFactor:2,reducedMotion:'reduce',serviceWorkers:'block'})
  page.setDefaultTimeout(10000)
  const errors=[]
  page.on('pageerror',err=>errors.push(err.message))
  await page.route('**/*',route=>{
    const url=route.request().url()
    if(new URL(url).pathname==='/')return route.fulfill({contentType:'text/html',body:
      '<meta charset="utf-8"><style>'+css+'</style><div id="root"></div><script src="/app.js"></script>'})
    if(url===origin+'/app.js')return route.fulfill({contentType:'text/javascript',body:code})
    if(url===origin+'/inter.woff2')return route.fulfill({path:'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'})
    errors.push(url)
    return route.abort()
  })
  await page.addInitScript(()=>{
    const calls=window.calls=[]
    navigator.mediaDevices.enumerateDevices=async()=>[{kind:'videoinput',deviceId:'fixture',label:'Test camera'}]
    navigator.mediaDevices.getUserMedia=async({audio,video})=>{
      calls.push(['camera',audio,video.deviceId?.exact])
      throw new DOMException('fixture denial','NotAllowedError')
    }
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async s=>calls.push(['copy',s])}})
    window.fetch=async url=>{
      if(url==='app://signflow/api/local/status')return Response.json({remaining:null,expires:Date.now()+60000})
      calls.push(url)
      throw Error()
    }
    const name=location.search.includes('windows')?'Windows':'macOS'
    if(location.hash==='#mascot'){
      window.mascot={ready:async()=>({state:'idle',text:'',side:'left'}),onUpdate:()=>()=>{},close:()=>calls.push('close')}
      return
    }
    if(['#bar','#compact'].includes(location.hash)){
      const listen=()=>()=>{}
      window.quickBar={name,localLive:true,onCancel:listen,onDestination:listen,onRepeat:listen,
        ready:async()=>location.hash==='#compact'?new Promise(()=>{}):({autoStart:true,dive:'command',typed:true}),resize:async()=>{},sounds:async()=>false,
        divePlan:async()=>({id:'check',review:true,labels:['Click Settings'],click:true,confirmKey:true}),
        diveRun:async()=>calls.push('unexpected click')}
      return
    }
    const access=window.access={camera:'not-determined',accessibility:false,screen:'denied'}
    let shortcut='Double Caps Lock',setting={scope:'off'}
    const flag=()=>{let saved=true;return async v=>saved=v??saved}
    const defaults=name==='macOS'?{dive:'Ctrl+Option+Space',recover:'Command+Option+Z',confirm:'Ctrl+Option+Enter'}:
      {dive:'Ctrl+Alt+Space',recover:'Alt+Shift+Z',confirm:'Ctrl+Alt+Enter'}
    const bindings={...defaults}
    const live=location.hash!=='#practice'
    window.platform={name,version:'fixture',localLive:live,liveSetup:async()=>live?'shared':'practice',
      draftFocus:async active=>{window.draftFocused=active},
      onDraft:handler=>{
        if(window.draftEvent)throw Error('Two active destinations')
        window.draftEvent=handler
        return ()=>{delete window.draftEvent}
      },
      startDraft:async()=>window.draftFocused&&window.draftEvent({id:2,phase:'start'}),
      mySigns:async request=>{
        if(request.op!=='list')calls.push('unexpected change to personal signs')
        return {enabled:true,locked:false,skipped:0,signs:[]}
      },
      macPermissions:async action=>{
        if(window.fail)throw Error('private fixture error')
        if(action)calls.push(action)
        if(action==='camera')access.camera='denied'
        return {...access}
      },
      currentShortcut:async()=>shortcut,shortcut:async keys=>{shortcut=keys;return true},
      actionKeys:async()=>({...bindings}),setActionKey:async(id,value)=>{
        if(value===shortcut||Object.values(bindings).includes(value))return false
        bindings[id]=value??defaults[id]
        return {...bindings}
      },
      recordShortcut:callback=>{window.record=callback;return ()=>{delete window.record}},
      novaFollowUps:flag(),autoSign:flag(),diveMascot:flag(),preview:flag(),autoFrame:flag(),sounds:flag(),
      signingModel:async()=>'iris.5.view',dismissSeconds:async()=>5,
      diveKey:async()=>true,diveStart:async mode=>{calls.push(['dive',mode]);return true},
      context:async value=>{
        if(value)setting=value==='clear'?{scope:'off'}:value
        return {setting,once:!!setting.once,base:'off',pins:[],displays:[{id:1,label:'Built-in display'}]}
      },
      onTarget:fn=>{window.aim=fn;return ()=>{delete window.aim}},
      target:async()=>'TextEdit - text field',reset:()=>{},insert:async s=>{calls.push(['insert',s]);return true}
    }
    if(name==='Windows')delete window.platform.macPermissions
  })
  const button=name=>page.getByRole('button',{name,exact:true})
  const click=name=>button(name).click()
  const dialog=page.getByRole('dialog')
  const calls=()=>page.evaluate(()=>window.calls)
  // The bridge acknowledges the history change before React paints it.
  // Wait for both the text and the unlocked field, then verify the caret.
  async function expectDraft(field,value){
    await page.waitForFunction(({el,value})=>!el.readOnly&&el.value===value,
      {el:await field.elementHandle(),value})
    assert.equal(await field.inputValue(),value)
  }
  const fit=async()=>{
    await page.evaluate(()=>document.fonts.ready)
    assert(await dialog.evaluate(el=>[el,...el.querySelectorAll('.tourBody,.tourFoot')].every(e=>
      e.scrollWidth<=e.clientWidth+1&&e.getBoundingClientRect().bottom<=innerHeight+1)))
  }
  const desktopOnly=async()=>{
    assert.equal(await page.locator('input[type=password]').count(),0)
    assert.doesNotMatch(await page.locator('body').innerText(),/Ctrl|Alt \+|Windows|API key|private fixture error/)
  }
  await page.goto(origin)
  assert.equal(await page.evaluate(()=>devicePixelRatio),2)
  await fit()
  await page.locator('.sfDesktop').waitFor({state:'attached'})
  await dialog.getByText('Sign in ASL.',{exact:true}).waitFor()
  const preview=dialog.locator('#macPreview')
  assert.match(await preview.innerText(),/tested SignFlow extensively on Windows.*work in progress.*bugs/s)
  assert.equal(await dialog.getAttribute('aria-describedby'),'macPreview')
  assert(await preview.evaluate(el=>el.getBoundingClientRect().bottom<=el.closest('.tourBody').getBoundingClientRect().bottom))
  await click('Let’s start')
  await dialog.getByText('Meet Nova').waitFor()
  assert.equal(await preview.count(),0)
  assert.equal(await dialog.getAttribute('aria-describedby'),null)
  await dialog.getByText('Control + Option + Space').waitFor()
  await desktopOnly()
  await fit()
  await click('Continue')
  await dialog.getByText('Step 2 of 5').waitFor()
  await dialog.getByRole('heading',{name:'My Signs'}).waitFor()
  await dialog.getByText(/Training stays on this device/).waitFor()
  await desktopOnly()
  await fit()
  await click('Continue')
  await page.getByText('Set up your Mac.').waitFor()
  await button('Allow camera').waitFor()
  assert(await page.locator('#tourTitle').evaluate(el=>document.activeElement===el))
  await fit()
  assert.deepEqual(await calls(),[])
  await button('Allow camera').press('Enter')
  await button('Open Camera settings').waitFor()
  await click('Open Camera settings')
  await click('Allow Accessibility')
  await click('Open Accessibility settings')
  await click('Open Screen Recording settings')
  const actions=['camera','open-camera','accessibility','open-accessibility','open-screen']
  assert.deepEqual(await calls(),actions)
  await page.evaluate(()=>{
    Object.assign(access,{camera:'granted',accessibility:true,screen:'granted'})
    window.dispatchEvent(new Event('focus'))
  })
  await page.waitForFunction(()=>[...document.querySelectorAll('.macAccess [role=status]')].filter(el=>el.textContent==='Allowed').length===3)
  await click('Continue')
  await click('Skip step')
  const practice=dialog.getByLabel('Practice reply')
  await practice.fill('Hi Maya.')
  await practice.evaluate(el=>el.setSelectionRange(3,7))
  assert(await page.evaluate(()=>window.draftFocused&&draftEvent({id:1,phase:'start'})))
  await dialog.getByText(/Flowbar open/).waitFor()
  assert(!await practice.isEditable())
  assert(await page.evaluate(()=>draftEvent({id:1,phase:'insert',text:'Ada'})))
  assert(!await page.evaluate(()=>draftEvent({id:1,phase:'insert',text:'Duplicate'})))
  await page.evaluate(()=>draftEvent({id:1,phase:'end'}))
  await expectDraft(practice,'Hi Ada.')
  await desktopOnly()
  await click('Continue')
  await dialog.getByText('Caps Lock',{exact:true}).waitFor()
  await click('Open editor')
  assert.deepEqual(await calls(),actions)
  const draft=page.getByLabel('Your draft',{exact:true})
  assert.equal(await draft.inputValue(),'','Practice should leave the main draft alone')
  const granted=await page.evaluate(()=>window.access)
  await page.reload()
  await page.evaluate(saved=>Object.assign(window.access,saved),granted)
  await page.locator('.sfDesktop .winDraft').first().waitFor()
  assert.equal(await dialog.count(),0,'Returning users should see the editor')
  for(const [width,height] of [[320,568],[348,440],[464,780],[900,860],[1426,870],[1920,1080]]){
    await page.setViewportSize({width,height})
    await page.evaluate(()=>document.fonts.ready)
    assert.deepEqual(await page.locator('.panelHeader .tabs button').allTextContents(),['Dictation','Flow Dive','My Signs'])
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),
      'Editor overflowed at '+width+' px and 2x device scale')
  }
  await page.setViewportSize({width:348,height:540})
  await click('Settings & privacy')
  await dialog.getByText('macOS permissions').waitFor()
  await fit()
  await desktopOnly()
  const tab=name=>dialog.getByRole('tab',{name,exact:true})
  await dialog.getByLabel('Editor camera').selectOption('fixture')
  await page.evaluate(()=>{window.fail=true})
  await click('Check permissions again')
  await dialog.getByRole('alert').waitFor()
  await desktopOnly()
  await page.evaluate(()=>{window.fail=false})
  await click('Check permissions again')
  await button('Open Camera settings').waitFor()
  await tab('Flow Dive').click()
  const mascot=dialog.getByRole('checkbox',{name:'Show Nova on the desktop'})
  await mascot.uncheck()
  assert.equal(await page.evaluate(()=>platform.diveMascot()),false)
  const follow=dialog.getByRole('checkbox',{name:'Keep signing while Nova works'})
  await follow.uncheck()
  assert.equal(await page.evaluate(()=>platform.novaFollowUps()),false)
  await tab('Privacy').click()
  await dialog.getByText(/Command\+V/).waitFor()
  const scope=page.getByLabel('Shortcut source')
  assert.deepEqual(await scope.locator('option').allTextContents(),['Off','Selected text','Active window','Display','Saved pins'])
  await scope.selectOption('display')
  await page.getByLabel('Prefer local OCR').check()
  assert.equal((await page.evaluate(()=>platform.context())).setting.ocr,true)
  await tab('Writing').click()
  await dialog.getByLabel('New spelling').fill('Eloise')
  await click('Save spelling')
  await button('Edit Eloise').waitFor()
  await tab('Camera').click()
  await tab('Camera').press('ArrowRight')
  assert(await tab('Shortcuts').evaluate(el=>document.activeElement===el))
  assert.match(await dialog.innerText(),/Command \+ Option \+ Z/)
  await desktopOnly()
  for(const [id,label,letter] of [['dive','Start or finish Flow Dive','g'],['recover','Insert a pending draft','p'],['confirm','Confirm a Nova action','y']]){
    const before=await page.evaluate(id=>platform.actionKeys().then(keys=>keys[id]),id)
    await click('Change shortcut for '+label)
    const keys=dialog.getByLabel(label+' shortcut')
    await keys.waitFor()
    await page.waitForFunction(()=>!!window.record)
    await page.evaluate(()=>window.record('Ctrl+Option+Space'))
    await click('Save')
    await dialog.getByText('Unavailable. Try another shortcut.').waitFor()
    await keys.press('Control+Alt+'+letter)
    assert.equal(await keys.inputValue(),'Ctrl+Option+'+letter.toUpperCase())
    await click('Save')
    await dialog.getByText('Control + Option + '+letter.toUpperCase()).waitFor()
    await click('Change shortcut for '+label)
    await click('Restore default')
    await button('Change shortcut for '+label).waitFor()
    assert.equal(await page.evaluate(id=>platform.actionKeys().then(keys=>keys[id]),id),before)
  }
  await click('Change shortcut')
  await dialog.getByLabel('Global shortcut').press('Meta+Alt+k')
  assert.equal(await dialog.getByLabel('Global shortcut').inputValue(),'Command+Option+K')
  await dialog.getByLabel('Global shortcut').press('Escape')
  assert.equal(await page.evaluate(()=>platform.currentShortcut()),'Double Caps Lock')
  await click('Change shortcut')
  await dialog.getByLabel('Global shortcut').fill('Command+Option+K')
  await click('Save')
  await dialog.getByText('Saved.').waitFor()
  await click('Close settings')
  const start=page.getByRole('button',{name:/^Start Flowbar/})
  await start.getByText('Command + Option + K').waitFor()
  await button('Preview camera').press('Enter')
  await page.locator('.winDraft').getByText(/System Settings.*Privacy & Security.*Camera/).waitFor()
  await desktopOnly()
  assert.deepEqual(await calls(),[['camera',false,'fixture']])
  await draft.fill('Keep me while exploring Flow Dive.')
  await click('My Signs')
  await button('Add a sign').waitFor()
  await click('How it works')
  await page.getByRole('heading',{name:'How My Signs works'}).waitFor()
  await click('Close help')
  await desktopOnly()
  await fit()
  await click('Add a sign')
  await dialog.getByLabel('Text to type').fill('Avery')
  await page.keyboard.press('Escape')
  await button('Add a sign').waitFor()
  await click('Dictation')
  assert.equal(await draft.inputValue(),'Keep me while exploring Flow Dive.')
  assert.deepEqual(await calls(),[['camera',false,'fixture']],'opening My Signs must not start a camera or change the library')
  await click('Flow Dive')
  const dive=page.getByRole('region',{name:'Ask Nova'})
  await dive.getByText('Control + Option + Space').waitFor()
  await dive.getByText(/share your active display/).waitFor()
  await click('Examples')
  await dive.getByText(/Open TextEdit/).waitFor()
  await click('Close examples')
  await dive.getByRole('button',{name:/^Sign a request/}).click()
  assert(!await draft.isVisible())
  await click('Dictation')
  assert.equal(await draft.inputValue(),'Keep me while exploring Flow Dive.')
  const text='Hello, Mac.'
  await draft.fill('Hello, Maya.')
  await draft.evaluate(el=>el.setSelectionRange(7,11))
  await start.click()
  await click('Continue')
  await page.getByText(/Flowbar open/).waitFor()
  assert(!await page.evaluate(()=>draftEvent({id:1,phase:'insert',text:'Stale'})))
  assert(await page.evaluate(()=>draftEvent({id:2,phase:'insert',text:'Mac'})))
  assert(!await page.evaluate(()=>draftEvent({id:2,phase:'insert',text:'Duplicate'})))
  await page.evaluate(()=>draftEvent({id:2,phase:'end'}))
  await expectDraft(draft,text)
  assert.equal(await draft.evaluate(el=>el.selectionStart),10)
  await draft.press('Meta+z')
  await expectDraft(draft,'Hello, Maya.')
  await draft.press('Meta+Shift+z')
  await expectDraft(draft,text)
  await click('Copy draft')
  assert.equal(await button('Support form').count(),0)
  await desktopOnly()
  assert.deepEqual(await calls(),[['camera',false,'fixture'],['dive','command'],['copy',text]])
  await page.goto(origin+'/#practice')
  await page.reload()
  await button('Use an example').waitFor()
  assert.equal(await start.count(),0)
  assert.equal(await button('Start signing').count(),0)
  await desktopOnly()
  assert.deepEqual(await calls(),[])
  await page.goto(origin+'/#bar')
  await page.reload()
  await page.getByLabel('Flow Dive instruction').fill('Click Settings')
  await click('Send')
  await page.getByText(/Control \+ Option \+ Enter/).waitFor()
  await desktopOnly()
  assert.deepEqual(await calls(),[])
  // Render both preload contracts in one engine at identical screen sizes.
  // Exclude OS chrome, the permissions tour, and platform-specific shortcuts.
  for(const [name,hash,width,height,selector,setup] of [
    ['editor','',464,780,'.winDraft'],
    ['wide','',1426,870,'.winDraft'],
    ['enroll','',900,750,'.winDraft',async()=>{await click('My Signs');await click('Add a sign')}],
    ['welcome','',900,750,'.winDraft',()=>click('Quick tour')],
    ['my-signs','',760,720,'.winDraft',async()=>{
      await click('My Signs')
      await button('Add a sign').waitFor()
    }],
    ...['Writing','Flow Dive','Display & sound'].map(label=>['settings-'+label.split(' ')[0],'',760,720,'.winDraft',async()=>{
      await click('Settings & privacy')
      await tab(label).click()
    }]),
    ['compact','#compact',166,46,'.quickBar'],
    ['command bar','#bar',400,300,'.diveReview textarea'],
    ['mascot','#mascot',56,56,'.mascotOrb']
  ]){
    await page.setViewportSize({width,height})
    const welcomeText=[]
    const render=async os=>{
      await page.goto(origin+'/?'+os+hash)
      await page.locator(selector).waitFor({state:'attached'})
      if(!hash&&await page.locator('.tourExit').isVisible())await page.locator('.tourExit').click()
      await page.locator(selector).waitFor()
      if(!hash){
        await start.locator('kbd').filter({hasText:'Caps Lock'}).waitFor()
        await start.waitFor()
        if(setup)await setup()
        if(name==='welcome'){
          await button('Skip tour').waitFor()
          await button('Let’s start').waitFor()
          assert.equal(await preview.count(),os==='mac'?1:0)
          if(os==='windows')assert.doesNotMatch(await dialog.innerText(),/Mac preview|work in progress/)
          welcomeText.push(await dialog.evaluate(el=>{
            const shared=el.cloneNode(true)
            shared.querySelector('#macPreview')?.remove()
            return shared.textContent.replace(/\s+/g,' ').trim()
          }))
          await fit()
        }
      }
      await page.evaluate(async()=>{
        await document.fonts.ready
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
      })
      await page.mouse.move(0,0)
      return page.screenshot({path:'.work/parity-'+name+'-'+os+'.png',animations:'disabled',caret:'hide'})
    }
    const windows=await render('windows')
    const mac=await render('mac')
    if(name==='welcome'){
      // The Mac preview notice is intentional. Keep the actual screenshots
      // and check that both variants still offer the same tour controls.
      assert.equal(welcomeText.length,2)
      assert.equal(welcomeText[0],welcomeText[1])
      assert(!windows.equals(mac))
      continue
    }
    // Chromium can round a handful of edge pixels differently after reload.
    // Bound both the number of pixels and the largest channel difference.
    const {changed,peak}=await page.evaluate(async encoded=>{
      const [a,b]=await Promise.all(encoded.map(async value=>{
        const image=await createImageBitmap(new Blob([Uint8Array.from(atob(value),c=>c.charCodeAt(0))],{type:'image/png'}))
        const ctx=new OffscreenCanvas(image.width,image.height).getContext('2d')
        ctx.drawImage(image,0,0)
        return ctx.getImageData(0,0,image.width,image.height).data
      }))
      if(a.length!==b.length)throw Error('Screenshot dimensions changed')
      let changed=0,peak=0
      for(let i=0;i<a.length;i+=4){
        const d=Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),
          Math.abs(a[i+2]-b[i+2]),Math.abs(a[i+3]-b[i+3]))
        if(d)changed++
        peak=Math.max(d,peak)
      }
      return {changed,peak}
    },[windows.toString('base64'),mac.toString('base64')])
    assert(changed<=100&&peak<=16,name+' differed by '+changed+' pixels, largest channel delta '+peak)
    console.log('Windows and Mac '+name+': '+changed+' differing pixels, largest delta '+peak)
  }
  await click('Close Nova')
  assert.deepEqual(await calls(),['close'])
  assert.deepEqual(errors,[])
  console.log('macOS renderer permissions, onboarding, shortcut settings, context, editor and Flow Dive passed with a mocked bridge.')
}finally{await browser.close()}
