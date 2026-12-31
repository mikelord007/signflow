import {useState,type ReactNode} from 'react'
import {ArrowRight,ArrowUpRight,Video,Monitor,ShieldCheck,Menu,X,MousePointer2,Hand,TextSelect,Download,Play} from 'lucide-react'
import {Brand} from '../../packages/ui/brand'
import {enabled} from '../../packages/ui/camera'

declare const WINDOWS_DOWNLOAD:string
const standalone=location.protocol==='file:'
const here=standalone?(location.hash.slice(1).split('#')[0]||'/'):location.pathname
if(standalone){
  // Keep local demos navigable even when opened straight from a download folder.
  document.addEventListener('click',event=>{
    const href=(event.target as Element).closest('a')?.getAttribute('href')
    if(!href?.startsWith('/'))return
    event.preventDefault()
    const [path,fragment]=href.split('#')
    if(here!==path){
      location.hash=href
      location.reload()
    }else{
      const target=document.getElementById(fragment||'root')
      target?.scrollIntoView()
      target?.focus({preventScroll:true})
    }
  })
  addEventListener('hashchange',()=>location.reload())
  addEventListener('load',()=>document.getElementById(location.hash.split('#')[2])?.scrollIntoView())
}
const practice=here.endsWith('/try')||here==='/try/'
function Nav(){
  const [open,toggle]=useState(false)
  return <nav><a className="logo" href="/" aria-label="SignFlow home"><Brand/></a>
    <div className={'links '+(open?'open':'')} onClick={()=>toggle(false)}><a href="/#how">How it works</a><a href="/#platforms">Platforms</a><a href="/privacy">Privacy</a><a href="/support">Support</a></div>
    <a className="button primary" href={practice?'/':'/try'}>{practice?'Home':'Try the demo'}<ArrowUpRight/></a>
    <button className="hamburger icon" aria-expanded={open} aria-label="Menu" onClick={()=>toggle(!open)}>{open?<X/>:<Menu/>}</button>
  </nav>
}

function Waves(){
  return <svg className="waves" viewBox="0 0 1440 550" preserveAspectRatio="none" aria-hidden="true" fill="none">
    {Array.from({length:22},(_,i)=><g key={i} strokeWidth="1.25">
      <path stroke="#60ab98" d={`M-40 ${100+i*10} C 95 ${75+i*7}, 108 ${425-i*6}, 283 ${342+i*4} S 519 ${463+i*6}, 621 530`}/>
      <path stroke="#60ab98" d={`M1490 ${116+i*10} C1328 ${58+i*7} 1341 ${358+i*3} 1184 ${302+i*7} S 1014 ${492+i*3} 835 510`}/>
    </g>)}
  </svg>
}

