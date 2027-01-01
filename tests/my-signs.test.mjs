// My Signs matcher checks on synthetic landmark traces. No camera is used.
import test from 'node:test'
import assert from 'node:assert/strict'
import {normalize,validTemplate,tuning} from '../packages/core/my-signs/template.ts'
import {prepare,recognize,verify} from '../packages/core/my-signs/match.ts'
import {Segmenter} from '../packages/core/my-signs/segment.ts'
import {suggest} from '../packages/core/my-signs/suggest.ts'
import {signs,perform,wander,rest} from './my-signs-traces.mjs'

const learn=(sign,options)=>{
  const result=normalize(perform(sign,{wobble:.3,...options}))
  assert.equal(typeof result,'object',String(result))
  return result
}
const names=Object.keys(signs)
const saved=names.map(name=>({id:name,text:'text for '+name,examples:[learn(signs[name],{seed:1})]}))
const library=prepare(saved)
const matches=(name,options)=>{
  const result=recognize(learn(signs[name],options),library)
  assert.equal(result.kind,'match',name+' '+JSON.stringify(options)+' '+JSON.stringify(result))
  assert.equal(result.id,name)
}

test('a template is compact, versioned and valid',()=>{
  const template=learn(signs.circle,{seed:2})
  assert.ok(validTemplate(template))
  assert.equal(template.v,1)
  assert.ok(template.frames.length<=tuning.maxFrames)
  assert.ok(validTemplate(JSON.parse(JSON.stringify(template))))
  assert.ok(!validTemplate({...template,v:2}))
  assert.ok(!validTemplate({...template,frames:template.frames.slice(0,3)}))
  assert.ok(!validTemplate({...template,frames:[...template.frames.slice(1),[[1.5]]]}))
  assert.ok(!validTemplate(null))
})
test('long takes are resampled to at most 64 frames',()=>{
  const template=learn(signs.zigzag,{fps:60,speed:1.4})
  assert.equal(template.frames.length,64)
})
for(const [label,options] of Object.entries({
  'a repeat':{seed:7},'slower':{speed:1.6,seed:3},'faster':{speed:.65,seed:4},
  'another place in view':{dx:-.3,dy:.15,seed:5},'closer to the camera':{scale:.14,seed:6},
  'further from the camera':{scale:.05,seed:8},'a wide camera':{aspect:16/9,seed:9},
  'a changed hand order':{swap:true,seed:10},'a short tracking gap':{gap:{from:8,count:2},seed:11},
  'a total tracking dropout':{gap:{from:9,count:3,all:true},seed:14},
  'a noisier tracker':{noise:.03,wobble:.5,seed:12},'stillness before and after':{lead:500,tail:600,seed:13}
}))test('every sign is recognized with '+label,()=>{for(const name of names)matches(name,options)})

