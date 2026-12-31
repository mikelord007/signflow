import {test} from 'node:test'
import assert from 'node:assert/strict'
import {basename} from 'node:path'
import {source,permissions,launch,intersect,label} from '../apps/desktop/mac.cjs'
import {decode,displayGeometry} from '../apps/desktop/context-source.cjs'
import {shortcutName} from '../apps/desktop/guard.cjs'

test('Mac shortcuts enforce platform-specific modifiers',()=>{
  assert.equal(shortcutName('cmd + option + g',true),'Command+Option+G')
  assert.equal(shortcutName('Command+Shift+Space',true),'Command+Shift+Space')
  assert.equal(shortcutName('Double Caps Lock',true),'Double Caps Lock')
  for(const input of ['Ctrl+Shift+A','Command+C','Option+K','Cmd+Alt+Option+C','Cmd+Shift+Escape'])
    assert.equal(shortcutName(input,true),'')
  assert.equal(shortcutName('cmd+option+g',false),'')
  assert.equal(shortcutName('Ctrl+Shift+Space',false),'Ctrl+Shift+Space')
})

function settings(allowed,screen='granted'){
  const calls=[]
  return {calls,systemPreferences:{
    isTrustedAccessibilityClient(prompt){if(prompt)calls.push('prompt');return allowed},
    askForMediaAccess:async device=>calls.push(device),
    getMediaAccessStatus:device=>device==='screen'?screen:'denied'
  },shell:{openExternal:async url=>calls.push(url)}}
}
test('Status reads are silent. Prompts and settings links are explicitly scoped.',async()=>{
  const e=settings(false)
  assert.deepEqual(await permissions(undefined,e),{accessibility:false,screen:'granted',camera:'denied'})
  assert.deepEqual(e.calls,[])
  for(const action of ['accessibility','camera','open-camera','open-accessibility','open-screen'])
    await permissions(action,e)
  await assert.rejects(permissions('https://example.org',e))
  assert.deepEqual(e.calls,['prompt','camera',...['Camera','Accessibility','ScreenCapture'].map(
    pane=>'x-apple.systempreferences:com.apple.preference.security?Privacy_'+pane)])
})

test('Flow Dive launches fixed Mac bundles without invoking a shell',async()=>{
  const calls=[]
  function run(bin,args,options,done){assert.equal(options.shell,false);calls.push([bin,...args]);done()}
  await launch({name:'Notepad'},undefined,run)
  await launch({name:'Chrome',browser:true},'https://mail.google.com/mail/u/0/',run)
  await assert.rejects(launch({name:'Terminal'},undefined,run))
  await assert.rejects(launch({name:'Finder'},'https://example.invalid',run))
  assert.equal(label('Notepad'),'TextEdit')
  assert.deepEqual(calls,[['/usr/bin/open','-a','/System/Applications/TextEdit.app'],
    ['/usr/bin/open','-a','/Applications/Google Chrome.app','https://mail.google.com/mail/u/0/']])
})

const identity='11,24,492,'+'A'.repeat(64)
const line={text:'Thursday at 3 PM',x:10,y:25,width:70,height:12}
const meta={app:'Fixture',identity,windowID:11,rect:'0,0,200,160',blocked:[{x:0,y:80,width:40,height:30}]}
const args=['100','window','-','0,0,1,1','auto','-']
function fixture(t,outputs){
  const prev=process.resourcesPath
  process.resourcesPath='/test/Contents/Resources'
  t.after(()=>{if(prev)process.resourcesPath=prev;else delete process.resourcesPath})
  const calls=[]
  const run=(file,argv,opts,done)=>{
    calls.push([basename(file),...argv])
    assert.equal(opts.shell,false)
    const out=outputs.shift()
    done(!out,JSON.stringify(out))
  }
  return {calls,run}
}

test('No source permission, AX failure, or selected text refusal can broaden access',async t=>{
  const {run,calls}=fixture(t,[])
  assert.equal(await source(args,null,run,settings(false)),null)
  assert.equal(await source(args,AbortSignal.abort(),run,settings(true)),null)
  assert.equal(calls.length,0)
  assert.equal(await source(args,null,run,settings(true)),null)
  assert.equal(await source(['100','selection',...args.slice(2)],null,run,settings(true)),null)
  assert.equal(calls.length,2)
  assert(calls.every(([file])=>file==='SignFlowAX'))
})
test('Empty window fallback requires the original AX identity and masks. Layout changes discard OCR.',async t=>{
  const initial={...meta,method:'ax',lines:[]}
  const {run,calls}=fixture(t,[initial,meta,{lines:[line]},{...meta,blocked:[]}])
  assert.equal(await source(args,null,run,settings(true)),null)
  assert.deepEqual(calls[1],['SignFlowAX','100','--bounds',identity])
  assert.deepEqual(calls[2],['SignFlowVision',meta.rect,'11',JSON.stringify(meta.blocked)])
  assert.deepEqual(calls[3],calls[1])
})
test('Retina uses points. Display OCR intersects the crop with each verified window.',async t=>{
  const screen={getAllDisplays:()=>[{id:12,scaleFactor:2,bounds:{x:-100,y:0,width:200,height:160}}]}
  const {rect}=displayGeometry(screen,12,true)
  assert.equal(rect,'-100,0,200,160')
  assert.equal(intersect(rect,'0,0,0.1,1',meta.rect),undefined)
  const {run,calls}=fixture(t,[[meta],{lines:[line]},[meta]])
  const raw=await source(['100','display',rect,'0.5,0,0.5,0.5','auto','-'],null,run,settings(true))
  assert.equal(calls[1][1],'0,0,100,80')
  assert.equal(decode(raw,'Display 1').quote,line.text)
})
