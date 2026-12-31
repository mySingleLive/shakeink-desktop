import {worldChaptersWithoutEvents} from '../core/novel-import-wizard-timeline'
import type {ImportWizardState} from '../core/novel-import-wizard-state'
import type {ImportSession,ImportUnit} from '../shared/novel-import'

type SourceStage='worldline'|'gaps'|'narrative'
const labels={worldline:'世界线提取',gaps:'世界线补查',narrative:'叙事线提取',timeline:'世界线排序',grouping:'世界线归组'}

/** The public record uses reading-order positions only. Split scattered ranges
 * into complete records instead of truncating at the journal's 400-char limit. */
function record(w:ImportWizardState,label:string,summary:string,positions:number[],unit:string){
 const numbers=[...new Set(positions)].sort((a,b)=>a-b)
 const ranges:string[]=[]
 for(let i=0;i<numbers.length;){
  const first=numbers[i]
  while(numbers[i+1]===numbers[i]+1)i++
  const last=numbers[i++]
  ranges.push(first===last?String(first):first+'–'+last)
 }
 w.dropped=w.dropped.filter(d=>d.kind!=='lineGap'||d.label!==label)
 let line=summary
 for(const range of ranges){
  const next='第 '+range+' '+unit
  if(line.length+next.length>395){
   w.dropped.push({kind:'lineGap',label,reason:line})
   line='受影响范围续列'
  }
  line+='，'+next
 }
 w.dropped.push({kind:'lineGap',label,reason:line})
}

export function recordFilteredUnits(w:ImportWizardState,stage:SourceStage,units:ImportUnit[],{chapters,artifacts}:ImportSession,ids:string[]){
 const held=new Set([...(w.lineFiltered?.[stage]??[]),...ids])
 w.lineFiltered={...w.lineFiltered,[stage]:[...held]}
 const blocked=units.filter(u=>held.has(u.id))
 // A gap-check unit can straddle an adjacent chapter with existing events.
 const gaps=stage==='gaps'?new Set(worldChaptersWithoutEvents(artifacts,units,chapters)):undefined
 const affected=chapters.flatMap((c,i)=>(!gaps||gaps.has(i))&&blocked.some(u=>u.start<c.end&&u.end>c.start)?[i+1]:[])
 const positions=affected.length?affected:units.flatMap((u,i)=>held.has(u.id)?[i+1]:[])
 const action=stage==='gaps'?'未能补查':'未能提取'
 record(w,labels[stage],'模型过滤，'+blocked.length+' 个正文单元'+action,positions,affected.length?'章':'段')
}

export function recordFilteredEvents(w:ImportWizardState,stage:'timeline'|'grouping',catalog:{id:string}[],ids:string[]){
 if(!ids.length)return
 const held=new Set(ids)
 if(stage==='timeline')w.lineFiltered={...w.lineFiltered,timeline:ids}
 const positions=catalog.flatMap((event,i)=>held.has(event.id)?[i+1]:[])
 const action=stage==='timeline'?'未排序，按原文顺序计':'未归组或分级，按排序后顺序计'
 record(w,labels[stage],'模型过滤，'+held.size+' 个事件'+action,positions,'项')
}
