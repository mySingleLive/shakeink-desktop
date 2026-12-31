import {setTimeout as delay} from 'node:timers/promises'
import {ambiguousStructureParents,commitImportStructure,importStructureCandidateMetadata,importStructureDraftHash,structureBatchLimit,structureLearningFloor,validateImportStructureDraft,type ImportStructureDraft} from '../core/novel-import-structure'
import type {ImportSession,ImportUnit} from '../shared/novel-import'
import {IMPORT_AUTO_RETRIES} from '../shared/novel-import-wizard'

// Bound both the number of decisions per response and the additional calls
// made by a single authorization, irrespective of the length of the book.
export {structureBatchLimit}

/** A chapter title can be a plausible name in isolation but cannot override
 * a source-confirmed volume. Check this before accepting even a non-final batch. */
export function conflictingVolumes(body:string,draft:ImportStructureDraft){
 const assignments=new Map(draft.chapterCuts.map(cut=>[cut.start,cut.volume])),ambiguous=ambiguousStructureParents(body,draft)
 const conflicts=new Set<string>()
 for(const unit of draft.candidates){
  const assigned=assignments.get(unit.start)
  if(assigned===undefined)continue
  const meta=importStructureCandidateMetadata(unit)
  if(ambiguous.has(unit.start)||meta.forced&&meta.source==='heading'&&meta.volume!==undefined&&!meta.volumeContext&&assigned!==meta.volume)conflicts.add(unit.id)
 }
 return conflicts
}

/** commitImportStructure replaces only top-level chapter fields. Keep those
 * results for the actual commit so a whole book isn't normalized twice. */
export function previewStructure(s:ImportSession,draft:ImportStructureDraft){
 const copy={...s,structureDraft:draft}
 commitImportStructure(copy,{chapterCuts:[...draft.chapterCuts].sort((a,b)=>a.start-b.start),ignoredStarts:[...draft.ignoredStarts].sort((a,b)=>a-b)})
 return {chapters:copy.chapters,chapterDetection:copy.chapterDetection}
}

/** Older versions could mark every candidate complete before validating the
 * book. Keep independent batches even when a prior batch needs correction. */
export function recoverStructureDraft(s:ImportSession,body:string,draft:ImportStructureDraft):ImportStructureDraft{
 validateImportStructureDraft(draft)
 if(!draft.batches.length)return draft
 const conflicts=conflictingVolumes(body,draft)
 const valid=draft.batches.filter(batch=>!batch.unitIds.some(id=>conflicts.has(id)))
 if(!conflicts.size){
  if(draft.batches.reduce((sum,b)=>sum+b.unitIds.length,0)!==draft.candidates.length)return draft
  try{previewStructure(s,draft);return draft}catch{valid.pop()}
 }
 const restored=keepStructureBatches(draft,valid)
 try{validateImportStructureDraft(restored);return restored}catch{
  // Later decisions may have inherited a volume from the invalid batch.
  const first=draft.batches.findIndex((batch,index)=>batch!==valid[index])
  return keepStructureBatches(draft,draft.batches.slice(0,first))
 }
}
function keepStructureBatches(draft:ImportStructureDraft,batches:ImportStructureDraft['batches']){
 const ids=new Set(batches.flatMap(batch=>batch.unitIds))
 const starts=new Set(draft.candidates.filter(unit=>ids.has(unit.id)).map(unit=>unit.start))
 const {resultHash,retry,...rest}=draft
 const content={...rest,batches,chapterCuts:draft.chapterCuts.filter(cut=>starts.has(cut.start)),ignoredStarts:draft.ignoredStarts.filter(start=>starts.has(start)),
  ...(retry?{retry:{modelKey:retry.modelKey,retries:retry.retries,stalled:0}}:{})}
 return {...content,resultHash:importStructureDraftHash(content)}
}

const invalidDecision=new Set([
 '卷章候选没有完整决定','卷章结构必须包含章界与候选决定','章界不属于候选或重复',
 '多候选必须指定candidateId并忽略其余候选','章标题不能为空或含无效字符','章标题不属于真实候选',
 '卷名不属于真实候选或前序卷归属','卷归属不能回跳或重复使用卷名',
 '忽略候选无效或与章界重复','不能删除本地已确认的强制章界',
])

