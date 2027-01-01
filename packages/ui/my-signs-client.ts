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
  take:(result:Template|Issue,frames:RawFrame[],aspect:number)=>void,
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
    if(event.type==='end')hooks.take(normalize({frames:event.frames,aspect}),event.frames,aspect)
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
  return watchGestures(stream,{take:(result,frames,aspect)=>{
    if(typeof result==='string')return
    let found=recognize(result,library)
    // In live signing the hands also travel to and from the sign, or on to
    // the keyboard. Try the take again without its first or last part.
    for(const [from,to] of [[0,.8],[.2,1],[0,.65],[.35,1],[.2,.8]]){
      if(found.kind==='match')break
      const part=normalize({frames:frames.slice(Math.floor(frames.length*from),Math.ceil(frames.length*to)),aspect})
      if(typeof part!=='string')found=recognize(part,library)
    }
    // An empty text reports a gesture that is not a saved sign.
    seen(found.kind==='match'?found.text:'')
  }})
}
