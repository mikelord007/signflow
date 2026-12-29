import {useEffect,useRef} from 'react'

type Cue='open'|'ready'|'finish'

// Short damped impacts synthesized locally. No sound files, media input,
// provider requests or dependency on the recognition channel.
export function impact(cue:Cue,rate:number){
  const gap=cue==='ready'?Math.round(rate*.115):0
  const length=Math.round(rate*(cue==='finish' ? .073 : .046))
  const samples=new Float32Array(length+gap)
  const body=cue==='finish'?542:cue==='ready'?1380:914
  for(let i=0;i<length;i++){
    const t=i/rate
    const envelope=Math.min(1,t/.0007)*Math.exp(-t*(cue==='finish'?95:145))
    const angle=2*Math.PI*body*t
    const sound=envelope*(.15*Math.sin(angle)+.069*Math.sin(angle*1.83)+.04*Math.sin(angle*3.17))
    samples[i]=sound
    if(gap)samples[i+gap]=sound
  }
  return samples
}

// A preloaded window only enters 'opening'. Read the current setting on
// activation, and never let a delayed preference play a stale ready cue.
export function quickSounds(enabled:()=>Promise<boolean>,create=()=>new AudioContext({latencyHint:'interactive'})){
  let context:AudioContext|undefined,source:AudioBufferSourceNode|undefined
  let current:Cue|undefined,preference:Promise<boolean>|undefined
  async function play(cue:Cue){
    if(current===cue||current==='finish')return
    current=cue
    try{
      if(!await (preference??=enabled())||current!==cue)return
      const audio=context??=create()
      if(audio.state==='suspended')await audio.resume()
      if(current!==cue||audio.state!=='running')return
      source?.stop()
      const samples=impact(cue,audio.sampleRate)
      const buffer=audio.createBuffer(1,samples.length,audio.sampleRate)
      buffer.getChannelData(0).set(samples)
      const hit=source=audio.createBufferSource()
      hit.buffer=buffer
      hit.connect(audio.destination)
      hit.onended=()=>{
        hit.disconnect()
        if(source===hit)source=undefined
        if(cue==='finish')void audio.close().catch(()=>{})
      }
      hit.start()
    }catch{ /* A missing audio device must never block any visual or camera state. */ }
  }
  return {
    phase(value:string){
      if(value==='opening')return
      if(value==='signing')return play('ready')
      if(['finishing','inserting','review'].includes(value))return play('finish')
      if(!current)return play('open')
    },
    close(){if(current)return play('finish')}
  }
}

export function useQuickSounds(phase:string){
  const cues=useRef<ReturnType<typeof quickSounds>>()
  cues.current??=quickSounds(()=>window.quickBar!.sounds())
  useEffect(()=>{void cues.current!.phase(phase)},[phase])
  return ()=>{void cues.current!.close()}
}
