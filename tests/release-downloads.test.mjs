import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {authorized} from '../api/publish.mjs'
import {sources,sync} from '../scripts/publish-installers.mjs'
import {initial,identify,updates,checkedDigest} from '../packages/releases/installers.mjs'
import {publish} from '../packages/releases/catalog.mjs'

const names=['SignFlow-0.8.0-Setup.exe','SignFlow-0.8.0-mac-arm64.zip','SignFlow-0.8.0-mac-x64.zip']
const data=Buffer.from('installer fixture')
const hash=createHash('sha256').update(data).digest('hex')
const release={tag_name:'v0.8.0',published_at:'2027-02-01T12:00:00Z',assets:names.flatMap((name,i)=>[
  {name,id:i*2+1},{name:name+'.sha256',id:i*2+2}])}
const read=({name})=>({data,checksum:hash+'  '+name+'\r\n'})
const entry=name=>({name,hash,size:data.length})
const info={tag:release.tag_name,published:Date.parse(release.published_at),files:names.map(entry)}

test('only trusted main publisher jobs can request release uploads',()=>{
  const repository='mikelord007/signflow'
  const claims={repository,repository_id:'1509989678',job_workflow_ref:repository+'/.github/workflows/publish-installers.yml@refs/heads/main',
    event_name:'release',ref:'refs/tags/v0.8.0'}
  assert(authorized(claims,info.tag))
  assert(!authorized(claims,'v0.8.1'))
  for(const bad of [{repository:'some/fork'},{repository_id:'123'},{job_workflow_ref:'other'},{event_name:'pull_request'}])
    assert(!authorized({...claims,...bad},info.tag))
  assert(authorized({...claims,event_name:'workflow_dispatch',ref:'refs/heads/main'},info.tag))
})

test('recognizes existing commit-pinned LFS previews and standard installers only',()=>{
  const name='SignFlow-0.7.0-c506189-x64-Setup.exe',commit='d'.repeat(40)
  const body='[Windows](https://github.com/mikelord007/signflow/raw/'+commit+'/'+name+')'
  const linked={...release,assets:[],body}
  assert.deepEqual(sources(linked),[{commit,name}])
  assert.throws(()=>sources({...linked,body:body.replace('mikelord007','someone')}))
  assert.throws(()=>sources({...release,draft:true}))
  assert.throws(()=>sources({...release,assets:release.assets.slice(1,3)}),/Missing checksum/)
  for(const invalid of ['SignFlow-0.8.0-Owner-Setup.zip','../'+name,'other.exe','SignFlow-0.8.0-evidence.zip'])
    assert.equal(identify(invalid),null)
  assert.equal(identify('SignFlow-0.8.0-x64-Setup.exe').platform,'windows')
  assert.throws(()=>checkedDigest(name,hash+'  other.exe'))
  assert.throws(()=>updates(initial,{...info,tag:'v0.9.0'}))
  assert.throws(()=>updates(initial,{...info,files:[entry(names[0]),entry(names[0])]}))
})

test('all platforms verified before one conditional switch, with independent version order',async()=>{
  let state=initial,writes=0
  const verified=new Set()
  const storage={
    catalog:async()=>({current:state,etag:'revision-1'}),
    prepare:async({path})=>({path}),
    finish:async({path})=>assert(verified.has(path)),
    put:async(path,body,options)=>{
      assert.equal(options.ifMatch,'revision-1')
      state=JSON.parse(body);writes++
    }
  }
  const request=(action,metadata)=>publish(action,metadata,storage)
  const transfer=async({path},bytes)=>{assert.equal(bytes,data);verified.add(path)}
  const windowsOnly={...release,assets:release.assets.slice(0,2)}
  assert.deepEqual(await sync(windowsOnly,read,request,transfer),{updated:['windows']})
  assert.deepEqual(state['mac-arm64'],initial['mac-arm64'])
  assert.deepEqual(await sync(release,read,request,transfer),{updated:['mac-arm64','mac-x64']})
  assert.equal(writes,2)
  assert.equal(verified.size,3)
  assert.deepEqual(await sync(release,read,request,transfer),{updated:[]})
  assert.equal(writes,2)
  assert.deepEqual(updates(state,{...info,published:info.published-1}),{})
  assert.deepEqual(updates(state,{tag:'v0.7.0',published:info.published+1,files:[entry('SignFlow-0.7.0-Setup.exe')]}),{})
  assert.equal(Object.keys(updates(state,{...info,published:info.published+1})).length,3)
})

test('corrupt binaries, failed uploads and incomplete storage leave all existing links alone',async()=>{
  let requests=0
  await assert.rejects(sync(release,f=>({...read(f),data:Buffer.from('bad')}),()=>requests++),/Checksum mismatch/)
  assert.equal(requests,0)
  await assert.rejects(sync(release,read,async action=>{
    assert.equal(action,'prepare');return {uploads:[{path:'a/'+names[0]}]}
  },async()=>{throw Error('connection failed')}),/connection failed/)
  let wrote=false
  await assert.rejects(publish('publish',info,{
    catalog:async()=>({current:initial}),
    finish:async file=>{if(file.name===names[2])throw Error('missing file')},
    put:async()=>{wrote=true}
  }),/missing file/)
  assert.equal(wrote,false)
})
