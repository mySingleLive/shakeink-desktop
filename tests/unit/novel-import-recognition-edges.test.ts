import assert from 'node:assert/strict'
import {test} from 'node:test'
import {fixture,model,source} from '../helpers/novel-import-wizard-fixture'
import type {ImportAiRequest,ImportSession} from '../../desktop/shared/novel-import'

async function recognize(f:Awaited<ReturnType<typeof fixture>>){
 await f.act('choose',{mode:'files'})
 await f.act('wizard-next')
 await f.act('choose-target')
 await f.act('wizard-next')
 const v=await f.view()
 await f.act('classify',{mode:'ai',consent:true,modelKey:v.recognitionModelKey})
 return f.settle()
}

const partial=(text:string)=>fixture([source(text,'初稿.txt','f')],async request=>({
 classifications:request.units.map((u,i)=>({unitId:u.id,kind:i===0?'body':'unknown'})),
}))

test('L02 排除最后一段实质内容时，不能把仅存的空白算作有效正文',async()=>{
 const f=await partial('\n\n还有正文。')
 try{
  const view=await recognize(f),before=await f.journal()
  assert.deepEqual(before.units.map(u=>[u.kind,u.text.trim().length]),[['body',0],['unknown',5]])
  assert.ok(view.reviewUnit)
  await assert.rejects(f.act('wizard-resolve-unit',{...view.reviewUnit,kind:'excluded'}),/至少保留/u)
  assert.deepEqual(await f.journal(),before)
  const pending=await f.view()
  assert.equal(pending.revision,view.revision)
  assert.deepEqual(pending.reviewUnit,view.reviewUnit)
  const confirmed=(await f.act('wizard-resolve-unit',{...view.reviewUnit,kind:'body'})).view!
  assert.ok(confirmed.sourceReady)
  assert.equal(f.requests.length,1)
 }finally{await f.dispose()}
})

test('L03 选择本地卷章后再打开推断，进入卷章选择时不重新分类已核对的片段',async()=>{
 const f=await partial('第十章 旅程\n路途遥远。\n\n未署名的小节\n\n一直到天亮。')
 try{
  let view=await recognize(f)
  assert.equal(view.files[0].unknownCount,2)
  for(let i=0;i<2;i++){
   assert.ok(view.reviewUnit)
   view=(await f.act('wizard-resolve-unit',{...view.reviewUnit,kind:'body'})).view!
  }
  assert.ok(view.recognitionNeedsStructure)
  const local=(await f.act('wizard-keep-local')).view!
  assert.equal(local.infer,false)
  assert.ok(local.selected.includes('body')&&local.targets.length>0)
  const confirmed=await f.journal()
  await f.act('select',{selected:local.selected,targets:local.targets,infer:true})
  assert.equal((await f.view()).infer,true)
  await f.act('wizard-next',{consent:true})
  const next=await f.settle()
  assert.equal(next.wizard?.step,'tree')
  assert.ok(next.sourceReady)
  assert.equal(f.requests.length,1)
  assert.deepEqual((await f.journal()).units,confirmed.units)
  assert.deepEqual(next.chapters,local.chapters)
 }finally{await f.dispose()}
})

test('L02 仅配置小上下文文本模型时，第二批失败后恢复不重发已成功的首批',async()=>{
 const f=await fixture([source('山路。'.repeat(15000),'初稿.txt','f')],undefined,{
  models:{text:{...model,contextWindow:16000}},
 })
 try{
  f.setAi(async request=>{
   if(f.requests.length===2)throw Error('模型请求失败')
   return {classifications:request.units.map(u=>({kind:'body',unitId:u.id}))}
  })
  const failed=await recognize(f)
  assert.equal(failed.phase,'failed')
  assert.equal(f.requests.length,2)
  const completed=f.requests[0].units.map(u=>u.id)
  assert.ok(completed.length>0)
  assert.equal(failed.recognition?.done,completed.length)
  const checkpoint=await f.journal()
  assert.equal(checkpoint.budgetPolicy,undefined)
  assert.deepEqual(checkpoint.coverage.classify,completed)
  await f.act('resume',{consent:true,modelKey:failed.recognitionModelKey})
  const end=await f.settle()
  assert.ok(end.sourceReady)
  assert.equal(end.phase,'select')
  const sent=f.requests.slice(2).filter(r=>!r.intent).flatMap(r=>r.units.map(u=>u.id))
  assert.deepEqual(sent,checkpoint.units.slice(completed.length).map(u=>u.id))
 }finally{await f.dispose()}
})

const paragraphs=(n=16)=>[source('清晨，河对岸的山脊落下一片影子。\n\n'.repeat(n),'初稿.txt','f-body')]
const truncated='模型输出未完整结束',invalidJson='模型未返回可解析的 JSON'
const ids=(r:ImportAiRequest)=>r.units.map(u=>u.id)
const batches=(f:Awaited<ReturnType<typeof fixture>>)=>f.requests.filter(r=>!r.intent)

