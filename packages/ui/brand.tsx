import {type ReactNode} from 'react'
export function Mark({size=30}:{size?:number}){
  return <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-hidden="true">
    <path d="M4 21C9 21 10 6 18 6H27M4 31C18 31 15 16 25 16H36M13 36C27 36 25 25 36 25" stroke="currentColor" strokeWidth="5.7" strokeLinecap="round"/>
    <circle cx="35" cy="6" r="3.6" fill="#ec713e"/>
  </svg>
}
export function Brand(){return <span className="brand"><Mark size={36}/>SignFlow</span>}
export function Avatar(){return <svg className="avatar" width="44" height="44" viewBox="0 0 64 64" aria-hidden="true">
  <clipPath id="portrait"><circle cx="32" cy="32" r="32"/></clipPath>
  <g clipPath="url(#portrait)"><path fill="#F9CB9E" d="M0 0h64v64H0z"/><path fill="#382822" d="M9 49C16 38 4 8 32 7c26-2 18 27 25 41l-22 9z"/>
  <path fill="#126D62" d="M4 66Q9 45 32 46Q56 45 61 66"/>
  <path fill="#BC704C" d="M26 39H39V51Q33 58 26 51"/><path fill="#e59868" d="M17 28Q16 10 32 12Q49 9 48 28Q46 46 33 46Q19 46 17 28"/>
  <path fill="#382822" d="M16 27Q17 7 35 10Q49 9 50 29Q41 26 36 16Q30 25 16 27"/>
  <path stroke="#47211f" fill="none" strokeWidth="1.4" strokeLinecap="round" d="M23 27l5-1m8 0 5 1m-15 3v1m13-1v1m-9 7q3 3 7-1"/><g fill="#ffcc66"><circle cx="16" cy="36" r="2.6"/><circle cx="49" cy="36" r="2.6"/></g></g>
</svg>}
export function IconButton({label,children,onClick,disabled=false}:{label:string,children:ReactNode,onClick:()=>void,disabled?:boolean}){
  return <button className="icon" type="button" title={label} aria-label={label} disabled={disabled} onClick={onClick}>{children}</button>
}
