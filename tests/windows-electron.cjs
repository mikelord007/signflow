// Empty synthetic document for windows-chromium.mjs, never packaged.
const {app,BrowserWindow}=require('electron')
if(process.platform!=='win32'||process.env.GITHUB_ACTIONS!=='true'||
   process.env.RUNNER_ENVIRONMENT!=='github-hosted')throw Error('Hosted Windows only')
let fixture
app.whenReady().then(async()=>{
  app.setAccessibilitySupportEnabled(true)
  fixture=new BrowserWindow({webPreferences:{contextIsolation:true,sandbox:true,nodeIntegration:false}})
  await fixture.loadURL('about:blank')
  fixture.focus()
})
