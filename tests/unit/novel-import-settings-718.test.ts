import assert from 'node:assert/strict'
import {test} from 'node:test'
import type {ImportAiRequest,ImportAiResult,ImportArtifact,ImportSession} from '../../desktop/shared/novel-import'
import {fixture,source,sleep,model,review} from '../helpers/novel-import-wizard-fixture'

/** Use the real wizard scheduler and synthetic model replies only. */
async function styleFixture(legacy=false){
 const body=Array.from({length:12},(_,i)=>`第${i+1}章 篇${i}\n\n清晨钟声${i}。${'风起。'.repeat(160)}\n\n`).join('')
 const f=await fixture([source(body,'正文.txt','f-body')],undefined,legacy?{models:{text:{...model,contextWindow:65536},review}}:{})
 const c=f.controller as unknown as {session:ImportSession;settingsRetries:WeakMap<object,unknown>;executionBudget:(...args:unknown[])=>{characters:number;maxUnits:number}}
 const budget=c.executionBudget.bind(c)
 const base=f.handler(),batches:ImportAiRequest[]=[],originals:ImportArtifact[]=[],missing=new Set<string>()
 let failing=true
 f.setAi(async r=>{
  if(r.kind!=='style'||r.executionLane!=='wizard-settings-v1')return base(r)
  const unit=r.units[0],index=batches.length
  batches.push(r)
  if(failing&&[1,3].includes(index)){missing.add(unit.id);await sleep(10);throw Error('Server Error')}
  if(failing&&!index)return {notFound:true}
  const a:ImportArtifact={id:'entry',kind:'style',name:'合成文风'+unit.start,text:'合成说明。',facts:{},evidence:[{unitId:unit.id,quote:unit.text.slice(0,12)}],sourceUnitIds:[unit.id],origin:'inferred'}
  originals.push(a)
  const result:ImportAiResult={artifacts:[a],settingsRepairs:{droppedEvidence:1,droppedArtifacts:0,clearedReliability:0}}
  return result
 })
 async function start(){
  await f.act('choose',{mode:'files'});await f.act('wizard-next');await f.act('set-title',{title:'合成文风作品'});await f.act('choose-target');await f.act('wizard-next')
  await f.act('classify',{mode:'ai',consent:true});await f.settle()
  await f.act('select',{selected:['body'],targets:['style'],infer:true});await f.act('wizard-next',{consent:true});await f.settle()
  c.executionBudget=(...args)=>({...budget(...args),maxUnits:1})
  await f.act('wizard-next',{consent:true});await f.settle()
  const j=await f.journal()
  assert.equal(j.wizard!.tasks.find(t=>t.settingsKind==='style')?.state,'failed')
  assert.ok(batches.length>4)
  assert.equal(missing.size,2)
  assert.equal(j.artifacts.filter(a=>a.kind==='style').length,0)
  assert.equal(j.wizard!.dropped.filter(d=>d.kind==='settings').length,0)
  failing=false
  return batches.splice(0)
 }
 async function retry(){
  await f.act('wizard-task',{op:'retry-failed'});await f.settle()
  const j=await f.journal()
  assert.equal(j.wizard!.tasks.find(t=>t.settingsKind==='style')?.state,'done')
  return j
 }
 return {f,c,batches,missing,originals,start,retry}
}

test('a failed style task resends only missing packets and adopts all verified entries once in plan order',async()=>{
 const x=await styleFixture()
 try{
  const sent=await x.start()
  x.originals[0].evidence[0].quote='变更后的外部对象'
  const j=await x.retry(),styles=j.artifacts.filter(a=>a.kind==='style')
  assert.deepEqual(x.batches.map(r=>r.units[0].id),[...x.missing])
  assert.deepEqual(styles.map(a=>a.sourceUnitIds[0]),sent.slice(1).map(r=>r.units[0].id))
  assert.equal(new Set(styles.map(a=>a.id)).size,styles.length)
  assert.equal(j.wizard!.dropped.filter(d=>d.kind==='settings').length,1)
  assert.equal(j.wizard!.dropped.find(d=>d.kind==='settings')?.reason,`丢弃 ${styles.length} 条无法定位的原文引文`)
 }finally{await x.f.dispose()}
})

