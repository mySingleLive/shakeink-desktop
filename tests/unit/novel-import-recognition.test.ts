import {test} from 'node:test'
import assert from 'node:assert/strict'
import {fixture,source,model,review,allCuts,sleep} from '../helpers/novel-import-wizard-fixture'
import type {ImportAiRequest,ImportAiResult,ImportView} from '../../desktop/shared/novel-import'
import * as store from '../../src/lib/desktop/novel-import'

const bare=(text='风停了。\n\n远山在雨中。',id='f')=>source(text,'初稿.txt',id)
const body=(r:ImportAiRequest):ImportAiResult=>r.intent==='structure'?allCuts(r):{classifications:r.units.map(u=>({unitId:u.id,kind:'body'}))}
const start={mode:'ai',consent:true}
async function rig(files=[bare()]){
 const f=await fixture(files,async r=>body(r))
 Object.assign(f.options,{recognitionStopMs:35})
 await f.act('choose',{mode:'files'});await f.act('wizard-next');await f.act('choose-target');await f.act('wizard-next')
 return f
}
async function until(predicate:()=>boolean|Promise<boolean>){
 const end=Date.now()+3000
 while(!await predicate()){if(Date.now()>end)assert.fail('没有按期进入预期状态');await sleep(10)}
}
function bounded<T>(task:Promise<T>,ms=1500){
 let timer:ReturnType<typeof setTimeout>
 return Promise.race([task,new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('操作超出等待上限')),ms)})]).finally(()=>clearTimeout(timer))
}

test('R01/R02 分批暂停后保留已确认批次与选择，继续识别只重做未完成部分',async()=>{
 const f=await rig([bare('风雨。'.repeat(60000)),source('人物设定\n山客','角色.txt','role')])
 const hold=Promise.withResolvers<ImportAiResult>()
 try{
  await f.act('select',{selected:[],targets:[],infer:false})
  f.setAi(async r=>f.requests.length===2?hold.promise:{classifications:r.units.map(u=>({unitId:u.id,kind:u.fileId==='role'?'character':'body'}))})
  f.options.cancelAi=async()=>hold.reject(Error('已取消'))
  const first=(await f.act('classify',start)).view!
  assert.equal(first.phase,'recognizing')
  assert.equal(first.wizard!.stepState.kinds,'running')
  await until(()=>f.requests.length===2)
  const v=await f.view(),p=v.recognition!
  assert.equal(p.state,'running');assert.equal(p.done,f.requests[0].units.length)
  assert.equal(p.total,v.files.reduce((n,file)=>n+file.unitCount,0))
  await sleep(15);assert.equal((await f.view()).recognition!.lastProgressAt,p.lastProgressAt)
  await assert.rejects(f.act('classify',start));await assert.rejects(f.act('wizard-back'))
  await assert.rejects(f.act('wizard-use-body',{confirm:true}))
  await f.act('pause');const paused=(await f.view()).recognition!
  assert.equal(paused.state,'paused');await sleep(20);assert.equal((await f.view()).recognition!.elapsedMs,paused.elapsedMs)
  await assert.rejects(f.act('resume',{consent:false}))
  assert.equal(f.requests.length,2)
  await f.act('resume',{consent:true});const res=await f.settle()
  assert.equal(res.recognition,undefined);assert.equal(res.sourceReady,true)
  assert.equal(res.wizard!.stepState.kinds,'waiting');assert.deepEqual(res.selected,['body'])
  const completed=new Set(f.requests[0].units.map(u=>u.id))
  assert.ok(f.requests.length>2);assert.ok(!f.requests.slice(2).flatMap(r=>r.units).some(u=>completed.has(u.id)))
 }finally{hold.resolve({});await f.dispose()}
})

