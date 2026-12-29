import {faceDetector} from './face.ts'

// One short-lived worker per take. It only receives tiny luminance samples.
declare const SIGNFLOW_FACE_MODEL:string
const detect=faceDetector(Uint8Array.from(atob(SIGNFLOW_FACE_MODEL),c=>c.charCodeAt(0)).buffer)
self.onmessage=({data})=>self.postMessage(detect(data.pixels,data.width,data.height))
