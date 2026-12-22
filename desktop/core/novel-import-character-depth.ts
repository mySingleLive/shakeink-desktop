import type {ImportArtifact,ImportUnit} from '../shared/novel-import'
import {importFactFields,type ImportArcStage,type ImportCharacterProfile,type ImportRelationship} from './novel-import-semantics'

/** docs/615 §3.1: major characters (user decision 2026-11-29). */
export const CHARACTER_MAJOR_SUPPORTING_SHARE=0.08,CHARACTER_MAJOR_ANTAGONIST_SHARE=0.04,CHARACTER_MAJOR_MIN_UNITS=8,CHARACTER_MAX_SEGMENTS=6
/** docs/615 §3.4: draft limits, in UTF-16 code units (the request schema counts the same way). */
export const CHARACTER_DRAFT_TEXT=2000,CHARACTER_DRAFT_FACT=4000,CHARACTER_DRAFT_ITEM_TEXT=200
export type CharacterRole='PROTAGONIST'|'SUPPORTING'|'ANTAGONIST'
export interface CharacterDraft {segment:number;text:string;facts:Record<string,string>}

const BIG_FIVE_KEYS=['openness','conscientiousness','extraversion','agreeableness','neuroticism']
/** All five Big Five keys, integers 0–100, nothing else. */
export function importBigFiveComplete(raw:unknown):boolean{
 if(typeof raw!=='string'||!raw.trim())return false
 let value:unknown;try{value=JSON.parse(raw)}catch{return false}
 if(!value||typeof value!=='object'||Array.isArray(value))return false
 const record=value as Record<string,unknown>,keys=Object.keys(record)
 return keys.length===BIG_FIVE_KEYS.length&&BIG_FIVE_KEYS.every(key=>Number.isInteger(record[key])&&(record[key] as number)>=0&&(record[key] as number)<=100)
}

/** Units the author's list cites, plus units naming the character by a name or alias of two or more characters. */
export function characterMajorHits(units:readonly ImportUnit[],names:readonly string[],cited:ReadonlySet<string>):number{
 const needles=names.filter(name=>[...name.trim()].length>=2);let hits=0
 for(const unit of units)if(cited.has(unit.id)||needles.some(name=>unit.text.includes(name)))hits++
 return hits
}
export function isMajorCharacter(roleType:CharacterRole|undefined,hits:number,total:number):boolean{
 if(roleType==='PROTAGONIST')return true
 const share=roleType==='SUPPORTING'?CHARACTER_MAJOR_SUPPORTING_SHARE:roleType==='ANTAGONIST'?CHARACTER_MAJOR_ANTAGONIST_SHARE:undefined
 return share!==undefined&&hits>=Math.max(CHARACTER_MAJOR_MIN_UNITS,Math.ceil(share*total-1e-9))
}

const mentions=(text:string,names:readonly string[])=>names.reduce((n,name)=>name?n+text.split(name).length-1:n,0)
const byDensity=(names:readonly string[])=>(a:ImportUnit,b:ImportUnit)=>mentions(b.text,names)-mentions(a.text,names)||a.start-b.start
const chars=(units:readonly ImportUnit[])=>units.reduce((n,u)=>n+u.text.length,0)

/** Time-ordered segments for a character whose hits exceed one request; [] when one request reads them all.
 * Hits packed in order up to the budget are read in full when that needs at most `maxSegments` segments;
 * otherwise keep the first hit (both ends for protagonists), then the densest. */