test('R03 已处理不等于分类成功，重发只覆盖未知片段，过滤排除项',async()=>{
 const f=await rig([bare('风停了。\n\n远山在雨中。\n\n田野。')])
 try{
  await f.act('set-range',{fileId:'f',kind:'excluded',start:0,end:6})
  const views:ImportView[]=[]
  Object.assign(f.options,{changed:(v:ImportView|null)=>{if(v)views.push(v)}})
  f.setAi(async r=>({classifications:r.units.map((u,i)=>({unitId:u.id,kind:i===0?'unknown':'body'}))}))
  await f.act('classify',start)
  const first=await f.settle()
  assert.ok(first.recognitionIncomplete);assert.ok(!first.sourceReady)
  assert.ok(views.some(v=>v.recognition?.total===2&&v.recognition.done===2))
  assert.ok(!first.canUseWholeBody);await assert.rejects(f.act('wizard-next'))
  f.setAi(async r=>body(r));await f.act('classify',start)
  const last=await f.settle()
  assert.deepEqual(f.requests[1].units.map(u=>u.id),[f.requests[0].units[0].id])
  assert.ok(last.sourceReady);assert.ok(!last.recognitionIncomplete);assert.equal(last.wizard!.stepState.kinds,'waiting')
  await f.act('pause');assert.equal((await f.view()).phase,'select')
 }finally{await f.dispose()}
})

for(const error of [Error('模型请求失败'),new DOMException('非本次暂停','AbortError')]){
 test('R04 '+error.name+' 可恢复，成功后清理步骤失败标记',async()=>{
  const f=await rig()
  try{
   f.setAi(async()=>{throw error});await f.act('classify',start)
   const v=await f.settle()
   assert.equal(v.phase,'failed');assert.equal(v.recognition?.state,'failed')
   f.setAi(async r=>body(r));await f.act('resume',{consent:true})
   const result=await f.settle()
   assert.equal(result.wizard!.stepState.kinds,'waiting')
   assert.equal(result.wizard!.stepError,undefined);assert.ok(result.sourceReady)
  }finally{await f.dispose()}
 })
}

for(const kind of ['timeout','pause','record','cancelOnly','delete'] as const){
 test('R04–06 限时结束 '+kind+'，未退出前不派发，迟到回执不污染当前会话',async()=>{
  const f=await rig(),pending=Promise.withResolvers<ImportAiResult>(),cancel=Promise.withResolvers<void>()
  let cancelCalls=0
  try{
   if(kind==='record')Object.assign(f.options,{writeRuntime:async()=>{throw Error('无法写入')}})
   if(kind==='timeout')Object.assign(f.options,{recognitionTimeoutMs:75})
   f.setAi(async()=>pending.promise)
   f.options.cancelAi=async()=>{cancelCalls++;if(kind==='cancelOnly')pending.reject(Error('已取消'));return cancel.promise}
   await f.act('classify',start)
   await until(()=>f.requests.length===1)
   if(kind==='pause'||kind==='delete'||kind==='cancelOnly')await bounded(f.act('pause'))
   await until(()=>cancelCalls>0)
   await until(async()=>['failed','paused'].includes((await f.view()).phase))
   const stopped=await f.view()
   if(kind==='cancelOnly'){assert.equal(stopped.recognition?.state,'paused');return}
   assert.equal(stopped.recognition?.state,'uncertain')
   await assert.rejects(f.act('resume',{consent:true}))
   await assert.rejects(f.act('wizard-review-sources'))
   await assert.rejects(f.act('select',{selected:[],targets:[],infer:false}))
   assert.equal(f.requests.length,1)
   if(kind==='delete'){
    await bounded(f.act('cancel'))
    const next=(await f.act('choose',{mode:'files'})).view!
    pending.reject(Error('迟到故障'));await sleep(50)
    const latest=await f.view();assert.equal(latest.id,next.id);assert.equal(latest.revision,next.revision);assert.ok(!latest.error)
    return
   }
   assert.notEqual((await f.journal()).runtimePauseProof?.state,'drained')
   pending.resolve(body(f.requests[0]))
   const state=kind==='timeout'?'timeout':kind==='pause'?'paused':'failed'
   await until(async()=>(await f.view()).recognition?.state===state)
   assert.equal((await f.view()).files[0].unknownCount,2)
   Object.assign(f.options,{writeRuntime:undefined,recognitionTimeoutMs:3000})
   f.setAi(async r=>body(r));await f.act('resume',{consent:true})
   assert.ok((await f.settle()).sourceReady)
  }finally{pending.resolve({});cancel.resolve();await f.dispose()}
 })
}

