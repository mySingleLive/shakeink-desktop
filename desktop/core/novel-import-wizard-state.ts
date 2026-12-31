import type {WorldTimelineState} from './novel-import-wizard-timeline'
import {ERA_EPOCH} from './novel-import-wizard-timeline'
import {civilDays} from '../../src/lib/planning/era-calendar'
import {z} from 'zod'
import {sceneIdentityLedgerSchema,sceneCleanupStateSchema,type SceneIdentityLedger,type SceneCleanupState} from '../shared/novel-import-scene-identity'
import {assertSceneIdentityLedger} from './novel-import-scene-identity'
import {IMPORT_AUTO_RETRIES,WIZARD_STEPS,WIZARD_SETTING_STEPS,type WizardStep,type WizardCandidate,type WizardTropeKind} from '../shared/novel-import-wizard'
import {wizardSkippedSteps,type WizardSelection} from './novel-import-wizard'

import {WIZARD_IMAGE_KINDS,WIZARD_IMAGE_OWNER,WIZARD_LIMITS,WORLD_ROSTER_SETTINGS_LIMIT,type WizardImageKind,type WizardStepState,type WizardTaskState,type WizardTask} from '../shared/novel-import-wizard'
export {WIZARD_IMAGE_KINDS,WIZARD_IMAGE_OWNER,WIZARD_LIMITS,type WizardImageKind,type WizardStepState,type WizardTaskState,type WizardTask}
export interface WizardImageGrant {hash:string;model:{id:string;name:string;authRevision:number}}
/** Previous drafts authorised only the original visual fields. Scope is bound to the confirmed roster. */
export interface WizardDeferredImages {allowContext?:true;images:WizardImageKind[];model:{id:string;name:string;authRevision:number}}
export interface WizardCheck {key:string;ok:boolean;detail:string}
export interface WizardVerifyState {failedPackets:{unitIds:string[];error:string;attempts:number}[];repairs:{conflictId:string;attempts:number}[];fixed:{label:string;field:string}[];droppedConflicts:number;outlineAttempts:number;repairable?:boolean}
export interface ImportWizardState {
 version:1;step:WizardStep;stepState:Partial<Record<WizardStep,WizardStepState>>;stepError?:string
 tropeKinds?:WizardTropeKind[]
 sceneIdentityVersion?:1;sceneIdentity?:SceneIdentityLedger
 /** Scene list cleanup: pre/post ledger hashes, exclusions with evidence, and excluded places the author re-ticked. */
 sceneCleanup?:SceneCleanupState
 structure?:{start:number;end:number;title:string;volume?:string}[];structureHash?:string
 structureDecision?:unknown
 chapterSelection?:number[];grantedChapters?:number[];materializedVolumes?:{start:number;volume?:string}[]
 selectionHash?:string
 candidates:Partial<Record<'character'|'scene'|'item'|'world',WizardCandidate[]>>
 images:Record<WizardImageKind,boolean>
 imageGrants:Partial<Record<'character'|'scene'|'item',WizardImageGrant>>
 /** docs/617: sessions with this flag do not generate images while importing; the chosen kinds and the model the
  * author allowed are queued in the saved work and made in the background. */
 imageQueueVersion?:1
 deferredImages?:Partial<Record<'character'|'scene'|'item',WizardDeferredImages>>
 tasks:WizardTask[]
 skipped:{taskId:string;label:string}[]
 dropped:{kind:'touch'|'materialRef'|'missingTarget'|'relationship'|'parent'|'settings'|'lines'|'lineGap'|'verify'|'roster';label:string;reason:string;rosterKind?:'character'|'scene'|'item'|'world';invalid?:number;unlocatable?:number;unfinishedUnits?:number}[]
 /** docs/539: step-21 review packets that exhausted their attempts, conflict repair attempts, automatic fixes. */
 verify?:WizardVerifyState
 deferredConflicts:string[]
 checks?:WizardCheck[]
 /** Where "作品与目录" returns after a revise that only changed name or folder. */
 returnStep?:WizardStep;returnState?:WizardStepState;returnPhase?:'paused'|'select'|'running'|'conflicts'
 /** Step 20 batch proposals and the planned planning links (written at publish). */
 /** docs/517 3R3-3: shape repairs kept per line step until the step is adopted. */
 /** docs/570: written when step 17 has placed every inferred event on the one worldline. */
 /** docs/570 4R: chapters without an event were asked once more in this step 17. */
 worldGapsAsked?:true
 /** Filtered unit IDs (timeline uses event IDs). Never credit these as validated work. */
 lineFiltered?:Partial<Record<'worldline'|'gaps'|'narrative'|'timeline',string[]>>
 /** docs/587: written when step 17 has grouped and graded the placed events; `parents` are the made parent ids. */
 worldGrouped?:{groups:number;parents:string[];graded:number;dropped:number}
 worldTimeline?:WorldTimelineState
 lineRepairs?:Partial<Record<'worldline'|'narrative'|'outline',{droppedEvidence:number;droppedLinks:number;droppedEntries?:number;droppedGrades?:number}>>
 touchStash?:{foreshadowKey:string;title:string;content:string;order?:number;touch:{kind:'PLANT'|'MENTION'|'PAYOFF';chapterIndex:number;summary:string;quote:string;eventId?:string;narrativeId?:string}}[]
 foreshadowRefs?:{target:'event'|'telling';targetId:string;foreshadowId:string;role:'plant'|'mention'|'payoff';note:string}[]
 /** Per-batch roster results kept until the recognition step finishes. */
 rosterStash?:Partial<Record<'character'|'scene'|'item'|'world',{unitId?:string;name:string;aliases:string[];roleType?:'PROTAGONIST'|'SUPPORTING'|'ANTAGONIST';parent?:string;itemType?:string;important?:boolean;category?:'item'|'character'|'place'|'organization'|'concept'|'other';parallel?:boolean;settings?:{settingType:'LEVEL_SYSTEM'|'POWER_SYSTEM'|'CONCEPT'|'MAP'|'FACTION'|'SOCIETY'|'CULTURE'|'GEOGRAPHY'|'WORLD_HISTORY';name:string}[]}[]>>
}
export function emptyWizardState():ImportWizardState{return {version:1,sceneIdentityVersion:1,step:'files',stepState:{entry:'done',files:'waiting'},candidates:{},images:{avatar:false,portrait:false,exterior:false,interior:false,icon:false},imageGrants:{},imageQueueVersion:1,tasks:[],skipped:[],dropped:[],deferredConflicts:[]}}
export function recordWizardRosterDropped(w:ImportWizardState,kind:'character'|'scene'|'item'|'world',counts:{droppedInvalid?:number;droppedUnlocatable?:number}={},unfinishedUnits?:number){
 const previous=w.dropped.find(d=>d.kind==='roster'&&d.rosterKind===kind),invalid=(previous?.invalid??0)+(counts.droppedInvalid??0),unlocatable=(previous?.unlocatable??0)+(counts.droppedUnlocatable??0),unfinished=unfinishedUnits??previous?.unfinishedUnits
 if(!previous&&!invalid&&!unlocatable&&unfinished===undefined)return
 const reasons=[invalid?`${invalid} 项结构无效`:'',unlocatable?`${unlocatable} 项无法在原文定位`:'',unfinished!==undefined?`${unfinished} 个正文片段未完成识别`:''].filter(Boolean),label={character:'角色识别',scene:'场景识别',item:'物品识别',world:'世界观识别'}[kind]
 w.dropped=[...w.dropped.filter(d=>d!==previous),{kind:'roster',rosterKind:kind,label,reason:'已跳过：'+reasons.join('、'),invalid,unlocatable,...(unfinished!==undefined?{unfinishedUnits:unfinished}:{})}]
}

