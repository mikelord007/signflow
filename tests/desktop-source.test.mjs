import test from 'node:test'
import assert from 'node:assert/strict'
import {captureSource,displayGeometry} from '../apps/desktop/context-source.cjs'
import {createContext} from '../apps/desktop/screen-context.cjs'
import {resolveContext} from '../packages/core/resolver.ts'

const lines=[
  {text:'Friday at 11 AM',x:-1670,y:-50,width:232,height:31},
  {text:'Tuesday at 2 PM',x:-1670,y:15,width:248,height:30}
]
const fixture={identity:'1283,481,51431322323232323,'+'B'.repeat(64),app:'msedge',method:'uia',lines}

test('source capture maps a second display at 150% via native coordinates and rejects stale display IDs',()=>{
  const screen={
    getAllDisplays:()=>[{id:0},{id:31,bounds:{x:-1600,y:-200,width:1600,height:900},scaleFactor:1.5}],
    dipToScreenPoint:point=>{
      assert.deepEqual(point,{x:-800,y:250})
      return {x:-1200,y:375}
    }
  }
  assert.deepEqual(displayGeometry(screen,31),{label:'Display 2',rect:'-1200,375,2400,1350'})
  for(const id of [-1,32,undefined,'31'])assert.equal(displayGeometry(screen,id),null)
})

test('off, pins, invalid crops and cancellation never launch a helper or fall back to another scope',async()=>{
  let runs=0
  const run=(_exe,_args,_options,done)=>{runs++;done(null,JSON.stringify(fixture))}
  for(const options of [{scope:'off'},{scope:'pins'},{scope:'selection',ocr:true},
    {scope:'selection',crop:{x:0,y:0,width:.5,height:.5}},
    ...[0,-1,1,NaN,Infinity].map(width=>({scope:'window',crop:{x:.01,y:0,width,height:1}}))])
    assert.equal(await captureSource(options,undefined,undefined,run),null)
  assert.equal(await captureSource({scope:'window'},AbortSignal.abort(),undefined,run),null)
  assert.equal(await captureSource({scope:'window'},undefined,{identity:'invalid'},run),null)
  assert.equal(runs,0)
})

test('bounded helper returns exact lines, sends only geometry and identity on recheck and ignores a late reply',async()=>{
  const config={scope:'window',crop:{x:.1,y:.2,width:.6,height:.4}}
  const task=new AbortController()
  const calls=[]
  const run=(result,error=null,cancel=false)=>(exe,args,options,done)=>{
    calls.push({exe,args,options})
    if(cancel)task.abort()
    done(error,JSON.stringify(result))
  }
  const read=(data,previous,error,cancel)=>captureSource(config,task.signal,previous,run(data,error,cancel))
  const original=await read(fixture)
  assert.deepEqual(original.lines,lines)
  assert.equal(original.source,fixture.app)
  assert.equal(original.quote,'Friday at 11 AM\nTuesday at 2 PM')
  assert.match(calls[0].exe,/SignFlowSource\.exe$/)
  assert.deepEqual(calls[0].args,[String(process.pid),'window','-','0.1,0.2,0.6,0.4','auto','-'])
  const {options}=calls[0]
  assert.equal(options.shell,false)
  assert.equal(options.signal,task.signal)
  assert(options.timeout>0&&options.timeout<=10000&&options.maxBuffer<=256*1024)
  const changed=await read({...fixture,method:'ocr',lines:lines.slice(1)},original)
  assert.deepEqual(calls[1].args,[...calls[0].args.slice(0,5),fixture.identity])
  assert.notEqual(changed.id,original.id)
  assert.equal(changed.quote,'Tuesday at 2 PM')
  assert.equal(changed.method,'ocr')
  assert.equal(await read({...fixture,identity:fixture.identity.replaceAll('B','A')},original),null)
  assert.equal(await read(fixture,original,new Error('access denied')),null)
  assert.equal(await read(fixture,original,null,true),null)
  assert.equal(calls.length,5)
})

test('empty, malformed or excessive OCR and inaccessible selections require manual input',async()=>{
  for(const overrides of [{lines:[]},{lines:Array(161).fill(lines[0])},{identity:'unchanged?'},
    {method:'screen'},{lines:[{...lines[0],width:0}]},{lines:[{...lines[0],text:'\u202ethursday'}]},
    {lines:Array(5).fill({...lines[0],text:'x'.repeat(4096)})}]){
    const run=(_exe,_args,_options,done)=>done(null,JSON.stringify({...fixture,...overrides}))
    assert.equal(await captureSource({scope:'selection'},undefined,undefined,run),null)
  }
})

test('window context only reads at invocation and Finish, preserving both revisions and hiding native identity',async()=>{
  const calls=[]
  const context=createContext({displays:()=>[{id:31}],read:async(settings,signal,previous)=>{
    calls.push({settings,signal,previous})
    return {...fixture,quote:previous?'New options':'Original options',id:previous?'b':'a'}
  }})
  const take=async()=>{
    const item={}
    context.begin(item)
    context.finish(item)
    context.finish(item)
    return context.inspect(item)
  }
  assert.equal(await take(),undefined)
  context.configure({scope:'pins'})
  context.pin(context.panel,{quote:'Saved line'})
  assert.deepEqual((await take()).pins,[{quote:'Saved line',source:'Pin 1'}])
  assert.throws(()=>context.configure({scope:'display',display:91}))
  context.configure({scope:'window',once:true})
  assert.equal(calls.length,0)
  const preview=await take()
  assert.equal(calls.length,2)
  assert.equal(calls[1].previous.identity,fixture.identity)
  assert.equal(preview.original.quote,'Original options')
  assert.equal(preview.changed.quote,'New options')
  assert(!JSON.stringify(preview).includes(fixture.identity))
  assert.equal((await take()).scope,'pins')
  assert.equal(calls.length,2)
  context.configure({scope:'selection',once:true})
  assert.equal((await take()).scope,'selection')
  assert.equal(calls.length,3)
  assert.deepEqual(context.configure('clear').pins,[])
  assert.equal(await take(),undefined)
})

test('ambiguous OCR cannot be silently corrected by a model using an invented time',async()=>{
  const raw='Wednesday at l1 AM'
  const run=(_exe,_args,_options,done)=>done(null,JSON.stringify({...fixture,method:'ocr',lines:[lines[0],{...lines[1],text:raw}]}))
  const snapshot=await captureSource({scope:'window',ocr:true},undefined,undefined,run)
  assert.equal(snapshot.method,'ocr')
  const text='The second one works for me.'
  let sent
  const result=await resolveContext({text,takeId:'take',revision:1,enabled:true,consent:true,
    signal:new AbortController().signal,evidence:[{...snapshot,lock:snapshot.quote,start:0,order:1}],
    request:async input=>{
      sent=input
      return {decision:'resolved',intent:'refer',fragments:[{replace:'The second one',ids:['q2']}],
        candidates:[{source:'s1',id:'q1',quote:lines[0].text,occurrence:0},
          {source:'s1',id:'q2',quote:'Wednesday at 11 AM',occurrence:0}]}
    }})
  assert.equal(sent.sources[0].quote,lines[0].text+'\n'+raw)
  assert(!JSON.stringify(sent).includes(snapshot.identity))
  assert.notEqual(result.decision,'resolved')
  assert.equal(result.draft.text,text)
  assert.deepEqual(result.draft.spans,[])
})
