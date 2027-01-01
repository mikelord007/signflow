import {useEffect,useState} from 'react'
import {selectedCamera,saveCamera} from '../media/camera-choice'
import {CameraOff,Hand,Scan,Check,LoaderCircle,Video,TriangleAlert} from 'lucide-react'

// Shared frame corners mark where a take starts and where its words land.
export function SignMark({children}:{children?:React.ReactNode}){
  return <span className="signMark" aria-hidden="true"><Scan/>{children||<Hand/>}</span>
}

export function SignStatus({status,stream,checking,busy,blocked,live,locked,unavailable,done,hasText}:{
  status:string,stream:boolean,checking:boolean,busy:boolean,blocked:boolean,live:boolean,locked:boolean,unavailable:boolean,done?:boolean,hasText?:boolean
}){
  const signing=busy&&status.startsWith('Signing')
  const translating=busy&&status.includes('finalizing')
  const connecting=busy&&!signing&&!translating
  const problem=!busy&&!checking&&status.startsWith('Camera off · ')&&
    !['Translation ready','Canceled','Preview closed'].some(s=>status.endsWith(s))
  const denied=problem&&/allow camera|access denied/i.test(status)
  const title=checking?(stream?'Camera preview':'Opening camera…'):
    signing?'Signing':translating?'Translating…':connecting?(stream?'Connecting…':'Opening camera…'):
    denied?'Camera access blocked':problem?'Signing stopped':done?'Inserted':blocked?'Review your take':
    unavailable?'Live signing unavailable':locked?'Checking live signing…':
    !live?'Practice mode':hasText?'Review your draft':'Ready to start'
  const detail=checking?(stream?'Local only · No translation':'Waiting for permission'):
    signing?(status.includes('second turn')?'Sign now · second turn':'Sign now · Video only'):
    translating?(status.includes('unavailable')?'Camera off · Finishing the first take only':'Camera off · Waiting for text'):
    connecting?(stream?'Camera on · Wait to sign':'Wait to sign'):
    problem?status:done?'Camera off · Nothing sent':!live?'Camera off · Try an example or type':
    locked?'Camera off · You can still type':status==='Camera off'?'Camera off · Live dictation':status
  const Icon=signing?Hand:checking&&stream?Video:busy||checking?LoaderCircle:problem||unavailable?TriangleAlert:
    done?Check:CameraOff
  return <div className="sfStatus" data-state={signing?'sign':problem?'error':'idle'}>
    <SignMark><Icon/></SignMark>
    <div role="status" aria-atomic="true"><strong>{title}</strong><span>{detail}</span></div>
  </div>
}

export function CameraChoice(){
  const [choices,set]=useState<MediaDeviceInfo[]>([])
  const [value,choose]=useState(selectedCamera)
  const [error,warn]=useState('')
  useEffect(()=>{
    const devices=navigator.mediaDevices
    let active=true
    const update=async()=>{
      try{
        const list=await devices.enumerateDevices()
        if(active)set(list.filter(d=>d.kind==='videoinput'&&d.deviceId))
      }catch{if(active)warn('Camera list unavailable. Check camera permissions.')}
    }
    void update()
    devices?.addEventListener?.('devicechange',update)
    return ()=>{active=false;devices?.removeEventListener?.('devicechange',update)}
  },[])
  return <><label className="cameraChoice">Editor camera
    <select value={value} onChange={e=>{
      if(saveCamera(e.target.value)){choose(e.target.value);warn('')}
      else warn('Couldn’t save your camera choice.')
    }}>
      <option value="">System default</option>
      {value&&!choices.some(c=>c.deviceId===value)&&<option value={value}>Saved camera · check access</option>}
      {choices.map((c,i)=><option key={c.deviceId} value={c.deviceId}>{c.label||'Camera '+(i+1)}</option>)}
    </select></label>
    <p>{error||(window.platform?.name==='Windows'?'Flowbar uses the system default.':'Applies next time you open the editor camera. Use Preview camera to grant access. The Flowbar uses the system default.')}</p></>
}
