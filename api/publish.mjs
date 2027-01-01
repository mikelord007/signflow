import {createRemoteJWKSet,jwtVerify} from 'jose'
import {publish} from '../packages/releases/catalog.mjs'

const issuer='https://token.actions.githubusercontent.com'
const keys=createRemoteJWKSet(new URL(issuer+'/.well-known/jwks'))
const repository='mikelord007/signflow'

export function authorized(claims,tag){
  if(claims.repository_id!=='1509989678'||claims.repository!==repository||
     claims.job_workflow_ref!==repository+'/.github/workflows/publish-installers.yml@refs/heads/main')return false
  return (claims.event_name==='release'&&claims.ref==='refs/tags/'+tag)||
    (claims.event_name==='workflow_dispatch'&&claims.ref==='refs/heads/main')
}

export default async function handler(req,res){
  res.setHeader('Cache-Control','no-store')
  if(req.method!=='POST')return res.status(405).end()
  const token=req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1]
  if(!token)return res.status(401).end()
  let claims
  try{
    const verified=await jwtVerify(token,keys,{issuer,algorithms:['RS256'],
      audience:'https://signflow-ashen.vercel.app/api/publish',requiredClaims:['exp','iat']})
    claims=verified.payload
  }catch{return res.status(401).end()}
  if(!authorized(claims,req.body?.tag))return res.status(403).end()
  try{
    res.status(200).json(await publish(req.body.action,req.body))
  }catch(error){
    console.error('Installer publication failed',error.name)
    res.status(409).json({error:'Check the release files or retry publication.'})
  }
}
