import assert from 'node:assert/strict'
import {test} from 'node:test'
import {fixture,source,allCuts,model,review,sleep} from '../helpers/novel-import-wizard-fixture'
import type {ImportAiResult} from '../../desktop/shared/novel-import'

const prose='第十章 旅程\n路途遥远。\n\n未署名的小节\n\n一直到天亮。'
const start={mode:'ai',consent:true}
const startStructure={...start,structureOnly:true}
async function rig(text=prose){
 const f=await fixture([source(text,'初稿.txt','f')],async r=>r.intent==='structure'?allCuts(r):{
  classifications:r.units.map((u,i)=>({unitId:u.id,kind:i===0?'body':'unknown'})),
 })
 await f.act('choose',{mode:'files'});await f.act('wizard-next');await f.act('choose-target');await f.act('wizard-next')
 return f
}
type Rig=Awaited<ReturnType<typeof rig>>
async function classify(f:Rig){
 await f.act('classify',start)
 return f.settle()
}
async function resolveAll(f:Rig){
 let v=await classify(f)
 const count=v.files[0].unknownCount
 assert.ok(count>0)
 for(let i=0;i<count;i++){
  assert.ok(v.reviewUnit)
  v=(await f.act('wizard-resolve-unit',{...v.reviewUnit,kind:'body'})).view!
 }
 return v
}

test('L02 核对入口定位待确认片段，逐项处理只改变明确选择的单元',async()=>{
 const f=await rig()
 try{
  const before=await classify(f)
  const old=await f.journal(),pending=old.units.filter(u=>u.kind==='unknown')
  assert.ok(pending.length>=2)
  const first=pending[0]
  assert.deepEqual(before.reviewUnit,{fileId:first.fileId,start:first.start,end:first.end})
  const page=(await f.controller.act({id:before.id,type:'read-source',fileId:first.fileId,offset:first.start,limit:first.end-first.start})).source!
  assert.equal(page.text,prose.slice(first.start,first.end))
  assert.ok(page.units.some(u=>u.id===first.id&&u.kind==='unknown'))
  const next=(await f.act('wizard-resolve-unit',{...before.reviewUnit,kind:'excluded'})).view!
  assert.equal(next.reviewUnit?.start,pending[1].start)
  assert.equal(next.files[0].unknownCount,pending.length-1)
  assert.deepEqual((await f.journal()).units,old.units.map(u=>u.id===first.id?{...u,kind:'excluded'}:u))
  const last=(await f.act('wizard-resolve-unit',{...next.reviewUnit,kind:'character'})).view!
  assert.ok(!last.reviewUnit)
  assert.ok(last.selected.includes('character'))
  assert.deepEqual((await f.journal()).units.map(u=>u.kind),['body','excluded','character'])
  assert.equal(f.requests.length,1)
 }finally{await f.dispose()}
})

test('L02 未经完整分类不能直接核对，不能排空最后一项',async()=>{
 const f=await rig('无名手稿。')
 try{
  const initial=await f.view()
  assert.ok(!initial.reviewUnit)
  const unit={fileId:'f',start:0,end:'无名手稿。'.length}
  await assert.rejects(f.act('wizard-resolve-unit',{...unit,kind:'body'}))
  f.setAi(async r=>({classifications:r.units.map(u=>({unitId:u.id,kind:'unknown'}))}))
  const v=await classify(f)
  assert.deepEqual(v.reviewUnit,unit)
  await assert.rejects(f.act('wizard-resolve-unit',{...unit,kind:'excluded'}))
  assert.deepEqual((await f.view()).reviewUnit,unit)
  const confirmed=(await f.act('wizard-resolve-unit',{...unit,kind:'body'})).view!
  assert.ok(confirmed.sourceReady)
  assert.ok(confirmed.selected.includes('body'))
  assert.equal(f.requests.length,1)
 }finally{await f.dispose()}
})

