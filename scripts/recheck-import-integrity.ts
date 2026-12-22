// Isolated acceptance only. No access to model configuration or the author's workspace.
import {isDeepStrictEqual as same} from 'node:util'
import {createImportSemanticState} from '../desktop/core/novel-import-semantic-state'
import type {ImportExecutionBudget} from '../desktop/core/novel-import-budget-policy'
import type {ImportSession,ImportAiRequest,ImportArtifact,ImportUnit,ImportConflict} from '../desktop/shared/novel-import'
import type {NovelImportController} from '../desktop/main/novel-import'

export function localOutline(s:ImportSession,a:Pick<ImportArtifact,'facts'|'evidence'>){
 const chapter=s.chapters[Number(a.facts.chapterIndex)]
 return !!chapter&&a.evidence.some(e=>{
  const u=s.workingUnits?.find(x=>x.id===e.unitId)
  return !!(u&&e.quote.trim()&&u.start<chapter.end&&u.end>chapter.start&&
   u.text.slice(Math.max(chapter.start-u.start,0),chapter.end-u.start).includes(e.quote))
 })
}
export function onlyTarget(r:ImportAiRequest,index:number,units:ImportUnit[]){
 if(r.intent||!r.units.length||r.units.length>units.length||new Set(r.units.map(u=>u.id)).size!==r.units.length||
  !r.units.every(u=>units.some(x=>same(x,u))))return false
 if(r.phase==='review')return r.executionLane==='wizard-review-v1'
 const target=r.instruction?.match(/^本批目标章：(.+)/u)
 if(r.phase!=='analyze'||r.executionLane!=='wizard-lines-v1'||r.kind!=='outline'||!target||r.units.length!==units.length)return false
 try{
  const list=JSON.parse(target[1])
  return Array.isArray(list)&&list.length===1&&list[0]?.index===index
 }catch{return false}
}

type Runner={
 autoRepairable(s:ImportSession,c:ImportConflict):ImportArtifact|undefined
 runLineParallel(s:ImportSession,epoch:number,kind:'outline',units:ImportUnit[],profile:ImportExecutionBudget,locks:[]):Promise<void>
 executionBudget(s:ImportSession,phase:'analyze'):ImportExecutionBudget
 reviewChapterPackets(s:ImportSession,epoch:number,pending:ImportUnit[]):Promise<void>
 finishWizardChecks(s:ImportSession):void
}
function required(ok:unknown):asserts ok {if(!ok)throw Error('integrity recheck mismatch')}

export function assertOutlines(s:ImportSession,allowNext=false){
 const all=s.artifacts.filter(a=>a.kind==='outline')
 required(all.length===s.chapters.length&&s.chapters.every((_,i)=>all.some(a=>a.facts.chapterIndex===String(i))))
 const bad=all.filter(a=>!localOutline(s,a))
 if(!allowNext){required(!bad.length);return}
 required(bad.length===1)
 const a=bad[0],index=Number(a.facts.chapterIndex)+1
 required(a.origin==='inferred'&&a.evidence.length&&a.evidence.every(e=>
  localOutline(s,{facts:{chapterIndex:String(index)},evidence:[e]})&&a.sourceUnitIds.includes(e.unitId)))
 return a
}

export function assertPreserved(s:ImportSession,prior:ImportSession){
 const original=new Map(prior.artifacts.map(a=>[a.id,a])),final=new Map(s.artifacts.map(a=>[a.id,a]))
 required(original.size===prior.artifacts.length&&final.size===s.artifacts.length)
 const changed=new Set<string>()
 for(const x of s.conflicts.filter(x=>x.status==='resolved')){
  const old=original.get(x.source.artifactId!)
  required(old&&!changed.has(old.id)&&x.field==='text'&&x.resolution==='auto-body'&&old.text===x.source.value)
  const evidence=[...new Map([...old.evidence,...x.evidence].map(e=>[e.unitId+'\0'+e.quote,e])).values()]
  const sourceUnitIds=[...new Set([...old.sourceUnitIds,...x.evidence.map(e=>e.unitId)])]
  required(same(final.get(old.id),{...old,text:x.candidate.value,evidence,sourceUnitIds}))
  const d=s.decisions.filter(d=>d.conflictId===x.id)
  required(d.length===1&&d[0].hash===x.hash&&d[0].choice==='inferred')
  changed.add(old.id)
 }
 required(s.decisions.length===changed.size)
 for(const [id,a] of original)required(changed.has(id)||same(final.get(id),a))
 for(const [id,a] of final)if(!original.has(id))required(a.kind==='narrative'&&a.origin==='inferred'&&localOutline(s,a))
}

