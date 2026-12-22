import type {ImportRelationship} from './novel-import-semantics'

export type RelationPerson={id:string;name:string;aliases?:readonly string[]}

// Compare complete names only. Never rewrite the spelling selected by the author.
const identityName=(name:string)=>name.normalize('NFKC').toLowerCase().replace(/[\s·•・‧∙⋅]/gu,'')

/** Candidates which never became cards may disambiguate nothing, but still
 * veto a collision. A repeated spelling on the same card is not a collision. */
export function uniqueRelationshipTarget(people:readonly RelationPerson[],candidates:readonly RelationPerson[]){
 const actual=new Map(people.map(person=>[person.id,person]))
 const index=new Map<string,RelationPerson|null>()
 for(const person of [...people,...candidates]){
  const card=actual.get(person.id)??null
  for(const spelling of [person.name,...person.aliases??[]]){
   if(!spelling)continue
   const key=identityName(spelling)
   if(key)index.set(key,index.has(key)&&index.get(key)!==card?null:card)
  }
 }
 return (name:string)=>index.get(identityName(name))??undefined
}

/** Remove self references, leaving ordinary name binding and foreign-key checks
 * to the caller. Only a self ID with a unique, contrary target can be repaired. */
export function filterImportRelationships<T extends ImportRelationship>(owner:RelationPerson, people:readonly RelationPerson[], rows:readonly T[]):T[]{
 if(!rows.length)return []
 const ownName=identityName(owner.name)
 const targets=rows.map(row=>identityName(row.target))
 const matches=new Map(targets.map(name=>[name,new Set<string>()]))
 for(const person of [owner,...people]){
  for(const name of [person.name,...person.aliases??[]]){
   const key=identityName(name)
   if(key)matches.get(key)?.add(person.id)
  }
 }
 const kept:T[]=[]
 for(const [index,row] of rows.entries()){
  const target=targets[index],ids=matches.get(target)!
  if(row.characterId===owner.id){
   if(ids.size===1&&!ids.has(owner.id))kept.push({...row,characterId:ids.values().next().value})
   continue
  }
  // A separate known person can have exactly the same name. Shared aliases
  // alone are never enough to identify the owner or choose a different ID.
  if(target&&target===ownName&&(!row.characterId||!ids.has(row.characterId)))continue
  if(ids.size===1&&ids.has(owner.id))continue
  kept.push(row)
 }
 return kept
}
