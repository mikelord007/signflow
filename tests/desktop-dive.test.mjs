import {test} from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {win32 as path} from 'node:path'
import dive from '../apps/desktop/dive.cjs'

const {plan,interpret,launch}=dive
const open=(destinations,browser='')=>({kind:'open',destinations,browser})
const search=(engine,query,browser='')=>({kind:'search',engine,query,browser})
const searchPlan=(engine,query)=>plan(search(engine,query),engine,query)
const env={
  ProgramFiles:'C:\\Program Files','ProgramFiles(x86)':'C:\\Program Files (x86)',
  LOCALAPPDATA:'C:\\Users\\Sample User\\AppData\\Local',SystemRoot:'C:\\Windows',
  PATH:'C:\\other programs'
}
const gmail='https://mail.google.com/mail/u/0/'
const chrome='Google/Chrome/Application/chrome.exe'

// All handoffs finish in memory. Neither the Windows CI nor Linux tests
// launch user programs or navigate to external sites.
function fixture(extra={}){
  const visits=[],processes=[]
  const options={env,isFile:()=>true,
    async openExternal(url){visits.push(url)},
    spawn(file,args,opts){
      const entry={file,args,opts,unref:false}
      processes.push(entry)
      const child=new EventEmitter()
      child.unref=()=>{entry.unref=true}
      queueMicrotask(()=>child.emit('spawn'))
      return child
    },...extra}
  return {visits,processes,options,async run(action){
    for(const step of action.steps)await launch(step,options)
  }}
}
test('Planner transport sends only the signed command and bounded context to the shared endpoint',async()=>{
  const context={site:'Gmail',browser:'Chrome'},controller=new AbortController()
  const origin='https://fixture.example'
  const answer=open(['Google Calendar'],'Chrome')
  const request=async(url,options)=>{
    assert.equal(url,origin+'/desktop/dive')
    assert.equal(options.method,'POST')
    assert.equal(options.redirect,'error')
    assert.equal(options.headers.Origin,'app://signflow')
    assert.match(options.headers['X-SignFlow-Client'],/^[a-f0-9-]{36}$/)
    assert.deepEqual(JSON.parse(options.body),{text:'Open Calendar there',mode:'command',context})
    controller.abort()
    assert(options.signal.aborted)
    return Response.json(answer)
  }
  assert.deepEqual(await interpret('Open Calendar there','command',context,controller.signal,request,origin),answer)
})

test('Offline, oversized, blocked and invalid planner responses fail closed without retries',async()=>{
  const call=(reply,origin='https://fixture.example')=>interpret('Open Gmail','command',undefined,
    new AbortController().signal,reply,origin)
  for(const [status,code] of [[403,'unconfigured'],[404,'unconfigured'],[503,'unconfigured'],[429,'limit'],[502,'unavailable']]){
    let count=0
    await assert.rejects(call(()=>{count++;return new Response('secret',{status})}),{code})
    assert.equal(count,1)
  }
  await assert.rejects(call(()=>{throw Error('offline')}),/offline/)
  await assert.rejects(call(()=>new Response('bad json')),SyntaxError)
  await assert.rejects(call(()=>new Response(' '.repeat(64001))),{code:'invalid'})
  await assert.rejects(call(()=>new Response('{}',{headers:{'content-length':'64001'}})),{code:'invalid'})
  await assert.rejects(call(()=>assert.fail('No request without shared endpoint'),''),{code:'unconfigured'})
})

test('Canonical model destination and browser yield a single shell-free handoff',async()=>{
  const f=fixture()
  const action=plan(open(['Gmail'],'Chrome'))
  assert.deepEqual(action,{steps:[{label:'Open Gmail in Chrome'}],review:false})
  await f.run(action)
  assert.deepEqual(f.visits,[])
  assert.equal(f.processes.length,1)
  const [{file,args,opts,unref}]=f.processes
  assert.equal(file,path.join(env.ProgramFiles,chrome))
  assert.deepEqual(args,[gmail])
  assert.equal(opts.shell,false)
  assert.equal(opts.cwd,path.dirname(file))
  assert.equal(opts.stdio,'ignore')
  assert(unref)
})

test('Only local fixed destinations are opened, including a blank draft without recipients',async()=>{
  const f=fixture()
  for(const site of ['Gmail','Gmail drafts','a blank Gmail draft','Outlook','Google Maps']){
    const action=plan(open([site]))
    assert(!action.review)
    await f.run(action)
  }
  assert.deepEqual(f.visits,[gmail,gmail+'#drafts',gmail+'?view=cm&fs=1','https://outlook.live.com/mail/0/','https://www.google.com/maps/'])
  assert.deepEqual(f.processes,[])
})

