import {useState} from 'react'
import {Pause,Play} from 'lucide-react'
import {Nova} from './pip'

// The same portrait is used in the static welcome and both Windows demos.
function Signer(){
  return <>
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
    <path d="M158 124Q178 149 198 126" stroke="#218773" strokeWidth="2.6" strokeLinecap="round"/>
  </>
}

function Sleeve(){
  return <>
    <path fill="#91f0cc" d="M217 155L230 112L259 105L276 158Q281 177 263 186H227Z"/>
    <path d="M217 155L230 112L259 105" stroke="#218773" strokeWidth="2.6" strokeLinecap="round"/>
  </>
}

export function WavingSigner(){
  return <>
    <Signer/>
    <g className="waveArm">
      <g className="waveHand">
        <path fill="#ffb789" d="M239 122L231 106Q221 103 215 91L206 76C202 69 209 66 214 71L224 81L215 54C213 47 221 45 224 51L234 72L230 43C229 36 238 34 240 42L245 69L245 46C245 38 254 39 254 46L255 72L261 58C264 51 271 55 269 61L262 91Q260 99 253 104L259 116Z"/>
        <path d="M223 81Q239 78 239 93" stroke="#cb6247" strokeWidth="2" strokeLinecap="round"/>
      </g>
      <Sleeve/>
    </g>
    <path className="waveLines" d="M267 34q12 2 15 13m-10 -25q18 3 23 21" stroke="#ffad86" strokeWidth="4" strokeLinecap="round"/>
  </>
}

function Hello(){
  return <>
    <WavingSigner/>
    <path d="M90 54V33h21M91 134v20h20" stroke="#fff" strokeWidth="3" strokeLinecap="round"/>
    <g className="helloBubble">
      <path fill="white" d="M284 87q0 -14 14 -14h74q14 0 14 14v22q0 14 -14 14h-69l-19 13Z"/>
      <text x="335" y="106" fill="#242456" textAnchor="middle" fontSize="23" fontWeight="700">Hello!</text>
    </g>
  </>
}

// An illustrative request, not a vocabulary lesson. Both forearms open
// from the chest. Nova then flies to the Calculator icon and opens it.
function Request(){
  return <>
    <g transform="translate(-58 22) scale(.882)">
      <Signer/>
      {[false,true].map(left=><g key={String(left)} transform={left?'translate(354) scale(-1 1)':undefined}>
        <g className="requestArm">
          <path fill="#ffb789" d="M209 150l-7-14q-5-10-1-20l8-21q3-6 7-1l3-8q3-6 7-1q5-1 5 5q5 0 4 6q5 1 2 8l-6 21q-1 7-6 15v14z"/>
          <path d="M225 89l-7 19m12-14-6 17m10-11-5 14m-26-2q10-12 14-7q3 4-3 11l-4 7"
            stroke="#c16b4b" strokeWidth="1.7" strokeLinecap="round"/>
          <path fill="#91f0cc" stroke="#218773" strokeWidth="2.6" d="M210 191l-12-48 29-8 24 56"/>
        </g>
      </g>)}
    </g>
    <path d="M291 138h28l5 21h-38z" fill="#bbbff8"/>
    <path d="M273 160h65" stroke="#e0e1ff" strokeWidth="6" strokeLinecap="round"/>
    <rect x="214" y="32" width="182" height="111" rx="10" fill="#e0e1ff"/>
    <rect x="220" y="38" width="170" height="96" rx="5" fill="#5655b3"/>
    <path d="M220 108Q264 42 316 84T390 70V129Q390 134 385 134H225Q220 134 220 129Z" fill="#7475dd"/>
    <g className="calcIcon">
      <rect x="234" y="55" width="21" height="24" rx="4" fill="white"/>
      <path d="M238 61h13m-13 6h3m2 0h3m2 0h3m-13 5h3m2 0h3m2 0h3" stroke="#4944bd" strokeWidth="3"/>
    </g>
    <g className="calcWindow">
      <rect x="266" y="45" width="85" height="82" rx="6" fill="white"/>
      <text x="274" y="59" fontSize="10" fontWeight="650" fill="#242456">Calculator</text>
      <rect x="273" y="64" width="71" height="20" rx="3" fill="#e9eaff"/>
      <text x="339" y="79" textAnchor="end" fontSize="14" fontWeight="600" fill="#242456">0</text>
      {Array.from({length:12},(_,i)=><rect key={i} x={273+i%4*18} y={89+Math.floor(i/4)*11}
        width="16" height="9" rx="2" fill={i===11?'#4944bd':i%4===3?'#aaaafa':'#d8dbea'}/>)}
    </g>
    <g className="requestBubble">
      <path d="M146 6h130q12 0 12 12v10q0 12-12 12H150l-16 10V18q0-12 12-12" fill="white"/>
      <text x="211" y="29" fill="#242456" textAnchor="middle" fontSize="16" fontWeight="680">Open Calculator</text>
    </g>
    <g className="novaFlight"><Nova/></g>
  </>
}

