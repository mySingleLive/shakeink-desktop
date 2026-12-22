// Acceptance-only recovery. Never update the main run or count this as a primary save.
import {isDeepStrictEqual as same} from 'node:util'
import {importHash} from '../desktop/core/novel-import'
import {importNativeMappings} from '../desktop/core/novel-import-semantic-state'
import {validateImportSemanticArtifact} from '../desktop/core/novel-import-semantics'
import type {ImportSession,ImportArtifact,ImportUnit,ImportAiRequest,ImportAiResult} from '../desktop/shared/novel-import'
import type {NovelImportController} from '../desktop/main/novel-import'
import type {ImportExecutionBudget} from '../desktop/core/novel-import-budget-policy'
import {withinReview} from './verify-import-disputes'

export function levelAddition(input:ImportSession,recovered:ImportSession){
 const w=input.wizard,r=recovered.wizard
 if(!w||!r||w.skipped.length!==1||input.publication||recovered.publication||
  !same(input.files,recovered.files)||!same(input.analysisGrant,recovered.analysisGrant)||!same(input.workingUnits,recovered.workingUnits)||
  !same(input.chapters,recovered.chapters)||!same(w.candidates.world,r.candidates.world))throw Error('source mismatch')
 const i=w.tasks.findIndex(t=>t.id===w.skipped[0].taskId&&t.kind==='entity'&&t.state==='skipped')
 const previous=w.tasks[i],candidate=w.candidates.world?.find(x=>x.id===previous?.candidateId&&x.selected)
 const task=r.tasks.find(x=>x.id===previous?.id)
 if(!candidate||!task||candidate.settingType!=='LEVEL_SYSTEM'||task.kind!=='entity'||task.state!=='done'||
  task.candidateId!==candidate.id||input.artifacts.some(a=>a.id===candidate.id))throw Error('task mismatch')
 const rows=recovered.artifacts.filter(a=>a.id===candidate.id),material=rows[0]
 if(rows.length!==1||material.kind!=='world'||material.origin!=='inferred'||!material.evidence.length||
  material.name!==candidate.name||material.facts.entityType!=='SETTING'||material.facts.settingType!=='LEVEL_SYSTEM'||
  candidate.parentId!==material.facts.worldId||importHash(material)!==task.resultSha256)throw Error('material mismatch')
 const ids=new Set([...material.sourceUnitIds,...material.evidence.map(e=>e.unitId)])
 const units=input.workingUnits!.filter(u=>ids.has(u.id))
 if(units.length!==ids.size||!units.length||material.evidence.some(e=>!e.quote.trim()||!units.some(u=>u.id===e.unitId&&u.text.includes(e.quote))))throw Error('source scope')
 return {material,units,task,i}
}

type Runner={
 executionBudget(s:ImportSession,phase:'review'):ImportExecutionBudget
 reviewRequest(s:ImportSession,units:ImportUnit[],profile:ImportExecutionBudget,materials:{artifacts:ImportArtifact[]}):ImportAiRequest
 ai(s:ImportSession,epoch:number,request:ImportAiRequest,verified:boolean):Promise<ImportAiResult>
 finishWizardChecks(s:ImportSession):void
 verify(s:ImportSession):Promise<void>
}
export function levelReview(s:ImportSession,recovered:ImportSession,controller:NovelImportController){
 const {material,task,i,units}=levelAddition(s,recovered)
 const h=controller as unknown as Runner,w=s.wizard!
 if(!s.analysisGrant||w.step!=='verify'||w.stepState.verify!=='waiting'||w.verify?.failedPackets.length!==0||
  w.grantedChapters?.length!==213||!w.grantedChapters.every((n,i)=>n===i)||Object.values(w.images).some(Boolean)||
  !same(new Set(s.workingUnits?.map(u=>u.id)),new Set(s.coverage.review)))throw Error('unverified snapshot')
 validateImportSemanticArtifact(material)
 const scope=new Map([[material.id,units]])
 const initial=structuredClone(s.artifacts),previous=structuredClone(s.conflicts)
 return {
  accepts:(req:ImportAiRequest)=>withinReview(req,scope)&&same(req.artifacts[0],material),
  async run(){
   s.artifacts.push(structuredClone(material))
   importNativeMappings(s.artifacts)
   w.tasks[i]=structuredClone(task)
   w.skipped=w.skipped.filter(k=>k.taskId!==task.id)
   await h.verify(s)
   const request=h.reviewRequest(s,units,h.executionBudget(s,'review'),{artifacts:[material]})
   const result=await h.ai(s,s.epoch,request,true)
   h.finishWizardChecks(s)
   const ok=result.conflicts?.length===0&&!result.reviewRepairs&&same(s.conflicts,previous)&&same(initial,s.artifacts.slice(0,-1))&&
    same(material,s.artifacts.at(-1))&&w.checks?.every(x=>x.ok||x.key==='consistency')
   return {ok:!!ok,reviewed:units.length,cited:material.evidence.length,reported:result.conflicts?.length,dropped:result.reviewRepairs?.droppedConflicts??0}
  }
 }
}
