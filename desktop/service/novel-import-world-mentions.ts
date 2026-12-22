import {z} from 'zod'
import type {ImportRosterEntry} from '../core/novel-import-semantics'
import type {ImportUnit} from '../shared/novel-import'

type Child=NonNullable<ImportRosterEntry['settings']>[number]

// Only undo display decoration. Each spelling must still be a contiguous
// substring of one granted unit. Never join paragraphs or unit boundaries.
function literalWorldName(name:string,units:readonly ImportUnit[]){
 if(units.some(u=>u.text.includes(name)))return name
 const unwrapped=/^(?:“([^“”]+)”|「([^「」]+)」|《([^《》]+)》|【([^【】]+)】|『([^『』]+)』|\*\*([^*]+)\*\*)$/u.exec(name)
 const plain=unwrapped?.slice(1).find(Boolean)?.trim()??name
 // Mixed names may include significant spaces, leading zeros or dashes.
 // Only strip the wrapper, never split a longer identifier.
 if(unwrapped&&/[A-Za-z0-9]/u.test(plain)){
  if(!/^[\p{Script=Han}A-Za-z0-9]+(?:[- ·][\p{Script=Han}A-Za-z0-9]+)*$/u.test(plain)||
   !/[\p{Script=Han}A-Za-z]/u.test(plain)||Array.from(plain).length<2||plain.length>80)return
  const part=/[A-Za-z0-9_Ａ-Ｚａ-ｚ０-９·•・－-]/u
  for(const {text} of units){
   for(let at=text.indexOf(plain);at>=0;at=text.indexOf(plain,at+1)){
    if(!part.test(text[at-1]??'')&&!part.test(text[at+plain.length]??''))return plain
   }
  }
  return
 }
 if(!/^[\p{Script=Han} ·•・　]{2,80}$/u.test(plain))return
 const normalize=(s:string)=>s.replace(/[ 　]+/gu,'').replace(/[•・]/gu,'·')
 const compact=normalize(plain)
 if(compact.length<2||!/^\p{Script=Han}+(?:·\p{Script=Han}+)*$/u.test(compact))return
 const variants=new Set<string>()
 for(const {text} of units){
  if(!text.includes(compact[0]))continue
  for(let i=text.indexOf(compact[0]);i!==-1;i=text.indexOf(compact[0],i+1)){
   let end=i
   for(const c of compact){
    while(text[end]===' '||text[end]==='　')end++
    if(c==='·'?'·•・'.indexOf(text[end])<0:!text.startsWith(c,end))break
    end+=c.length
   }
   if(end-i>300)continue
   const raw=text.slice(i,end)
   if(normalize(raw)===compact)variants.add(raw)
   if(variants.size>1)return null
  }
 }
 if(variants.size===1)return [...variants][0]
}

const match=z.object({slot:z.number().int().min(0).max(31),name:z.string().trim().min(2).max(80),
 unitId:z.string().min(1).max(200),quote:z.string().min(8).max(140)}).strict()
export const mentionReply=z.object({matches:z.array(match).max(32)}).strict()
type Match=z.infer<typeof match>

// Consider only a complete contiguous spelling. A free prefix match
// could turn a longer proper name into a different entity.
const categoryPrefixes=new Map<string,Child['settingType']>([
 ['社会制度','SOCIETY'],['社会设定','SOCIETY'],['世界历史','WORLD_HISTORY'],['力量体系','POWER_SYSTEM'],
 ['等级体系','LEVEL_SYSTEM'],['概念','CONCEPT'],['势力','FACTION'],['地图','MAP'],['文化','CULTURE'],['地理','GEOGRAPHY'],
])
function proposedSpelling({name:label,settingType}:Child,units:readonly ImportUnit[]){
 // Only an explicit category heading may be removed at the start.
 // Never strip both ends, or propose a two-character fragment this way.
 const prefix=/^(\p{Script=Han}+)[：:][ 　]*/u.exec(label)
 if(prefix){
  if(categoryPrefixes.get(prefix[1])!==settingType)return
  const term=label.slice(prefix[0].length)
  if(/^\p{Script=Han}{3,64}$/u.test(term)&&units.some(u=>u.text.includes(term)))return term
  return
 }
 const plain=label.replace(/[ 　]/gu,'')
 if(!/^[\p{Script=Han}·]{2,80}$/u.test(plain))return
 const base=plain.replace(/(?:的)?(?:制度|体系|组织|历史|文化|习俗|事件|概念|规则|传说|信仰|社会|地图|地理|区域|风俗|习惯|政策|成员|历法|阶层|经济|货币|势力|相关设定|相关知识)$/u,'')
 if(Array.from(base.replaceAll('·','')).length<3)return
 const forms=new Set<string>()
 for(const u of units)for(const candidate of [plain,base]){
  if(u.text.includes(candidate))forms.add(candidate)
  if(candidate.includes('·')&&u.text.includes(candidate.replaceAll('·','')))forms.add(candidate.replaceAll('·',''))
 }
 return forms.size===1?[...forms][0]:undefined
}

function directMention(m:Match,units:readonly ImportUnit[]){
 if(!m.quote.includes(m.name)||m.quote.replace(/\s/gu,'').length<Math.max(8,m.name.length+4))return false
 const hits=units.filter(u=>u.text.includes(m.quote))
 if(hits.length!==1||hits[0].id!==m.unitId)return false
 return hits[0].text.indexOf(m.quote)===hits[0].text.lastIndexOf(m.quote)
}

// Work on the already schema-checked response. Slots retain references to
// their original parent and type. No model-supplied identity is adopted.
export function worldMentionPlan(rows:ImportRosterEntry[],units:readonly ImportUnit[]){
 // A sibling or parallel world can own the same label. Without
 // additional owner evidence, keep only the original literal matches.
 if(rows.length!==1||rows[0].parallel||rows[0].parent)return
 const row=rows[0]
 const proposals=new Map<string,Child|null>()
 const occupied=new Set([row.name,...row.aliases])
 const counts=new Map<string,number>()
 const candidates=(row.settings??[]).map(child=>{
  const name=literalWorldName(child.name,units)
  if(name)counts.set(name,(counts.get(name)??0)+1)
  return {child,name}
 })
 for(const {child,name} of candidates){
  if(name){
   if(counts.get(name)===1&&!occupied.has(name))child.name=name
   occupied.add(name)
  }
 }
 for(const {child,name} of candidates){
  if(name!==undefined||child.name.length>80)continue
  const spelling=proposedSpelling(child,units)
  if(spelling&&!occupied.has(spelling))proposals.set(spelling,proposals.has(spelling)?null:child)
 }
 // Check the whole packet before limiting the request. A model may
 // respond to only one of two slots sharing the same spelling.
 const slots=[...proposals].flatMap(([spelling,child])=>child?[{world:row.name,child,spelling}]:[]).slice(0,32)
 if(!slots.length)return
 const targets=slots.map(({world,child,spelling},slot)=>({slot,world,settingType:child.settingType,label:child.name,spelling}))
 const sources=units.filter(u=>slots.some(({spelling})=>u.text.includes(spelling)))
 return {targets,sources,apply(matches:Match[]){
  if(matches.some(m=>!slots[m.slot])||new Set(matches.map(m=>m.slot)).size!==matches.length)return
  for(const m of matches){
   const {child,spelling}=slots[m.slot]
   if(occupied.has(m.name)||matches.some(v=>v!==m&&v.name===m.name)||
    spelling!==m.name||!directMention(m,units))continue
   child.name=m.name
   occupied.add(m.name)
  }
 }}
}
