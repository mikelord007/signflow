// Compare only complete, unambiguous dates. Use UTC throughout so the verdict
// stays the same in every local time zone.
export type WeekdayConflict={
  start:number, end:number, source:string, weekday:string, expected:string
}
const days=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday']
const months='January February March April May June July August September October November December'.split(' ')
const names=(list:string[])=>'(?:'+list.flatMap(s=>[s,s.slice(0,3)+'\\.?']).join('|')+')'
const weekday=names(days),month=names(months)
const day='\\d{1,2}(?:st|nd|rd|th)?'
const date='(?:'+month+'\\s+'+day+',?\\s+\\d{4}|'+day+'\\s+'+month+',?\\s+\\d{4}|\\d{4}-\\d{2}-\\d{2})'
const pair=new RegExp('\\b(?:('+weekday+'),?\\s+('+date+')|('+date+'),?\\s+('+weekday+'))(?!\\w)','gi')

export function weekdayConflicts(text:string):WeekdayConflict[]{
  const result:WeekdayConflict[]=[]
  for(const m of text.matchAll(pair)){
    const stated=(m[1]||m[4]).slice(0,3).toLowerCase()
    const weekday=days.find(name=>name.toLowerCase().startsWith(stated))!
    const raw=m[2]||m[3]
    const nums=raw.match(/\d+/g)!.map(Number)
    const named=raw.match(/[a-z]{3}/i)?.[0].toLowerCase()
    const [year,month,day]=named?[nums[1],1+months.findIndex(name=>name.toLowerCase().startsWith(named)),nums[0]]:nums
    if(year<1000)continue
    const date=new Date(Date.UTC(year,month-1,day))
    if(date.getUTCFullYear()!==year||date.getUTCMonth()!==month-1||date.getUTCDate()!==day)continue
    const expected=days[date.getUTCDay()]
    if(expected!==weekday)result.push({start:m.index,end:m.index+m[0].length,source:m[0],weekday,expected})
  }
  return result
}
