import assert from 'node:assert/strict'
import {test} from 'node:test'
import {fixture,source,model,review,type Ai} from '../helpers/novel-import-wizard-fixture'
import {importStructureCandidateMetadata,localImportStructureDecision,verifiedImportStructureVolumeCuts} from '../../desktop/core/novel-import-structure'
import type {ImportAiRequest,ImportSession} from '../../desktop/shared/novel-import'
import {structureRecovery} from '../../desktop/main/novel-import-structure-retry'

const prose='雨后的屋顶闪着微光，巷子里的人们陆续醒来了。'
const story=(length:number)=>Array.from({length},(_,i)=>'未署名小节 '+i+'\n\n'+prose+'\n\n').join('')
const files=[source(story(12),'校稿.txt','a')]
const classify=(request:ImportAiRequest)=>({classifications:request.units.map(unit=>({unitId:unit.id,kind:'body' as const}))})
const structure=(requests:ImportAiRequest[])=>requests.filter(r=>r.intent==='structure')
const ids=(r:ImportAiRequest)=>r.units.map(u=>u.id)
type Rig=Awaited<ReturnType<typeof fixture>>
async function begin(f:Rig){
 await f.act('choose',{mode:'files'});await f.act('wizard-next');await f.act('choose-target')
 const {view}=await f.act('wizard-next')
 await f.act('classify',{mode:'ai',consent:true,modelKey:view!.recognitionModelKey})
}
const rig=(handler:Ai,inputs=files)=>fixture(inputs,async r=>r.intent==='structure'?handler(r):classify(r))

test('MV4 同一位置先遇网关错误、再遭截断，网关延时重试额度不能重置',async()=>{
 let count=0
 const attempt=structureRecovery(async()=>{
  throw Error(++count===2?'模型输出未完整结束':'模型接口请求失败（HTTP 502）')
 },async()=>assert.fail())
 const f=await rig(async r=>localImportStructureDecision(r.units))
 try{
  await begin(f);await f.settle()
  await assert.rejects(attempt(structure(f.requests)[0].units.slice(0,1)),/HTTP 502/u)
  assert.equal(count,3)
 }finally{await f.dispose()}
})

test('MV4 已结束的临时网关故障只自动重发同一批一次，连续失败可恢复',async()=>{
 const f=await rig(async()=>{throw Error('模型接口请求失败（HTTP 503）')})
 try{
  await begin(f)
  const v=await f.settle(),calls=structure(f.requests)
  assert.equal(v.recognition?.state,'failed')
  assert.equal(calls.length,2)
  assert.deepEqual(ids(calls[0]),ids(calls[1]))
 }finally{await f.dispose()}
})

test('MV4 暂停拆分中的第二批，恢复只发送未完成的候选',async()=>{
 let count=0
 const reached=Promise.withResolvers<void>(),cancel=Promise.withResolvers<never>()
 const f=await rig(async r=>{
  if(++count===1)throw Error('模型输出未完整结束')
  if(count===3){reached.resolve();return cancel.promise}
  return localImportStructureDecision(r.units)
 })
 f.options.cancelAi=async()=>{cancel.reject(Error('已取消'))}
 try{
  await begin(f);await reached.promise
  await f.act('pause')
  const paused=await f.settle(),s=await f.journal()
  assert.equal(paused.recognition?.state,'paused')
  assert.equal(s.structureDraft?.batches.length,1)
  assert.equal(count,3)
  await f.act('resume',{consent:true,modelKey:paused.recognitionModelKey})
  const ready=await f.settle(),calls=structure(f.requests)
  assert.ok(ready.sourceReady&&!ready.recognition)
  assert.equal(calls.length,4)
  assert.deepEqual(ids(calls[2]),ids(calls[3]))
 }finally{await f.dispose()}
})

test('MV4 单批最多 64 项，完整决定按原文顺序提交，不能重复已完成的章节',async()=>{
 const f=await rig(async r=>localImportStructureDecision(r.units),[source(story(175),'校稿.txt','n')])
 try{
  await begin(f);const v=await f.settle()
  assert.ok(v.sourceReady&&!v.recognition)
  const requests=structure(f.requests)
  assert.ok(requests.length>=3&&requests.every(r=>r.units.length<=64))
  const all=requests.flatMap(ids)
  assert.equal(new Set(all).size,all.length)
 }finally{await f.dispose()}
})

test('MV4 缺少候选决定自动分拆；子批已完成后遇 401 停止，显式重试仅补余下范围',async()=>{
 let fail=true,count=0
 const f=await rig(async r=>{
  count++
  if(count===1)return {chapterCuts:[],ignoredStarts:[]}
  if(count===3&&fail)throw Error('HTTP 401')
  return localImportStructureDecision(r.units)
 })
 try{
  await begin(f)
  const failed=await f.settle(),s=await f.journal()
  assert.equal(failed.recognition?.state,'failed')
  assert.equal(s.structureDraft?.batches.length,1)
  const [parent,a,b]=structure(f.requests)
  assert.deepEqual([...ids(a),...ids(b)],ids(parent))
  assert.deepEqual(s.structureDraft.batches[0].unitIds,ids(a))
  assert.equal(count,3)
  await assert.rejects(f.act('resume',{consent:false,modelKey:failed.recognitionModelKey}))
  assert.equal(count,3)
  fail=false
  await f.act('resume',{consent:true,modelKey:failed.recognitionModelKey})
  const ready=await f.settle(),done=await f.journal()
  assert.ok(ready.sourceReady&&!ready.recognition)
  assert.deepEqual(structure(f.requests).slice(3).flatMap(ids),ids(b))
  assert.equal(f.requests.filter(r=>r.intent!=='structure').length,1)
  assert.ok(verifiedImportStructureVolumeCuts(done,done.chapters,files[0].text))
 }finally{await f.dispose()}
})

