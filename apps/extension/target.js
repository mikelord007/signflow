// Injected only on request in the active tab's isolated world. No page bridge.
(() => {
  if(globalThis.signflowTarget)return
  let saved,selected,threadNumber=0
  const placementMs=15000
  // Only explicitly selected material can become evidence. Keep its range
  // separate from the short-lived avatar selection so moving the caret is OK.
  const anchors=new Map()
  const threads=new WeakMap()
  const threadAttrs=['data-thread-id','data-conversation-id','data-recipient','data-conversation','data-chat-id','data-channel-id']
  const threadSelector=threadAttrs.map(name=>'['+name+']').join(',')
  const threadOf=el=>el.closest(threadSelector)||el.closest('form,[role=dialog],article,section')
  const threadKey=el=>JSON.stringify(threadAttrs.map(name=>el.getAttribute(name)))
  function remember(id,range,quote){
    const node=range.commonAncestorContainer
    const owner=node.nodeType===Node.ELEMENT_NODE?node:node.parentElement
    const thread=threadOf(owner)
    if(!thread)return // No identifiable conversation. Selected quotes are still usable for Copy.
    const key=threadKey(thread)
    if(threads.get(thread)?.key!==key)threads.set(thread,{id:++threadNumber,key})
    const anchor={range:range.cloneRange(),owner,thread,key,identity:threads.get(thread).id,url:location.href,quote,until:Date.now()+300000}
    if(anchors.size>=4)anchors.delete(anchors.keys().next().value)
    anchors.set(id,anchor)
    setTimeout(()=>{if(anchors.get(id)===anchor)anchors.delete(id)},300000)
  }
  function sameSource(id,el){
    const a=anchors.get(id)
    if(!a||Date.now()>=a.until||a.url!==location.href||!a.owner.isConnected||!a.thread.isConnected||
       threadOf(a.owner)!==a.thread||threadKey(a.thread)!==a.key||threads.get(a.thread)?.id!==a.identity||a.owner.isContentEditable||
       !a.owner.contains(a.range.commonAncestorContainer)||!a.range.getClientRects().length)return false
    if(el&&threadOf(el)!==a.thread)return false
    return a.range.toString().trim().slice(0,1000)===a.quote
  }
  function invalidate(){selected?.observer.disconnect();selected=undefined}
  addEventListener('pagehide',invalidate)
  addEventListener('pagehide',()=>anchors.clear())
  document.addEventListener('selectionchange',invalidate)
  const sensitive=el=>{
    if(!el || el.closest('[inert],[hidden],[aria-disabled=true],[aria-readonly=true]') ||
       el.matches(':disabled,[readonly]') || !el.getClientRects().length)return true
    const style=getComputedStyle(el)
    if(style.visibility!=='visible'||style.opacity==='0'||(style.webkitTextSecurity&&style.webkitTextSecurity!=='none'))return true
    const labelledBy=(el.getAttribute('aria-labelledby')||'').split(/\s+/).filter(Boolean)
      .map(id=>document.getElementById(id)?.textContent)
    const names=[
      ...['autocomplete','name','id','placeholder','aria-label','type','title','aria-description','data-placeholder','data-field','data-testid'].map(k=>el.getAttribute(k)),
      ...Array.from(el.labels||[],l=>l.textContent), ...labelledBy
    ].filter(Boolean).map(s=>s.normalize('NFKC').replace(/[&\p{Cf}]/gu,'')
      .replace(/([a-z])([A-Z])/g,'$1 $2').replace(/_/g,' ').trim())
    // Recipient rows can be ordinary text boxes or editable chips. Never
    // accept a recipient, even if its role changes after the initial target.
    if(el.closest('[role=combobox],[role=listbox],[data-recipient-field],[autocomplete~=email i]')||
      names.some(s=>/^(?:to\b|send[\s-]+to\b)|\b(?:b?cc|recipients?|addressees?|e-?mail(?: address|$)|blind (?:carbon )?copy)\b|(?:^|[-\s])to(?:$|[-\s]?(?:field|input|address|box|recipients?)\b)/i.test(s)))return true
    const hints=names.join(' ')
    return /pass(word|code)?|cc[- ]|credit|debit|card|cvc|cvv|csc|payment|account|routing|bank|token|secret|one.?time|otp|\bpin\b|security|social.security|ssn|verification|billing/i.test(hints)
  }
  function read(el){
    if(sensitive(el))return
    if(el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && ['text','search'].includes(el.type))){
      return {value:el.value,a:el.selectionStart,b:el.selectionEnd}
    }
    if(simpleComposer(el)){
      const s=getSelection()
      if(s.rangeCount!==1)return
      const r=s.getRangeAt(0),node=r.startContainer
      // Edit one run in place. Never reconstruct a rich composer from its
      // textContent or allow a selection across differently formatted runs.
      if(!el.contains(node)||node!==r.endContainer)return
      if(node.nodeType!==Node.TEXT_NODE&&
         (node.nodeType!==Node.ELEMENT_NODE||node.nodeName==='BR'||!r.collapsed||r.startOffset!==0||node.childNodes.length>1||
          (node.firstChild&&node.firstChild.nodeName!=='BR')))return
      return {value:el.textContent,a:r.startOffset,b:r.endOffset,rich:true,node}
    }
  }
  function simpleComposer(el){
    if(!el.isContentEditable||el.parentElement?.isContentEditable)return false
    // Exclude nested editors, interactive controls and embedded objects.
    for(const child of el.querySelectorAll('*')){
      if(!child.matches('p,div,span,b,strong,i,em,u,s,br')||
         child.matches('[contenteditable],[role],[tabindex]')||sensitive(child))return false
    }
    return true
  }
  function forget(){
    if(!saved)return
    saved.observer.disconnect()
    saved.listeners?.abort()
    clearTimeout(saved.timer)
    saved=undefined
  }
  function sameComposer(){
    if(!saved?.range.rich||saved.url!==location.href||!saved.el.isConnected||sensitive(saved.el)||
      !simpleComposer(saved.el)||saved.el.textContent!==saved.range.value||saved.observer.takeRecords().length||
      saved.until && Date.now()>=saved.until)return false
    return true
  }
  function sameRange(){
    const s=getSelection()
    if(document.activeElement!==saved.el||s.rangeCount!==1)return false
    const r=s.getRangeAt(0)
    return r.startContainer===saved.range.node&&r.endContainer===r.startContainer&&
      r.startOffset===saved.range.a&&r.endOffset===saved.range.b
  }
  // Only listen for placement gestures during an explicitly opened window.
  // The isolated world keeps the original element, body and selection private.
  function place(){
    if(!sameComposer()||saved.until){forget();return false}
    const rec=saved
    rec.until=Date.now()+placementMs
    rec.timer=setTimeout(forget,placementMs)
    rec.listeners=new AbortController()
    rec.mode='waiting'
    const opts={capture:true,signal:rec.listeners.signal}
    const movement=e=>/^(?:Arrow(?:Left|Right|Up|Down)|Home|End|PageUp|PageDown)$/.test(e.key)
    function begin(e){
      if(!e.isTrusted)return
      if(!rec.el.contains(e.target)||!sameComposer())return forget()
      rec.mode='waiting'
    }
    function confirm(e){
      if(!e.isTrusted)return
      if(!rec.el.contains(e.target)||document.activeElement!==rec.el||!sameComposer())return forget()
      const range=read(rec.el)
      if(!range||range.a!==range.b){rec.mode='waiting';return}
      rec.range=range
      rec.mode='ready'
    }
    addEventListener('pointerdown',begin,opts)
    addEventListener('click',confirm,opts)
    addEventListener('keydown',e=>{
      if(e.key==='Escape')forget()
      else if(movement(e))begin(e)
    },opts)
    addEventListener('keyup',e=>{if(movement(e))confirm(e)},opts)
    return true
  }
  addEventListener('focusin',e=>{if(saved&&e.target!==saved.el)forget()},true)
  addEventListener('pagehide',forget)
  addEventListener('input',e=>{if(saved&&e.target===saved.el)forget()},true)
  globalThis.signflowTarget=(action,id,text)=>{
    const el=document.activeElement
    if(action==='forget'){if(!id||saved?.id===id)forget();return}
    if(action==='clearSources'){anchors.clear();invalidate();return}
    if(window!==window.top||document.visibilityState!=='visible'){forget();return false}
    if(action==='identity')return anchors.get(id)?.identity
    if(action==='source'){
      if(!text)return sameSource(id)
      if(!saved||saved.id!==text||!sameSource(id,saved.el))return false
      saved.sources.add(id)
      return true
    }
    if(action==='place')return saved?.id===id&&place()
    if(action==='caret'){
      if(!saved||saved.id!==id)return 'canceled'
      if(!saved.range.rich||saved.url!==location.href||!saved.el.isConnected||
        (saved.until&&Date.now()>=saved.until)||saved.mode==='ready'&&!sameRange()){
        forget()
        return 'canceled'
      }
      return saved.mode
    }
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
      const quote=s.toString().trim().slice(0,1000)
      if(quote&&id)remember(id,r,quote)
      return quote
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
          'placeholder','autocomplete','contenteditable','role','title','data-recipient-field',
          'aria-description','data-placeholder','data-field','data-testid','data-conversation-id','data-thread-id',
          'data-chat-id','data-recipient','data-conversation','data-channel-id']
      })
      saved={observer,el,range,id,url:location.href,sources:new Set()}
      return {kind:el.localName,replacing:range.b-range.a}
    }
    if(action!=='insert'||!saved||saved.id!==id||!text||saved.mode==='waiting'||saved.mode==='lost')return false
    const {range,url,observer}=saved
    const {a,b,value,rich,node}=range
    if(rich){
      if(!sameComposer()){forget();return false}
      if(!sameRange()){
        if(saved.until)forget()
        else saved.mode='lost'
        return false
      }
    }
    function unchanged(){
      if(saved?.el!==el||document.activeElement!==el||!el.isConnected||
         ![...saved.sources].every(id=>sameSource(id,el))||
         observer.takeRecords().length||location.href!==url)return false
      const current=read(el)
      return current&&current.node===node&&current.value===value&&current.a===a&&current.b===b
    }
    if(!unchanged()||(el.localName==='input'&&/[\r\n]/.test(text))){forget();return false}
    const original=rich?node.textContent:value
    const next=original.slice(0,a)+text+original.slice(b)
    if(el.maxLength>=0&&next.length>el.maxLength){forget();return false}
    const args={bubbles:true,composed:true,inputType:'insertText',data:text}
    if(!el.dispatchEvent(new InputEvent('beforeinput',{...args,cancelable:true}))||!unchanged()){forget();return false}
    forget()
    if(rich){
      node.textContent=next
      getSelection().collapse(node.nodeType===Node.TEXT_NODE?node:node.firstChild,a+text.length)
    }else{
      el.setRangeText(text,a,b,'end')
    }
    el.dispatchEvent(new InputEvent('input',args))
    return el.isConnected && (rich?el.contains(node)&&node.textContent===next:el.value===next)
  }
})()
