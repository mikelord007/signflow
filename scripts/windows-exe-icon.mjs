// Brand the staged Electron executable before it is packaged or signed.
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {Data,NtExecutable,NtExecutableResource,Resource} from 'resedit'

const stage=process.argv[2]
const path=join(stage,'SignFlow.exe')
const file=Data.IconFile.from(readFileSync(join(stage,'resources/app/icon.ico')))
const exe=NtExecutable.from(readFileSync(path))
const resources=NtExecutableResource.from(exe)
const groups=Resource.IconGroupEntry.fromEntries(resources.entries)
if(groups.length!==1||!file.icons.length)throw Error('Unexpected Electron or SignFlow icon resources')
const [{id,lang}]=groups
Resource.IconGroupEntry.replaceIconsForResource(resources.entries,id,lang,file.icons.map(icon=>icon.data))
resources.outputResource(exe)
writeFileSync(path,new Uint8Array(exe.generate()))
