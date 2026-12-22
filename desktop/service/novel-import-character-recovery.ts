import {isRelationshipLabel} from '../../src/lib/relationship-label'
import {fitProtagonistProse} from './novel-import-protagonist-prose'
import {decodeImportContainer} from './novel-import-json-container'
import type {ImportAiRequest} from '../shared/novel-import'
import {protagonistNoteLabels,readProtagonistNote} from '../core/novel-import-protagonist'
import {CHARACTER_DRAFT_FACT,fitProtagonistObservations} from '../core/novel-import-character-depth'
import {importFactFields} from '../core/novel-import-semantics'
import type {RefinementCtx} from 'zod'

/** A model reply has already been parsed as JSON. Only these character panel
 * fields are JSON inside JSON. Never infer the contents of a missing field. */
const structuredFields=['aliases','relationships','personalityTags','motivations','beliefs','bigFive','arcStages'] as const
const record=(value:unknown):value is Record<string,unknown>=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.getPrototypeOf(value)===Object.prototype
const motivation=(value:unknown)=>record(value)&&Object.keys(value).length===2&&Object.hasOwn(value,'text')&&Object.hasOwn(value,'importance')
const itemsOnly=(value:unknown):value is {items:unknown}=>record(value)&&Object.keys(value).length===1&&Object.hasOwn(value,'items')
const itemList=(value:unknown)=>Array.isArray(value)&&value.length>0&&value.every(motivation)

// Only free prose can have multiple lines. Never coerce identity, a score,
// a reference or a structural field. Each accepted element is one line,
// so splitting on LF recovers the exact sequence, including duplicates.
const proseLimits={
 tastes:2000,habits:500,abilities:2000,desires:2000,fears:2000,
 dialogueStyle:1000,sampleDialogue:1000,catchphrase:500,
 personality:2000,appearance:2000,clothing:2000,backstory:5000,growthArc:5000,
}
function recoverProse(raw:unknown,limit:number):unknown{
 if(!Array.isArray(raw)||!raw.length||raw.length>limit)return raw
 let length=raw.length-1
 for(const line of raw){
  if(typeof line!=='string'||(length+=line.length)>limit||/[\r\n\u2028\u2029]/u.test(line)||!/[\p{L}\p{N}\p{S}]/u.test(line))return raw
 }
 return raw.join('\n')
}

// In the protagonist protocol only the application has to supply mechanical
// stage IDs. Reserve all explicit IDs first, including ones in later rows.
function protagonistRows(key:'arcStages'|'relationships',rows:unknown[],encoded:string){
 const ids=new Set<string>()
 if(key==='arcStages')for(const row of rows){
  if(!record(row)||!Object.hasOwn(row,'id'))continue
  if(typeof row.id!=='string'||!row.id.trim()||ids.has(row.id.trim()))throw Error()
  ids.add(row.id.trim())
 }
 let next=1,changed=false
 const repaired=rows.map(row=>{
  if(!record(row))throw Error()
  if(key==='relationships'){
   if(typeof row.target!=='string'||!row.target.trim()||typeof row.description!=='string'||!row.description.trim())throw Error()
   if(row.characterId===null||row.characterId===''){
    const {characterId:_,...rest}=row
    changed=true
    return rest
   }
  }else if(!Object.hasOwn(row,'id')){
   while(ids.has('s'+next))next++
   changed=true
   return {...row,id:'s'+next++}
  }
  return row
 })
 return changed?JSON.stringify(repaired):encoded
}

function recoverField(key:typeof structuredFields[number],raw:unknown,protagonistCtx?:RefinementCtx):unknown{
 let value=raw
 try{
  // Preserve canonical strings byte for byte. Unwrap at most one extra
  // string layer, and only when it contains the expected container.
  let encoded:string
  if(typeof raw==='string'){
   if(!protagonistCtx&&!raw.trimStart().startsWith('"')&&key!=='motivations'&&key!=='beliefs'&&key!=='bigFive')return raw
   value=decodeImportContainer(raw)
   encoded=typeof value==='string'?value:raw
   if(typeof value==='string')value=decodeImportContainer(value)
  }else{
   if(!Array.isArray(raw)&&!record(raw))return raw
   encoded=JSON.stringify(raw,(_key,part)=>{
    // JSON.stringify would silently turn overflowed numbers into null.
    if(typeof part==='number'&&!Number.isFinite(part))throw Error()
    return part
   })
  }
  if(protagonistCtx&&(key==='arcStages'||key==='relationships')&&Array.isArray(value))return protagonistRows(key,value,encoded)
  if(key==='motivations'){
   if(itemsOnly(value)&&Array.isArray(value.items))return '['+encoded+']'
   if(motivation(value))return '[{"items":['+encoded+']}]'
   if(Array.isArray(value)&&value.length&&value.every(motivation))return '[{"items":'+encoded+'}]'
   // Keep each group, in order. Neither invent a group boundary nor merge
   // differently shaped groups, drop unrecognized keys or infer a score.
   if(Array.isArray(value)&&value.length&&value.every(itemList))return JSON.stringify(value.map(items=>({items})))
   const groups=itemsOnly(value)?[value]:value
   if(Array.isArray(groups)&&groups.every(itemsOnly)&&groups.some(g=>typeof g.items==='string')){
    const parsed=groups.map(g=>({items:typeof g.items==='string'?decodeImportContainer(g.items):g.items}))
    if(parsed.every(g=>itemList(g.items)))return JSON.stringify(parsed)
   }
  }
  if((key==='beliefs'||key==='bigFive')&&Array.isArray(value)&&value.length===1&&record(value[0]))return encoded.trim().slice(1,-1)
  const expected=key==='beliefs'||key==='bigFive'?record(value):Array.isArray(value)
  return expected?encoded:raw
 }catch{
  // Returning the original string alone would let a later JSON.parse accept
  // duplicate keys which the lossless container decoder rejected.
  protagonistCtx?.addIssue({code:'custom',path:['artifacts',0,'facts',key],message:'主角资料字段结构无效，请核对字段及重复项'})
  return raw
 }
}

