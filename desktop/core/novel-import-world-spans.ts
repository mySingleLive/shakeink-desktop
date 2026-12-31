import {createHash} from 'node:crypto'
import type {ImportPayloadRequest} from './novel-import-ai-payload'
import type {ImportExecutionBudget} from './novel-import-budget-policy'

/** The input window is much larger than the output window on long books.
 * Keep room for dense chapters with multiple dated or attributed events. */
export function worldEventBudget(profile:ImportExecutionBudget,units:ImportPayloadRequest['units']=[],compact=false){
 const largest=units.reduce((size,u)=>Math.max(size,u.text.length),compact?6800:9000)
 return profile.version===2?{...profile,characters:Math.min(profile.characters,largest)}:profile
}
export function indexedWorldEvents(r:ImportPayloadRequest){
 return r.semanticVersion===1&&r.executionLane==='wizard-lines-v1'&&r.phase==='analyze'&&
  r.kind==='worldline'&&r.intent===undefined&&r.executionBudget?.version===2&&
  !!r.selectedTargets?.includes('worldline')&&r.units.length>0&&r.units.every(u=>u.kind==='body')
}
export type WorldEventSpan={index:number;ref:number;chapter:number;unitId:string;quote:string;citable:boolean}

/** Each range is already inside one chapter and one unit. Keep delimiters and
 * whitespace verbatim. Prefer whole sentences and avoid ambiguous tiny tails. */
function passages(text:string){
 const result:string[]=[]
 for(let start=0;start<text.length;){
  const remaining=text.length-start
  let end=text.length
  if(remaining>112){
   const cap=Math.min(132,remaining-24)
   const part=text.slice(start,start+cap)
   const ends=[...part.matchAll(/[。！？!?…]+[”’」』）】]*[ \t\r\n]*|[\r\n]+/gu)]
    .map(m=>m.index+m[0].length).filter(n=>n>=32)
   const best=ends.find(n=>n>=68)??ends.at(-1)
   end=start+(best??cap)
   if(/[\uDC00-\uDFFF]/u.test(text[end])||text[end]==='\n'&&text[end-1]==='\r')end--
  }
  result.push(text.slice(start,end));start=end
 }
 return result
}

/** Build both the prompt and the decoder's lookup from the exact same
 * immutable request. Each retry numbers its own subset from one. */
export function worldEventSpans(r:ImportPayloadRequest):WorldEventSpan[]|undefined{
 if(!indexedWorldEvents(r))return
 return chapterPassages(r)
}

/** One partition for rendering the prompt and resolving returned references.
 * The caller owns phase eligibility and the choice of citation format. */
export function chapterPassages(r:ImportPayloadRequest):WorldEventSpan[]{
 const spans:WorldEventSpan[]=[],chapters=r.chapters??[],used=new Set<number>()
 // An ordinal alone can still be valid after a packet splits. Bind the
 // displayed key to the ordered source packet, its boundaries and text.
 const packet=createHash('sha256').update(JSON.stringify([r.workingRevision,r.units,chapters])).digest()
 for(const u of r.units){
  const append=(start:number,end:number,chapter:number)=>{
   if(end<=start)return
   for(const quote of passages(u.text.slice(start-u.start,end-u.start))){
    if(!quote.isWellFormed())throw Error('世界线正文单元或章节边界无效')
    const index=spans.length+1
    // Six digits copy reliably in JSON. Never resolve a key by proximity.
    let ref=100000+createHash('sha256').update(packet).update(String(index)).digest().readUInt32BE()%900000
    while(used.has(ref))ref++
    used.add(ref)
    const citable=!!quote.trim()&&quote.trim()!==chapters[chapter]?.title.trim()&&
     u.text.indexOf(quote,u.text.indexOf(quote)+1)===-1
    spans.push({index,ref,chapter,unitId:u.id,quote,citable})
   }
  }
  let at=u.start
  const end=u.start+u.text.length
  for(let i=0;i<chapters.length&&at<end;i++){
   const c=chapters[i]
   if(c.end<=at||c.start>=end)continue
   if(c.start>at)append(at,c.start,-1)
   append(Math.max(at,c.start),Math.min(end,c.end),i)
   at=Math.min(end,c.end)
  }
  append(at,end,-1)
 }
 return spans
}

/** Expose only opaque keys in the provider's system schema. The actual
 * directory and its names stay in the untrusted data block. */
export function worldActors(entities:readonly {id:string;kind:string;name:string}[],spans:WorldEventSpan[]){
 const actors=entities.filter(e=>e.kind==='character')
 const signature=createHash('sha256').update(JSON.stringify([spans.map(s=>s.ref),actors.map(a=>a.id)])).digest()
 return actors.map(({id,name},index)=>{
  const tag=createHash('sha256').update(signature).update(String(index)).digest().readUInt32BE()%10000
  return {id,name,key:'@c'+((index+1)*10000+tag)}
 })
}

/** A previously accepted or refused range must never turn two distant
 * passages into one continuous piece of story during recovery. */
export function contiguousWorldPackets(packets:ImportPayloadRequest['units'][]){
 return packets.flatMap(packet=>{
  const groups:ImportPayloadRequest['units'][]=[]
  for(const unit of packet){
   const last=groups.at(-1)
   if(last&&last.at(-1)!.end===unit.start)last.push(unit)
   else groups.push([unit])
  }
  return groups
 })
}
