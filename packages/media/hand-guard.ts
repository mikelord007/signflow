// The tracking runtime can report usage statistics to its vendor. My Signs
// is local only, so its worker refuses every request outside the app.
export function localOnly(){
  const local=(url:unknown)=>{
    try{return new URL(String(url instanceof Request?url.url:url),self.location.href).origin===self.location.origin}
    catch{return false}
  }
  const send=self.fetch.bind(self)
  self.fetch=(input,init)=>local(input)?send(input,init):Promise.reject(new TypeError('Blocked'))
  const open=XMLHttpRequest.prototype.open
  XMLHttpRequest.prototype.open=function(this:XMLHttpRequest,method:string,url:string|URL,...rest:unknown[]){
    if(!local(url))throw new TypeError('Blocked')
    return (open as (...args:unknown[])=>void).call(this,method,url,...rest)
  } as typeof open
}