const characterFacts=new Set(importFactFields('character',2))
const artifactKeys=['id','kind','name','origin','text','evidence','sourceUnitIds']

// Only move known properties if there is exactly one copy. Never overwrite
// even an apparently identical value in a competing location.
function alignProtagonistFields(item:Record<string,unknown>,facts:Record<string,unknown>){
 for(const key of Object.keys(item)){
  if(!characterFacts.has(key))continue
  if(Object.hasOwn(facts,key))return false
  facts[key]=item[key]
  delete item[key]
 }
 for(const key of artifactKeys){
  if(!Object.hasOwn(facts,key))continue
  if(Object.hasOwn(item,key))return false
  item[key]=facts[key]
  delete facts[key]
 }
 return true
}

/** Some long readings restart the notes array. Only that array is additive.
 * JSON.parse checks syntax but loses earlier members, so read each root
 * member separately and validate every nested key before combining them.
 * This is never used for profiles, truncated replies or arbitrary repairs. */
export function joinProtagonistNotes(raw:string):string{
 if(raw[0]!=='{'||raw.at(-1)!=='}')throw Error()
 JSON.parse(raw)
 let start=1,depth=0,quoted=false,groups=0,evidence:unknown[]|undefined
 const notes:{label:string;text:string}[]=[]
 const categories=new Map<string,typeof notes>()
 for(let i=1;i<raw.length;i++){
  const c=raw[i]
  if(quoted&&c==='\\'){i++;continue}
  if(c==='"'){quoted=!quoted;continue}
  if(quoted)continue
  if(depth===0&&(c===','||c==='}')){
   const member=decodeImportContainer('{'+raw.slice(start,i)+'}') as Record<string,unknown>
   const [[key,value]]=Object.entries(member)
   if(!Array.isArray(value)||!value.length)throw Error()
   if(key==='evidence'&&!evidence)evidence=value
   else if(key==='notes'){
    const lengths=new Map<string,number>()
    for(const line of value){
     if(typeof line!=='string'||!line.isWellFormed())throw Error()
     const note=readProtagonistNote(line)
     if(!note?.text.trim())throw Error()
     const {label,text}=note
     const length=(lengths.get(label)??-1)+1+text.length
     if(length>noteLimit(label))throw Error()
     lengths.set(label,length)
     const rows=categories.get(label)??[]
     rows.push(note)
     categories.set(label,rows)
     notes.push(note)
    }
    groups++
   }else throw Error()
   start=i+1
  }else if(c==='{'||c==='[')depth++
  else if(c==='}'||c===']')depth--
 }
 if(!evidence||groups<2)throw Error()
 for(const [label,rows] of categories)fitProtagonistObservations(rows,Math.min(noteLimit(label),CHARACTER_DRAFT_FACT))
 return JSON.stringify({evidence,notes})
}

const noteLimit=(key:string)=>key==='growthArc'?proseLimits.growthArc:2000

// Each category can have more than one observation in the segment.
function segmentNotes(value:Record<string,unknown>){
 if(!Object.hasOwn(value,'evidence')||!Array.isArray(value.notes))return value
 // Older clients may still emit the envelope. Carry every supplied identity
 // field through normal validation, but never mix two note representations.
 const {notes,...metadata}=value
 if(Object.keys(metadata).some(k=>k==='text'||k!=='roleType'&&!artifactKeys.includes(k)))return value
 const fields:Record<string,string>={}
 const strings=typeof notes[0]==='string'
 for(const row of notes){
  if((typeof row==='string')!==strings)return value
  const note=strings?readProtagonistNote(row):row
  if(!record(note)||Object.keys(note).length!==2||typeof note.label!=='string'||typeof note.text!=='string'||
   !note.text.trim()||!protagonistNoteLabels.some(key=>key===note.label))return value
  const key=note.label
  fields[key]=fields[key]?fields[key]+'\n'+note.text:note.text
  if(fields[key].length>noteLimit(key))return value
 }
 return fields.text&&fields.personality?{...metadata,...fields}:value
}

