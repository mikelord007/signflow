import type {Phrase} from '../core/review'

export function MissingDetail({row}:{row:Phrase}){
  const earlier=row.earlier!,detail=row.detail!
  const at=earlier.indexOf(detail)
  return <>
    <strong>Possible missing detail</strong>
    <p>Earlier · {earlier.slice(0,at)}<mark>{detail}</mark>{earlier.slice(at+detail.length)}</p>
    <p>Final · {row.final}</p>
  </>
}
