import {test} from 'node:test'
import assert from 'node:assert/strict'
import {weekdayConflicts} from '../packages/core/calendar.ts'
import {changes,compose,History,invitation,replace,times,valid,removedLocks} from '../packages/core/draft.ts'
import {edited} from '../packages/core/conversation.ts'
import {transform} from '../packages/core/selection.ts'

test('calendar conflicts are localized and independent of the local time zone',()=>{
  const source='Monday, March 2, 2027'
  assert.deepEqual(weekdayConflicts('Meet '+source+'!'),[{start:5,end:5+source.length,source,weekday:'Monday',expected:'Tuesday'}])
  for(const date of ['Monday March 2nd, 2027','2027-03-02, Wed.','Mon 2 March 2027','Monday 2027-03-02'])
    assert.equal(weekdayConflicts(date)[0].expected,'Tuesday')
  for(const date of ['Tuesday, March 2, 2027','Monday, March 2','Monday 03/02/2027','March 2027','Monday March 2, 27','Monday Feb 29, 2027','Thursday Feb 29 2024','Monday, February 29, 1900'])assert.deepEqual(weekdayConflicts(date),[])
  assert.equal(weekdayConflicts('Sunday 29 Feb 2024')[0].expected,'Thursday')
  assert.equal(weekdayConflicts(source+'. Sunday 29 Feb 2024').length,2)
})

test('warn for a changed commitment and switched quantities, not formatting or reordering',()=>{
  for(const [a,b] of [['I might join','I will join'],['Might I join?','Will I join?']])
    assert.ok(changes(a,b).some(t=>t.toLowerCase()==='might'))
  const switched=changes('2 monitors and 3 cables','3 monitors and 2 cables')
  assert.ok(switched.includes('2 monitors')&&switched.includes('2 cables'))
  assert.deepEqual(changes('Two monitors and three cables','2 monitors and 3 cables'),[])
  assert.deepEqual(changes('2 monitors and 3 cables','3 cables and two monitors'),[])
  assert.deepEqual(changes('2 monitors. Please wait.','2 monitors. Please ask.'),[])
})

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

test('local selection transforms preserve meaning and refuse unsupported requests',()=>{
  assert.equal(transform('I just wanted to ask if we might join.','Shorten this.'),'Might we join?')
  assert.equal(transform('We might join.','shorten this'),undefined)
  assert.equal(transform('Please call.','make this warmer'),'Please call. Thanks so much!')
  assert.equal(transform('Get 2 monitors. Bring 3 cables.','turn this into a checklist'),'- [ ] Get 2 monitors.\n- [ ] Bring 3 cables.')
  assert.equal(transform('A. B.','send that message'),undefined)
})
