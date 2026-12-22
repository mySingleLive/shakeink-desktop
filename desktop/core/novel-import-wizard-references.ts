import {reconcileInferredFacts} from './novel-import-inferred-facts'
import type {ImportArtifact,ImportSession} from '../shared/novel-import'
import type {LevelNode} from '../../src/components/content/setting-content'
import {WIZARD_LIMITS} from '../shared/novel-import-wizard'
import {importHash} from './novel-import'
import {assertImportSemanticLocks,importNativeMappings} from './novel-import-semantic-state'
import {validateImportSemanticArtifact,type ImportNarrativeReference} from './novel-import-semantics'
import {importRelationshipRoster,reconcileCharacterRelationships,normalizeWizardRelationships} from './novel-import-relationship-roster'

const optionalIds={characterId:'character',sceneId:'scene',itemId:'item'} as const
const parentKinds=new Set(['world','scene','worldline'])
const isSetting=(a:ImportArtifact)=>a.kind==='world'&&a.facts.entityType==='SETTING'

/** Build a disposable projection to find which copied sources are *actually*
 * writable. Keep source documents intact, including links to inferred nodes.
 * The detached projection never reaches the session or publication. */
function detached(a:ImportArtifact):ImportArtifact{
 if(a.origin==='source')return a
 validateImportSemanticArtifact(a)
 const facts={...a.facts}
 for(const field of Object.keys(optionalIds))delete facts[field]
 if(parentKinds.has(a.kind))delete facts.parentId
 if(a.kind==='character')delete facts.relationships
 if(a.kind==='worldline')facts.people='[]'
 if(a.kind==='narrative'){delete facts.narrator;facts.refs='[]'}
 return {...a,facts}
}

/** Parent edges form a functional graph. Walk each edge just once, including
 * self-references and cycles spanning source and generated nodes. */
function cycleMembers(parents:Map<string,string>){
 const seen=new Set<string>(),cycles=new Set<string>()
 for(const id of parents.keys()){
  const path=new Set<string>()
  let node:string|undefined=id
  while(node&&!seen.has(node)){seen.add(node);path.add(node);node=parents.get(node)}
  while(node&&path.has(node)&&!cycles.has(node)){cycles.add(node);node=parents.get(node)}
 }
 return cycles
}

/** Called only after a batch has settled. Validate the prospective result
 * before updating any artifact, task, or receipt. Never relink by guessing. */
