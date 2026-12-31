// Run from the repository root after npm ci and npm run build. ZIP the output
// directory with its contents at the root. This preview targets UI 9ab6aae.
import {mkdirSync,copyFileSync,writeFileSync,readFileSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {createHash} from 'node:crypto'
import {serviceBundle} from '../desktop-service.mjs'
import {signingOrigin} from '../desktop-origin.mjs'
const build='9ab6aae'
const kit=process.argv[2]
if(!kit)throw Error('Provide a new output directory')
mkdirSync(kit)
const files={}
function add(name,data){
  const target=join(kit,name)
  mkdirSync(dirname(target),{recursive:true})
  writeFileSync(target,data,{flag:'wx'})
  if(name.startsWith('resources/'))files[name]=createHash('sha256').update(data).digest('hex')
}
for(const name of ['Open SignFlow Preview.cmd','Read me.txt','preview.cjs']){
  const text=readFileSync(new URL(name,import.meta.url),'utf8')
  add(name,text.replace(/\r?\n/g,'\r\n'))
}
copyFileSync('scripts/desktop-node.json',join(kit,'desktop-node.json'))
for(const name of ['index.html','icon.ico','app.js','framing.js','style.css','inter.woff2','licenses.txt']){
  add('resources/app/'+name,readFileSync('dist/desktop/'+name))
}
for(const name of ['guard.cjs','context-source.cjs','screen-context.cjs','context-resolver.cjs','context-protocol.mjs',
  'dive.cjs','mascot.cjs','ink.cjs','shortcuts.cjs','local-proxy.cjs','service-client.cjs','main.cjs','preload.cjs','start.cjs']){
  add('resources/app/'+name,readFileSync('apps/desktop/'+name))
}
const metadata=JSON.parse(readFileSync('apps/desktop/package.json'))
// Keep the preview isolated, including across Electron's settings-triggered relaunch.
metadata.name='signflow-preview-'+build
metadata.productName='SignFlow Preview '+build
add('resources/app/package.json',JSON.stringify(metadata,null,2))
add('resources/app/signing-origin.txt',signingOrigin({}))
add('resources/service/service.mjs',serviceBundle())
add('manifest.json',JSON.stringify({build,files},null,2))

// Inline the browser option so file:// needs no cross-file fetches or server.
const asset=name=>readFileSync(join(kit,'resources/app',name))
const css=asset('style.css').toString().replace('./inter.woff2','data:font/woff2;base64,'+asset('inter.woff2').toString('base64'))
const script=[readFileSync(new URL('browser.js',import.meta.url),'utf8'),asset('app.js').toString()]
  .join('\n;\n').replaceAll('</script','<\\/script').replaceAll('\r\n','\n')
const digest=createHash('sha256').update(script).digest('base64')
const html=readFileSync(new URL('Browser Preview.html',import.meta.url),'utf8')
  .replace("script-src 'self'","script-src 'sha256-"+digest+"'").replace("font-src 'self'","font-src data:")
  .replace('<link rel="stylesheet" href="resources/app/style.css">',()=>'<style>'+css+'</style>')
  .replace(/<script src="browser.js"><\/script>\s*<script src="resources\/app\/app.js"><\/script>/,()=>'<script>'+script+'</script>')
add('Browser Preview.html',html+'\n<!--'+asset('licenses.txt').toString().replaceAll('--','–')+'-->')
