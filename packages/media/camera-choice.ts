// Device IDs are scoped to the editor's persistent renderer partition.
// The ephemeral shortcut partition keeps the OS default and automatic framing.
const storageKey='signflow:editor-camera'
export function selectedCamera(){
  try{return window.platform&&localStorage.getItem(storageKey)||''}catch{return ''}
}
export function saveCamera(value:string){
  try{localStorage.setItem(storageKey,value);return true}catch{return false}
}
export function cameraConstraints(video:MediaTrackConstraints){
  const deviceId=selectedCamera()
  return {audio:false,video:deviceId?{...video,deviceId:{exact:deviceId}}:video}
}
