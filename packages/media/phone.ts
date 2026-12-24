declare const API_ORIGIN:string
type Action='create'|'join'|'poll'|'close'|'confirm'|'update'|'finish'
type Message={kind:'delta'|'final',text:string}|{kind:'status',status:'ready'|'preview'|'signing'|'finalizing'}
type ResponseData={
  token?:string,code?:string,name?:string,other?:string,verify?:string,confirmed?:boolean,active?:boolean,
  status?:'ready'|'preview'|'connecting'|'signing'|'finalizing',finish?:boolean,events?:Array<{kind:'delta'|'final',text:string}>
}
type Hooks={
  state:(view:ResponseData)=>void, ended:(message:string,final?:string)=>void,
  began:()=>void, delta:(text:string)=>void
}
const failure:Record<string,string>={
  rate:'Too many attempts. Wait a minute and request a fresh code.',
  access:'Check your SignFlow access code.',
  expired:'Pairing ended or code expired. Request a new code.',
  origin:'Phone pairing is unavailable on this site.'
}
const offline='Connection lost. Keep both screens open and pair again.'
const disconnected='Disconnected. Your reviewed text stays on the computer.'
const submitted='Camera off. Check your computer for the final text.'
class PairError extends Error {}

async function send(token:string,action:Action,data:object,signal?:AbortSignal):Promise<ResponseData>{
  if(!API_ORIGIN.startsWith('https://'))throw new PairError(failure.origin)
  const headers:Record<string,string>={'Content-Type':'application/json'}
  if(token)headers.Authorization='Bearer '+token
  const response=await fetch(API_ORIGIN+'/api/phone',{
    method:'POST',headers,body:JSON.stringify({action,...data}),referrerPolicy:'no-referrer',redirect:'error',
    credentials:'omit',cache:'no-store',keepalive:action==='close',signal
  })
  const result=await response.json()
  if(!response.ok)throw new PairError(failure[result.error]||disconnected)
  return result
}

// A pair belongs to one mounted take. Closing cancels outstanding polls and
// queued transcript updates, even when connectivity returns after a pause.
export class PhonePair {
  private hooks:Hooks
  private timer?:number
  private controller=new AbortController()
  private token=''
  private seq=0
  private started=false
  private phase=''
  private submitted=false
  private queue=Promise.resolve()
  private view:ResponseData={}
  constructor(hooks:Hooks){this.hooks=hooks}
  private get closed(){return this.controller.signal.aborted}
  private hide=()=>{if(document.hidden)this.disconnect()}
  private lost=()=>this.disconnect(offline)
  private leave=()=>this.disconnect()
  private close(message:string,final?:string,notify=true){
    if(this.closed)return
    this.controller.abort()
    window.clearTimeout(this.timer)
    document.removeEventListener('visibilitychange',this.hide)
    window.removeEventListener('offline',this.lost)
    window.removeEventListener('pagehide',this.leave)
    if(this.token&&!final)void send(this.token,'close',{}).catch(()=>{})
    this.token=''
    this.view={}
    if(notify)this.hooks.ended(message,final)
  }
  disconnect=(message=disconnected)=>this.close(message)
  dispose=()=>this.close('',undefined,false)
  private async request(action:Action,data:object={},credential=this.token){
    if(this.closed)return
    const timeout=window.setTimeout(this.lost,4500)
    try{
      const body=await send(credential,action,data,this.controller.signal)
      if(!this.closed)return body
    }catch(e){
      if(this.submitted&&e instanceof PairError&&e.message===failure.expired)this.close(submitted)
      else this.close(e instanceof PairError?e.message:offline)
    }finally{window.clearTimeout(timeout)}
  }
  async open(device:string,credentials:{access:string}|{code:string}){
    if(document.hidden||!navigator.onLine)return this.disconnect(offline)
    document.addEventListener('visibilitychange',this.hide)
    window.addEventListener('offline',this.lost)
    window.addEventListener('pagehide',this.leave)
    const data='access' in credentials?await this.request('create',{device},credentials.access):
      await this.request('join',{device,code:credentials.code})
    if(!data||this.closed)return
    if(!data.token)return this.disconnect(offline)
    this.token=data.token
    this.view=data
    this.hooks.state(this.view)
    this.timer=window.setTimeout(this.poll,350)
  }
  private poll=async()=>{
    const data=await this.request('poll')
    if(!data||this.closed)return
    const {events,...state}=data
    this.view={...this.view,...state}
    if(this.view.other)delete this.view.code
    this.hooks.state(this.view)
    if(!this.started&&(state.status==='signing'||state.status==='finalizing'||events?.length)){
      this.started=true
      this.hooks.began()
    }
    for(const event of events||[]){
      if(this.closed)return
      if(event.kind==='final')return this.close('Phone disconnected. Review the translation below.',event.text)
      this.hooks.delta(event.text)
    }
    this.timer=window.setTimeout(this.poll,data.active?400:650)
  }
  confirm(){return this.request('confirm',{verify:this.view.verify})}
  finish(){return this.request('finish')}
  update(message:Message){
    if(this.closed||this.submitted)return
    if(message.kind==='status'){
      if(this.phase===message.status)return
      this.phase=message.status
    }
    if(message.kind==='final')this.submitted=true
    this.queue=this.queue.then(async()=>{
      await this.request('update',{...message,seq:++this.seq})
    })
  }
}
export type PairView=ResponseData
