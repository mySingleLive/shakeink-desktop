import {z} from 'zod'
import {importHash} from '../core/novel-import'
import {IMPORT_RELIABILITIES,type ImportSemanticAiRequest} from '../core/novel-import-semantics'
import {worldEventSpans,worldActors} from '../core/novel-import-world-spans'
import {normalizeWorldlineGrade} from '../core/novel-import-worldline-facts'
import {decodeImportContainer} from './novel-import-json-container'
import {packetLinkLookup} from './novel-import-packet-recovery'
import {worldEventSchema} from './novel-import-world-schema'
import {supportsNativeSceneJsonModel} from '../core/novel-import-scene-roster-native'
import {indexedEventPrompt,serializeImportAiPayload} from '../core/novel-import-ai-payload'

const text=z.string().regex(/\S/u)
const event=z.strictObject({
 name:text.max(300),text,people:z.array(text),reliability:z.enum(IMPORT_RELIABILITIES),
 attribution:z.string().optional(),temporalScope:z.string().optional(),time:z.string().optional(),
 category:z.string().nullish(),
 importance:z.union([z.string(),z.number()]).nullish(),
 evidence:z.array(z.int().positive()).min(1)
})
const envelope=z.strictObject({events:z.array(event),notFound:z.boolean().optional()})
const invalid=():never=>{throw Error('模型返回结构不完整（events）')}

/** A wire reference must never shadow an existing catalogue identifier or alias. */
export function lineKeySpace(request:ImportSemanticAiRequest,legacy=false){
 const reserved=new Set<string>()
 for(const e of [...(request.entities??[]),...request.artifacts]){
  reserved.add(e.name);reserved.add(e.id)
  if('facts' in e&&e.facts.aliases){
   let aliases:unknown
   try{aliases=JSON.parse(e.facts.aliases)}catch{aliases=e.facts.aliases}
   if(!Array.isArray(aliases)){
    if(!legacy)return
    // Unstructured legacy aliases never introduce a new association.
    // Reserve the literal and any embedded actor tokens against collisions.
    const literal=typeof aliases==='string'?aliases:e.facts.aliases
    reserved.add(literal)
    for(const key of literal.match(/@c[0-9]+/gu)??[])reserved.add(key)
    continue
   }
   for(const name of aliases)if(typeof name==='string')reserved.add(name)
  }
 }
 return reserved
}

/** Expand provider-only fields once, before the ordinary artifact, evidence,
 * identity and lock validators. A bad reference rejects the entire packet. */
export function expandWorldEvents(request:ImportSemanticAiRequest,raw:string){
 const spans=worldEventSpans(request)
 if(!spans)return
 const value=decodeImportContainer(raw.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/iu,'$1'))
 if(!value||typeof value!=='object'||!Object.hasOwn(value,'events'))return
 const parsed=envelope.safeParse(value)
 if(!parsed.success)return invalid()
 const {events,notFound}=parsed.data
 if(!events.length){if(!notFound)return invalid();return {data:{artifacts:[],notFound:true},droppedLinks:0,droppedGrades:0}}
 if(notFound)return invalid()
 const resolve=packetLinkLookup(request)
 const visible=worldActors(JSON.parse(serializeImportAiPayload(request)).entities,spans)
 const keys=new Map(visible.map(a=>[a.key,a.id]))
 const ids=new Set(keys.values())
 const directory=new Map(spans.filter(s=>s.citable).map(span=>[span.ref,span]))
 const byChapter=new Map<number,string>()
 for(const {chapter,quote} of spans)byChapter.set(chapter,(byChapter.get(chapter)??'')+quote)
 const reserved=lineKeySpace(request,true)??invalid()
 let droppedLinks=0,droppedGrades=0
 const artifacts=events.map(({name,text,people,evidence,importance,...other},i)=>{
  let chapter:number|undefined
  const anchors=[...new Set(evidence)].map(ref=>{
   const span=directory.get(ref)
   if(!span||chapter!==undefined&&chapter!==span.chapter)return invalid()
   chapter=span.chapter
   const {quote,unitId}=span
   return {unitId,quote}
  })
  // A time expression may precede the cited action. It must still be
  // verbatim within the same submitted chapter. Reject direct quotations
  // copied from a different chapter, while allowing paraphrased summaries.
  const source=byChapter.get(chapter!)!
  if(other.time!==undefined&&(!other.time.trim()||other.time.length>30||!source.includes(other.time)))return invalid()
  if(!source.includes(text)&&[...byChapter.values()].some(other=>other.includes(text)))return invalid()
  const characters:string[]=[]
  for(const person of new Set(people)){
   if(person.startsWith('@c')){
    const id=keys.get(person)
    if(!id||reserved.has(person))return invalid()
    characters.push(id);continue
   }
   const id=resolve('character',person)
   if(id&&ids.has(id)){characters.push(id);continue}
   // A named participant may not have a selected character card. Retain the
   // literal in the event and audit the missing link, never mint an ID.
   if(reserved.has(person)||!text.includes(person)||!anchors.some(a=>a.quote.includes(person)))return invalid()
   droppedLinks++
  }
  const sourceUnitIds=[...new Set(anchors.map(a=>a.unitId))]
  // Only the optional preliminary grade can be left for the mandatory
  // book-wide grading pass. No event or evidence is dropped for it.
  const grade=normalizeWorldlineGrade({...other,...(importance===undefined?{}:{importance})})
  droppedGrades+=grade.dropped
  const facts={...grade.facts,lineId:'主世界线',lineName:'主世界线',timeKind:'unknown',
   people:JSON.stringify([...new Set(characters)])}
  return {id:'event-'+importHash([sourceUnitIds,name,i]).slice(0,24),kind:'worldline',name,text,facts,
   evidence:anchors,sourceUnitIds,origin:'inferred'}
 })
 return {data:{artifacts},droppedLinks,droppedGrades}
}

