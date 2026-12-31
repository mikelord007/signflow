import type {MascotStatus} from './platform'

// Keep the face and the hit target still while the two wings fold together.
export function Nova({state='idle'}:{state?:MascotStatus['stage']}){
  const looking=state==='working'||state==='waiting'||state==='thinking'
  const asking=state==='proposal'||state==='confirmation'||state==='review'
  const ink='var(--sf-night,#242456)',mint='var(--sf-mint,#94f2cb)',peach='var(--sf-peach,#ffad86)'
  return <svg className="pip" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 96 96" width="48" height="48" fill="none" strokeLinecap="round" strokeLinejoin="round">
    <g stroke="#fff" strokeWidth="8">
      <path d="M43 33C28 7 5 2 5 21S9 47 18 54C-1 80 29 90 39 81Q48 94 57 81C67 90 97 80 78 54C87 47 91 40 91 21S68 7 53 33Z" fill={ink}/>
      <path d="M44 32Q44 19 36 11M52 32Q52 19 60 11"/>
      {[36,60].map(x=><circle key={x} cx={x} cy="11" r="6"/>)}
    </g>
    <g className="pipWings" stroke={ink} strokeWidth="4">
      {[false,true].map(right=><g key={String(right)} transform={right?'translate(96) scale(-1 1)':undefined}>
        <path d="M43 49C15 40 1 69 17 80C33 91 44 76 43 49Z" fill={mint}/>
        <path d="M45 50C42 30 4 -4 5 21Q4 57 30 58Z" fill="#c9ceff"/>
        <path d="M14 24Q25 30 29 42Q16 42 14 24Z" fill="white" stroke="none"/>
        <ellipse cx="22" cy="67" rx="4" ry="6" transform="rotate(38 22 67)" fill="#fff" stroke="none"/>
      </g>)}
    </g>
    <ellipse cx="48" cy="70" rx="12" ry="17" fill={peach} stroke={ink} strokeWidth="4"/>
    <path d="M40 75Q48 79 56 75" stroke={ink} strokeWidth="4"/>
    <g className="mascotFace">
      <path d="M44 33Q44 19 36 11M52 33Q52 19 60 11" stroke={ink} strokeWidth="4"/>
      {[36,60].map(x=><circle key={x} cx={x} cy="11" r="5.5" fill={peach} stroke={ink} strokeWidth="3"/>)}
      <path d="M48 26C33 26 22 37 22 49C22 64 34 68 48 68S74 64 74 49C74 37 63 26 48 26Z"
        fill="#fff9ec" stroke={ink} strokeWidth="4"/>
      {[31,65].map(x=><ellipse key={x} cx={x} cy="55" rx="5" ry="3.5" fill={peach}/>)}
      {state==='done'?<path d="M31 48Q36 38 41 48M55 48Q60 38 65 48" stroke={ink} strokeWidth="4.5"/>:
        state==='canceled'?<path d="M31 48h9M56 48h9" stroke={ink} strokeWidth="4.5"/>:
        [36,60].map(x=><g key={x} transform={looking?'translate(2 -2)':undefined}>
          <ellipse cx={x} cy="46" rx="5" ry={asking?8:6.6} fill={ink}/>
          <circle cx={x-1} cy="44" r="1.9" fill="white"/>
        </g>)}
      {looking||asking||state==='response'?<ellipse cx="48" cy="56" rx="3" ry="3.5" fill={ink}/>:
        <path d={state==='error'?'M44 58Q48 53 52 58':'M43 54Q48 61 53 54'} strokeWidth="3.5" stroke={ink}/>}
    </g>
  </svg>
}