test('a second partial failure keeps previous and newly validated batches for the third attempt',async()=>{
 const x=await styleFixture()
 try{
  const sent=await x.start(),handle=x.f.handler(),ids=[...x.missing]
  x.f.setAi(async r=>{
   if(r.kind==='style'&&r.units[0].id===ids[1]){await sleep(5);throw Error('Server Error')}
   return handle(r)
  })
  await x.f.act('wizard-task',{op:'retry',taskId:'g-style'});await x.f.settle()
  assert.equal((await x.f.journal()).artifacts.filter(a=>a.kind==='style').length,0)
  assert.deepEqual(x.batches.splice(0).map(r=>r.units[0].id),ids.slice(0,1))
  x.f.setAi(handle)
  const j=await x.retry()
  assert.deepEqual(x.batches.map(r=>r.units[0].id),ids.slice(1))
  assert.equal(j.artifacts.filter(a=>a.kind==='style').length,sent.length-1)
 }finally{await x.f.dispose()}
})

test('an implicit empty reply or an invalid quotation never seeds a later retry',async()=>{
 const x=await styleFixture()
 try{
  const handle=x.f.handler()
  x.f.setAi(async r=>{
   const answer=await handle(r)
   if(r.kind==='style'&&answer.notFound)return {}
   if(r.kind==='style'&&answer.artifacts?.length&&r.units[0].id===x.batches[2]?.units[0].id)answer.artifacts[0].evidence[0].quote='不存在的原文'
   return answer
  })
  const sent=await x.start()
  x.f.setAi(handle)
  await x.retry()
  assert.deepEqual(x.batches.map(r=>r.units[0].id),sent.slice(0,4).map(r=>r.units[0].id))
 }finally{await x.f.dispose()}
})

for(const stop of ['skip','pause'] as const)test(`${stop} drops the pending packets and no partial changes are adopted`,async()=>{
 const x=await styleFixture()
 try{
  await x.start()
  const task=x.c.session.wizard!.tasks.find(t=>t.settingsKind==='style')!
  assert.ok(x.c.settingsRetries.has(task))
  if(stop==='skip')await x.f.act('wizard-task',{op:'skip-failed'})
  else await x.f.controller.pauseAll()
  await x.f.settle()
  assert.equal(x.c.settingsRetries.has(task),false)
  assert.equal((await x.f.journal()).artifacts.filter(a=>a.kind==='style').length,0)
 }finally{await x.f.dispose()}
})

test('a small context model keeps the original full-task retry behavior',async()=>{
 const x=await styleFixture(true)
 try{
  const sent=await x.start()
  assert.equal(x.c.session.budgetPolicy,undefined)
  await x.retry()
  assert.deepEqual(x.batches.map(r=>r.units[0].id),sent.map(r=>r.units[0].id))
 }finally{await x.f.dispose()}
})

test('provider authorization failure on a subsequent retry invalidates the pending partial results',async()=>{
 const x=await styleFixture()
 try{
  await x.start()
  const task=x.c.session.wizard!.tasks.find(t=>t.settingsKind==='style')!
  assert.ok(x.c.settingsRetries.has(task))
  x.f.setModels({text:{...model,authRevision:2},review})
  await x.f.act('wizard-task',{op:'retry-failed'});await x.f.settle()
  assert.equal(x.c.settingsRetries.has(task),false)
  assert.equal(x.batches.length,0)
  assert.equal((await x.f.journal()).artifacts.filter(a=>a.kind==='style').length,0)
 }finally{await x.f.dispose()}
})

for(const change of ['task','grant','chapter','model','file'] as const)test(`an identical style task id cannot reuse results after a ${change} change`,async()=>{
 const x=await styleFixture()
 try{
  const sent=await x.start(),s=x.c.session
  if(change==='task')s.wizard!.tasks=structuredClone(s.wizard!.tasks)
  if(change==='grant')s.analysisGrant=structuredClone(s.analysisGrant)
  if(change==='chapter')s.chapters[0].title+='修订'
  if(change==='file')s.files[0].hash='a'.repeat(64)
  if(change==='model'){
   const text={...model,authRevision:2}
   x.f.setModels({text,review})
   s.analysisGrant!.textModel=text
  }
  await x.retry()
  assert.deepEqual(x.batches.map(r=>r.units[0].id),sent.map(r=>r.units[0].id))
 }finally{await x.f.dispose()}
})
