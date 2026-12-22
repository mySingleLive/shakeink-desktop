// Opt-in only. Run through verify-import-volume.ts --full-ai <volume> <private-output>
// <private-checkpoint> protagonist 10. Reuse the confirmed roster and chapter cuts,
// never an extracted profile, previous attempt, or proposed correction.
import {readFile,realpath,stat,writeFile} from 'node:fs/promises'
import {dirname,join} from 'node:path'
import {isDeepStrictEqual as same} from 'node:util'
import {importScopeHash,sourceBody} from '../desktop/core/novel-import'
import {characterMajorHits,CHARACTER_MAX_SEGMENTS} from '../desktop/core/novel-import-character-depth'
import {validateImportSemanticArtifact} from '../desktop/core/novel-import-semantics'
import {assertWizardSessionChapters} from '../desktop/core/novel-import-wizard'
import type {ImportAiRequest,ImportAiResult,ImportArtifact,ImportSession} from '../desktop/shared/novel-import'
import type {WizardTask} from '../desktop/shared/novel-import-wizard'
import {characterProse} from '../src/lib/ai/character-writing'
const {reason}=require('./observe-import-volume.cjs')

function metrics(a:ImportArtifact){
 const {native,profile}=validateImportSemanticArtifact({...a,schema:2})
 if(native?.kind!=='character'||profile?.kind!=='character')throw Error('character')
 const p=profile.value
 const prose=characterProse([...new Set(native.personality.split('\n').map(line=>line.trim()))].join('\n'))
 const motivations=p.motivations.flatMap(g=>g.items.map(m=>m.text))
 const beliefs=Object.values(p.beliefs).filter(x=>x.trim())
 const psychology=[motivations.join(''),beliefs.join(''),p.desires,p.fears].map(x=>x.replace(/[^\p{L}\p{N}]/gu,'')).filter(Boolean)
 const descriptions=p.arcStages.map(x=>x.description.replace(/[^\p{L}\p{N}]/gu,'')).filter(Boolean)
 return {
  letters:prose.letters,rich:prose.rich,bio:a.text.length,citations:a.evidence.length,
  psychDimensions:new Set(psychology).size,psychLetters:[...new Set(psychology)].join('').length,
  motivations:motivations.length,beliefs:beliefs.length,relations:native.relationships.length,
  growth:native.growthArc.trim().length,stages:p.arcStages.length,distinctStages:new Set(descriptions).size,
  stageLetters:[...new Set(descriptions)].join('').length,changes:p.arcStages.reduce((n,x)=>n+x.changes.length,0),
 }
}

type Event={event:string;op:number;seq:number;roleStage?:string;error:string|null;status:number;kind?:string;intent?:string}
async function operations(output:string):Promise<Event[]>{
 const log=await readFile(join(output,'events.ndjson'),'utf8')
 return log.trim().split('\n').map(r=>JSON.parse(r)).filter(r=>['operation','http','returned','settled'].includes(r.event))
}
function firstPass(events:Event[],segments:number){
 const ops=events.filter(e=>e.event==='operation'),http=events.filter(e=>e.event==='http')
 const count=segments+1
 return segments>0&&ops.length===count&&new Set(ops.map(e=>e.op)).size===count&&http.length===count&&
  ops.filter(e=>e.roleStage==='segment').length===segments&&ops.at(-1)?.roleStage==='merge'&&
  ops.every(o=>{
   const rows=events.filter(e=>e.op===o.op),sent=rows.filter(e=>e.event==='http')
   return o.kind==='character'&&o.intent==='entity'&&sent.length===1&&
    rows.some(e=>e.event==='returned'&&e.seq===sent[0].seq&&e.status===200&&e.error===null)&&
    rows.some(e=>e.event==='settled'&&e.error===null)
  })
}

