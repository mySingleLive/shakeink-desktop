import assert from 'node:assert/strict'
import {test} from 'node:test'
import {emptyWizardState,validateImportWizardState} from '../../desktop/core/novel-import-wizard-state'
import {readFileSync} from 'node:fs'
import type {ImportSession} from '../../desktop/shared/novel-import'
import {importHash,importPlanHash,mergeImportArtifacts} from '../../desktop/core/novel-import'
import {fixture,source,worldsAi,rosterAi,toStep,entityTarget} from '../helpers/novel-import-wizard-fixture'

test('650-02: split an old world checkpoint without losing completed, skipped or failed tasks',()=>{
 const w=emptyWizardState()
 w.step='import-world'
 w.stepState={'detect-world':'skipped','import-world':'waiting'}
 w.tasks=[
  {id:'g-theme',kind:'settings',settingsKind:'theme',state:'done',attempts:0},
  {id:'g-style',kind:'settings',settingsKind:'style',state:'skipped',attempts:1},
  {id:'g-trope',kind:'settings',settingsKind:'trope',state:'failed',attempts:2,error:'合成故障'}
 ]
 const s={wizardVersion:1,wizard:w,selected:['theme','style','trope'],targets:[],infer:false}
 validateImportWizardState(s)
 assert.equal(w.step,'import-thrill')
 assert.equal(w.stepState['import-world'],'skipped')
 assert.equal(w.stepState['import-theme'],'done')
 assert.equal(w.stepState['import-style'],'skipped')
 assert.equal(w.stepState['import-goldenFinger'],'skipped')
 assert.deepEqual(w.tasks.map(t=>[t.id,t.state,t.attempts]),[['g-theme','done',0],['g-style','skipped',1],['g-thrill','failed',2],['g-tear','waiting',0]])
 const migrated=structuredClone(w)
 validateImportWizardState(s)
 assert.deepEqual(w,migrated)
})

async function startTropes(f:Awaited<ReturnType<typeof fixture>>,tropeKinds:string[]){
 await f.act('choose',{mode:'files'});await f.act('wizard-next')
 await f.act('set-title',{title:'合成作品'});await f.act('choose-target');await f.act('wizard-next')
 await f.act('classify',{mode:'ai',consent:true});await f.settle()
 await f.act('select',{selected:['body'],targets:['trope'],tropeKinds,infer:true})
 await f.act('wizard-next',{consent:true});await f.settle()
 await f.act('wizard-next',{consent:true})
}
for(const tropeKinds of [['thrill'],['tear'],['thrill','tear']])test('650-02: only selected trope results are kept with one shared request for '+tropeKinds.join('+'),async()=>{
 const f=await fixture(),base=f.handler()
 f.setAi(async r=>{
  if(r.phase!=='analyze'||r.kind!=='trope')return base(r)
  const u=r.units[0]
  return {artifacts:['SATISFACTION','TEAR'].map((tropeKind,i)=>({id:'trope-'+i,kind:'trope' as const,name:i?'分别':'重逢',text:'合成情节。',facts:{tropeKind},evidence:[{unitId:u.id,quote:u.text.slice(0,10)}],sourceUnitIds:[u.id],origin:'inferred' as const}))}
 })
 try{
  await startTropes(f,tropeKinds)
  const v=await f.settle(),j=await f.journal()
  assert.equal(v.wizard!.stepState['import-world'],'skipped')
  assert.deepEqual(v.wizard!.tropeKinds,tropeKinds)
  for(const kind of ['thrill','tear'] as const)assert.equal(v.wizard!.stepState[`import-${kind}`],tropeKinds.includes(kind)?'done':'skipped',v.error)
  assert.deepEqual(j.artifacts.filter(a=>a.kind==='trope').map(a=>a.facts.tropeKind),tropeKinds.map(k=>k==='thrill'?'SATISFACTION':'TEAR'))
  assert.equal(f.requests.filter(r=>r.phase==='analyze'&&r.kind==='trope').length,1)
 }finally{await f.dispose()}
})

test('650-02: a source-only theme import never enters world detection or calls a model',async()=>{
 const f=await fixture([source('# 主题\n\n亲情与勇气。','主题.md','f-theme')],undefined,{models:{}})
 try{
  await f.act('choose',{mode:'files'});await f.act('wizard-next')
  await f.act('set-title',{title:'合成作品'});await f.act('choose-target');await f.act('wizard-next')
  await f.act('select',{selected:['theme'],targets:[],infer:false})
  await f.act('wizard-next');const v=await f.settle()
  assert.equal(v.wizard!.step,'verify')
  assert.equal(v.wizard!.stepState['detect-world'],'skipped')
  assert.equal(v.wizard!.stepState['import-theme'],'done')
  assert.deepEqual(v.wizard!.tasks.map(t=>t.id),['g-theme'])
  assert.equal((await f.journal()).artifacts.find(a=>a.kind==='theme')?.origin,'source')
  assert.equal(f.requests.length,0)
 }finally{await f.dispose()}
})

