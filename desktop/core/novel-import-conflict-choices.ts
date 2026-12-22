import {CHARACTER_DESCRIPTION_LIMIT} from '../../src/lib/ai/character-writing'
import {IMPORT_LABELS,type ImportArtifact,type ImportConflict,type ImportConflictDetail,type ImportConflictChoice,type ImportSession} from '../shared/novel-import'
import {evidenceChapters} from './novel-import-narrative'
import {importFieldLabel} from '../shared/novel-import-field-labels'
import {importFactFields,importAcceptedFactFields,stripImportKnowledgeAnnotations,validateImportSemanticArtifact} from './novel-import-semantics'
import {importNativeMappings} from './novel-import-semantic-state'
import {importHash,selectedImportUnits,workingImportUnits} from './novel-import'
import {projectDetailedOutlines,validateDetailedOutlines} from './novel-import-outline'

/** docs/557: wizard step-21 conflicts. Pure helpers shared by the controller (decisions) and the public view (details). */
export const WIZARD_REVIEW_TEXT=2000,WIZARD_REVIEW_FACT=1500
// A full editable character description must reach the reviewer even at
// the panel limit. The ordinary short-field budget still applies elsewhere.
export function reviewFactLimit(kind:ImportArtifact['kind'],field:string){
 return kind==='character'&&field==='personality'?CHARACTER_DESCRIPTION_LIMIT:WIZARD_REVIEW_FACT
}
/** docs/541-2: identity, ownership, ordering and link fields are never rewritten by an automatic repair. */
/** docs/570 R6: the placed worldline time and line are never changed automatically; the author may still decide. */
export const WIZARD_REVIEW_NO_AUTO_REPAIR:ReadonlySet<string>=new Set(['lineName','timeKind','timeValue','timeEnd'])
export const WIZARD_REVIEW_STRUCTURAL:ReadonlySet<string>=new Set(['entityType','settingType','worldId','parentId','chapterIndex','order','refs','people','narrator','touches','status','relationships','characterId','sceneId','itemId','eventId','lineId','tropeKind','content','aliases','roleType','reliability','attribution','temporalScope'])
const REFERENCE_FIELDS=new Set(['parentId','sceneId','characterId','itemId','worldId','eventId','lineId'])
const ENTITY_ID=/\b[a-z]{1,2}-[0-9a-f]{16}\b/gu

/** The artifact a conflict is about and which side holds the other value (R7/R9). */
export function conflictTarget(s:Pick<ImportSession,'artifacts'>,c:ImportConflict):{artifact?:ImportArtifact;other:ImportConflict['candidate']}{
 const bySource=c.source.artifactId?s.artifacts.find(a=>a.id===c.source.artifactId):undefined
 if(bySource)return {artifact:bySource,other:c.candidate}
 const byCandidate=c.candidate.artifactId?s.artifacts.find(a=>a.id===c.candidate.artifactId):undefined
 return byCandidate?{artifact:byCandidate,other:c.source}:{other:c.candidate}
}
const ownFact=(a:ImportArtifact,field:string)=>Object.hasOwn(a.facts,field)&&typeof a.facts[field]==='string'
export const fieldValue=(a:ImportArtifact,field:string)=>field==='text'?a.text:ownFact(a,field)?a.facts[field]:''
// Accept the two explicit protected paths used by reviewers. Never turn
// an arbitrary dotted path into an automatically writable field.
export function packetReviewField(a:ImportArtifact,field:string){
 if(field!=='facts.content'&&field!=='facts.attribution')return field
 const key=field.slice(6)
 return ownFact(a,key)&&WIZARD_REVIEW_STRUCTURAL.has(key)&&importFactFields(a.kind,a.schema).includes(key)?key:field
}
// Names are metadata, never writable facts or a lock on an invented field.
export const reviewDisplayValue=(a:ImportArtifact,field:string)=>field==='name'?a.name:fieldValue(a,packetReviewField(a,field))

/** Single-target packet reviews only. Keep independent peers, author decisions
 * and uncertain moves. Count redundant or contradicted proposals as unusable
 * review output without creating a new decision or a repaired fact. */
