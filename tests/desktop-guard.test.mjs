import {test} from 'node:test'
import assert from 'node:assert/strict'
import guard from '../apps/desktop/guard.cjs'

test('desktop shortcut accepts a narrow modifier and key grammar', () => {
  assert.equal(guard.shortcutName('control+shift+space'), 'Ctrl+Shift+Space')
  assert.equal(guard.shortcutName('alt + ctrl + f12'), 'Ctrl+Alt+F12')
  for (const key of ['a', 'Ctrl+a', 'ctrl+alt+delete', 'ctrl+ctrl+F1', 'Ctrl+Alt+F13', {}, null]) {
    assert.equal(guard.shortcutName(key), '')
  }
})

test('desktop insertion IPC accepts bounded plain text', () => {
  for (const text of ['a\nb', 'Hey, Maya!', '🟣', 'Ctrl+Enter']) assert(guard.safeText(text))
  for (const text of [null, 42, ' ', 'a'.repeat(16385), 'a\0b', '\u001b']) assert(!guard.safeText(text))
})

test('the native field label excludes placement metadata and rejects malformed records',()=>{
  const label='Editor - text field - replace 3 characters'
  assert.deepEqual(guard.parseTarget(label),{label})
  assert.deepEqual(guard.parseTarget(label+'\t-847,8,502,34'),{label,field:{x:-847,y:8,width:502,height:34}})
  for(const bad of ['','\t1,2,3,4','app\rjunk',label+'\t1,2,3,4\tjunk',
    label+'\t0,0,0,0',label+'\t1,2,-3,4',label+'\t1,2,3,NaN',label+'\t1000001,0,2,3']){
    assert.equal(guard.parseTarget(bad),undefined)
  }
})

test('Windows overlay leaves a clear placement unchanged and avoids the field on the target display',()=>{
  const work={x:-1600,y:40,width:1600,height:860}
  const panel={x:-530,y:64,width:464,height:780}
  const left={x:-1200,y:82,width:200,height:50}
  assert.equal(guard.dockPanel(panel,work,left),undefined)
  assert.equal(guard.dockPanel(panel,work,{...left,x:500}),undefined)
  assert.equal(guard.dockPanel(panel,work,{...left,width:NaN}),undefined)
  const right={...left,x:-370}
  const next=guard.dockPanel(panel,work,right)
  assert.ok(next.x+next.width<=right.x-12)
  assert.equal(next.width,panel.width)
  assert.equal(next.y,panel.y)
  const moved=guard.dockPanel({...panel,x:300},work,left)
  assert.ok(moved.x>=work.x&&moved.x+moved.width<=0)
})

test('tight displays dock at the least obstructive edge inside the usable work area',()=>{
  const work={x:10,y:40,width:800,height:600}
  const panel={x:120,y:80,width:464,height:780}
  const narrow=guard.dockPanel(panel,work,{x:10,y:40,width:400,height:600})
  assert.equal(narrow.x+narrow.width,810)
  assert.ok(narrow.x>=422&&narrow.width>=348)
  const overlap=guard.dockPanel(panel,work,{x:10,y:40,width:650,height:600})
  assert.equal(overlap.x,810-348)
  assert.equal(overlap.height,440)
  const tiny={x:20,y:15,width:300,height:400}
  assert.deepEqual(guard.dockPanel(panel,tiny,tiny),tiny)
  const bottom=guard.dockPanel(panel,work,{x:10,y:40,width:800,height:100})
  assert.ok(bottom.y>=152&&bottom.y+bottom.height<=640)
})

test('manual placement, visible capture and minimized or maximized panels block docking',()=>{
  const panel={isVisible:()=>false,isMinimized:()=>false,isMaximized:()=>false}
  assert.ok(guard.canDock(panel,false))
  assert.equal(guard.canDock(panel,true),false)
  for(const key of Object.keys(panel))assert.equal(guard.canDock({...panel,[key]:()=>true},false),false)
})

test('floating bar uses the active work area and stays centered above its bottom edge',()=>{
  const work={x:-1920,y:0,width:1920,height:1040}
  assert.deepEqual(guard.barBounds(work,164,44),{x:-1042,y:978,width:164,height:44})
  assert.deepEqual(guard.barBounds(work,0,0),{x:-1042,y:978,width:164,height:44})
  assert.deepEqual(guard.barBounds(work,4500,4500),{x:-1185,y:662,width:450,height:360})
  assert.deepEqual(guard.barBounds({x:0,y:-60,width:187,height:60},200,58),{x:0,y:-60,width:187,height:58})
  const context=guard.barBounds(work,404,700,true)
  assert.equal(context.height,590)
  assert.equal(context.y+context.height,work.y+work.height-18)
  assert.equal(guard.barBounds(work,NaN,66),undefined)
})