export function characterSegments(hits:readonly ImportUnit[],names:readonly string[],budget:number,maxUnits:number,maxSegments=CHARACTER_MAX_SEGMENTS,protagonist=false):ImportUnit[][]{
 const total=chars(hits)
 if(total<=budget&&hits.length<=maxUnits)return []
 const packed:ImportUnit[][]=[];let open:ImportUnit[]=[],openSize=0
 for(const unit of hits){if(open.length&&(openSize+unit.text.length>budget||open.length>=maxUnits)){packed.push(open);open=[];openSize=0}open.push(unit);openSize+=unit.text.length}
 if(open.length)packed.push(open)
 if(packed.length>=2&&packed.length<=maxSegments)return packed
 const k=Math.min(maxSegments,hits.length,Math.max(2,Math.ceil(total/budget),Math.ceil(hits.length/maxUnits)))
 if(k<2)return []
 const groups:ImportUnit[][]=[];let current:ImportUnit[]=[],acc=0
 for(const [i,unit] of hits.entries()){
  current.push(unit);acc+=unit.text.length
  const left=hits.length-i-1,groupsLeft=k-groups.length-1
  if(groupsLeft>0&&(acc>=total*(groups.length+1)/k||left===groupsLeft)){groups.push(current);current=[]}
 }
 groups.push(current)
 return groups.map(group=>{
  if(chars(group)<=budget&&group.length<=maxUnits)return group
  const last=group.at(-1)!,chosen=[group[0]]
  if(protagonist&&group.length>1){
   if(maxUnits>1&&group[0].text.length+last.text.length<=budget)chosen.push(last)
   else if(group===groups.at(-1)&&last.text.length<=budget)chosen[0]=last
  }
  let size=chars(chosen)
  const remaining=group.slice(1,protagonist?-1:undefined)
  for(const unit of remaining.sort(byDensity(names))){if(chosen.length>=maxUnits)break;if(size+unit.text.length>budget)continue;chosen.push(unit);size+=unit.text.length}
  return chosen.sort((a,b)=>a.start-b.start)
 })
}

/** Units for the merge request: cited by drafts, then source material, then the densest hits. */
export function characterSynthesisUnits(hits:readonly ImportUnit[],cited:readonly string[],source:readonly ImportUnit[],names:readonly string[],budget:number,maxUnits:number,protagonist=false):ImportUnit[]{
 const byId=new Map([...hits,...source].map(u=>[u.id,u])),out:ImportUnit[]=[],seen=new Set<string>();let size=0
 const add=(unit:ImportUnit|undefined)=>{if(!unit||seen.has(unit.id)||out.length>=maxUnits||size+unit.text.length>budget)return;seen.add(unit.id);out.push(unit);size+=unit.text.length}
 for(const id of cited)add(byId.get(id))
 for(const unit of source)add(unit)
 if(protagonist){add(hits[0]);add(hits.at(-1))}
 for(const unit of [...hits].sort(byDensity(names)))add(unit)
 return out.sort((a,b)=>a.start-b.start)
}

/** Cut by code point so no surrogate pair is split, stopping at `max` UTF-16 units. */
export function clipCodePoints(value:string,max:number):string{
 if(value.length<=max)return value
 let out='';for(const ch of value){if(out.length+ch.length>max)break;out+=ch}
 return out
}
/** The end of a synopsis or a change often states the consequence. Mark the
 * gap explicitly so a draft excerpt cannot read like a continuous sentence. */
function excerpt(value:string,max:number):string{
 if(value.length<=max||max<5)return clipCodePoints(value,max)
 const half=Math.floor(max/2)
 const tail=value.slice(-(max-half-1)).replace(/^[\uDC00-\uDFFF]/u,'')
 return clipCodePoints(value,half)+'…'+tail
}

/** Share a field's draft allowance between separately validated observations.
 * Sort references only for allocation. Short observations use their actual
 * length, leaving the rest for longer ones in their original time order. */
export function fitProtagonistObservations(rows:{text:string}[],budget:number){
 let room=budget-(rows.length-1)
 if(rows.reduce((n,row)=>n+row.text.length,0)<=room)return
 const sorted=[...rows].sort((a,b)=>a.text.length-b.text.length)
 for(const [i,row] of sorted.entries()){
  const share=Math.floor(room/(rows.length-i))
  if(row.text.length>share){
   if(share<5)throw Error()
   const sample=excerpt(row.text,share)
   const gap=sample.indexOf('…',Math.floor(share/2)-1)
   if(gap<1||!sample.slice(0,gap).trim()||!sample.slice(gap+1).trim())throw Error()
   row.text=sample
  }
  room-=row.text.length
 }
}

