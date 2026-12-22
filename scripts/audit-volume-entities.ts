// Synthetic and full-volume acceptance only. Keys, hashes, titles, IDs and field values stay local.
import {createHash} from 'node:crypto'
import {keptWizardWorlds} from '../desktop/core/novel-import-wizard'
import {stripImportKnowledgeAnnotations,unwrapImportMarkdown,validateImportSemanticArtifact,mapImportWorldContentText} from '../desktop/core/novel-import-semantics'
import type {ImportArtifact} from '../desktop/shared/novel-import'
import type {WizardCandidate,WizardTask} from '../desktop/shared/novel-import-wizard'

type Named={id:string;name:string}
type Linked=Named&{parentId:string|null}
const characterFacts=['age','gender','occupation','personality','appearance','clothing','catchphrase','growthArc'] as const
const profileFields={
 character:['height','weight','build','faceShape','tastes','habits','dialogueStyle','sampleDialogue','desires','fears','abilities','backstory'],
 scene:['exteriorDescription','interiorDescription','backstory','entryMethod'],
 item:['appearance','acquisition'],
} as const
function texts(obj:object,names:readonly string[]){
 const data=obj as Record<string,string|undefined>
 return names.map(name=>data[name]??'')
}
export interface NativeEntities{
 actors:(Named&{bio:string;roleType:string})[]
 places:(Linked&{description:string;coordinates:string})[]
 items:(Named&{description:string})[]
 worlds:(Linked&{description:string})[]
 settings:(Linked&{worldId:string|null;type:string;content:unknown})[]
}
interface Input{
 candidates:WizardCandidate[]
 tasks:WizardTask[]
 materials:ImportArtifact[]
 version:ImportArtifact[]
 native:NativeEntities
}
const kinds=['character','scene','item','world','setting'] as const
type Kind=typeof kinds[number]
const candidateKind=(candidate:WizardCandidate)=>candidate.kind==='world-setting'?'setting':candidate.kind
const materialKind=(a:ImportArtifact)=>a.kind==='world'&&a.facts.entityType==='SETTING'?'setting':a.kind
function bag(left:string[],right:string[]){
 const counts=new Map<string,number>()
 for(const k of left)counts.set(k,(counts.get(k)??0)+1)
 let matched=0
 for(const k of right){
  const n=counts.get(k)??0
  if(n){matched++;counts.set(k,n-1)}
 }
 return {matched,missing:left.length-matched,extra:right.length-matched}
}
const duplicates=(keys:string[])=>keys.length-new Set(keys).size
const key=(value:unknown)=>createHash('sha256').update(JSON.stringify(value,(_name,v)=>v&&typeof v==='object'&&!Array.isArray(v)
 ?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)).digest('hex')
type Row={kind:Kind;id:string;base:string;parentId?:string|null;worldId?:string|null}
const row=(kind:Kind,c:Named,fields:unknown[],parentId?:string|null,worldId?:string|null):Row=>({
 kind,id:c.id,base:key([kind,c.name,...fields]),parentId,worldId
})

function nativeRows(n:NativeEntities):Row[]{
 return [
  ...n.actors.map(c=>row('character',c,[c.bio,c.roleType,...texts(c,characterFacts),...texts(c,profileFields.character)])),
  ...n.items.map(c=>row('item',c,[c.description,...texts(c,profileFields.item)])),
  ...n.places.map(c=>row('scene',c,[c.description,c.coordinates,...texts(c,profileFields.scene)],c.parentId)),
  ...n.worlds.map(c=>row('world',c,[c.description],c.parentId)),
  ...n.settings.filter(c=>c.worldId||!['STYLE','GOLD_FINGER'].includes(c.type)).map(c=>row('setting',c,[c.type,c.content],c.parentId,c.worldId)),
 ]
}
function publishedRow(a:ImportArtifact):Row|undefined{
 const f=a.facts
 const text=a.origin==='source'?a.text:stripImportKnowledgeAnnotations(unwrapImportMarkdown(a.text))
 const profile=(kind:keyof typeof profileFields)=>texts(a.schema===2?f:{},profileFields[kind])
  .map(value=>a.origin==='source'?value:stripImportKnowledgeAnnotations(value))
 if(a.kind==='character')return row('character',a,[text,f.roleType??'SUPPORTING',...texts(f,characterFacts),...profile('character')])
 if(a.kind==='item')return row('item',a,[text,...profile('item')])
 if(a.kind==='scene')return row('scene',a,[text,f.coordinates??'',...profile('scene')],f.parentId)
 if(a.kind!=='world')return
 if(f.entityType!=='SETTING')return row('world',a,[text],f.parentId)
 // The writer uses the normalized typed projection, not the setting's short summary in a.text.
 const n=validateImportSemanticArtifact(a,a.origin==='source'?'source-copy':'strict').native
 if(n?.kind!=='world'||n.entityType!=='SETTING')throw Error('unmapped setting')
 const content=a.origin==='source'?n.content:mapImportWorldContentText(n.content,stripImportKnowledgeAnnotations)
 return row('setting',a,[n.settingType,content],n.parentId,n.worldId)
}