const text=(max:number)=>z.string().max(max).refine(v=>v.isWellFormed(),'字符无效')
const candidateId=z.string().regex(/^[a-z]{1,2}-[0-9a-f]{16}$/u)
const taskId=z.string().regex(/^[a-z0-9-]{1,80}$/u)
const index=z.number().int().nonnegative()
const sorted=(values:number[])=>values.every((v,i)=>i===0||v>values[i-1])
const settingType=z.enum(['LEVEL_SYSTEM','POWER_SYSTEM','CONCEPT','MAP','FACTION','SOCIETY','CULTURE','GEOGRAPHY','WORLD_HISTORY'])
const candidate=z.object({id:candidateId,kind:z.enum(['character','scene','item','world','world-setting']),name:text(300).min(1),aliases:z.array(text(300)).max(50),roleType:z.enum(['PROTAGONIST','SUPPORTING','ANTAGONIST']).optional(),parentId:candidateId.optional(),settingType:settingType.optional(),itemType:text(100).optional(),important:z.boolean().optional(),chapterCount:index,sources:z.array(z.enum(['source','body'])).min(1).max(2),sourceArtifactIds:z.array(text(200)).max(200),selected:z.boolean(),evidenceUnitIds:z.array(text(200)).max(50000).optional(),sceneIdentityState:z.enum(['concrete','source-scoped','unresolved']).optional(),sceneExcluded:z.literal(true).optional(),sceneHint:text(60).min(1).optional()}).strict().refine(c=>(c.sceneIdentityState===undefined&&c.sceneExcluded===undefined&&c.sceneHint===undefined||c.kind==='scene')&&((c.evidenceUnitIds?.length??0)<=200||c.kind==='scene'&&c.sceneIdentityState!==undefined))
const stepState=z.enum(['pending','running','waiting','done','skipped','failed'])
const task=z.object({id:taskId,kind:z.enum(['entity','image','settings']),candidateId:candidateId.optional(),imageKind:z.enum(WIZARD_IMAGE_KINDS).optional(),settingsKind:z.enum(['theme','style','goldenFinger','trope','thrill','tear']).optional(),dependsOn:taskId.optional(),state:z.enum(['waiting','running','done','failed','paused','skipped']),attempts:index.max(1000),autoRetries:index.max(IMPORT_AUTO_RETRIES).optional(),retryAt:z.number().int().nonnegative().optional(),batchId:index.min(1).optional(),error:text(400).optional(),resultSha256:z.string().regex(/^[0-9a-f]{64}$/u).optional(),image:z.object({mime:z.enum(['image/png','image/jpeg','image/webp']),bytes:index.max(WIZARD_LIMITS.imageBytes),prompt:text(8000)}).strict().optional()}).strict()
const record=z.object({taskId,label:text(400)}).strict()
const filteredIds=z.array(text(200).min(1)).max(1_000_000).optional()
const lineRepair=z.object({droppedEvidence:z.number().int().nonnegative().max(1_000_000),droppedLinks:z.number().int().nonnegative().max(1_000_000),droppedGrades:z.number().int().nonnegative().max(1_000_000).optional()}).strict()
const dropped=z.object({kind:z.enum(['touch','materialRef','missingTarget','relationship','parent','settings','lines','lineGap','verify','roster']),label:text(400),reason:text(400),rosterKind:z.enum(['character','scene','item','world']).optional(),invalid:index.max(1_000_000).optional(),unlocatable:index.max(1_000_000).optional(),unfinishedUnits:index.max(1_000_000).optional()}).strict().refine(d=>d.kind==='roster'?!!d.rosterKind:!d.rosterKind&&d.invalid===undefined&&d.unlocatable===undefined&&d.unfinishedUnits===undefined)
const structureItem=z.object({start:index,end:index,title:text(300).min(1),volume:text(300).optional()}).strict()
export const importWizardStateSchema=z.object({
 version:z.literal(1),step:z.enum(WIZARD_STEPS),stepState:z.partialRecord(z.enum(WIZARD_STEPS),stepState),stepError:text(400).optional(),
 tropeKinds:z.array(z.enum(['thrill','tear'])).min(1).max(2).refine(kinds=>new Set(kinds).size===kinds.length).optional(),
 sceneIdentityVersion:z.literal(1).optional(),sceneIdentity:sceneIdentityLedgerSchema.optional(),sceneCleanup:sceneCleanupStateSchema.optional(),
 structure:z.array(structureItem).max(20000).optional(),structureHash:z.string().regex(/^[0-9a-f]{64}$/u).optional(),structureDecision:z.unknown().optional(),
 chapterSelection:z.array(index).max(20000).refine(sorted,'章节选择必须升序').optional(),grantedChapters:z.array(index).max(20000).refine(sorted,'授权章节必须升序').optional(),
 materializedVolumes:z.array(z.object({start:index,volume:text(300).optional()}).strict()).max(20000).optional(),
 selectionHash:z.string().regex(/^[0-9a-f]{64}$/u).optional(),
 candidates:z.object({character:z.array(candidate).max(WIZARD_LIMITS.candidates).optional(),scene:z.array(candidate).max(WIZARD_LIMITS.candidates).optional(),item:z.array(candidate).max(WIZARD_LIMITS.candidates).optional(),world:z.array(candidate).max(WIZARD_LIMITS.candidates).optional()}).strict(),
 images:z.object(Object.fromEntries(WIZARD_IMAGE_KINDS.map(k=>[k,z.boolean()])) as Record<WizardImageKind,z.ZodBoolean>).strict(),
 imageGrants:z.object(Object.fromEntries((['character','scene','item'] as const).map(k=>[k,z.object({hash:z.string().regex(/^[0-9a-f]{64}$/u),model:z.object({id:text(200).min(1),name:text(300),authRevision:index}).strict()}).strict().optional()]))).strict(),
 imageQueueVersion:z.literal(1).optional(),
 deferredImages:z.object(Object.fromEntries((['character','scene','item'] as const).map(k=>[k,z.object({allowContext:z.literal(true).optional(),images:z.array(z.enum(WIZARD_IMAGE_KINDS)).min(1).max(2).refine(v=>new Set(v).size===v.length&&v.every(i=>WIZARD_IMAGE_OWNER[i]===k),'图片种类与清单不一致'),model:z.object({id:text(200).min(1),name:text(300),authRevision:index}).strict()}).strict().optional()]))).strict().optional(),
 tasks:z.array(task).max(WIZARD_LIMITS.tasks),skipped:z.array(record).max(WIZARD_LIMITS.records),dropped:z.array(dropped).max(WIZARD_LIMITS.records),
 deferredConflicts:z.array(text(200)).max(WIZARD_LIMITS.records),
 checks:z.array(z.object({key:text(80),ok:z.boolean(),detail:text(400)}).strict()).max(20).optional(),
 verify:z.object({failedPackets:z.array(z.object({unitIds:z.array(text(200)).min(1).max(5000),error:text(400),attempts:index.max(1_000_000)}).strict()).max(5000),repairs:z.array(z.object({conflictId:text(200),attempts:index.max(1_000_000)}).strict()).max(WIZARD_LIMITS.records),fixed:z.array(z.object({label:text(400),field:text(200)}).strict()).max(WIZARD_LIMITS.records),droppedConflicts:index.max(1_000_000),outlineAttempts:index.max(1_000_000),repairable:z.boolean().optional()}).strict().optional(),
 returnStep:z.enum(WIZARD_STEPS).optional(),returnState:stepState.optional(),returnPhase:z.enum(['paused','select','running','conflicts']).optional(),
 worldGapsAsked:z.literal(true).optional(),
 lineFiltered:z.object({worldline:filteredIds,gaps:filteredIds,narrative:filteredIds,timeline:filteredIds}).strict().optional(),
 worldGrouped:z.object({groups:index.max(1_000_000),parents:z.array(text(200).min(1)).max(5000),graded:index.max(1_000_000),dropped:index.max(1_000_000)}).strict().optional(),
 // docs/579 #5: a docs/570 gregorian timeline is upgraded on read (see upgradeLegacyWorldTimeline).
 worldTimeline:z.preprocess(upgradeLegacyWorldTimeline,z.union([z.object({version:z.literal(1),calendar:z.literal('fixed'),epoch:text(40).min(1),events:z.number().int().nonnegative().max(1_000_000)}).strict(),z.object({version:z.literal(1),calendar:z.literal('gregorian'),epoch:text(40).min(1),events:z.number().int().nonnegative().max(1_000_000),eras:z.array(z.object({name:text(40),start:z.number().finite()}).strict()).min(1).max(20).refine(l=>l.every((e,i)=>i===0||e.start>l[i-1].start),'纪元起点必须严格递增'),precisions:z.record(text(200).min(1),z.enum(['day','month','year','era'])).refine(r=>Object.keys(r).length<=5000,'精度记录过多')}).strict()]).optional()),
 lineRepairs:z.object({worldline:lineRepair.optional(),narrative:lineRepair.optional(),outline:lineRepair.extend({droppedEntries:z.number().int().nonnegative().max(1_000_000).optional()}).strict().optional()}).strict().optional(),
 touchStash:z.array(z.object({foreshadowKey:text(300).min(1),title:text(300).min(1),content:text(4000),order:index.optional(),touch:z.object({kind:z.enum(['PLANT','MENTION','PAYOFF']),chapterIndex:index,summary:text(200),quote:text(200).min(1),eventId:text(200).optional(),narrativeId:text(200).optional()}).strict()}).strict()).max(50000).optional(),
 foreshadowRefs:z.array(z.object({target:z.enum(['event','telling']),targetId:text(200).min(1),foreshadowId:text(200).min(1),role:z.enum(['plant','mention','payoff']),note:text(500).min(1)}).strict()).max(50000).optional(),
 rosterStash:z.partialRecord(z.enum(['character','scene','item','world']),z.array(z.object({unitId:text(200).optional(),name:text(300).min(1),aliases:z.array(text(300)).max(50),roleType:z.enum(['PROTAGONIST','SUPPORTING','ANTAGONIST']).optional(),parent:text(300).optional(),itemType:text(100).optional(),important:z.boolean().optional(),category:z.enum(['item','character','place','organization','concept','other']).optional(),parallel:z.boolean().optional(),settings:z.array(z.object({settingType,name:text(300).min(1)}).strict()).max(WORLD_ROSTER_SETTINGS_LIMIT).optional()}).strict()).max(50000)).optional(),
}).strict()

