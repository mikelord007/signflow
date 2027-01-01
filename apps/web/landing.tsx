import {useState} from 'react'
import {Play,Video,Bluetooth,Check,ChevronDown,FileText,Hand,MousePointer2,ArrowRight,X} from 'lucide-react'
import {Nova} from '../../packages/ui/pip'
import {WavingSigner,WelcomeArt} from '../../packages/ui/tour-art'
import {Portrait} from './portrait'
import {DownloadButton} from './downloads'

// Supply the public film URL when the captioned demo is available.
const videoUrl=''

function How(){
  return <section className="howBlock" id="how" tabIndex={-1}>
    <div className="wrap">
      <h2>How it works</h2>
      <ol className="walkthrough">
        <li><div aria-hidden="true"><kbd>Caps Lock</kbd><strong>× 2</strong></div>
          <h3>Place your cursor</h3><p>Click a text field and double-tap Caps Lock to bring up the Flowbar.</p></li>
        <li><div className="sampleCapture" aria-hidden="true">
          <div className="webcamPreview">
            <svg viewBox="20 0 320 186" fill="none"><WavingSigner/></svg>
            <Video/>
          </div>
          <span className="sampleBar"><X/><Hand/>Sign now<Check/></span>
        </div>
          <h3>Sign your message</h3><p>When you see “Sign now,” sign to your webcam. Double-tap again to finish.</p></li>
        <li><div aria-hidden="true"><span className="sampleText">Thursday works for me.</span></div>
          <h3>Check your words</h3><p>Your English draft appears in supported apps. Edit it there and send it when you’re ready.</p></li>
      </ol>
    </div>
  </section>
}

const messages=[
  'Can you pick up dinner on your way home? I’ll be back by six.',
  'Thanks for the notes. I’ll send the revised proposal tomorrow.',
  'I had a great time at the park today. Let’s go again soon!'
]
function Dictation(){
  const [example,select]=useState(0)
  return <div className="draftExample">
    <div className="signToText" aria-hidden="true">
      <svg viewBox="20 0 320 186" fill="none"><WavingSigner/></svg>
      <ArrowRight/><FileText/>
    </div>
    <label htmlFor="exampleDraft">Your draft</label>
    <textarea id="exampleDraft" key={example} defaultValue={messages[example]} rows={3}/>
    <div className="exampleActions">
      <span role="status">Example {example+1} of {messages.length}</span>
      <button onClick={()=>select((example+1)%messages.length)}>Next example <ArrowRight/></button>
    </div>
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
  {name:'Dictation',Icon:FileText,title:'Sign whatever’s on your mind.',body:'Write a quick reply, a work email or a longer story. Sign in ASL and SignFlow turns your words into English you can edit right where you’re writing.',Scene:Dictation},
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
      <details><summary>What leaves your device? <ChevronDown/></summary>
        <p>Live ASL translation sends camera video to Sign-Speak without microphone audio. For screen tasks, Nova shares the active display with OpenAI. <a href="/privacy">Read the privacy guide</a>.</p>
      </details>
    </div>
  </div></section>
}

export function Landing({openDownloads,standalone}:{openDownloads:()=>void,standalone:boolean}){
  return <div className="landing">
    <header className="introBlock">
      <div className="wrap">
        <div className="headline">
          <h1>Sign in ASL. <span>Write and control <br/>your computer<span>.</span></span></h1>
          <p>Turn American Sign Language into editable English, or ask Nova to open apps and show you where to click.</p>
          <div className="cta">
            {standalone?<a className="button primary" href="/try">Open practice inbox</a>:<DownloadButton open={openDownloads}/>}
            {videoUrl&&!standalone&&<a className="button secondary" href={videoUrl}><Play/>Watch demo</a>}
          </div>
        </div>
        <Portrait/>
      </div>
    </header>
    <How/>
    <Features/>
    <Engineering/>
  </div>
}
