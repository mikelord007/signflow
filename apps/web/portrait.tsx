import {Mark} from '../../packages/ui/brand'
import {Nova} from '../../packages/ui/pip'
import {WavingSigner} from '../../packages/ui/tour-art'
import {MessageSquareText} from 'lucide-react'

// The tour's greeting is illustrative, not a sign-by-sign transcription.
export function Portrait(){
  return <div className="portrait" role="img" aria-label="A woman signs at a laptop. A draft appears at her cursor reading “Thursday works for me.”">
    <svg viewBox="0 0 660 502" aria-hidden="true" fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path fill="#dfdffc" d="M89 404C-17 283 75 102 210 55C361 1 530 101 595 218C644 309 612 373 557 404Z"/>
      <g stroke="#fff" strokeWidth="2" opacity=".8">
        {[0,11,22].map(n=><path key={n} transform={'translate(0 '+n+')'} d="M30 206Q97 135 180 208T369 257C500 214 520 128 646 196"/>)}
      </g>
      <ellipse cx="337" cy="405" rx="307" ry="15" fill="#ceceef"/>
      <path d="M43 399H623" stroke="#7974c1" strokeWidth="3"/>
      <g transform="translate(-106 12) scale(2.08)">
        <WavingSigner/>
      </g>
      {/* Leaves and terracotta pot */}
      <g transform="translate(77 394)">
        <path d="M-1-42C-2-111-55-112-58-112C-56-91-47-60-1-42" fill="#3db39a"/>
        <path d="M0-46C-22-83-5-131 16-146Q40-97 0-46" fill="#25937e"/>
        <path d="M3-46Q14-93 53-94Q49-55 3-46" fill="#57cbb0"/>
        <path d="M1-35L10-121M1-41Q-10-71-42-96M1-39Q17-71 37-80" stroke="#196756" strokeWidth="3"/>
        <path d="M-31-48H31L25-8Q24 5 14 5H-14Q-24 5-25-8Z" fill="#ffac7e"/>
        <path d="M-31-48H31L29-37H-30Z" fill="#eb8255"/>
        <rect x="-36" y="-56" width="72" height="12" rx="5" fill="#ffb68c"/>
      </g>
      {/* Laptop */}
      <path d="M290 390L321 252Q323 241 335 241H585Q602 241 598 258L569 390Z" fill="#8886d8"/>
      <path d="M298 390L329 254Q331 244 343 244H588Q602 244 599 258L570 390Z" fill="#34336d"/>
      <path d="M214 386H570V390Q570 401 556 401H231Q214 401 214 386" fill="#242456"/>
      <path d="M220 386H305V390H220Z" fill="#7674bf"/>
      <g transform="translate(431 295) skewX(-11)" color="white"><Mark size={48}/></g>
      <path d="M590 99C634 91 650 37 627 36C598 35 620 99 665 61" stroke="#8481d0" strokeDasharray="5 8" strokeWidth="2.5"/>
      <g className="flyingNova"><g transform="translate(510 46) rotate(13 44 44) scale(1.9)"><Nova/></g></g>
      <path fill="#ff9161" d="M100 78Q102 102 124 103Q102 106 100 128Q96 106 76 103Q96 100 100 78"/>
      <path fill="#7773cb" d="M567 174Q570 191 585 193Q570 195 567 212Q565 195 550 193Q565 191 567 174"/>
      <path fill="#aaa7eb" d="M54 147Q56 160 67 161Q56 163 54 175Q52 163 41 161Q52 160 54 147"/>
      <circle cx="612" cy="215" r="6" fill="#ffac7e"/>
    </svg>
    <div className="draftBubble"><MessageSquareText/><span>Thursday works for me.</span></div>
  </div>
}
