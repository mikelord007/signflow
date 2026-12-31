import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {copyFileSync,cpSync,mkdirSync} from 'node:fs'
import {dirname,resolve} from 'node:path'

// The shipping offline ZIP has no API origin. Use the identical builder and
// archive verifier in a separate directory with a reserved .invalid origin.
// The application never contains a test switch, provider stub or fixture.
export function packageTestBuild(root,origin){
  const at=path=>resolve(root,path)
  for(const name of ['apps/extension','apps/web','packages'])cpSync(name,at(name),{recursive:true})
  mkdirSync(at('scripts'))
  for(const name of ['package.json','scripts/package.ps1'])copyFileSync(name,at(name))
  for(const name of ['react','react-dom','scheduler','lucide-react','@fontsource-variable/inter']){
    const path='node_modules/'+name
    mkdirSync(at(path),{recursive:true})
    copyFileSync(path+'/LICENSE',at(path+'/LICENSE'))
  }
  const font='node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'
  const lucide='node_modules/lucide-react/dist/esm'
  cpSync(lucide,at(lucide),{recursive:true,filter:name=>!name.endsWith('.map')})
  mkdirSync(dirname(at(font)),{recursive:true})
  copyFileSync(font,at(font))
  for(const [exe,args] of [[process.execPath,[resolve('scripts/build.mjs')]],
    ['pwsh',['-NoProfile','-File',at('scripts/package.ps1'),'-ChromeOnly','-SkipBuild']]]){
    const result=spawnSync(exe,args,{cwd:root,windowsHide:true,encoding:'utf8',env:{...process.env,SIGNFLOW_ORIGIN:origin}})
    assert.equal(result.status,0,result.error?.message||result.stderr)
  }
  return at('.work/verified-extension')
}
