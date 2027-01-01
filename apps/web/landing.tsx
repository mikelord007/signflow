import {useState} from 'react'
import {ArrowRight,ArrowUpRight,Bluetooth,Check,ChevronDown,FileText,Hand,MousePointer2,RefreshCw,Undo2,X} from 'lucide-react'
import {Nova} from '../../packages/ui/pip'
import {WelcomeArt} from '../../packages/ui/tour-art'
import {Portrait} from './portrait'

function Windows(){
  return <svg width="17" height="17" viewBox="0 0 17 17" fill="currentColor" aria-hidden="true">
    <path d="M0 0h8v8H0zM9 0h8v8H9zM0 9h8v8H0zM9 9h8v8H9z"/>
  </svg>
}

function How(){
  return <section className="howBlock" id="how" tabIndex={-1}>
    <div className="wrap">
      <h2>How it works</h2>
      <ol className="walkthrough">
        <li><div aria-hidden="true"><kbd>Caps Lock</kbd><strong>× 2</strong></div>
          <h3>Place your cursor</h3><p>Click a text field and double-tap Caps Lock to bring up the Flowbar.</p></li>
        <li><div aria-hidden="true"><span className="sampleBar"><X/><Hand/>Sign now<Check/></span></div>
          <h3>Sign your message</h3><p>Wait for “Sign now,” then sign in ASL. Double-tap again to finish.</p></li>
        <li><div aria-hidden="true"><span className="sampleText">Thursday works for me.</span></div>
          <h3>Check your words</h3><p>Your English draft appears in supported apps. Edit it there and send it when you’re ready.</p></li>
      </ol>
    </div>
  </section>
}

function Correction(){
  const [changed,correct]=useState(false)
  return <div className="draftExample">
    <strong><FileText/> Your draft</strong>
    <p aria-live="polite">Hi <mark>{changed?'Ada':'Maya'}</mark>, Thursday at three works for me.</p>
    <button onClick={()=>correct(!changed)}>{changed?<><Undo2/>Undo</>:<><RefreshCw/>Change Maya to Ada</>}</button>
  </div>
}

function FindSetting(){
  const [shown,show]=useState(false)
  return <div className="settingExample">
    <div><Nova/><strong>“Show me where Bluetooth is.”</strong></div>
    <div className="bluetooth"><Bluetooth/> Bluetooth <span>Off</span><i aria-hidden="true"/>
      {shown&&<svg viewBox="0 0 110 65" fill="none" aria-hidden="true"><path d="M78 9C34-5-12 28 18 50C44 72 113 50 100 24Q93 5 54 8" stroke="#de442a" strokeWidth="4" strokeLinecap="round"/></svg>}
    </div>
    <button onClick={()=>show(!shown)} aria-pressed={shown}>{shown?'Clear highlight':'Show the switch'}</button>
    <span className="srOnly" role="status">{shown&&'Nova circled the switch. Bluetooth is still off.'}</span>
  </div>
}

const examples=[
  {name:'Dictation',Icon:FileText,title:'Change just one name.',body:'Select a word in your SignFlow draft and sign its replacement. The rest of the sentence stays put. Undo brings the original back.',Scene:Correction},
  {name:'Flow Dive',Icon:MousePointer2,title:'Ask Nova to show you.',body:'Sign a request and Nova can open Windows Settings, circle a switch or draw on your screen. Sign a follow-up to change direction. Press Esc to stop.',Scene:FindSetting},
  {name:'My Signs',Icon:Hand,title:'A sign for someone you know.',body:'Give a name like “Manuj” or a favorite phrase its own sign. Repeat the movement twice, test it on your PC, then use it in dictation or a request to Nova.',Scene:()=> <WelcomeArt scene="signs"/>}
]
function Features(){
  const [chosen,choose]=useState(0)
  const {title,body,Scene}=examples[chosen]
  return <section id="features" className="examples wrap">
    <h2>Inside SignFlow</h2>
    <div className="pickExample" role="group" aria-label="Windows feature examples">
      {examples.map(({name,Icon},index)=><button key={name} aria-pressed={index===chosen} onClick={()=>choose(index)}><Icon/>{name}</button>)}
    </div>
    <div className="exampleBody">
      <div aria-live="polite"><h3>{title}</h3><p>{body}</p></div>
      <div className="illustration" role="group" aria-label="Illustrated example"><Scene/></div>
    </div>
  </section>
}

