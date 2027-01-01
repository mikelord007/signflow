// Shared by the My Signs page, its tester and live signing, so all three
// recognize a gesture with the same code.
import {trackHands} from '../media/hand-tracker'
import {Segmenter} from '../core/my-signs/segment.ts'
import {normalize,type Issue,type RawFrame,type Template} from '../core/my-signs/template.ts'
import {prepare,recognize,type SavedSign} from '../core/my-signs/match.ts'

export type SignsState={enabled:boolean,skipped:number,locked:boolean,signs:(SavedSign & {updated:number})[]}
export type SignsRequest={op:'list'}|{op:'enable',value:boolean}|{op:'add',text:string,examples:Template[]}|
  {op:'example',id:string,example:Template}|{op:'retrain',id:string,examples:Template[]}|
  {op:'rename',id:string,text:string}|{op:'delete',id:string}

type GestureHooks={
  take:(result:Template|Issue)=>void,
  recording?:(active:boolean)=>void,
  frame?:(frame:RawFrame,aspect:number)=>void,
  failed?:()=>void
}
// Report each finished gesture on a stream as a template or a reason.
export function watchGestures(stream:MediaStream,hooks:GestureHooks){
  let aspect=4/3,closed=false
  const segmenter=new Segmenter(aspect)
  function handle(event:ReturnType<Segmenter['push']>){
    if(!event)return
    hooks.recording?.(event.type==='start')
    if(event.type==='end')hooks.take(normalize({frames:event.frames,aspect}))
  }
  const stop=trackHands(stream,{
    frame:(frame,ratio)=>{
      if(closed)return
      segmenter.setAspect(aspect=ratio)
      hooks.frame?.(frame,ratio)
      handle(segmenter.push(frame))
    },
    failed:()=>{if(!closed)hooks.failed?.()}
  })
  return {
    // End a gesture in progress now and report it before returning.
    finish(){if(!closed)handle(segmenter.finish())},
    close(){
      if(closed)return
      closed=true
      stop()
    }
  }
}

// Collect saved signs seen during live signing. Nothing is reported after
// close, so a late tracker result can never reach a newer take.
export function watchSigns(stream:MediaStream,signs:SavedSign[],seen:(text:string)=>void){
  const library=prepare(signs)
  return watchGestures(stream,{take:result=>{
    if(typeof result==='string')return
    const found=recognize(result,library)
    if(found.kind==='match')seen(found.text)
  }})
}