/** Mark only a smaller prefix after a known decision failure. The marker is
 * consumed by a successful commit, including one after reauthorization. */
export function learnableStructureSplit(error:unknown,requested:number,count:number){
 return error instanceof Error&&invalidDecision.has(error.message)&&count>=structureLearningFloor&&count<requested&&count<structureBatchLimit
}

export function structureDecisionFailure(error:unknown){
 if(!(error instanceof Error)||error.name==='AbortError')return error
 if(invalidDecision.has(error.message))return Error('模型返回的卷章决定不完整或与候选不符，本批未确认。请重试识别。')
 if(smallerResponse(error))return Error('模型返回的卷章结果格式有误或不完整，本批未确认。请重试识别。')
 return error
}

function smallerResponse(error:unknown){
 if(!(error instanceof Error)||error.name==='AbortError')return false
 return invalidDecision.has(error.message)||
  /^模型(?:输出未完整结束|未返回可解析的 ?JSON|返回结构不完整(?:（(?:chapterCuts|ignoredStarts)[^）]*）)?|返回结构或类别无效，请重试)$/u.test(error.message)
}

/** Never bisect a heading and directory alternative at the same offset. */
function separate(units:ImportUnit[],error:unknown){
 // Only the first part is checkpointed. For an uneven short batch try
 // the smallest learnable prefix before a smaller, inconclusive tail.
 const middle=learnableStructureSplit(error,units.length,structureLearningFloor)?
  Math.max(structureLearningFloor,Math.floor(units.length/2)):Math.floor(units.length/2)
 let right=middle
 while(right<units.length&&units[right].start===units[middle].start)right++
 let left=middle
 while(left>0&&units[left-1].start===units[middle].start)left--
 const boundary=left>0&&(right===units.length||middle-left<=right-middle)?left:right
 if(!boundary||boundary===units.length)return
 return [units.slice(0,boundary),units.slice(boundary)]
}

/** Scope retry to model transport and response validation. Journal failures
 * and cross-batch consistency errors are deliberately outside that boundary. */
export function structureRecovery<T>(
 request:(units:ImportUnit[],additional:boolean)=>Promise<T>,
 commit:(units:ImportUnit[],result:T)=>Promise<void>,
 checkpointFailure?:(next:ImportUnit[],error:unknown)=>Promise<void>,
 replan?:(units:ImportUnit[])=>Iterable<{units:ImportUnit[]}>|undefined,
){
 // Reserve both children for each split. Gateway replays draw from the same pool.
 let remaining=2*IMPORT_AUTO_RETRIES
 async function attempt(units:ImportUnit[],depth:number,replayed=false):Promise<void>{
  // A successful left branch can lower the limit while its siblings are
  // still queued. Replan those unsent units as normal batches without
  // renewing the shared allowance for response failures.
  const batches=depth>0?replan?.(units):undefined
  if(batches){
   for(const batch of batches)await attempt(batch.units,0)
   return
  }
  let result:T
  try{result=await request(units,depth>0||replayed)}catch(error){
   if(error instanceof Error&&error.name==='AbortError')throw error
   const gateway=error instanceof Error&&/^模型接口请求失败（HTTP 50[234]）$/u.test(error.message)
   const invalid=smallerResponse(error)
   // Write the next safe prefix even at the end of this run's budget. A
   // checkpoint failure must abort before a new request can be dispatched.
   const parts=invalid?separate(units,error):undefined
   await checkpointFailure?.(parts?.[0]??units,error)
   if(!gateway&&!invalid)throw error
   // A settled gateway rejection can be transient. Recheck the epoch and
   // permission in the normal request path after a short backoff.
   if(gateway){
    if(replayed||remaining===0)throw error
    remaining--
    await delay(750)
    return attempt(units,depth,true)
   }
   if(depth>=IMPORT_AUTO_RETRIES||remaining===0)throw structureDecisionFailure(error)
   if(!parts){
    if(depth!==0)throw structureDecisionFailure(error)
    remaining--
    return attempt(units,depth+1,replayed)
   }
   if(remaining<2)throw structureDecisionFailure(error)
   remaining-=2
   for(const part of parts)await attempt(part,depth+1)
   return
  }
  await commit(units,result)
 }
 return (units:ImportUnit[])=>attempt(units,0)
}
