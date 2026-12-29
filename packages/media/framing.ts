import type {Face} from './face.ts'

// Source-relative crop. A single span preserves the camera's aspect ratio.
export type Crop={x:number,y:number,span:number}
export const full:Crop={x:0,y:0,span:1}
const clamp=(x:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,x))

export function signingSpace(face:Face,width:number,height:number):Crop{
  // Reserve room above the head, below the shoulders and on both sides.
  // Never try to fill the frame with the face as in a video call.
  const span=Math.max(.68,5.3*face.size/height,6.4*face.size/width)
  if(span>=.96||face.y>height*.53)return full
  return {x:clamp(face.x/width-span*.5,0,1-span),
    y:clamp(face.y/height-span*.23,0,1-span),span}
}

// Adjacent-frame motion in the margins can be a hand leaving the crop.
// Ignore sparse sensor noise and small differences in lighting.
export function edgeMotion(previous:Uint8Array,pixels:Uint8Array,width:number,height:number,crop:Crop){
  if(crop.span===1)return false
  const margin=.06
  const left=crop.x>0?(crop.x+margin)*width:0
  const top=crop.y>0?(crop.y+margin)*height:0
  const right=crop.x+crop.span<1?(crop.x+crop.span-margin)*width:width
  const bottom=crop.y+crop.span<1?(crop.y+crop.span-margin)*height:height
  for(let y=0;y<height-5;y+=6){
    for(let x=0;x<width-5;x+=6){
      if(x>=left&&x+6<=right&&y>=top&&y+6<=bottom)continue
      let moving=0
      for(let row=y;row<y+6;row++)for(let i=row*width+x;i<row*width+x+6;i++){
        if(Math.abs(pixels[i]-previous[i])>24&&++moving>=10)return true
      }
    }
  }
  return false
}

export class SignerTracker {
  private target=full
  private crop=full
  private candidate?:Face
  private seen=-Infinity
  private hold=0
  private last=0

  locate(faces:Face[],width:number,height:number,now:number){
    const face=faces[0],prior=this.candidate
    if(faces.length!==1){
      if(faces.length>1)this.widen(now)
      return
    }
    this.candidate=face
    if(!prior||now-this.seen>850||Math.hypot(face.x-prior.x,face.y-prior.y)>prior.size){
      this.target=full
    }else{
      const next=signingSpace(face,width,height)
      // Ignore small changes while the signer nods, turns or fingerspells.
      if(Math.abs(next.span-this.target.span)>.06||Math.abs(next.x-this.target.x)>.055||
         Math.abs(next.y-this.target.y)>.055||next===full)this.target=next
    }
    this.seen=now
  }
  widen(now:number){
    this.hold=now+950
    this.crop=full
    this.target=full
    this.candidate=undefined
  }
  get wanted(){return this.target}
  frame(now:number){
    if(now-this.seen>750)this.target=this.crop=full
    const to=now<this.hold?full:this.target
    const from=this.crop
    const fraction=1-Math.exp(-Math.max(0,now-this.last)/(to.span>from.span?65:150))
    this.last=now
    if(Math.max(Math.abs(to.x-from.x),Math.abs(to.y-from.y),Math.abs(to.span-from.span))<.003)return this.crop=to
    return this.crop={x:from.x+(to.x-from.x)*fraction,y:from.y+(to.y-from.y)*fraction,
      span:from.span+(to.span-from.span)*fraction}
  }
}

export function startFraming(width:number,height:number,show:(crop:Crop)=>void){
  const tracker=new SignerTracker()
  const sample=document.createElement('canvas')
  const w=sample.width=192,h=sample.height=Math.round(w*height/width)
  if(h<96||h>256)return
  const ctx=sample.getContext('2d',{willReadFrequently:true,alpha:false})
  if(!ctx)return
  const worker=new Worker('./framing.js')
  let previous:Uint8Array|undefined,lastSample=-Infinity,lastSearch=-Infinity
  let busy=false,closed=false,shown=full
  function close(){
    if(closed)return
    closed=true
    worker.terminate()
    previous=undefined
    sample.width=0
    if(shown!==full)show(full)
  }
  worker.onerror=()=>close()
  worker.onmessage=({data}:{data:Face[]})=>{
    busy=false
    if(!closed&&lastSample-lastSearch<500)tracker.locate(data,w,h,lastSearch)
  }
  return {close,measure(value:VideoFrame):Crop{
    if(closed)return full
    const now=value.timestamp/1000
    if(now-lastSample>=62){
      ctx.drawImage(value,0,0,w,h)
      const rgba=ctx.getImageData(0,0,w,h).data
      const pixels=new Uint8Array(w*h)
      for(let i=0;i<pixels.length;i++)pixels[i]=(rgba[i*4]*77+rgba[i*4+1]*150+rgba[i*4+2]*29)>>8
      if(previous&&edgeMotion(previous,pixels,w,h,tracker.wanted))tracker.widen(now)
      previous=pixels
      lastSample=now
      if(!busy&&now-lastSearch>=190){
        busy=true
        lastSearch=now
        worker.postMessage({width:w,height:h,pixels})
      }
    }
    const crop=tracker.frame(now)
    if(crop!==shown){show(crop);shown=crop}
    return crop
  }}
}
