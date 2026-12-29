// Explicit test-only opt-in. Fetch one public ASL sentence from a pinned
// revision, verify it before decoding and keep only silent WebM in memory.
// Attribution, source and license are in docs/quick-signing.md.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {mkdirSync,mkdtempSync,readFileSync,rmSync,statSync} from 'node:fs'
import {resolve} from 'node:path'

function transcode(path){
  assert.equal(statSync(path).size,16979901)
  assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'),
    'a143f6010c78970bd1faeace1328eff783a9219d59c600539ac45bbbd5757cb9')
  const result=spawnSync('ffmpeg',['-nostdin','-v','error','-i',path,'-map','0:v:0','-an','-map_metadata','-1',
    '-vf','fps=24,scale=640:-2','-c:v','libvpx-vp9','-deadline','realtime','-cpu-used','6','-f','webm','pipe:1'],
    {maxBuffer:20*1024*1024,windowsHide:true})
  assert.equal(result.status,0,result.error?.message||result.stderr?.toString())
  return result.stdout.toString('base64')
}

function load(){
  assert(!process.env.CI&&!process.env.GITHUB_ACTIONS&&!process.argv.includes('--synthetic-avatar'),
    'The ASL sample is for an explicit, separate non-CI test only')
  const url='https://huggingface.co/datasets/facebook/2M-Flores-ASL/resolve/b450c1a427738e78f06362fc4619674f5d74f774/data/dev/dev_903_0.mov'
  mkdirSync('.work',{recursive:true})
  const dir=mkdtempSync(resolve('.work/asl-sample-'))
  try{
    const path=resolve(dir,'sentence.mov')
    const result=spawnSync('curl',['-q','--fail','--silent','--location','--proto','=https',
      '--max-time','90','--max-filesize','16979901','-o',path,url],{windowsHide:true})
    assert.equal(result.status,0,result.error?.message||'Could not fetch the public ASL sample')
    return transcode(path)
  }finally{rmSync(dir,{recursive:true,force:true,maxRetries:3})}
}

export const aslSample=process.argv.includes('--asl-sample')?load():null
