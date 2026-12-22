import type {ImportSemanticAiRequest,ImportSemanticEntity} from '../core/novel-import-semantics'
import type {ImportEvidence} from '../shared/novel-import'

// Only spelling of existing protocol fields is recoverable. Unknown keys
// and conflicting type fields must reach the ordinary strict schema.
export function canonicalWorldRosterRow(value:unknown){
 if(!value||typeof value!=='object'||Array.isArray(value))return value
 const row={...value as Record<string,unknown>}
 for(const field of ['parent','parallel','aliases'])if(row[field]===null)delete row[field]
 if(Array.isArray(row.settings))row.settings=row.settings.map(child=>{
  if(!child||typeof child!=='object'||Array.isArray(child))return child
  const setting={...child}
  if(!Object.hasOwn(setting,'settingType')&&Object.hasOwn(setting,'type')){
   setting.settingType=setting.type
   delete setting.type
  }
  if(typeof setting.settingType==='string'&&/^[a-z_]+$/i.test(setting.settingType.trim()))setting.settingType=setting.settingType.trim().toUpperCase()
  return setting
 })
 return row
}

// Preserve every UTF-16 offset. No elisions, paraphrases, joining of units,
// or deletion of punctuation. A hit returns a slice of the granted source.
const glyphs=new Map(Object.entries({'“':'"','”':'"','＂':'"','‘':"'",'’':"'",'＇':"'",'：':':','，':',','！':'!','？':'?','；':';','（':'(','）':')'}))
const fold=(s:string)=>s.replace(/[“”＂‘’＇：，！？；（）]/gu,c=>glyphs.get(c)!)
export function packetQuoteLookup(request:ImportSemanticAiRequest){
 const {units,chapters}=request
 let sources:{unit:typeof units[number];text:string}[]|undefined
 return (entry:ImportEvidence,chapter?:unknown):ImportEvidence|undefined=>{
  const quote=entry.quote.trim()
  const origin=units.find(u=>u.id===entry.unitId)
  if(!quote.isWellFormed()||!origin||[...quote].filter(c=>/[\p{L}\p{N}]/u.test(c)).length<8)return
  sources??=units.map(unit=>({unit,text:fold(unit.text)}))
  const wanted=fold(quote)
  let hit:ImportEvidence|undefined
  for(const {unit,text} of sources){
   const at=text.indexOf(wanted)
   if(at<0)continue
   if(hit||text.indexOf(wanted,at+1)>=0)return
   if(chapters?.length){
    const start=unit.start+at,end=start+wanted.length
    const spans=chapters.filter(c=>c.start<=start&&end<=c.end)
    if(spans.length!==1||chapter!==undefined&&chapters[Number(chapter)]!==spans[0])return
    // Do not move evidence from another chapter. A straddling unit
    // without an explicit chapter cannot authorize a change of unit.
    if(unit!==origin&&chapter===undefined&&(origin.start<spans[0].start||origin.end>spans[0].end))return
   }
   hit={unitId:unit.id,quote:unit.text.slice(at,at+wanted.length)}
  }
  return hit
 }
}

// An ID from another class can never be treated as a name. Catalogues in
// the same packet can repeat an entry, so deduplicate by identity first.
export function packetLinkLookup(request:ImportSemanticAiRequest){
 const ids=new Map<string,ImportSemanticEntity['kind']>()
 const names=new Map<string,string|null>()
 const units=new Set(request.units.map(u=>u.id)),context=new Set(request.artifacts.map(a=>a.id))
 const outside=new Set<string>()
 for(const entity of [...(request.entities??[]),...request.artifacts]){
  const {id,kind,name}=entity
  ids.set(id,kind)
  // A deliberately supplied ID may refer back to an earlier event.
  // A name alone cannot authorize a link into a different source packet.
  if('unitIds' in entity&&entity.unitIds?.length&&!context.has(id)&&!entity.unitIds.some(u=>units.has(u)))outside.add(id)
  const key=kind+'\0'+name
  names.set(key,names.has(key)&&names.get(key)!==id?null:id)
 }
 return (kind:ImportSemanticEntity['kind'],value:unknown):string|undefined=>{
  if(typeof value!=='string'||!value.trim())return
  if(ids.has(value))return ids.get(value)===kind?value:undefined
  const id=names.get(kind+'\0'+value)
  if(id&&(!outside.has(id)||kind!=='worldline'&&request.units.some(u=>u.text.includes(value))))return id
 }
}