test('650-02: skipping a failed thrill step still imports only the chosen tear results',async()=>{
 const f=await fixture(),base=f.handler()
 let calls=0
 f.setAi(async r=>{
  if(r.phase!=='analyze'||r.kind!=='trope')return base(r)
  if(++calls===1)throw Error('Server Error')
  const u=r.units[0]
  return {artifacts:['SATISFACTION','TEAR'].map((tropeKind,i)=>({id:'trope-'+i,kind:'trope' as const,name:i?'分别':'重逢',text:'合成情节。',facts:{tropeKind},evidence:[{unitId:u.id,quote:u.text.slice(0,10)}],sourceUnitIds:[u.id],origin:'inferred' as const}))}
 })
 try{
  await startTropes(f,['thrill','tear']);const v=await f.settle()
  assert.equal(v.wizard!.step,'import-thrill')
  assert.equal(v.wizard!.tasks[0].state,'failed')
  await f.act('wizard-skip',{step:'import-thrill'});const done=await f.settle()
  assert.equal(done.wizard!.stepState['import-thrill'],'skipped')
  assert.equal(done.wizard!.stepState['import-tear'],'done')
  assert.deepEqual((await f.journal()).artifacts.filter(a=>a.kind==='trope').map(a=>a.facts.tropeKind),['TEAR'])
  assert.equal(calls,2)
 }finally{await f.dispose()}
})

test('650-02: a stale task action leaves in-flight settings connected to their scheduler',async()=>{
 const f=await fixture(),base=f.handler()
 const gate=Promise.withResolvers<void>(),entered=Promise.withResolvers<void>()
 f.setAi(async r=>{
  if(r.phase!=='analyze'||r.kind!=='trope')return base(r)
  entered.resolve();await gate.promise;return {notFound:true}
 })
 try{
  await startTropes(f,['thrill','tear']);await entered.promise
  await assert.rejects(f.act('wizard-task',{op:'skip',taskId:'g-tear'}),/导入任务无效/)
  gate.resolve();const done=await f.settle()
  assert.equal(done.wizard!.stepState['import-thrill'],'done')
  assert.equal(done.wizard!.stepState['import-tear'],'done')
  assert.ok(done.wizard!.tasks.every(t=>t.state==='done'))
 }finally{gate.resolve();await f.dispose()}
})

test('650-02: legacy shared success or skip is terminal for both steps after resume',()=>{
 for(const state of ['done','skipped'] as const){
  const w=emptyWizardState()
  w.step='verify';w.stepState={'detect-world':'skipped','import-world':'done',verify:'waiting'}
  w.tasks=[{id:'g-trope',kind:'settings',settingsKind:'trope',state,attempts:0}]
  if(state==='skipped')w.skipped.push({taskId:'g-trope',label:'g-trope'})
  validateImportWizardState({wizardVersion:1,wizard:w})
  assert.equal(w.step,'verify')
  assert.equal(w.stepState['import-world'],'skipped')
  assert.equal(w.stepState['import-thrill'],state)
  assert.equal(w.stepState['import-tear'],state)
  assert.deepEqual(w.tasks.map(t=>[t.id,t.state]),[['g-thrill',state],['g-tear',state]])
  if(state==='skipped')assert.deepEqual(w.skipped.map(t=>t.taskId),['g-thrill','g-tear'])
 }
})

test('650-02: skip-failed sets the individual setting status to skipped',async()=>{
 const f=await fixture(),base=f.handler()
 f.setAi(async r=>{if(r.phase==='analyze'&&r.kind==='trope')throw Error('Server Error');return base(r)})
 try{
  await startTropes(f,['tear']);await f.settle()
  await f.act('wizard-task',{op:'skip-failed'})
  const v=await f.settle()
  assert.equal(v.wizard!.step,'verify')
  assert.equal(v.wizard!.stepState['import-tear'],'skipped')
  assert.deepEqual(v.wizard!.skipped,[{taskId:'g-tear',label:'泪点'}])
 }finally{await f.dispose()}
})

