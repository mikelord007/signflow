// Executed by the side panel. The only discovery action reads the single focused
// control in the current top-level document after a user gesture.
(() => {
  let session, changed, generation=0
  const active=async()=> (await chrome.tabs.query({active:true,currentWindow:true}))[0]

  // Chrome serializes this function. Keep all DOM-related state in the extension's
  // isolated world and never derive a selector, event name or method from page data.
  function inDocument(action,key,id,value,href){
    const root=globalThis
    if(action==='clear'){
      if(root.__signflowForm?.key===key)delete root.__signflowForm
      return
    }
    if(location.href!==href||document.visibilityState!=='visible'||window!==window.top)return
    if(action==='capture'&&root.__signflowForm?.key!==key){
      root.__signflowForm={key,fields:new Map()}
      addEventListener('pagehide',()=>{if(root.__signflowForm?.key===key)delete root.__signflowForm},{once:true})
    }
    const state=root.__signflowForm
    if(!state||state.key!==key)return
    function describe(el){
      const select=el instanceof HTMLSelectElement
      const multiline=el instanceof HTMLTextAreaElement
      if(!(select||multiline||el instanceof HTMLInputElement&&el.type==='text')||
          !el.isConnected||el.matches(':disabled,[readonly],[multiple],[pattern],[list],[aria-readonly=true]')||
          el.closest('[aria-disabled=true],[aria-hidden=true],[inert],[hidden]')||
          !el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})||!el.getClientRects().length)return
      const security=getComputedStyle(el).webkitTextSecurity
      if(security&&security!=='none')return
      const rect=el.getBoundingClientRect()
      if(rect.width<10||rect.height<8||rect.bottom<=0||rect.right<=0||rect.top>=innerHeight||rect.left>=innerWidth)return
      const x=(Math.max(0,rect.left)+Math.min(innerWidth,rect.right))/2
      const y=(Math.max(0,rect.top)+Math.min(innerHeight,rect.bottom))/2
      if(document.elementFromPoint(x,y)!==el)return
      function labelText(node){
        if(node.nodeType===Node.TEXT_NODE)return node.textContent
        if(!node.childNodes||node.matches?.('input,select,textarea,button,script,style'))return ''
        return Array.from(node.childNodes,labelText).join('').trim()
      }
      const labels=Array.from(el.labels||[],labelText).filter(Boolean)
      const refs=(el.getAttribute('aria-labelledby')||'').split(/\s+/).filter(Boolean)
      const names=[...labels,...refs.map(k=>document.getElementById(k)?.innerText?.trim()),el.getAttribute('aria-label')].filter(Boolean)
      const label=(names[0]||el.placeholder||'').replace(/[\s:*]+$/g,'').trim()
      const hints=[...names,el.placeholder,el.name,el.id,el.autocomplete,el.getAttribute('role'),
        el.getAttribute('aria-description'),el.getAttribute('title'),el.form?.name,el.form?.id].join(' ').replace(/([a-z])([A-Z])/g,'$1 $2').replace(/_/g,' ')
      if(el.closest('[role=combobox],[role=listbox],[data-recipient-field]')||
        /\b(?:to|b?cc|recipients?|addressees?)\b/i.test(hints))return
      if(/pass(word|code|phrase)?|private|payment|billing|credit|debit|card|cc-|cvv|cvc|account|bank|routing|medical|health|address|social.security|ssn|security|sensitive|token|secret|auth|verif|one.time|otp|pin\b|consent|agree|terms|permission|accept|approve|submit|captcha|signature|login|sign.in|confirm/i.test(hints)||
         !['','off','on'].includes(el.autocomplete||'')||el.hasAttribute('oninput')||el.hasAttribute('onchange'))return
      const patterns=[
        ['issue',/^(?:type of issue|issue(?: type| category)?|category|problem type)$/i],
        ['description',/^(?:(?:issue|problem|product) )?(?:description|details)$|^what happened\??$/i],
        ['order',/^order(?: number| id| #| no\.?| reference)$/i],
        ['resolution',/^(?:(?:requested|preferred|desired) )?(?:resolution|solution)$/i],
        ['contact',/^(?:(?:preferred )?contact (?:instructions|preferences?|method|notes)|how should we contact you\??)$/i]
      ]
      const kind=patterns.find(([,regex])=>regex.test(label))?.[0]
      if(!kind||el.value.length>4096)return
      const info={kind,label,multiline,previous:el.value,required:el.required||el.getAttribute('aria-required')==='true'}
      if(select){
        if(el.options.length>64||el.selectedIndex<0)return
        const options=Array.from(el.options).filter(o=>!o.matches(':disabled,[hidden]')&&!o.closest('[hidden]')&&o.value)
        if(!options.length||options.some(o=>!o.label.trim()||o.label.length>120||o.value.length>200||
            /submit|consent|agree|payment|authoriz|accept|verify|password|credit card|debit card/i.test(o.label+' '+o.value))||
            new Set(options.map(o=>o.label)).size!==options.length||
            new Set(Array.from(el.options,o=>o.value)).size!==el.options.length)return
        info.options=options.map(o=>o.label)
        info.previous=el.value?el.selectedOptions[0].label:''
      }else{
        if(el.maxLength>=0)info.max=el.maxLength
        if(el.minLength>0)info.min=el.minLength
      }
      const signature=JSON.stringify([hints,label,kind,el.type,el.form?.action,el.required,info.required,info.max,info.min,
        select?Array.from(el.options,o=>[o.label,o.value,o.matches(':disabled'),o.hidden]):null])
      return {info,signature}
    }
    if(action==='capture'){
      const el=document.activeElement, data=describe(el)
      if(!data)return
      const existing=[...state.fields].find(([,r])=>r.el===el)
      if(existing?.[1].written!==undefined||!existing&&state.fields.size>=12)return
      if(existing)state.fields.delete(existing[0])
      state.fields.set(id,{el,form:el.form,signature:data.signature,original:el.value})
      return {field:{...data.info,id},replaced:existing?.[0]}
    }
    if(action==='remove')return state.fields.delete(id)
    const rec=state.fields.get(id)
    const undo=action==='undo'
    if(!rec)return false
    const el=rec.el
    const stable=()=>location.href===href && document.visibilityState==='visible' &&
      root.__signflowForm===state && rec.form===el.form && describe(el)?.signature===rec.signature
    // Read only a uniquely associated, visible error after explicit selection.
    // Do not call checkValidity, reportValidity or dispatch validation events.
    function fieldError(){
      if(el.getAttribute('aria-invalid')!=='true')return
      const references=(target,name)=>(target.getAttribute(name)||'').split(/\s+/).filter(Boolean)
      const refs=references(el,'aria-errormessage')
      const ids=refs.length?refs:references(el,'aria-describedby')
      if(ids.length!==1||ids[0].length>128)return
      const matches=document.querySelectorAll('#'+CSS.escape(ids[0]))
      const node=matches[0]
      if(matches.length!==1||!(node instanceof HTMLElement)||node===el||
        (!refs.length&&node.getAttribute('role')!=='alert')||
        node.closest('[aria-hidden=true],[hidden],[inert],button,a,[contenteditable],input,textarea,select')||
        node.querySelector('input,textarea,button,a,select,script,style,[hidden],[aria-hidden=true],[contenteditable]')||
        node.isContentEditable||node.childElementCount>8||!node.getClientRects().length)return
      for(const owner of document.querySelectorAll('[aria-errormessage],[aria-describedby]')){
        if(owner!==el&&['aria-errormessage','aria-describedby'].some(attr=>references(owner,attr).includes(node.id)))return
      }
      const rect=node.getBoundingClientRect()
      if(rect.width<4||rect.height<4||rect.top<0||rect.left<0||rect.bottom>innerHeight||rect.right>innerWidth||
         !node.contains(document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2)))return
      for(const part of [node,...node.querySelectorAll('*')]){
        if(!part.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})||getComputedStyle(part).fontSize==='0px')return
      }
      const text=node.innerText.trim()
      if(!text||text.length>600||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u202a-\u202e\u2066-\u2069]/.test(text))return
      return {node,text}
    }
    function sameError(){
      const current=fieldError()
      return current?.node===rec.checked.error?.node&&current?.text===rec.checked.error?.text
    }
    const unchanged=()=>stable()&&el.value===(rec.written??rec.original)
    if(action==='check'){
      if(!unchanged())return false
      const error=fieldError()
      rec.checked={error,revision:crypto.randomUUID()}
      return {error:error?.text,revision:rec.checked.revision}
    }
    if(action==='verify')return unchanged()&&!!rec.checked&&value===rec.checked.revision&&sameError()
    if(action==='correct'){
      if(!unchanged()||!rec.checked?.error||rec.written===undefined||value!==rec.checked.revision||!sameError())return false
      rec.original=rec.written
      delete rec.written
      return true
    }
    if(!(undo||action==='write')||undo!==(rec.written!==undefined))return false
    const ready=()=>unchanged()&&(undo||!rec.checked||sameError())
    if(!ready())return false
    const select=el instanceof HTMLSelectElement
    if(!undo){
      if(typeof value!=='string'||!value.trim()||value.length>4096||value.includes('\0'))return false
      if(select){
        if(!describe(el).info.options.includes(value))return false
        value=Array.from(el.options).find(o=>o.label===value&&!o.matches(':disabled,[hidden]')&&o.value)?.value
        if(!value)return false
      }else if((el.maxLength>=0&&value.length>el.maxLength)||value.length<el.minLength||
        (el instanceof HTMLInputElement&&/[\r\n]/.test(value)))return false
    }
    const next=undo?rec.original:value
    if(next===el.value)return false
    const opts={bubbles:true,composed:true,inputType:'insertReplacementText',data:next}
    if(!select&&!el.dispatchEvent(new InputEvent('beforeinput',{...opts,cancelable:true})))return false
    if(!ready())return false
    el.value=next
    if(el.value!==next)return false
    delete rec.checked
    if(undo)delete rec.written
    else rec.written=next
    el.dispatchEvent(select?new Event('input',{bubbles:true}):new InputEvent('input',opts))
    if(stable()&&el.value===next)el.dispatchEvent(new Event('change',{bubbles:true}))
    return stable()&&el.value===next
  }
  async function run(s,action,id='',value=''){
    const target={tabId:s.tabId}
    if(s.documentId)target.documentIds=[s.documentId]
    const [response]=await chrome.scripting.executeScript({target,func:inDocument,args:[action,s.key,id,value,s.href]})
    if(!response?.documentId||s.documentId&&s.documentId!==response.documentId)throw Error('Page changed')
    s.documentId=response.documentId
    return response.result
  }
  function reset(){
    generation++
    const prior=session
    session=undefined
    if(prior?.documentId)void run(prior,'clear').catch(()=>{})
  }
  chrome.tabs.onActivated.addListener(reset)
  chrome.tabs.onUpdated.addListener((id,c)=>{
    if(session?.tabId===id&&(c.status==='loading'||c.url&&c.url!==session.href)){reset();changed?.()}
  })
  window.addEventListener('pagehide',reset)
  async function verify(s){
    const tab=await active()
    if(s!==session||tab.id!==s.tabId||tab.url!==s.href)throw Error('Page changed')
  }
  window.signflowForm={
    reset,
    onChange(fn){changed=fn;return ()=>{changed=undefined}},
    async capture(){
      const rev=generation,tab=await active()
      if(rev!==generation||!/^https?:\/\//.test(tab?.url||''))throw Error('No page')
      const s=session??={tabId:tab.id,key:crypto.randomUUID(),href:tab.url}
      await verify(s)
      const result=await run(s,'capture',crypto.randomUUID())
      await verify(s)
      if(!result?.field)throw Error('Unsupported field')
      return {...result,origin:new URL(s.href).origin}
    },
    async remove(id){if(session)await run(session,'remove',id).catch(()=>{})},
    async check(id){
      const s=session
      if(!s?.documentId)return null
      try{
        await verify(s)
        const result=await run(s,'check',id)
        await verify(s)
        return result||null
      }catch{return null}
    },
    async verifyError(id,revision,correct=false){
      const s=session
      if(!s?.documentId)return false
      try{
        await verify(s)
        const ok=await run(s,correct?'correct':'verify',id,revision)
        await verify(s)
        return ok===true
      }catch{return false}
    },
    async write(id,value,undo=false){
      const s=session
      if(!s?.documentId)return false
      try{
        await verify(s)
        const ok=await run(s,undo?'undo':'write',id,value)
        await verify(s)
        return ok===true
      }catch{return false}
    }
  }
})()