function recoverRelationships(raw:string,owner:string,aggregate?:ImportAiRequest){
 // Never overwrite a provider ID or infer from a nickname. The same name
 // must denote exactly one other character on the author's confirmed list.
 try{
  const links:unknown=decodeImportContainer(raw)
  if(!Array.isArray(links))return raw
  let changed=false
  for(const link of links){
   if(!record(link)||typeof link.target!=='string')continue
   // A bad optional short name should not invalidate a well-evidenced character.
   // Keep all descriptions, references and unknown fields for strict validation.
   if(link.relation===null||typeof link.relation==='string'){
    const name=link.relation?.trim()??''
    const normalized=isRelationshipLabel(name,owner,link.target)?name:''
    if(link.relation!==normalized){link.relation=normalized;changed=true}
   }
   if(!aggregate||Object.hasOwn(link,'characterId'))continue
   const matches=aggregate.entities?.filter(e=>e.kind==='character'&&e.name===link.target)
   if(matches?.length===1&&matches[0].id!==aggregate.entityTarget!.id){
    link.characterId=matches[0].id
    changed=true
   }
  }
  return changed?JSON.stringify(links):raw
 }catch{return raw}
}

/** Generation-only bridge. The original strict wire schema, target checks,
 * profile limits and evidence validation run on the complete candidate. */
export function recoverCharacterReply(value:unknown,ctx:RefinementCtx,request?:ImportAiRequest):unknown{
 const protagonist=request?.entities?.find(e=>e.id===request.entityTarget?.id&&e.kind==='character')
 // The direct form cannot override or compete with an explicit envelope.
 if(protagonist&&record(value)&&!Object.hasOwn(value,'artifacts')&&Object.hasOwn(value,'evidence'))value={artifacts:[value]}
 if(!record(value)||!Array.isArray(value.artifacts)||value.artifacts.length!==1)return value
 const raw=value.artifacts[0]
 if(!record(raw)||!protagonist&&(raw.kind!=='character'||raw.origin!=='inferred'))return value
 const item=protagonist&&request?.entityTarget?.segment&&Object.hasOwn(raw,'notes')?{...segmentNotes(raw)}:{...raw}
 const flat=protagonist&&!Object.hasOwn(item,'facts')&&Object.keys(item).some(key=>characterFacts.has(key))
 let input=flat?{}:item.facts
 if(typeof input==='string'){
  try{
   input=decodeImportContainer(input)
   if(typeof input==='string')input=decodeImportContainer(input)
  }catch{return value}
 }
 if(Array.isArray(input)&&input.length===1)input=input[0]
 if(!record(input))return value
 // The downstream string record omits this key during parsing. Diagnose it
 // before parsing so an unsupported fact can never disappear from a reply.
 if(Object.hasOwn(input,'__proto__')||protagonist&&(Object.hasOwn(item,'__proto__')||Object.hasOwn(value,'__proto__'))){
  ctx.addIssue({code:'custom',path:['artifacts',0,'facts'],message:'角色资料含未支持的字段'})
  return value
 }
 const facts={...input}
 if(protagonist){
  if(!alignProtagonistFields(item,facts)){
   ctx.addIssue({code:'custom',path:['artifacts',0,'facts'],message:'主角资料字段重复，请每项仅填写一次'})
   return value
  }
  if(!Object.hasOwn(facts,'roleType'))facts.roleType='PROTAGONIST'
 }
 for(const key of structuredFields)if(Object.hasOwn(facts,key))facts[key]=recoverField(key,facts[key],protagonist?ctx:undefined)
 for(const [key,limit] of Object.entries(proseLimits))if(Object.hasOwn(facts,key))facts[key]=recoverProse(facts[key],limit)
 if(typeof facts.relationships==='string'){
  const owner=typeof item.name==='string'?item.name:protagonist?.name??''
  facts.relationships=recoverRelationships(facts.relationships,owner,protagonist&&request?.entityTarget?.drafts?request:undefined)
 }
 if(protagonist&&request?.entityTarget?.drafts){
  if(typeof facts.personality==='string')facts.personality=fitProtagonistProse(facts.personality,request.entityTarget.drafts)
 }
 const defaults=protagonist?{id:protagonist.id,name:protagonist.name,kind:'character',origin:'inferred'}:{}
 return {...value,artifacts:[{...defaults,...item,facts}]}
}
