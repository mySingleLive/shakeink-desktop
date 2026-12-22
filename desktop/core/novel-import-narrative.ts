import type {ImportArtifact,ImportEvidence,ImportUnit} from '../shared/novel-import'
import {stripImportKnowledgeAnnotations,unwrapImportMarkdown} from './novel-import-semantics'

type Span={start:number;end:number}
type Passage=Pick<ImportUnit,'id'|'start'|'text'>
export function hasNarrativeBody(text:string){
 return /[^\s\u200b-\u200d\ufeff]/u.test(stripImportKnowledgeAnnotations(unwrapImportMarkdown(text)))
}

/** The same unit can contain a chapter boundary. Offsets in the session
 * are UTF-16. Check each chapter's slice, including repeated phrases. */
export function evidenceChapters(e:ImportEvidence,chapters:readonly Span[],units:ReadonlyMap<string,Passage>){
 const u=units.get(e.unitId),found:number[]=[]
 if(!u||!e.quote.trim())return found
 for(const [i,ch] of chapters.entries()){
  if(ch.end<=u.start||ch.start>=u.start+u.text.length)continue
  const at=u.text.indexOf(e.quote,Math.max(0,ch.start-u.start))
  if(at>=0&&u.start+at+e.quote.length<=ch.end)found.push(i)
 }
 return found
}

export function placeNarrativeEvidence(index:unknown,evidence:ImportEvidence[],chapters:readonly Span[],units:ReadonlyMap<string,Passage>,canMove:boolean){
 const spans=evidence.map(e=>evidenceChapters(e,chapters,units))
 const declared=/^\d+$/u.test(String(index))?Number(index):-1
 const local=evidence.filter((_,i)=>spans[i].includes(declared))
 if(!spans.length)return
 // Resolve the whole proof first. A repeated phrase in two chapters must
 // not outweigh a second, unambiguous quote in just one of them.
 const common=spans[0].filter(n=>spans.every(list=>list.includes(n)))
 if(common.includes(declared))return {chapter:String(declared),local}
 if(common.length)return canMove&&common.length===1?{chapter:String(common[0]),local:evidence}:undefined
 // A mixed set cannot establish a new chapter. Retain local witnesses only
 // when at least one independently supports the supplied chapter.
 if(spans.some(list=>list.length===1&&list[0]===declared))return {chapter:String(declared),local}
}

/** A chapter title is often used for several different tellings. Preserve
 * genuine disagreements about the same passage as conflicts. */
export function distinctNarratives(a:ImportArtifact,b:ImportArtifact){
 if(a.kind!=='narrative'||b.kind!=='narrative'||a.origin!=='inferred'||b.origin!=='inferred')return false
 const differs=a.facts.chapterIndex!==b.facts.chapterIndex||a.text.trim()!==b.text.trim()
 return differs&&a.evidence.length>0&&b.evidence.length>0&&
  !a.evidence.some(x=>b.evidence.some(y=>x.unitId===y.unitId&&(x.quote.includes(y.quote)||y.quote.includes(x.quote))))
}

/** A repeated phrase is not an anchor. The same unit may straddle two
 * chapters, so count occurrences only inside the cited chapter. */
function tellingOffsets(a:ImportArtifact,ch:Span,units:ReadonlyMap<string,Passage>){
 const offsets=new Set<number>()
 for(const {unitId,quote} of a.evidence){
  const u=units.get(unitId)
  if(!u||!quote.trim())continue
  const at=u.text.indexOf(quote,Math.max(0,ch.start-u.start)),last=ch.end-u.start-quote.length
  if(at<0||at>last)continue
  const again=u.text.indexOf(quote,at+1)
  if(again<0||again>last)offsets.add(at+u.start)
 }
 return [...offsets]
}

/** Run once after parallel batches converge. Use only the reading position
 * of chapter-local evidence. The time of a recalled event is irrelevant.
 * Leave chapters with authored or adjudicated order completely alone. */
export function alignNarrativeOrder(artifacts:ImportArtifact[],chapters:readonly Span[],units:readonly Passage[],protectedIds:ReadonlySet<string>,
 options:{targets?:ReadonlySet<number>;outline?:boolean}={}){
 const groups=new Map<number,ImportArtifact[]>(),lookup=new Map(units.map(u=>[u.id,u]))
 for(const a of artifacts){
  if(a.kind!=='narrative')continue
  const index=Number(a.facts.chapterIndex)
  if(!chapters[index]||options.targets&&!options.targets.has(index))continue
  if(!groups.has(index))groups.set(index,[])
  groups.get(index)!.push(a)
 }
 const changes=new Map<ImportArtifact,number>()
 for(const [index,rows] of groups){
  if(rows.some(a=>a.origin!=='inferred'||protectedIds.has(a.id)||!Number.isSafeInteger(Number(a.facts.order))||Number(a.facts.order)<0))continue
  rows.sort((a,b)=>Number(a.facts.order)-Number(b.facts.order))
  const counts=new Map<number,number>()
  const positions=rows.map(a=>tellingOffsets(a,chapters[index],lookup))
  for(const starts of positions)for(const p of starts)counts.set(p,(counts.get(p)??0)+1)
  // Prefer non-shared context. For an even number of witnesses, the two
  // middle offsets bound the median. Keep overlapping ranges stable.
  const anchored=positions.flatMap((starts,i)=>{
   const distinct=starts.filter(p=>counts.get(p)===1)
   const own=(distinct.length?distinct:starts).sort((a,b)=>a-b)
   return own.length?[{i,left:own[(own.length-1)>>1],right:own[own.length>>1]}]:[]
  })
  const sorted=[...anchored].sort((a,b)=>a.left-b.left)
  for(let start=0;start<sorted.length;){
   let end=start+1,right=sorted[start].right
   while(end<sorted.length&&sorted[end].left<=right)right=Math.max(right,sorted[end++].right)
   if(end>start+1)sorted.splice(start,end-start,...sorted.slice(start,end).sort((a,b)=>a.i-b.i))
   start=end
  }
  const aligned=[...rows]
  for(const [k,{i}] of anchored.entries())aligned[i]=rows[sorted[k].i]
  // Keep existing slots for unambiguous, ordered input. Reserve zero for
  // the first chapter's outline and avoid reusing an interior reset.
  const reserveZero=(index===0&&options.outline)||aligned[0]!==rows[0]
  let previous=reserveZero?0:-1
  for(const [i,a] of aligned.entries()){
   const next=Math.max(previous+1,Number(rows[i].facts.order))
   if(next!==Number(a.facts.order))changes.set(a,next)
   previous=next
  }
 }
 return changes.size?artifacts.map(a=>changes.has(a)?{...a,facts:{...a.facts,order:String(changes.get(a))}}:a):artifacts
}