test('MV4 首次截断后按照候选起点分拆，多文件同位置的目录和题头必须在一起',async()=>{
 let fail=true
 const many=Array.from({length:7},(_,i)=>source('第一章 标题\n远方传来脚步声。'+i+'\n','卷'+i+'/正文.txt','f'+i))
 const f=await rig(async r=>{
  if(fail){fail=false;throw Error('模型输出未完整结束')}
  return {chapterCuts:r.units.filter(u=>importStructureCandidateMetadata(u).source==='heading').map(u=>({candidateId:u.id,start:u.start,title:importStructureCandidateMetadata(u).title})),
   ignoredStarts:r.units.filter(u=>importStructureCandidateMetadata(u).source!=='heading').map(u=>u.start)}
 },many)
 try{
  await begin(f)
  const ready=await f.settle()
  const [parent,...children]=structure(f.requests)
  assert.ok(ready.sourceReady&&!ready.recognition)
  assert.equal(children.length,2)
  assert.deepEqual(children.flatMap(ids),ids(parent))
  assert.notEqual(children[0].units.at(-1)?.start,children[1].units[0].start)
  assert.equal(ready.chapters.length,many.length)
 }finally{await f.dispose()}
})

test('MV4 连续结构异常在五层拆分后停止，不生成未经验证章节',async()=>{
 const f=await rig(async()=>{throw Error('模型未返回可解析的 JSON')},[source(story(64),'分段稿.txt','n')])
 try{
  await begin(f);const v=await f.settle(),s=await f.journal()
  const calls=structure(f.requests)
  assert.deepEqual(calls.map(r=>r.units.length),[64,32,16,8,4,2])
  assert.equal(v.recognition?.structure?.retries,5)
  assert.equal(v.recognition?.state,'failed')
  assert.equal(s.structureDraft?.batches.length,0)
  assert.ok(!s.chapterDetection?.structureDecision)
 }finally{await f.dispose()}
})

test('MV4 第五次拆分后能继续完成所有兄弟批次，已确认项不重复',async()=>{
 let failures=0
 const f=await rig(async r=>{
  if(failures<5){failures++;throw Error('模型输出未完整结束')}
  return localImportStructureDecision(r.units)
 },[source(story(64),'分段稿.txt','n')])
 try{
  await begin(f)
  const ready=await f.settle(),calls=structure(f.requests)
  assert.ok(ready.sourceReady&&!ready.recognition)
  assert.deepEqual(calls.map(r=>r.units.length),[64,32,16,8,4,2,2,4,8,16,32])
  assert.deepEqual(calls.slice(5).flatMap(ids),ids(calls[0]))
 }finally{await f.dispose()}
})

test('MV4 多批共用十次附加请求额度，耗尽时保留所有已完成子批',async()=>{
 const f=await rig(async r=>{
  if(r.units.length===64)throw Error('模型输出未完整结束')
  return localImportStructureDecision(r.units)
 },[source(story(400),'分段稿.txt','n')])
 try{
  await begin(f)
  const failed=await f.settle(),calls=structure(f.requests),s=await f.journal()
  assert.equal(failed.recognition?.state,'failed')
  assert.deepEqual(calls.map(r=>r.units.length),[64,32,32,64,32,32,64,32,32,64,32,32,64,32,32,64])
  assert.equal(failed.recognition?.structure?.retries,10)
  const accepted=s.structureDraft?.batches.flatMap(batch=>batch.unitIds)
  assert.deepEqual(accepted,calls.filter(r=>r.units.length===32).flatMap(ids))
  f.setAi(async r=>localImportStructureDecision(r.units))
  await f.act('resume',{consent:true,modelKey:failed.recognitionModelKey})
  const ready=await f.settle()
  assert.ok(ready.sourceReady&&!ready.recognition)
  assert.deepEqual([...accepted!,...structure(f.requests).slice(calls.length).flatMap(ids)],s.structureDraft!.candidates.map(u=>u.id))
 }finally{await f.dispose()}
})

for(const message of ['HTTP 401','HTTP 429','已取消','预算不足','模型配置或授权已变化','模型未能及时返回识别结果','模型请求失败']){
 test('MV4 不自动重发 '+message,async()=>{
  const f=await rig(async()=>{throw Error(message)})
  try{
   await begin(f);const v=await f.settle()
   assert.ok(['timeout','failed'].includes(v.recognition?.state??''))
   assert.equal(structure(f.requests).length,1)
  }finally{await f.dispose()}
 })
}
test('MV4 模型更换后即使输出截断，也不能向替换模型发送子批',async()=>{
 const f=await rig(async()=>{f.setModels({text:{...model,authRevision:2},review});throw Error('模型输出未完整结束')})
 try{
  await begin(f);const v=await f.settle()
  assert.equal(v.recognition?.state,'failed')
  assert.equal(structure(f.requests).length,1)
 }finally{await f.dispose()}
})
test('MV4 检查点故障位于重试范围外，不能再次请求已拿到回执的批次',async()=>{
 const f=await rig(async r=>localImportStructureDecision(r.units))
 const controller=f.controller as unknown as {checkpoint:(s:ImportSession,epoch:number,fn:()=>void)=>Promise<void>}
 const checkpoint=controller.checkpoint.bind(controller)
 controller.checkpoint=async(s,epoch,fn)=>{
  if(s.structureDraft&&structure(f.requests).length)throw Error('模型输出未完整结束')
  return checkpoint(s,epoch,fn)
 }
 try{
  await begin(f);const v=await f.settle()
  assert.equal(v.recognition?.state,'failed')
  assert.equal(structure(f.requests).length,1)
 }finally{await f.dispose()}
})
