import test from 'node:test'
import assert from 'node:assert/strict'
import {firstSecond,tornadoMarkers} from './chrome-iris-stats.mjs'

const a={at:10,timestamp:12000,id:'rtp',bytes:50000,frames:89,codec:'video/VP8'}
const b={at:1040,timestamp:13030,id:'rtp',bytes:153000,frames:113,codec:'video/VP8'}
test('Chrome camera diagnostic measures deltas on one negotiated stream',()=>{
  assert.deepEqual(firstSecond([a,b],0),{durationMs:1030,kbps:800,frames:24,codec:'video/VP8'})
  for(const change of [{timestamp:12000},{at:800},{id:'other'},{codec:'video/AV1'}]){
    assert.equal(firstSecond([a,{...b,...change}],0),null)
  }
  assert.equal(firstSecond([a],0),null)
  assert.equal(firstSecond([a,b],null),null)
  assert.equal(firstSecond([a,{...b,bytes:1}],0).kbps,null)
  assert.equal(firstSecond([a,{...b,frames:undefined}],0).frames,null)
  assert.equal(firstSecond([a,{...b,frames:89}],0).frames,0)
})
test('Chrome camera diagnostic reference markers do not invent a result for missing text',()=>{
  assert.equal(tornadoMarkers(''),null)
  const full=tornadoMarkers('A tornado is a spinning column of very low-pressure air drawing air inward and upward.')
  assert.deepEqual(Object.values(full),[true,true,true,true,true])
  assert.deepEqual(Object.values(tornadoMarkers('Air moves around.')),[false,false,false,false,false])
})