test('650-02: changing the selected source trope after going back clears earlier artifacts',async()=>{
 const f=await fixture([source('# 爽点\n\n重逢。\n\n# 泪点\n\n分别。','爽点和泪点.md','f-trope')],undefined,{models:{}})
 try{
  await f.act('choose',{mode:'files'});await f.act('wizard-next')
  await f.act('set-title',{title:'合成作品'});await f.act('choose-target');await f.act('wizard-next')
  for(const kind of ['thrill','tear'] as const){
   if(kind==='tear')await f.act('wizard-revise',{to:'kinds'})
   await f.act('select',{selected:['trope'],targets:[],tropeKinds:[kind],infer:false})
   await f.act('wizard-next');const v=await f.settle()
   assert.equal(v.wizard!.step,'verify')
   assert.deepEqual(v.wizard!.tasks.map(t=>t.id),['g-'+kind])
   assert.deepEqual((await f.journal()).artifacts.map(a=>a.facts.tropeKind),[kind==='tear'?'TEAR':'SATISFACTION'])
  }
  assert.equal(f.requests.length,0)
 }finally{await f.dispose()}
})

test('650-02: identically named thrill and tear remain distinct, matching kinds still merge',()=>{
 const trope=(id:string,tropeKind:string)=>({id,kind:'trope' as const,name:'重逢',text:'合成情节',facts:{tropeKind},evidence:[{unitId:id,quote:'重逢'}],sourceUnitIds:[id],origin:'inferred' as const})
 const merged=mergeImportArtifacts([trope('a','SATISFACTION')],[trope('b','TEAR'),trope('c','TEAR')],1)
 assert.deepEqual(merged.artifacts.map(a=>a.id),['a','b'])
 assert.deepEqual(merged.artifacts[1].sourceUnitIds,['b','c'])
 assert.deepEqual(merged.conflicts,[])
})

test('650-02: incoming setting ids cannot replace earlier characters or worlds',async()=>{
 const base=worldsAi(rosterAi()),f=await fixture()
 let character='',world=''
 f.setAi(async r=>{
  if(r.intent==='entity'&&r.kind==='character')character||=entityTarget(r)
  if(r.intent==='entity'&&r.kind==='world')world||=entityTarget(r)
  if(r.phase!=='analyze'||r.kind!=='trope')return base(r)
  const u=r.units[0]
  return {artifacts:[character,world].map((id,index)=>({id,kind:'trope' as const,name:'重逢',text:'合成情节',facts:{tropeKind:index?'TEAR':'SATISFACTION'},evidence:[{unitId:u.id,quote:u.text.slice(0,10)}],sourceUnitIds:[u.id],origin:'inferred' as const}))}
 })
 try{
  await f.act('choose',{mode:'files'});await f.act('wizard-next')
  await f.act('set-title',{title:'合成作品'});await f.act('choose-target');await f.act('wizard-next')
  await f.act('classify',{mode:'ai',consent:true});await f.settle()
  await f.act('select',{selected:['body'],targets:['character','world','trope'],infer:true})
  await f.act('wizard-next',{consent:true});await f.settle()
  await f.act('wizard-next',{consent:true});await toStep(f,'verify')
  const {artifacts}=await f.journal()
  assert.ok(character&&world)
  assert.equal(artifacts.find(a=>a.id===character)?.kind,'character')
  assert.equal(artifacts.find(a=>a.id===world)?.kind,'world')
  assert.equal(new Set(artifacts.map(a=>a.id)).size,artifacts.length)
  assert.deepEqual(artifacts.filter(a=>a.kind==='trope').map(a=>a.facts.tropeKind),['SATISFACTION','TEAR'])
 }finally{await f.dispose()}
})

test('650-02: resuming a published legacy skip preserves the exact stored snapshot and plan hashes',async()=>{
 const {buildPublicationRecordForTest}=await import('../../desktop/service/novel-import-publish')
 const s=JSON.parse(readFileSync('tests/fixtures/novel-import-wizard/legacy-hash.json','utf8')).session as ImportSession
 s.wizardVersion=1
 const w=s.wizard=emptyWizardState()
 w.step='done';w.stepState={'detect-world':'skipped','import-world':'done',verify:'done',done:'running'}
 w.tasks=[{id:'g-trope',kind:'settings',settingsKind:'trope',state:'skipped',attempts:1}]
 w.skipped=[{taskId:'g-trope',label:'g-trope'}]
 s.publication={requestId:s.id,hash:importPlanHash(s)}
 const before=importHash(buildPublicationRecordForTest(s))
 for(let attempt=0;attempt<2;attempt++){
  validateImportWizardState(s)
  assert.equal(importPlanHash(s),s.publication.hash)
  assert.equal(importHash(buildPublicationRecordForTest(s)),before,'an existing publication must verify against the original record')
  assert.deepEqual(w.tasks.map(t=>t.id),['g-thrill','g-tear'])
  assert.equal(w.stepState['import-thrill'],'skipped')
  assert.equal(w.stepState['import-tear'],'skipped')
 }
})
