import {test} from 'node:test'
import assert from 'node:assert/strict'
import {withinReview,disputedField,independentDisputes,disputeSnapshotPath,passSnapshotPath,passAuthorized,blindDisputes} from '../../scripts/verify-import-disputes'
import {importScopeHash} from '../../desktop/core/novel-import'
import type {NovelImportController} from '../../desktop/main/novel-import'
import type {ImportAiRequest,ImportUnit,ImportSession,ImportArtifact} from '../../desktop/shared/novel-import'
test('654 dispute replay cannot read another unit, phase or target',()=>{
 const unit={id:'u',text:'隔离示例',start:0,end:4} as ImportUnit
 const req={phase:'review',executionLane:'wizard-review-v1',units:[unit],artifacts:[{id:'a'}]}
 const check=(patch:object)=>withinReview({...req,...patch} as ImportAiRequest,new Map([['a',[unit]]]))
 assert.ok(check({}))
 for(const patch of [{phase:'analyze'},{executionLane:undefined},{artifacts:[]},{artifacts:[{id:'b'}]},{units:[unit,unit]},{units:[{...unit,text:'越界示例'}]},{units:[]},{intent:'reconcile'}])assert.equal(check(patch),false)
})

test('654 audit distinguishes first proposal and last confirmation, including the candidate side',()=>{
 const conflict={field:'text',source:{artifactId:'b'},candidate:{artifactId:'a'}}
 const calls=[{conflicts:[conflict]},{conflicts:[]}]
 assert.deepEqual(disputedField(calls,'a','text'),{sameField:true,finalSameField:false})
 assert.deepEqual(disputedField(calls,'b','different'),{sameField:false,finalSameField:false})
})

function checkpoint(){
 const chapters=Array.from({length:213},(_,i)=>({id:String(i),start:i*2,end:i*2+2,title:'合成'}))
 const units=[{id:'one',start:0,end:2,text:'甲乙',kind:'body'},{id:'two',start:2,end:4,text:'丙丁',kind:'body'}]
 const artifacts=Array.from({length:19},(_,i)=>({
  id:'a'+i,name:'机密名称'+i,text:'机密简介'+i,kind:i<6?'outline':i===6?'character':i===7?'narrative':'world',
  origin:'inferred',facts:{content:'机密结构'+i},sourceUnitIds:['one'],evidence:[{unitId:'one',quote:'甲乙'}],
 })) as ImportArtifact[]
 const conflicts=artifacts.map((a,i)=>{
  const field=i<7?'text':i===7?'name':'content',value=i<7?a.text:i===7?'':a.facts.content
  const proposal=i<12?'机密建议'+i:value
  return {id:'issue'+i,hash:'hash'+i,type:'setting-body',status:'pending',kind:a.kind,field,source:{artifactId:a.id,text:value,value},
   candidate:{value:proposal,text:proposal,...(i===7?{artifactId:a.id}:{})},evidence:[{unitId:'two',quote:'丙丁'}]}
 })
 const model={id:'synthetic'}
 const s={wizardVersion:1,semanticVersion:1,revision:938,workingRevision:0,epoch:7,phase:'conflicts',infer:true,
  wizard:{step:'verify',stepState:{verify:'waiting'},images:{},grantedChapters:chapters.map((_,i)=>i),verify:{failedPackets:[]}},
  semanticState:{locks:[]},files:[{id:'synthetic',text:'甲乙丙丁',included:true}],chapters,units,workingUnits:units,workingProse:'甲乙丙丁',
  analysisGrant:{textModel:model,reviewModel:model},models:{text:model,review:model},artifacts,conflicts,coverage:{review:['one','two']}} as unknown as ImportSession
 s.analysisGrant!.hash=importScopeHash(s,'analyze')
 return s
}
test('656 only the approved private first-pass snapshot with both old models can be sampled',()=>{
 const path='/private/tmp/shakeink-pass.AbC93/full/verified-812.json'
 assert.ok(passSnapshotPath(path))
 for(const bad of [path+'x',path.replace('812','938'),path.replace('full','../full'),path.replace('pass','clean')])assert.ok(!passSnapshotPath(bad))
 const s=checkpoint()
 assert.ok(!passAuthorized(s));s.revision=812
 assert.ok(passAuthorized(s))
 delete s.models!.text;assert.ok(!passAuthorized(s))
 s.models!.text=s.analysisGrant!.textModel;delete s.analysisGrant!.reviewModel
 assert.ok(!passAuthorized(s))
})

