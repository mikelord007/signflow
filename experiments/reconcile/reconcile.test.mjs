import {test} from 'node:test'
import assert from 'node:assert/strict'
import {evidence,select,review} from './reconcile.mjs'
const sample=evidence(['The rain stopped.','The park is open.'],'The park is open.')
const stub=(decision)=>Response.json({status:'completed',output:[
  {type:'message',content:[{type:'output_text',text:JSON.stringify(decision)}]}
],usage:{input_tokens:10,output_tokens:5}})

test('No review before a final, or on empty, oversized or malformed data',async()=>{
  for(const input of [evidence(['hello'],''),evidence([''],'Hi'),evidence([null],'Hi'),
    evidence(['a'.repeat(301)],'Hi'),evidence(['a'],'b'.repeat(1001))]){
    assert.equal(input,undefined)
    let calls=0
    assert.equal(await review(input,'test',undefined,()=>{calls++}),undefined)
    assert.equal(calls,0)
  }
})
test('Keep only latest text changes, without changing the original inputs',()=>{
  const drafts=['one','one','two','  two ']
  assert.deepEqual(evidence(drafts,'OK',[30,40,90,120]),{drafts:['one','two'],clock:[30,90],final:'OK'})
  assert.equal(drafts.length,4)
  assert.equal(evidence(Array.from({length:20},(_,i)=>String(i)),'OK').drafts[0],'8')
})
test('Send only text. A response can select one intact draft but cannot supply its own words',async()=>{
  let body
  const result=await review(sample,'test',undefined,async(url,opts)=>{
    body=JSON.parse(opts.body)
    return stub({opening:1,support:0,candidate:'Invented words'})
  })
  assert.equal(body.store,false)
  assert.deepEqual(JSON.parse(body.input),{
    snapshots:sample.drafts.map((text,i)=>({id:i+1,text})),final:sample.final
  })
  assert.equal(result.candidate,'The rain stopped. The park is open.')
  assert.equal(sample.final,'The park is open.')
})
test('Reject out of range, invalid support, repeated or numeric candidates',()=>{
  for(const opening of [-1,null,'1',1.3,3])assert.equal(select(sample,{opening,support:0}),undefined)
  for(const support of [1,-1,4])assert.equal(select(sample,{opening:1,support}),undefined)
  assert.equal(select(sample,{opening:2,support:0}).opening,0)
  assert.equal(select(evidence(['Call 911.'],'Done.'),{opening:1,support:0}).opening,0)
  assert.equal(select(sample,{opening:0,support:0}).candidate,undefined)
})
test('Canceled, refused, timed out or failed review never produces a candidate',async()=>{
  const c=new AbortController()
  const result=await review(sample,'test',c.signal,async()=>{c.abort();return stub({opening:1,support:0})})
  assert.equal(result,undefined)
  assert.equal(await review(sample,'test',c.signal,async()=>stub({opening:1,support:0})),undefined)
  for(const reply of [()=>Response.json({status:'incomplete'}),()=>Response.json({}, {status:429}),
    ()=>Response.json({status:'completed',output:[{type:'message',content:[{type:'refusal'}]}]}),
    ()=>{throw Error('timeout')}]){
    assert.equal((await review(sample,'test',undefined,reply))?.candidate,undefined)
  }
})
import {stableClose} from './reconcile.mjs'
test('Stability requires a separate closing draft and a single closing thought',()=>{
  const allowed=(last,final,opening=1)=>{
    const input=evidence(['I checked.',last],final)
    return stableClose(input,select(input,{opening,support:0}))
  }
  assert.equal(allowed('That is not open.',"It's not open."),true)
  assert.equal(allowed('That is open.','That is not open.'),false)
  assert.equal(allowed('You went home.','She went home.'),false)
  assert.equal(allowed('I arrived. They left.','I arrived. They left.'),false)
  assert.equal(allowed('They left.','That is closed.',2),false)
})
