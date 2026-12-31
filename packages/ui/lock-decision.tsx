export function LockDecision({before,after,keep,apply}:{
  before:string[],after:string,keep:()=>void,apply:()=>void
}){
  return <section role="alert" className="notice draftGuard">
    <b>Change a protected detail?</b>
    <p>Before · <mark>{before.join(' · ')}</mark></p>
    <p>Proposed draft · {after||'Empty draft'}</p>
    <small>Applying removes the source link for the changed detail. You can Undo.</small>
    <div className="row">
      <button onClick={keep}>Keep original</button>
      <button onClick={apply}>Unlock and apply</button>
    </div>
  </section>
}