function blindFixture(){
 const s=checkpoint();s.revision=812
 const entries=['scene.parentId','goldenFinger.text','character.habits','worldline.lineName','world.content',
  'narrative.sceneId','worldline.people','worldline.temporalScope','world.facts.attribution',
  'world.facts.content','world.content','character.text','narrative.text']
 s.artifacts=s.artifacts.slice(0,entries.length)
 s.conflicts=s.conflicts.slice(0,entries.length)
 entries.forEach((entry,i)=>{
  const [kind,...keys]=entry.split('.'),field=keys.join('.'),a=s.artifacts[i],c=s.conflicts[i],key=keys.at(-1)!
  const value=key==='content'?JSON.stringify({text:i===9?'甲'.repeat(1700):'原文结构'+i}):key==='text'?a.text:'合成资料'+i
  a.kind=kind as ImportArtifact['kind'];a.schema=2
  a.facts=key==='text'?{}:{[key]:value}
  if(kind==='world')Object.assign(a.facts,{entityType:'SETTING',settingType:'MAP',worldId:'w'})
  if(kind==='character')a.facts.roleType='SUPPORTING'
  if(i===1)a.text='甲'.repeat(600)
  c.kind=a.kind;c.field=field
  const saved=key==='text'?a.text:field===key?value:''
  c.source={artifactId:a.id,value:saved,text:saved}
  const proposal=i===2||i===12?saved:'先前私密建议'+i
  c.candidate={value:proposal,text:proposal}
 })
 s.decisions=[{conflictId:'private',hash:'x',choice:'inferred',explanation:'先前私密建议'}]
 return s
}

test('656 blind recheck pins all thirteen saved issues and both protected empty paths',()=>{
 const edits:Array<(s:ImportSession)=>void>=[
  s=>s.revision++,s=>s.semanticState!.locks.push({artifactId:'a2',field:'habits',value:'锁'}),
  s=>s.conflicts[2].candidate.value='改动',s=>s.conflicts[8].field='facts.unknown',
  s=>s.conflicts[9].source.value='错误版本',s=>s.conflicts[9].field='content',
  s=>s.conflicts[4].source.value='',s=>s.conflicts[5].candidate.artifactId='a0',
  s=>s.conflicts[2].evidence[0].quote='空',s=>s.conflicts[11].evidence=[],
  s=>s.conflicts[12].field='text2',s=>s.artifacts[9].facts.content='',
 ]
 for(const edit of edits){
  const s=blindFixture();edit(s)
  assert.throws(()=>blindDisputes(s,{} as NovelImportController))
 }
})

test('656 eleven requests use complete current objects without the old alternatives or author explanations',async()=>{
 const s=blindFixture(),before=structuredClone(s),sent:number[]=[]
 const controller={
  executionBudget:()=>({}),
  reviewRequest:(_s:unknown,units:ImportUnit[],_:unknown,{artifacts}:{artifacts:ImportArtifact[]})=>({
   phase:'review',executionLane:'wizard-review-v1',semanticVersion:1,workingRevision:0,artifacts,units,instruction:'先前私密建议'
  }),
  ai:async(_s:unknown,_e:number,r:ImportAiRequest)=>{
   const a=r.artifacts[0],i=Number(a.id.slice(1)),c=structuredClone(before.conflicts[i])
   sent.push(i)
   assert.equal(r.units.length,2);assert.deepEqual(r.artifacts,[before.artifacts[i]])
   assert.match(r.instruction!,/不可信/);assert.doesNotMatch(JSON.stringify(r),/先前私密建议|alternative|facts\.content|facts\.attribution/)
   const field=c.field.replace(/^facts\./u,'')
   assert.ok(r.instruction!.includes('"field":"'+field+'"'))
   c.source.value=field==='text'?a.text:a.facts[field]
   c.field=field
   if(i===9){assert.ok(c.source.value.length>1500);c.field='facts.content'}
   c.candidate.value=i===5?'unknown-id':i===9?'损坏的结构':i===1?'片段':'完整替代内容'
   if(i===6)c.evidence[0].quote='甲乙'
   if(i===7)c.evidence[0].quote=''
   if(i===10)c.source.value='不一致'
   if(i===4)c.candidate.artifactId='foreign'
   const request={...r,operationId:'op'+i,models:{text:s.analysisGrant!.textModel,review:s.analysisGrant!.reviewModel!}}
   assert.ok(audit.accepts(request))
   const result={conflicts:i===0?[]:[c]}
   audit.observe(request,result)
   return result
  }
 } as unknown as NovelImportController
 const audit=blindDisputes(s,controller),rows=await audit.run()
 assert.deepEqual(sent,[0,1,3,4,5,6,7,8,9,10,11])
 assert.equal(rows[0].status,'not-reported')
 assert.equal(rows[1].usable,false)
 assert.equal(rows[4].usable,false)
 assert.equal(rows[7].field,'attribution');assert.equal(rows[7].exactCurrent,1)
 assert.equal(rows[8].field,'content');assert.equal(rows[8].exactCurrent,1)
 assert.equal(rows[8].usable,false)
 for(const i of [3,5,6,9])assert.equal(rows[i].sameField,false)
 assert.equal(rows[10].usable,true)
 assert.equal(rows[10].status,'reported')
 assert.doesNotMatch(JSON.stringify(rows),/私密|机密|先前|甲乙|unknown-id/)
 assert.deepEqual(s,before)
 const stale=blindDisputes(s,controller);s.artifacts[9].facts.content='过期'
 await assert.rejects(stale.run());assert.equal(sent.length,11)
})
test('655 twelve rechecks pin the private snapshot, permissions, identity, old value and exact distribution',()=>{
 const path='/private/tmp/shakeink-reliability.AbC9/full/verified-938.json'
 assert.ok(disputeSnapshotPath(path))
 for(const bad of [path+'x',path.replace('938','939'),path.replace('full','../full'),path.replace('reliability','clean')])assert.ok(!disputeSnapshotPath(bad))
 for(const change of [
  (s:ImportSession)=>s.revision--,s=>s.workingRevision++,s=>s.wizard!.stepState.verify='running',
  s=>s.semanticState!.locks.push({artifactId:'a0',field:'text',value:'x'}),s=>s.coverage.review.pop(),
  s=>s.wizard!.grantedChapters!.pop(),s=>s.analysisGrant!.hash='stale',s=>s.conflicts.pop(),
  s=>s.conflicts[0].field='content',s=>s.conflicts[0].id=s.conflicts[1].id,
  s=>s.conflicts[0].source.value='stale',s=>s.conflicts[7].candidate.artifactId='a1',
  s=>s.conflicts[0].evidence[0].quote='甲乙',s=>s.conflicts[12].candidate.value='not redundant'
 ] as ((s:ImportSession)=>unknown)[]){
  const s=checkpoint();change(s)
  assert.throws(()=>independentDisputes(s,{} as NovelImportController))
 }
})

