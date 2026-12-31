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

// A greeting, never used as a sign lesson or a camera feed.
export function WelcomeArt(){
  return <svg className="sfHello" viewBox="0 0 420 186" fill="none" aria-hidden="true">
    <rect width="420" height="186" rx="21" fill="#242456"/>
    <path d="M0 138Q56 159 132 79T301 87T420 87M0 147Q56 168 132 88T301 96T420 96M0 156Q56 177 132 97T301 105T420 105" stroke="#55549a" strokeWidth="2"/>
    <circle cx="179" cy="99" r="85" fill="#aaaafa"/>
    <path fill="#171736" d="M114 148Q101 125 118 97C124 85 112 65 132 54C123 29 158 11 179 27C206 22 217 42 213 62C232 82 216 100 227 113Q244 139 225 153Z"/>
    <path fill="#ff995f" d="M159 92H192L196 124L219 130L169 168L145 121L158 116Z"/>
    <path fill="#b94d35" d="M159 94L192 93L194 117Q168 115 159 94"/>
    <path fill="#ffb789" d="M143 78Q146 55 170 45Q186 63 206 62L205 86C205 123 154 110 151 89C137 91 134 72 143 78"/>
    <g stroke="#242143" strokeWidth="2.7" strokeLinecap="round">
      <path d="M161 76q3 -4 7 -1m20 0q4 -4 7 1M175 94q8 6 14 -2"/>
      <path d="M181 76l3 9h-4" stroke="#b5563c" strokeWidth="2"/>
    </g>
    <circle cx="146" cy="90" r="4" fill="#fff"/>
    <path fill="#91f0cc" d="M85 186Q99 139 121 131L155 115Q181 149 198 118L232 127L254 186Z"/>
    <path fill="#42b69a" d="M117 186L129 154L138 186M221 149L243 166L248 186H218Z"/>
    <path fill="#ffb789" d="M239 122L231 106Q221 103 215 91L206 76C202 69 209 66 214 71L224 81L215 54C213 47 221 45 224 51L234 72L230 43C229 36 238 34 240 42L245 69L245 46C245 38 254 39 254 46L255 72L261 58C264 51 271 55 269 61L262 91Q260 99 253 104L259 116Z"/>
    <path d="M223 81Q239 78 239 93" stroke="#cb6247" strokeWidth="2" strokeLinecap="round"/>
    <path fill="#91f0cc" d="M217 155L230 112L259 105L276 158Q281 177 263 186H227Z"/>
    <path d="M217 155L230 112L259 105M158 124Q178 149 198 126" stroke="#218773" strokeWidth="2.6" strokeLinecap="round"/>
    <path d="M267 34q12 2 15 13m-10 -25q18 3 23 21" stroke="#ffad86" strokeWidth="4" strokeLinecap="round"/>
    <path d="M90 54V33h21M91 134v20h20" stroke="#fff" strokeWidth="3" strokeLinecap="round"/>
    <path fill="white" d="M284 87q0 -14 14 -14h74q14 0 14 14v22q0 14 -14 14h-69l-19 13Z"/>
    <text x="335" y="106" fill="#242456" textAnchor="middle" fontSize="23" fontWeight="700">Hello!</text>
  </svg>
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
