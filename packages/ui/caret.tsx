import {useEffect,useRef,useSyncExternalStore} from 'react'
import {MousePointer2} from 'lucide-react'
import type {Platform} from './platform'

const off=()=>'off' as const
const ignore=()=>()=>{}

export function useCaret(app:Platform|undefined,revision:number,onCancel:()=>void,eligible=true){
  const caret=app?.caret
  const mode=useSyncExternalStore(caret?.subscribe??ignore,caret?.state??off)
  const placing=mode==='waiting'||mode==='ready'
  const cancel=useRef(onCancel)
  cancel.current=onCancel
  useEffect(()=>{
    if(mode==='canceled')cancel.current()
  },[mode])
  useEffect(()=>{
    if(!placing||!caret)return
    if(!eligible){caret.cancel();return}
    const escape=(event:KeyboardEvent)=>{if(event.key==='Escape')caret.cancel()}
    window.addEventListener('keydown',escape)
    return ()=>{
      window.removeEventListener('keydown',escape)
      caret.cancel()
    }
  },[placing,caret,revision,eligible])

  const controls=caret&&eligible&&(placing||mode==='available'||mode==='lost')&&(
    placing?<div className="notice">
      <p role="status">{mode==='ready'
        ?'Cursor ready. Choose Insert here to write once.'
        :'Within 15 seconds, click in the original draft or use its arrow keys. Nothing is inserted until you approve.'}</p>
      <button type="button" className="link" onClick={caret.cancel}>Cancel placement</button>
      <small>Esc also cancels.</small>
    </div>:<button type="button" className="link" onClick={caret.place}>
      <MousePointer2/>Place cursor again
    </button>
  )
  return {controls,blocked:mode==='waiting'||mode==='lost'||mode==='canceled',ready:mode==='ready'}
}