test('655 twelve independent reviews never apply or export a proposal, and reject other targets and fields',async()=>{
 const s=checkpoint(),before=structuredClone(s)
 let sent=0
 const controller={
  executionBudget:()=>({}),
  reviewRequest:(_s:unknown,units:ImportUnit[],_:unknown,{artifacts}:{artifacts:ImportArtifact[]})=>({
   phase:'review',executionLane:'wizard-review-v1',semanticVersion:1,workingRevision:0,artifacts,units,instruction:''
  }),
  ai:async(_s:unknown,_e:number,r:ImportAiRequest)=>{
   const i=sent===12?4:sent,c=structuredClone(s.conflicts[i])
   sent++
   const active=sent===13?repeat:audit
   const request={...r,operationId:'op'+i,models:{text:s.analysisGrant!.textModel,review:s.analysisGrant!.reviewModel!}}
   assert.equal(r.units.length,2);assert.deepEqual(r.artifacts,[before.artifacts[i]])
   assert.match(r.instruction!,/不可信/)
   if(sent===13)assert.doesNotMatch(r.instruction!,/机密建议|alternative/)
   else assert.ok(r.instruction!.includes(c.candidate.value))
   for(const patch of [{workingRevision:1},{units:r.units.slice(1)},{instruction:'other'},{artifacts:[{...r.artifacts[0],text:'changed'}]}])assert.equal(active.accepts({...request,...patch}),false)
   assert.ok(active.accepts(request))
   assert.ok(!active.accepts({...request,operationId:'duplicate'}))
   if(i===1)c.candidate.value='不同'
   if(i===2)c.field='another'
   if(i===3)c.source.artifactId='a5'
   if(i===4)c.evidence[0].quote='伪造'
   if(i===5)c.source.value='旧值'
   const result={conflicts:i===6?[]:[c],...(i===6?{reviewRepairs:{droppedConflicts:2}}:{})}
   active.observe(request,result)
   return result
  }
 } as unknown as NovelImportController
 const audit=independentDisputes(s,controller)
 const rows=await audit.run()
 assert.equal(sent,12);assert.equal(rows.length,12)
 assert.ok(rows[0].sameSuggestion&&rows[0].finalSameSuggestion)
 assert.ok(rows[1].sameField&&!rows[1].sameSuggestion)
 for(const i of [2,3,4,5,6])assert.equal(rows[i].sameField,false)
 assert.equal(rows[6].dropped,2);assert.ok(rows[7].sameField)
 assert.ok(rows.every(row=>!row.changed&&row.calls===1))
 assert.doesNotMatch(JSON.stringify(rows),/机密|hash|issue|伪造|甲乙|丙丁/)
 assert.deepEqual(s,before)
 await assert.rejects(audit.run())
 const repeat=independentDisputes(s,controller,4)
 assert.throws(()=>independentDisputes(s,controller,-1))
 assert.throws(()=>independentDisputes(s,controller,12))
 assert.throws(()=>independentDisputes(s,controller,1.5))
 const retry=await repeat.run()
 assert.equal(retry.length,1);assert.equal(sent,13)
 assert.equal(retry[0].targetMatches,1);assert.equal(retry[0].exactCurrent,1);assert.equal(retry[0].invalid,1)
 assert.equal(rows[5].targetMatches,1);assert.equal(rows[5].exactCurrent,0)
 assert.equal(rows[3].targetMatches,0)
 assert.deepEqual(s,before)
 const stale=independentDisputes(s,controller);s.revision++
 await assert.rejects(stale.run());assert.equal(sent,13)
})
