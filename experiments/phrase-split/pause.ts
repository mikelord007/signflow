// Research only. All times use the local camera clock in milliseconds.
// The test renderer can take one boundary per recording. Movement alone
// cannot distinguish a grammatical pause from a held sign.
type Sample={at:number,motion:number}

export class Pause {
  private samples:Sample[]=[]
  private onset:number|undefined
  private sentThrough=-1
  cut:number|undefined
  // Never interrupt playback to wait for samples. Only use look-ahead
  // that's already available because the camera opened before admission.
  consume(at:number){
    this.sentThrough=at
  }
  sample(at:number,motion:number){
    if(this.cut!==undefined)return
    const s=this.samples
    if(!Number.isFinite(motion)||!Number.isFinite(at)||at<=this.sentThrough)return
    const last=s.at(-1)
    if(last&&at<=last.at)return
    if(last&&at-last.at>100){
      this.samples.length=0
      this.onset=undefined
    }
    s.push({at,motion})
    while(s[0].at<at-3200)s.shift()
    const mean=(a:number,b:number)=>{
      let sum=0,n=0
      for(const p of s)if(p.at>=a&&p.at<b){sum+=p.motion;n++}
      return n>=2?sum/n:NaN
    }
    if(this.onset===undefined&&mean(at-135,at+1)>.38)this.onset=at-100
    const mid=at-850
    if(this.onset===undefined||mid-this.onset<1700||mid<2250||mid<=this.sentThrough+50)return
    const low=mean(mid-90,mid+90)
    const before=mean(mid-800,mid-90)
    const after=mean(mid+90,mid+640)
    const tail=mean(mid+500,mid+850)
    // Require an interior lull that is much quieter than activity on both
    // sides, plus sustained motion after it. Ignore tiny changes at rest.
    if(before>.32&&after>.40&&tail>.32&&low<.85&&low<.72*before&&low<.53*after){
      this.cut=mid
    }
  }
}

export class CameraPause extends Pause {
  private surface?:CanvasRenderingContext2D
  private previous?:Uint8ClampedArray
  private previousAt=0
  private disabled=false
  observe(value:VideoFrame,at:number){
    if(this.disabled||this.cut!==undefined)return
    try{
      if(!this.surface){
        const c=document.createElement('canvas')
        c.width=160;c.height=120
        const ctx=c.getContext('2d',{willReadFrequently:true,alpha:false})
        if(!ctx){this.disabled=true;return}
        this.surface=ctx
      }
      const ctx=this.surface
      ctx.drawImage(value,0,0,160,120)
      const data=ctx.getImageData(0,0,160,120).data
      const prev=this.previous
      if(prev&&at>this.previousAt){
        let moving=0
        for(let i=0;i<data.length;i+=4){
          const y=77*(data[i]-prev[i])+150*(data[i+1]-prev[i+1])+29*(data[i+2]-prev[i+2])
          if(Math.abs(y)>21*256)moving++
        }
        this.sample(at,moving/192)
      }
      this.previous=data
      this.previousAt=at
    }catch{this.close()}
  }
  close(){
    this.previous=undefined
    if(this.surface)this.surface.canvas.width=0
    this.surface=undefined
    this.disabled=true
  }
}
