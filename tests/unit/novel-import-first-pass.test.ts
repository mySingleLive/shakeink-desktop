import assert from 'node:assert/strict'
import {test} from 'node:test'
import {fixture,source,model} from '../helpers/novel-import-wizard-fixture'
import {importSourceUnits} from '../../desktop/core/novel-import'
import {proseReviewSamples} from '../../desktop/core/novel-import-prose-review'
import type {ImportAiRequest,ImportView,ImportSession} from '../../desktop/shared/novel-import'

const scene='列车穿过青山，窗外的河流泛着银色的光。女孩收起背包，起身朝餐车走去。“你还记得那次旅行吗？”她轻声问道。他望向远处，树下那条石板路一直通往老房子。等到天边最后一抹霞光消失，他们才终于在漫长的旅途之后重新见到了故乡。'
const novel=(extra='',first=1,kind='star')=>Array.from({length:12},(_,i)=>[
 kind==='star'?'☆、'+(first+i)+' 山路':'第'+(i+first)+'章 山路',
 ...Array.from({length:12},(_,j)=>scene.repeat(2)+(i===9&&j===6?'\n'+extra:'')),
].join('\n\n')).join('\n\n')
const unavailable=()=>Error('模型接口请求失败（HTTP 402）')
const approved=(v:ImportView)=>({mode:'ai',modelKey:v.recognitionModelKey,consent:true})
const success=(r:ImportAiRequest)=>({classifications:r.units.map(u=>({unitId:u.id,kind:'body' as const}))})
async function rig(content=novel()){
 const f=await fixture([source(content,'旅途.txt','f')],async()=>{throw unavailable()})
 await f.act('choose',{mode:'files'});await f.act('wizard-next');await f.act('choose-target');await f.act('wizard-next')
 return {...f,recognize:async()=>{await f.act('classify',approved(await f.view()));return f.settle()}}
}

test('709 明确计费拒绝时独立核实整书，区分来源、允许复核，章节可继续',async()=>{
 const f=await rig()
 try{
  const v=await f.recognize()
  assert.equal(v.phase,'select')
  assert.match(v.localProseNotice!,/余额/)
  assert.ok(v.sourceReady&&!v.infer&&!v.wholeBody&&!v.recognitionIncomplete&&!v.recognitionNeedsStructure)
  assert.equal(v.chapters.length,12)
  assert.deepEqual(f.requests.map(r=>r.units.length),[3])
  const saved=await f.journal()
  assert.equal(saved.chapters.map(c=>c.content).join(''),novel())
  assert.equal(saved.coverage.classify?.length??0,0)
  assert.equal(saved.classificationGrant,undefined)
  await assert.rejects(f.act('classify',{...approved(v),consent:false}))
  await assert.rejects(f.act('classify',{mode:'ai',consent:true}))
  assert.ok((await f.recognize()).localProseNotice)
  f.setAi(async r=>success(r))
  const next=await f.recognize()
  assert.ok(next.sourceReady&&!next.localProseNotice)
  assert.deepEqual(f.requests.map(r=>r.units.length),[3,3,3])
  assert.equal((await f.journal()).coverage.classify.length,saved.units.length)
 }finally{await f.dispose()}
})
test('709 本机确认的书稿可直接进入完整章节树，保留所有原题',async()=>{
 const f=await rig()
 try{
  await f.recognize()
  await f.act('wizard-next')
  const tree=await f.settle()
  assert.equal(tree.wizard?.step,'tree')
  assert.deepEqual(tree.wizard?.structure?.map(c=>c.title),Array.from({length:12},(_,i)=>'☆、'+(i+1)+' 山路'))
  assert.equal(f.requests.length,1)
 }finally{await f.dispose()}
})
test('709 未取样的资料、伪目录和非连续章节不能在服务拒绝时通过',async()=>{
 for(const content of ['●角色卡','「主要角色」','【人物名錄】','故事梗概','書寫筆記','预计时长：一天\n出发时间：六月\n交通工具：火车','附表 | 情节 | 地点','网址 https://example.org/'].map(x=>novel(x)).concat(novel().replace('☆、9','☆、10'),novel('',3,'normal'))){
  const f=await rig(content)
  try{const v=await f.recognize();assert.equal(v.phase,'failed');assert.ok(!v.localProseNotice);assert.match(v.error!,/余额/)}
  finally{await f.dispose()}
 }
})
test('709 模型先给出待定、资料或格式问题时，后续拒绝不能触发独立通过',async()=>{
 for(const kind of ['unknown','character','invalid'] as const){
  const f=await rig()
  try{
   f.setAi(async r=>{
    if(f.requests.length>1)throw unavailable()
    if(kind==='invalid')throw Error('模型未返回可解析的 JSON')
    return {classifications:r.units.map((u,i)=>({unitId:u.id,kind:i===1?kind:'body' as const}))}
   })
   const v=await f.recognize()
   assert.equal(v.phase,'failed')
   assert.ok(!v.localProseNotice)
   if(kind!=='invalid')assert.equal((await f.journal()).units.find(u=>u.id===f.requests[0].units[1].id)?.kind,kind)
  }finally{await f.dispose()}
 }
})
test('709 换模型、文件改变、超时、任意错误文本不能转成本机确认',async()=>{
 for(const mode of ['model','source','timeout','spoof','abort','budget']){
  const f=await rig()
  try{
   f.setAi(async()=>{
    if(mode==='model')f.setModels({text:{...model,authRevision:2}})
    if(mode==='source')f.options.verifySources=async()=>{throw Error('来源文件已变化')}
    if(mode==='timeout')throw Error('模型未能及时返回识别结果，请重试。')
    if(mode==='spoof')throw Error('自定义 HTTP 402 私有诊断')
    if(mode==='abort')throw new DOMException(unavailable().message,'AbortError')
    if(mode==='budget')throw Error('预算不足')
    throw unavailable()
   })
   const v=await f.recognize()
   assert.equal(v.phase,'failed',mode)
   assert.ok(!v.localProseNotice&&!v.error?.includes('私有诊断'))
   assert.ok(!v.sourceReady)
  }finally{await f.dispose()}
 }
})
test('709 普通来源的账户拒绝显示固定原因，不重复发送，也不冒充正文',async()=>{
 const f=await rig('楼上有人在说话。')
 try{
  const v=await f.recognize()
  assert.match(v.error!,/余额/)
  assert.equal(v.phase,'failed');assert.ok(!v.sourceReady)
  assert.equal(f.requests.length,1)
 }finally{await f.dispose()}
})

