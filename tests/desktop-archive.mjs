// Verify a non-solid, zlib NSIS installer without launching it or writing extracted files.
import {createReadStream, readFileSync, readdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {Readable} from 'node:stream'
import {crc32,createInflateRaw} from 'node:zlib'
import assert from 'node:assert/strict'

const [installer, stage] = process.argv.slice(2)
const exe = readFileSync(installer)
const start = exe.indexOf(Buffer.from('efbeadde4e756c6c736f6674496e7374', 'hex')) - 4
assert.equal(exe.subarray(0,2).toString(), 'MZ')
assert(start >= 512 && exe.readUInt32LE(start+24) === exe.length - start, 'Invalid NSIS header')
assert.equal(crc32(exe.subarray(512,-4)), exe.readUInt32LE(exe.length-4), 'Invalid NSIS checksum')
async function digest(stream) {
  const hash = createHash('sha256')
  for await (const chunk of stream) hash.update(chunk)
  return hash.digest('hex')
}
const contents = new Set()
let offset = start+28
while (offset < exe.length-4) {
  const length = exe.readUInt32LE(offset)
  offset += 4
  const data = exe.subarray(offset,offset+(length & 0x7fffffff))
  offset += data.length
  const blocks = Readable.from([data])
  contents.add(await digest(length >>> 31 ? blocks.pipe(createInflateRaw()) : blocks))
}
assert.equal(offset,exe.length-4, 'Truncated NSIS archive')
const files = readdirSync(stage,{recursive:true,withFileTypes:true}).filter(f=>f.isFile())
assert(files.some(f=>f.name==='SignFlowTarget.exe') && files.some(f=>f.name==='SignFlow.exe'))
for (const file of files) {
  const hash = await digest(createReadStream(join(file.parentPath,file.name)))
  assert(contents.has(hash), 'Installer missing staged payload for '+file.name)
}
console.log('NSIS checksum and '+files.length+' Windows payloads verified.')
