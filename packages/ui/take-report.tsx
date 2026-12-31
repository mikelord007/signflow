import {WindowsReport} from './windows-workspace'
import {useState} from 'react'
import type {Draft} from '../core/draft'

type Take={
  mode:'script'|'live',count:number,start:number,elapsed?:number,
  stage?:string,corrections:WeakSet<Draft>
}

// All measurements are scoped to the mounted editor. Only the label and count
// of a context selection belong here. A weak membership check follows Undo.
export function useTakeReport(){
  const [take,set]=useState<Take>()
  return {
    begin(mode:Take['mode'],count:number,instant=false){
      set({mode,count,start:performance.now(),elapsed:instant?0:undefined,corrections:new WeakSet()})
    },
    finish(){
      const now=performance.now()
      set(t=>t&&t.elapsed===undefined?{...t,elapsed:now-t.start}:t)
    },
    choose(updated:boolean){set(t=>t&&{...t,stage:updated?'Updated invitation chosen':'Original invitation chosen'})},
    correct(d:Draft){take?.corrections.add(d)},
    clear(){set(undefined)},
    panel(d:Draft,done:boolean){
      if(!take)return null
      const script=take.mode==='script',corrected=take.corrections.has(d)
      const steps=[script?'Simulation started':'Capture requested',take.elapsed!==undefined&&'Final received',
        take.stage,corrected&&'Corrected',done&&'Inserted'].filter(Boolean)
      const report=
        <dl>
          <dt>Mode</dt><dd>{script?'Scripted practice · No camera or provider used':'Live signing · Input source unverified'}</dd>
          <dt>Stages</dt><dd>{steps.join(' → ')}</dd>
          {take.elapsed!==undefined&&<><dt>Time to final</dt><dd>{take.elapsed<100?'Under 0.1':(take.elapsed/1000).toFixed(1)} s</dd></>}
          <dt>Selected context items</dt><dd>{take.count}</dd>
          <dt>Correction applied</dt><dd>{corrected?'Yes':'No'}</dd>
        </dl>
      if(window.platform?.name==='Windows')return <WindowsReport key={take.start}>{report}</WindowsReport>
      return <details key={take.start} className="takeReport">
        <summary>How this worked</summary>
        {report}
      </details>
    }
  }
}