for(const message of [truncated,invalidJson])test('P3 首批失败后在同一授权内拆分，完整确认且不重复提交 '+message,async()=>{
 const f=await fixture(paragraphs(7))
 const success=f.handler()
 let first=true
 f.setAi(async r=>{
  if(first){first=false;throw Error(message)}
  return success(r)
 })
 try{
  const ready=await recognize(f),requests=batches(f)
  assert.ok(ready.sourceReady&&!ready.recognition)
  assert.deepEqual(requests.map(r=>r.units.length),[7,4,3])
  assert.deepEqual(requests.slice(1).flatMap(ids),ids(requests[0]))
  assert.deepEqual((await f.journal()).coverage.classify,ids(requests[0]))
 }finally{await f.dispose()}
})

test('P3 两类错误共用五次拆分额度，部分成功后重新授权只补未确认片段',async()=>{
 const input=paragraphs(64),f=await fixture(input)
 const success=f.handler()
 let failures=0
 f.setAi(async r=>{
  if(!r.intent&&r.units.at(-1)!.end===input[0].text.length)throw Error(++failures%2?truncated:invalidJson)
  return success(r)
 })
 try{
  const failed=await recognize(f),requests=batches(f)
  assert.equal(failed.phase,'failed')
  assert.deepEqual(requests.map(r=>r.units.length),[64,32,32,16,16,8,8,4,4,2,2])
  const all=ids(requests[0])
  assert.deepEqual((await f.journal()).coverage.classify,all.slice(0,62))
  assert.equal(failed.recognition?.done,62)
  f.setAi(async r=>{
   if(!r.intent&&r.units.length>1)throw Error(truncated)
   return success(r)
  })
  await f.act('resume',{consent:true,modelKey:failed.recognitionModelKey})
  const ready=await f.settle()
  assert.ok(ready.sourceReady&&!ready.recognition)
  const retries=batches(f).slice(requests.length)
  assert.deepEqual(retries.map(ids),[all.slice(62),[all[62]],[all[63]]])
  assert.deepEqual((await f.journal()).coverage.classify,all)
 }finally{await f.dispose()}
})

test('P3 第五次二分后成功，所有子批在同一轮内完整确认',async()=>{
 const f=await fixture(paragraphs(64))
 const accept=f.handler()
 let failures=0
 f.setAi(async r=>{
  if(!r.intent&&failures<5)throw Error(++failures%2?invalidJson:truncated)
  return accept(r)
 })
 try{
  const ready=await recognize(f),sent=batches(f)
  assert.ok(ready.sourceReady&&!ready.recognition)
  assert.deepEqual(sent.map(r=>r.units.length),[64,32,16,8,4,2,2,4,8,16,32])
  assert.deepEqual(sent.slice(5).flatMap(ids),ids(sent[0]))
  assert.deepEqual((await f.journal()).coverage.classify,ids(sent[0]))
 }finally{await f.dispose()}
})

test('P3 多个顶层批次共享一次授权的二分额度，不在新批次重置',async()=>{
 const f=await fixture([source('山路。'.repeat(50000),'初稿.txt','f-body')],undefined,{
  models:{text:{...model,contextWindow:16000}},
 })
 const success=f.handler(),accepted:string[]=[]
 let attemptedEnd=0,failures=0
 f.setAi(async r=>{
  if(!r.intent){
   const end=r.units.at(-1)!.end
   if(end>attemptedEnd){
    attemptedEnd=end
    failures++
    throw Error(invalidJson)
   }
   accepted.push(...ids(r))
  }
  return success(r)
 })
 try{
  const end=await recognize(f)
  assert.equal(end.phase,'failed')
  assert.equal(failures,6)
  assert.equal(batches(f).length,16)
  assert.equal(new Set(accepted).size,accepted.length)
  assert.deepEqual((await f.journal()).coverage.classify,accepted)
 }finally{await f.dispose()}
})

test('P3 持续截断最多五次二分，单片立即停止',async()=>{
 for(const n of [64,1]){
  const f=await fixture(paragraphs(n),async()=>{throw Error(truncated)})
  try{
   const end=await recognize(f)
   assert.equal(end.phase,'failed')
   assert.deepEqual(batches(f).map(r=>r.units.length),n===1?[1]:[64,32,16,8,4,2])
  }finally{await f.dispose()}
 }
})

test('P3 其他失败和取消不能按截断重试，即使含相同字样',async()=>{
 for(const error of [new DOMException(truncated,'AbortError'),new DOMException(invalidJson,'TimeoutError'),
  Error('模型未能及时返回识别结果，请重试。'),Error('模型接口请求失败（HTTP 401）'),Error('模型接口请求失败（HTTP 429）'),
  Error('请重新允许发送本次导入范围'),Error(truncated+'，请重试')]){
  const f=await fixture(paragraphs(),async()=>{throw error})
  try{
   const end=await recognize(f)
   assert.equal(end.phase,'failed')
   assert.equal(f.requests.length,1,error.message)
  }finally{await f.dispose()}
 }
})

test('P3 分类回执到达后检查点写盘失败不能再次请求',async()=>{
 const f=await fixture(paragraphs())
 const controller=f.controller as unknown as {checkpoint:(s:ImportSession,epoch:number,fn:()=>void)=>Promise<void>}
 const save=controller.checkpoint.bind(controller)
 controller.checkpoint=async(s,epoch,fn)=>{
  if(f.requests.length)throw Error(truncated)
  return save(s,epoch,fn)
 }
 try{
  const end=await recognize(f)
  assert.equal(end.phase,'failed')
  assert.equal(f.requests.length,1)
 }finally{await f.dispose()}
})
