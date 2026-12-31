import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Pause} from './pause.ts'

const scan=(movement,lag=2000)=>{
  const d=new Pause()
  for(let ms=0;ms<=7400;ms+=40){
    if(ms>lag)d.consume(ms-lag)
    d.sample(ms,movement(ms))
  }
  return d.cut
}
test('allows at most one interior pause with motion before and after',()=>{
  const cut=scan(t=>(t>=2800&&t<3100||t>=5500&&t<6000) ? .08 : 1.2)
  assert(cut>=2800&&cut<3100)
})
test('leaves stillness, a held ending, a single burst and continuous motion alone',()=>{
  for(const fn of [()=>0,()=>1,t=>t<3800?1:0,t=>t>1200&&t<2900?1:0,t=>t>3000?1:0]){
    assert.equal(scan(fn),undefined)
  }
})
test('does not stop playout if not enough future samples have already arrived',()=>{
  assert.equal(scan(t=>t>=3000&&t<3300?0:1,500),undefined)
})
test('never segments at dropped samples or after a clock discontinuity',()=>{
  const d=new Pause()
  for(let t=0;t<5000;t+=40){
    if(t<2400||t>3000)d.sample(t,1)
    d.sample(t-25,Number.NaN)
  }
  assert.equal(d.cut,undefined)
})