test('L02 旧版本、来源改变、缺少类别、错范围、跳过当前项与重复提交均拒绝且不写入',async()=>{
 const f=await rig()
 try{
  const v=await classify(f),before=await f.journal()
  assert.ok(v.reviewUnit)
  const {start,end}=v.reviewUnit
  const chosen={...v.reviewUnit,kind:'body'}
  for(const change of [
   {id:'007a93ec-3944-47f4-b6e7-7b100e2ff85a'},{revision:v.revision-1},{fileId:'other'},{kind:undefined},{kind:'unknown'},{start:start+1},{end:end-1},
   {start:before.units[0].start,end:before.units[0].end},{start:before.units[2].start,end:before.units[2].end},
  ])await assert.rejects(f.act('wizard-resolve-unit',{...chosen,...change}))
  await assert.rejects(f.act('wizard-keep-local'))
  await assert.rejects(f.act('wizard-next'))
  await assert.rejects(f.act('classify',{...startStructure,modelKey:v.recognitionModelKey}))
  const verify=f.options.verifySources
  f.options.verifySources=async()=>{throw Error('来源发生变化')}
  await assert.rejects(f.act('wizard-resolve-unit',chosen),/来源/u)
  f.options.verifySources=verify
  assert.equal((await f.view()).revision,v.revision)
  assert.deepEqual(await f.journal(),before)
  const confirmed=(await f.act('wizard-resolve-unit',chosen)).view!
  await assert.rejects(f.act('wizard-resolve-unit',chosen))
  assert.equal((await f.view()).revision,confirmed.revision)
  assert.equal(f.requests.length,1)
 }finally{await f.dispose()}
})

test('L02 人工核对后重新分类不得发送已确认的单元',async()=>{
 const f=await rig()
 try{
  const v=await classify(f)
  assert.ok(v.reviewUnit)
  const after=(await f.act('wizard-resolve-unit',{...v.reviewUnit,kind:'body'})).view!
  assert.ok(after.reviewUnit)
  const ids=(await f.journal()).units.filter(u=>u.kind==='unknown').map(u=>u.id)
  assert.equal(ids.length,1)
  f.setAi(async r=>r.intent==='structure'?allCuts(r):{classifications:r.units.map(u=>({unitId:u.id,kind:'body'}))})
  await f.act('classify',{...start,modelKey:after.recognitionModelKey})
  const end=await f.settle()
  assert.deepEqual(f.requests.slice(1).filter(r=>r.intent!=='structure').flatMap(r=>r.units.map(u=>u.id)),ids)
  assert.ok(end.sourceReady)
  assert.equal((await f.journal()).units.map(u=>u.text).join(''),prose)
 }finally{await f.dispose()}
})

test('L02 人工核对中途取消不自动发起后续请求',async()=>{
 const f=await rig()
 try{
  const before=await classify(f)
  assert.ok(before.reviewUnit)
  await f.act('wizard-resolve-unit',{...before.reviewUnit,kind:'body'})
  assert.ok((await f.view()).reviewUnit)
  assert.equal((await f.act('cancel')).view,null)
  assert.equal(f.requests.length,1)
 }finally{await f.dispose()}
})

test('L03 最后一项处理后单独授权卷章，未授权不派发',async()=>{
 const f=await rig()
 try{
  const pending=await resolveAll(f)
  assert.ok(pending.recognitionNeedsStructure)
  assert.ok(!pending.reviewUnit)
  assert.equal(f.requests.length,1)
  const grant={...startStructure,modelKey:pending.recognitionModelKey}
  await assert.rejects(f.act('classify',startStructure))
  await assert.rejects(f.act('classify',{...start,modelKey:pending.recognitionModelKey}))
  await assert.rejects(f.act('classify',{...grant,mode:'local'}))
  await assert.rejects(f.act('classify',{...grant,consent:false}))
  await assert.rejects(f.act('classify',{...grant,revision:pending.revision-1}))
  await assert.rejects(f.act('wizard-next',{consent:true}))
  f.setModels({text:{...model,authRevision:2},review})
  const updated=await f.view()
  assert.notEqual(pending.recognitionModelKey,updated.recognitionModelKey)
  await assert.rejects(f.act('classify',grant))
  assert.equal(f.requests.length,1)
  assert.ok((await f.view()).recognitionNeedsStructure)
  await f.act('classify',{...grant,modelKey:updated.recognitionModelKey})
  const end=await f.settle()
  assert.ok(!end.recognitionNeedsStructure)
  assert.ok(end.sourceReady)
  assert.deepEqual(f.requests.map(r=>r.intent),[undefined,'structure'])
 }finally{await f.dispose()}
})

