import test from 'node:test'
import assert from 'node:assert/strict'
import {Provisional,restarts,checkOutput,resolved} from '../packages/core/review.ts'

const rows=(text,id='a')=>new Provisional().finish(id,text,'item',1)
const lengthExample='Thank you for inviting me to the workshop next week. Thursday afternoon is a good time for me. Please send the meeting link by email when you have a moment to spare.'

test('only adjacent corrected finals from one take can suggest a restart',()=>{
  const text='Thanks. Tuesday works. Actually, Thursday works. Please send a link.'
  const p=rows(text)
  const pair=[{first:p[1].id,second:p[2].id}]
  assert.deepEqual(restarts(p),pair)
  assert.deepEqual(restarts([...p,...p]),pair)
  assert.deepEqual(restarts([p[1],p[1],p[2]]),pair)
  assert.deepEqual(restarts([...rows('Tuesday works.'),...rows('Actually, Thursday works.','b')]),[])
  assert.deepEqual(restarts(rows('Tuesday works. Thanks. Actually, Thursday works.')),[])
  assert.equal(resolved(p),text)
  assert.equal(restarts(rows('3 PM. I mean, 4 PM.')).length,1)
  assert.equal(restarts(rows('I can attend. Sorry, I cannot attend.')).length,1)
})

test('emphasis, alternatives and unrelated sentences stay unchanged',()=>{
  for(const text of [
    'Tuesday and Thursday both work.', 'Tuesday works. Thursday works.',
    'Tuesday works. Actually, Tuesday works!', 'Tuesday works. Actually, Thursday works too.',
    'Tuesday works. Actually, I forgot my umbrella.', 'Please, please. Please, please.',
    'Three PM. I mean 3 PM.'
  ]){
    const phrases=rows(text)
    assert.deepEqual(restarts(phrases),[])
    assert.equal(resolved(phrases),text)
    assert.equal(checkOutput(text,1),undefined)
  }
})

test('output length checks use reliable time and local thresholds only',()=>{
  assert.deepEqual(checkOutput(lengthExample,2),{kind:'length',count:32,seconds:2})
  for(const duration of [0,-1,undefined,NaN,Infinity,12,35])assert.equal(checkOutput(lengthExample,duration),undefined)
  assert.equal(checkOutput(lengthExample,2,{minWords:33}),undefined)
  assert.equal(checkOutput(lengthExample,2,{maxWordsPerSecond:16}),undefined)
  assert.equal(checkOutput('Thursday works.',.01),undefined)
})

test('loop check finds repeated clauses with no timing or punctuation and preserves emphasis',()=>{
  const clause='Please send me the invitation link'
  for(const joiner of ['. ', ', ', ' ', '\n']){
    const text=['Thanks',clause,clause,clause,'Bye'].join(joiner)
    assert.equal(checkOutput(text)?.kind,'loop')
    assert.equal(checkOutput(text,undefined,{copies:4}),undefined)
  }
  assert.equal(checkOutput([clause,clause].join('. ')),undefined)
  assert.equal(checkOutput('Yes, yes, yes. Thanks! Thanks! Thanks!'),undefined)
})
