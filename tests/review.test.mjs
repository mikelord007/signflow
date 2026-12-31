import test from 'node:test'
import assert from 'node:assert/strict'
import {
  Provisional, disagreement, decide, resolved, addThought, omissions, measure
} from '../packages/core/review.ts'
import {ReplayStore} from '../packages/media/replay.ts'
import {History,direct} from '../packages/core/draft.ts'

test('review checks condition scope, commitments and factual changes',()=>{
  for(const [earlier,final] of [
    ['I can’t do Tuesday','I can do Tuesday'],
    ['Tuesday, not Thursday','Thursday, not Tuesday'],
    ['Do not call. Email me.','Do not email. Call me.'],
    ['I might join','I’ll join'],
    ['The screen cost $123.45.','The screen cost $132.45.'],
    ['Meet at 3:30 PM.','Meet at 3:30 AM.'],
    ['Please send it tomorrow.','Please send it today.'],
    ['I will need three tickets.','I will need two tickets.']
  ])assert.ok(disagreement(earlier,final),earlier)
})

test('streaming prefixes, punctuation and equivalent number formatting stay quiet',()=>{
  for(const [earlier,final] of [
    ['Three PM','3 pm'],['3','3 PM'],['3 p.m.','3:00 PM'],['Twenty-one','21'],
    ['It costs $1,500.00.','It costs $1500.'],['Five dollars',' $5'],
    ['I cannot do Tuesday.','I can’t do Tuesday!'],
    ['I will join','I’ll join.'],['I can go','I can go at 3 PM.'],
    ['The dog ate my homework','I might be late tomorrow']
  ])assert.equal(disagreement(earlier,final),false,earlier)
})

const early='I can’t do Tuesday. I might join. Email me.'
const final='I can do Tuesday. I’ll join. Email me.'
function capture(){
  const capture=new Provisional()
  capture.delta(early,'a',.2)
  capture.delta(early,'a',.55)
  capture.delta(final,'a',.8)
  return capture
}

test('only stable phrases of the same take and item can hold a final reading',()=>{
  const live=capture()
  const rows=live.finish('take-a',final,'a',.9)
  assert.deepEqual(rows.map(p=>p.earlier),['I can’t do Tuesday.','I might join.',undefined])
  assert.equal(resolved(rows),undefined)
  assert.equal(resolved(capture().finish('take-b',final,'another-item',.9)),final)
  assert.equal(resolved(new Provisional().finish('batch',final,'a',1)),final)
  const unstable=new Provisional()
  unstable.delta(early,'a',.1)
  assert.equal(resolved(unstable.finish('take-c',final,'a',.2)),final)
  assert.deepEqual(live.finish('take-a','stale','a',1),[])
  const canceled=capture()
  canceled.cancel()
  canceled.delta(early,'a',1)
  assert.deepEqual(canceled.finish('take-d',final,'a',2),[])
})

test('phrase decisions preserve unrelated approvals, reject stale edits and associate a replacement take',()=>{
  const original=capture().finish('take',final,'a',1)
  let rows=decide(original,original[0],'earlier')
  assert.equal(resolved(rows),undefined)
  rows=decide(rows,rows[1],'final')
  assert.equal(resolved(rows),'I can’t do Tuesday. I’ll join. Email me.')
  const saved=rows[0]
  rows=decide(rows,rows[1],'signed','I may arrive late.',{take:'replacement'})
  assert.equal(rows[1].source.take,'replacement')
  assert.equal(decide(rows,rows[1],'final')[1].source.take,'take')
  assert.equal(rows[0],saved)
  assert.equal(decide(rows,original[1],'edit','Wrong late edit.'),rows)
  rows=decide(rows,rows[2],'exclude')
  assert.equal(resolved(rows),'I can’t do Tuesday. I may arrive late.')
  assert.equal(original[1].final,'I’ll join.')
  assert.equal(decide(rows,rows[1],'signed',' '),rows)
})

test('missing thoughts can be inserted anywhere, with existing undo preserving exact surrounding text',()=>{
  const text='It arrived yesterday. Please replace it.'
  const h=new History()
  h.reset(direct(text))
  for(const [before,expected] of [
    [0,'It cracked. It arrived yesterday. Please replace it.'],
    [1,'It arrived yesterday. It cracked. Please replace it.'],
    [2,'It arrived yesterday. Please replace it. It cracked.']
  ]){
    h.push(direct(addThought(text,before,'It cracked.')))
    assert.equal(h.current.text,expected)
    h.undo()
    assert.equal(h.current.text,text)
  }
  assert.equal(addThought(text,3,'Untracked.'),text)
  assert.equal(addThought(text,1,''),text)
})

