// Verify a non-solid, zlib NSIS installer without launching or extracting it.
import {closeSync,createReadStream,fstatSync,openSync,readFileSync,readSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {basename,join,relative} from 'node:path'
import {crc32,createInflateRaw} from 'node:zlib'
import assert from 'node:assert/strict'
import {Data} from 'resedit'
import {installerArt} from '../scripts/icons.mjs'
import {auditPayload} from '../scripts/desktop-payload.mjs'
import {signingOrigin} from '../scripts/desktop-origin.mjs'
import nodePins from '../scripts/desktop-node.json' with {type:'json'}

const [installer,...stages]=process.argv.slice(2)
assert(stages.length===1||stages.length===3,'Expected installer stage [stage-ia32 stage-arm64]')
const machines={x64:0x8664,ia32:0x14c,arm64:0xaa64}
const singleArch=basename(stages[0]).match(/^stage-(ia32|arm64)$/)?.[1]||'x64'
const arches=stages.length===3?['x64','ia32','arm64']:[singleArch]

function read(fd,offset,size){
  const data=Buffer.alloc(size)
  assert.equal(readSync(fd,data,0,size,offset),size,'Truncated binary header')
  return data
}

const icons=Data.IconFile.from(readFileSync(join(stages[0],'resources/app/icon.ico'))).icons
assert.deepEqual(icons.map(icon=>icon.data.width),[16,20,24,32,40,48,64,128,256])
function checkIcons(bytes,path){
  for(const {data} of icons)assert(bytes.includes(Buffer.from(data.bin)),path+' missing '+data.width+'px SignFlow icon')
}

function checkPE(path,arch,helper){
  const fd=openSync(path,'r')
  try{
    const mz=read(fd,0,64)
    assert.equal(mz.readUInt16LE(),0x5a4d,path)
    const pe=mz.readUInt32LE(60)
    const header=read(fd,pe,24)
    assert.equal(header.readUInt32LE(),0x4550,path)
    const machine=header.readUInt16LE(4)
    if(!helper){
      assert.equal(machine,machines[arch],'Expected '+arch+' runtime: '+path)
      if(basename(path)==='SignFlow.exe'){
        const table=pe+24+header.readUInt16LE(20)
        let resources
        for(let i=0;i<header.readUInt16LE(6);i++){
          const section=read(fd,table+i*40,40)
          if(section.toString('ascii',0,5)==='.rsrc')resources=read(fd,section.readUInt32LE(20),section.readUInt32LE(16))
        }
        assert(resources,'Missing executable resources')
        checkIcons(resources,path)
      }
      return
    }
    // An AnyCPU executable is PE32 with an IL-only CLR header, without
    // either 32BITREQUIRED or 32BITPREFERRED. A native x86 PE is insufficient.
    assert.equal(machine,machines.ia32,'Expected AnyCPU helper: '+path)
    const optional=read(fd,pe+24,header.readUInt16LE(20))
    assert.equal(optional.readUInt16LE(),0x10b,path)
    const rva=optional.readUInt32LE(96+14*8) // COM descriptor directory
    const sections=header.readUInt16LE(6)
    assert(sections>0&&sections<=96&&rva>0,'Missing CLR header: '+path)
    for(let i=0;i<sections;i++){
      const section=read(fd,pe+24+optional.length+i*40,40)
      const delta=rva-section.readUInt32LE(12)
      if(delta<0||delta+20>section.readUInt32LE(16))continue
      const clr=read(fd,section.readUInt32LE(20)+delta,20)
      assert.equal(clr.readUInt32LE(16)&0x20003,1,'Expected IL-only AnyCPU helper: '+path)
      return
    }
    assert.fail('Invalid CLR address: '+path)
  }finally{closeSync(fd)}
}

async function digest(stream){
  const hash=createHash('sha256')
  for await(const chunk of stream)hash.update(chunk)
  return hash.digest('hex')
}

// Stream both passes. The installer and the three uncompressed Electron
// runtimes are each much larger than the small metadata we need to retain.
async function archiveContents(){
  const fd=openSync(installer,'r')
  try{
    const size=fstatSync(fd).size
    const stub=read(fd,0,Math.min(size,1024*1024))
    const start=stub.indexOf(Buffer.from('efbeadde4e756c6c736f6674496e7374','hex'))-4
    assert.equal(stub.readUInt16LE(),0x5a4d)
    assert(start>=512&&stub.readUInt32LE(start+24)===size-start,'Invalid NSIS header')
    checkIcons(stub.subarray(0,start),installer)
    let checksum=0
    for await(const chunk of createReadStream(installer,{start:512,end:size-5}))checksum=crc32(chunk,checksum)
    assert.equal(checksum,read(fd,size-4,4).readUInt32LE(),'Invalid NSIS checksum')
    const contents=new Set()
    let offset=start+28
    while(offset<size-4){
      const block=read(fd,offset,4).readUInt32LE()
      offset+=4
      const length=block&0x7fffffff
      assert(offset+length<=size-4,'Truncated NSIS block')
      if(length){
        const input=createReadStream(installer,{start:offset,end:offset+length-1,highWaterMark:256*1024})
        contents.add(await digest(block>>>31?input.pipe(createInflateRaw({chunkSize:256*1024})):input))
      }else contents.add(createHash('sha256').digest('hex'))
      offset+=length
    }
    assert.equal(offset,size-4,'Truncated NSIS archive')
    return contents
  }finally{closeSync(fd)}
}

// The universal build must reflect the selected deployment exactly. A later
// local install may verify a single stage without the build-time environment.
const expectedOrigin=stages.length===3?signingOrigin():undefined
const contents=await archiveContents()
for(const [name,bmp] of Object.entries(installerArt())){
  assert(contents.has(createHash('sha256').update(bmp).digest('hex')),'Missing installer artwork: '+name)
}
for(const [i,stage] of stages.entries()){
  const arch=arches[i]
  const files=auditPayload(stage,expectedOrigin)
  if(stages.length===3){
    // The renderer shipped on every architecture must be exactly the
    // production output. Checking only the installer against staging would
    // miss a stale build copied to both.
    const root=join(stage,'resources/app')
    const read=name=>readFileSync(join(root,name))
    for(const name of ['app.js','style.css','index.html','framing.js','inter.woff2','icon.ico']){
      assert(read(name).equals(readFileSync(new URL('../dist/desktop/'+name,import.meta.url))),'Renderer mismatch: '+arch+' '+name)
    }
    assert(read('app.js').includes('sfStatus')&&read('style.css').includes('.sfDesktop'),
      'Expected the Status at a Glance renderer')
    assert.equal(JSON.parse(read('package.json')).version,JSON.parse(readFileSync(new URL('../package.json',import.meta.url))).version)
  }
  const required=new Set(['SignFlow.exe','ffmpeg.dll','libEGL.dll','libGLESv2.dll',
    'd3dcompiler_47.dll','vk_swiftshader.dll','vulkan-1.dll','resources/service/node.exe'])
  for(const file of files){
    const path=join(file.parentPath,file.name)
    const name=relative(stage,path).replaceAll('\\','/')
    if(required.delete(name))checkPE(path,arch,false)
    if(name.endsWith('.exe')&&name.startsWith('resources/app/'))checkPE(path,arch,true)
    const hash=await digest(createReadStream(path))
    if(name==='resources/service/node.exe')assert.equal(hash,nodePins[arch].exe,'Unverified Node.js binary')
    if(name==='resources/service/LICENSE')assert.equal(hash,nodePins.license,'Incorrect Node.js license')
    assert(contents.has(hash),'Installer missing '+arch+' payload: '+name)
  }
  assert.deepEqual([...required],[],'Missing '+arch+' runtime files')
  console.log('NSIS checksum and '+files.length+' '+arch+' payload files verified.')
}