// A database row receives a new ID. Join through visible parent paths in each dataset independently,
// so moving a place between same-named parents with different descriptions cannot pass as a match.
function links(rows:Row[]){
 const index=new Map(rows.map(r=>[r.kind+':'+r.id,r]))
 const memo=new Map<Row,string>(),visiting=new Set<Row>()
 let broken=0
 function path(r:Row):string{
  const known=memo.get(r)
  if(known)return known
  if(visiting.has(r)){broken++;return 'cycle'}
  visiting.add(r)
  function reference(kind:Kind,id?:string|null):string|null{
   if(!id)return null
   const parent=index.get(kind+':'+id)
   if(parent)return path(parent)
   broken++;return 'missing'
  }
  const value=key([r.base,reference(r.kind,r.parentId),reference('world',r.worldId)])
  visiting.delete(r);memo.set(r,value)
  return value
 }
 for(const r of rows)path(r)
 return {path,broken}
}

export function auditVolumeEntities({candidates,tasks,materials,version,native}:Input){
 const actual=nativeRows(native)
 const expected:Row[]=[]
 let unmapped=0
 for(const a of version){
  try{const r=publishedRow(a);if(r)expected.push(r)}catch{unmapped++}
 }
 const left=links(expected),right=links(actual)
 const roster=new Map(candidates.map(c=>[c.id,candidateKind(c)]))
 const jobs=tasks.filter(t=>t.kind==='entity')
 const orphanTasks=jobs.filter(t=>!t.candidateId||!roster.has(t.candidateId)).length
 const kept=new Set(keptWizardWorlds(candidates.filter(c=>c.kind==='world'||c.kind==='world-setting')).map(c=>c.id))
 const group=(kind:Kind)=>{
  const all=candidates.filter(c=>candidateKind(c)===kind)
  const selected=all.filter(c=>c.selected)
  const eligible=selected.filter(c=>kind!=='world'||kept.has(c.id))
  const inScope=jobs.filter(t=>t.candidateId&&roster.get(t.candidateId)===kind)
  const jobIds=inScope.map(t=>t.candidateId!)
  const done=inScope.filter(t=>t.state==='done').map(t=>t.candidateId!)
  const pre=materials.filter(a=>materialKind(a)===kind).map(a=>a.id)
  const saved=version.filter(a=>materialKind(a)===kind).map(a=>a.id)
  const wanted=expected.filter(r=>r.kind===kind),found=actual.filter(r=>r.kind===kind)
  const fields=bag(wanted.map(r=>r.base),found.map(r=>r.base))
  const full=bag(wanted.map(left.path),found.map(right.path))
  const before=materials.filter(a=>materialKind(a)===kind)
  const after=version.filter(a=>materialKind(a)===kind)
  const materialKey=(a:ImportArtifact)=>key([a.id,a.name,a.text,a.facts])
  return {
   candidates:all.length,selected:selected.length,notSelected:all.length-selected.length,eligible:eligible.length,
   deferred:all.filter(c=>!c.selected&&c.sceneIdentityState==='unresolved').length,
   tasks:inScope.length,done:done.length,skipped:inScope.filter(t=>t.state==='skipped').length,
   failed:inScope.filter(t=>t.state==='failed').length,unfinished:inScope.filter(t=>!['done','skipped','failed'].includes(t.state)).length,
   pre:pre.length,version:saved.length,native:found.length,
   duplicateCandidates:duplicates(all.map(c=>c.id)),duplicateTasks:duplicates(jobIds),duplicatePre:duplicates(pre),duplicateVersion:duplicates(saved),
   selectedToTasks:bag(eligible.map(c=>c.id),jobIds),tasksToDone:bag(jobIds,done),doneToPre:bag(done,pre),preToVersion:bag(pre,saved),
   changedAtSave:bag(pre,saved).matched-bag(before.map(materialKey),after.map(materialKey)).matched,
   matched:full.matched,fieldMissing:fields.missing,fieldExtra:fields.extra,ownershipMismatch:fields.matched-full.matched,
   missing:full.missing,extra:full.extra,
  }
 }
 const groups=Object.fromEntries(kinds.map(k=>[k,group(k)])) as Record<Kind,ReturnType<typeof group>>
 const values=Object.values(groups)
 const nativeExact=!unmapped&&!left.broken&&!right.broken&&values.every(g=>!g.missing&&!g.extra&&!g.duplicateVersion)
 const funnelExact=!orphanTasks&&values.every(g=>!g.duplicateCandidates&&!g.duplicateTasks&&!g.duplicatePre&&!g.duplicateVersion&&
  [g.selectedToTasks,g.tasksToDone,g.doneToPre,g.preToVersion].every(diff=>!diff.missing&&!diff.extra))
 return {nativeExact,funnelExact,orphanTasks,unmapped,brokenVersionLinks:left.broken,brokenNativeLinks:right.broken,groups}
}