test('709 复核拒绝和超时不改变已取消的正文选择，不清除已核对内容',async()=>{
 const f=await rig()
 try{
  const ready=await f.recognize()
  await f.act('select',{selected:[],targets:ready.targets,infer:false})
  const again=await f.recognize()
  assert.ok(again.localProseNotice&&again.sourceReady&&!again.selected.includes('body'))
  await f.act('select',{selected:['body'],targets:ready.targets,infer:false})
  f.setAi(async()=>{throw Error('模型未能及时返回识别结果，请重试。')})
  const missed=await f.recognize()
  assert.ok(missed.sourceReady&&missed.selected.includes('body'))
  assert.match(missed.localProseNotice!,/超时/)
  assert.equal(missed.chapters.length,12)
  assert.ok(!(await f.journal()).coverage.classify?.length)
 }finally{await f.dispose()}
})

test('709 首次分类拒绝也不能覆盖已确认的暂停',async()=>{
 let accept!:()=>void,release!:()=>void
 const start=new Promise<void>(ok=>accept=ok),gate=new Promise<void>(ok=>release=ok)
 const f=await rig()
 try{
  f.setAi(async()=>{accept();await gate;throw unavailable()})
  f.options.cancelAi=async()=>release()
  const v=(await f.act('classify',approved(await f.view()))).view!
  await start
  await f.act('pause',{recognitionRunId:v.recognition!.runId})
  const end=await f.settle()
  assert.equal(end.phase,'paused')
  assert.ok(!end.localProseNotice&&!end.sourceReady)
 }finally{release();await f.dispose()}
})

test('709 识别失败仅在完整且未拆分的授权请求中启用本机证据',async()=>{
 for(const code of [401,403,429,503]){
  const f=await rig()
  try{
   f.setAi(async()=>{throw Error('模型接口请求失败（HTTP '+code+'）')})
   const v=await f.recognize()
   assert.ok(v.localProseNotice&&v.sourceReady&&!v.infer)
   assert.equal(f.requests.length,1)
  }finally{await f.dispose()}
 }
})

test('709 未取样章中的装饰资料、作者注记、连续表格全部阻止抽检',()=>{
 for(const extra of ['【作者说】','【作者声明】','【作话】','作者备注','创作后记','剧情介绍','作品介绍','读者留言','◆人物志◆','【读者须知】','（一）角色设定','★★角色表★★','出场人物一览表','【人物信息】','人物小档案','作者感言','【作者留言】','【作者附记】','读者群：12345','写作提纲','内容提要','附表','※ 角色卡 ※','〈人物關係圖〉','〔二〕配角資料','- 【剧情提要】','[1] 出場人物']){
  const file=source(novel(extra),'故事.txt','f')
  const session={files:[file],units:importSourceUnits(file),workingRevision:0} as ImportSession
  assert.equal(proseReviewSamples(session),undefined,extra)
 }
})

