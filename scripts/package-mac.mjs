// Private, ad-hoc signed test builds. Run on the target Mac architecture
// after npm ci, the renderer build and compilation of the Swift helpers in dist/mac.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {accessSync,constants,copyFileSync,lstatSync,mkdirSync,mkdtempSync,readdirSync,
  readFileSync,renameSync,rmSync,writeFileSync} from 'node:fs'
import {basename,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {signingOrigin} from './desktop-origin.mjs'
import {desktopIcon} from './icons.mjs'

const identifier='org.signflow.desktop'
const renderer=['index.html','app.js','framing.js','style.css','inter.woff2','licenses.txt','icon.ico',
  'hands.js','vision_wasm_internal.js','vision_wasm_internal.wasm','hand_landmarker.task']
const desktop=['package.json','start.cjs','main.cjs','preload.cjs','mac.cjs','guard.cjs',
  'shortcuts.cjs','mascot.cjs','local-proxy.cjs','service-client.cjs','screen-context.cjs',
  'context-resolver.cjs','context-protocol.mjs','context-source.cjs','dive.cjs','ink.cjs','nova.cjs','my-signs.cjs']
const forbidden=/s8k_(?:sk|ak)_|sk-proj-[A-Za-z0-9_-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY|Bearer\s+[a-zA-Z0-9_.-]{16,}|X-Amz-Signature=|OPENAI_(?:FLOW_DIVE|API)_KEY|SIGN_SPEAK_API_KEY|SIGNFLOW_(?:JUDGE|ACCESS)_CODE|SyntheticCamera|packaged-camera\.invalid|window\.fixture|use-fake-device-for-media-stream|--signflow-(?:mock|test|fake)|desktop-(?:live-)?smoke|SIGNFLOW_COMET_TEST/i

function checkedBytes(path){
  assert(lstatSync(path).isFile(),'Expected regular file '+path)
  const bytes=readFileSync(path)
  for(const [encoding,offset] of [['latin1',0],['utf16le',0],['utf16le',1]]){
    assert(!forbidden.test(bytes.toString(encoding,offset)),'Possible secret or test fixture in '+basename(path))
  }
  return bytes
}

// Never copy the checkout, a user profile, or the entire build directory.
export function stageApp(target,origin){
  mkdirSync(target)
  for(const [dir,names] of [['dist/desktop',renderer],['apps/desktop',desktop]]){
    for(const name of names)writeFileSync(join(target,name),checkedBytes(join(dir,name)))
  }
  writeFileSync(join(target,'signing-origin.txt'),origin)
  writeFileSync(join(target,'icon.png'),desktopIcon(256))
}

export function verifyApp(target,version,origin){
  const names=[...renderer,...desktop,'signing-origin.txt','icon.png']
  assert.deepEqual(readdirSync(target).sort(),names.sort(),'Unexpected or missing application files')
  for(const name of names){
    const bytes=checkedBytes(join(target,name))
    if(name==='signing-origin.txt')assert(bytes.equals(Buffer.from(origin)),'Unexpected signing origin')
    if(name==='start.cjs')assert(bytes.toString().trim()==="require('./main.cjs').start()",'Unexpected entry point')
    if(name==='package.json'){
      const pkg=JSON.parse(bytes)
      assert(pkg.main==='start.cjs'&&pkg.productName==='SignFlow'&&pkg.version===version,'Invalid desktop package')
    }
  }
}

function run(command,...args){
  return execFileSync('/usr/bin/'+command,args,{encoding:'utf8'}).trim()
}
function sign(file,...options){
  run('codesign','--force','--sign','-','--timestamp=none',...options,file)
}
function brand(bundle,original,name,id,version){
  const contents=join(bundle,'Contents')
  renameSync(join(contents,'MacOS',original),join(contents,'MacOS',name))
  const plist=join(contents,'Info.plist')
  const info=JSON.parse(run('plutil','-convert','json','-o','-',plist))
  Object.assign(info,{CFBundleName:name,CFBundleDisplayName:name,CFBundleIdentifier:id,
    CFBundleExecutable:name,CFBundleShortVersionString:version,CFBundleVersion:version})
  if(name==='SignFlow'){
    // Electron's integrity entry covers only the removed default_app.asar.
    for(const key of ['ElectronAsarIntegrity','NSMicrophoneUsageDescription','NSBluetoothAlwaysUsageDescription',
      'NSBluetoothPeripheralUsageDescription','NSAppTransportSecurity'])delete info[key]
    Object.assign(info,{
      CFBundleIconFile:'SignFlow.icns',LSApplicationCategoryType:'public.app-category.productivity',
      LSMinimumSystemVersion:'13.0',
      NSScreenCaptureUsageDescription:'SignFlow reads text in the screen area you choose. Images stay on your Mac.',
      NSCameraUsageDescription:'SignFlow uses the camera to preview your signing and send video for translation when you start a take.',
      NSAccessibilityUsageDescription:'SignFlow checks the focused text field and inserts your translation at the selected position.'
    })
  }
  writeFileSync(plist,JSON.stringify(info))
  run('plutil','-convert','xml1',plist)
}

function buildIcon(work,resources){
  const set=join(work,'SignFlow.iconset')
  mkdirSync(set)
  const sizes=new Map()
  for(const size of [16,32,128,256,512]){
    for(const scale of [1,2]){
      const pixels=size*scale
      if(!sizes.has(pixels))sizes.set(pixels,desktopIcon(pixels))
      const file='icon_'+size+'x'+size+(scale===2?'@2x':'')+'.png'
      writeFileSync(join(set,file),sizes.get(pixels))
    }
  }
  run('iconutil','-c','icns','-o',join(resources,'SignFlow.icns'),set)
}

// Sign nested code inside-out. Do not enable hardened runtime, add broad
// entitlements or use --deep to sign the app with the same options everywhere.
function signFrameworks(frameworks,version){
  const electron=join(frameworks,'Electron Framework.framework/Versions/A')
  for(const file of readdirSync(join(electron,'Libraries'))){
    if(file.endsWith('.dylib'))sign(join(electron,'Libraries',file))
  }
  sign(join(electron,'Helpers/chrome_crashpad_handler'))
  sign(join(frameworks,'Squirrel.framework/Versions/A/Resources/ShipIt'))
  for(const file of readdirSync(frameworks)){
    if(file.endsWith('.framework'))sign(join(frameworks,file))
  }
  for(const kind of ['','GPU','Plugin','Renderer']){
    const suffix=' Helper'+(kind?' ('+kind+')':'')
    const name='SignFlow'+suffix
    const bundle=join(frameworks,name+'.app')
    renameSync(join(frameworks,'Electron'+suffix+'.app'),bundle)
    brand(bundle,'Electron'+suffix,name,identifier+'.helper'+(kind?'.'+kind:''),version)
    sign(bundle)
  }
}

function verifyBundle(bundle,arch,version,origin){
  const contents=join(bundle,'Contents')
  for(const name of ['SignFlow','SignFlowAX','SignFlowVision','SignFlowLocate','SignFlowNova']){
    const path=join(contents,'MacOS',name)
    accessSync(path,constants.X_OK)
    assert.equal(run('lipo','-archs',path),arch,'Wrong architecture for '+name)
    run('codesign','--verify','--strict',path)
  }
  run('codesign','--verify','--deep','--strict',bundle)
  const info=JSON.parse(run('plutil','-convert','json','-o','-',join(contents,'Info.plist')))
  assert(info.CFBundleIdentifier===identifier&&info.CFBundleVersion===version&&info.CFBundleExecutable==='SignFlow')
  assert(info.NSCameraUsageDescription&&info.NSAccessibilityUsageDescription&&info.NSScreenCaptureUsageDescription&&!info.NSMicrophoneUsageDescription)
  verifyApp(join(contents,'Resources/app'),version,origin)
}

function packageMac(){
  const arch={x64:'x86_64',arm64:'arm64'}[process.arch]
  assert(process.platform==='darwin'&&arch,'Use a native Intel or Apple silicon Mac to package SignFlow')
  process.chdir(join(import.meta.dirname,'..'))
  const {version,devDependencies}=JSON.parse(readFileSync('package.json'))
  assert(/^\d+\.\d+\.\d+$/.test(version),'Invalid macOS bundle version')
  const origin=signingOrigin()
  const dist='node_modules/electron/dist'
  assert.equal(readFileSync(join(dist,'version'),'utf8').trim().replace(/^v/,''),devDependencies.electron)
  const stage='release/mac-'+process.arch
  for(const dir of ['release',stage]){
    mkdirSync(dir,{recursive:true})
    assert(lstatSync(dir).isDirectory(),'Refusing to package through a linked directory')
  }
  const work=mkdtempSync('release/.mac-')
  try{
    const bundle=join(work,'SignFlow.app')
    const contents=join(bundle,'Contents'),resources=join(contents,'Resources')
    run('ditto','--norsrc',join(dist,'Electron.app'),bundle)
    rmSync(join(resources,'default_app.asar'))
    rmSync(join(resources,'electron.icns'))
    for(const license of ['LICENSE','LICENSES.chromium.html'])copyFileSync(join(dist,license),join(resources,license))
    stageApp(join(resources,'app'),origin)
    buildIcon(work,resources)
    brand(bundle,'Electron','SignFlow',identifier,version)
    for(const name of ['SignFlowAX','SignFlowVision','SignFlowLocate','SignFlowNova']){
      const helper=join(contents,'MacOS',name)
      writeFileSync(helper,checkedBytes(join('dist/mac',name)),{mode:0o755,flag:'wx'})
      sign(helper,'--identifier',identifier+'.'+name.toLowerCase())
    }
    signFrameworks(join(contents,'Frameworks'),version)
    sign(bundle)
    verifyBundle(bundle,arch,version,origin)

    // Exercise the exact archive that will ship, including executable bits,
    // framework symlinks and signatures. Use this extracted copy for smoke tests.
    const zip='SignFlow-'+version+'-mac-'+process.arch+'.zip'
    const archive=join(work,zip)
    run('ditto','-c','-k','--norsrc','--keepParent',bundle,archive)
    const extracted=join(work,'unpacked')
    run('ditto','-x','-k',archive,extracted)
    const app=join(extracted,'SignFlow.app')
    verifyBundle(app,arch,version,origin)
    const digest=createHash('sha256').update(readFileSync(archive)).digest('hex')
    writeFileSync(archive+'.sha256',digest+'  '+zip+'\n')
    rmSync(join(stage,'SignFlow.app'),{recursive:true,force:true})
    renameSync(app,join(stage,'SignFlow.app'))
    for(const file of [zip,zip+'.sha256'])renameSync(join(work,file),join('release',file))
    console.log('Verified private ad-hoc build release/'+zip)
  }finally{rmSync(work,{recursive:true,force:true})}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)packageMac()
