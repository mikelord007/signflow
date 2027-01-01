import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,basename} from 'node:path'
import {targets,verify,attach} from '../scripts/attach-installers.mjs'
import {sync} from '../scripts/publish-installers.mjs'

const version='0.8.0'
const release={id:25,tag_name:'v0.8.0',assets:[],published_at:'2027-02-03T10:00:00Z'}
const all=targets(version,version,release)
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
function stage(t){
  const root=mkdtempSync(join(tmpdir(),'signflow-assets-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  for(const {platform,name} of all){
    const dir=join(root,'release-'+platform)
    mkdirSync(dir)
    writeFileSync(join(dir,name),platform)
    writeFileSync(join(dir,name+'.sha256'),hash(platform)+'  '+name+'\r\n')
    writeFileSync(join(dir,'SignFlow-0.8.0-Owner-Setup.zip'),'private')
  }
  return root
}

test('release plan matches the tagged version and respects narrower releases',()=>{
  const plan=tag_name=>targets(version,version,{...release,tag_name}).map(t=>t.platform)
  assert.deepEqual(plan('v0.8.0'),['windows','mac-arm64','mac-x64'])
  assert.deepEqual(plan('0.8.0-rc.1'),plan('v0.8.0'))
  assert.deepEqual(plan('v0.8.0-windows-abcd123'),['windows'])
  assert.deepEqual(plan('v0.8.0-mac'),['mac-arm64','mac-x64'])
  assert.deepEqual(targets(version,version),all)
  assert.deepEqual(targets(version,version,{...release,assets:[{name:all[0].name}]}),[])
  assert.throws(()=>plan('v0.9.0'))
  assert.throws(()=>plan('latest'))
  assert.throws(()=>targets(version,'0.7.0',release))
})

test('the six verified files feed the website publisher without exposing extra artifacts',async t=>{
  const files=verify(all,stage(t))
  const uploaded=new Map()
  const current=()=>({...release,assets:[...uploaded.keys()].map((name,id)=>({name,id:id+1}))})
  const run=(...args)=>{
    if(args[0]==='api')return JSON.stringify(current())
    assert.deepEqual(args.slice(0,3),['release','upload',release.tag_name])
    const name=basename(args[3])
    assert(!uploaded.has(name))
    uploaded.set(name,readFileSync(args[3]))
  }
  attach(release,files,run)
  attach(release,files,run)
  assert.deepEqual([...uploaded.keys()],all.flatMap(({name})=>[name,name+'.sha256']))
  const result=await sync(current(),({name})=>({data:uploaded.get(name),checksum:uploaded.get(name+'.sha256')}),
    (action,info)=>action==='prepare'?{uploads:[]}:info.files.map(f=>f.name))
  assert.deepEqual(result,all.map(t=>t.name))
})

test('a damaged or missing package blocks every upload',t=>{
  const root=stage(t)
  const last=verify(all,root).at(-1)
  let calls=0
  writeFileSync(last.path,'wrong')
  assert.throws(()=>attach(release,verify(all,root),()=>calls++),/Checksum mismatch/)
  rmSync(last.path+'.sha256')
  assert.throws(()=>attach(release,verify(all,root),()=>calls++),/ENOENT/)
  assert.equal(calls,0)
})

test('retry keeps an existing installer and recovers its own digest after a partial upload',t=>{
  const files=verify(all.slice(0,1),stage(t))
  const [{name,path}]=files
  const existing={name,state:'uploaded',digest:'sha256:'+hash('previous build')}
  const uploaded=[]
  attach(release,files,(...args)=>{
    if(args[0]==='api')return JSON.stringify({...release,assets:[existing]})
    uploaded.push(args[3])
  })
  assert.deepEqual(uploaded,[path+'.sha256'])
  assert.equal(readFileSync(path+'.sha256','utf8'),hash('previous build')+'  '+name+'\n')
  for(const changed of [{immutable:true},{draft:true},{id:26},{assets:[{name}]},{assets:[{name:name+'.sha256'}]}])
    assert.throws(()=>attach(release,files,()=>JSON.stringify({...release,...changed})))
})