/** Bind all short references once per long packet instead of asking the
 * model to reproduce a separate opaque identifier for every mention. */
export function worldPacketContract(request:ImportSemanticAiRequest,reserve:number){
 if(!supportsNativeSceneJsonModel(request.models.text)||request.sharedSource||request.units.reduce((n,u)=>n+u.text.length,0)<3000)return
 const spans=worldEventSpans(request)
 if(!spans?.length||spans.some(s=>s.chapter<0))return
 const source=JSON.parse(serializeImportAiPayload(request)) as {entities:unknown[];actors:[string,string][];chapterEvidence:[number,number[]][];units:{passages:[number,number,string][]}[]}
 const reserved=lineKeySpace(request)
 if(!reserved)return
 const packet='w'+importHash([request.workingRevision,request.units,request.chapters,source.entities,[...reserved]]).slice(0,10)
 const positions=new Map(spans.map(s=>[s.ref,s.index]))
 const actorKeys=new Map<string,string>()
 let sequence=0
 const actors=source.actors.map(([key,name])=>{
  let short:string
  do{short='@c'+(++sequence)}while(reserved.has(short))
  actorKeys.set(short,key)
  return [short,name]
 })
 const chapterEvidence=source.chapterEvidence.map(([chapter,keys])=>[chapter,keys.map(n=>positions.get(n))])
 const units=source.units.map(u=>({...u,passages:u.passages.map(([key,c,text])=>[positions.get(key),c,text])}))
 const payload=JSON.stringify({...source,actors,units,chapterEvidence,packet}).replace(/<(?=\/?novel-import-data\b)/giu,'\\u003c')
 const prompt=indexedEventPrompt(request,payload)
 const schema=worldEventSchema(request,prompt,reserve,{packet,payload})
 if(!schema)return
 const reply=envelope.extend({packet:z.literal(packet),events:z.array(event.extend({chapterIndex:z.int().nonnegative()}))})
 function expand(raw:string){
  const {events,notFound}=reply.parse(decodeImportContainer(raw.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/iu,'$1')))
  const canonical=events.map(({chapterIndex,evidence,people,...rest})=>({...rest,
   evidence:evidence.map(n=>{
    const span=spans![n-1]
    if(!span?.citable||span.chapter!==chapterIndex)return invalid()
    return span.ref
   }),
   people:people.map(key=>actorKeys.get(key)??invalid()),
  }))
  return expandWorldEvents(request,JSON.stringify({events:canonical,notFound}))??invalid()
 }
 return {schema,prompt,payload,expand}
}
