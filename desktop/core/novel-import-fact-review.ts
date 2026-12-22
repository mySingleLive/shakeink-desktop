import type {ImportArtifact,ImportConflict,ImportEvidence,ImportSession,ImportUnit} from '../shared/novel-import'
import {fieldValue,opinionBasis} from './novel-import-conflict-choices'
import {canEditFact,hasFactWitness,positions} from './novel-import-fact-edit'

/** World settings and chapter-specific documents have separate review protocols. */
export function usesFactReview(a:ImportArtifact) {
  return !['body','outline','world','worldline','narrative'].includes(a.kind)
}

export function eligibleFact(s:ImportSession,a:ImportArtifact,c:ImportConflict) {
  if (a.origin!=='inferred'||c.reviewUnbound||!visibleFact(a,a,c)||!c.evidence.length||
      c.factOpinion?.basis===opinionBasis(s,a,c)||
      !canEditFact(a,c.field)&&!(a.kind==='character'&&['sampleDialogue','catchphrase','reliability','attribution'].includes(c.field))) return false
  return !s.wizard?.verify?.failedPackets.length &&
    !s.semanticState?.locks.some(lock=>lock.artifactId===a.id) &&
    !s.artifacts.some(other=>other.id!==a.id&&other.kind===a.kind&&other.name===a.name) &&
    !s.conflicts.some(other=>other.id!==c.id&&other.status==='pending'&&
      (other.source.artifactId===a.id||other.candidate.artifactId===a.id))
}

/** A completely new, read-only question uses the local record. The old
 * packet's missing or partial value cannot be promoted to write authority. */
export function advisoryFact(s:ImportSession,c:ImportConflict) {
  if(c.status!=='pending'||c.type!=='setting-body'||c.reviewUnsafe||!c.evidence.length||
     !c.source.artifactId||s.wizard?.verify?.failedPackets.length)return
  const a=s.artifacts.find(x=>x.id===c.source.artifactId)
  if(!a||!usesFactReview(a)||a.origin!=='inferred'||c.kind!==a.kind||c.entity!==a.name||
     c.candidate.artifactId&&c.candidate.artifactId!==a.id||!c.source.value.trim()||
     c.source.value!==fieldValue(a,c.field)||c.source.text!==c.source.value||
     s.semanticState?.locks.some(l=>l.artifactId===a.id)||
     s.artifacts.some(x=>x.id!==a.id&&x.kind===a.kind&&x.name===a.name)||
     c.factOpinion?.basis===opinionBasis(s,a,c))return
  return a
}

/** Check the actual packet before the controller replaces its excerpt with the
 * full display value. A stale or invisible premise must never authorize a write. */
export function visibleFact(a:ImportArtifact,shown:ImportArtifact,c:ImportConflict) {
  if (c.reviewUnbound||c.reviewUnsafe||!['setting-body','body-body'].includes(c.type)||
      shown.id!==a.id || a.id!==c.source.artifactId || a.kind!==c.kind ||
      (c.entity && c.entity!==a.name) || (c.candidate.artifactId && c.candidate.artifactId!==a.id)) return false
  const current=fieldValue(a,c.field)
  return !!current.trim() && fieldValue(shown,c.field)===current &&
    c.source.value===current && (!c.source.text || c.source.text===current)
}

/** Keep a verdict on the challenged assertion. A second, unrelated mistake
 * in the same field needs its own objection. */
export function targetsFact(c:ImportConflict,before:string,after:string) {
  const current=c.source.value,proposed=c.candidate.value
  if (c.field==='aliases') {
    if (after) return false
    try {
      const list:unknown=JSON.parse(current)
      return Array.isArray(list)&&list.includes(before)&&
        (JSON.stringify(list.filter(v=>v!==before))===JSON.stringify(JSON.parse(proposed))||
         !!c.reason?.includes(before)&&!proposed.includes(before))
    } catch { return !!c.reason?.includes(before)&&!proposed.includes(before) }
  }
  const [at,extra]=positions(current,before)
  if(at===undefined||extra!==undefined)return false
  return current.slice(0,at)+after+current.slice(at+before.length)===proposed||
    !!c.reason?.includes(before)&&!!c.reason.includes(after)&&!proposed.includes(before)&&proposed.includes(after)
}

/** A generic quote containing a name is insufficient to close a dispute.
 * Locate the actual words at issue, including every line of a dialogue. */
export function supportsFact(a:ImportArtifact,c:ImportConflict,proof:ImportEvidence[]) {
  const old=c.source.value,suggestion=c.candidate.value
  if (c.field==='sampleDialogue'||c.field==='catchphrase') {
    const lines=old.split(/\r?\n/).map(v=>v.trim()).filter(Boolean)
    return lines.length>0&&lines.every(line=>proof.some(({quote})=>{
      const at=quote.indexOf(line)
      if (at<0||line.length<3) return false
      const lead=quote.slice(0,at).replace(/“[^”]*”/gu,'').trim()
      return ['说','说道','问','回答','道','笑道','喊道'].some(verb=>lead.endsWith(a.name+verb+'：'))
    }))
  }
  if (['aliases','reliability','attribution'].includes(c.field)) return false
  let start=0,end=0
  const limit=Math.min(old.length,suggestion.length)
  while(start<limit&&old[start]===suggestion[start])start++
  while(start+end<limit&&old[old.length-end-1]===suggestion[suggestion.length-end-1])end++
  // For example, 长子 and 次子 share the suffix 子. Look up the complete
  // word, so an unrelated 长 in the same quotation cannot count as proof.
  if (start+end===old.length) return false
  const segments=new Intl.Segmenter('zh-CN',{granularity:'word'}).segment(old)
  const from=segments.containing(start),to=segments.containing(old.length-end-1)
  if (!from||!to) return false
  const disputed=old.slice(from.index,to.index+to.segment.length).trim()
  if (!disputed||disputed.length>32) return false
  return hasFactWitness(a,disputed,proof)
}

