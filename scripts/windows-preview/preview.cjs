'use strict'
// Runs under the Node runtime already installed with SignFlow. No downloads,
// registry changes, shell commands, edits to the installation or profile copy.
const fs = require('node:fs')
const path = require('node:path')
const {createHash} = require('node:crypto')
const {spawn} = require('node:child_process')
const {join} = path
const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const fileAt = (dir, name) => {
  if (!/^[\w.-]+(?:\/[\w.-]+)*$/.test(name) || name.split('/').some(p => p === '..' || p === '.')) throw Error('Invalid file name.')
  const file = join(dir, name)
  if (!fs.lstatSync(file).isFile()) throw Error('Expected a regular file for '+name)
  return file
}
function stage(local, kit, arch) {
  if (!path.isAbsolute(local)) throw Error('Windows local application data is unavailable.')
  const base = join(local, 'Programs', 'SignFlow')
  const installed = JSON.parse(fs.readFileSync(fileAt(base,'resources/app/package.json'),'utf8'))
  if (installed.name !== 'signflow' || !['0.6.3','0.7.0'].includes(installed.version) ||
      fs.readFileSync(fileAt(base,'version'),'utf8').trim() !== '32.3.3')
    throw Error('This preview needs the SignFlow 0.6.3 or 0.7.0 Windows runtime.')
  const {build,files} = JSON.parse(fs.readFileSync(fileAt(kit,'manifest.json'),'utf8'))
  if (!/^[0-9a-f]{7,40}$/.test(build)) throw Error('Invalid preview build.')
  const pins = JSON.parse(fs.readFileSync(fileAt(kit,'desktop-node.json'),'utf8'))
  if (hash(fileAt(base,'resources/service/node.exe')) !== pins[arch]?.exe ||
      hash(fileAt(base,'resources/service/LICENSE')) !== pins.license) throw Error('Unexpected SignFlow service runtime.')
  const natives = ['SignFlow.exe','chrome_100_percent.pak','chrome_200_percent.pak','d3dcompiler_47.dll',
    'ffmpeg.dll','icudtl.dat','libEGL.dll','libGLESv2.dll','LICENSE','LICENSES.chromium.html',
    'resources.pak',...['snapshot_blob.bin','v8_context_snapshot.bin'].filter(name=>fs.existsSync(join(base,name))),'version','vk_swiftshader.dll',
    'vk_swiftshader_icd.json','vulkan-1.dll','resources/service/node.exe','resources/service/LICENSE',
    ...['SignFlowTarget','SignFlowSource','SignFlowLocate','SignFlowCaps','LegacyConfig'].map(name=>'resources/app/'+name+'.exe'),
    ...fs.readdirSync(join(base,'locales')).filter(name=>/^[\w-]+\.pak$/.test(name)).map(name=>'locales/'+name)]
  const items = natives.map(name=>[name,fileAt(base,name)])
  for (const [name,digest] of Object.entries(files)) {
    if (!/^resources\/(app\/[\w.-]+|service\/service\.mjs)$/.test(name)) throw Error('Unexpected preview file.')
    const source = fileAt(kit,name)
    if (hash(source) !== digest) throw Error('Damaged preview. Extract the ZIP again.')
    items.push([name,source])
  }
  const dest = join(local,'SignFlow Preview '+build)
  if (fs.existsSync(dest)) {
    if (!fs.lstatSync(dest).isDirectory()) throw Error('Invalid preview directory.')
    for (const [name,source] of items)
      if (hash(fileAt(dest,name)) !== hash(source)) throw Error('The preview copy has changed. Move the old preview folder aside and retry.')
  } else {
    const temp = fs.mkdtempSync(dest+'-')
    try {
      for (const [name,source] of items) {
        const target = join(temp,name)
        fs.mkdirSync(path.dirname(target),{recursive:true})
        fs.copyFileSync(source,target,fs.constants.COPYFILE_EXCL)
      }
      fs.renameSync(temp,dest)
    } catch (error) {
      fs.rmSync(temp,{recursive:true,force:true})
      throw error
    }
  }
  return dest
}
module.exports = {stage}
if (require.main === module) {
  try {
    const folder = stage(process.env.LOCALAPPDATA,__dirname,process.arch)
    const profile = join(process.env.APPDATA,path.basename(folder))
    fs.mkdirSync(profile,{recursive:true})
    const child = spawn(join(folder,'SignFlow.exe'),['--user-data-dir='+profile],{
      cwd:folder,detached:true,stdio:'ignore'
    })
    child.once('error',error=>{console.error(error.message);process.exitCode=1})
    child.once('spawn',()=>child.unref())
  } catch (error) {
    console.error('Could not open the preview.',error.message)
    console.error('You can still open Browser Preview.html to try the UI.')
    process.exitCode=1
  }
}
