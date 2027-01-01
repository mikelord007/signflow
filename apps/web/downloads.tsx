import {Download, X} from 'lucide-react'
import type {RefObject} from 'react'

declare const WINDOWS_DOWNLOAD:string
const root='https://njkmmvfg44fvaart.public.blob.vercel-storage.com/0.7.0/'
const windows=WINDOWS_DOWNLOAD||root+'SignFlow-0.7.0-c506189-x64-Setup.exe'
const windowsUrl=WINDOWS_DOWNLOAD||windows+'?download=1'
const macs=[
  {name:'Apple silicon',url:root+'SignFlow-0.7.0-mac-arm64.zip'},
  {name:'Intel',url:root+'SignFlow-0.7.0-mac-x64.zip'}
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
  const win=<section>
    <h3>Windows</h3>
    <p>Unsigned preview for 64-bit Windows.</p>
    <div><a href={windowsUrl}><Download/>Windows x64</a>
      {!WINDOWS_DOWNLOAD&&<a href={windows+'.sha256'} aria-label="SHA-256 for Windows">SHA-256</a>}</div>
  </section>
  const mac=<section>
    <h3>Mac</h3>
    <p>Requires macOS 13 or later. Check your chip under Apple menu → About This Mac. This preview isn’t notarized by Apple.</p>
    {macs.map(({name,url})=><div key={name}><a href={url+'?download=1'}><Download/>{name}</a>
      <a href={url+'.sha256'} aria-label={'SHA-256 for '+name}>SHA-256</a></div>)}
  </section>
  return <dialog className="downloads" ref={dialog} aria-labelledby="downloadTitle">
    <header><h2 id="downloadTitle">Download SignFlow</h2>
      <button className="icon" aria-label="Close downloads" onClick={()=>dialog.current?.close()}><X/></button></header>
    {isMac()?<>{mac}{win}</>:<>{win}{mac}</>}
  </dialog>
}
