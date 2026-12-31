import {randomUUID} from 'node:crypto'
import {collectImportStructureCandidates,commitImportStructure,localImportStructureDecision} from '../core/novel-import-structure'
import {importSourceReady} from '../core/novel-import'
import type {ImportChapterCut} from '../core/novel-import-chapters'
import type {ImportKind,ImportRecognitionView,ImportSession} from '../shared/novel-import'

export {preserveBodySpacing} from '../core/novel-import-cleaning'

/** Only unambiguous, unedited input is eligible for the explicit local shortcut. */
export function wholeBodyFile(s:ImportSession) {
 const included=s.files.filter(f=>f.included),file=included[0]
 if(included.length!==1||!file||file.format!=='txt'||file.error||file.requiresEncodingConfirmation||!file.text.trim())return
 const units=s.units.filter(u=>u.fileId===file.id)
 if(units.length&&units.every(u=>u.kind==='unknown'))return file
}

// Before any model response, cross-check independently derived chapter cuts
// against the same complete structure and coverage rules used at publication.
// A local decision never receives a model checkpoint or alters exclusions.
export function verifyIndependentProse(s:ImportSession,cuts:ImportChapterCut[]){
 const units=s.units.map(u=>u.kind==='unknown'?{...u,kind:'body' as const}:u)
 const candidate:ImportSession={...s,units,selected:['body'],chapters:[],chapterDetection:undefined}
 if(!importSourceReady(candidate))return
 const collected=collectImportStructureCandidates(candidate)
 if(!collected.complete)return
 try{commitImportStructure(candidate,localImportStructureDecision(collected.candidates))}catch{return}
 const chapters=candidate.chapters
 if(chapters.length!==cuts.length||chapters.some((c,i)=>c.start!==cuts[i].start||c.end!==(cuts[i+1]?.start??collected.body.length)||
   c.title!==cuts[i].title||c.volume!==cuts[i].volume||c.content!==collected.body.slice(c.start,c.end)))return
 return {units,chapters,chapterDetection:candidate.chapterDetection}
}

const requestLimit=15*60_000
const stopLimit=3_000
const deadlineMessage='模型未能及时返回识别结果，请重试。'

/** Credit distinct candidate IDs in committed batches only. A group may
 * include multiple candidates at one offset, even if it yields no chapter. */
function structureProgress(s:ImportSession,dispatched:boolean):ImportRecognitionView['structure']{
 const draft=s.structureDraft
 if(!draft?.candidates.length||draft.scopeHash!==s.structureGrant?.hash)return
 const remaining=new Set(draft.candidates.map(c=>c.id)),total=remaining.size
 for(const batch of draft.batches)for(const id of batch.unitIds)remaining.delete(id)
 const done=total-remaining.size,lastConfirmedAt=draft.retry?.lastProgressAt
 // A failed batch may checkpoint a smaller prefix before its authorization check.
 const count=dispatched?draft.retry?.pending?.count:undefined
 return {done,total,retries:draft.retry?.retries??0,...(done&&lastConfirmedAt?{lastConfirmedAt}:{}),
  ...(count&&Number.isSafeInteger(count)&&count<=remaining.size&&count>0?{pendingCount:count}:{})}
}

/** Ephemeral progress for one dispatch of step 4. Journal coverage is the source of
 * credit. A detached request remains in the runtime tracker until its actual reply. */
