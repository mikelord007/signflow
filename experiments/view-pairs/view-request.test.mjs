import assert from 'node:assert/strict'
import test from 'node:test'
import {viewRequest} from './view-request.mjs'
import {session, mint} from '../../apps/api/mint.mjs'

test('The only experimental variable is the interim model, even on concurrent calls',async()=>{
  const original=structuredClone(session)
  const requests={}
  function record(label){
    return async (url,opts)=>{
      requests[label]={url,method:opts.method,body:JSON.parse(opts.body)}
      return Response.json({client_secret:{value:'temporary'},ice_servers:[]})
    }
  }
  const result=await Promise.all([
    viewRequest('test-key','glimpse',record('glimpse')),
    viewRequest('test-key','view',record('view')),
    mint('test-key',record('stock'),'iris.5.view')
  ])
  for(const x of result)assert.equal(x.material.secret,'temporary')
  assert.deepEqual(requests.stock,requests.glimpse)
  const expected=structuredClone(requests.stock)
  expected.body.session.slr.interim.model='iris.5.view'
  assert.deepEqual(requests.view,expected)
  assert.deepEqual(requests.view.body.session.slr,{
    model:'iris.5.view',interim:{model:'iris.5.view',rate_hz:3},fps:30
  })
  assert.deepEqual(original,session)
})

test('Reject unknown variants before dispatch',async()=>{
  let calls=0
  await assert.rejects(viewRequest('test-key','other',()=>{calls++}))
  assert.equal(calls,0)
})

test('An unavailable provider never causes a silent fallback or automatic retry',async()=>{
  let calls=0
  const result=await viewRequest('test-key','view',async()=>{
    calls++
    return Response.json({error:{}},{status:429})
  })
  assert.equal(calls,1)
  assert.deepEqual(result,{status:429,error:'rate_limited'})
})
