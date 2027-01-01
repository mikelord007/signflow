'use strict'

const doubleCaps = 'Double Caps Lock'

function shortcutName(value,mac=process.platform==='darwin',action=false) {
  if (typeof value !== 'string' || value.length > 34) return ''
  if (!action && /^double\s+caps\s+lock$/i.test(value.trim())) return doubleCaps
  const parts = value.replace(/\s+/g, '').toUpperCase().split('+')
  const key = parts.pop()
  if (!/^(?:[A-Z0-9]|SPACE|F[1-9]|F1[0-2])$/.test(key) && !(action && key==='ENTER')) return ''
  if(mac){
    const mods=parts.map(m=>({CMD:'COMMAND',ALT:'OPTION',CONTROL:'CTRL'})[m]||m)
    const primary=action&&mods.includes('CTRL')?'CTRL':'COMMAND'
    if(!mods.includes(primary)||mods.length<2||new Set(mods).size!==mods.length||
      !mods.every(m=>[primary,'SHIFT','OPTION'].includes(m)))return ''
    return [primary==='CTRL'?'Ctrl':'Command',mods.includes('SHIFT')&&'Shift',mods.includes('OPTION')&&'Option',
      key==='SPACE'?'Space':key==='ENTER'?'Enter':key].filter(Boolean).join('+')
  }
  const mods = parts.map(m => m === 'CONTROL' ? 'CTRL' : m)
  if ((!action && !mods.includes('CTRL')) || mods.length < 2 || new Set(mods).size !== mods.length ||
      !mods.every(m => ['CTRL','SHIFT','ALT'].includes(m))) return ''
  const prefix=mods.includes('CTRL')?['Ctrl',mods.includes('SHIFT')&&'Shift',mods.includes('ALT')&&'Alt']:['Alt','Shift']
  return [...prefix,key==='SPACE'?'Space':key==='ENTER'?'Enter':key].filter(Boolean).join('+')
}

function safeText(value) {
  return typeof value === 'string' && value.length <= 16384 && value.trim().length > 0 &&
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)
}

function rectangle(r) {
  return r && [r.x,r.y,r.width,r.height].every(n=>Number.isInteger(n)&&Math.abs(n)<=1000000) &&
    r.width>0 && r.height>0
}

// The native helper's second field is optional. Keep the label and bounds
// separate so geometry can never travel to the editor with the target name.
function parseTarget(line) {
  if (typeof line!=='string'||line.length>160) return
  const [label,rect,...extra]=line.split('\t')
  if (!label||label.length>120||/[\u0000-\u001f\u007f]/.test(label)||extra.length) return
  if (rect===undefined) return {label}
  if (!/^-?\d+,-?\d+,\d+,\d+$/.test(rect)) return
  const [x,y,width,height]=rect.split(',').map(Number)
  const field={x,y,width,height}
  if (rectangle(field)) return {label,field}
}

function overlap(a,b) {
  const dx=Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x)
  const dy=Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y)
  return Math.max(0,dx)*Math.max(0,dy)
}

function canDock(panel,manual) {
  return !manual&&!panel.isVisible()&&!panel.isMinimized()&&!panel.isMaximized()
}

// Inputs are all device-independent pixels. Prefer the current size, shrink
// only when necessary, and keep the smallest possible overlap on tight screens.
function dockPanel(panel,work,field) {
  if (![panel,work,field].every(rectangle)||!overlap(work,field)) return
  const width=Math.min(panel.width,work.width), height=Math.min(panel.height,work.height)
  const pad=12, safe={x:field.x-pad,y:field.y-pad,width:field.width+2*pad,height:field.height+2*pad}
  if (overlap(panel,work)===panel.width*panel.height&&!overlap(panel,safe)) return
  const right=work.x+work.width,bottom=work.y+work.height
  const clamp=(n,min,max)=>Math.min(max,Math.max(min,n))
  const candidates=[]
  function corners(w,h) {
    const x=clamp(panel.x,work.x,right-w),y=clamp(panel.y,work.y,bottom-h)
    for (const left of [work.x,right-w,x]) for (const top of [work.y,bottom-h,y]) {
      if (left===x&&top===y&&left!==work.x&&left!==right-w&&top!==work.y&&top!==bottom-h) continue
      candidates.push({x:left,y:top,width:w,height:h})
    }
  }
  corners(width,height)
  for (const avoid of [safe,field]) {
    const horizontal=Math.max(avoid.x-work.x,right-avoid.x-avoid.width)
    const vertical=Math.max(avoid.y-work.y,bottom-avoid.y-avoid.height)
    corners(clamp(horizontal,348,width),height)
    corners(width,clamp(vertical,440,height))
  }
  corners(Math.min(348,width),Math.min(440,height))
  const distance=r=>Math.abs(panel.x-r.x)+Math.abs(panel.y-r.y)
  candidates.sort((a,b)=>overlap(a,field)-overlap(b,field)||
    overlap(a,safe)-overlap(b,safe)||b.width*b.height-a.width*a.height||distance(a)-distance(b))
  return candidates[0]
}

// Use the monitor work area (DIPs), leaving room above the taskbar.
function barBounds(work, width, height, sourceReview=false) {
  if (!rectangle(work) || !Number.isFinite(width) || !Number.isFinite(height)) return
  const w=Math.min(work.width,Math.max(164,Math.min(450,Math.ceil(width))))
  const h=Math.min(work.height,Math.max(44,Math.min(sourceReview?590:360,Math.ceil(height))))
  return {x:work.x+Math.floor((work.width-w)/2), y:work.y+Math.max(0,work.height-h-18), width:w, height:h}
}

module.exports = {barBounds, shortcutName, safeText, doubleCaps, parseTarget, canDock, dockPanel}