test('motion hints require matched timing and sustained local activity outside translated segments',()=>{
  const segments=[
    {text:'It arrived yesterday.',start:.1,end:2},
    {text:'Please replace it.',start:5,end:6}
  ]
  const utterance='It arrived yesterday. Please replace it.'
  const aligned=timing=>new Provisional().finish('motion',utterance,'item',6,timing)
  const rows=aligned(segments)
  assert.deepEqual(rows[0].source.interval,{start:.1,end:2})
  const previous=new Uint8Array(768)
  const hand=previous.slice()
  for(let y=7;y<13;y++)hand.fill(75,y*32+10,y*32+21)
  const samples=Array.from({length:8},(_,i)=>measure(previous,hand,2.5+i*.2))
  assert.equal(omissions(rows,samples,6)[0].before,1)
  assert.deepEqual(omissions(rows,samples.slice(0,3),6),[])
  assert.deepEqual(omissions(rows,samples.map(s=>({...s,at:s.at-2.5})),6),[])
  assert.deepEqual(omissions(rows,samples.map(s=>measure(previous,previous,s.at)),6),[])
  assert.deepEqual(omissions(rows,samples.map(s=>measure(previous,new Uint8Array(768).fill(100),s.at)),6),[])
  assert.deepEqual(omissions(aligned([]),samples,6),[])
  assert.deepEqual(omissions(aligned([{...segments[0],text:'Different.'},segments[1]]),samples,6),[])
  assert.deepEqual(omissions(aligned([{...segments[0],end:5.5},segments[1]]),samples,6),[])
})

test('local replay requires consent, bounds retention and revokes on delete, expiry or clear',t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:1})
  const revoked=[], recorders=[]
  t.mock.method(URL,'createObjectURL',()=> 'blob:test-'+recorders.length)
  t.mock.method(URL,'revokeObjectURL',url=>revoked.push(url))
  class Recorder {
    constructor(){recorders.push(this)}
    start(){this.state='recording'}
    stop(){
      this.state='inactive'
      this.ondataavailable({data:new Blob(['synthetic'])})
      this.onstop()
    }
  }
  for(const [name,value] of Object.entries({MediaRecorder:Recorder,MediaStream:class {}})){
    const previous=Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{configurable:true,value})
    t.after(()=>{if(previous)Object.defineProperty(globalThis,name,previous);else delete globalThis[name]})
  }
  const stream={getVideoTracks:()=>[{}]}
  const clips=new ReplayStore()
  assert.equal(clips.start('no',stream,false),false)
  assert.equal(recorders.length,0)
  const add=id=>{
    assert.ok(clips.start(id,stream,true))
    clips.stop(id)
    assert.ok(clips.get(id))
  }
  add('delete')
  clips.remove('delete')
  assert.equal(clips.get('delete'),undefined)
  assert.deepEqual(revoked,['blob:test-1'])
  add('expire')
  t.mock.timers.tick(5*60*1000)
  assert.equal(clips.get('expire'),undefined)
  assert.equal(revoked.length,2)
  for(const id of ['a','b','c','d'])add(id)
  assert.deepEqual(clips.ids,['b','c','d'])
  clips.start('too large',stream,true)
  recorders.at(-1).ondataavailable({data:{size:13*1024*1024}})
  assert.equal(clips.get('too large'),undefined)
  clips.clear()
  assert.deepEqual(clips.ids,[])
  assert.equal(revoked.length,6)
})

test('a localized detail needs two distinct aligned readings, never a single guess',()=>{
  const a='Meet me at the blue door after',b=a+' lunch',f='Meet me after lunch.'
  function review(updates,last=f){
    const p=new Provisional()
    updates.forEach((s,i)=>p.delta(s,'a',i+.1))
    return p.finish('t',last,'a',4)[0]
  }
  const row=review([a,b])
  assert.equal(row.detail,'blue door')
  assert.equal(row.earlier,b)
  assert.equal(resolved([row]),undefined)
  assert.equal(resolved(decide([row],row,'final')),f)
  assert.equal(resolved(decide([row],row,'earlier')),b)
  for(const inputs of [[b],[b,b],[b,b.toUpperCase()+'!'],[a,f],[a,'Later. '+b],
      ['Meet me very very after','Meet me very very after lunch'],
      ['Meet me at the door after','Meet me at the door after lunch']])
    assert.equal(review(inputs).detail,undefined)
  for(const final of [b+'.','Meet me by the azure entrance after lunch.','Meet me after lunch at the blue door.','We should meet for lunch.'])
    assert.equal(review([a,b],final).detail,undefined)
  const p=new Provisional()
  p.delta(a,'a',2)
  p.delta(b,'a',1)
  p.delta(b,'b',3)
  assert.equal(p.finish('t',f,'a',4)[0].detail,undefined)
  assert.equal(review([a,b],'Meet me after lunch. Another sentence.').detail,undefined)
  assert.equal(review(['I can’t go now.'],'I can go now.').earlier,'I can’t go now.')
  assert.equal(disagreement(b,f),false)
})
