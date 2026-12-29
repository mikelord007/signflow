import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {faceDetector} from '../packages/media/face.ts'
import {SignerTracker,edgeMotion,full,signingSpace} from '../packages/media/framing.ts'

const face={x:63,y:42,size:20}
const pixels=()=>new Uint8Array(192*144)
test('bundled MIT cascade has its pinned digest and ignores a blank camera',()=>{
  const bytes=readFileSync('packages/media/pico/facefinder')
  assert.equal(createHash('sha256').update(bytes).digest('hex'),'280b47a50201ab7c62d7efd4203d69d36e4a62c108bf8b702b11a7e8e2f2fae1')
  assert.deepEqual(faceDetector(Uint8Array.from(bytes).buffer)(pixels(),192,144),[])
  assert.throws(()=>faceDetector(new ArrayBuffer(64)))
})
test('room above the head, both sides and torso stays inside the source',()=>{
  for(const x of [20,60,96,142,170])for(const size of [16,20,25,38]){
    const crop=signingSpace({...face,x,size},192,144)
    assert(crop.span>=.68&&crop.span<=1&&crop.x>=0&&crop.y>=0)
    assert(crop.x+crop.span<=1&&crop.y+crop.span<=1)
    assert(crop.x*192<=x-size/2&&(crop.x+crop.span)*192>=x+size/2)
    assert(crop.y*144<=face.y-size&&(crop.y+crop.span)*144>=Math.min(144,face.y+3.6*size))
  }
  assert.equal(signingSpace({...face,size:32},192,144),full)
})
test('two stable detections are required, ambiguity and lost tracking restore full view',()=>{
  const t=new SignerTracker()
  const see=(now,faces=[face])=>{t.locate(faces,192,144,now);return t.frame(now)}
  assert.equal(see(0),full)
  const zoom=see(200)
  assert(zoom.span<1&&zoom.span>t.wanted.span)
  const steady=see(600)
  assert(steady.span<=zoom.span)
  assert(see(810,[]).span<1)
  assert.equal(see(1400,[]),full)
  assert.equal(see(1700),full)
  assert(see(1900).span<1)
  assert.equal(see(2100,[face,{...face,x:143}]),full)
  assert.equal(see(2300),full)
})
test('peripheral movement widens immediately and waits before tightening again',()=>{
  const t=new SignerTracker()
  for(const time of [0,200,400]){t.locate([face],192,144,time);t.frame(time)}
  const before=pixels(),now=pixels()
  now[10]=255
  assert.equal(edgeMotion(before,now,192,144,t.wanted),false)
  for(let i=0;i<6;i++)now.fill(200,(60+i)*192+72,(60+i)*192+78)
  assert.equal(edgeMotion(before,now,192,144,t.wanted),false)
  for(let i=0;i<6;i++)now.fill(200,(60+i)*192+162,(60+i)*192+168)
  assert.equal(edgeMotion(before,now,192,144,t.wanted),true)
  t.widen(420)
  for(const time of [420,640,880,1100,1300]){
    t.locate([face],192,144,time)
    assert.equal(t.frame(time),full)
  }
  assert(t.frame(1500).span<1)
})
