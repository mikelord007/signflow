import assert from 'node:assert/strict'
import test from 'node:test'
import ink from '../apps/desktop/ink.cjs'

const snapshot='-2120,30,120,60,4321,3456,10.21'
test('A pen mark uses the target display at native scale, including negative display origins',()=>{
  const bounds={x:-1600,y:0,width:1600,height:960}
  const screen={
    screenToDipRect:(_,r)=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k,Math.round(v/1.5)])),
    getDisplayMatching:()=>({bounds})
  }
  const visual={kind:'mark',control:'Exit',style:'circle'}
  assert.deepEqual(ink.layout(screen,visual,snapshot),{bounds,scene:{...visual,rect:{x:187,y:20,width:80,height:40}}})
  for(const bad of ['','NaN,2,1,1,1,1,2','1,2,3,0,1,1,2','-9000,50,5,5,1,2,0'])
    assert.throws(()=>ink.layout(screen,visual,bad))
})
test('Native activation sends no shell text and requires the same target and a live task',async()=>{
  const task=new AbortController()
  const run=(id,abort=false)=>(path,args,options,done)=>{
    assert(path.endsWith('SignFlowLocate.exe'))
    assert.equal(options.shell,false)
    assert.equal(options.signal,task.signal)
    assert.deepEqual(args,['Settings','--exclude-pid',String(process.pid),'--invoke',snapshot])
    if(abort)task.abort()
    done(null,id)
  }
  const call=helper=>ink.locate('Settings',task.signal,snapshot,helper)
  assert.equal(await call(run(snapshot)),snapshot)
  for(const id of ['',snapshot+'1',snapshot.replace('4321','4322'),snapshot.replace('120','125')])
    await assert.rejects(call(run(id)),{code:'missing_control'})
  await assert.rejects(call(run(snapshot,true)),{code:'missing_control'})
})
