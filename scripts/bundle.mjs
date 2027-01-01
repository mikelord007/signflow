import {build} from 'esbuild'
import {readFileSync,existsSync} from 'node:fs'
import {createRequire} from 'node:module'
import {resolve,dirname,extname} from 'node:path'
// Resolve through Node, including on Windows machines that deny directory
// enumeration above the checkout. Use Lucide's ES modules for tree shaking.
export const localModules={name:'local-modules',setup(builder){
  builder.onResolve({filter:/.*/},({path,importer})=>{
    const dir=importer?dirname(importer):process.cwd()
    let file
    if(!importer||path.startsWith('.')){
      file=resolve(dir,path)
      if(!extname(file))file=['.tsx','.ts','.js'].map(s=>file+s).find(existsSync)
    }else if(path==='lucide-react')file=resolve('node_modules/lucide-react/dist/esm/lucide-react.js')
    else file=createRequire(importer).resolve(path)
    return {path:file,namespace:'local',sideEffects:false}
  })
  builder.onLoad({filter:/.*/,namespace:'local'},({path})=>({contents:readFileSync(path),loader:['.mjs','.cjs'].includes(extname(path))?'js':extname(path).slice(1)}))
}}
export async function bundle(web,origin,windowsDownload=''){
  const output=await build({entryPoints:[web?'apps/web/main.tsx':'packages/ui/client.tsx'],plugins:[localModules],write:false,bundle:true,jsx:'automatic',minify:true,
    define:{WINDOWS_DOWNLOAD:JSON.stringify(windowsDownload),API_ORIGIN:JSON.stringify(origin),'process.env.NODE_ENV':'"production"'},target:'chrome116',legalComments:'none'})
  return output.outputFiles[0].contents
}

export async function framingWorker(){
  const weights=readFileSync('packages/media/pico/facefinder','base64')
  const output=await build({entryPoints:['packages/media/face-worker.ts'],plugins:[localModules],
    write:false,bundle:true,minify:true,target:'chrome116',define:{SIGNFLOW_FACE_MODEL:JSON.stringify(weights)}})
  return output.outputFiles[0].contents
}

// Hand tracking for My Signs. A classic worker, so the tracking runtime can
// load its WebAssembly glue from the application folder.
export async function handsWorker(){
  const output=await build({entryPoints:['packages/media/hand-worker.ts'],plugins:[localModules],
    write:false,bundle:true,minify:true,format:'iife',target:'chrome116',legalComments:'none'})
  return output.outputFiles[0].contents
}
