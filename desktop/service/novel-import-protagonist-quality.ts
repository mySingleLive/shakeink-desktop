import {protagonistProseStats} from './novel-import-protagonist-prose'
import type {ImportArcStage,ImportCharacterProfile,ImportRelationship} from '../core/novel-import-semantics'
import type {ImportAiRequest} from '../shared/novel-import'

const psychology=['motivations','beliefs','desires','fears'] as const
function present(facts:Record<string,string>,field:string){
 const value=facts[field]?.trim()
 return !!value&&value!=='[]'&&value!=='{}'&&value!=='null'
}

function turnKey(stage:Partial<ImportArcStage>){
 const changes=stage.changes?.filter(c=>c.before.trim()!==c.after.trim()).map(c=>c.before+'→'+c.after).join(' ')
 return (stage.description?.trim()||changes||'').replace(/[^\p{L}\p{N}]/gu,'')
}
function draftTurns(raw?:string){
 if(!raw)return []
 try{return (JSON.parse(raw) as ImportArcStage[]).map(turnKey).filter(Boolean)}catch{return []}
}

function invalidLink(request:ImportAiRequest,links:ImportRelationship[]){
 const people=request.entities?.filter(e=>e.kind==='character')??[]
 return links.some(({target,characterId})=>{
  if(!characterId)return false
  const exact=people.filter(e=>e.name===target.trim())
  // Unknown and wrong-kind links retain the semantic reference diagnostic.
  return characterId===request.entityTarget!.id||people.some(e=>e.id===characterId)&&exact.length===1&&exact[0].id!==characterId
 })
}

/** Check the assembled profile before the editor adds any supplementary
 * material. Use the drafts as a lower bound on the types of detail available. */
export function missingProtagonistDetails(request:ImportAiRequest,facts:Record<string,string>,profile:ImportCharacterProfile){
 const {segment,drafts=[]}=request.entityTarget!
 const missing:string[]=[]
 if(facts.relationships&&invalidLink(request,JSON.parse(facts.relationships)))missing.push('relationships')
 const notes=drafts.map(d=>d.facts)
 const rich=notes.filter(note=>psychology.some(key=>present(note,key))||present(note,'arcStages')).length
 const longSource=request.units.length>=10&&request.units.reduce((n,u)=>n+u.text.length,0)>=10000
 if(!longSource&&notes.length<2)return missing
 const synthesis=!segment&&(rich>=3||longSource)
 const distinct=[...new Set((facts.personality??'').split(/\r?\n/u).map(line=>line.trim()))].join('\n')
 const {letters,seen}=protagonistProseStats(distinct)
 const minimum=synthesis?(longSource?600:450):longSource?60:1
 if(letters<minimum||synthesis&&seen.size<letters/5)missing.push('personality')
 if(segment)return missing
 const available=psychology.filter(key=>notes.some(note=>present(note,key)))
 const has={
  motivations:profile.motivations.length>0,
  beliefs:Object.values(profile.beliefs).some(value=>value.trim()),
  desires:!!profile.desires.trim(),fears:!!profile.fears.trim(),
 }
 const dimensions=psychology.filter(key=>has[key]).length
 const expected=longSource?psychology:available
 if(dimensions<Math.min(3,expected.length))missing.push(...expected.filter(key=>!has[key]))
 const distinctTurns=new Set(notes.flatMap(note=>draftTurns(note.arcStages))).size
 // Repeated references to the same event do not imply separate stages.
 const trajectories=new Set(notes.map(note=>note.growthArc?.trim()).filter(Boolean)).size
 const turns=distinctTurns?Math.min(6,distinctTurns):trajectories||(longSource?1:0)
 if(turns||notes.some(note=>present(note,'growthArc'))){
  if(!facts.growthArc?.trim())missing.push('growthArc')
  if(new Set(profile.arcStages.map(turnKey).filter(Boolean)).size<turns)missing.push('arcStages')
 }
 return missing
}
