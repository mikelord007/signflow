// Build only the local broker and its ESM dependencies. Keep Node built-ins
// external and never substitute credentials from the build environment.
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {isBuiltin} from 'node:module'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {buildSync} from 'esbuild'

export function serviceBundle(){
  const {metafile,outputFiles}=buildSync({
    absWorkingDir:fileURLToPath(new URL('../',import.meta.url)),
    entryPoints:['apps/desktop/service.mjs'],outfile:'service.mjs',bundle:true,
    platform:'node',target:'node22',format:'esm',packages:'external',write:false,metafile:true
  })
  assert.equal(outputFiles.length,1)
  for(const path of Object.keys(metafile.inputs)){
    assert(/^apps\/(?:api|desktop)\/[\w-]+\.mjs$/.test(path),'Unexpected desktop service source: '+path)
  }
  for(const dependency of metafile.outputs['service.mjs'].imports){
    assert(dependency.external&&isBuiltin(dependency.path),'Unexpected desktop service dependency: '+dependency.path)
  }
  return Buffer.from(outputFiles[0].contents)
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  writeFileSync(process.argv[2],serviceBundle())
}