export class RecognitionRun {
 readonly runId=randomUUID()
 independent?:ReturnType<typeof verifyIndependentProse>
 localNotice?:string
 rechecking=false
 private readonly started=Date.now()
 private readonly ids:Set<string>
 private totalElapsed=0
 private lastProgressAt=this.started
 private done=0
 private verified=0
 private stage:ImportRecognitionView['stage']='classify'
 private structure?:ImportRecognitionView['structure']
 private finished?:number
 private timedOut=false
 private interrupt?:(reason:Error)=>void
 private stopping=false
 private pending=false
 private deadlineCancellation?:Error
 confirmedDeadline(error:unknown){return !!this.deadlineCancellation&&error===this.deadlineCancellation}
 constructor(s:ImportSession,readonly previous:ImportKind[],resume?:RecognitionRun,readonly structureOnly=false,public samples?:ReadonlySet<string>){
  const included=new Set(s.files.filter(f=>f.included&&!f.error).map(f=>f.id))
  this.ids=new Set(s.units.filter(u=>included.has(u.fileId)&&u.kind!=='excluded').map(u=>u.id))
  if(resume)this.totalElapsed=resume.elapsed()
  this.update(s)
 }
 private elapsed(){return this.totalElapsed+Math.max(0,(this.finished??Date.now())-this.started)}
 get uncertain(){return this.finished!==undefined&&this.pending}
 finish(error?:unknown){
  this.finished??=Date.now()
  this.stopping=false
  if(error instanceof Error&&/超时|未返回数据|timed? ?out|模型未能及时返回识别结果/iu.test(error.message))this.timedOut=true
 }
 update(s:ImportSession,dispatched=false){
  const done=new Set((s.coverage.classify??[]).filter(id=>this.ids.has(id))).size
  this.verified=this.samples?(s.coverage.classify??[]).filter(id=>this.samples!.has(id)).length:0
  const stage=this.structureOnly||s.structureGrant&&s.structureDraft?'structure':'classify'
  const structure=stage==='structure'?structureProgress(s,dispatched):undefined
  // A retry keeps the old confirmation time. A fresh dispatch starts its
  // own wait clock so paused time cannot immediately trigger a warning.
  const advanced=stage==='structure'?(structure?.done??0)>(this.structure?.done??0):done!==this.done
  if(stage!==this.stage||advanced)this.lastProgressAt=Date.now()
  this.done=done;this.stage=stage;this.structure=structure
 }
 view(s:ImportSession):ImportRecognitionView{
  const state=this.uncertain?'uncertain':this.stopping?'pausing':s.phase==='paused'?'paused':s.phase==='failed'?this.timedOut?'timeout':'failed':'running'
  const structure=this.structure&&{...this.structure}
  // The retry checkpoint may outlive its request. Never present it as active after a stop.
  if(structure&&state!=='running')delete structure.pendingCount
  return {runId:this.runId,state,stage:this.stage,total:this.ids.size,done:this.done,elapsedMs:this.elapsed(),lastProgressAt:this.lastProgressAt,
   ...(this.samples&&this.stage==='classify'?{proseCheck:{done:this.verified,total:this.samples.size}}:{}),
   ...(structure?{structure}:{})}
 }
 stop(reason:Error){
  this.stopping=true
  this.interrupt?.(reason)
 }
 /** Limit one model round trip, not an entire book. Never wait for an acknowledgement
  * from the cancellation RPC. The original operation is authoritative. */
 wait<T>(original:Promise<T>,cancel:()=>Promise<void>,settled:()=>void,timeoutMs=requestLimit,graceMs=stopLimit){
  this.pending=true
  this.deadlineCancellation=undefined
  const task=new Promise<T>((resolve,reject)=>{
   let reason:Error|undefined
   const deadline=Error(deadlineMessage)
   let timer=setTimeout(()=>this.stop(deadline),timeoutMs)
   this.interrupt=error=>{
    if(reason)return
    reason=error
    clearTimeout(timer)
    timer=setTimeout(()=>reject(error),graceMs)
    void Promise.resolve().then(cancel).catch(()=>{/* Original RPC may still settle. */})
   }
   const finish=()=>{
    clearTimeout(timer)
    this.interrupt=undefined
    this.pending=false
    if(reason)settled()
   }
   void original.then(value=>{finish();if(reason)reject(reason);else resolve(value)},error=>{
    // Only the actual operation settling with AbortError can confirm our
    // deadline. A user pause and a late or missing answer do not qualify.
    if(reason===deadline&&error instanceof Error&&error.name==='AbortError')this.deadlineCancellation=deadline
    finish();reject(reason??error)
   })
  })
  // recordRuntime may still be writing when the model fails.
  void task.catch(()=>undefined)
  return task
 }
}
