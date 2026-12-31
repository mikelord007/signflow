import {test} from 'node:test'
import assert from 'node:assert/strict'
import {compose,History,invitation,replace,times,valid,removedLocks} from '../packages/core/draft.ts'
import {edited} from '../packages/core/conversation.ts'

test('a local retake keeps unrelated evidence and a source edit unlocks only the affected fact',()=>{
  const options=times('Maya','Tuesday at 10 AM or Thursday at 3 PM')
  const h=new History()
  h.reset(compose(invitation,options))
  const initial=h.current
  const next=replace(initial,initial.text.indexOf('Could'),initial.text.length,'Please send me the link.')
  assert.ok(valid(next,options))
  assert.deepEqual(removedLocks(initial,next),[])
  assert.deepEqual(next.spans,initial.spans)
  h.push(next)
  const changed=edited(next,next.text.replace('3 PM','4 PM'))
  assert.deepEqual(removedLocks(next,changed),next.spans)
  h.push(changed)
  h.undo()
  assert.deepEqual(h.current,next)
  assert.ok(valid(h.current,options))
  const wrapped=replace(initial,0,initial.text.length,'Hello. '+initial.text)
  assert.ok(valid(wrapped,options))
  assert.equal(wrapped.spans.length,1)
})
