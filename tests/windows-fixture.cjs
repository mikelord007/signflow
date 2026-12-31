// Loaded by the disposable Windows smoke entry points, never by production.
// Capture only a SignFlow renderer on a runner using a synthetic camera.
const {app}=require('electron')
const assert=require('node:assert/strict')
const {mkdirSync,writeFileSync}=require('node:fs')
const {resolve}=require('node:path')

module.exports=async function capture(win,state){
  assert(process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted')
  assert(app.commandLine.hasSwitch('use-fake-device-for-media-stream'))
  assert(win.isVisible()&&win.webContents.getURL().startsWith('app://signflow/'))
  const dir=resolve(process.env.GITHUB_WORKSPACE,'release/windows-fixtures')
  mkdirSync(dir,{recursive:true})
  await new Promise(done=>setTimeout(done,250))
  const image=await win.webContents.capturePage()
  assert(!image.isEmpty()&&win.isVisible())
  writeFileSync(resolve(dir,'fixture-'+process.arch+'-'+state+'.png'),image.toPNG())
}
