// Find where one gesture starts and ends in a stream of tracked frames.
// Timing uses the frame timestamps, so a slow or uneven tracker still works.
import {speed,tuning,type RawFrame} from './template.ts'

export type SegmentEnd='hands'|'still'|'limit'|'finish'
export type SegmentEvent={type:'start'}|{type:'end',frames:RawFrame[],reason:SegmentEnd}

export class Segmenter{
  private recent:RawFrame[]=[]
  private take?:RawFrame[]
  private movingSince?:number
  private lastMove=0
  private lastHands=0
  private began=0
  private aspect:number
  constructor(aspect:number){this.aspect=aspect}
  get recording(){return !!this.take}
  setAspect(aspect:number){this.aspect=aspect}
  push(frame:RawFrame):SegmentEvent|undefined{
    const before=this.take?.at(-1)??this.recent.at(-1)
    if(before&&(frame.t<=before.t||frame.t-before.t>1000)){
      // Time went backwards or the tracker stalled. Start from a clean state.
      const ended=this.finish('finish')
      this.recent=[frame]
      return ended
    }
    const rate=before?speed(before,frame,this.aspect):0
    if(this.take){
      this.take.push(frame)
      if(frame.hands.length)this.lastHands=frame.t
      if(rate>tuning.stillSpeed)this.lastMove=frame.t
      if(frame.t-this.lastHands>=tuning.noHandsMs)return this.finish('hands')
      if(frame.t-this.lastMove>=tuning.stillMs)return this.finish('still')
      if(frame.t-this.began>=tuning.limitMs)return this.finish('limit')
      return
    }
    this.recent.push(frame)
    const keep=frame.t-tuning.preRollMs-tuning.startMs-300
    while(this.recent[0].t<keep)this.recent.shift()
    if(rate>tuning.startSpeed){
      this.movingSince??=before!.t
      this.lastMove=frame.t
    }else if(this.movingSince!==undefined&&frame.t-this.lastMove>130)this.movingSince=undefined
    if(this.movingSince===undefined||this.lastMove-this.movingSince<tuning.startMs)return
    const from=this.movingSince-tuning.preRollMs
    this.take=this.recent.filter(item=>item.t>=from)
    this.began=this.movingSince
    this.lastHands=frame.t
    this.recent=[]
    this.movingSince=undefined
    return {type:'start'}
  }
  // End the current gesture now, for example when the signer chooses Finish.
  finish(reason:SegmentEnd='finish'):SegmentEvent|undefined{
    const frames=this.take
    this.take=undefined
    this.recent=[]
    this.movingSince=undefined
    if(frames)return {type:'end',frames,reason}
  }
}