for(const reason of ['pause','error'] as const){
 test('L03 恢复只继续卷章请求，不再发送分类单元 '+reason,async()=>{
  const f=await rig(),gate=Promise.withResolvers<ImportAiResult>()
  try{
   const pending=await resolveAll(f)
   assert.ok(pending.recognitionNeedsStructure)
   f.setAi(async()=>gate.promise)
   f.options.cancelAi=async()=>gate.reject(new DOMException('cancelled','AbortError'))
   const grant={...startStructure,modelKey:pending.recognitionModelKey}
   await f.act('classify',grant)
   const deadline=Date.now()+3000
   while(f.requests.length===1&&Date.now()<deadline)await sleep(10)
   assert.equal(f.requests[1]?.intent,'structure')
   const running=await f.view()
   assert.equal(running.recognition?.stage,'structure')
   await assert.rejects(f.act('wizard-keep-local'))
   if(reason==='pause')await f.act('pause',{recognitionRunId:running.recognition?.runId})
   else gate.reject(Error('模型请求失败'))
   const interrupted=await f.settle()
   assert.equal(interrupted.recognition?.state,reason==='pause'?'paused':'failed')
   await assert.rejects(f.act('resume',{consent:false}))
   await assert.rejects(f.act('resume',{consent:true}))
   await assert.rejects(f.act('retry',{consent:true}))
   assert.equal(f.requests.length,2)
   f.setAi(async r=>allCuts(r))
   await f.act('resume',{consent:true,modelKey:interrupted.recognitionModelKey})
   const end=await f.settle()
   assert.ok(end.sourceReady&&!end.recognition&&!end.recognitionNeedsStructure)
   assert.equal(end.wizard?.stepState.kinds,'waiting')
   assert.equal(end.wizard?.stepError,undefined)
   assert.deepEqual(f.requests.slice(1).map(r=>r.intent),['structure','structure'])
   assert.equal((await f.journal()).units.map(u=>u.text).join(''),prose)
  }finally{gate.resolve({});await f.dispose()}
 })
}

test('L03 返回核对来源后保持卷章单独授权，不回退到第 5 步',async()=>{
 const f=await rig()
 try{
  await resolveAll(f)
  await f.act('wizard-review-sources')
  await f.act('wizard-next')
  const v=(await f.act('wizard-next')).view!
  assert.ok(v.recognitionNeedsStructure)
  await assert.rejects(f.act('wizard-next',{consent:true}))
  assert.equal(f.requests.length,1)
 }finally{await f.dispose()}
})

test('L03 模型不再可用时保留本地结果，关闭推断并继续至卷章选择',async()=>{
 const f=await rig()
 try{
  const pending=await resolveAll(f)
  assert.ok(pending.recognitionNeedsStructure)
  const units=(await f.journal()).units
  f.setModels({})
  const local=(await f.act('wizard-keep-local')).view!
  assert.ok(!local.recognitionNeedsStructure&&!local.reviewUnit&&local.sourceReady)
  assert.equal(local.infer,false)
  assert.ok(local.selected.includes('body'))
  assert.deepEqual((await f.journal()).units,units)
  await f.act('wizard-next')
  assert.equal((await f.settle()).wizard?.step,'tree')
  assert.equal(f.requests.length,1)
 }finally{await f.dispose()}
})
