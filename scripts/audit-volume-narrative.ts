import type {ImportArtifact} from '../desktop/shared/novel-import'
import {stripImportKnowledgeAnnotations,unwrapImportMarkdown} from '../desktop/core/novel-import-semantics'

type Card={id:string;chapter:string|null;tellings:{intent:string}[]}
type Passage={start:number;id:string;text:string}

/** Independent chapter-slice check against the saved version and actual planning card,
 * using the journal's UTF-16 offsets. Export counters only, including missing cards. */
export function auditNarratives(materials:ImportArtifact[],chapters:{start:number;end:number}[],units:Passage[],ids:string[],cards:Card[]){
 const byId=new Map(cards.map(row=>[row.id,row])),lookup=new Map(units.map(u=>[u.id,u]))
 const totals={materials:0,cards:cards.length,matchedRows:0,missing:0,empty:0,exact:0,wrongChapter:0,quotes:0,foreignQuotes:0,withLocal:0,withOnlyLocal:0,chapters:0,savedChapters:0,ambiguousQuotes:0}
 const covered=new Set<number>(),verified=new Set<number>()
 for(const a of materials){
  if(a.kind!=='narrative')continue
  totals.materials++
  const index=/^\d+$/u.test(a.facts.chapterIndex)&&Number.isSafeInteger(Number(a.facts.chapterIndex))?Number(a.facts.chapterIndex):-1,chapter=chapters[index]
  let local=0
  for(const e of a.evidence){
   totals.quotes++
   const u=lookup.get(e.unitId)
   if(!u||!chapter||!e.quote.trim())continue
   const lo=Math.max(0,chapter.start-u.start),hi=Math.min(u.text.length,chapter.end-u.start)
   if(hi>lo&&u.text.slice(lo,hi).includes(e.quote)){
    local++
    if(chapters.some(c=>c!==chapter&&c.start<u.start+u.text.length&&c.end>u.start&&u.text.slice(Math.max(0,c.start-u.start),c.end-u.start).includes(e.quote)))totals.ambiguousQuotes++
   }
  }
  totals.foreignQuotes+=a.evidence.length-local
  if(local){
   totals.withLocal++
   covered.add(index)
   if(local===a.evidence.length)totals.withOnlyLocal++
  }
  const parts:Card[]=[]
  for(let part=0;;part++){
   const row=byId.get('import-narrative-'+a.id+'-'+part)
   if(!row)break
   parts.push(row)
  }
  if(!parts.length){totals.missing++;continue}
  totals.matchedRows+=parts.length
  const assigned=!!chapter&&!!ids[index]&&parts.every(c=>c.chapter===ids[index])
  if(!assigned)totals.wrongChapter++
  const expected=a.origin==='source'?a.text:stripImportKnowledgeAnnotations(unwrapImportMarkdown(a.text))
  const actual=parts.flatMap(c=>c.tellings.map(t=>t.intent)).join('')
  if(!actual.trim())totals.empty++
  if(actual===expected)totals.exact++
  if(assigned&&actual.trim()&&actual===expected&&local>0&&local===a.evidence.length)verified.add(index)
 }
 totals.chapters=covered.size
 totals.savedChapters=verified.size
 return totals
}