/** docs/579 #5: a docs/570 gregorian timeline (no eras) counts hours from its own ISO epoch date. It becomes one unnamed
 * era starting on that date, so a session that already began saving still publishes the same dates. Other shapes pass. */
export function upgradeLegacyWorldTimeline(v:unknown):unknown{
 if(!v||typeof v!=='object'||(v as {calendar?:unknown}).calendar!=='gregorian'||'eras' in v)return v
 const old=v as {version:1;epoch?:unknown;events?:unknown},m=typeof old.epoch==='string'?/^(\d{4})-(\d{2})-(\d{2})/u.exec(old.epoch):null
 if(!m)return undefined
 // Hour 0 of the old timeline is the epoch date, so the single era starts that many days before it.
 const start=civilDays(Number(m[1]),Number(m[2]),Number(m[3]))*24
 return {version:1,calendar:'gregorian',epoch:ERA_EPOCH,events:old.events,eras:[{name:'',start:-start}],precisions:{}}
}
export class ImportWizardStateError extends Error {constructor(message='导入向导状态无效，请保留原草稿'){super(message)}}
/** Step 16 used to own every setting. Restore progress by task id, even if the
 * author paused midway or returned to the work name screen. */
function upgradeSettingSteps(w:ImportWizardState,selection:Partial<WizardSelection>,publicationStarted:boolean){
 if(!w.stepState['import-world']||w.stepState['import-theme']!==undefined)return
 const skipped=wizardSkippedSteps({selected:selection.selected??[],targets:selection.targets??[],infer:!!selection.infer,textModel:true})
 const trope=w.tasks.find(t=>t.kind==='settings'&&t.settingsKind==='trope')
 if(trope){
  const oldId=trope.id
  trope.id='g-thrill';trope.settingsKind='thrill'
  w.tasks.push(trope.state==='done'||trope.state==='skipped'?{...trope,id:'g-tear',settingsKind:'tear'}:{id:'g-tear',kind:'settings',settingsKind:'tear',attempts:0,state:'waiting'})
  const record=w.skipped.find(r=>r.taskId===oldId)
  // The publication receipt hashes the original skipped records. Once a save
  // has started, migrate only the progress used by the wizard.
  if(record&&!publicationStarted){
   record.taskId=trope.id;record.label='爽点'
   if(w.skipped.length<WIZARD_LIMITS.records)w.skipped.push({taskId:'g-tear',label:'泪点'})
   else record.label='爽点、泪点'
  }
 }
 const passed=w.stepState['import-world']==='done'||w.stepState['import-world']==='skipped'
 let next:WizardStep|undefined
 for(const step of WIZARD_STEPS){
  const kind=WIZARD_SETTING_STEPS[step]
  if(!kind)continue
  const task=w.tasks.find(t=>t.settingsKind===kind)
  const state=task?.state==='done'||task?.state==='skipped'?task.state:!task&&(passed||skipped.has(step))?'skipped':'pending'
  w.stepState[step]=state
  if(state==='pending')next??=step
 }
 const noWorld=w.stepState['detect-world']==='skipped'||!(w.candidates.world??[]).some(c=>c.selected)&&w.stepState['detect-world']==='done'
 if(noWorld)w.stepState['import-world']='skipped'
 if(!next||!(w.step==='import-world'||w.returnStep==='import-world'))return
 const activeWorld=w.tasks.some(t=>t.kind==='entity'&&w.candidates.world?.some(c=>c.id===t.candidateId)&&t.state!=='done'&&t.state!=='skipped')
 if(activeWorld||!noWorld&&w.stepState['import-world']!=='waiting')return
 if(!noWorld)w.stepState['import-world']='done'
 const state=w.tasks.some(t=>t.settingsKind===WIZARD_SETTING_STEPS[next]&&t.state==='failed')?'waiting':'running'
 if(w.returnStep==='import-world'){w.returnStep=next;w.returnState=state}else w.step=next
 w.stepState[next]=state
}
/** Journal guard: wizard state exists only on wizard sessions and is internally consistent. */
export function validateImportWizardState(s:{wizardVersion?:unknown;wizard?:unknown;publication?:unknown}){
 if(s.wizardVersion===undefined){if(s.wizard!==undefined)throw new ImportWizardStateError();return}
 if(s.wizardVersion!==1)throw new ImportWizardStateError()
 // docs/579 #5: the journal object itself is upgraded, so resume and publish read the new shape.
 if(s.wizard&&typeof s.wizard==='object'&&'worldTimeline' in s.wizard){const w=s.wizard as {worldTimeline?:unknown},up=upgradeLegacyWorldTimeline(w.worldTimeline);if(up===undefined)delete w.worldTimeline;else w.worldTimeline=up}
 const parsed=importWizardStateSchema.safeParse(s.wizard)
 // Debug runs name the failing field paths only, never values.
 if(!parsed.success){if(process.env.SHAKEINK_IMPORT_DEBUG==='1')console.error('wizard state issues',parsed.error.issues.slice(0,5).map(i=>i.path.map(p=>typeof p==='number'?'#':String(p)).join('.')+':'+i.code));throw new ImportWizardStateError()}
 const w=parsed.data
 upgradeSettingSteps(w,s as Partial<WizardSelection>,!!s.publication)
 // The stable id also makes duplicate setting kinds fail the unique-id check below.
 if(w.tasks.length>WIZARD_LIMITS.tasks)throw new ImportWizardStateError()
 for(const t of w.tasks){
  if(t.kind==='settings'){
   if(!t.settingsKind||t.settingsKind==='trope'||t.id!=='g-'+t.settingsKind.toLowerCase()||t.candidateId||t.dependsOn||t.imageKind||t.image)throw new ImportWizardStateError()
  }else if(t.settingsKind!==undefined)throw new ImportWizardStateError()
 }
 if(w.sceneIdentity){if(w.sceneIdentityVersion!==1)throw new ImportWizardStateError();try{assertSceneIdentityLedger(w.sceneIdentity)}catch{throw new ImportWizardStateError()}}
 if(w.sceneCleanup&&w.sceneIdentityVersion!==1)throw new ImportWizardStateError()
 if(w.sceneIdentityVersion===undefined&&Object.values(w.candidates).some(list=>list?.some(c=>c.sceneIdentityState!==undefined)))throw new ImportWizardStateError()
 if(w.sceneIdentityVersion===1&&(w.step==='detect-scene'&&w.stepState['detect-scene']==='waiting'||w.stepState['detect-scene']==='done')&&!w.sceneIdentity)throw new ImportWizardStateError()
 if(w.chapterSelection&&w.structure&&w.chapterSelection.some(i=>i>=w.structure!.length))throw new ImportWizardStateError()
 if(w.grantedChapters&&(!w.chapterSelection||w.chapterSelection.some(i=>!w.grantedChapters!.includes(i))))throw new ImportWizardStateError()
 if(w.materializedVolumes&&w.chapterSelection&&w.materializedVolumes.length!==w.chapterSelection.length)throw new ImportWizardStateError()
 const ids=new Set(w.tasks.map(t=>t.id));if(ids.size!==w.tasks.length||w.tasks.some(t=>t.dependsOn&&!ids.has(t.dependsOn)))throw new ImportWizardStateError()
 for(const list of Object.values(w.candidates)){const seen=new Set(list.map(c=>c.id));if(seen.size!==list.length)throw new ImportWizardStateError()}
 if(w.stepState['import-theme']!==undefined&&(s.wizard as ImportWizardState).stepState['import-theme']===undefined)Object.assign(s.wizard as ImportWizardState,w)
}