export async function protagonistAudit(s:ImportSession,source:string,path:string,output:string,emit:(event:string,details:object)=>void,count=10){
 for(const p of [path,dirname(path),source,output]){
  const info=await stat(p)
  if(!p.startsWith('/private/tmp/')||await realpath(p)!==p||info.uid!==process.getuid?.()||info.mode&0o077||
     (p===path||p===source?!info.isFile():!info.isDirectory()))throw Error('private scope')
 }
 const w=s.wizard!,g=s.analysisGrant!,body=s.workingUnits??[],units=new Map(body.map(u=>[u.id,u]))
 const candidates=w.candidates.character?.filter(c=>c.selected)??[],ids=new Set(candidates.map(c=>c.id))
 if(!s.infer||s.workingRevision!==0||s.semanticVersion!==1||s.wizardVersion!==1||s.publication||
    !s.targets.includes('character')||!s.selected.includes('body')||s.originalProse!==s.workingProse||
    s.originalProse!==sourceBody(s)||!s.files[0].text.includes(s.originalProse)||s.files[0].bytes!==1460672||
    !g.textModel||!g.reviewModel||!same(g.textModel,s.models?.text)||!same(g.reviewModel,s.models?.review)||
    g.hash!==importScopeHash(s,'analyze')||Object.values(w.images).some(Boolean)||
    !w.structure||w.structure.length!==213||!same(w.chapterSelection,w.grantedChapters)||
    !w.grantedChapters?.every((n,i)=>i===n)||!units.size||units.size!==body.length||
    !same(new Set(units.keys()),new Set(s.coverage['roster:character']))||
    body.some(u=>u.kind!=='body'||u.text!==s.workingProse.slice(u.start,u.end))||
    candidates.length!==ids.size||candidates.some(c=>!same(c.sources,['body'])||c.sourceArtifactIds.length||
     c.evidenceUnitIds?.some(id=>!units.has(id))))throw Error('protagonist checkpoint')
 assertWizardSessionChapters(s,sourceBody(s),w.structure,w.chapterSelection!)
 const ranked=candidates.map(candidate=>({candidate,hits:characterMajorHits(body,[candidate.name,...candidate.aliases],new Set(candidate.evidenceUnitIds))})).sort((a,b)=>b.hits-a.hits)
 const lead=ranked.find(r=>r.candidate.roleType==='PROTAGONIST'),comparison=ranked.find(r=>r.candidate.roleType==='SUPPORTING')
 if(!lead||!comparison||!lead.hits||!comparison.hits)throw Error('protagonist selection')
 s.artifacts=[];s.conflicts=[];s.patches=[];s.decisions=[]
 w.tasks=[];w.candidates={character:candidates}
 w.step='import-char';w.stepState[w.step]='running';s.phase='running'
 // One isolated diagnostic, a complete run or three independent
 // partitions (3 + 3 + 4). Only the last partition includes the control.
 if(![1,3,4,10].includes(count))throw Error('trial count')
 const controlCount=count===10||count===4?1:0
 const trials=Array.from({length:count},()=>lead)
 if(controlCount)trials.push(comparison)
 let current:typeof lead|undefined,raw:ImportArtifact|undefined,segments=0
 const sent=new Set<number>()
 return {
  accepts(r:ImportAiRequest){
   const t=r.entityTarget,who=current?.candidate
   if(!who||!t||r.kind!=='character'||r.intent!=='entity'||r.phase!=='analyze'||r.semanticVersion!==1||
      r.workingRevision!==0||!same(r.models,{text:g.textModel,review:g.reviewModel})||r.artifacts.length||
      t.id!==who.id||t.roleType!==who.roleType||t.depth!=='major'||!same(t.aliases,who.aliases)||
      !r.entities?.every(e=>e.kind==='character'&&ids.has(e.id))||!r.units.length||
      r.units.some(u=>!same(u,units.get(u.id))))return false
   if(t.segment){
    const {index,count}=t.segment
    if(t.drafts||count<2||count>CHARACTER_MAX_SEGMENTS||segments&&count!==segments||index<0||index>=count||sent.has(index))return false
    segments=count;sent.add(index)
   }else{
    if(!segments||sent.size!==segments||t.drafts?.length!==segments||sent.has(-1))return false
    sent.add(-1)
   }
   return true
  },
  observe(r:ImportAiRequest,result:ImportAiResult){
   if(r.entityTarget?.drafts)raw=result.artifacts?.[0]
  },
  async run(importOnce:(task:WizardTask)=>Promise<ImportArtifact>,blocked:()=>boolean){
   if(g.hash!==importScopeHash(s,'analyze'))throw Error('protagonist scope')
   emit('protagonist-plan',{trials:count,controls:controlCount,units:units.size,chapters:s.chapters.length,candidates:ids.size,leadHits:lead.hits,controlHits:comparison.hits})
   let first=0,qualified=0,control=false
   for(const [i,trial] of trials.entries()){
    current=trial;raw=undefined;segments=0;sent.clear()
    const task:WizardTask={id:'probe-'+i,kind:'entity',candidateId:trial.candidate.id,state:'running',attempts:0}
    w.tasks=[task]
    const start=(await operations(output)).length
    let result:ImportArtifact|undefined,code:string|undefined
    try{result=await importOnce(task)}catch(error){code=reason(error)}
    current=undefined
    const events=(await operations(output)).slice(start)
    const ok=result?.id===task.candidateId&&!!raw&&sent.size===segments+1&&firstPass(events,segments)
    const before=raw&&metrics(raw),after=result&&metrics(result)
    const quality=ok&&!!before&&!!after&&[before,after].every(m=>m.letters>=600&&m.psychDimensions>=3&&m.growth>0&&m.distinctStages>=6)
    const isLead=trial===lead
    if(isLead){if(ok)first++;if(quality)qualified++}else control=ok
    emit('protagonist-result',{i,lead:isLead,ok,quality,code,segments,requests:sent.size,http:events.filter(e=>e.event==='http').length,before,after})
    if(blocked()||!events.some(e=>e.event==='http'))throw Error('protagonist scope')
    // Private, temporary review material only. Never include source units,
    // evidence, original replies, credentials or model settings in this file.
    if(result){
     const {personality,motivations,beliefs,desires,fears,growthArc,arcStages}=result.facts
     await writeFile(join(output,'review-'+i+'.json'),JSON.stringify({personality,motivations,beliefs,desires,fears,growthArc,arcStages}),{flag:'wx',mode:0o600})
    }
   }
   emit('protagonist-summary',{planned:count,first,qualified,control})
  },
 }
}