test('Flow Dive preserves the order of up to three explicit destinations',async()=>{
  const f=fixture()
  await f.run(plan(open(['Gmail','Google Calendar','Google Drive'],'Edge')))
  assert.deepEqual(f.processes.map(p=>p.args),[[gmail],['https://calendar.google.com/'],['https://drive.google.com/']])
  assert(f.processes.every(p=>p.file===path.join(env.ProgramFiles,'Microsoft/Edge/Application/msedge.exe')))
  const apps=fixture()
  await apps.run(plan(open(['Notepad','Calculator','File Explorer'])))
  assert.deepEqual(apps.processes.map(p=>p.file),['C:\\Windows\\System32\\notepad.exe','C:\\Windows\\System32\\calc.exe','C:\\Windows\\explorer.exe'])
  assert(apps.processes.every(p=>p.args.length===0))
})

test('Untrusted planner output cannot create partial, custom, ambiguous or executable destinations',()=>{
  for(const raw of [
    null,42,{},['Open Gmail'],'Open Gmail',{kind:'shell',command:'calc.exe'},{kind:'send'},
    open('Gmail'),open([]),open(['Gmail','Gmail']),open(['Gmail','Unknown']),open(['Gmail','Notepad'],'Edge'),
    open(['Gmail','YouTube','Outlook','Google Calendar']),open(['Gmail'],'Notepad'),open(['Gmail'],'Unknown'),
    open(['Gmail'],'Google Chrome'),open(['Gmail'],'Chrome --incognito'),open(['Gmail'],null),
    ...[null,{},'',' ','Chrome.exe','https://mail.google.com','Inbox','gmail','Gmail\n','__proto__','constructor',
      'javascript:alert(1)','Gmail && calc','C:\\Windows\\System32\\calc.exe'].map(name=>open([name]))
  ])assert.equal(plan(raw),null,JSON.stringify(raw))
})

test('Visual actions are bounded and isolated from the launcher. Click always requires review',async()=>{
  const drawing={kind:'draw',subject:'a house',strokes:[[[0,0],[600,400]]]}
  const action=plan(drawing)
  assert.deepEqual(action,{steps:[{label:'Draw a house'}],review:false})
  const [step]=action.steps
  assert.deepEqual(dive.visualFor(step),drawing)
  drawing.strokes[0][0][0]=999
  assert.equal(dive.visualFor(step).strokes[0][0][0],0)
  assert.equal(dive.visualFor({...step}),undefined)
  await assert.rejects(launch(step,fixture().options),{code:'invalid_step'})
  for(const [kind,style,control,label] of [['mark','circle','Exit','Point to Exit'],['click','arrow','Settings','Click Settings']]){
    const raw={kind,style,control}
    const action=plan(raw)
    assert.deepEqual(action,{steps:[{label}],review:kind==='click'})
    assert.deepEqual(dive.visualFor(action.steps[0]),raw)
    await assert.rejects(launch(action.steps[0],fixture().options),{code:'invalid_step'})
  }
  for(const strokes of [null,[],[[]],[[[1,1]]],[[[1,2],[0,-1]]],[[[0,401],[1,0]]],[[[0,1],[601,0]]],
    [[[0,0],[1.5,0]]],[[[0,0,0],[1,1]]],Array(121).fill([[0,0],[1,1]]),[Array(1601).fill([0,0])]])
    assert.equal(plan({...drawing,strokes}),null)
  for(const bad of [{kind:'mark',control:'Exit',style:'run'},{kind:'click',control:'a'.repeat(65),style:'circle'},
    {kind:'mark',style:'arrow',control:' \n'},{kind:'answer',message:'x'.repeat(141)}])assert.equal(plan(bad),null)
  assert.deepEqual(plan({kind:'answer',message:'  Try a different command. '}),{message:'Try a different command.'})
})

test('Only known navigation and help buttons can reach click review. Exit remains markable',()=>{
  const click=control=>({kind:'click',control,style:'circle'})
  for(const control of ['Help','SETTINGS','Preferences','Back','Forward','Next page','Previous page',
    'Zoom in','Zoom out','View','Menu','More options']){
    assert.deepEqual(plan(click(control)),{steps:[{label:'Click '+control}],review:true})
  }
  for(const control of ['Exit','Close','Delete','Submit','Send','Pay','Allow','Login','Open','Settings and Exit','Help!']){
    assert.equal(plan(click(control)),null)
    assert.deepEqual(plan({...click(control),kind:'mark'}),{steps:[{label:'Point to '+control}],review:false})
  }
  assert.equal(plan({...click('Settings'),browser:'Chrome'}),null)
})

test('A search requires review even with a specific browser',async()=>{
  const f=fixture()
  const searchAction=plan(search('youtube','beginner ASL','Edge'))
  assert.deepEqual(searchAction,{steps:[{label:'Search YouTube for “beginner ASL” in Edge'}],review:true})
  await f.run(searchAction)
  assert.deepEqual(f.visits,[])
  assert.deepEqual(f.processes[0].args,['https://www.youtube.com/results?search_query=beginner%20ASL'])
  await f.run(plan(search('bing','piano lessons')))
  assert.deepEqual(f.visits,['https://www.bing.com/search?q=piano%20lessons'])
  for(const raw of [open(['Gmail']),search('google','other'),search('youtube','hello'),search('google','hello','Edge')])
    assert.equal(plan(raw,'google','hello'),null)
})