test('R07 当前版本号相同，模型改变需要重新授权',async()=>{
 const f=await rig()
 try{
  const old=await f.view()
  assert.ok(old.recognitionModelKey)
  f.setModels({text:{...model,authRevision:2},review})
  const now=await f.view();assert.equal(now.revision,old.revision)
  await assert.rejects(f.act('classify',{...start,modelKey:old.recognitionModelKey}),/模型/)
  assert.equal(f.requests.length,0)
  f.setAi(async()=>{throw Error('模型请求失败')})
  await f.act('classify',{...start,modelKey:now.recognitionModelKey});await f.settle()
  f.setModels({text:model,review})
  await assert.rejects(f.act('resume',{consent:true,modelKey:now.recognitionModelKey}),/模型/)
  assert.equal(f.requests.length,1)
 }finally{await f.dispose()}
})
test('R08 单份全未知 TXT 二次确认，复验原件，仅修改副本，关闭推断',async()=>{
 const f=await rig()
 try{
  const before=await f.view();assert.ok(before.canUseWholeBody)
  await assert.rejects(f.act('wizard-use-body'))
  await assert.rejects(f.controller.act({id:before.id,revision:0,type:'wizard-use-body',confirm:true}))
  f.options.verifySources=async()=>{throw Error('来源发生变化')}
  await assert.rejects(f.act('wizard-use-body',{confirm:true}),/来源/)
  assert.deepEqual((await f.view()).selected,[])
  f.options.verifySources=async()=>{}
  const v=(await f.act('wizard-use-body',{confirm:true})).view!
  assert.equal(v.infer,false);assert.ok(v.wholeBody);assert.ok(v.sourceReady);assert.ok(v.selected.includes('body'))
  assert.equal((await f.journal()).units.map(u=>u.text).join(''),bare().text)
  await assert.rejects(f.act('wizard-use-body',{confirm:true}))
  await f.act('wizard-next');assert.equal((await f.view()).wizard?.step,'tree');assert.equal(f.requests.length,0)
 }finally{await f.dispose()}
})
test('R08 返回文件、无模型可用，拒绝多份、非 TXT、未确认编码或已有分类/排除',async()=>{
 for(const files of [[bare(),bare('山水','g')],[{...bare(),format:'md' as const}],[source('山水','正文.txt','f')],[bare()]]){
  const f=await rig(files)
  try{
   if(files[0].name===bare().name&&files[0].format==='txt'&&files.length===1)await f.act('set-range',{fileId:'f',start:0,end:6,kind:'excluded'})
   assert.ok(!(await f.view()).canUseWholeBody);await assert.rejects(f.act('wizard-use-body',{confirm:true}))
  }finally{await f.dispose()}
 }
 const f=await rig()
 try{
  f.setModels({})
  await f.act('wizard-review-sources');assert.equal((await f.view()).wizard!.step,'files')
  await f.act('wizard-next');await f.act('wizard-next')
  await f.act('wizard-use-body',{confirm:true});assert.ok((await f.view()).sourceReady)
 }finally{await f.dispose()}
 const unconfirmed=await fixture([{...bare(),requiresEncodingConfirmation:true}])
 try{await unconfirmed.act('choose',{mode:'files'});await assert.rejects(unconfirmed.act('wizard-next'));await assert.rejects(unconfirmed.act('wizard-use-body',{confirm:true}))}finally{await unconfirmed.dispose()}
})

test('R07/R09 绑定点击时会话，清理过期忙碌提示，保留业务错误，拒绝旧查询回执',async()=>{
 const f=await rig(),initial=await f.view(),original=globalThis.window
 const hold=Promise.withResolvers<{view:ImportView}>(),sent:string[]=[]
 const state=store.useNovelImportStore
 try{
  Object.assign(globalThis,{window:{desktop:{novelImport:async(a:{type:string})=>{sent.push(a.type);return hold.promise}}}})
  state.setState({view:initial,open:true,error:'导入正在处理，请先暂停'})
  const action=store.mutateNovelRecognition(initial,{type:'classify',...start,mode:'ai'})
  state.setState({view:{...initial,id:'new'}})
  assert.equal(await action,null);assert.deepEqual(sent,[])
  state.setState({view:initial})
  const update=store.refreshNovelRecognition(initial.id)
  hold.resolve({view:{...initial,revision:initial.revision+1,phase:'select',sourceReady:true}})
  assert.equal(await update,true);assert.equal(state.getState().error,null)
  state.setState({error:'保留其他问题'})
  await store.refreshNovelRecognition(initial.id);assert.equal(state.getState().error,'保留其他问题')
  state.setState({view:{...initial,id:'new'}})
  await store.refreshNovelRecognition(initial.id);assert.equal(state.getState().view?.id,'new')
 }finally{Object.assign(globalThis,{window:original});await f.dispose()}
})