function Privacy(){return <>
  <h2>Your privacy in SignFlow</h2>
  <p>Practice uses fictional messages and sample translations. You can explore the inbox without a camera or account.</p>

  <h3>What stays on your device?</h3>
  <p>SignFlow holds your draft and pinned passages in memory while you work. SignFlow checks spellings, possible corrections and policy questions on your device. It compares messages when you choose to share a new one.</p>
  <p>Screen context is optional. Review and redact text before use. With your consent, connected context resolution sends the accepted English translation and approved excerpts to a text model. Screenshots stay local. The offline demo uses scripted replies.</p>
  <p>On Windows, SignFlow checks the focused text box when you use the shortcut. The double-tap shortcut checks only the Caps Lock key and stores no keystrokes. Choosing a different shortcut turns off the Caps Lock check.</p>

  <h3>When does video leave my device?</h3>
  <p>The camera preview and framing tips work on your device. Closing the preview stops the camera. {enabled?'To sign here, enter your access code.':'Live translation is unavailable on this page.'}</p>
  <p>Live signing sends video directly to Sign-Speak for translation. SignFlow does not request microphone access. On Windows with live signing connected, double-tapping Caps Lock starts the camera even without a selected field unless you turn it off in Settings &amp; privacy. Even a canceled session can use credits. Only start with permission from everyone in view.</p>
  <p>Sign-Speak’s <a href="https://www.sign-speak.com/legal/customer">customer terms</a> allow it to use content for model training. Read its <a href="https://www.sign-speak.com/legal/privacy">privacy policy</a> before sharing. SignFlow cannot guarantee a date for deletion of provider data.</p>
  <p>SignFlow checks access, keeps session times and usage counts, and temporarily counts requests by network address. Signing video goes directly to the translation provider. If you pair a phone, SignFlow briefly relays draft and final translations to your computer. Pair only your own devices and check the names and numbers on both screens.</p>

  <h3>What if I choose to review a recording?</h3>
  <p>With replay turned on, up to three short recordings stay in memory for up to five minutes. You can delete a recording or clear your draft sooner. Replay is unavailable for phone sessions.</p>
  <p>When you choose View in ASL, review the exact passage before confirming. SignFlow sends that text to Sign-Speak to generate signing. The result may contain errors. Cancel stops playback and requests cancellation of pending work. Completed requests may still count toward your allowance.</p>

  <h3>What happens when I insert or copy?</h3>
  <p>SignFlow checks the destination locally. Insert gives your text to the selected app, which may save or sync it. Copy places it on your system clipboard. If you choose a screen reference, SignFlow captures one image and stops sharing.</p>
  <p>Clear your draft, reset practice or close the page to discard local work. Text you already inserted, clipboard history and records held by the translation provider are separate.</p>

  <h3>What does SignFlow remember?</h3>
  <p>SignFlow remembers your tour progress and shortcut settings on this device. Saved spellings apply to the site or app you chose. Contact preferences are available across tasks. You can remove both under Spellings & preferences. SignFlow includes no advertising or analytics.</p>
</>}

function Help(){return <>
  <h2>Questions & support</h2>
  {[
    ['Can I try SignFlow without a camera?', 'Yes. Try the demo with sample translations. In Maya’s invitation, turn on context to see which time “the second one” means. Try changing the last sentence and then undoing the change.'],
    ['How do I use the Windows shortcut?', 'Tap Caps Lock twice or press Ctrl + Shift + Space. With live signing connected and permitted, your camera starts immediately. Wait for “Sign now” before signing. Repeat the shortcut or choose ✓ to finish and insert. Repeating while you wait cancels. You can also cancel with × or Escape. If you signed without a field, click a text box after translation and press Alt + Shift + Z to insert your text. Open SignFlow from Start for the full editor.'],
    ['Which text boxes work?', 'Windows supports standard text boxes, some rich text fields and plain text inputs in Chrome, Edge and Electron when their accessibility information is complete. Some sites hide the caret, the current tab or the identity of the conversation. If the destination changes or SignFlow cannot verify it, check the field before you copy and paste.'],
    ['What if I lose my place in a draft?', 'Check the conversation and place the cursor again. If SignFlow can’t verify the destination, use Copy and paste the text yourself.'],
    ['What if the question changes?', 'Share the newer message to compare the two invitations. Pick the original or the new options, then review the time before you approve the reply. In the demo, choose New message arrives to try it.'],
    ['How do I check a return policy?', 'In the practice inbox, choose Returns policy, then Use this passage. Ask how long you have for a refund or an exchange. Choose the exact sentence you want to include in your reply.'],
    ['How do I fill out a form?', 'In the demo, open Support form and pin the order line. Check each answer and deselect any you want to skip. Choose Fill selected fields. Undo works while the values are unchanged. In your own form on Windows, check each error and copy or insert one answer at a time.'],
    ['Can I use my phone as a camera?', 'If you see Use phone camera, select it and open the address shown on your own phone. Enter the pairing code and compare the device names and numbers on both screens. Disconnect if anything differs.'],
    ['Where can I get SignFlow?', 'Try the demo here without installing anything. For the private Windows preview, use the installer from your invitation. Verify its checksum with the owner before running the unsigned installer.'],
    ['Why is my camera unavailable?',enabled?'Check your access code and camera permissions. Close any other apps using the camera and try again.':'This page offers practice only. Use SignFlow with live translation enabled to sign with your camera.'],
    ['What if the translation is wrong?', 'In the editor, type a correction or select the phrase and sign it again. Check names, dates and amounts before inserting. If you already inserted text with the Windows shortcut, use Undo in the destination app.'],
    ['How can I report a problem?', 'Contact the person who invited you. Include your device, the app you were writing in and what happened. Leave out private messages, videos, passwords and access codes.']
  ].map(([q,a])=><details key={q}><summary>{q}</summary><p>{a}</p></details>)}
</>}

