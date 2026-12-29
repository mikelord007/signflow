// Upright v6 pico cascade. See pico/README.md for the binary layout and license.
// Desktop builds inline the weights so no network or file IPC is needed.
export type Face={x:number,y:number,size:number}
type Hit=Face & {score:number}

export function faceDetector(buffer:ArrayBuffer){
  const code=new Int8Array(buffer),leaves=new Int16Array(buffer),words=new Int32Array(buffer)
  if(words[0]!==6||words[2]!==6||words[3]!==468||words[4]!==4096||
    words[5]!==16||buffer.byteLength!==24+448*468)throw Error('Invalid face detector')

  function score(pixels:Uint8Array,center:number,width:number,size:number){
    let total=0
    for(let tree=24;tree<code.length;tree+=448){
      let node=1
      for(let depth=0;depth<6;depth++){
        const i=tree+4*(node-1)
        const left=center+((code[i]*size)>>8)*width+((code[i+1]*size)>>8)
        const right=center+((code[i+2]*size)>>8)*width+((code[i+3]*size)>>8)
        node=node*2+Number(pixels[left]-pixels[right]<=code[tree+252+node])
      }
      total+=leaves[(tree+316)/2+node-64]
      if(total<=words[(tree+444)/4])return 0
    }
    return (total-words[words.length-1])/4096
  }

  return (pixels:Uint8Array,width:number,height:number)=>{
    const hits:Hit[]=[]
    // Small grayscale samples only. Skip the lower quarter where detections
    // would leave no space for the signer's torso.
    for(let size=16;size<height*.58;size=Math.ceil(size*1.15)){
      const start=Math.ceil(size/2),step=Math.max(2,Math.floor(size*.095))
      const bottom=Math.min(height-start,height*.75)
      for(let y=start;y<bottom;y+=step){
        for(let x=start;x<width-start;x+=step){
          const quality=score(pixels,y*width+x,width,size)
          if(quality>0)hits.push({x,y,size,score:quality})
          if(hits.length>180)return [] // excessive ambiguity
        }
      }
    }
    const clusters:Hit[]=[]
    for(const hit of hits.sort((a,b)=>b.score-a.score)){
      const near=clusters.find(f=>Math.hypot(f.x-hit.x,f.y-hit.y)<.52*Math.max(f.size,hit.size))
      if(!near){clusters.push(hit);continue}
      const fraction=hit.score/(near.score+hit.score)
      near.x+=(hit.x-near.x)*fraction
      near.y+=(hit.y-near.y)*fraction
      near.size+=(hit.size-near.size)*fraction
      near.score+=hit.score
    }
    return clusters.filter(f=>f.score>=5)
  }
}
