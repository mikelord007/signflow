import test from 'node:test'
import assert from 'node:assert/strict'
import {question,differs,edited,rebind,phoneOnly,updateText,writtenOption,writtenRequest} from '../packages/core/conversation.ts'
import {compose,invitation,valid} from '../packages/core/draft.ts'

const first=question('Maya','Tuesday at 10 AM or Thursday at 3 PM?',{identity:'old'})
const next=question('Maya',updateText,{identity:'old'})
test('source identity, prompt and ordered details are bound to a question',()=>{
  assert.equal(differs(first,{...first}),false)
  assert(differs(first,{...first,identity:'new'}))
  assert(differs(first,next))
  assert.equal(compose('The second one works. Can we meet online?',first.options).text,compose(invitation,first.options).text)
  for(const [raw,expected] of [[invitation,'Monday at noon'],['The first works for me.','Friday at 9 AM']]){
    const draft=compose(raw,first.options)
    const revised=edited(edited(draft,'Dear '+draft.text),'Dear '+draft.text+' Thank you.')
    const result=rebind(revised,first,next)
    assert(valid(result,next.options))
    assert(result.text.startsWith('Dear ')&&result.text.endsWith(' Thank you.'))
    assert(result.text.includes(expected))
    assert(!rebind(edited(revised,'I changed my choice.'),first,next))
    assert(!rebind(revised,first,question('Maya','unavailable')))
  }
})
test('telephone suggestions match exact incoming spans only',()=>{
  const msg='Please call us to confirm. Thank you.'
  const hit=phoneOnly(msg)
  assert.equal(msg.slice(hit.start,hit.end),'call us to confirm')
  assert.equal(phoneOnly('Call us to confirm,')?.phrase,'Call us to confirm')
  for(const s of ['','No need to call.','We can confirm by email.','Join the video call','Call or email us.',
    'Call us to confirm or email instead.','Do not call us to confirm.','Call us to confirm. Email is fine.']){
    assert.equal(phoneOnly(s),undefined)
  }
  assert.equal(writtenOption(['Please call me.','I am Deaf.']),writtenRequest)
  assert.equal(writtenOption(['Please reply by email.']),'Please reply by email.')
})