test('Manual search treats even command-like text as one encoded query and rejects hidden overrides',async()=>{
  const query='Open Gmail & /?#=3 + 40% — café 東京'
  for(const [engine,prefix] of [['google','https://www.google.com/search?q='],['gmail',gmail+'#search/'],
    ['youtube','https://www.youtube.com/results?search_query='],['maps','https://www.google.com/maps/search/?api=1&query=']]){
    const action=searchPlan(engine,query)
    assert(action.review)
    assert(action.steps[0].label.includes(query))
    const f=fixture()
    await f.run(action)
    assert.deepEqual(f.visits,[prefix+encodeURIComponent(query)])
    assert.deepEqual(f.processes,[])
  }
  for(const engine of ['https://example.org/',null,'constructor','__proto__','notepad'])assert.equal(searchPlan(engine,'hello'),null)
  for(const query of [null,{},'','  ','\n','x'.repeat(201),'hello\rworld','\u2066test','\udfff','\u2028x']){
    assert.equal(searchPlan('google',query),null)
    assert.equal(plan(search('google',query)),null)
  }
})

test('Known Windows install paths support machine, per-user and WOW64 browsers without PATH probing',async()=>{
  for(const [app,root,suffix] of [
    ['Chrome',env.ProgramFiles,chrome],['Chrome',env.LOCALAPPDATA,chrome],
    ['Edge',env['ProgramFiles(x86)'],'Microsoft/Edge/Application/msedge.exe'],
    ['Comet',env.LOCALAPPDATA,'Perplexity/Comet/Application/comet.exe'],
    ['Firefox','D:\\Native','Mozilla Firefox/firefox.exe'],
    ['Brave',env.ProgramFiles,'BraveSoftware/Brave-Browser/Application/brave.exe']
  ]){
    const expected=path.join(root,suffix)
    const f=fixture({env:{...env,ProgramW6432:'D:\\Native'},isFile:file=>file===expected})
    await f.run(plan(open([app])))
    assert.equal(f.processes[0].file,expected)
    assert.deepEqual(f.processes[0].args,[])
    assert(!f.visits.length)
  }
  const absent=fixture({isFile:()=>false})
  await assert.rejects(absent.run(plan(open(['Gmail'],'Chrome'))),{code:'browser_missing',message:/Chrome/})
  await assert.rejects(absent.run(plan(open(['Calculator']))),{code:'app_missing',message:/Calculator/})
  assert(!absent.visits.length&&!absent.processes.length)
  const invalid=fixture({env:{ProgramFiles:'..\\tools',ProgramW6432:'C:\\Apps\\..\\other',LOCALAPPDATA:'\\\\server\\share',PATH:'C:\\data'}})
  await assert.rejects(invalid.run(plan(open(['Chrome']))),{code:'browser_missing'})
})

test('Forged launch data is rejected and system errors cannot disclose paths or queries',async()=>{
  const [step]=plan(open(['Gmail'])).steps
  assert(Object.isFrozen(step))
  for(const forged of [{...step},{url:'https://example.org'}, {program:'calc.exe'},null]){
    await assert.rejects(launch(forged,fixture().options),{code:'invalid_step'})
  }
  const privateError=Error('C:\\sensitive\\user + hidden query')
  for(const spawn of [()=>{throw privateError},()=>{
    const child=new EventEmitter()
    queueMicrotask(()=>child.emit('error',privateError))
    return child
  }]){
    const f=fixture({spawn})
    await assert.rejects(f.run(plan(open(['Gmail'],'Chrome'))),{code:'launch_failed',message:/^Couldn’t open Chrome\. Try again\.$/})
    assert.equal(f.visits.length,0)
  }
  await assert.rejects(fixture({openExternal:async()=>{throw privateError}}).run(searchPlan('google','hidden query')),
    {code:'launch_failed',message:/^Couldn’t open Google\. Try again\.$/})
})

test('Context for follow-ups contains only a canonical site or browser, never queries, apps or drawings',()=>{
  const remember=raw=>dive.contextFor(plan(raw).steps[0])
  assert.deepEqual(remember(open(['Gmail'],'Chrome')),{site:'Gmail',browser:'Chrome'})
  assert.deepEqual(remember(open(['Firefox'])),{site:'',browser:'Firefox'})
  assert.deepEqual(remember(open(['GitHub'])),{site:'GitHub',browser:''})
  for(const raw of [open(['Calculator']),search('google','private query','Chrome'),
    {kind:'mark',control:'Settings',style:'arrow'}])assert.equal(remember(raw),undefined)
  assert.equal(dive.contextFor({...plan(open(['Gmail'])).steps[0]}),undefined)
})
