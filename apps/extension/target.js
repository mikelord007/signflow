// Injected only on request in the active tab's isolated world. No page bridge.
(() => {
  if(globalThis.signflowTarget)return
  let saved,selected
  function invalidate(){selected?.observer.disconnect();selected=undefined}
  addEventListener('pagehide',invalidate)
  document.addEventListener('selectionchange',invalidate)
  const sensitive=el=>{
    if(!el || el.closest('[inert],[hidden],[aria-disabled=true],[aria-readonly=true]') ||
       el.matches(':disabled,[readonly]') || !el.getClientRects().length)return true
    const style=getComputedStyle(el)
    if(style.visibility!=='visible'||style.opacity==='0'||(style.webkitTextSecurity&&style.webkitTextSecurity!=='none'))return true
    const labelledBy=(el.getAttribute('aria-labelledby')||'').split(/\s+/).filter(Boolean)
      .map(id=>document.getElementById(id)?.textContent)
    const hints=[
      ...['autocomplete','name','id','placeholder','aria-label','type','title'].map(k=>el.getAttribute(k)),
      ...Array.from(el.labels||[],l=>l.textContent), ...labelledBy
    ].join(' ').replace(/([a-z])([A-Z])/g,'$1 $2').replace(/_/g,' ')
    return /pass(word|code)?|cc[- ]|credit|debit|card|cvc|cvv|csc|payment|account|routing|bank|token|secret|one.time|otp|\bpin\b|security|social.security|ssn|verification|billing/i.test(hints)
  }
  function read(el){
    if(sensitive(el))return
    if(el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && ['text','search'].includes(el.type))){
      return {value:el.value,a:el.selectionStart,b:el.selectionEnd}
    }
    if(el.isContentEditable && (el.childNodes.length===0 || (el.childNodes.length===1 && el.firstChild.nodeType===3))){
      const s=getSelection()
      if(s.rangeCount!==1)return
      const r=s.getRangeAt(0)
      if(r.startContainer!==(el.firstChild||el)||r.endContainer!==r.startContainer)return
      return {value:el.textContent,a:r.startOffset,b:r.endOffset,rich:true}
    }
  }
  function forget(){saved?.observer.disconnect();saved=undefined}
  addEventListener('focusin',e=>{if(saved&&e.target!==saved.el)forget()},true)
  addEventListener('pagehide',forget)
  addEventListener('input',e=>{if(saved&&e.target===saved.el)forget()},true)
  globalThis.signflowTarget=(action,id,text)=>{
    const el=document.activeElement
    if(action==='forget'){forget();return}
    if(action==='verify')return !!selected&&selected.id===id&&selected.url===location.href&&!selected.observer.takeRecords().length
    if(action==='selection'){
      invalidate()
      const s=getSelection()
      if(!s?.rangeCount||s.isCollapsed||el.matches('input,textarea')||el.isContentEditable)return
      const r=s.getRangeAt(0)
      if(r.cloneContents().querySelector('input,textarea,select,[contenteditable]'))return
      const observer=new MutationObserver(invalidate)
      observer.observe(document.documentElement,{subtree:true,childList:true,characterData:true,attributeFilter:['data-thread-id','data-conversation-id','data-recipient','data-channel-id','data-chat-id']})
      selected={id,url:location.href,observer}
      setTimeout(()=>{if(selected?.id===id)invalidate()},300000)
      return s.toString().trim().slice(0,1000)
    }
    if(action==='target'){
      forget()
      const range=read(el)
      if(!range)return
      const observer=new MutationObserver(forget)
      // A single-page client can reuse the same empty field for another thread.
      observer.observe(document.documentElement,{
        subtree:true,childList:true,characterData:true,
        attributeFilter:['id','name','form','action','type','aria-label','aria-labelledby',
          'placeholder','autocomplete','contenteditable','data-conversation-id','data-thread-id',
          'data-chat-id','data-recipient','data-conversation','data-channel-id']
      })
      saved={observer,el,range,id,url:location.href}
      return {kind:el.localName,replacing:range.b-range.a}
    }
    if(action!=='insert'||!saved||saved.id!==id||!text)return false
    const {range,url,observer}=saved
    const {a,b,value,rich}=range
    const unchanged=()=>saved?.el===el && document.activeElement===el && el.isConnected &&
      !observer.takeRecords().length && location.href===url && JSON.stringify(read(el))===JSON.stringify(range)
    if(!unchanged()||(el.localName==='input'&&/[\r\n]/.test(text))){forget();return false}
    const next=value.slice(0,a)+text+value.slice(b)
    if(el.maxLength>=0&&next.length>el.maxLength){forget();return false}
    const args={bubbles:true,composed:true,inputType:'insertText',data:text}
    if(!el.dispatchEvent(new InputEvent('beforeinput',{...args,cancelable:true}))||!unchanged()){forget();return false}
    forget()
    if(rich){
      el.textContent=next
      getSelection().collapse(el.firstChild,a+text.length)
    }else{
      el.setRangeText(text,a,b,'end')
    }
    el.dispatchEvent(new InputEvent('input',args))
    return el.isConnected && (rich?el.textContent:el.value)===next
  }
})()