test('709 首次拒绝时另一请求刷新过模型，过期的异步结果不能决定本机通过',async()=>{
 let signal!:()=>void,release!:()=>void
 const gotSnapshot=new Promise<void>(ok=>signal=ok),gate=new Promise<void>(ok=>release=ok)
 const f=await rig()
 try{
  const models=f.options.models
  let blocked=false
  f.setAi(async()=>{
   f.options.models=async()=>{
    const latest=await models()
    if(!blocked){blocked=true;signal();await gate}
    return latest
   }
   throw unavailable()
  })
  await f.act('classify',approved(await f.view()))
  await gotSnapshot
  f.setModels({text:{...model,authRevision:2}})
  await f.view()
  release()
  const end=await f.settle()
  assert.equal(end.phase,'failed')
  assert.ok(!end.localProseNotice&&!end.sourceReady)
 }finally{release();await f.dispose()}
})

test('709 本机判定写盘失败，旧的待核验结果仍然完整，不能出现已确认状态',async()=>{
 const f=await rig()
 try{
  const c=f.controller as unknown as {save(s?:ImportSession,notify?:boolean):Promise<void>}
  const save=c.save.bind(c)
  let failed=0
  c.save=async(s,notify)=>{
   if(s?.phase==='select'&&s.chapters.length===12){failed++;throw Error('session write failed')}
   return save(s,notify)
  }
  const end=await f.recognize()
  assert.equal(failed,1)
  assert.equal(end.phase,'failed')
  assert.ok(!end.localProseNotice&&!end.sourceReady)
  assert.ok((await f.journal()).units.every(u=>u.kind==='unknown'))
  assert.equal(f.requests.length,1)
 }finally{await f.dispose()}
})

test('709 首包拒绝的本机来源说明在返回选择页时保留，不能覆盖已冻结的章节树',async()=>{
 const f=await rig()
 try{
  await f.recognize()
  await f.act('wizard-next');await f.settle()
  const v=(await f.act('wizard-back')).view!
  assert.match(v.localProseNotice!,/余额/)
  assert.ok(v.wizard?.structure?.length)
  await assert.rejects(f.act('classify',approved(v)))
  assert.equal(f.requests.length,1)
 }finally{await f.dispose()}
})

test('709 模型拒绝后等待配置刷新期间原文件改变，不得采用先前的全文结果',async()=>{
 const f=await rig()
 try{
  const models=f.options.models
  f.setAi(async()=>{
   f.options.models=async()=>{
    f.options.verifySources=async()=>{throw Error('来源文件已变化')}
    return models()
   }
   throw unavailable()
  })
  const end=await f.recognize()
  assert.equal(end.phase,'failed')
  assert.ok(!end.localProseNotice&&!end.sourceReady)
  assert.match(end.error!,/来源/)
 }finally{await f.dispose()}
})

for(const recheck of [false,true])test('709 主进程计时到期且原请求确认取消，'+(recheck?'保留已核验的原结果':'首次请求保持未分类'),async()=>{
 const f=await rig()
 let cancel!:()=>void
 try{
  if(recheck)await f.recognize()
  Object.assign(f.options,{recognitionTimeoutMs:75,recognitionStopMs:1000})
  let stopped=0
  f.setAi(()=>new Promise((_,reject)=>{cancel=()=>reject(new DOMException('请求已取消','AbortError'))}))
  f.options.cancelAi=async()=>{stopped++;cancel()}
  const end=await f.recognize()
  assert.equal(stopped,1)
  assert.equal(end.sourceReady,recheck)
  assert.equal(end.chapters.length,recheck?12:0)
  if(recheck)assert.match(end.localProseNotice!,/超时/)
  else assert.equal(end.recognition?.state,'timeout')
  assert.ok(!(await f.journal()).coverage.classify?.length)
 }finally{cancel?.();await f.dispose()}
})

test('709 可选复核未确认停止或迟到时，显示等待状态，不计入模型完成',async()=>{
 const f=await rig()
 let finish!:()=>void
 try{
  await f.recognize()
  const delayed=new Promise<void>(resolve=>finish=resolve)
  Object.assign(f.options,{recognitionTimeoutMs:60,recognitionStopMs:30})
  f.setAi(async r=>{await delayed;return success(r)})
  const pending=await f.recognize()
  assert.equal(pending.recognition?.state,'uncertain')
  assert.ok(!pending.sourceReady&&!pending.localProseNotice)
  await assert.rejects(f.act('resume',{consent:true}))
  finish()
  await new Promise(resolve=>setTimeout(resolve,30))
  const late=await f.view()
  assert.ok(!late.sourceReady&&!late.localProseNotice)
  assert.ok(!(await f.journal()).coverage.classify?.length)
 }finally{finish?.();await f.dispose()}
})
