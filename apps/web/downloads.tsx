import {Download, X} from 'lucide-react'
import {useRef, useState, type RefObject} from 'react'

declare const WINDOWS_DOWNLOAD:string
// Resolve at click time so an open tab also follows new releases.
const endpoint='https://signflow-ashen.vercel.app/api/download?platform='
const windowsUrl=WINDOWS_DOWNLOAD||endpoint+'windows'
const macs=[
  {name:'Apple silicon',url:endpoint+'mac-arm64'},
  {name:'Intel',url:endpoint+'mac-x64'}
]

function isMac(){
  const {userAgentData}=navigator as Navigator & {userAgentData?:{platform?:string}}
  const platform=userAgentData?.platform||navigator.platform||navigator.userAgent
  // iPadOS can identify itself as MacIntel in desktop browsing mode.
  return /mac/i.test(platform)&&navigator.maxTouchPoints<2
}

export function DownloadButton({open}:{open:()=>void}){
  if(isMac())return <button className="button primary" aria-haspopup="dialog" onClick={open}><Download/>Download for Mac</button>
  return <a className="button primary" href={windowsUrl}>
    <svg width="17" height="17" viewBox="0 0 17 17" fill="currentColor" aria-hidden="true">
      <path d="M0 0h8v8H0zM9 0h8v8H9zM0 9h8v8H0zM9 9h8v8H9z"/>
    </svg>Download for Windows
  </a>
}

export function Downloads({dialog}:{dialog:RefObject<HTMLDialogElement>}){
  const prompt=useRef<HTMLDialogElement>(null)
  const [selected,select]=useState(macs[0])
  const win=<section>
    <h3>Windows</h3>
    <p>Unsigned preview for 64-bit Windows.</p>
    <div><a href={windowsUrl}><Download/>Windows x64</a>
      {!WINDOWS_DOWNLOAD&&<a href={windowsUrl+'&checksum=1'} aria-label="SHA-256 for Windows">SHA-256</a>}</div>
  </section>
  const mac=<section>
    <h3>Mac</h3>
    <p>Requires macOS 13 or later. Check your chip under Apple menu → About This Mac. This preview isn’t notarized by Apple.</p>
    {macs.map(mac=><div key={mac.name}>
      <button className="chipDownload" aria-haspopup="dialog" onClick={()=>{
        select(mac)
        prompt.current?.showModal()
      }}><Download/>{mac.name}</button>
      <a href={mac.url+'&checksum=1'} aria-label={'SHA-256 for '+mac.name}>SHA-256</a></div>)}
  </section>
  return <><dialog className="downloads" ref={dialog} aria-labelledby="downloadTitle">
    <header><h2 id="downloadTitle">Download SignFlow</h2>
      <button className="icon" aria-label="Close downloads" onClick={()=>dialog.current?.close()}><X/></button></header>
    {isMac()?<>{mac}{win}</>:<>{win}{mac}</>}
  </dialog>
  <dialog className="downloads macPreview" ref={prompt} aria-labelledby="macTitle" aria-describedby="macNotice">
    <h2 id="macTitle">Before you download for Mac</h2>
    <p id="macNotice">We’ve tested SignFlow for Mac less extensively than the Windows version. You may encounter bugs. For the best experience, install SignFlow on Windows.</p>
    <div className="macActions">
      <button onClick={()=>prompt.current?.close()}>Cancel</button>
      <a href={selected.url} onClick={()=>prompt.current?.close()}><Download aria-hidden="true"/>Download for {selected.name}</a>
    </div>
  </dialog></>
}
