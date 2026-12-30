import {bundle,framingWorker} from './bundle.mjs'
import {mkdirSync,readFileSync,writeFileSync,copyFileSync,existsSync,rmSync} from 'node:fs'
import {icons} from './icons.mjs'
if(existsSync('.env'))process.loadEnvFile()
const origin=process.env.SIGNFLOW_ORIGIN||''
if(origin&&(new URL(origin).origin!==origin||!origin.startsWith('https://')))throw Error('Set SIGNFLOW_ORIGIN to an HTTPS origin without a path or trailing slash')
const pkg=JSON.parse(readFileSync('package.json'))
const credits=['react','react-dom','scheduler','lucide-react','@fontsource-variable/inter'].map(n=>n+'\n'+readFileSync('node_modules/'+n+'/LICENSE','utf8')).join('\n\n')
function put(dir,name,data){writeFileSync('dist/'+dir+'/'+name,data)}
for(const dir of ['extension','desktop','web']){
  const path='dist/'+dir
  rmSync(path,{recursive:true,force:true});mkdirSync(path,{recursive:true})
  const web=dir==='web',ext=dir==='extension'
  put(dir,'app.js',await bundle(web,origin))
  copyFileSync('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',path+'/inter.woff2')
  if(dir==='desktop')put(dir,'framing.js',await framingWorker())
  put(dir,'style.css',['style','review','form','phone','lessons','tour',...(dir==='desktop'?['quick-bar','mascot','ink']:[])].map(name=>readFileSync('packages/ui/'+name+'.css','utf8')).join('\n'))
  put(dir,'licenses.txt',dir==='desktop'?credits+'\n\npico facefinder\n'+readFileSync('packages/media/pico/LICENSE','utf8'):credits)
  const prefix=web?'/':'./'
  const csp=web?'':'<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; object-src \'none\'; base-uri \'none\'; style-src \'self\' \'unsafe-inline\'; connect-src \'self\' '+(origin?origin+' https://api.sign-speak.com':ext?'':'https://api.sign-speak.com')+'; media-src \'self\' blob:; img-src \'self\' data:">'
  put(dir,'index.html','<!doctype html><html lang="en"><head><meta charset="utf-8">'+csp+'<meta name="viewport" content="width=device-width, initial-scale=1"><title>SignFlow · Sign in ASL. Write where you work.</title>'+(web?'<link rel="icon" href="/icon32.png">':'')+'<link href="'+prefix+'style.css" rel="stylesheet"></head><body><div id="root"></div>'+(ext?'<script src="./platform.js"></script><script src="./form.js"></script>':'')+'<script src="'+prefix+'app.js"></script></body></html>')
}
const artwork=icons()
if(!origin){
  mkdirSync('release',{recursive:true})
  const asset=(name)=>readFileSync('dist/web/'+name)
  const style=asset('style.css').toString().replace('./inter.woff2','data:font/woff2;base64,'+asset('inter.woff2').toString('base64'))
  const html=asset('index.html').toString().replace('/icon32.png','data:image/png;base64,'+asset('icon32.png').toString('base64'))
    .replace('<link href="/style.css" rel="stylesheet">',()=>'<style>'+style+'</style>')
    .replace('<script src="/app.js"></script>',()=>'<script>'+asset('app.js').toString().replaceAll('</script','<\\/script')+'</script>')
  writeFileSync('release/SignFlow-'+pkg.version+'-Practice.html',html+'\n<!--'+credits.replaceAll('--','–')+'-->')
}
for(const script of ['platform.js','worker.js','form.js','target.js','camera.html','camera.js'])copyFileSync('apps/extension/'+script,'dist/extension/'+script)
put('extension','manifest.json',JSON.stringify({
 manifest_version:3,name:'SignFlow',version:pkg.version,minimum_chrome_version:'116',
 description:'Review English drafts and insert approved text into supported fields. Use selected details for times and product comparisons.',
 permissions:['sidePanel','activeTab','scripting'],host_permissions:origin?[origin+'/*','https://api.sign-speak.com/*']:[],
 icons:artwork,action:{default_title:'Open SignFlow',default_icon:artwork},side_panel:{default_path:'index.html'},
 background:{service_worker:'worker.js'},
 commands:{'open-signflow':{suggested_key:{default:'Ctrl+Shift+Y',mac:'Command+Shift+Y'},description:'Open the SignFlow panel'}}
},null,2))
console.log('Built SignFlow '+pkg.version+(origin?' with camera support':' in offline preview mode'))