test('R04 状态查询发现任务丢失时停止等待，允许继续',async()=>{
 const f=await rig()
 const controller=f.controller as unknown as {launchRecognition:()=>void}
 const launch=controller.launchRecognition
 try{
  controller.launchRecognition=()=>{}
  await f.act('classify',start)
  const stalled=await f.view()
  assert.equal(stalled.recognition?.state,'failed')
  assert.equal(stalled.wizard?.stepState.kinds,'failed')
  controller.launchRecognition=launch
  await f.act('resume',{consent:true})
  assert.ok((await f.settle()).sourceReady)
 }finally{await f.dispose()}
})

test('R02/R06 重复暂停不能抢先解锁，返回文件保留新识别的正文',async()=>{
 const f=await rig([bare('风雨。'.repeat(60000))]),pending=Promise.withResolvers<ImportAiResult>()
 const phases:string[]=[]
 try{
  Object.assign(f.options,{recognitionStopMs:190,changed:(v:ImportView|null)=>{if(v)phases.push(v.phase)}})
  f.setAi(async r=>f.requests.length===2?pending.promise:body(r))
  await f.act('classify',start);await until(()=>f.requests.length===2)
  const v=await f.view()
  const pause=f.act('pause',{recognitionRunId:v.recognition!.runId})
  await until(async()=>(await f.view()).recognition?.state==='pausing')
  await f.act('pause',{recognitionRunId:v.recognition!.runId})
  await pause
  assert.ok(!phases.includes('failed'))
  pending.resolve({});await until(async()=>(await f.view()).recognition?.state==='paused')
  await f.act('wizard-review-sources')
  assert.ok((await f.view()).selected.includes('body'))
 }finally{pending.resolve({});await f.dispose()}
})

for(const first of ['pause','commit'] as const){
 test('R06 卷章结果提交与暂停交叉，先到者生效 '+first,async()=>{
  const f=await rig([bare('第十章 旅程\n路途遥远。\n\n未署名的小节\n\n一直到天亮。')])
  const gate=Promise.withResolvers<void>(),entered=Promise.withResolvers<void>()
  const c=f.controller as unknown as {commitCandidate:(...args:unknown[])=>Promise<void>}
  const commit=c.commitCandidate.bind(c)
  const views:ImportView[]=[]
  Object.assign(f.options,{changed:(v:ImportView|null)=>{if(v)views.push(v)}})
  try{
   if(first==='commit'){
    c.commitCandidate=async(...args)=>{entered.resolve();await gate.promise;await commit(...args)}
   }else{
    f.setAi(async r=>{if(r.intent==='structure'){entered.resolve();await gate.promise}return body(r)})
    f.options.cancelAi=async()=>gate.resolve()
   }
   const v=(await f.act('classify',start)).view!
   await bounded(entered.promise)
   assert.ok(views.some(v=>v.recognition?.stage==='structure'))
   const pause=f.controller.act({type:'pause',id:v.id,revision:v.revision,recognitionRunId:v.recognition!.runId})
   if(first==='commit'){await sleep(20);gate.resolve()}
   const result=(await bounded(pause)).view!
   if(first==='pause'){
    assert.equal(result.recognition?.state,'paused')
    await f.act('resume',{consent:true})
   }else assert.equal(result.phase,'select')
   const end=await f.settle()
   assert.equal(end.phase,'select');assert.ok(end.sourceReady);assert.equal(end.recognition,undefined)
   assert.ok(!views.some(v=>v.phase==='failed'))
   assert.equal(f.requests.filter(r=>r.intent==='structure').length,first==='pause'?2:1)
  }finally{gate.resolve();await f.dispose()}
 })
}

test('F9 识别失败不显示看似内部消息的提供商原文',async()=>{
 const f=await rig()
 try{
  f.setAi(async()=>{throw Error('模型请求失败，正文片段敏感测试标识')})
  await f.act('classify',start)
  const v=await f.settle()
  assert.equal(v.phase,'failed')
  assert.doesNotMatch(JSON.stringify(v),/敏感测试标识/)
  assert.match(v.wizard!.stepError!,/重试/)
 }finally{await f.dispose()}
})