// A personal gesture for a chosen phrase. The two checks follow the two takes.
function PersonalSign(){
  return <>
    <g transform="translate(-50 15) scale(.92)">
      <Signer/>
      <g className="personalArm">
        <g className="personalHand">
          <path fill="#ffb789" d="M234 118l-5-15q-10-5-11-17l-1-10q0-6 7-6l-10-23c-3-8 6-11 10-4l14 25 6-31c2-8 12-6 11 2l-4 33q7-4 10 3 8-1 7 9l-2 9q-1 7-11 13l2 8z"/>
          <path d="M224 70q8-1 18 7t-2 10l-10-4m7 4q6 3 5 10m9-24-4 10q-1 7 8 5l5-12m-5 12q4 5 9 0"
            stroke="#cc6747" strokeWidth="2" strokeLinecap="round"/>
        </g>
        <Sleeve/>
      </g>
    </g>
    <g transform="translate(226 36)">
      <rect width="171" height="114" rx="16" fill="white"/>
      <text x="85.5" y="32" textAnchor="middle" fill="#242456" fontSize="20" fontWeight="700">See you soon!</text>
      <path d="M51 64h69" stroke="#d9dcf2" strokeWidth="4"/>
      <path className="takeLine" d="M51 64h69" stroke="#4944bd" strokeWidth="4"/>
      {[51,120].map((x,i)=><g key={i} transform={'translate('+x+' 64)'}>
        <circle r="16" fill="#e9eaff"/>
        <text textAnchor="middle" y="5" fontSize="15" fontWeight="650" fill="#4944bd">{i+1}</text>
        <g className={i?'takeTwo':'takeOne'}>
          <circle r="16" fill="#94f2cb"/>
          <path d="M-7 0l5 5L7-5" stroke="#242456" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
        </g>
      </g>)}
      <g textAnchor="middle" fontSize="14" fontWeight="650" fill="#4944bd">
        <text x="85.5" y="101" className="takePrompt" opacity="0">Sign twice</text>
        <text x="85.5" y="101" className="takeSaved">Sign saved</text>
      </g>
    </g>
  </>
}

export function WelcomeArt({scene}:{scene?:'hello'|'nova'|'signs'}){
  const [paused,pause]=useState(false)
  const art=(
    <svg className="sfHello" viewBox="0 0 420 186" fill="none" aria-hidden="true">
      <rect width="420" height="186" rx="21" fill="#242456"/>
      <path d="M0 138Q56 159 132 79T301 87T420 87M0 147Q56 168 132 88T301 96T420 96M0 156Q56 177 132 97T301 105T420 105" stroke="#55549a" strokeWidth="2"/>
      {scene==='signs'?<PersonalSign/>:scene==='nova'?<Request/>:<Hello/>}
    </svg>
  )
  if(!scene)return art
  const action=paused?'Play animation':'Pause animation'
  return <div className="tourFilm" data-paused={paused}>
    <div role="img" aria-label={scene==='signs'?'A signer repeats a personal gesture twice to save the phrase “See you soon!”':scene==='nova'?'A signer asks Nova to open Calculator. Nova flies to the icon and opens the app.':'A signer waves and “Hello!” appears as text.'}>{art}</div>
    <button type="button" className="icon filmControl" onClick={()=>pause(!paused)} aria-label={action} title={action}>
      {paused?<Play/>:<Pause/>}
    </button>
  </div>
}