/** Limit the amount of detail before reducing the number of turning points.
 * IDs, chapter indices and names stay intact. When even short descriptions
 * won't fit, sample the entire timeline, including its two endpoints. */
function clipStages(raw:string,max:number):string|undefined{
 if(raw.length<=max)return raw
 const stages:ImportArcStage[]=JSON.parse(raw) // validated segment artifact
 for(const limit of [CHARACTER_DRAFT_ITEM_TEXT,100,50,24]){
  const compact=stages.map(({id,name,chapterIndex,isDebut,description,changes,markers})=>{
   const stage={id,name,chapterIndex,isDebut}
   if(description?.trim())return {...stage,description:excerpt(description,limit)}
   if(changes?.length){
    const {dimension,before,after}=changes[0]
    return {...stage,changes:[{dimension,before:excerpt(before,limit),after:excerpt(after,limit)}]}
   }
   return {...stage,markers:markers?.slice(0,1)}
  })
  const encoded=JSON.stringify(compact)
  if(encoded.length<=max)return encoded
  if(limit===24){
   for(let count=compact.length-1;count>=2;count--){
    const sample=Array.from({length:count},(_,i)=>compact[Math.round(i*(compact.length-1)/(count-1))])
    const value=JSON.stringify(sample)
    if(value.length<=max)return value
   }
  }
 }
}
const clipDeep=(value:unknown,max:number):unknown=>typeof value==='string'?clipCodePoints(value,max):Array.isArray(value)?value.map(v=>clipDeep(v,max)):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([k,v])=>[k,clipDeep(v,max)])):value
/** A JSON fact within `max`: arrays shorten each item's text, then drop items from the tail; undefined when it cannot fit. */
function clipJson(raw:string,max:number,itemText:number):string|undefined{
 if(raw.length<=max)return raw
 let value:unknown;try{value=JSON.parse(raw)}catch{return undefined}
 if(!Array.isArray(value)){const s=JSON.stringify(clipDeep(value,itemText));return s.length<=max?s:undefined}
 for(const limit of [itemText,100,50,20].filter(n=>n<=itemText)){
  const items=value.map(item=>clipDeep(item,limit));let s=JSON.stringify(items)
  while(s.length>max&&items.length>1){items.pop();s=JSON.stringify(items)}
  if(s.length<=max)return s
 }
 return undefined
}

function protagonistJson(key:string,raw:string,max:number,itemText:number):string|undefined{
 if(raw.length<=max)return raw
 if(key==='beliefs'){
  const beliefs:Record<string,string>=JSON.parse(raw)
  for(const limit of [itemText,20,12,6]){
   const value=JSON.stringify(Object.fromEntries(Object.entries(beliefs).map(([k,v])=>[k,excerpt(v,limit)])))
   if(value.length<=max)return value
  }
  return
 }
 if(key==='motivations'){
  // Remove the lowest priorities first, preserving group boundaries and order.
  const groups:ImportCharacterProfile['motivations']=JSON.parse(raw)
  const items=groups.flatMap(g=>g.items).sort((a,b)=>b.importance-a.importance)
  for(const item of items)item.text=excerpt(item.text,itemText)
  const keep=new Set(items)
  while(keep.size){
   const value=JSON.stringify(groups.map(g=>({items:g.items.filter(i=>keep.has(i))})).filter(g=>g.items.length))
   if(value.length<=max)return value
   keep.delete(items.pop()!)
  }
  return
 }
 if(key==='relationships'){
  // Trim prose only. A truncated target or foreign key could name another person.
  const links:ImportRelationship[]=JSON.parse(raw),result:string[]=[]
  let size=2
  for(const link of links){
   const item=JSON.stringify({...link,description:excerpt(link.description,itemText)})
   if(size+item.length>max)continue
   result.push(item);size+=item.length+1
  }
  return result.length?'['+result.join(',')+']':undefined
 }
 return clipJson(raw,max,itemText)
}
const DRAFT_DROPPED=new Set(['roleType','reliability','attribution','temporalScope'])
const DRAFT_JSON=new Set(['aliases','relationships','arcStages','motivations','personalityTags','beliefs','bigFive'])
const DRAFT_FIELDS=new Set(importFactFields('character',2))
function draftOf(segment:number,text:string,facts:Record<string,string>,textMax:number,factMax:number,itemText:number,protagonist=false):CharacterDraft{
 const out:Record<string,string>={}
 const clip=protagonist?excerpt:clipCodePoints
 for(const [key,value] of Object.entries(facts)){
  if(DRAFT_DROPPED.has(key)||!DRAFT_FIELDS.has(key)||typeof value!=='string'||!value)continue
  // The small passes reserve a fair share for every psychological field
  // before a long trajectory can grow to the full fact allowance.
  const proseMax=protagonist&&key==='growthArc'&&textMax===CHARACTER_DRAFT_TEXT?factMax:Math.min(textMax,factMax)
  const clipped=!DRAFT_JSON.has(key)?clip(value,proseMax):
   !protagonist?clipJson(value,factMax,itemText):
   key==='arcStages'?clipStages(value,Math.min(CHARACTER_DRAFT_FACT,Math.max(300,textMax*5))):
   protagonistJson(key,value,factMax,itemText)
  if(clipped)out[key]=clipped
 }
 return {segment,text:clip(text,textMax),facts:out}
}
/** One segment's result as merge input (docs/615 §3.4). */
export function characterDraft(segment:number,artifact:ImportArtifact,protagonist=false):CharacterDraft{
 return draftOf(segment,artifact.text,artifact.facts,CHARACTER_DRAFT_TEXT,CHARACTER_DRAFT_FACT,CHARACTER_DRAFT_ITEM_TEXT,protagonist)
}
/** Give all segments a share of each important field before adding more
 * detail. Measure the outer JSON too, including quotes escaped in facts. */
