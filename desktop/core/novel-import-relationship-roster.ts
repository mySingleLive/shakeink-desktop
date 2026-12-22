import type {ImportArtifact,ImportSession} from '../shared/novel-import'
import type {ImportRelationship} from './novel-import-semantics'
import {filterImportRelationships,uniqueRelationshipTarget,type RelationPerson} from './novel-import-relationship-identity'
import type {importNativeMappings} from './novel-import-semantic-state'
import {explicitRelationshipLabel,isImportRelationshipLabel} from '../../src/lib/relationship-label'
import {normalizeRelationNetwork,type RelationPerson as NetworkPerson} from '../../src/lib/relationship-rules'
import {repairRelationshipEvidence} from './novel-import-relationship-evidence'
import {correctRelationshipAccounts} from './novel-import-relationship-accounts'
import {reviewRelationshipContext} from './novel-import-relationship-context'
import {repairArcEvidence} from './novel-import-arc-evidence'
import {repairOccupationEvidence} from './novel-import-occupation-evidence'

/** While an entity is in flight its peers can be pending. At confirmation and
 * publication only actual artifacts are valid targets for a foreign key. */
export function importRelationshipRoster(s:Pick<ImportSession,'wizard'|'artifacts'>,current?:ImportArtifact):RelationPerson[]{
 const selected=new Map((s.wizard?.candidates.character??[]).filter(c=>c.selected).map(c=>[c.id,c]))
 const people=new Map<string,RelationPerson>()
 if(current)for(const {id,name,aliases} of selected.values())people.set(id,{id,name,aliases})
 for(const a of current?[...s.artifacts,current]:s.artifacts){
  if(a.kind!=='character')continue
  const aliases=new Set(selected.get(a.id)?.aliases)
  if(a.facts.aliases){
   try{
    const values:unknown=JSON.parse(a.facts.aliases)
    if(Array.isArray(values))for(const value of values)if(typeof value==='string')aliases.add(value)
   }catch{/* Invalid source fields remain intact for the existing mapping checks. */}
  }
  people.set(a.id,{id:a.id,name:a.name,aliases:[...aliases]})
 }
 return [...people.values()]
}

/** Only detach missing IDs once the batch is settled. Recheck identity after
 * detachment, and preserve the original serialized field on a no-op. */
export function reconcileCharacterRelationships(s:ImportSession,a:ImportArtifact,people:readonly RelationPerson[],onDetached?:(target:string)=>void):ImportArtifact{
 if(a.kind!=='character'||a.origin==='source'||!a.facts.relationships||
  s.semanticState?.locks.some(lock=>lock.artifactId===a.id&&lock.field==='relationships'))return a
 const owner=people.find(p=>p.id===a.id)??{id:a.id,name:a.name}
 const rows=JSON.parse(a.facts.relationships) as ImportRelationship[]
 const known=onDetached&&new Set(people.map(p=>p.id))
 const detached=known?rows.map(row=>{
  if(!row.characterId||known.has(row.characterId))return row
  onDetached!(row.target)
  const {characterId:_,...rest}=row
  return rest
 }):rows
 const next=filterImportRelationships(owner,people,detached).map(row=>{
  if(isImportRelationshipLabel(row.relation?.trim()??'',a.name,row.target))return row
  const relation=explicitRelationshipLabel(a.name,row)
  return isImportRelationshipLabel(relation,a.name,row.target)?{...row,relation}:row
 })
 if(next.length===rows.length&&next.every((r,i)=>r===rows[i]))return a
 return {...a,facts:{...a.facts,relationships:JSON.stringify(next)}}
}

// Only after all character jobs settle can passive rows move to their true
// owner. Apply the changes to the tentative snapshot before hashing tasks.
export function normalizeWizardRelationships(s:ImportSession,artifacts:ImportArtifact[],people:RelationPerson[],omit:(label:string,reason:string)=>void=()=>{}){
 if(s.publication)return
 const byId=new Map(artifacts.map(a=>[a.id,a]))
 const locked=new Set(s.semanticState?.locks.filter(l=>l.field==='relationships').map(l=>l.artifactId))
 const mixed=new Set((s.wizard?.candidates.character??[]).filter(c=>c.sourceArtifactIds.length||c.sources.some(source=>source!=='body')).map(c=>c.id))
 const resolve=uniqueRelationshipTarget(people,s.wizard?.candidates.character??[])
 const network:NetworkPerson[]=people.map(person=>{
  const a=byId.get(person.id)!
  if(a.origin!=='inferred')return {...person,locked:true,rows:[]}
  if(s.chapters?.length&&!mixed.has(a.id)){
   const protectedField=(key:string)=>s.semanticState?.locks.some(l=>l.artifactId===a.id&&l.field===key)
   if(a.facts.occupation&&!protectedField('occupation'))a.facts=repairOccupationEvidence(a,s.chapters,people).facts
   if(a.facts.arcStages&&!protectedField('arcStages'))a.facts=repairArcEvidence(a,s.chapters,people).facts
  }
  if(locked.has(a.id))return {...person,locked:true,rows:[]}
  const links:ImportRelationship[]=JSON.parse(a.facts.relationships||'[]')
  return {...person,rows:links.map(({relation,...item})=>({item,name:relation??''}))}
 })
 // Keep the original rows for change detection. The normalizer can resolve
 // names for comparison, but the publisher needs an actual foreign key.
 const bound=network.map(person=>{
  if(!s.wizard||person.locked||mixed.has(person.id))return person
  const rows=person.rows.map(row=>{
   if(row.item.characterId)return row
   const target=resolve(row.item.target)
   if(!target||target.id===person.id)return row
   return {...row,item:{...row.item,characterId:target.id}}
  })
  return {...person,rows}
 })
 const chapters=s.chapters?.map(c=>c.content)??[]
 const evidence=repairRelationshipEvidence(s,byId,bound,mixed)
 const accounts=correctRelationshipAccounts(evidence,chapters,mixed)
 const reviewed=reviewRelationshipContext(accounts,byId,chapters,mixed,omit)
 const normalized=normalizeRelationNetwork(reviewed,undefined,undefined,'retain',s.wizard?bound:undefined)
 for(const person of network){
  if(person.locked)continue
  const a=byId.get(person.id)!,rows=normalized.get(a.id)!
  if(rows.length===person.rows.length&&rows.every((r,i)=>r===person.rows[i]))continue
  const relationships=rows.map(({item,name})=>({...item,...(name?{relation:name}:{})}))
  a.facts.relationships=JSON.stringify(relationships)
 }
}

// Check the exact frozen projection. The publisher never guesses a label,
// edits an approved plan or relies on a subsequent graph synchronization.
export function assertWizardRelationships(s:ImportSession,mapping:ReturnType<typeof importNativeMappings>){
 const people=importRelationshipRoster(s).filter(p=>mapping.projectable.has(p.id))
 for(const owner of people){
  const native=mapping.decoded.get(owner.id)?.native
  if(native?.kind!=='character'||!native.relationships.length)continue
  const rows=native.relationships,kept=filterImportRelationships(owner,people,rows)
  if(kept.length!==rows.length||rows.some(r=>r.characterId===owner.id))throw Error('导入人物关系不能关联角色自身，请重新核对角色资料')
  if(rows.some(r=>!isImportRelationshipLabel(r.relation??'',owner.name,r.target)))throw Error('导入人物关系名称缺失或无效，请重新核对角色资料')
 }
}