export function Site({children}:{children:ReactNode}){
  return <><Nav/><main>
    {here==='/privacy'?<article className="read"><Privacy/></article>:here==='/support'?<article className="read"><Help/></article>:<>
    {practice?<header className="practice"><h1>Try SignFlow</h1>
      <p>Maya suggested two times. Turn on context to see how “the second one” becomes a specific time in your reply.</p>
      </header>:<header className="hero">
        <Waves/>
        <div className="intro">
          <div className="overline"><span/>ASL to English dictation</div>
          <h1>Sign in ASL.<br/><em>Write where you work<span>.</span></em></h1>
          <p>Turn American Sign Language into English for emails, messages<br className="wide"/> and forms. Choose where your words go.</p>
          <div className="cta"><a className="button primary" href="/try">Try the demo <ArrowRight/></a><a className="button secondary" href={standalone?'/#windows':WINDOWS_DOWNLOAD||'#windows'}>Download for Windows <Download/></a></div>
        </div>
      </header>}
    {children}
    <p className="caption"><ShieldCheck/> Practice uses sample translations. No camera or ASL experience needed.</p>
    {!practice&&<>
      <section id="how" className="below">
        <div className="overline">How it works</div><h2>From signing to a reply.</h2>
        <div className="steps">
          <div><Hand/><h3>Sign your message</h3><p>Choose where you want to write. Start signing with your camera and SignFlow turns your ASL into English.</p></div>
          <div><TextSelect/><h3>Check the details</h3><p>Share an invitation to check a date or time. In the editor, you can sign a single phrase again without starting over.</p></div>
          <div><MousePointer2/><h3>Insert when ready</h3><p>Insert your words in the selected text box. You can still edit them there and decide when to send.</p></div>
        </div>
      </section>
      <section id="platforms" className="below"><div className="overline">Platforms</div><h2>Choose where to write.</h2>
        <div className="steps">
          <div><Play/><h3>Browser practice</h3><p>Reply to an invitation, compare two products or fill out a sample support form.</p><a className="more" href="/try">Try the demo <ArrowRight/></a></div>
          <div><Video/><h3>Live web signing</h3><p>Use a camera and an access code to translate ASL on a connected site. Copy the result into your own app.</p><b>{enabled?'Choose Live signing in the editor':'Unavailable in this preview'}</b></div>
          <div id="windows" tabIndex={-1}><Monitor/><h3>Windows desktop</h3><p>Focus a supported field in Chrome, Edge or a desktop app and tap Caps Lock twice. Review screen context before inserting.</p>
            <b>Private preview · unsigned installer</b>
            <p>{standalone?'Look for SignFlow-0.6.3-Setup.exe in your private Windows package.':'Use the installer from your invitation.'} Check the SHA-256 checksum with the owner before running it.</p>
          </div>
        </div>
      </section>
      <section className="below privacy"><ShieldCheck/><h2>Context is your choice.</h2><p>Context starts off. Share only the passage you want to use and check the exact words behind each suggestion.</p><a className="more" href="/privacy">Read the privacy guide <ArrowRight/></a></section>
      <article className="read"><Help/></article>
    </>}</>}
  </main><footer><Brand/><a href="/privacy">Privacy</a><a href="/support">Support</a><a href="/try">Practice</a></footer></>
}
