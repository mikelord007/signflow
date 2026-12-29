import test from 'node:test'
import assert from 'node:assert/strict'
import {impact,quickSounds} from '../packages/ui/quick-sounds.ts'

function fixture(enabled=async()=>true){
  const played=[],calls=[]
  const cues=quickSounds(async()=>{calls.push('setting');return enabled()},()=>{
    calls.push('context')
    return {
      state:'running',sampleRate:48000,destination:{},
      createBuffer(channels,size,rate){
        assert.equal(channels,1)
        assert.equal(rate,48000)
        const samples=new Float32Array(size)
        return {getChannelData:()=>samples}
      },
      createBufferSource(){
        return {connect(){},start(){played.push(this.buffer.getChannelData(0))},stop(){}}
      }
    }
  })
  return {cues,played,calls}
}

test('tactile clicks have two separate impacts only for ready, with headroom at common device rates',()=>{
  for(const rate of [44100,48000]){
    const ready=impact('ready',rate)
    const hit=impact('open',rate).length
    const gap=Math.round(rate*.115)
    assert.deepEqual(ready.slice(0,hit),ready.slice(gap))
    assert(!ready.slice(hit,gap).some(Boolean))
    for(const name of ['open','ready','finish']){
      const samples=impact(name,rate)
      const peak=Math.max(...samples.map(Math.abs))
      assert(peak>.08&&peak<.3)
      assert.equal(samples[0],0)
      assert(Math.abs(samples.at(-1))<.001)
    }
  }
})

test('standby is silent, waiting ticks once, readiness twice, and processing through close once',async()=>{
  const {cues,played,calls}=fixture()
  await cues.phase('opening')
  await cues.close()
  assert.deepEqual(calls,[])
  for(const phase of ['starting','starting','signing','signing','finishing','inserting','review'])await cues.phase(phase)
  await cues.close()
  assert.deepEqual(calls,['setting','context'])
  assert.deepEqual(played,['open','ready','finish'].map(name=>impact(name,48000)))
})

test('cancel silences a pending ready notification and never reopens audio',async()=>{
  const {cues,played}=fixture()
  await cues.phase('starting')
  await Promise.all([cues.phase('signing'),cues.close()])
  await cues.phase('signing')
  assert.deepEqual(played,['open','finish'].map(name=>impact(name,48000)))
})

test('muted or unavailable output does not affect startup or finishing',async()=>{
  for(const enabled of [async()=>false,async()=>{throw Error('missing preference')}]){
    const {cues,calls}=fixture(enabled)
    await cues.phase('starting')
    await cues.phase('signing')
    await cues.close()
    assert.deepEqual(calls,['setting'])
  }
  const unavailable=quickSounds(async()=>true,()=>{throw Error('no output')})
  await unavailable.phase('starting')
  await unavailable.phase('signing')
  await unavailable.close()
})