function Engineering(){
  return <section className="engineering" id="engineering"><div className="wrap">
    <div><h2>Under the hood</h2><p>What happens between your first movement and the words on screen?</p></div>
    <div className="decisions">
      <details open><summary>Keeping the first frames <ChevronDown/></summary>
        <p>On Windows, the camera starts while SignFlow connects to Sign-Speak. It can hold early frames in memory and send them in order when the connection is ready.</p>
        <p>The median time to “Sign now” was <strong>459 ms</strong> in 12 virtual-camera trials on Windows x64 with SignFlow 0.6.1. That measures camera readiness. Translation takes longer.</p>
      </details>
      <details><summary>Checking the whole sentence <ChevronDown/></summary>
        <p>One test clip expressed two ideas. An early reading caught “that does not make sense” and a later one caught “that is not fair.” We tested which final translation kept both.</p>
        <p>On that clip, View kept both ideas in three of four live trials. Glance did so in zero of four. We chose View for the Windows build. One clip can’t predict accuracy for other signers.</p>
      </details>
      <details><summary>Recognizing a sign at different speeds <ChevronDown/></summary>
        <p>My Signs tracks 21 points on each hand. It uses dynamic time warping to line up the same movement at different speeds. If two saved signs look too similar, it can return no match.</p>
        <p>Training and testing work locally. The library stores hand positions and your text without saving video.</p>
      </details>
      <details><summary>Protecting the rest of your draft <ChevronDown/></summary>
        <p>The Windows editor remembers the selected text, the draft version and the signing session. It applies a matching edit once, restores the cursor and leaves your clipboard alone.</p>
      </details>
    </div>
  </div></section>
}

export function Landing({download,standalone}:{download:string,standalone:boolean}){
  return <div className="landing">
    <header className="introBlock">
      <div className="wrap">
        <div className="headline">
          <h1>Sign in ASL. <span>Write and control <br/>your computer<span>.</span></span></h1>
          <p>Turn American Sign Language into editable English, or ask Nova to open apps and show you where to click.</p>
          <div className="cta"><a className="button primary" href="/try">Try the demo <ArrowRight/></a>
            <a className="button secondary" href={download||'/#windows'}><Windows/>{download||standalone?'Download for Windows':'Windows preview'}</a></div>
        </div>
        <Portrait/>
      </div>
    </header>
    <How/>
    <Features/>
    <Engineering/>
    <section className="availability wrap" id="platforms">
      <h2>Try SignFlow</h2>
      <div>
        <div><h3>In your browser</h3><p>Practice replying to a message with sample translations. No camera, account or ASL experience needed.</p><a href="/try">Open the practice inbox <ArrowRight/></a></div>
        <div id="windows" tabIndex={-1}><h3>On Windows</h3><p>The unsigned Windows x64 preview is available by invitation. Verify the checksum before installing.</p>
          {standalone?<p>Use the installer included with your invitation.</p>:<a href={download||'https://github.com/mikelord007/signflow/releases/tag/v0.7.0-windows-c506189'}>{download?'Get the installer':'Open private GitHub release'} <ArrowUpRight/></a>}</div>
      </div>
      <p className="dataNote">Live ASL translation sends camera video to Sign-Speak. For screen tasks, Nova shares the active display with OpenAI. <a href="/privacy">Privacy guide <ArrowRight/></a></p>
    </section>
  </div>
}
