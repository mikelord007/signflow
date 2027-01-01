import {bundle,framingWorker,handsWorker} from './bundle.mjs'
import {mkdirSync,readFileSync,writeFileSync,copyFileSync,existsSync,rmSync} from 'node:fs'
import {icons} from './icons.mjs'
if(existsSync('.env'))process.loadEnvFile()
const origin=process.env.SIGNFLOW_ORIGIN||''
if(origin&&(new URL(origin).origin!==origin||!origin.startsWith('https://')))throw Error('Set SIGNFLOW_ORIGIN to an HTTPS origin without a path or trailing slash')
const download=process.env.SIGNFLOW_WINDOWS_DOWNLOAD||''
if(download){
  const url=new URL(download)
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)
    throw Error('Set SIGNFLOW_WINDOWS_DOWNLOAD to a public HTTPS link without credentials, query or fragment')
}
const pkg=JSON.parse(readFileSync('package.json'))
const credits=['react','react-dom','scheduler','lucide-react','@fontsource-variable/inter'].map(n=>n+'\n'+readFileSync('node_modules/'+n+'/LICENSE','utf8')).join('\n\n')
const mediapipe='node_modules/@mediapipe/tasks-vision/'
const handCredits='\n\n@mediapipe/tasks-vision '+JSON.parse(readFileSync(mediapipe+'package.json')).version+
  ' and the MediaPipe Hand Landmarker model (hand_landmarker.task), Apache License 2.0\n'+
  readFileSync(mediapipe+'NOTICE','utf8')+'\n'+readFileSync(mediapipe+'LICENSE','utf8')
function put(dir,name,data){writeFileSync('dist/'+dir+'/'+name,data)}
for(const dir of ['desktop','web']){
  const path='dist/'+dir
  rmSync(path,{recursive:true,force:true});mkdirSync(path,{recursive:true})
  const web=dir==='web'
  put(dir,'app.js',await bundle(web,origin,web?download:''))
  copyFileSync('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',path+'/inter.woff2')
  if(dir==='desktop'){
    put(dir,'framing.js',await framingWorker())
    // My Signs tracks hands on this computer. Ship the tracker, its
    // WebAssembly runtime and the model so it works with no network.
    put(dir,'hands.js',await handsWorker())
    for(const name of ['vision_wasm_internal.js','vision_wasm_internal.wasm'])
      copyFileSync('node_modules/@mediapipe/tasks-vision/wasm/'+name,path+'/'+name)
    copyFileSync('packages/media/hands/hand_landmarker.task',path+'/hand_landmarker.task')
  }
  put(dir,'style.css',['style','review','form','phone','lessons','tour','sign-animation',...(dir==='desktop'?['quick-bar','mascot','ink','desktop','windows','my-signs']:[])].map(name=>readFileSync('packages/ui/'+name+'.css','utf8')).join('\n')+(web?'\n'+readFileSync('apps/web/site.css','utf8'):''))
  put(dir,'licenses.txt',dir==='desktop'?credits+'\n\npico facefinder\n'+readFileSync('packages/media/pico/LICENSE','utf8')+handCredits:credits)
  const prefix=web?'/':'./'
  const csp=web?'':'<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; script-src \'self\' \'wasm-unsafe-eval\'; object-src \'none\'; base-uri \'none\'; style-src \'self\' \'unsafe-inline\'; connect-src \'self\' '+(origin?origin+' https://api.sign-speak.com':'https://api.sign-speak.com')+'; media-src \'self\' blob:; img-src \'self\' data:">'
  put(dir,'index.html','<!doctype html><html lang="en"><head><meta charset="utf-8">'+csp+'<meta name="viewport" content="width=device-width, initial-scale=1"><title>SignFlow · Sign in ASL. '+(web?'Write and control your computer.':'Write where you work.')+'</title>'+(web?'<meta name="description" content="Turn American Sign Language into editable English in the apps you use. Explore SignFlow, Nova and My Signs or try a sample reply in your browser."><link rel="icon" href="/icon32.png">':'')+'<link href="'+prefix+'style.css" rel="stylesheet"></head><body><div id="root"></div><script src="'+prefix+'app.js"></script></body></html>')
}
icons()
{
  mkdirSync('release',{recursive:true})
  const asset=(name)=>readFileSync('dist/web/'+name)
  const practice=origin||download?Buffer.from(await bundle(true,'')):asset('app.js')
  const style=asset('style.css').toString().replace('./inter.woff2','data:font/woff2;base64,'+asset('inter.woff2').toString('base64'))
  const html=asset('index.html').toString().replace('/icon32.png','data:image/png;base64,'+asset('icon32.png').toString('base64'))
    .replace('<link href="/style.css" rel="stylesheet">',()=>'<style>'+style+'</style>')
    .replace('<script src="/app.js"></script>',()=>'<script>'+practice.toString().replaceAll('</script','<\\/script')+'</script>')
  writeFileSync('release/SignFlow-'+pkg.version+'-Practice.html',html+'\n<!--'+credits.replaceAll('--','–')+'-->')
}
console.log('Built SignFlow '+pkg.version+(origin?' with camera support':' in offline preview mode'))