test('one and two handed signs stay distinct',()=>{
  assert.equal(learn(signs.circle).frames[0].length,1)
  assert.equal(learn(signs.spread).frames[0].length,2)
  matches('spread',{seed:30});matches('stir',{seed:31});matches('circle',{seed:32})
})
test('similar signs with different hand shapes are told apart',()=>{
  matches('circle',{seed:40});matches('circlePoint',{seed:41})
})
test('unrelated movement never matches',()=>{
  let usable=0
  for(let i=0;i<300;i++){
    const take=normalize(perform(wander(500+i),{seed:i}))
    if(typeof take==='string')continue
    usable++
    assert.equal(recognize(take,library).kind,'none')
  }
  assert.ok(usable>250)
})
test('short, still and degenerate takes are rejected with a reason',()=>{
  assert.equal(normalize(rest(1500)),'still')
  assert.equal(normalize(perform(signs.swipe,{speed:.12})),'short')
  assert.equal(normalize({frames:[],aspect:4/3}),'short')
  assert.equal(normalize(perform(signs.swipe,{scale:.004,noise:0})),'scale')
  const broken=perform(signs.swipe)
  broken.frames.forEach(frame=>{frame.hands[0][3]=NaN})
  assert.equal(normalize(broken),'short')
})
test('a tie between two phrases returns no match',()=>{
  const same=learn(signs.swipe,{seed:1})
  const tied=prepare([{id:'a',text:'A',examples:[same]},{id:'b',text:'B',examples:[same]}])
  const result=recognize(learn(signs.swipe,{seed:9}),tied)
  assert.deepEqual([result.kind,result.reason],['none','ambiguous'])
})
test('several examples of one phrase never compete',()=>{
  const many=prepare([{id:'a',text:'A',examples:[1,2,3].map(seed=>learn(signs.swipe,{seed}))},
    {id:'b',text:'B',examples:[learn(signs.drop)]}])
  const result=recognize(learn(signs.swipe,{seed:9}),many)
  assert.deepEqual([result.kind,result.id],['match','a'])
})
test('an example learned at another speed widens what a phrase accepts',()=>{
  const fast=learn(signs.wave,{speed:.3,seed:5})
  assert.equal(recognize(fast,library).kind,'none')
  const wider=prepare([...saved.filter(sign=>sign.id!=='wave'),
    {id:'wave',text:'w',examples:[saved.find(sign=>sign.id==='wave').examples[0],learn(signs.wave,{speed:.33,seed:6})]}])
  assert.equal(recognize(fast,wider).id,'wave')
})
test('an empty library and corrupt examples return no match',()=>{
  assert.deepEqual(recognize(learn(signs.swipe),prepare([])),{kind:'none',reason:'empty'})
  assert.equal(prepare([{id:'a',text:'A',examples:[{v:1,ms:500,frames:[]}]}]).length,0)
})
test('verification needs a fresh matching take and no conflict',()=>{
  const first=learn(signs.grab,{seed:1}),others=saved.filter(sign=>sign.id!=='grab')
  assert.deepEqual(verify(first,learn(signs.grab,{seed:2}),others),{ok:true})
  assert.deepEqual(verify(first,learn(signs.zigzag,{seed:2}),saved.filter(sign=>!['grab','zigzag'].includes(sign.id))),
    {ok:false,reason:'different'})
  // A new phrase that repeats a saved sign conflicts with it.
  assert.deepEqual(verify(learn(signs.swipe,{seed:3}),learn(signs.swipe,{seed:4}),saved),
    {ok:false,reason:'conflict',text:'text for swipe'})
  // Retraining a phrase does not conflict with its own old examples.
  assert.deepEqual(verify(learn(signs.swipe,{seed:3}),learn(signs.swipe,{seed:4}),saved,'swipe'),{ok:true})
})

function stream(parts){
  // Join performances into one continuous camera timeline.
  const frames=[]
  let t=0
  for(const take of parts)for(const frame of take.frames){
    t+=50
    frames.push({t,hands:frame.hands})
  }
  return frames
}
function segments(frames,finish=false){
  const segmenter=new Segmenter(4/3),events=[]
  for(const frame of frames){
    const event=segmenter.push(frame)
    if(event)events.push({...event,at:frame.t})
  }
  if(finish){
    const event=segmenter.finish()
    if(event)events.push(event)
  }
  return events
}
test('segmentation starts on movement and keeps the pre-roll',()=>{
  const frames=stream([rest(1000),perform(signs.swipe,{seed:2}),rest(2000)])
  const [start,end,...more]=segments(frames)
  assert.equal(start.type,'start')
  // Movement begins 1050 ms in and must last about 250 ms.
  assert.ok(start.at>=1250&&start.at<=1500,String(start.at))
  assert.deepEqual([end.type,end.reason,more.length],['end','still',0])
  assert.ok(end.frames[0].t<=1050-300&&end.frames[0].t>=1050-500,String(end.frames[0].t))
  // The sign ends near 2000 ms and the segment closes 1.3 s later.
  assert.ok(end.at>=3200&&end.at<=3500,String(end.at))
  assert.equal(recognize(normalize({frames:end.frames,aspect:4/3}),library).id,'swipe')
})
test('segmentation ends about 800 ms after the hands leave',()=>{
  const gone=Array.from({length:30},(_,i)=>({t:i*50,hands:[]}))
  const frames=stream([rest(600),perform(signs.drop,{seed:2}),{frames:gone}])
  const events=segments(frames)
  assert.deepEqual(events.map(event=>event.reason||event.type),['start','hands'])
  const left=frames.findLast(frame=>frame.hands.length).t
  assert.ok(events[1].at-left>=800&&events[1].at-left<=900)
  assert.equal(recognize(normalize({frames:events[1].frames,aspect:4/3}),library).id,'drop')
})
test('segmentation stops a gesture at 20 seconds',()=>{
  const events=segments(stream([rest(500),perform({ms:24000,path:u=>[2*Math.cos(u*125.7),2*Math.sin(u*125.7)],curl:()=>[0,0,0,0,0]},{seed:2})]))
  assert.deepEqual(events.map(event=>event.reason||event.type),['start','limit','start'])
  const span=events[1].frames.at(-1).t-events[1].frames[0].t
  assert.ok(span>=20000&&span<=20600,String(span))
})
test('a resting hand, a twitch and an empty view never start a gesture',()=>{
  assert.deepEqual(segments(stream([rest(5000,{noise:.02})])),[])
  assert.deepEqual(segments(stream([rest(800),perform(signs.swipe,{speed:.12}),rest(1500)])),[])
  assert.deepEqual(segments(Array.from({length:80},(_,i)=>({t:i*50,hands:[]}))),[])
})
test('two signs in one stream become two segments, and Finish closes the last',()=>{
  const frames=stream([rest(500),perform(signs.circle,{seed:3}),rest(1800),perform(signs.grab,{seed:4}),rest(300)])
  const ended=segments(frames,true).filter(event=>event.type==='end')
  assert.deepEqual(ended.map(event=>event.reason),['still','finish'])
  assert.deepEqual(ended.map(event=>recognize(normalize({frames:event.frames,aspect:4/3}),library).id),['circle','grab'])
})
test('uneven frame timing and a stalled tracker are handled by timestamps',()=>{
  const frames=stream([rest(600),perform(signs.swipe,{seed:5,fps:33}),rest(1800)]).filter((_,i)=>i%3!==1)
  const ended=segments(frames).filter(event=>event.type==='end')
  assert.equal(recognize(normalize({frames:ended[0].frames,aspect:4/3}),library).id,'swipe')
  const stalled=stream([rest(500),perform(signs.swipe,{seed:5})])
  const late=stalled.map((frame,i)=>i>20?{...frame,t:frame.t+5000}:frame)
  assert.ok(segments(late).every(event=>event.type!=='end'||event.reason==='finish'))
})