function names(a:ImportArtifact):string[] {
  let aliases:unknown
  try { aliases=JSON.parse(a.facts.aliases || '[]') } catch { /* no usable aliases */ }
  return [a.name,...Array.isArray(aliases)?aliases.filter((v):v is string=>typeof v==='string' && v.trim().length>=2):[]]
}

/** Long literal phrases also find dialogue and indirect references in passages
 * where the speaker's name is absent. Rank long overlaps above bare names. */
function phraseIndex(text:string) {
  const phrases=new Set<string>()
  for (const part of text.match(/[\p{L}\p{N}]{4,}/gu)??[]) {
    for (let i=0;i+4<=part.length;i++) phrases.add(part.slice(i,i+4))
  }
  return phrases
}

function codes(text:string) {
  const counts=new Map<string,number>()
  for(const code of text.match(/(?<![\da-zA-Z-])\d+(?:-\d+)+(?![\da-zA-Z-])/gu)??[])
    counts.set(code,(counts.get(code)??0)+1)
  return counts
}

/** Preserve both spellings of a disputed numbered object. They may refer to
 * different objects or to a variant within the source, so never choose by frequency. */
export function numberVariants(c:ImportConflict,units:ImportUnit[]):ImportEvidence[] {
  const prior=codes(c.source.value),newer=codes(c.candidate.value)
  const before=[...prior.keys()].filter(v=>prior.get(v)!>(newer.get(v)??0))
  const after=[...newer.keys()].filter(v=>newer.get(v)!>(prior.get(v)??0))
  if(before.length!==1||after.length!==1)return []
  const found:ImportEvidence[]=[]
  for(const code of [before[0],after[0]]){
    const pattern=new RegExp('(?<![\\da-zA-Z-])'+code+'(?![\\da-zA-Z-])','u')
    const unit=units.find(u=>pattern.test(u.text))
    if(!unit)return []
    const at=unit.text.search(pattern)
    const left=Array.from(unit.text.slice(0,at)).slice(-38).join('')
    const right=Array.from(unit.text.slice(at+code.length)).slice(0,38).join('')
    found.push({unitId:unit.id,quote:left+code+right})
  }
  return found
}

/** Use only selected working prose. All cited material is mandatory. Rank
 * additional context over the entire import before applying the model budget. */
export function selectFactSources(a:ImportArtifact,c:ImportConflict,units:ImportUnit[],fits:(batch:ImportUnit[])=>boolean) {
  const indices=new Map(units.map((u,i)=>[u.id,i]))
  const required=new Set<number>()
  for (const e of [...a.evidence,...c.evidence,...numberVariants(c,units)]) {
    const i=indices.get(e.unitId)
    if (i===undefined || !e.quote.trim() || !units[i].text.includes(e.quote)) return
    required.add(i)
  }
  for (const id of a.sourceUnitIds) {
    const i=indices.get(id)
    if (i===undefined) return
    required.add(i)
  }
  if (!c.evidence.length || !required.size) return
  const batch=(more:number[])=>[...required,...more].sort((x,y)=>x-y).map(i=>units[i])
  if (!fits(batch([]))) return
  const labels=names(a)
  const phrases=phraseIndex([c.source.value,c.candidate.value,c.reason??''].join('\n'))
  const ages=new Set([c.source.value,c.candidate.value].flatMap(v=>v.match(/(?<!\d)\d{1,3}岁/gu)??[]))
  if(c.field==='age')for(const v of [c.source.value,c.candidate.value])if(/^\d{1,3}$/u.test(v))ages.add(v+'岁')
  const matches=new Map<number,number>()
  const include=(i:number,score:number)=>{
    if (units[i] && !required.has(i)) matches.set(i,Math.max(matches.get(i)??0,score))
  }
  for (const i of required) { include(i-1,6); include(i+1,6) }
  for (let i=0;i<units.length;i++) {
    if (required.has(i)) continue
    const text=units[i].text
    const named=labels.some(label=>text.includes(label))
    let overlap=0
    for (let j=0;j+4<=text.length;j++) if (phrases.has(text.slice(j,j+4))) overlap++
    const age=ages.size&&(text.match(/(?<!\d)\d{1,3}岁/gu)??[]).some(v=>ages.has(v))
    if (named || overlap || age) {
      include(i,(named?3:0)+overlap*4+(age?named?80:12:0))
      include(i-1,1); include(i+1,1)
    }
  }
  // Spread equal-score hits over the book, even for a protagonist present
  // in hundreds of units. Always send selected units in source order.
  const groups=Map.groupBy(matches.keys(),i=>matches.get(i)!)
  const ranked:number[]=[]
  for (const score of [...groups.keys()].sort((x,y)=>y-x)) {
    const list=groups.get(score)!.sort((x,y)=>x-y)
    const queue=[[0,list.length]]
    for (const [start,end] of queue) {
      const mid=(start+end)>>>1
      ranked.push(list[mid])
      if (mid>start) queue.push([start,mid])
      if (mid+1<end) queue.push([mid+1,end])
    }
  }
  let lo=0,hi=ranked.length
  while (lo<hi) {
    const mid=Math.ceil((lo+hi)/2)
    if (fits(batch(ranked.slice(0,mid)))) lo=mid
    else hi=mid-1
  }
  return batch(ranked.slice(0,lo))
}
