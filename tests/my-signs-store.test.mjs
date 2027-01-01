// My Signs storage checks in a temporary folder with synthetic templates.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,writeFileSync,readdirSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import store from '../apps/desktop/my-signs.cjs'
import {normalize,validTemplate} from '../packages/core/my-signs/template.ts'
import {prepare,recognize} from '../packages/core/my-signs/match.ts'
import {signs,perform} from './my-signs-traces.mjs'

const example=(name,seed)=>normalize(perform(signs[name],{seed,wobble:.3}))
const pair=name=>[example(name,1),example(name,2)]
function folder(t){
  const dir=mkdtempSync(join(tmpdir(),'signflow-signs-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return dir
}

test('both processes agree on what a valid template is',()=>{
  const good=example('circle',1)
  assert.ok(validTemplate(good)&&store.validTemplate(good))
  for(const bad of [null,{...good,v:2},{...good,ms:1.5},{...good,frames:[]},{...good,extra:1},
    {...good,frames:good.frames.map(f=>f.map(h=>h.map(n=>n+.5)))},{...good,frames:good.frames.map(()=>[])}])
    assert.ok(!store.validTemplate(bad))
})
test('a verified sign survives a restart and is recognized again',t=>{
  const dir=folder(t)
  const saved=store.createSigns(dir).request({op:'add',text:'  Manuj ',examples:pair('circle')})
  assert.deepEqual([saved.signs.length,saved.signs[0].text,saved.enabled],[1,'Manuj',true])
  const again=store.createSigns(dir)
  const listed=again.request({op:'list'})
  assert.equal(listed.signs[0].examples.length,2)
  const result=recognize(example('circle',9),prepare(again.active()))
  assert.deepEqual([result.kind,result.text],['match','Manuj'])
  // Nothing but templates, text and a timestamp is written.
  const file=JSON.parse(readFileSync(join(dir,'my-signs.json'),'utf8'))
  assert.deepEqual(Object.keys(file),['version','enabled','signs'])
  assert.deepEqual(Object.keys(file.signs[0]),['id','text','updated','examples'])
  assert.deepEqual(readdirSync(dir),['my-signs.json'])
})
test('edit text, add examples, retrain and delete',t=>{
  const dir=folder(t),signsStore=store.createSigns(dir)
  const {signs:[{id}]}=signsStore.request({op:'add',text:'Manuj',examples:pair('circle')})
  signsStore.request({op:'add',text:'PostgreSQL',examples:pair('swipe')})
  assert.match(signsStore.request({op:'add',text:'manuj',examples:pair('drop')}).error,/already/)
  assert.match(signsStore.request({op:'rename',id,text:'postgresql'}).error,/already/)
  assert.equal(signsStore.request({op:'rename',id,text:'Manuj K'}).signs[0].text,'Manuj K')
  // Only the three most recent examples are kept.
  signsStore.request({op:'example',id,example:example('circle',3)})
  const latest=example('circle',4)
  const grown=signsStore.request({op:'example',id,example:latest})
  assert.equal(grown.signs[0].examples.length,3)
  assert.deepEqual(grown.signs[0].examples[2],latest)
  const retrained=signsStore.request({op:'retrain',id,examples:pair('drop')})
  assert.equal(retrained.signs[0].examples.length,2)
  assert.equal(recognize(example('drop',8),prepare(signsStore.active())).text,'Manuj K')
  assert.equal(recognize(example('circle',8),prepare(signsStore.active())).kind,'none')
  const removed=signsStore.request({op:'delete',id})
  assert.deepEqual(removed.signs.map(sign=>sign.text),['PostgreSQL'])
  assert.match(signsStore.request({op:'delete',id}).error,/no longer/)
  // The deletion is on disk and in a fresh matcher.
  const reopened=store.createSigns(dir)
  assert.equal(reopened.request({op:'list'}).signs.length,1)
  assert.equal(recognize(example('drop',8),prepare(reopened.active())).kind,'none')
  assert.ok(!readFileSync(join(dir,'my-signs.json'),'utf8').includes('Manuj'))
})
test('turning the feature off hides signs from dictation but keeps them',t=>{
  const dir=folder(t),signsStore=store.createSigns(dir)
  signsStore.request({op:'add',text:'Manuj',examples:pair('circle')})
  assert.equal(signsStore.request({op:'enable',value:false}).enabled,false)
  assert.deepEqual(signsStore.active(),[])
  const reopened=store.createSigns(dir)
  assert.deepEqual([reopened.active().length,reopened.request({op:'list'}).signs.length],[0,1])
  reopened.request({op:'enable',value:true})
  assert.equal(reopened.active().length,1)
})
test('malformed requests are refused at the boundary',t=>{
  const signsStore=store.createSigns(folder(t))
  const good=pair('circle')
  for(const bad of [null,'list',{},{op:'nope'},{op:'add',text:'',examples:good},{op:'add',text:'a\u0007b',examples:good},
    {op:'add',text:'x'.repeat(201),examples:good},{op:'add',text:'One take',examples:[good[0]]},
    {op:'add',text:'Four',examples:[...good,...good]},{op:'add',text:'Raw',examples:[good[0],{...good[1],frames:[[[.5]]]}]},
    {op:'add',text:'Pixels',examples:[good[0],{...good[1],image:'data:'}]},{op:'example',id:'x',example:{}},
    {op:'rename',id:'x',text:'\u202e'},{op:'enable',value:'yes'}])
    assert.throws(()=>signsStore.request(bad),/Unavailable/)
  assert.equal(signsStore.request({op:'list'}).signs.length,0)
  assert.match(signsStore.request({op:'rename',id:'../../x',text:'ok'}).error,/no longer/)
})
test('damaged, partly invalid and newer files are handled safely',t=>{
  const dir=folder(t),file=join(dir,'my-signs.json')
  writeFileSync(file,'{"version":1,"signs":[{')
  const recovered=store.createSigns(dir)
  assert.deepEqual([recovered.request({op:'list'}).signs.length,recovered.request({op:'list'}).skipped],[0,1])
  assert.ok(readdirSync(dir).includes('my-signs.damaged.json'))
  assert.equal(recovered.request({op:'add',text:'Manuj',examples:pair('circle')}).signs.length,1)

  const data=JSON.parse(readFileSync(file,'utf8'))
  const ok=data.signs[0]
  data.signs.push({...ok,id:'not-an-id'},{...ok,id:ok.id.replace(/.$/,'0'),text:'MANUJ'},
    {...ok,id:ok.id.replace(/.$/,'1'),text:'Broken',examples:[{v:1,ms:400,frames:[[[1,2,3]]]}]},'junk')
  writeFileSync(file,JSON.stringify(data))
  const partial=store.createSigns(dir).request({op:'list'})
  assert.deepEqual([partial.signs.length,partial.skipped],[1,4])

  writeFileSync(file,JSON.stringify({...data,version:2}))
  const newer=store.createSigns(dir)
  assert.deepEqual([newer.request({op:'list'}).locked,newer.active().length],[true,0])
  assert.match(newer.request({op:'add',text:'New',examples:pair('swipe')}).error,/newer SignFlow/)
  assert.equal(JSON.parse(readFileSync(file,'utf8')).version,2)
})
test('a hundred signs with three examples each are stored and reloaded',t=>{
  const dir=folder(t),signsStore=store.createSigns(dir)
  const examples=[example('circle',1),example('circle',2),example('circle',3)]
  for(let i=0;i<100;i++)assert.ok(!signsStore.request({op:'add',text:'Sign '+i,examples}).error)
  const reopened=store.createSigns(dir).request({op:'list'})
  assert.equal(reopened.signs.length,100)
  assert.ok(reopened.signs.every(sign=>sign.examples.length===3))
  console.log('my-signs store: 100 signs x 3 examples = '+Math.round(readFileSync(join(dir,'my-signs.json')).length/1024)+' KiB')
})
