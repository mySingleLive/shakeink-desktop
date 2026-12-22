// Selective real-model follow-up in an isolated app. Private checkpoints
// may contain reviewed material. Never put that material in audit events.
import type {ElectronApplication} from 'playwright-core'
import {setTimeout as wait} from 'node:timers/promises'
import {dirname,join} from 'node:path'
import {readFile,readdir,realpath,stat,mkdir,writeFile} from 'node:fs/promises'
import {isDeepStrictEqual as same} from 'node:util'
import {REVIEW_HISTORY_ATTRIBUTION,REVIEW_WORLD_CONTEXT,REVIEW_WORLD_ISSUE} from '../desktop/core/novel-import-ai-payload'
import {historyAttribution,issueTimeProposal,worldPacketIssue,issueCorrection,worldReviewPlan,type WorldReviewPlan} from '../desktop/main/novel-import-world-review'
import {withinReview} from './verify-import-disputes'
import {importScopeHash,sourceBody} from '../desktop/core/novel-import'
import {assertWizardSessionChapters} from '../desktop/core/novel-import-wizard'
import {factReviewQuery} from '../desktop/core/novel-import-fact-protocol'
import {opinionBasis} from '../desktop/core/novel-import-conflict-choices'
import {levelReview} from './verify-import-level'
import {blindDisputes,disputeAudit,disputeSnapshotPath,independentDisputes,passSnapshotPath,passAuthorized} from './verify-import-disputes'
import {failedCharacterSample} from './verify-import-character-probe'
import {protagonistAudit} from './verify-import-protagonist'
import {prepareIntegrity} from './recheck-import-integrity'
import {NovelImportController,citedNarrativeChapters} from '../desktop/main/novel-import'
import type {ImportAiRequest,ImportAiResult,ImportSession,ImportArtifact} from '../desktop/shared/novel-import'
import type {WizardTask} from '../desktop/shared/novel-import-wizard'
const {reason}=require('./observe-import-volume.cjs')
type Input={app:ElectronApplication;source:string;root:string;output?:string;replay:string;kind:string;limit:number;start:number;tries:number;indices?:number[];emit:(event:string,details:object)=>void}

// This opt-in audit can ask for one opinion per original objection. The
// controller still selects all supporting material and validates each reply.
function characterOpinions(s:ImportSession,limit:number){
 const before=structuredClone(s),w=before.wizard!,grant=before.analysisGrant!
 const units=new Map(before.workingUnits?.map(u=>[u.id,u])),ids=new Set(units.keys())
 const selected=w.candidates.character?.filter(c=>c.selected)??[]
 const records=new Map(before.artifacts.map(a=>[a.id,a]))
 if(before.wizardVersion!==1||before.semanticVersion!==1||before.workingRevision!==0||
  !before.infer||!same(before.targets,['character'])||!before.selected.includes('body')||
  before.selected.some(k=>k!=='body'&&k!=='outline')||before.originalProse!==before.workingProse||
  w.step!=='verify'||w.stepState.verify!=='waiting'||w.verify?.failedPackets.length!==0||
  !w.structure||w.structure.length!==213||!same(w.chapterSelection,w.grantedChapters)||
  !w.grantedChapters?.every((n,i)=>n===i)||before.publication||Object.values(w.images).some(Boolean)||
  !grant.textModel||!grant.reviewModel||!same(before.models?.text,grant.textModel)||!same(before.models?.review,grant.reviewModel)||
  grant.hash!==importScopeHash(before,'analyze')||!ids.size||ids.size!==before.workingUnits?.length||
  !same(ids,new Set(before.coverage.review))||!same(ids,new Set(before.coverage['roster:character']))||
  before.workingUnits.some(u=>u.kind!=='body'||before.workingProse.slice(u.start,u.end)!==u.text)||
  !selected.length||selected.length!==records.size||records.size!==before.artifacts.length||
  selected.some(c=>records.get(c.id)?.kind!=='character'||records.get(c.id)?.origin!=='inferred')||
  before.conflicts.length!==limit||new Set(before.conflicts.map(c=>c.id)).size!==limit||
  before.conflicts.some(c=>c.status!=='pending'||c.kind!=='character'||c.reviewUnbound!==true||c.factOpinion||
    !c.source.artifactId||!records.has(c.source.artifactId)||!c.evidence.length||
    c.evidence.some(e=>!e.quote.trim()||!units.get(e.unitId)?.text.includes(e.quote))))throw Error('character checkpoint')
 assertWizardSessionChapters(before,sourceBody(before),w.structure,w.chapterSelection!)
 const calls=new Map<string,Set<string>>(),deadline=Date.now()+45000
 return {
  accepts(r:ImportAiRequest){
   const q=factReviewQuery(r)
   if(Date.now()>=deadline||q?.readOnly!==true||q.check||q.changes||r.workingRevision!==0||
    !same(r.selectedTargets,['character'])||!same(r.models,{text:grant.textModel,review:grant.reviewModel})||
    !same(records.get(r.artifacts[0].id),r.artifacts[0])||!r.units.every(u=>same(units.get(u.id),u)))return false
   const matches=before.conflicts.filter(c=>c.source.artifactId===r.artifacts[0].id&&c.field===q.field&&
    (c.reason??'')===q.reason&&c.candidate.value===q.suggestion&&same(c.evidence,q.evidence))
   if(matches.length!==1||calls.has(matches[0].id))return false
   const selected=new Set(r.units.map(u=>u.id))
   if(selected.size!==r.units.length||q.evidence.some(e=>!selected.has(e.unitId)))return false
   calls.set(matches[0].id,selected) // Reserve before transport, including failed requests.
   return true
  },
  finish(){
   const opinions=s.conflicts.map(c=>c.factOpinion)
   const conflicts=s.conflicts.map(({factOpinion,...c})=>c)
   if(!same({...s,conflicts,updatedAt:before.updatedAt,revision:before.revision},before)||
    opinions.some((o,i)=>o&&(!calls.has(before.conflicts[i].id)||!o.reason.trim()||
     o.basis!==opinionBasis(before,records.get(before.conflicts[i].source.artifactId!)!,before.conflicts[i])||
     !['supported','contradicted','uncertain'].includes(o.verdict)||
     !same(Object.keys(o).sort(),['basis','evidence','reason','verdict'])||
     o.evidence.some(e=>!calls.get(before.conflicts[i].id)?.has(e.unitId)||!e.quote.trim()||
      !units.get(e.unitId)?.text.includes(e.quote)))))throw Error('read-only mismatch')
   return {opinions,calls:calls.size}
  }
 }
}

