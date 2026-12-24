import test from 'node:test'
import assert from 'node:assert/strict'
import {terms,suggestions,conflicts,withPreference,framing} from '../packages/core/writing.ts'
import {changes,compose,pin} from '../packages/core/draft.ts'

test('vocabulary is explicit, attributable, optional and preserves exact identifiers',()=>{
  const words=terms([{source:'Invitation',quote:'Dear Maira, please bring the ASL kit. Order SF-1048.'}])
  assert.deepEqual(words.map(w=>w.term),['Maira','ASL','SF-1048'])
  assert.deepEqual(suggestions('Hi Myra!',words)[0],{term:'Maira',source:'Invitation',before:'Myra',offset:3})
  assert.deepEqual(suggestions('Hi Myra!',terms([])),[])
  assert.equal(suggestions('Hi Maira!',words).some(w=>w.term==='Maira'),false)
  assert.equal(compose('The second works for me.',[pin('vocab','Email','Thursday at 3 PM')]).text,'The second works for me.')
  assert.equal(compose('Hi Maira!',[]).text,'Hi Maira!')
})

test('commitment changes are included in rewrite warnings',()=>{
  assert.ok(changes('I might join','I’ll join').includes('might'))
  assert.ok(changes('I can join','I will join').includes('will'))
})
test('one-time override removes only an isolated conflicting contact request',()=>{
  const request='It arrived cracked. Please email me. Don’t call.'
  assert.equal(conflicts(request,'Please call me.'),true)
  assert.equal(conflicts(request,'I prefer written instructions.'),false)
  assert.equal(withPreference(request,'Please call me.',true),'It arrived cracked. Please call me.')
  assert.equal(withPreference('Call me, I also want a refund.','Please email me.',true),undefined)
  assert.equal(withPreference('Thanks.','I prefer written instructions.'),'Thanks. I prefer written instructions.')
})
test('local framing favors one cue, suppresses global motion and tolerates no pixels',()=>{
  const image=Array(32*24).fill(160)
  assert.equal(framing([],32),'')
  assert.match(framing(image.map(()=>10),32),/light/)
  assert.match(framing(image,32,image.map(()=>0)),/upper body/)
  assert.match(framing(image,32,image.map((v,i)=>i%32===0?10:v)),/moving back/)
})
