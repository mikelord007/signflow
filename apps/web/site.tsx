import {useState,type ReactNode} from 'react'
import {ArrowRight,ArrowUpRight,Chrome,Monitor,ShieldCheck,Check,Menu,X,MousePointer2,Hand,TextSelect,ChevronRight,Play,Download} from 'lucide-react'
import {Brand} from '../../packages/ui/brand'
import {enabled} from '../../packages/ui/camera'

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
    }else document.getElementById(fragment||'root')?.scrollIntoView()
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
  <h2>What stays on your device?</h2>
  <p>Practice uses fictional messages. You can try it without a camera, account or access code. SignFlow keeps drafts, selected text, pins and local reference images in memory. They are never sent for rewriting. Only choose text you have permission to use.</p>
  <h3>When you turn on a camera</h3>
  <p>{enabled?'Camera takes are enabled with a SignFlow access code.':'Live takes are disabled in this preview.'} On connected builds, starting a take sends video directly to Sign-Speak over WebRTC. SignFlow requests no microphone. The session service verifies access and keeps reservation times and allowance counts. It temporarily counts requests by network address. The session service receives no camera video. When using a paired phone, SignFlow temporarily relays provisional and final text to the computer. Pair only your devices and confirm matching names and digits on both screens.</p>
  <p>Sign-Speak’s <a href="https://www.sign-speak.com/legal/customer">customer terms</a> allow use of content for model training. Check their <a href="https://www.sign-speak.com/legal/privacy">privacy policy</a> before sharing. Use the camera only with everyone’s permission. We cannot promise a deletion date for provider data.</p>
  <h3>Optional review tools</h3>
  <p>Framing checks and movement cues run locally. Closing preview stops the camera. If you choose Keep this take, up to three short recordings stay in memory for up to five minutes. Delete them separately or clear the session. Phone takes have no replay. A movement cue may have other causes.</p>
  <p>View in ASL lets you check a short passage before sending it through SignFlow to Sign-Speak. Generated signing can be inaccurate. Cancel stops local playback and asks the service to stop pending work when possible. Completed work may still count toward your allowance.</p>
  <p>SignFlow compares messages only when you share more context. Restart checks, unusual-length notices and policy searches run here on your device. The Chrome panel can remember up to four selected passages for five minutes and checks their original conversation again when you insert. Cursor recovery stays in the chosen composer for up to 15 seconds. Placing the cursor never inserts text by itself.</p>
  <p>Page selections, form evidence and spelling suggestions stay local. Only spellings and preferences you choose to save persist in this client. Spellings are limited to the target site or app. Contact preferences are available across tasks. Remove them under Spellings & preferences.</p>
  <h3>You decide what leaves</h3>
  <p>Chrome reads a chosen field locally to check for changes. An optional screen picker captures one frame for reference, then stops. The Windows helper checks supported plain text boxes and remembers the shortcut on your device. Insert shares your text with the chosen app. Copy uses your system clipboard. Destination apps can sync or save edits.</p>
  <p>Cancel a take to close the camera. Clear a draft, reset practice or close the page to discard local work. This does not remove text you inserted, clipboard history or provider records. SignFlow remembers locally when you finish or skip the quick tour. On Windows the default shortcut checks the Caps Lock key while the app runs. It stores no keystrokes. Pick a different shortcut to turn it off. SignFlow includes no advertising or analytics.</p>
</>}

