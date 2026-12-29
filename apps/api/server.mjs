import {existsSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {server} from './broker.mjs'
export {server,session} from './broker.mjs'

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  if(existsSync('.env'))process.loadEnvFile()
  const port=Number(process.env.PORT||4173)
  server(process.env).listen(port,'127.0.0.1',()=>console.log('SignFlow listening on http://127.0.0.1:'+port))
}
