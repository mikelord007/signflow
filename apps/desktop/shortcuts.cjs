'use strict'
const { spawn } = require('node:child_process')
const { createInterface } = require('node:readline')
const path = require('node:path')
const { shortcutName, doubleCaps } = require('./guard.cjs')
const mac=process.platform==='darwin'?require('./mac.cjs'):null
const fallback = mac?'Command+Shift+Space':'Ctrl+Shift+Space'

// A failed Windows spawn can emit ENOENT on the process and ENOTCONN on
// its pipes. Readline forwards the input error on the interface itself.
function helperLines(child, failed) {
  child.on('error', failed)
  child.stdin?.on('error', failed)
  return createInterface({input:child.stdout}).on('error', failed)
}

function createShortcuts(globalShortcut, trigger, label, launch = spawn) {
  let caps, pending, starting, accelerator = '', closed = false
  function update() {
    if (closed) return
    label([caps && doubleCaps, accelerator].filter(Boolean).join(' or ') || 'Shortcut unavailable')
  }
  function activate(next) {
    if (next === accelerator) return true
    if (next) {
      try {
        if (!globalShortcut.register(next, () => {
          if (!closed && accelerator === next) trigger(next)
        })) return false
      } catch { return false }
    }
    if (accelerator) globalShortcut.unregister(accelerator)
    accelerator = next
    return true
  }
  function disableCaps() {
    const old = caps
    caps = undefined
    old?.kill()
  }
  function watchCaps() {
    return new Promise(resolve => {
      let child
      try {
        starting = child = launch(mac?mac.helper('SignFlowAX'):path.join(__dirname,'SignFlowCaps.exe'), mac?['--caps']:[String(process.pid)], {
          windowsHide:true, shell:false, stdio:['ignore','pipe','ignore']
        })
      } catch { return resolve(false) }
      const timer = setTimeout(() => { unavailable(); child.kill() }, 3000)
      function unavailable() {
        clearTimeout(timer)
        if (starting === child) starting = undefined
        if (caps === child) {
          caps = undefined
          update()
        }
        resolve(false)
      }
      child.once('exit', unavailable)
      helperLines(child, () => {
        if (child !== starting && child !== caps) return
        unavailable()
        if (child.pid && child.exitCode === null && !child.killed) child.kill()
      }).on('line', line => {
        if (closed) return
        if (line === 'ready' && starting === child) {
          starting = undefined
          clearTimeout(timer)
          caps = child
          resolve(true)
        } else if (line === 'tap' && caps === child) trigger(doubleCaps)
      })
    })
  }
  async function register(value) {
    const next = shortcutName(value)
    if (!next || closed || pending) return false
    if (next === doubleCaps) {
      if (caps) return true
      // Claim the fallback at startup even when another app owns Caps Lock.
      // A failed remap must preserve any previously chosen shortcut.
      if (!accelerator) activate(fallback)
      pending = watchCaps()
      const ready = await pending
      pending = undefined
      if (closed) return false
      if (ready && !activate(fallback)) activate('')
      update()
      return ready
    }
    if (!activate(next)) return false
    disableCaps()
    update()
    return true
  }
  async function current() {
    if (pending) await pending
    return caps ? doubleCaps : accelerator
  }
  function close() {
    closed = true
    starting?.kill()
    disableCaps()
    activate('')
  }
  return {register, current, close}
}

// Only Flow Dive is global while idle. Recovery and confirmation are claimed
// by the relevant Flowbar for the lifetime of a single pending decision.
const actionDefaults=mac?{dive:'Ctrl+Option+Space',recover:'Command+Option+Z',confirm:'Ctrl+Option+Enter'}:
  {dive:'Ctrl+Alt+Space',recover:'Alt+Shift+Z',confirm:'Ctrl+Alt+Enter'}
const actionName=value=>shortcutName(value,!!mac,true)
function createActionKeys(globalShortcut,profile,runDive,typedKey){
  const {readFileSync,writeFileSync}=require('node:fs')
  const file=path.join(profile,'action-shortcuts.json')
  const actions=Object.keys(actionDefaults)
  let keys={...actionDefaults},registered=false
  const allowed=key=>key&&key!==fallback&&key!==typedKey
  try{
    const data=JSON.parse(readFileSync(file,'utf8'))
    const saved=Object.fromEntries(actions.map(id=>[id,actionName(data[id])]))
    if(Object.values(saved).every(allowed)&&new Set(Object.values(saved)).size===actions.length)keys=saved
  }catch{ /* New or unreadable profile. */ }
  function claim(key){
    try{return globalShortcut.register(key,()=>{if(registered&&key===keys.dive)runDive()})}
    catch{return false}
  }
  function change(id,value,signing){
    if(!actions.includes(id))return false
    const next=value===null?actionDefaults[id]:actionName(value)
    if(!allowed(next)||next===signing||actions.some(other=>other!==id&&keys[other]===next))return false
    if(id==='dive'&&next===keys.dive&&registered)return true
    // Claim the replacement first. Never drop a working binding on conflict.
    if(!claim(next))return false
    const updated={...keys,[id]:next}
    try{writeFileSync(file,JSON.stringify(updated))}
    catch{globalShortcut.unregister(next);return false}
    if(id==='dive'){
      if(registered)globalShortcut.unregister(keys.dive)
      registered=true
    }else globalShortcut.unregister(next)
    keys=updated
    return true
  }
  return {
    start(){registered=claim(keys.dive)},
    get registered(){return registered},
    get keys(){return {...keys}},
    get overrides(){return Object.fromEntries(actions.filter(id=>keys[id]!==actionDefaults[id]).map(id=>[id,keys[id]]))},
    change
  }
}
module.exports = {createShortcuts, createActionKeys, helperLines}
