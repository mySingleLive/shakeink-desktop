import type {ImportSemanticLock} from './novel-import-semantics'
import type {ImportArtifact,ImportEvidence,ImportUnit} from '../shared/novel-import'

type Span={start:number;end:number}
type Witness=Span&{chapter:number;size:number}
const size=(text:string)=>[...text].filter(c=>/[\p{L}\p{N}]/u.test(c)).length

// An overlap must cover both excerpts substantially unless one actually
// contains the other. Measure content in characters, positions in UTF-16.
function supports(a:Witness,b:Witness,unit:ImportUnit){
 if(a.chapter!==b.chapter||a.end<=b.start||b.end<=a.start)return false
 const start=Math.max(a.start,b.start),end=Math.min(a.end,b.end)
 if(end-start===Math.min(a.end-a.start,b.end-b.start))return true
 const shared=size(unit.text.slice(start-unit.start,end-unit.start))
 return shared>=12&&shared*5>=4*Math.max(a.size,b.size)
}

function compatible(a:ImportArtifact,b:ImportArtifact){
 const {reliability,attribution,temporalScope}=a.facts
 if(!reliability||reliability!==b.facts.reliability)return false
 // The telling and an objective event need not describe the same time.
 // Only the event's knowledge metadata belongs on its mention.
 if(reliability==='客观事实')return true
 return !!attribution?.trim()&&
  (attribution??'')===(b.facts.attribution??'')&&(temporalScope??'')===(b.facts.temporalScope??'')
}

/** At adoption the main process still has the original event evidence. The
 * model's compact context omits it. Infer a mention only, never the time of
 * occurrence, a narrator, or a correction to an existing reference. */
export function linkNarrativeMentions(incoming:ImportArtifact[],stored:readonly ImportArtifact[],units:readonly ImportUnit[],chapters:readonly Span[],locks:readonly ImportSemanticLock[]){
 const protectedIds=new Set([...stored.map(a=>a.id),...locks.map(l=>l.artifactId)])
 const seen=new Set<string>()
 for(const a of incoming){if(seen.has(a.id))protectedIds.add(a.id);seen.add(a.id)}
 const eligible=(a:ImportArtifact)=>a.kind==='narrative'&&a.origin==='inferred'&&!protectedIds.has(a.id)&&/^\[\s*\]$/u.test(a.facts.refs)
 if(!incoming.some(eligible))return incoming
 const byId=new Map(units.map(unit=>[unit.id,unit]))
 const locate=({unitId,quote}:ImportEvidence):Witness|undefined=>{
  const unit=byId.get(unitId)
  if(!unit||!quote.isWellFormed()||quote.length<12)return
  const at=unit.text.indexOf(quote)
  if(at<0||unit.text.indexOf(quote,at+1)>=0)return
  const length=size(quote)
  if(length<12||units.some(other=>other!==unit&&other.text.includes(quote)))return
  const start=unit.start+at,end=start+quote.length
  const chapter=chapters.findIndex(ch=>ch.start<=start&&end<=ch.end)
  if(chapter<0)return
  return {chapter,start,end,size:length}
 }
 // Group parents repeat evidence borrowed from their children.
 const parents=new Set(stored.filter(a=>a.kind==='worldline').map(a=>a.facts.parentId))
 const evidence=new Map<string,{event:ImportArtifact;span:Witness}[]>()
 for(const event of stored){
  if(event.kind!=='worldline'||parents.has(event.id))continue
  for(const entry of event.evidence){
   const span=locate(entry)
   if(!span)continue
   const list=evidence.get(entry.unitId)??[]
   list.push({event,span});evidence.set(entry.unitId,list)
  }
 }
 return incoming.map(card=>{
  if(!eligible(card))return card
  const matches=new Map<string,{event:ImportArtifact;start:number}>()
  for(const entry of card.evidence){
   const list=evidence.get(entry.unitId)
   if(!list)continue
   const span=locate(entry)
   if(!span||span.chapter!==Number(card.facts.chapterIndex))continue
   const candidates=new Map<string,ImportArtifact>()
   for(const item of list)if(supports(span,item.span,byId.get(entry.unitId)!))candidates.set(item.event.id,item.event)
   // Do not resolve an ambiguity by discarding incompatible alternatives.
   if(candidates.size!==1)continue
   const [event]=candidates.values()
   if(!compatible(card,event))continue
   if((matches.get(event.id)?.start??Infinity)>span.start)matches.set(event.id,{event,start:span.start})
  }
  // The planning telling schema accepts at most 100 refs. Do not turn
  // optional enrichment into a publication failure or truncate the set.
  if(!matches.size||matches.size>100)return card
  const refs=[...matches.values()].sort((a,b)=>a.start-b.start).map(({event})=>{
   const {reliability,attribution,temporalScope}=event.facts
   return {eventId:event.id,kind:'mention',reliability,attribution,temporalScope}
  })
  return {...card,facts:{...card.facts,refs:JSON.stringify(refs)}}
 })
}
