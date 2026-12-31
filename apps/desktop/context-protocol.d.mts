export type ContextInput={text:string,sources:{id:string,group:number,quote:string}[]}
export type Candidate={id:string,source:string,quote:string,occurrence:number}
export type ContextPlan={
  decision:'literal'|'resolved'|'needs_clarification'
  intent:'refer'|'compare'|'none'
  candidates:Candidate[]
  fragments:{replace:string,ids:string[]}[]
}
export function validContextInput(v:unknown):v is ContextInput
export function validContextPlan(v:unknown,input:ContextInput):v is ContextPlan
export function candidateRange(text:string,candidate:Candidate):{start:number,end:number}|undefined
export function readContextJSON(response:Response,limit?:number):Promise<unknown>