export async function recheck({app,source,root,output,replay,kind,limit,start,tries,indices,emit}:Input){
 const protagonist=kind==='protagonist'
 if(protagonist){
  if(indices||start!==0||tries!==1||![1,3,4,10].includes(limit)||!output)throw Error('selection')
  kind='character'
 }
 const characterReview=kind==='character-disputes'
 let roleScope:ReturnType<typeof characterOpinions>|undefined
 if(characterReview&&(indices||start!==0||tries!==1||limit!==13))throw Error('selection')
 const worldReview=kind==='world-review'
 if(worldReview&&(indices||start||tries!==1||![1,2,3,4,7,15].includes(limit)))throw Error('selection')
 let observeEdit:((request:ImportAiRequest,value:ImportAiResult)=>void)|undefined
 let worldScope:((request:ImportAiRequest)=>boolean)|undefined
 const supplement=kind==='level-review'
 let additional:ReturnType<typeof levelReview>|undefined
 if(supplement&&(indices||start||tries!==1||limit!==1))throw Error('selection')
 const audit=kind==='disputes',blind=audit&&limit===11,single=audit&&limit===1&&start<12,independent=audit&&(limit===12||single||blind)
 let verifyCases:ReturnType<typeof disputeAudit>|ReturnType<typeof independentDisputes>|undefined
 if(audit&&(indices||start&&!single||tries!==1||limit!==9&&!independent))throw Error('selection')
 const sample=kind==='character-sample'
 if(sample){
  if(indices||start||tries!==1||limit>20)throw Error('selection')
  kind='character'
 }
 const gaps=kind==='narrative',integrity=kind==='outline'
 let followup:ReturnType<typeof prepareIntegrity>|undefined
 if(integrity&&(indices||start||tries!==1||limit!==1))throw Error('selection')
 if(gaps&&(indices||start||tries!==1))throw Error('selection')
 const reimport=kind==='scene'&&start===0&&tries===4&&limit>50&&limit<=500
 if(!['character','scene','item','world','narrative','outline','disputes','level-review','world-review','character-disputes'].includes(kind)||!Number.isInteger(limit)||limit<1||(limit>50&&!reimport)||!Number.isInteger(start)||start<0||!Number.isInteger(tries)||tries<1||tries>4)throw Error('limits')
 const path=await realpath(replay)
 if(!path.startsWith('/private/tmp/')||(await stat(path)).mode&0o077)throw Error('isolation')
 if(characterReview){
  if(path!==replay||!/^\/private\/tmp\/[^/]+\/verify\/inspect\.json$/u.test(path))throw Error('private checkpoint')
  for(const p of [path,dirname(path),dirname(dirname(path))]){
   const info=await stat(p)
   if(info.uid!==process.getuid?.()||info.mode&0o077||(p===path?!info.isFile()||info.nlink!==1:!info.isDirectory()))throw Error('private checkpoint')
  }
  if((await readdir(dirname(path))).includes('opinions.json'))throw Error('existing opinions')
 }
 const pass=blind||sample&&passSnapshotPath(path)
 if((independent||pass)&&(path!==replay||!(pass?passSnapshotPath(path):disputeSnapshotPath(path))||!(await stat(path)).isFile()||
  (await stat(dirname(path))).mode&0o077||(await stat(dirname(dirname(path)))).mode&0o077))throw Error('private checkpoint')
 const s:ImportSession=JSON.parse(await readFile(path,'utf8'))
 if(pass&&!passAuthorized(s))throw Error('pass checkpoint')
 const w=s.wizard,grant=s.analysisGrant
 if(!w||!grant||s.files.length!==1||!protagonist&&await realpath(s.files[0].path)!==source||s.chapters.length!==213||w.grantedChapters?.length!==213)throw Error('selection')
 const resample=kind==='world'&&[7,8].includes(limit)&&!start&&!indices&&tries===1&&path.endsWith('/acceptance/before-review.json')
 if(resample){
  if(path!==replay||!/^\/private\/tmp\/shakeink-world\.[\w-]+\/acceptance\/before-review\.json$/u.test(path)||
    (await stat(dirname(path))).mode&0o077||(await stat(dirname(dirname(path)))).mode&0o077||!same(s.targets,['world'])||
    w.step!=='verify'||s.workingRevision!==0||s.publication||Object.values(w.images).some(Boolean)||!w.grantedChapters.every((n,i)=>n===i)||
    w.tasks.some(t=>t.state!=='done'))throw Error('sample scope')
  const ids=new Set(w.candidates.world?.filter(a=>a.selected&&['MAP','SOCIETY'].includes(a.settingType??'')).map(a=>a.id))
  const failed=w.tasks.filter(t=>t.candidateId&&ids.has(t.candidateId)&&t.autoRetries)
  if(failed.length!==limit)throw Error('sample count')
  for(const task of failed)task.state='failed'
  s.artifacts=s.artifacts.filter(a=>!failed.some(t=>t.candidateId===a.id))
  w.step='import-world';w.stepState[w.step]='running'
 }
 const selected=new Set(w.candidates[kind as 'scene']?.filter(x=>x.selected).map(x=>x.id))
 const candidates=w.tasks.filter(t=>t.kind==='entity'&&!!t.candidateId&&selected.has(t.candidateId)&&['failed','skipped'].includes(t.state))
 if(indices&&(reimport||start!==0||indices.length!==limit||new Set(indices).size!==limit||indices.some(i=>!Number.isSafeInteger(i)||!candidates[i])))throw Error('selection')
 if((sample||audit)&&(!pass&&!(independent?disputeSnapshotPath(path):/^\/private\/tmp\/shakeink-clean\.[\w-]+\/protected\.json$/.test(path))||w.step!=='verify'||w.stepState.verify!=='waiting'||
  !w.grantedChapters.every((n,i)=>n===i)||s.publication||Object.values(w.images).some(Boolean)))throw Error('checkpoint')
 const tasks=sample?failedCharacterSample(w.tasks,selected,limit):indices?indices.map(i=>candidates[i]):candidates.slice(start,start+limit)
 if(!protagonist&&!characterReview&&!worldReview&&!supplement&&!audit&&!gaps&&!integrity&&!tasks.length)throw Error('empty')
 const levelProbe=kind==='world'&&limit===1&&start===0&&tries===4&&path.endsWith('/world-stalled.json')
 if(levelProbe&&(!/^\/private\/tmp\/shakeink-reliability\.[\w-]+\/full\/world-stalled\.json$/.test(path)||w.step!=='import-world'||w.stepState[w.step]!=='waiting'||
  !w.grantedChapters.every((n,i)=>n===i)||s.publication||Object.values(w.images).some(Boolean)||tasks.length!==1||tasks[0].state!=='failed'||
  w.tasks.some(t=>t!==tasks[0]&&t.state!=='done')||!w.candidates.world?.some(x=>x.id===tasks[0].candidateId&&x.settingType==='LEVEL_SYSTEM')))throw Error('audit scope')
 const allowedChapters=new Set<number>(),allowedUnits=new Set<string>()
 const reviewed=(session:ImportSession)=>{
  const units=new Set(session.workingUnits?.map(u=>u.id)),done=new Set(session.coverage.review)
  return units.size>0&&units.size===done.size&&[...units].every(id=>done.has(id))
 }
 let denied=false,scopeError=false
 const probe=protagonist?await protagonistAudit(s,source,replay,output!,emit,limit):undefined
 const c=new NovelImportController({root:root+'/recheck',wizard:true,choose:async()=>[source],chooseTarget:async()=>null,protectedDirectories:async()=>[],publish:async()=>{throw Error('no publication')},
  models:async()=>({text:grant.textModel,review:grant.reviewModel}),
  ai:async request=>{
   if(probe&&!probe.accepts(request)){scopeError=true;throw Error('protagonist scope')}
   if(characterReview){
    let allowed=false
    try{allowed=!!roleScope?.accepts(request)}catch{/* Incomplete or non-audit protocol. */}
    if(!allowed){scopeError=true;throw Error('character review scope')}
   }
   if(resample&&(request.kind!=='world'||request.intent!=='entity'||!tasks.some(t=>t.candidateId===request.entityTarget?.id)))throw Error('sample target')
   if(worldReview&&!worldScope?.(request)){scopeError=true;throw Error('world review scope')}
   if(levelProbe&&(request.intent!=='entity'||request.kind!=='world'||request.entityTarget?.id!==tasks[0].candidateId)){scopeError=true;throw Error('audit scope')}
   if(supplement&&!additional?.accepts(request)){scopeError=true;throw Error('supplement scope')}
   if(audit&&!verifyCases?.accepts(request)){scopeError=true;throw Error('audit scope')}
   if(sample&&(request.intent!=='entity'||request.kind!=='character'||!tasks.some(t=>t.candidateId===request.entityTarget?.id)))throw Error('sample')
   if(integrity&&!followup?.accept(request)){scopeError=true;throw Error('replay scope')}
   if(gaps){
    const target=request.instruction?.split('\n')[0]
    const indices=request.phase==='analyze'&&target?.startsWith('本批目标章：')?JSON.parse(target.slice('本批目标章：'.length)) as {index:number}[]:[]
    if(!request.units.length||request.units.some(u=>!allowedUnits.has(u.id))||
       request.phase!=='review'&&(!indices.length||indices.some(t=>!allowedChapters.has(t.index)))){
     scopeError=true
     throw Error('replay scope')
    }
   }
   const response=await app.evaluate(async(_,r)=>{
    try{return {ok:true as const,value:await (globalThis as unknown as {replayEntity:(request:ImportAiRequest)=>Promise<ImportAiResult>}).replayEntity(r)}}
    catch(e){return {ok:false as const,message:e instanceof Error?e.message:'unknown'}}
   },request)
   if(!response.ok){
    if(/HTTP (?:401|402|403)|Insufficient Balance|Authentication Fails/.test(response.message))denied=true
    throw Error(response.message)
   }
   observeEdit?.(request,response.value)
   probe?.observe(request,response.value)
   verifyCases?.observe(request,response.value)
   followup?.recordSuccess(request)
   return response.value
  },
  cancelAi:async id=>{await app.evaluate((_,id)=>(globalThis as unknown as {cancelReplay:(id:string)=>Promise<void>}).cancelReplay(id),id)}
 })
 const host=c as unknown as {session:ImportSession;runEntities(s:ImportSession,epoch:number,k:string):Promise<boolean>;verify(s:ImportSession):Promise<void>;importEntity(s:ImportSession,epoch:number,k:string,t:WizardTask,o:object):Promise<ImportArtifact>}
 await mkdir(root+'/recheck',{mode:0o700})
 await c.initialize()
 const local=(await c.act({type:'choose',mode:'files'})).view
 if(!local||host.session.files[0].hash!==s.files[0].hash)throw Error('recheck source')
 if(probe){
  const fresh=host.session.files[0]
  if(fresh.text!==s.files[0].text||!fresh.included)throw Error('protagonist source')
  s.files[0]={...fresh,id:s.files[0].id}
 }
 if(integrity){
  const dir=dirname(path),pre=await realpath(join(dir,'before-checks.json'))
  if(!dir.startsWith('/private/tmp/shakeink-clean.')||path!==join(dir,'final.json')||(await stat(dir)).mode&0o077||
   pre!==join(dir,'before-checks.json')||(await stat(pre)).mode&0o077||citedNarrativeChapters(s).size!==213)throw Error('private checkpoint')
  followup=prepareIntegrity(c,s,JSON.parse(await readFile(pre,'utf8')))
 }
 s.id=local.id
 host.session=s
 await host.verify(s)
 if(probe){
  await probe.run(task=>host.importEntity(s,s.epoch,'character',task,{attempts:{completed:new Map(),feedback:new Map()}}),()=>denied||scopeError)
  return
 }
 if(characterReview){
  roleScope=characterOpinions(s,limit)
  const controller=c as unknown as {repairConflicts(s:ImportSession,epoch:number,manual:boolean,plans:WorldReviewPlan[]):Promise<void>}
  await controller.repairConflicts(s,s.epoch,false,[])
  const {opinions,calls}=roleScope.finish()
  const count=opinions.filter(Boolean).length
  emit('character-disputes',{calls,count,missing:limit-count})
  if(denied||scopeError||host.session!==s)throw Error('character review scope')
  await writeFile(join(dirname(path),'opinions.json'),JSON.stringify(opinions),{flag:'wx',mode:0o600})
  if(calls!==limit||count!==limit)throw Error('incomplete opinions')
  return
 }
 emit('recheck',{kind,count:worldReview||audit||gaps||integrity?limit:tasks.length,start,tries,indices})
 if(worldReview){
  if(path!==replay||!/^\/private\/tmp\/shakeink-world\.[\w-]+\/(?:acceptance|final|verified|fresh)\/verified-\d+\.json$/u.test(path)||
   !(await stat(path)).isFile()||(await stat(dirname(path))).mode&0o077||(await stat(dirname(dirname(path)))).mode&0o077||
   !same(s.targets,['world'])||s.workingRevision!==0||!reviewed(s)||!w.grantedChapters.every((n,i)=>n===i)||
   w.step!=='verify'||w.stepState.verify!=='waiting'||s.publication||Object.values(w.images).some(Boolean))throw Error('world checkpoint')
  const pending=s.conflicts.filter(x=>x.status==='pending')
  const before=structuredClone(s.artifacts),units=new Map(s.workingUnits!.map(u=>[u.id,u]))
  const checked=new Set<string>()
  const runner=c as unknown as {worldReviewDisposition(s:ImportSession,epoch:number,a:ImportArtifact,x:typeof pending[number],sources:typeof units,seen:Set<string>):Promise<string|undefined>}
  const pairs=pending.map(x=>({x,a:before.find(a=>a.id===x.source.artifactId)}))
  const types=pairs.map(p=>p.a?.facts.settingType).sort()
  const fresh=path.includes('/fresh/')
  if(fresh&&limit!==4)throw Error('fresh scope')
  const history=limit===1
  if(history&&(!same(types,['WORLD_HISTORY'])||!pending[0].reason||
   !(path.endsWith('/verified/verified-136.json')&&pending[0].field==='content'&&pairs[0].a?.text.length===3144||
     path.endsWith('/verified/verified-139.json')&&pending[0].field==='text'&&pairs[0].a?.text.length===2922)))throw Error('history scope')
  const batch=limit===7
  if(batch&&(!path.endsWith('/acceptance/verified-150.json')||!same(types,['FACTION','FACTION','FACTION','FACTION','POWER_SYSTEM','SOCIETY','SOCIETY'])))throw Error('batch scope')
  if(limit===15||fresh||batch||history){
   if(pending.length!==limit||fresh&&!same(types,['CULTURE','FACTION','MAP','MAP'])||
    !fresh&&!batch&&!history&&(!path.includes('/verified/')||!same(types,
     ['FACTION','FACTION','FACTION','GEOGRAPHY','GEOGRAPHY','GEOGRAPHY','MAP','MAP','MAP','POWER_SYSTEM','POWER_SYSTEM','SOCIETY','SOCIETY','SOCIETY','WORLD_HISTORY'])))throw Error('world issue set')
   const plans=pairs.map(({a,x})=>{
    if(!a)throw Error('missing article')
    const plan=worldPacketIssue(a,x,a,units)
    if(!plan||!same(plan.conflict,x))throw Error('unbound issue')
    return plan
   })
   const attribution=history?historyAttribution(plans[0],s.workingUnits!):undefined
   if(history&&!attribution)throw Error('historical warrant missing')
   const readOnly=batch
   if(readOnly&&plans.some(p=>p.action!=='inspect'))throw Error('read-only scope')
   const calls=new Map<string,number>()
   const reviewedEdits=new Map<string,ImportArtifact>()
   const confirmed=new Map<string,ImportArtifact>()
   for(const plan of plans){
    const time=issueTimeProposal(plan)
    if(time)reviewedEdits.set(time.id,time)
   }
   const submitted=new Map<ImportAiRequest,WorldReviewPlan>()
   worldScope=r=>{
    const first=!!attribution&&!calls.size
    const prefix=first?REVIEW_HISTORY_ATTRIBUTION:REVIEW_WORLD_ISSUE
    if(!r.instruction?.startsWith(prefix))return false
    const a=r.artifacts[0]
    const {field,check,reason,evidence,warrant}=JSON.parse(r.instruction.split('\n')[0].slice(prefix.length))
    if(!same(warrant,first?attribution?.warrant:undefined))return false
    const matches=plans.filter(p=>p.original.id===a?.id&&p.action==='inspect'&&p.conflict.field===field&&
     p.conflict.reason===reason&&same(p.conflict.evidence,evidence))
    if(matches.length!==1)return false
    const [plan]=matches
    if(!withinReview(r,new Map([[a.id,plan.sources]])))return false
    const key=plan.conflict.id,count=calls.get(key)??0
    const edit=reviewedEdits.get(a.id)
    if(readOnly&&(count||edit)||count>1||check!==!!edit||count===1&&(!edit||issueTimeProposal(plan)))return false
    if(!same(a,edit??plan.original))return false
    calls.set(key,count+1)
    submitted.set(r,plan)
    return true
   }
   observeEdit=(r,value)=>{
    const plan=submitted.get(r)
    if(!plan)throw Error('unbound verdict')
    if(same(value,{conflicts:[]}))confirmed.set(plan.conflict.id,structuredClone(r.artifacts[0]))
    if(attribution){
     if(same(value,{conflicts:[]})&&r.instruction?.startsWith(REVIEW_HISTORY_ATTRIBUTION)){
      reviewedEdits.set(plan.original.id,attribution.next)
     }
     return
    }
    if(readOnly||value.conflicts?.length!==1)return
    const proposal=issueCorrection(plan,value.conflicts[0])
    if(proposal)reviewedEdits.set(proposal.id,proposal)
   }
   const controller=c as unknown as {repairConflicts(s:ImportSession,epoch:number,manual:boolean,plans:WorldReviewPlan[]):Promise<void>}
   await controller.repairConflicts(s,s.epoch,false,plans)
   for(const p of plans){
    const a=s.artifacts.find(v=>v.id===p.original.id),x=s.conflicts.find(v=>v.id===p.conflict.id)
    if(!a||!x||!same(a,p.original)&&!same(a,reviewedEdits.get(a.id)))throw Error('unreviewed change')
    if(p.action==='inspect'&&x.status==='resolved'&&!same(confirmed.get(x.id),a))throw Error('missing confirmation')
    if(!same(a,p.original)&&(!same(confirmed.get(x.id),a)||x.status!=='resolved'))throw Error('missing revised review')
    emit('issue',{kind:a.facts.settingType,field:x.field,action:p.action,result:x.status,changed:!same(a,p.original),
     requests:p.action==='exact'?0:calls.get(x.id)??0})
   }
   if(attribution&&(calls.get(plans[0].conflict.id)!==2||!same(confirmed.get(plans[0].conflict.id),attribution.next)||
     !same(s.artifacts.find(a=>a.id===attribution.next.id),attribution.next)))throw Error('history not confirmed')
   if(readOnly&&(calls.size!==limit||confirmed.size!==limit||[...calls.values()].some(n=>n!==1)))throw Error('incomplete batch review')
   if(denied||scopeError||s.artifacts.length!==before.length||s.artifacts.some((a,i)=>!same(a,before[i])&&!same(a,reviewedEdits.get(a.id)))||
     s.conflicts.some(x=>x.status==='pending'))throw Error('unresolved issues')
   return
  }
  if(limit===4&&!same(types,['FACTION','MAP','SOCIETY','WORLD_HISTORY']))throw Error('context selection')
  if(limit===4||limit===3||same(types,['CONCEPT','GEOGRAPHY'])){
   if(limit!==types.length||limit===3&&!same(types,['FACTION','MAP','WORLD_HISTORY']))throw Error('world selection')
   const controller=c as unknown as {reviewWorldPlan(s:ImportSession,epoch:number,plan:WorldReviewPlan,deadline:number):Promise<void>}
   let calls=0
   for(const {a,x} of pairs){
    if(!a||x.source.value!==(x.field==='text'?a.text:a.facts.content))throw Error('world snapshot')
    // Re-evaluate the saved issue as a new question about its current bound field.
    const plan=worldReviewPlan(a,x,a,units)
    if(!plan)throw Error('world plan')
    const scope=new Map([[a.id,s.workingUnits!.filter(u=>a.sourceUnitIds.includes(u.id)||x.evidence.some(e=>e.unitId===u.id)||(limit!==3||a.facts.settingType==='FACTION')&&u.text.includes(a.name))]])
    if(scope.get(a.id)!.length>(limit===4&&plan.action==='context'?64:24))throw Error('world review units')
    let sent=false
    worldScope=r=>{
     if(sent||plan.action==='echo'||!withinReview(r,scope)||!same(r.artifacts[0],plan.proposed)||
       !r.instruction?.startsWith(REVIEW_WORLD_CONTEXT+JSON.stringify(plan.action==='context'||plan.action==='faction'?{field:x.field,reason:x.reason,evidence:x.evidence}:{suggestion:x.candidate.value,evidence:x.evidence})+'\n'))return false
     sent=true;calls++;return true
    }
    await controller.reviewWorldPlan(s,s.epoch,plan,Date.now()+45000)
    worldScope=undefined
    const saved=s.artifacts.find(t=>t.id===a.id)
    emit('world-review',{kind:a.facts.settingType,result:x.status,unchanged:same(a,saved),expected:same(saved,plan.proposed),calls})
    if(scopeError||denied||x.status==='resolved'&&!same(saved,plan.proposed))throw Error('world audit')
   }
   if(calls!==(limit===4?4:2)||s.conflicts.some(x=>x.status==='pending'))throw Error('world review pending')
   return
  }
  if(!same(pairs.map(p=>p.a?.facts.settingType).sort(),['MAP','SOCIETY'])||pairs.some(({x,a})=>!a||a.kind!=='world'||x.field!=='content'||x.source.value!==a.facts.content))throw Error('world selection')
  let calls=0
  for(const {x,a} of pairs){
   if(!a)throw Error('world missing')
   const ids=new Set([...a.sourceUnitIds,...a.evidence.map(e=>e.unitId),...x.evidence.map(e=>e.unitId)])
   const scope=new Map([[a.id,s.workingUnits!.filter(u=>ids.has(u.id))]])
   worldScope=r=>a.facts.settingType==='MAP'&&++calls===1&&withinReview(r,scope)&&same(r.artifacts[0],a)&&
    !!r.instruction?.startsWith(REVIEW_WORLD_CONTEXT+JSON.stringify({suggestion:x.candidate.value,evidence:x.evidence})+'\n')
   const result=await runner.worldReviewDisposition(s,s.epoch,a,x,units,checked)
   worldScope=undefined
   const unchanged=same(before,s.artifacts)
   emit('world-review',{kind:a.facts.settingType,result:result??'pending',unchanged,calls})
   if(scopeError||denied||!unchanged||result!==(a.facts.settingType==='MAP'?'unconfirmed':'unchanged'))throw Error('world audit')
  }
  if(calls!==1)throw Error('world review count')
  return
 }
 if(supplement){
  const folder=dirname(path),file=join(folder,'level-completed.json')
  if(!/^\/private\/tmp\/shakeink-reliability\.[\w-]+\/full\/verified-\d+\.json$/.test(path)||await realpath(file)!==file||
   (await stat(folder)).mode&0o077||(await stat(file)).mode&0o077)throw Error('private input')
  additional=levelReview(s,JSON.parse(await readFile(file,'utf8')),c)
  const report=await additional.run()
  emit('level-review',report)
  if(scopeError||denied||!report.ok)throw Error('review')
  await writeFile(join(folder,'supplement.json'),JSON.stringify(s),{flag:'wx',mode:0o600})
  return
 }
 if(audit){
  verifyCases=blind?blindDisputes(s,c):independent?independentDisputes(s,c,single?start:undefined):disputeAudit(s,c)
  const rows=await verifyCases.run()
  if(denied||scopeError)throw Error('audit scope')
  emit('disputes',independent?{pending:blind?13:19,excluded:blind?2:7,independent:true,...(blind?{blind:true,comparisonBasis:'normalized',rawReplyVerified:false}:{}),...(single?{index:start}:{}),absenceConfirmsCorrectness:false,rows}:{rows})
  return
 }
 if(followup){
  const report=await followup.run()
  if(denied||scopeError||report.local!==213)throw Error('scope')
  await writeFile(join(dirname(path),'protected.json'),JSON.stringify(s),{flag:'wx',mode:0o600})
  emit('integrity',report)
  return
 }
 if(gaps){
  const cards=()=>host.session.artifacts.filter(a=>a.kind==='narrative')
  const present=()=>citedNarrativeChapters(host.session)
  const original=new Map(cards().map(a=>[a.id,JSON.stringify(a)]))
  const folder=dirname(path)
  const covered=present()
  for(const [i,chapter] of s.chapters.entries())if(!covered.has(i)){
   allowedChapters.add(i)
   for(const u of s.workingUnits??[])if(u.start<chapter.end&&u.end>chapter.start)allowedUnits.add(u.id)
  }
  if(!/^private-verified(-gaps)*\.json$/.test(path.slice(folder.length+1))||!folder.startsWith('/private/tmp/shakeink-audit.')||(await stat(folder)).mode&0o077||
    w.step!=='verify'||w.stepState.verify!=='waiting'||w.stepState.narrative!=='done'||Object.values(w.images).some(Boolean)||
    w.grantedChapters!.some((n,i)=>n!==i)||!reviewed(s)||w.verify?.failedPackets.length||allowedChapters.size!==limit||
    s.chapters.length-present().size!==limit||!original.size||s.publication)throw Error('gap checkpoint')
  await c.act({type:'wizard-verify-repair',id:s.id,revision:s.revision})
  for(let i=0;c.active;i++){
   if(i>1200)throw Error('timeout')
   await wait(500)
  }
  const end=host.session,v=end.wizard!
  const oldChanged=cards().filter(a=>original.has(a.id)&&original.get(a.id)!==JSON.stringify(a)).length
  const lost=original.size-cards().filter(a=>original.has(a.id)).length
  const finalCoverage=present(),complete=finalCoverage.size===end.chapters.length&&end.chapters.every((_,i)=>finalCoverage.has(i))
  const clean=reviewed(end)&&!scopeError&&!denied&&v.stepState.verify==='waiting'&&!lost&&!oldChanged&&!v.verify?.failedPackets.length&&!v.stepError
  emit('gaps',{complete,clean,scopeError,error:v.stepError?reason(v.stepError):null,before:original.size,after:cards().length,covered:present().size,lost,oldChanged,failedPackets:v.verify?.failedPackets.length,reviewed:new Set(end.coverage.review).size,pending:end.conflicts.filter(c=>c.status==='pending').length,bad:v.checks?.filter(c=>!c.ok).length,denied})
  if(!clean)throw Error('gap followup')
  // This is a private working draft like the controller journal, never an audit event.
  await writeFile(path.slice(0,-5)+'-gaps.json',JSON.stringify(end),{flag:'wx',mode:0o600})
  if(!complete)throw Error('partial gap coverage')
  return
 }
 if(levelProbe){
  const task=tasks[0],original=s.artifacts.length
  w.stepState['import-world']='running';s.phase='running'
  Object.assign(task,{state:'waiting',attempts:0})
  delete task.autoRetries;delete task.retryAt;delete task.error
  const finished=await host.runEntities(s,s.epoch,'world')
  const material=s.artifacts.find(a=>a.id===task.candidateId)
  const ok=finished&&String(task.state)==='done'&&s.artifacts.length===original+1&&!!material?.evidence.length
  if(scopeError||denied)throw Error('scope')
  emit('replayed',{ok,finished,attempts:task.attempts,auto:task.autoRetries??0,count:s.artifacts.length,cited:material?.evidence.length})
  if(ok)await writeFile(join(dirname(path),'level-completed.json'),JSON.stringify(s),{flag:'wx',mode:0o600})
  return
 }
 if(reimport){
  if(tasks.length!==limit||tasks.length!==candidates.length||selected.size!==tasks.length+s.artifacts.filter(a=>a.kind==='scene').length||w.step!=='detect-item'||Object.values(w.images).some(Boolean))throw Error('session mismatch')
  w.step='import-scene';w.stepState['detect-item']='pending';w.stepState['import-scene']='running';s.phase='running'
  for(const t of tasks){
   t.state='waiting';t.attempts=0
   delete t.autoRetries;delete t.retryAt;delete t.error
  }
  const finished=await host.runEntities(s,s.epoch,kind)
  const retained=s.artifacts.filter(a=>a.kind==='scene')
  emit('replayed',{finished,count:retained.length,unique:new Set(retained.map(a=>a.id)).size,uncited:retained.filter(a=>!a.evidence.length).length})
  for(const [i,t]of tasks.entries())emit('result',{i,ok:t.state==='done',iteration:(t.autoRetries??0)+1,attempts:t.attempts})
  const {inspectMarkdown}=await import('./audit-volume-markdown')
  const metrics=await inspectMarkdown({scene:retained.map(x=>x.text)})
  emit('markdown',{metrics})
  return
 }
 let cursor=0
 await Promise.all(Array.from({length:Math.min(tasks.length,sample?6:kind==='character'?2:8)},async()=>{
  for(;;){
   const i=cursor++,t=tasks[i]
   if(!t||denied)break
   // Replay only the explicitly selected failures in the private copy. The
   // production guard rejects a skipped task even after a model slot opens.
   t.state='running';t.attempts=0
   delete t.autoRetries;delete t.retryAt;delete t.error
   const attempts={feedback:new Map(),completed:new Map()}
   for(let iteration=1;iteration<=tries&&!denied;iteration++){
    try{
     t.autoRetries=iteration-1
     const a=await host.importEntity(s,s.epoch,kind,t,{attempts})
     emit('result',{i,iteration,ok:a.id===t.candidateId&&!!(a.text.trim()||a.facts.content),length:a.text.length,cited:a.evidence?.length,structured:/^#{1,6} |\*\*/m.test(a.text)})
     break
    }catch(e){emit('result',{i,iteration,ok:false,code:e instanceof Error&&e.message.includes('运行时证据')?'runtime':reason(e),cached:attempts.completed.size,labels:['动机','信念','性格五维','角色资料','JSON','facts','evidence','单位','归属','引文','角色类型','角色名称','来源证据','角色关系','角色标识','场景字段格式','人物关系','成长阶段','性格标签','角色结构','来源单元','来源类型','资料类别','角色正文','标识','unknown-unit','no-match','too-short','ambiguous','未完整结束','来源片段','字段','长短','关系','正文','长度','无效','上限','缺少','来源','档案','列表','属性','段落'].filter(k=>e instanceof Error&&e.message.includes(k))})}
   }
  }
 }))
}
