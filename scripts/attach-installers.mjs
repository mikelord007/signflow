import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {appendFileSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {checkedDigest,identify} from '../packages/releases/installers.mjs'

export function targets(version,desktopVersion,release){
  const tag=release?.tag_name??'v'+version
  const match=/^v?(\d+\.\d+\.\d+)(?:-([a-zA-Z0-9.-]+))?$/.exec(tag)
  if(!match||match[1]!==version||version!==desktopVersion)
    throw Error('Release tag, package.json and apps/desktop/package.json must agree')
  // Preserve intentionally partial releases with pre-attached packages or legacy LFS links.
  if(release?.assets.some(asset=>identify(asset.name))||
    /https:\/\/github\.com\/mikelord007\/signflow\/raw\/[a-f0-9]{40}\/SignFlow-[\w.-]+-Setup\.exe/.test(release?.body))return []
  const scope=match[2]?.toLowerCase().split('-')[0]
  const prefix='SignFlow-'+version
  const windows={platform:'windows',os:'windows-2022',name:prefix+'-Setup.exe'}
  const macs=['arm64','x64'].map(arch=>({
    platform:'mac-'+arch,os:arch==='arm64'?'macos-15':'macos-15-intel',name:prefix+'-mac-'+arch+'.zip'
  }))
  if(scope==='windows')return [windows]
  if(scope==='mac'||scope==='macos')return macs
  return [windows,...macs]
}

export function verify(targets,root){
  return targets.map(({name,platform})=>{
    if(!platform||identify(name)?.platform!==platform)throw Error('Invalid package '+name)
    const path=join(root,'release-'+platform,name)
    const hash=checkedDigest(name,readFileSync(path+'.sha256','utf8'))
    const data=readFileSync(path)
    if(!data.length||createHash('sha256').update(data).digest('hex')!==hash)
      throw Error('Checksum mismatch for '+name)
    console.log('Verified '+name)
    return {name,path,hash}
  })
}

const gh=(...args)=>execFileSync('gh',args,{encoding:'utf8'})
export function attach(release,files,run=gh){
  const tag=release.tag_name
  const current=JSON.parse(run('api','repos/{owner}/{repo}/releases/tags/'+tag))
  if(current.id!==release.id||current.draft||current.immutable)
    throw Error('Expected the original published, mutable release')
  const assets=new Map(current.assets.map(asset=>[asset.name,asset]))
  for(const {name,path,hash} of files){
    const binary=assets.get(name)
    const checksum=assets.get(name+'.sha256')
    if(binary&&checksum)continue // The publisher independently checks the remote pair.
    if(!binary&&checksum)throw Error('Unexpected standalone checksum for '+name)
    if(binary){
      // A retry can rebuild different bytes. Recover only from GitHub's digest
      // for the already attached installer, never overwrite a released file.
      const digest=binary.digest?.match(/^sha256:([0-9a-f]{64})$/)?.[1]
      if(!digest||binary.state!=='uploaded')throw Error('Cannot verify existing '+name)
      if(digest!==hash)writeFileSync(path+'.sha256',digest+'  '+name+'\n')
    }else{
      run('release','upload',tag,path)
    }
    run('release','upload',tag,path+'.sha256')
  }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const json=path=>JSON.parse(readFileSync(path,'utf8'))
  const release=json(process.env.GITHUB_EVENT_PATH).release
  if(process.argv[2]==='plan'){
    const matrix=targets(json('package.json').version,json('apps/desktop/package.json').version,release)
    appendFileSync(process.env.GITHUB_OUTPUT,'targets='+JSON.stringify(matrix)+'\n')
  }else if(process.argv[2]==='verify'){
    const files=verify(JSON.parse(process.env.TARGETS),'packages-to-attach')
    if(release)attach(release,files)
    else console.log('Dry run complete. No release or website changes.')
  }else throw Error('Expected plan or verify')
}