function fitProtagonistDrafts(drafts:readonly CharacterDraft[],maxChars:number):CharacterDraft[]{
 let fitted:CharacterDraft[]=drafts.map(d=>({segment:d.segment,text:'',facts:{}}))
 for(const limit of [20,10,5,2]){
  const minimum=drafts.map(d=>({segment:d.segment,text:excerpt(d.text,limit),facts:{}}))
  if(JSON.stringify(minimum).length<=maxChars){fitted=minimum;break}
 }
 const core=['arcStages','personality','growthArc','motivations','beliefs','desires','fears','relationships']
 const other=[...DRAFT_FIELDS].filter(key=>!core.includes(key))
 for(const limit of [30,60,120,240,500,1000,CHARACTER_DRAFT_TEXT]){
  const next=drafts.map(d=>draftOf(d.segment,d.text,d.facts,limit,Math.max(160,limit*2),Math.min(CHARACTER_DRAFT_ITEM_TEXT,limit),true))
  const keys=limit<120?[...core,'text']:[...core,'text',...other]
  for(const key of keys){
   if(key!=='text'&&!next.some(d=>d.facts[key]))continue
   const candidate=fitted.map((d,i)=>{
    if(key==='text')return {...d,text:next[i].text}
    const value=next[i].facts[key]
    return value?{...d,facts:{...d.facts,[key]:value}}:d
   })
   if(JSON.stringify(candidate).length<=maxChars)fitted=candidate
  }
 }
 return fitted
}
/** Shrink every draft evenly until all of them serialize within `maxChars`. */
export function fitCharacterDrafts(drafts:readonly CharacterDraft[],maxChars:number,protagonist=false):CharacterDraft[]{
 if(JSON.stringify(drafts).length<=maxChars)return drafts.map(d=>({...d,facts:{...d.facts}}))
 if(protagonist)return fitProtagonistDrafts(drafts,maxChars)
 let fitted:CharacterDraft[]=[]
 for(const limit of [1500,1000,700,500,300,200,120,60,30]){
  fitted=drafts.map(d=>draftOf(d.segment,d.text,d.facts,limit,limit*2,Math.min(CHARACTER_DRAFT_ITEM_TEXT,limit)))
  if(JSON.stringify(fitted).length<=maxChars)return fitted
 }
 return drafts.map(d=>({segment:d.segment,text:clipCodePoints(d.text,30),facts:{}}))
}