test('a personal sign is offered, merged or kept as a correction',()=>{
  assert.deepEqual(suggest('',['Manuj']),{kind:'offer',text:'Manuj'})
  assert.deepEqual(suggest(' … ',['Manuj']),{kind:'offer',text:'Manuj'})
  assert.deepEqual(suggest('manuj.',['Manuj']),{kind:'agree'})
  assert.deepEqual(suggest('My name is Manuj',['Manuj']),{kind:'agree'})
  // The take was the saved sign alone: its text wins over an invented sentence.
  assert.deepEqual(suggest('Bifocals are eyeglasses with two different lenses.',['a beautiful scenery']),{kind:'replace',text:'a beautiful scenery'})
  assert.deepEqual(suggest('My name is man',['Manuj','']),{kind:'replace',text:'Manuj'})
  // Inside a longer signed sentence the transcript stays.
  assert.deepEqual(suggest('My name is man',['','Manuj','']),{kind:'correction',text:'Manuj'})
  assert.deepEqual(suggest('Hello there',[]),{kind:'none'})
  assert.deepEqual(suggest('',['Manuj','Manuj','PostgreSQL']),{kind:'offer',text:'Manuj PostgreSQL'})
})

test('matching stays fast with 1, 10 and 100 saved signs of three examples',()=>{
  const pool=[]
  for(let i=0;pool.length<300;i++){
    const template=normalize(perform(i<9?signs[names[i]]:wander(9000+i,900+i%7*150),{seed:i,fps:30}))
    if(typeof template!=='string')pool.push(template)
  }
  const probe=learn(signs.circle,{seed:77,fps:30})
  for(const count of [1,10,100]){
    const big=prepare(Array.from({length:count},(_,i)=>({id:'s'+i,text:'t'+i,examples:pool.slice(i*3,i*3+3)})))
    recognize(probe,big)
    const times=[]
    for(let run=0;run<30;run++){
      const began=performance.now()
      recognize(probe,big)
      times.push(performance.now()-began)
    }
    times.sort((a,b)=>a-b)
    const median=times[15],worst=times.at(-1)
    console.log(`my-signs latency: ${count} signs x 3 examples median ${median.toFixed(2)} ms, worst ${worst.toFixed(2)} ms`)
    assert.ok(median<150,'median '+median)
  }
})
