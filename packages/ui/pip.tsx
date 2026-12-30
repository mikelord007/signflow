import type {MascotStatus} from './platform'

// A compact butterfly. Draw the two wings in one coordinate system so they
// can fold inward together without moving the face, caption or hit target.
export function Pip({state='idle'}:{state?:MascotStatus['state']}){
  const busy=state==='working'||state==='waiting',sad=state==='error'
  const ink='#103833'
  return <svg className="pip" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 96 96" width="48" height="48" fill="none" strokeLinecap="round">
    <circle cx="48" cy="48" r="47" fill="#114340" stroke="#d8fff1" strokeWidth="2"/>
    <g className="pipWings">
      {[false,true].map(right=><g key={String(right)} transform={right?'translate(96) scale(-1 1)':undefined}>
        <path d="M42 51C21 35 4 52 9 69C13 85 33 91 42 66Z" fill="#168d9d" stroke={ink} strokeWidth="3"/>
        <path d="M36 59C25 51 10 56 14 68C18 79 28 81 36 70Z" fill="#4fe5c4"/>
        <ellipse cx="23" cy="67" rx="4" ry="6" transform="rotate(-37 23 67)" fill="#d0ffe5"/>
        <path d="M46 51C42 29 19 5 6 14C-5 22 1 62 29 59Z" fill="#33d5b9" stroke={ink} strokeWidth="3"/>
        <path d="M35 42C26 23 6 10 6 26Q7 48 29 50Z" fill="#9bffe0"/>
        <path d="M9 24C10 16 21 24 23 31Q24 34 20 33Q9 31 9 24" fill="#fffbdc"/>
        <circle cx="14" cy="38" r="3" fill="#fffbdc"/>
      </g>)}
    </g>
    <ellipse cx="48" cy="68" rx="13" ry="18" fill="#ffad51" stroke={ink} strokeWidth="3"/>
    <path d="M40 77Q48 81 56 77" stroke="#ffe29a" strokeWidth="4"/>
    <g className="mascotFace">
      <path d="M44 30Q45 17 35 13M52 30Q51 17 61 13" stroke="#ffedb3" strokeWidth="4"/>
      {[34,62].map(x=><circle key={x} cx={x} cy="12" r="5" fill="#ffc465"/>)}
      <path d="M48 24C31 24 21 36 21 49C21 64 33 69 48 69S75 64 75 49C75 36 65 24 48 24Z"
        stroke={ink} strokeWidth="3" fill="#ffe3a2"/>
      <path d="M48 25C32 25 23 37 23 48C23 58 32 64 48 64S73 58 73 48C73 37 64 25 48 25" fill="#fff9df"/>
      {[30,66].map(x=><ellipse key={x} cx={x} cy="55" rx="5" ry="3.5" fill="#ff9284"/>)}
      <g className="mascotEyes">
        {state==='done'?<path d="M30 48Q35 37 40 48M56 48Q61 37 66 48" stroke={ink} strokeWidth="4.5"/>:
          [35,61].map(x=><g key={x} transform={busy?'translate(1 -2)':undefined}>
            <ellipse cx={x} cy="46" rx="5.4" ry="7" fill={ink}/>
            <circle cx={x-1.4} cy="43.5" r="1.9" fill="white"/>
          </g>)}
      </g>
      {busy||state==='review'?<ellipse cx="48" cy="56" rx="3" ry="3.5" fill={ink}/>:
        <path d={sad?'M44 58Q48 53 52 58':'M43 54Q48 61 53 54'} strokeWidth="3.5" stroke={ink}/>}
    </g>
    {[34,62].map(x=><ellipse key={x} cx={x} cy="68" rx="5.5" ry="6.5" fill="#fff5ce" stroke={ink} strokeWidth="3"/>)}
  </svg>
}
