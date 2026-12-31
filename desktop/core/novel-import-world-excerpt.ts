import {normalizeWizardName,type WizardCandidate,type WizardTask} from '../shared/novel-import-wizard'
import type {ImportArtifact,ImportEvidence,ImportUnit} from '../shared/novel-import'
import {safeImportBoundary,validateImportEvidence} from './novel-import'
import {validateImportSemanticArtifact} from './novel-import-semantics'

// Keep a short, continuous sentence in the authorized packet, even if the
// sentence spans a soft wrap. Never splice two units or split a surrogate.
function passage(text:string,start:number,end:number){
 const stop=/[。！？!?\r\n]/u
 let left=start,right=end
 while(left>0&&start-left<64&&!stop.test(text[left-1]))left--
 while(right<text.length&&right-end<96&&!stop.test(text[right]))right++
 if(right<text.length&&/[。！？!?]/u.test(text[right]))right++
 if(!safeImportBoundary(text,left))left--
 if(!safeImportBoundary(text,right))right++
 return text.slice(left,right).trim()
}
export const literalImportQuote=(text:string)=>text.replace(/[\\`*_{}[\]()<>#!|~$&]/gu,'\\$&').replace(/\r\n?|\n/gu,'\n> ')
function findQuote(u:ImportUnit,terms:string[],units:ImportUnit[],previous?:string){
 for(const name of terms){
  for(let at=u.text.indexOf(name);at>=0;at=u.text.indexOf(name,at+name.length)){
   const quote=passage(u.text,at,at+name.length)
   if(previous){
    const a=u.text.indexOf(previous),b=u.text.indexOf(quote)
    if(a<b+quote.length&&b<a+previous.length)continue
   }
   if(quote.isWellFormed()&&quote.includes(name)&&quote.replace(/\s/gu,'').length>=8&&
      u.text.indexOf(quote)===u.text.lastIndexOf(quote)&&!units.some(v=>v!==u&&v.text.includes(quote)))return quote
  }
 }
}

/** A world can be anonymous. In that case the recognized setting is the
 * link to the source. Only report verbatim passages, never infer new rules. */
export function worldContainerEvidence(world:WizardCandidate,rows:readonly WizardCandidate[],tasks:readonly WizardTask[],units:ImportUnit[],mode:'options'|'excerpt'):ImportEvidence[]{
 const numbered=mode==='options',limit=numbered?8:3
 if(world.kind!=='world'||!world.selected||!units.length)return []
 if(world.parentId&&!rows.some(r=>r.id===world.parentId&&r.kind==='world'&&r.selected))return []
 const live=new Set(tasks.filter(t=>t.kind==='entity'&&t.state!=='skipped').map(t=>t.candidateId))
 const children=rows.filter(r=>r.kind==='world-setting'&&r.selected&&r.parentId===world.id&&live.has(r.id))
 const owners=new Map<string,string|null>()
 for(const row of rows){
  const owner=row.kind==='world'?row.id:row.parentId
  if(!owner)continue
  for(const label of [row.name,...row.aliases]){
   const key=normalizeWizardName(label)
   owners.set(key,owners.has(key)&&owners.get(key)!==owner?null:owner)
  }
 }
 const evidence:ImportEvidence[]=[],used=new Set<string>()
 const candidates=[world,...children].map(row=>({
  row,terms:(numbered&&row!==world?[row.name]:[row.name,...row.aliases]).filter(n=>n.trim()&&n.length<=128&&owners.get(normalizeWizardName(n))===world.id),
 }))
 if(numbered&&units.length>=4){
  // Reserve a citation for every eligible unit before adding a second
  // passage. A frequent name near the top of the roster need not take
  // every slot. Excerpt fallback below keeps its original ordering.
  const seenTypes=new Set<string>(),seenIds=new Set<string>()
  const first=new Map<string,string>()
  const take=(u:ImportUnit,previous?:string)=>{
   let best:{row:WizardCandidate;quote:string;score:number}|undefined
   for(const {row,terms} of candidates){
    if(row!==world&&!world.evidenceUnitIds?.includes(u.id)&&!row.evidenceUnitIds?.includes(u.id))continue
    const score=(seenTypes.has(row.settingType??'WORLD')?0:2)+(seenIds.has(row.id)?0:1)
    if(best&&best.score>=score||previous&&terms.some(term=>previous.includes(term)))continue
    const quote=findQuote(u,terms,units,previous)
    if(!quote)continue
    best={row,quote,score}
    if(score===3)break
   }
   if(!best)return
   const {row,quote}=best
   seenIds.add(row.id);seenTypes.add(row.settingType??'WORLD')
   if(!previous)first.set(u.id,quote)
   evidence.push({unitId:u.id,quote})
  }
  for(const u of units){
   if(first.has(u.id))continue
   take(u)
   if(evidence.length===limit)return evidence
  }
  if(first.size===units.length)for(const u of units){
   take(u,first.get(u.id))
   if(evidence.length===limit)break
  }
  return evidence
 }
 for(const {row,terms} of candidates){
  for(const u of units){
   if(used.has(u.id))continue
   if(row!==world&&!world.evidenceUnitIds?.includes(u.id)&&!row.evidenceUnitIds?.includes(u.id))continue
   const quote=findQuote(u,terms,units)
   if(!quote)continue
   evidence.push({unitId:u.id,quote})
   used.add(u.id)
   if(evidence.length===limit)return evidence
   if(!numbered)break
  }
 }
 return evidence
}

export function worldContainerExcerpt(world:WizardCandidate,rows:readonly WizardCandidate[],tasks:readonly WizardTask[],units:ImportUnit[]):ImportArtifact|undefined{
 const evidence=worldContainerEvidence(world,rows,tasks,units,'excerpt')
 if(!evidence.length)return
 const artifact:ImportArtifact={
  id:world.id,kind:'world',name:world.name,origin:'inferred',schema:2,
  text:'## 原文摘录（本地整理）\n\n'+evidence.map(e=>'> '+literalImportQuote(e.quote)).join('\n\n'),
  facts:{entityType:'WORLD',...(world.parentId?{parentId:world.parentId}:{})},
  evidence,sourceUnitIds:evidence.map(e=>e.unitId),
 }
 validateImportEvidence(artifact,units)
 validateImportSemanticArtifact(artifact)
 return artifact
}

// Prioritize representative passages before the existing 6000-character
// split. The world can be unnamed. Only rank units already authorized for it.
export function worldIntroductionUnits(world:WizardCandidate,rows:WizardCandidate[],hits:ImportUnit[]){
 if(hits.length<=6)return hits
 const children=rows.filter(c=>c.kind==='world-setting'&&c.parentId===world.id&&c.selected&&c.name)
 const seen=new Set<string>(),selected=new Set<string>(),first:ImportUnit[]=[]
 for(let i=0;i<6;i++){
  const group=hits.slice(Math.floor(i*hits.length/6),Math.floor((i+1)*hits.length/6))
  let best=group[0],score=-1,topics:string[]=[],ids:string[]=[]
  for(const u of group){
   const names=children.filter(c=>u.text.includes(c.name))
   const kinds=[...new Set(names.map(c=>c.settingType??''))]
   const fresh=names.filter(c=>!selected.has(c.id)).length
   const rank=kinds.filter(k=>!seen.has(k)).length*12+kinds.length*2+Math.min(12,fresh)+Math.min(8,names.length)/10
   if(rank>score){best=u;score=rank;topics=kinds;ids=names.map(c=>c.id)}
  }
  first.push(best)
  for(const id of ids)selected.add(id)
  for(const k of topics)seen.add(k)
 }
 return [...first,...hits.filter(u=>!first.includes(u))]
}