function Help(){return <>
  <h2>Questions & support</h2>
  {[
    ['Can I try it without knowing ASL?','Yes. Choose Scripted practice. Turn on Use context, select the highlighted time and try Re-sign last sentence. These English examples simulate a take and a correction.'],
    ['What if the question changes?','Choose Start scripted take and New message arrives. Compare Maya’s invitations, pick one and approve the reply. In Chrome, select the new question and use Preview selection and Refresh invitation.'],
    ['How do I search a policy?','Choose Returns policy from the inbox menu, then Use this passage. Ask about a refund or exchange window. SignFlow highlights exact sentences and lets you choose a quote.'],
    ['How do I try the form?','Open Support form and pin the order line. Check the source for each proposal, exclude any you do not want, then choose Fill selected fields. Undo works only while a field still matches. Nothing is submitted.'],
    ['Can I use a phone?','On a connected build enter the access code, select Use phone camera, and open the displayed address on your own phone. Match both device names and verification digits. Disconnect if they differ.'],
    ['Where can I install SignFlow?','The clients are private previews. With a supplied Chrome ZIP on Mac or Windows, extract it, open chrome://extensions, enable Developer mode and choose Load unpacked. Select the folder containing manifest.json. Choose Remove to uninstall. For Windows, run the supplied unsigned setup only if you trust its source. Remove it through Installed apps.'],
    ['How do I target a field?','In Chrome, click an ordinary text box and open SignFlow from its toolbar icon. Choose Target field. After switching tabs, open it again. In Windows, focus a standard Edit control and tap Caps Lock twice, or use Ctrl+Shift+Space if available. If a field changes or is unsupported, check the destination and use Copy.'],
    ['Why is my camera unavailable?',enabled?'Check the access code, browser camera permission and operating system privacy settings. Close other video apps and retry.':'This preview runs offline. Camera mode needs a connected SignFlow build. You can still use the practice inbox.'],
    ['What happens if a translation is wrong?','Type a correction or select a phrase and re-sign in camera mode. Context matching only recognizes a small set of time and comparison requests. Check every date, amount and qualifier before inserting.'],
    ['How can I report a problem?','For a private test build, contact the person who shared it. Include the version, browser, operating system and the step that failed. Omit private text, video, access codes and API keys.']
  ].map(([q,a])=><details key={q}><summary>{q}</summary><p>{a}</p></details>)}
</>}

export function Site({children}:{children:ReactNode}){
  return <><Nav/><main>
    {here==='/privacy'?<article className="read"><Privacy/></article>:here==='/support'?<article className="read"><Help/></article>:<>
    {practice?<header className="practice"><h1>Try SignFlow</h1>
      <p>Turn on context to see which time “the second one” means. Try a correction, or fill the support form from one explanation.</p>
      </header>:<header className="hero">
        <Waves/>
        <div className="intro">
          <div className="overline"><span/>ASL to English dictation</div>
          <h1>Sign in ASL.<br/><em>Write where you work<span>.</span></em></h1>
          <p>Turn American Sign Language into English drafts for emails,<br className="wide"/> messages and prompts. Review every word before you insert it.</p>
          <div className="cta"><a className="button primary" href="/try">Try the demo <ArrowRight/></a><a className="button secondary" href="#platforms"><Download/>Get SignFlow</a></div>
        </div>
      </header>}
    {children}
    <p className="caption"><ShieldCheck/> Scripted examples run locally. No camera or ASL experience needed.</p>
    {!practice&&<>
      <section id="how" className="below">
        <div className="overline">How it works</div><h2>From a thought to a reply.</h2>
        <div className="steps">
          <div><Hand/><h3>Sign your thought</h3><p>On a connected build, tap once and sign with both hands. Sign-Speak IRIS translates your take into English.</p></div>
          <div><TextSelect/><h3>Check the details</h3><p>Choose a source to fill in a reference, inspect the original wording and re-sign just the part you want to change.</p></div>
          <div><MousePointer2/><h3>Insert when ready</h3><p>Review your draft and its destination. SignFlow inserts the text once. You decide when to send it.</p></div>
        </div>
      </section>
      <section id="platforms" className="below"><div className="overline">Platforms</div><h2>Choose where to write.</h2>
        <div className="steps">
          <div><Play/><h3>Browser practice</h3><p>Try a fictional inbox or build a comparison prompt from two pinned products.</p><a className="more" href="/try">Try the demo <ArrowRight/></a></div>
          <div><Chrome/><h3>Chrome extension</h3><p>Use a side panel alongside supported text fields on Mac or Windows.</p><b>Private preview</b></div>
          <div><Monitor/><h3>Windows desktop</h3><p>Open a floating editor with a shortcut in supported native apps. Copy for other destinations.</p><b>Unsigned preview</b></div>
        </div>
      </section>
      <section className="below privacy"><ShieldCheck/><h2>Context is your choice.</h2><p>Start with context off. Choose only the details you want, inspect where they came from and clear the draft when you’re done.</p><a className="more" href="/privacy">Read the privacy guide <ArrowRight/></a></section>
      <article className="read"><Help/></article>
    </>}</>}
  </main><footer><Brand/><a href="/privacy">Privacy</a><a href="/support">Support</a><a href="/try">Practice</a></footer></>
}