// Called before the isolated controller assigns its new scratch id. Only undo
// model decisions that the production guard would have rejected on this run.
export function prepareIntegrity(c:NovelImportController,s:ImportSession,prior:ImportSession){
 const engine=c as unknown as Runner,w=s.wizard,v=w?.verify,units=s.workingUnits
 required(prior.id===s.id&&prior.files[0].hash===s.files[0].hash&&prior.workingProse===s.workingProse&&
  same(s.chapters,prior.chapters)&&same(prior.workingUnits,units)&&!s.semanticState?.locks.length&&!s.patches.length&&
  w&&v&&units&&w.step==='verify'&&w.stepState.verify==='waiting'&&!s.publication&&!v.failedPackets.length&&!v.repairable&&
  !w.stepError&&!s.detailedOutlineIds&&!s.chapters.some(t=>t.outline)&&!Object.values(w.images).some(Boolean)&&
  w.grantedChapters?.every((n,i)=>n===i)&&same(new Set(s.coverage.review),new Set(units.map(u=>u.id))))
 assertPreserved(s,prior)
 const target=assertOutlines(s,true)
 required(target)
 const before=new Map(prior.artifacts.map(a=>[a.id,a]))
 let protectedCount=0
 const touches=(id:string)=>s.conflicts.filter(x=>x.source.artifactId===id||x.candidate.artifactId===id)
 for(const x of s.conflicts){
  if(x.status!=='resolved')continue
  const old=before.get(x.source.artifactId!),at=s.artifacts.findIndex(a=>a.id===x.source.artifactId)
  const current=s.artifacts[at]
  required(old&&old.origin==='inferred'&&current&&old.text===x.source.value&&current.text===x.candidate.value&&
   same(old.facts,current.facts)&&old.name===current.name&&x.resolution==='auto-body'&&x.field==='text'&&touches(old.id).length===1)
  const pending={...x,status:'pending' as const}
  if(current.text.length*2>=old.text.length&&engine.autoRepairable({...s,artifacts:[old]},pending))continue
  required(old.text.length>=200&&current.text.length*2<old.text.length&&v.fixed.filter(f=>f.label===old.name&&f.field==='内容').length===1&&
   s.decisions.filter(d=>d.conflictId===x.id&&d.choice==='inferred'&&d.hash===x.hash).length===1)
  v.fixed=v.fixed.filter(f=>f.label!==old.name||f.field!=='内容')
  s.artifacts[at]=old
  s.decisions=s.decisions.filter(d=>d.conflictId!==x.id)
  x.status='pending';delete x.resolution;delete x.explanation
  if(!w.deferredConflicts.includes(x.id))w.deferredConflicts.push(x.id)
  protectedCount++
 }
 required(protectedCount===4&&!touches(target.id).length&&same(target,before.get(target.id)))
 const index=Number(target.facts.chapterIndex),ch=s.chapters[index]
 const scope=units.filter(u=>u.start<ch.end&&u.end>ch.start)
 required(scope.length>0&&scope.length<=8)
 s.artifacts=s.artifacts.filter(a=>a!==target)
 s.coverage.review=s.coverage.review!.filter(id=>!scope.some(u=>u.id===id))
 s.semanticState=createImportSemanticState(s)
 const preserved=structuredClone(s.artifacts),decisions=structuredClone(s.decisions),dropped=v.droppedConflicts
 const fixed=structuredClone(v.fixed),conflicts=structuredClone(s.conflicts)
 const reviewed=new Set<string>()
 let observed=false
 return {
  accept:(r:ImportAiRequest)=>onlyTarget(r,index,scope),
  recordSuccess(r:ImportAiRequest){
   if(r.phase==='review'){
    for(const u of r.units)reviewed.add(u.id)
    const replacement=s.artifacts.find(a=>a.id===target.id)
    if(replacement&&r.artifacts.some(a=>a.id===replacement.id&&a.text&&replacement.text.startsWith(a.text)))observed=true
   }
  },
  validate(end:ImportSession){
   required(same(end.decisions,decisions)&&same(end.wizard?.verify?.fixed,fixed)&&
    conflicts.every(x=>end.conflicts.some(y=>same(x,y)))&&
    same(new Set(end.coverage.review),new Set(units.map(u=>u.id)))&&
    end.artifacts.length===preserved.length+1&&end.artifacts.some(a=>a.id===target.id&&a.kind==='outline'&&a.facts.chapterIndex===target.facts.chapterIndex))
   const items=new Map(end.artifacts.map(a=>[a.id,a]))
   required(items.size===end.artifacts.length&&preserved.every(a=>same(items.get(a.id),a)))
   assertOutlines(end)
  },
  async run(){
   await engine.runLineParallel(s,s.epoch,'outline',units,engine.executionBudget(s,'analyze'),[])
   const replacement=s.artifacts.find(a=>a.id===target.id)
   required(replacement&&replacement.kind==='outline'&&replacement.facts.chapterIndex===String(index)&&localOutline(s,replacement))
   await engine.reviewChapterPackets(s,s.epoch,scope)
   engine.finishWizardChecks(s)
   this.validate(s)
   required(observed&&reviewed.size===scope.length&&!v.failedPackets.length&&dropped===v.droppedConflicts&&
    !w.checks?.some(t=>!t.ok&&t.key!=='consistency'))
   return {protectedCount,kept:preserved.length,reviewed:reviewed.size,observed,local:s.artifacts.filter(a=>a.kind==='outline'&&localOutline(s,a)).length,
    pending:s.conflicts.filter(x=>x.status==='pending').length}
  }
 }
}