export function reconcileWizardReferences(s:ImportSession){
 if(s.publication)return
 const w=s.wizard!
 const all=new Map(s.artifacts.map(a=>[a.id,a]))
 if(all.size!==s.artifacts.length)throw Error('导入实体标识重复，身份不唯一')
 const done=new Set(w.tasks.filter(t=>t.kind==='entity'&&t.state==='done').map(t=>t.candidateId))
 for(const c of w.candidates.character??[]){
  if(!c.selected||!done.has(c.id))continue
  const a=all.get(c.id)
  if(a?.kind!=='character'||a.name!==c.name)throw Error('已完成角色资料缺失或身份不唯一，请重试角色导入')
 }
 const notes:typeof w.dropped=[]
 const note=(kind:'parent'|'relationship'|'verify',label:string,reason:string)=>{
  notes.push({kind,label:label.slice(0,400).toWellFormed(),reason})
 }
 // World ownership is required. A SETTING cannot be promoted to an independent
 // world. A MAP's optional parent, in contrast, may be removed.
 const candidates=new Map((w.candidates.world??[]).map(c=>[c.id,c]))
 const base=s.artifacts.filter(a=>a.origin==='source'||!isSetting(a)).map(detached)
 const owners=importNativeMappings(base).projectable
 const removed=new Set<string>(),settings:ImportArtifact[]=[]
 for(const a of s.artifacts){
  if(a.origin==='source'||!isSetting(a))continue
  const c=candidates.get(a.id),owner=all.get(a.facts.worldId)
  if(!owner||!owners.has(owner.id)||owner.kind!=='world'||owner.facts.entityType!=='WORLD'||
    c&&(c.kind!=='world-setting'||c.parentId!==owner.id||c.settingType!==a.facts.settingType)){
   removed.add(a.id)
   note('verify',a.name,'归属世界缺失或与已确认清单不符，未保存此设定')
  }else settings.push(detached(a))
 }
 const targets=settings.length?importNativeMappings([...base,...settings]).projectable:owners
 const known=(id:string,kind:string)=>targets.has(id)&&all.get(id)?.kind===kind
 const people=importRelationshipRoster(s).filter(p=>known(p.id,'character'))
 const names=new Map<string,number>()
 for(const a of s.artifacts)if(a.kind==='character'&&targets.has(a.id))names.set(a.name,(names.get(a.name)??0)+1)
 const character=(key:string)=>all.has(key)?known(key,'character'):names.get(key)===1
 const parents=new Map<string,string>()
 for(const a of s.artifacts){
  const id=a.facts.parentId
  if(!id||!targets.has(a.id)||!parentKinds.has(a.kind)||!known(id,a.kind))continue
  if(a.kind==='world'){
   const p=all.get(id)!.facts
   if(isSetting(a)?p.entityType!=='SETTING'||p.settingType!=='MAP'||p.worldId!==a.facts.worldId:p.entityType!=='WORLD')continue
  }
  parents.set(a.id,id)
 }
 const cycles=cycleMembers(parents)
 const next=s.artifacts.filter(a=>!removed.has(a.id)).map(a=>{
  if(a.origin==='source')return a
  const f={...a.facts}
  if(f.parentId&&parentKinds.has(a.kind)&&(!parents.has(a.id)||cycles.has(a.id))){
   delete f.parentId
   note('parent',a.name,cycles.has(a.id)?'上级关系形成循环，已解除关联':'上级未导入或类型不符，作为顶层导入')
  }
  const invalid=Object.entries(optionalIds).filter(([field,kind])=>f[field]!==undefined&&!known(f[field],kind))
  for(const [field] of invalid)delete f[field]
  if(invalid.length)note('relationship',a.name,'已移除失效的'+invalid.map(([,kind])=>({character:'角色',scene:'场景',item:'物品'})[kind]).join('、')+'关联，保留描述')
  if(a.kind==='character'&&f.relationships){
   f.relationships=reconcileCharacterRelationships(s,a,people,target=>{
    if(w.step==='verify')note('verify',a.name+' → '+target,'关系指向未导入的角色，已去掉关联，只保留名字')
    else note('relationship',a.name+' → '+target,'关联角色未导入，只保留名字')
   }).facts.relationships
  }
  if(a.kind==='worldline'){
   const list=JSON.parse(f.people) as string[],people=list.filter(character)
   if(people.length!==list.length){
    f.people=JSON.stringify(people)
    note('relationship',a.name,'已移除无法确认的事件角色关联')
   }
  }
  if(a.kind==='narrative'){
   const refs=JSON.parse(f.refs) as ImportNarrativeReference[],valid=refs.filter(r=>known(r.eventId,'worldline'))
   let changed=refs.length!==valid.length
   for(const r of valid)if(r.character&&!known(r.character,'character')){delete r.character;changed=true}
   if(f.narrator&&!character(f.narrator)){delete f.narrator;changed=true}
   if(changed){f.refs=JSON.stringify(valid);note('relationship',a.name,'已移除无法确认的讲述角色或事件关联')}
  }
  return {...a,facts:f}
 })
 // Review may have revised a field after the character batch. Run on the
 // prospective snapshot only, outside author decisions and frozen receipts.
 const settled=w.step==='import-char'||w.step==='verify'&&w.stepState['import-char']==='done'
 if(settled&&w.tasks.every(t=>t.state==='done'||t.state==='skipped'))normalizeWizardRelationships(s,next,people,
  (label,reason)=>note('relationship',label,reason))
 if(w.step==='verify'&&w.tasks.every(t=>t.state==='done'||t.state==='skipped'))reconcileInferredFacts(s,next,people,
  (label,reason)=>note('relationship',label,reason))
 const mapping=importNativeMappings(next)
 assertImportSemanticLocks(next,s.semanticState?.locks??[])
 const byId=new Map(next.map(a=>[a.id,a]))
 s.artifacts=next
 s.mappingWarnings=mapping.mappingWarnings
 if(removed.size){
  const orphan=(id?:string)=>id!==undefined&&removed.has(id)
  s.conflicts=s.conflicts.filter(c=>!orphan(c.source.artifactId)&&!orphan(c.candidate?.artifactId))
  const kept=new Set(s.conflicts.map(c=>c.id))
  const hashes=new Set(s.conflicts.map(c=>c.hash))
  s.decisions=s.decisions.filter(d=>hashes.has(d.hash))
  w.deferredConflicts=w.deferredConflicts.filter(id=>kept.has(id))
 }
 for(const task of w.tasks){
  const id=task.candidateId
  if(!id)continue
  if(removed.has(id)){
   task.state='skipped'
   delete task.resultSha256
   delete task.image
   delete task.error
  }else if(task.kind==='entity'&&task.state==='done'&&byId.has(id))task.resultSha256=importHash(byId.get(id))
 }
 const room=WIZARD_LIMITS.records-w.dropped.length
 if(notes.length>room&&room>0)notes[room-1]={kind:'verify',label:'其他关联',reason:`另有 ${notes.length-room+1} 条失效关联或归属已跳过`}
 w.dropped.push(...notes.slice(0,Math.max(room,0)))
}

/** The preview uses the same typed content as the editor. An unprojectable
 * source is still readable as its original text. */
export function wizardArtifactMarkdown(a:ImportArtifact):string{
 if(!isSetting(a))return a.text
 let native
 try{native=validateImportSemanticArtifact(a,a.origin==='source'?'source-copy':'strict').native}
 catch(error){if(a.origin==='source')return a.text;throw error}
 if(native?.kind!=='world'||native.entityType!=='SETTING')return a.text
 const c=native.content
 if('text' in c)return c.text
 const join=(parts:string[])=>parts.filter(Boolean).join('\n\n')
 const title=(name:string,depth=2)=>name?'#'.repeat(Math.min(depth,6))+' '+name.replace(/[\r\n]+/gu,' '):''
 if('concepts' in c)return join(c.concepts.flatMap(v=>[title(v.term),v.explanation]))
 if('factions' in c)return join(c.factions.flatMap(v=>[title(v.name),v.description,v.relations]))
 if('levels' in c){
  const levels=(nodes:LevelNode[],depth:number):string[]=>nodes.flatMap(v=>[
   title(v.name,depth),v.aliases.join('、'),v.tags.join('、'),v.condition,v.description,
   ...v.abilities.flatMap(ability=>[title(ability.name,depth+1),ability.description]),...levels(v.children,depth+1),
  ])
  return join([c.description,c.rules,...levels(c.levels,2),...c.pathways.flatMap(v=>[
   title(v.name),v.aliases.join('、'),v.tags.join('、'),v.description,...levels(v.levels,3),
  ])])
 }
 return a.text
}
