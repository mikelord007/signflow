import {catalog} from '../packages/releases/catalog.mjs'
import {initial,platforms,store} from '../packages/releases/installers.mjs'

export default async function download(req,res){
  res.setHeader('Cache-Control','no-store')
  if(!['GET','HEAD'].includes(req.method))return res.status(405).end()
  const {platform,checksum}=req.query
  if(!platforms.includes(platform))return res.status(404).end()
  const {current}=await catalog()
  const file=current[platform]||initial[platform]
  res.setHeader('Location',store+file.path+(checksum==='1'?'.sha256':'?download=1'))
  res.status(307).end()
}
