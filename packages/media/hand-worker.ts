// Local hand tracking for My Signs. The model, runtime and WebAssembly load
// from the application folder. Frames are processed here and then dropped.
import {localOnly} from './hand-guard.ts'
import {HandLandmarker} from '@mediapipe/tasks-vision'

localOnly()
const base=new URL('./',self.location.href).href
let tracker:Promise<HandLandmarker>|undefined
self.onmessage=async({data}:{data:{image:ImageBitmap,t:number}})=>{
  try{
    tracker??=HandLandmarker.createFromOptions(
      {wasmLoaderPath:base+'vision_wasm_internal.js',wasmBinaryPath:base+'vision_wasm_internal.wasm'},
      {baseOptions:{modelAssetPath:base+'hand_landmarker.task',delegate:'CPU'},runningMode:'VIDEO',numHands:2})
    const result=(await tracker).detectForVideo(data.image,data.t)
    self.postMessage({t:data.t,hands:result.landmarks.map(hand=>hand.flatMap(point=>[point.x,point.y]))})
  }catch{self.postMessage({failed:true})}
  finally{data.image.close()}
}