export function reviewMismatch(a:ImportArtifact,c:ImportConflict,chapters:ImportSession['chapters'],units:ReadonlyMap<string,ImportSession['units'][number]>){
 if(a.origin!=='inferred'||c.source.artifactId!==a.id||c.candidate.artifactId&&c.candidate.artifactId!==a.id)return
 const current=fieldValue(a,c.field),proposed=c.candidate.value
 if(current&&current===proposed){
  // An explicit factual objection can survive even when the reviewer
  // echoed a whole world field. Let the contextual review assess it.
  if(a.kind==='world'&&(c.field==='text'||c.field==='content')&&c.reason?.trim())return
  if(WIZARD_REVIEW_STRUCTURAL.has(c.field))return 'unchanged'
  // Before the controller replaces the source with the full current value,
  // require the reviewer to have returned it intact, with local evidence.
  const worldEcho=a.kind==='world'&&c.field==='text'&&c.candidate.artifactId===a.id&&
   !c.reason?.trim()&&c.source.text===current&&c.candidate.text===current&&current.length<=WIZARD_REVIEW_TEXT
  if(c.type==='setting-body'&&c.status==='pending'&&c.kind===a.kind&&(!c.candidate.artifactId||worldEcho)&&
   current.trim()&&c.source.value===current&&c.evidence.length&&c.evidence.every(e=>e.quote.trim()&&units.get(e.unitId)?.text.includes(e.quote))&&
   (c.field==='text'||importFactFields(a.kind,a.schema).includes(c.field)))return 'unchanged'
 }
 if(c.field!=='chapterIndex'||(a.kind!=='narrative'&&a.kind!=='outline')||!c.evidence.length)return
 const valid=(value:string)=>/^(?:0|[1-9]\d*)$/u.test(value)&&Number(value)<chapters.length
 if(!valid(current)||!valid(proposed)||!a.evidence.some(e=>evidenceChapters(e,chapters,units).includes(Number(current))))return
 if(c.evidence.every(e=>{
  const found=evidenceChapters(e,chapters,units)
  return found.length===1&&found[0]===Number(current)
 }))return 'unsupported-move'
}
const isJson=(value:string)=>{const v=value.trim();if(!/^[[{]/u.test(v))return false;try{JSON.parse(v);return true}catch{return false}}
/** The artifact with the field set to value; fails when the field is not part of the artifact's table. */
export function withField(a:ImportArtifact,field:string,value:string):ImportArtifact{
 const next=structuredClone(a)
 if(field==='text')next.text=value
 else{if(!importAcceptedFactFields(next.kind,next.schema).includes(field))throw Error('冲突字段不能映射到当前业务类型');next.facts[field]=value}
 return next
}
/** Same gates the save path runs: the artifact on its own, then the whole set when the field can affect references. */
export function assertFieldValue(s:Pick<ImportSession,'artifacts'>&Partial<Pick<ImportSession,'chapters'>>,a:ImportArtifact,field:string,value:string){
 const next=withField(a,field,value);validateImportSemanticArtifact(next,next.origin==='source'?'source-copy':'strict')
 // docs/559-1: a chapter index must name an existing chapter, as the save path and the structure fixes require.
 if(field==='chapterIndex'&&s.chapters){const n=Number(value);if(!/^(?:0|[1-9]\d*)$/u.test(value)||!Number.isSafeInteger(n)||n>=s.chapters.length)throw Error('需要填写已有章节的序号');if(a.kind==='outline'&&s.artifacts.some(x=>x.id!==a.id&&x.kind==='outline'&&x.facts.chapterIndex===value))throw Error('这一章已有细纲')}
 if(field!=='text'&&(REFERENCE_FIELDS.has(field)||WIZARD_REVIEW_STRUCTURAL.has(field)||isJson(value))){
  const artifacts=s.artifacts.map(x=>x.id===a.id?next:x);importNativeMappings(artifacts)
  // Outlines are projected onto chapters on save; run the same projection on a copy.
  if(a.kind==='outline'&&'workingProse' in s){const copy={...(s as ImportSession),artifacts,chapters:structuredClone((s as ImportSession).chapters)};projectDetailedOutlines(copy);validateDetailedOutlines(copy)}
 }
 return next
}
export function inferredValue(c:ImportConflict,other:ImportConflict['candidate']){return stripImportKnowledgeAnnotations(other.value)}
/** Which of the three decisions can be submitted for this conflict, and why not. `source` is always available. */
export function conflictChoiceOptions(s:Pick<ImportSession,'artifacts'>&Partial<Pick<ImportSession,'chapters'>>,c:ImportConflict):ImportConflictChoice[]{
 const {artifact:a,other}=conflictTarget(s,c)
 if(!a)return [{choice:'inferred',available:false,reason:'这处矛盾没有对应的已导入设定'},{choice:'source',available:true},{choice:'merge',available:false,reason:'这处矛盾没有对应的已导入设定'}]
 const current=fieldValue(a,c.field),fieldKnown=c.field==='text'||importAcceptedFactFields(a.kind,a.schema).includes(c.field)
 const inferred=((): ImportConflictChoice=>{
  const value=inferredValue(c,other)
  if(!fieldKnown)return {choice:'inferred',available:false,reason:'这个字段不能由导入修改'}
  if(!value.trim())return {choice:'inferred',available:false,reason:'正文没有给出可用的值'}
  if(value===current)return {choice:'inferred',available:false,reason:'正文给出的值与现在的设定相同'}
  if(c.field==='text'?a.text.length>WIZARD_REVIEW_TEXT:current.length>reviewFactLimit(a.kind,c.field))return {choice:'inferred',available:false,reason:'这项设定较长，复核只核对了前一部分，请选择保留或自己填写'}
  if(REFERENCE_FIELDS.has(c.field)&&value===a.id)return {choice:'inferred',available:false,reason:'正文给出的值指向这项设定自身'}
  try{assertFieldValue(s,a,c.field,value)}catch{return {choice:'inferred',available:false,reason:`正文给出的值不能作为「${importFieldLabel(c.field)}」保存`}}
  return {choice:'inferred',available:true}
 })()
 const merge:ImportConflictChoice=!fieldKnown||c.field!=='text'&&(WIZARD_REVIEW_STRUCTURAL.has(c.field)||isJson(current))?{choice:'merge',available:false,reason:'这一项有固定格式，不能直接填写'}:{choice:'merge',available:true}
 return [inferred,{choice:'source',available:true},merge]
}
/** Replace imported entity ids with their names so values read as text. */
export function readableValue(s:Pick<ImportSession,'artifacts'>,value:string){const names=new Map(s.artifacts.map(a=>[a.id,a.name]));return value.replace(ENTITY_ID,id=>names.has(id)?`「${names.get(id)}」`:id)}
/** Where a quote comes from: volume and chapter for body units, file name for source units. */
export function evidenceLocation(s:ImportSession,unitId:string):string{
 const unit=workingImportUnits(s).find(u=>u.id===unitId)
 if(unit){const k=s.chapters.findIndex(c=>c.start<=unit.start&&unit.start<c.end);const c=s.chapters[k];if(c)return [c.volume,c.title].filter(Boolean).join(' · ')}
 const source=selectedImportUnits(s).find(u=>u.id===unitId);if(source){const f=s.files.find(f=>f.id===source.fileId);if(f)return f.name}
 return '原文'
}
export function opinionBasis(s:ImportSession,a:ImportArtifact,c:ImportConflict) {
 const {factOpinion,...issue}=c
 return importHash([s.workingRevision,s.analysisGrant?.hash,a,issue])
}

/** docs/557 §3: the first pending conflict as the author sees it. */
export function conflictDetail(s:ImportSession):ImportConflictDetail|undefined{
 const pending=s.conflicts.filter(c=>c.status==='pending'),c=pending[0];if(!c)return undefined
 const {artifact:a,other}=conflictTarget(s,c),current=a?reviewDisplayValue(a,c.field):c.source.value
 const review=c.factOpinion&&a&&c.factOpinion.basis===opinionBasis(s,a,c)?c.factOpinion:undefined
 const verdict={supported:'原值有据',contradicted:'发现反证',uncertain:'证据不足'}
 const reason=review?[`复核意见（${verdict[review.verdict]}，尚未修改）${review.reason}`,c.reason].filter(Boolean).join('\n'):c.reason
 const evidence=[...new Map([...c.evidence,...review?.evidence??[]].map(e=>[e.unitId+'\0'+e.quote,e])).values()]
 return {conflictId:c.id,index:1,total:pending.length,entity:a?.name??readableValue(s,c.entity),kindLabel:IMPORT_LABELS[a?.kind??c.kind]??'',fieldLabel:importFieldLabel(c.field),...(reason?{reason}:{}),
  current:readableValue(s,current),proposed:readableValue(s,inferredValue(c,other)),mergeDefault:current,
  evidence:evidence.map(e=>({quote:e.quote,location:evidenceLocation(s,e.unitId)})),choices:conflictChoiceOptions(s,c)}
}
