import {test} from 'node:test'
import {boundWorldSegments,WorldlineTimeout,WorldlineWork} from '../../desktop/main/novel-import-worldline'
import assert from 'node:assert/strict'
import {fixture,source,linesAi,rosterAi,sleep,timelineCatalog,groupingCatalog,model,type Ai} from '../helpers/novel-import-wizard-fixture'
import type {ImportAiRequest,ImportWizardView} from '../../desktop/shared/novel-import'
process.env.SHAKEINK_LINE_RETRY_UNIT_MS='1'

type Stage='timeline'|'grouping'
const names=(r:ImportAiRequest)=>r.intent==='timeline'?timelineCatalog(r).map(x=>x.chapterIndex):groupingCatalog(r).map(e=>e[1])
async function until(ok:()=>boolean){for(let i=0;i<800;++i){if(ok())return;await sleep(5)}throw Error('未到达预期状态')}
async function setup(wrap:(base:Ai)=>Ai,count=17,perChapter=14,targets=['worldline'],paragraphs=1){
 const text=Array.from({length:count},(_,i)=>'第'+(i+1)+'章 旅途'+i+'\n\n'+('远处传来钟声。'.repeat(52)+'\n\n').repeat(paragraphs)).join('')
 const f=await fixture([source(text,'正文.txt','f-body')],rosterAi()),base=linesAi(f.handler())
 const progress:NonNullable<ImportWizardView['worldProgress']>[]=[]
 Object.assign(f.options,{changed:(v:{wizard?:ImportWizardView})=>{if(v?.wizard?.worldProgress)progress.push({...v.wizard.worldProgress})}})
 f.setAi(wrap(async r=>{
  if(r.phase!=='analyze'||r.intent||r.kind!=='worldline')return base(r)
  const artifacts=r.chapters!.flatMap((c,i)=>{
   const u=r.units.find(u=>u.start<=c.start&&u.end>c.start)
   if(!u)return []
   const start=c.start-u.start
   return Array.from({length:perChapter},(_,k)=>({id:'e-'+i+'-'+k,kind:'worldline' as const,name:'经过'+i+'号桥第'+k+'次',text:'钟声响起。',facts:{lineId:'main',lineName:'主线',timeKind:'unknown',people:'[]',reliability:'客观事实'},evidence:[{unitId:u.id,quote:u.text.slice(start,start+9)}],sourceUnitIds:[u.id],origin:'inferred' as const}))
  })
  return artifacts.length?{artifacts}:{notFound:true}
 }))
 const start=async()=>{
  await f.act('choose',{mode:'files'});await f.act('wizard-next');await f.act('choose-target');await f.act('wizard-next')
  await f.act('classify',{mode:'ai',consent:true});await f.settle()
  await f.act('select',{selected:['body'],targets,infer:true})
  await f.act('wizard-next',{consent:true});await f.settle()
  await f.act('wizard-next',{consent:true})
 }
 const calls=(k:Stage)=>f.requests.filter(r=>r.intent===k)
 return {...f,start,calls,progress}
}
test('711 多批排序和归组逆序返回，按原章顺序归并，进度覆盖每个事件',async()=>{
 let active=0,peak=0
 const f=await setup(base=>async r=>{
  if(r.intent!=='timeline'&&r.intent!=='grouping')return base(r)
  peak=Math.max(peak,++active)
  await sleep([0,'经过0号桥第0次'].includes(names(r)[0])?100:10);active--
  return base(r)
 })
 try{
  await f.start();const v=await f.settle(),j=await f.journal()
  assert.equal(v.wizard!.stepState.worldline,'done',v.wizard!.stepError)
  assert.equal(j.wizard!.worldTimeline?.events,238)
  assert.ok(peak>1&&peak<=4,String(peak))
  for(const stage of ['timeline','grouping'] as const){
   const sent=f.calls(stage).map(names)
   assert.ok(sent.length>1&&sent.every(a=>a.length<=(stage==='timeline'?64:96)))
   assert.equal(sent.flat().length,238)
   const frames=f.progress.filter(p=>p.stage===stage)
   assert.ok(frames.some(p=>p.done>0&&p.done<238&&p.total===238&&p.active>0))
   assert.ok(frames.some(p=>p.done===238&&p.completed===sent.length))
  }
  assert.equal(f.calls('timeline').map(r=>new Set<string|number>(names(r)).size).reduce((x,y)=>x+y),17)
  assert.equal(v.wizard!.worldProgress,undefined)
  const sorted=j.artifacts.filter(a=>a.kind==='worldline').sort((a,b)=>Number(a.facts.timeValue)-Number(b.facts.timeValue))
  assert.deepEqual(sorted.map(a=>a.name),Array.from({length:238},(_,i)=>'经过'+Math.floor(i/14)+'号桥第'+i%14+'次'))
 }finally{await f.dispose()}
})
for(const stage of ['timeline','grouping'] as const)test('711 '+stage+' 单段失败只补失败段，整批通过后才写入',async()=>{
 let live=false
 const f=await setup(base=>async r=>{
  if(r.intent===stage&&names(r)[0]===(stage==='timeline'?0:'经过0号桥第0次')&&!live){await sleep(20);throw Error('模型接口请求失败（HTTP 500）')}
  return base(r)
 })
 try{
  await f.start();let v=await f.settle()
  assert.equal(v.wizard!.stepState.worldline,'failed')
  const j=await f.journal();assert.equal(!!j.wizard!.worldTimeline,stage==='grouping');assert.equal(j.wizard!.worldGrouped,undefined)
  assert.ok(f.progress.some(t=>t.stage===stage&&t.retry===5))
  assert.ok(f.calls(stage).some(r=>names(r)[0]!==names(f.calls(stage)[0])[0]))
  const previous=f.calls(stage).length
  live=true;await f.act('wizard-redetect');v=await f.settle()
  assert.equal(v.wizard!.stepState.worldline,'done',v.wizard!.stepError)
  assert.equal(f.calls(stage).length,previous+1)
  const other=f.calls(stage).filter(r=>names(r)[0]!==names(f.calls(stage)[0])[0]).map(r=>names(r)[0])
  assert.equal(new Set(other).size,other.length)
 }finally{await f.dispose()}
})
test('711 排序和取消同时挂起时限时退出，迟到结果不入账，确认停止后可补发',async()=>{
 let unblock:(()=>void)|undefined,cancelled=0
 const f=await setup(base=>async r=>{
  if(r.intent==='timeline'&&!unblock)await new Promise<void>(resolve=>{unblock=resolve})
  return base(r)
 },3,1)
 Object.assign(f.options,{worldTimeoutMs:90,worldStopMs:40,cancelAi:async()=>{cancelled++;await new Promise(()=>{})}})
 try{
  await f.start();await until(()=>!!unblock||!f.controller.active);assert.ok(unblock,JSON.stringify([(await f.view()).wizard!.step,(await f.view()).wizard!.stepError,f.requests.map(r=>r.intent)]));await sleep(280)
  assert.equal(f.controller.active,0)
  const v=await f.view()
  assert.equal(cancelled,1);assert.match(v.wizard!.stepError!,/超时/);assert.ok(v.wizard!.worldProgress?.uncertain)
  await assert.rejects(f.act('wizard-redetect'),/确认停止/);assert.equal(f.calls('timeline').length,1)
  unblock!();await sleep(20);assert.ok(!(await f.view()).wizard!.worldProgress?.uncertain)
  assert.equal((await f.journal()).wizard!.worldTimeline,undefined)
  await f.act('wizard-redetect');assert.equal((await f.settle()).wizard!.stepState.worldline,'done')
  assert.equal(f.calls('timeline').length,2)
 }finally{unblock?.();await f.dispose()}
})
test('711 目录分段边界、空目录、同章超限和长尾均不漏项或重叠',()=>{
 for(const [stage,limit] of [['timeline',64],['grouping',96]] as const){
  for(const size of [0,1,limit-1,limit,limit+1,2*limit+7]){
   const rows=Array.from({length:size},(_,i)=>i)
   const parts=boundWorldSegments([rows],stage,()=>0)
   assert.equal(parts.length,Math.ceil(size/limit))
   assert.ok(parts.every(p=>p.length<=limit&&p.length))
   assert.deepEqual(parts.flat(),rows)
  }
 }
})
for(const stage of ['timeline','grouping'] as const)test('715 '+stage+' 服务中断但用户未暂停时自动重试五次',async()=>{
 let reject=true
 const f=await setup(base=>async r=>{
  if(r.intent===stage&&reject)throw new DOMException('不可展示的源服务字样','AbortError')
  return base(r)
 },4,1)
 try{
  await f.start();let v=await f.settle()
  assert.equal(v.wizard!.stepState.worldline,'failed')
  assert.match(v.wizard!.stepError!,/中断/);assert.doesNotMatch(v.wizard!.stepError!,/源服务/)
  assert.equal(f.calls(stage).length,6)
  assert.ok(f.progress.some(p=>p.stage===stage&&p.retry===5))
  reject=false;await f.act('wizard-redetect');v=await f.settle()
  assert.equal(v.wizard!.stepState.worldline,'done')
 }finally{await f.dispose()}
})
test('711 跳过未确认停止的排序后，叙事线的重试不受旧请求影响',async()=>{
 let release:(()=>void)|undefined,denied=true
 const f=await setup(base=>async r=>{
  if(r.intent==='timeline')await new Promise<void>(r=>{release=r})
  if(r.kind==='narrative'&&denied)throw Error('模型接口请求失败（HTTP 402）')
  return base(r)
 },4,1,['worldline','narrative'])
 Object.assign(f.options,{worldTimeoutMs:100,worldStopMs:30})
 try{
  await f.start();assert.ok((await f.settle()).wizard!.worldProgress?.uncertain)
  await f.act('wizard-skip',{step:'worldline'});const v=await f.settle()
  assert.equal(v.wizard!.stepState.narrative,'failed')
  denied=false;await f.act('wizard-redetect')
  const after=await f.settle();assert.equal(after.wizard!.stepState.narrative,'done')
  release!();await sleep(10)
  assert.equal((await f.journal()).wizard!.worldTimeline,undefined)
 }finally{release?.();await f.dispose()}
})
test('711 暂停得到确认后保留排序成功段，继续只发剩余批次',async()=>{
 let release:(()=>void)|undefined
 const f=await setup(base=>async r=>{
  if(r.intent==='timeline'&&names(r)[0]===0&&!release)await new Promise<void>(resolve=>{release=resolve})
  return base(r)
 },12,14) // Three 56-event batches, with one held during pause.
 f.options.cancelAi=async()=>{release?.()}
 try{
  await f.start();await until(()=>f.progress.some(p=>p.completed===2))
  const before=f.calls('timeline').length
  await f.act('pause');const paused=await f.settle()
  assert.equal(paused.phase,'paused');assert.equal(paused.wizard!.worldProgress?.completed,2)
  assert.equal((await f.journal()).wizard!.worldTimeline,undefined)
  await f.act('resume',{consent:true})
  assert.equal((await f.settle()).wizard!.stepState.worldline,'done')
  assert.equal(f.calls('timeline').length,before+1)
 }finally{release?.();await f.dispose()}
})
test('711 同一轮并发中先出现瞬态错误，稍后收到额度拒绝，拒绝优先且不继续发送',async()=>{
 const f=await setup(base=>async r=>{
  if(r.intent==='timeline'){
   if(names(r)[0]===0)throw Error('模型接口请求失败（HTTP 500）')
   await sleep(45);throw Error('模型接口请求失败（HTTP 402）')
  }
  return base(r)
 })
 try{
  await f.start();const v=await f.settle()
  assert.equal(v.wizard!.stepState.worldline,'failed');assert.match(v.wizard!.stepError!,/402/)
  assert.ok([3,4].includes(f.calls('timeline').length))
  assert.equal(f.calls('grouping').length,0)
 }finally{await f.dispose()}
})
test('711 首轮提取中的无应答操作可及时暂停，不重复发出未停止的请求',async()=>{
 let release:(()=>void)|undefined
 const f=await setup(base=>async r=>{
  if(!release&&r.kind==='worldline'&&!r.intent)await new Promise<void>(r=>{release=r})
  return base(r)
 },4,1)
 Object.assign(f.options,{worldStopMs:20,cancelAi:async()=>new Promise(()=>{})})
 try{
  await f.start();await until(()=>!!release)
  const paused=await Promise.race([f.act('pause'),sleep(1800).then(()=>undefined)])
  assert.ok(paused?.view?.wizard?.worldProgress?.uncertain)
  assert.notEqual((await f.journal()).runtimePauseProof?.state,'drained')
  await assert.rejects(f.act('resume',{consent:true}),/确认停止/)
  release!();await until(()=>!f.progress.at(-1)?.uncertain)
  await f.act('resume',{consent:true});assert.equal((await f.settle()).wizard!.stepState.worldline,'done')
 }finally{release?.();await f.dispose()}
})
test('711 归组提交前原件改变，拒绝采纳且保留已完成的时间轴',async()=>{
 let edited=false
 const f=await setup(base=>async r=>{
  if(r.intent==='grouping')edited=true
  return base(r)
 },5,1)
 f.options.verifySources=async()=>{if(edited)throw Error('来源文件已变更')}
 try{
  await f.start();assert.equal((await f.settle()).wizard!.stepState.worldline,'failed')
  const j=await f.journal();assert.equal(j.wizard!.worldTimeline?.events,5)
  assert.equal(j.wizard!.worldGrouped,undefined);assert.equal(f.calls('grouping').length,1)
 }finally{await f.dispose()}
})
test('711 排序最后一批返回后撤权，不写入时间轴',async()=>{
 let finalizing=false
 const f=await setup(base=>async r=>{
  if(r.intent==='timeline')finalizing=true
  return base(r)
 },5,1)
 f.options.verifySources=async()=>{if(finalizing)f.setModels({text:{...model,authRevision:99},review:model})}
 try{
  await f.start();const v=await f.settle()
  assert.equal(v.wizard!.stepState.worldline,'failed');assert.equal((await f.journal()).wizard!.worldTimeline,undefined)
  assert.equal(f.calls('grouping').length,0)
 }finally{await f.dispose()}
})
test('711 已被提前拆分结果替代的请求不再阻塞排序，迟到结果不写入',async()=>{
 const work=new WorldlineWork(()=>{})
 let cancels=0,reply:(value:string)=>void=()=>{}
 const provider=new Promise<string>(resolve=>{reply=resolve})
 const watched=work.watch('obsolete',provider,{worldTimeoutMs:1000,cancelAi:async()=>{cancels++;await new Promise(()=>{})}})
 try{
  work.supersede('obsolete')
  await assert.rejects(watched,{name:'AbortError'})
  assert.equal(cancels,1);assert.equal(work.uncertain,false)
  const out=await work.run('timeline','scope',[[1]],()=>{},async()=>({order:[{id:'ok',rank:0}]}),()=>false)
  reply('late');await provider
  assert.deepEqual(out,[{order:[{id:'ok',rank:0}]}])
  assert.equal(work.view()?.completed,1)
 }finally{reply('end')}
})

for(const stage of ['timeline','grouping'] as const)test('712 '+stage+' 已确认超时改发小批，按子段键映射且不重发相邻成功批',async()=>{
 let blocked:string|undefined,cancelled=0,release:()=>void=()=>{}
 const f=await setup(base=>async r=>{
  if(r.intent===stage&&!blocked){
   blocked=r.operationId
   await new Promise<void>(resolve=>{release=resolve})
  }
  if(r.intent==='grouping')return {groups:[],grades:groupingCatalog(r).map(([id])=>[id,'谋划',3] as [string,string,number])}
  return base(r)
 },10,12)
 Object.assign(f.options,{worldTimeoutMs:350,worldStopMs:250,cancelAi:async(id:string)=>{if(id===blocked){cancelled++;release()}}})
 try{
  await f.start();const v=await f.settle(),j=await f.journal()
  assert.equal(v.wizard!.stepState.worldline,'done',v.wizard!.stepError)
  assert.equal(cancelled,1)
  const packets=f.calls(stage).map(names),frames=f.progress.filter(p=>p.stage===stage)
  assert.equal(packets.length,4)
  assert.deepEqual(packets.slice(-2).flat(),packets[0])
  assert.equal(packets.slice(1).flat().length,120)
  const events=j.artifacts.filter(a=>a.kind==='worldline')
  assert.equal(events.length,120);assert.ok(events.every(a=>a.facts.category==='谋划'&&a.facts.importance==='3'))
  assert.ok(frames.every((p,i)=>p.total===120&&(!i||p.done>=frames[i-1].done)))
  assert.equal(frames.at(-1)!.completed,3);assert.equal(frames.at(-1)!.batches,3)
 }finally{release();await f.dispose()}
})
test('712 截断的排序包只拆一次，子包失败后手动恢复不重发另一半',async()=>{
 let broken=true
 const f=await setup(base=>async r=>{
  if(r.intent==='timeline'){
   if(names(r).length>24)throw Error('模型输出未完整结束（length）')
   if(names(r)[0]===2&&broken){await sleep(40);throw Error('模型接口请求失败（HTTP 500）')}
  }
  return base(r)
 },4,12)
 try{
  await f.start();assert.equal((await f.settle()).wizard!.stepState.worldline,'failed')
  assert.equal((await f.journal()).wizard!.worldTimeline,undefined)
  assert.ok(f.progress.some(p=>p.done===24&&p.batches===2))
  broken=false;const before=f.calls('timeline').length
  await f.act('wizard-redetect');assert.equal((await f.settle()).wizard!.stepState.worldline,'done')
  assert.equal(f.calls('timeline').length,before+1)
  assert.equal(f.calls('timeline').filter(r=>names(r)[0]===0).length,2)
 }finally{await f.dispose()}
})
test('712 取消已确认但同轮遇到账户拒绝时不拆分、不重发',async()=>{
 let id:string|undefined,release:()=>void=()=>{}
 const f=await setup(base=>async r=>{
  if(r.intent==='timeline'){
   if(!id){id=r.operationId;await new Promise<void>(resolve=>{release=resolve})}
   else {await sleep(200);throw Error('模型接口请求失败（HTTP 402）')}
  }
  return base(r)
 },10,12)
 Object.assign(f.options,{worldTimeoutMs:350,worldStopMs:250,cancelAi:async(key:string)=>{if(key===id)release()}})
 try{
  await f.start();const v=await f.settle()
  assert.match(v.wizard!.stepError!,/402/);assert.equal(f.calls('timeline').length,2)
 }finally{release();await f.dispose()}
})
test('712 不可拆的事件提取失败只执行五次自动重试，每次附上安全纠错指导',async()=>{
 const hints:string[]=[]
 const f=await setup(base=>async r=>{
  if(r.kind==='worldline'&&!r.intent&&r.phase==='analyze'){
   hints.push(r.instruction??'');throw Error('模型返回结构不完整（不得回传的任意内容）')
  }
  return base(r)
 },1,1)
 try{
  await f.start();const v=await f.settle()
  assert.equal(v.wizard!.stepState.worldline,'failed')
  assert.equal(hints.length,6);assert.ok(hints.slice(1).every(h=>h.includes('evidence')&&!h.includes('不得回传')))
  assert.equal((await f.journal()).coverage.worldline?.length??0,0)
 }finally{await f.dispose()}
})
test('712 两个空章补查有一个返回未找到时，另一批重试不重发已核对单元',async()=>{
 const gaps:string[][]=[]
 const f=await setup(base=>async r=>{
  if(r.kind!=='worldline'||r.intent||r.phase!=='analyze')return base(r)
  const j=await f.journal(),out=await base(r)
  if(j.coverage.worldline?.length!==j.workingUnits!.length){
   const keep=out.artifacts?.filter(a=>!/^经过(2|18)号桥/u.test(a.name))
   return keep?.length?{artifacts:keep}:{notFound:true}
  }
  const ids=r.units.map(u=>u.id);gaps.push(ids)
  if(gaps.length===2){await sleep(60);throw Error('模型接口请求失败（HTTP 500）')}
  return {notFound:true}
 },24,1)
 try{
  await f.start();assert.equal((await f.settle()).wizard!.stepState.worldline,'done')
  // Units may straddle a heading, so two empty chapters can include more than two units.
  assert.ok(gaps.length>=3)
  const ids=gaps.flat(),repeated=ids.filter((id,i)=>ids.indexOf(id)!==i)
  assert.deepEqual(repeated.sort(),[...gaps[1]].sort())
 }finally{await f.dispose()}
})
for(const truncated of [true,false])test('713 单章多单元提取，'+(truncated?'输出截断才缩包':'HTTP 500 重试保留原包')+'，每个来源只采纳一次',async()=>{
 const sent:string[][]=[]
 const f=await setup(base=>async r=>{
  if(r.kind==='worldline'&&!r.intent&&r.phase==='analyze'){
   sent.push(r.units.map(u=>u.id))
   if(sent.length===1)throw Error(truncated?'模型输出未完整结束':'模型接口请求失败（HTTP 500）')
  }
  return base(r)
 },1,1,['worldline'],16)
 try{
  await f.start();const v=await f.settle(),j=await f.journal()
  assert.equal(v.wizard!.stepState.worldline,'done',v.wizard!.stepError)
  assert.ok(sent[0].length>1)
  if(truncated)assert.ok(sent.slice(1).every(ids=>ids.length<sent[0].length))
  else assert.deepEqual(sent.slice(1),[sent[0]])
  assert.deepEqual(sent.slice(1).flat().sort(),[...sent[0]].sort())
  assert.deepEqual([...j.coverage.worldline!].sort(),[...sent[0]].sort())
 }finally{await f.dispose()}
})
test('712 同轮超时和临时错误并存时保留缩包计划，下一轮不重发超时父段',async()=>{
 const work=new WorldlineWork(()=>{}),sent:number[]=[]
 const plan=[Array(60).fill('a'),Array(54).fill('b')]
 const run=()=>work.run('timeline','scope',plan,()=>{},async rows=>{
  sent.push(rows.length)
  if(sent.length===1)throw new WorldlineTimeout(true)
  if(sent.length===2)throw Error('HTTP 500')
  return {order:[]}
 },e=>e instanceof WorldlineTimeout)
 await assert.rejects(run(),/500/u)
 await run()
 assert.deepEqual(sent,[60,54,30,30,54])
 assert.equal(work.view()?.done,114)
})
test('712 超时宽限期收到真实鉴权拒绝，保留错误并禁止拆分',async()=>{
 const work=new WorldlineWork(()=>{}),sent:number[]=[]
 const refuse=Error('模型接口请求失败（HTTP 401）')
 const run=()=>work.run('timeline','one',[Array(48).fill(0)],()=>{},async rows=>{
  sent.push(rows.length)
  const {promise,reject}=Promise.withResolvers<never>()
  return work.watch('a',promise,{worldTimeoutMs:10,worldStopMs:300,cancelAi:async()=>reject(refuse)})
 },()=>true)
 await assert.rejects(run(),/401/u)
 assert.deepEqual(sent,[48])
})
test('712 本地模型实际窗口过小时只缩小范围，无法再拆时不原样重试',async()=>{
 const f=await setup(base=>async r=>{
  if(r.intent==='timeline')throw Error('当前模型上下文预算不足，无法完整处理世界线目录，请增大上下文窗口后重试')
  return base(r)
 },4,10)
 try{
  await f.start();const w=(await f.settle()).wizard!
  assert.equal(w.stepState.worldline,'failed')
  assert.match(w.stepError!,/增大上下文窗口/u)
  const packets=f.calls('timeline').map(names)
  assert.ok(packets.some(rows=>rows.length===10))
  assert.equal(packets.filter(rows=>rows.length===40).length,1)
  assert.equal(new Set(packets.map(rows=>JSON.stringify(rows))).size,packets.length)
  assert.equal((await f.journal()).wizard!.worldTimeline,undefined)
 }finally{await f.dispose()}
})

for(const stage of ['timeline','grouping'] as const)test('713 '+stage+' 账户恢复用第一批待办确认，不重复发送多批',async()=>{
 let reject=true,active=0,peak=0
 const f=await setup(base=>async r=>{
  if(r.intent!==stage)return base(r)
  active++;peak=Math.max(peak,active)
  try{await sleep(45);if(reject)throw Error('模型接口请求失败（HTTP 402）');return await base(r)}
  finally{active--}
 },25,16)
 try{
  await f.start();const v=await f.settle()
  assert.match(v.wizard!.stepError!,/402/);assert.ok(peak>1)
  const n=f.calls(stage).length
  await f.act('wizard-redetect');await f.settle()
  assert.equal(f.calls(stage).length-n,1)
  reject=false;peak=0
  await f.act('wizard-redetect');const after=await f.settle()
  assert.equal(after.wizard!.stepState.worldline,'done',after.wizard!.stepError)
  assert.ok(peak>1)
 }finally{await f.dispose()}
})

for(const [kind,title] of [['narrative','叙事线'],['outline','细纲']] as const)test('713 '+title+' 单批恢复遇到无响应，取消有界、迟到不采纳，确认停止才可继续',async()=>{
 let refused=true,release:(()=>void)|undefined
 const f=await setup(base=>async r=>{
  if(r.kind===kind&&r.phase==='analyze'&&!r.intent){
   if(refused)throw Error('模型接口请求失败（HTTP 402）')
   if(!release)await new Promise<void>(resolve=>{release=resolve})
  }
  return base(r)
 },3,1,[kind])
 Object.assign(f.options,{worldTimeoutMs:kind==='outline'?30000:180,worldStopMs:20,cancelAi:async()=>new Promise(()=>{})})
 try{
  await f.start();assert.match((await f.settle()).wizard!.stepError!,/402/)
  refused=false
  const before=f.requests.length
  await f.act('wizard-redetect');await until(()=>!!release)
  const pending=kind==='outline'?f.act('pause').then(r=>r.view):f.settle()
  const blocked=await Promise.race([pending,sleep(2000).then(()=>undefined)])
  assert.ok(blocked?.wizard?.lineStopPending)
  if(kind==='narrative')assert.match(blocked.wizard.stepError!,/叙事线.*超时/u)
  const action=kind==='outline'?'resume':'wizard-redetect',args=kind==='outline'?{consent:true}:{}
  await assert.rejects(f.act(action,args),/确认停止/u)
  assert.equal(f.requests.length,before+1)
  release!()
  for(let i=0;i<100&&(await f.view()).wizard?.lineStopPending;i++)await sleep(5)
  assert.ok(!(await f.view()).wizard?.lineStopPending)
  assert.ok(!(await f.journal()).artifacts.some(a=>a.kind===kind))
  await f.act(action,args)
  const after=await f.settle()
  assert.equal(after.wizard!.stepState[kind],'done',after.wizard!.stepError)
 }finally{release?.();await f.dispose()}
})

test('713 细纲请求未确认停止时跳过，校验不重新发送细纲，迟到结果无效',async()=>{
 const hold=Promise.withResolvers<void>()
 let sent=0
 const f=await setup(base=>async r=>{
  if(r.kind==='outline'&&r.phase==='analyze'&&!r.intent){sent++;if(sent===1)await hold.promise}
  return base(r)
 },1,1,['outline'])
 Object.assign(f.options,{worldStopMs:15,cancelAi:async()=>new Promise(()=>{})})
 try{
  await f.start();await until(()=>sent===1)
  const paused=await f.act('pause');assert.ok(paused.view!.wizard!.lineStopPending)
  await f.act('wizard-skip',{step:'outline'});const after=await f.settle()
  assert.equal(after.wizard!.step,'verify')
  assert.equal(after.wizard!.stepState.outline,'skipped')
  assert.equal(sent,1)
  hold.resolve();await sleep(70)
  assert.ok(!(await f.journal()).artifacts.some(a=>a.kind==='outline'))
  assert.ok(!(await f.view()).wizard?.verify?.repairable)
 }finally{hold.resolve();await f.dispose()}
})

for(const gap of [false,true])test('714 世界线'+(gap?'空章补查':'提取')+'超时已确认结束，仅缩小未完成单元，迟到成功不入账',async()=>{
 const sent:string[][]=[],hold=Promise.withResolvers<void>()
 let id='',cancelled=0
 const f=await setup(base=>async r=>{
  if(r.kind!=='worldline'||r.phase!=='analyze'||r.intent)return base(r)
  if(gap&&!id){
   const j=await f.journal()
   if(j.coverage.worldline?.length!==j.workingUnits!.length){
    const keep=(await base(r)).artifacts?.filter(a=>!a.name.startsWith('经过0号桥'))
    return keep?.length?{artifacts:keep}:{notFound:true}
   }
  }
  sent.push(r.units.map(u=>u.id))
  if(!id){
   id=r.operationId
   await hold.promise
   const reply=await base(r)
   for(const a of reply.artifacts??[])a.name='迟到事件'
   return reply
  }
  return base(r)
 },gap?12:1,1,['worldline'],gap?7:16)
 Object.assign(f.options,{worldTimeoutMs:250,worldStopMs:200,cancelAi:async(key:string)=>{if(key===id){cancelled++;hold.resolve()}}})
 try{
  await f.start();const v=await f.settle(),j=await f.journal()
  assert.equal(cancelled,1)
  assert.equal(v.wizard!.stepState.worldline,'done',v.wizard!.stepError)
  assert.equal(sent.length,3)
  assert.ok(sent[0].length>1&&sent.slice(1).every(batch=>batch.length<sent[0].length))
  assert.deepEqual(sent.slice(1).flat().sort(),[...sent[0]].sort())
  assert.deepEqual([...j.coverage.worldline].sort(),j.workingUnits!.map(u=>u.id).sort())
  assert.ok(!j.artifacts.some(a=>a.name==='迟到事件'))
 }finally{hold.resolve();await f.dispose()}
})

for(const mode of ['single','unsettled','denied','filtered'] as const)test('715 世界线提取超时确认后可重试，取消未确认或账户拒绝时禁止补发 '+mode,async()=>{
 const hold=Promise.withResolvers<void>()
 let id='',calls=0,size=0
 const f=await setup(base=>async r=>{
  if(r.kind==='worldline'&&!r.intent&&r.phase==='analyze'){
   calls++;id=r.operationId;size=r.units.length
   if(calls===1)await hold.promise
   else throw Error(mode==='filtered'?'模型服务因内容过滤未返回本批结果，已保留其他结果。':'模型请求超时')
  }
  return base(r)
 },1,1,['worldline'],mode==='single'?1:16)
 Object.assign(f.options,{worldTimeoutMs:200,worldStopMs:80,cancelAi:async(key:string)=>{
  if(key!==id||mode==='unsettled')return
  if(mode==='denied')hold.reject(Error('模型接口请求失败（HTTP 402）'))
  else if(mode==='filtered')hold.reject(Error('模型服务因内容过滤未返回本批结果，已保留其他结果。'))
  else hold.resolve()
 }})
 try{
  await f.start();const v=await f.settle()
  assert.equal(calls,mode==='single'||mode==='filtered'?6:1);assert.equal(size===1,mode==='single')
  assert.equal(v.wizard!.stepState.worldline,'failed')
  assert.match(v.wizard!.stepError!,mode==='denied'?/402/u:mode==='filtered'?/内容过滤/u:/超时/u)
  assert.equal(!!v.wizard!.worldProgress?.uncertain,mode==='unsettled')
  if(mode==='unsettled')await assert.rejects(f.act('wizard-redetect'),/确认停止/u)
  hold.resolve();await sleep(30)
  assert.ok(!(await f.journal()).coverage.worldline?.length)
 }finally{hold.resolve();await f.dispose()}
})

test('714 已确认超时等待同轮请求结算，另一批额度拒绝时不发送子批',async()=>{
 const held=Promise.withResolvers<void>(),other=Promise.withResolvers<void>()
 const sent:string[]=[]
 const f=await setup(base=>async r=>{
  if(r.kind==='worldline'&&!r.intent&&r.phase==='analyze'){
   sent.push(r.operationId)
   if(sent.length===1)await held.promise
   else if(sent.length===2)await other.promise
  }
  return base(r)
 },2,1,['worldline'],12)
 Object.assign(f.options,{worldTimeoutMs:250,worldStopMs:500,cancelAi:async(key:string)=>{
  if(key===sent[0]){
   held.resolve()
   await sleep(40)
   other.reject(Error('模型接口请求失败（HTTP 402）'))
  }
 }})
 try{
  await f.start();const v=await f.settle()
  assert.equal(sent.length,2)
  assert.equal(v.wizard!.stepState.worldline,'failed')
  assert.match(v.wizard!.stepError!,/402/u)
  assert.ok(!(await f.journal()).coverage.worldline?.length)
 }finally{held.resolve();other.resolve();await f.dispose()}
})

test('713 世界线提取多次输出中断后，剩余轮次仍缩小失败范围，单元成功后不重复提交',async()=>{
 const sent:string[][]=[],accepted:string[]=[],busy=new Set<string>()
 let peak=0
 const f=await setup(base=>async r=>{
  if(r.kind!=='worldline'||r.intent||r.phase!=='analyze')return base(r)
  const ids=r.units.map(u=>u.id)
  sent.push(ids);busy.add(r.operationId);peak=Math.max(peak,busy.size)
  try{
   await sleep(20)
   if(ids.length>1)throw Error('模型输出未完整结束')
   accepted.push(ids[0]);return await base(r)
  }finally{busy.delete(r.operationId)}
 },1,1,['worldline'],42)
 try{
  await f.start()
  const v=await f.settle(),j=await f.journal()
  assert.ok(sent[0].length>8)
  assert.equal(v.wizard!.stepState.worldline,'done',v.wizard!.stepError)
  assert.ok(peak>1&&peak<=31)
  assert.deepEqual([...accepted].sort(),j.workingUnits!.map(u=>u.id).sort())
  assert.deepEqual([...j.coverage.worldline].sort(),[...accepted].sort())
  assert.equal(new Set(sent.map(a=>a.join(','))).size,sent.length)
 }finally{await f.dispose()}
})

test('716 世界线原范围过滤五次重试后仅留下缺口，已采纳事件继续排序归组',async()=>{
 let rejected='',calls=0
 const f=await setup(base=>async r=>{
  if(r.kind==='worldline'&&!r.intent&&r.phase==='analyze'){
   if(!rejected)rejected=r.units[0].id
   if(r.units.some(u=>u.id===rejected)){calls++;await sleep(30);throw Error('模型服务因内容过滤未返回本批结果，已保留其他结果。')}
  }
  return base(r)
 },8,1)
 try{
  await f.start();const v=await f.settle(),j=await f.journal()
  assert.equal(v.wizard!.stepState.worldline,'done',v.wizard!.stepError)
  assert.equal(calls,6)
  const blocked=j.workingUnits!.find(u=>u.id===rejected)!
  const verified=j.chapters.filter(c=>c.start<blocked.start||c.start>=blocked.end).length
  assert.ok(verified>0&&verified<8)
  assert.equal(j.wizard!.worldTimeline?.events,verified)
  assert.equal(j.wizard!.worldGrouped?.graded,verified)
  assert.ok(v.wizard!.dropped.some(d=>d.kind==='lineGap'&&d.label==='世界线提取'&&/1 个正文单元/.test(d.reason)))
  assert.ok(j.coverage.worldline.length&&!j.coverage.worldline.includes(rejected))
  await f.act('wizard-revise',{to:'tree'})
  const reset=await f.journal()
  assert.equal(reset.wizard!.lineFiltered,undefined)
  assert.ok(!reset.wizard!.dropped.some(d=>d.kind==='lineGap'))
 }finally{await f.dispose()}
})

test('715 余额恢复首包被过滤只重试该包，不解锁并发',async()=>{
 let mode='denied',sent=0
 const f=await setup(base=>async r=>{
  if(r.kind==='worldline'&&r.phase==='analyze'&&!r.intent){
   sent++
   if(mode==='denied')throw Error('模型接口请求失败（HTTP 402）')
   if(mode==='filtered')throw Error('模型服务因内容过滤未返回本批结果，已保留其他结果。')
  }
  return base(r)
 },12,1)
 try{
  await f.start();assert.match((await f.settle()).wizard!.stepError!,/402/u)
  mode='filtered';sent=0
  await f.act('wizard-redetect')
  const v=await f.settle()
  assert.match(v.wizard!.stepError!,/内容过滤/u)
  assert.equal(sent,6);assert.ok(!(await f.journal()).coverage.worldline?.length)
  mode='ready';await f.act('wizard-redetect')
  const after=await f.settle()
  assert.equal(after.wizard!.stepState.worldline,'done',after.wizard!.stepError)
 }finally{await f.dispose()}
})

test('716 暂停恢复时不再发已拒绝的正文，其余事件自动排序并注明缺口',async()=>{
 let refused='',count=0,release=false
 const hold=Promise.withResolvers<void>()
 const f=await setup(base=>async r=>{
  if(r.kind==='worldline'&&r.phase==='analyze'&&!r.intent){
   if(!refused)refused=r.units[0].id
   if(r.units.some(u=>u.id===refused)){count++;throw Error('模型服务因内容过滤未返回本批结果，已保留其他结果。')}
   if(!release)await hold.promise
  }
  return base(r)
 },12,1)
 Object.assign(f.options,{cancelAi:async()=>hold.resolve()})
 try{
  await f.start();await until(()=>count>0);await sleep(80)
  await f.act('pause');release=true
  await f.act('resume',{consent:true})
  const v=await f.settle()
  assert.equal(count,1)
  assert.equal(v.wizard!.stepState.worldline,'done',v.wizard!.stepError);assert.ok(v.wizard!.dropped.some(d=>d.kind==='lineGap'))
  const j=await f.journal()
  assert.ok(j.coverage.worldline.length&&!j.coverage.worldline.includes(refused))
 }finally{hold.resolve();await f.dispose()}
})

test('716 部分受限世界线无需手动重试或跳过，继续叙事线、细纲、校验及保存',async()=>{
 let withheld='',refusals=0
 const f=await setup(base=>async r=>{
  if(r.kind==='worldline'&&r.phase==='analyze'&&!r.intent){
   withheld||=r.units[0].id
   if(r.units.some(u=>u.id===withheld)){refusals++;throw Error('模型服务因内容过滤未返回本批结果，已保留其他结果。')}
  }
  return base(r)
 },12,1,['worldline','narrative','outline'])
 try{
  await f.start()
  const v=await f.settle(),j=await f.journal()
  assert.equal(v.wizard!.step,'verify',v.wizard!.stepError)
  assert.equal(refusals,6)
  assert.equal(j.chapters.length,12)
  assert.ok(!j.coverage.worldline.includes(withheld))
  const blocked=j.workingUnits!.find(u=>u.id===withheld)!
  const verified=j.chapters.filter(c=>c.start<blocked.start||c.start>=blocked.end).length
  assert.ok(verified>0&&verified<12)
  assert.equal(j.wizard!.worldTimeline?.events,verified)
  assert.equal(j.wizard!.worldGrouped?.graded,verified)
  for(const k of ['worldline','narrative','outline'] as const)assert.equal(v.wizard!.stepState[k],'done')
  assert.ok(j.artifacts.some(a=>a.kind==='narrative'))
  assert.equal(j.artifacts.filter(a=>a.kind==='outline').length,12)
  assert.equal(v.wizard!.dropped.filter(d=>d.kind==='lineGap').length,1)
  assert.equal('lineFiltered' in v.wizard!,false)
  await f.act('wizard-next')
  const done=await f.settle()
  assert.equal(done.phase,'completed',done.error)
  assert.ok(done.wizard!.dropped.some(d=>d.kind==='lineGap'&&/模型过滤/.test(d.reason)&&/章/.test(d.reason)))
  const saved=await f.journal()
  assert.deepEqual(saved.artifacts.filter(a=>a.kind==='worldline'),j.artifacts.filter(a=>a.kind==='worldline'))
  assert.equal(saved.workingProse,j.workingProse)
  assert.deepEqual(saved.chapters,j.chapters.map((c,i)=>({...c,outline:'第'+i+'章细纲'})))
 }finally{await f.dispose()}
})

test('716 空章补查过滤不抹掉已核对的正文或其他章节事件',async()=>{
 let calls=0
 const f=await setup(base=>async r=>{
  if(r.kind==='worldline'&&!r.intent&&r.phase==='analyze'&&r.units[0].start===0){
   if(++calls===1){
    const keep=(await base(r)).artifacts?.filter(a=>!a.name.startsWith('经过0号桥'))
    return keep?.length?{artifacts:keep}:{notFound:true}
   }
   throw Error('模型服务因内容过滤未返回本批结果，已保留其他结果。')
  }
  return base(r)
 },12,1,['worldline'],7)
 try{
  await f.start();const v=await f.settle(),j=await f.journal()
  assert.equal(calls,7)
  assert.equal(v.wizard!.step,'verify',v.wizard!.stepError)
  assert.equal(j.coverage.worldline.length,j.workingUnits!.length)
  assert.equal(j.wizard!.worldTimeline?.events,11)
  assert.ok(v.wizard!.dropped.some(d=>d.kind==='lineGap'&&d.label==='世界线补查'&&/第 1 章/.test(d.reason)),JSON.stringify(v.wizard!.dropped))
 }finally{await f.dispose()}
})
for(const stage of ['timeline','grouping'] as const)test('716 '+stage+' 部分拒绝只应用已返回的分段，保留未处理事件并注明范围',async()=>{
 let rejected=0,rows=0
 const f=await setup(base=>async r=>{
  if(r.intent===stage&&names(r)[0]===(stage==='timeline'?0:'经过0号桥第0次')){
   rejected++;rows=names(r).length
   throw Error('模型服务因内容过滤未返回本批结果，已保留其他结果。')
  }
  return base(r)
 },20,26)
 try{
  await f.start();const v=await f.settle(),j=await f.journal()
  assert.equal(v.wizard!.step,'verify',v.wizard!.stepError)
  assert.equal(rejected,6)
  const events=j.artifacts.filter(a=>a.kind==='worldline')
  assert.equal(events.length,520)
  assert.equal(j.wizard!.worldTimeline?.events,stage==='timeline'?520-rows:520)
  assert.equal(events.filter(a=>a.facts.timeKind==='unknown').length,stage==='timeline'?rows:0)
  assert.equal(j.wizard!.worldGrouped?.graded,520-rows)
  assert.ok(v.wizard!.dropped.some(d=>d.kind==='lineGap'&&d.label===(stage==='timeline'?'世界线排序':'世界线归组')&&d.reason.includes(rows+' 个事件')))
 }finally{await f.dispose()}
})

test('715 世界线过滤后在第 5 次重试成功，保留同一模型、范围及指令',async()=>{
 const sent:ImportAiRequest[]=[]
 const f=await setup(base=>async r=>{
  if(r.phase==='analyze'&&r.kind==='worldline'&&!r.intent&&sent.push(r)<=5)
   throw Error('模型服务因内容过滤未返回本批结果，已保留其他结果。')
  return base(r)
 },1,1,['worldline'],16)
 try{
  await f.start();const v=await f.settle()
  assert.equal(v.wizard!.stepState.worldline,'done',v.wizard!.stepError)
  assert.ok(sent[0].units.length>1)
  assert.equal(sent.length,6);assert.equal(new Set(sent.map(r=>r.operationId)).size,6)
  for(const r of sent){assert.deepEqual(r.units,sent[0].units);assert.equal(r.instruction,sent[0].instruction);assert.deepEqual(r.models,sent[0].models)}
  assert.deepEqual([...new Set(f.progress.flatMap(p=>p.stage==='extract'&&p.retry?[p.retry]:[]))],[1,2,3,4,5])
  assert.ok(f.progress.filter(p=>p.stage==='timeline').every(p=>!p.retry))
 }finally{await f.dispose()}
})

for(const stage of ['timeline','grouping'] as const)test('715 '+stage+' 结构错误拆包与原段共用每个事件最多 6 次请求',async()=>{
 let target:string|number|undefined
 const f=await setup(base=>async r=>{
  if(r.intent===stage){
   const ids:(string|number)[]=names(r)
   target??=ids[0]
   if(ids.includes(target))throw Error('模型输出未完整结束')
  }
  return base(r)
 },32,1)
 try{
  await f.start();const v=await f.settle()
  assert.equal(v.wizard!.stepState.worldline,'failed')
  const sent:(string|number)[][]=f.calls(stage).map(names)
  assert.ok(sent.some(rows=>rows.length<sent[0].length))
  assert.equal(sent.filter(rows=>rows.includes(target!)).length,6)
  assert.ok(sent[0].every(id=>sent.filter(rows=>rows.includes(id)).length<=6))
 }finally{await f.dispose()}
})

for(const kind of ['worldline','narrative'] as const)test('715 '+kind+' 单单元确认取消后自动恢复，不采用迟到的成功结果',async()=>{
 let calls=0,cancelled=0
 const hold=Promise.withResolvers<void>()
 const f=await setup(base=>async r=>{
  if(r.phase==='analyze'&&r.kind===kind&&!r.intent&&++calls===1){
   await hold.promise;return {notFound:true}
  }
  return base(r)
 },1,1,kind==='narrative'?['worldline','narrative']:['worldline'])
 Object.assign(f.options,{worldTimeoutMs:220,worldStopMs:250,cancelAi:async()=>{cancelled++;hold.resolve()}})
 try{
  await f.start();const v=await f.settle(),j=await f.journal()
  assert.equal(calls,2);assert.equal(cancelled,1)
  assert.equal(v.wizard!.stepState[kind],'done',v.wizard!.stepError)
  assert.ok(j.artifacts.some(a=>a.kind===kind))
 }finally{hold.resolve();await f.dispose()}
})

for(const stage of ['timeline','grouping'] as const)test('716 '+stage+' 过滤后暂停恢复不再自动重发该段，保留已有事件并继续',async()=>{
 const previous=process.env.SHAKEINK_LINE_RETRY_UNIT_MS
 process.env.SHAKEINK_LINE_RETRY_UNIT_MS='2000'
 let calls=0
 const f=await setup(base=>async r=>{
  if(r.intent===stage){calls++;throw Error('模型服务因内容过滤未返回本批结果，已保留其他结果。')}
  return base(r)
 },3,1)
 try{
  await f.start()
  await until(()=>f.progress.some(p=>p.stage===stage&&p.retry===2))
  assert.equal(calls,2)
  await f.act('pause');await f.settle()
  process.env.SHAKEINK_LINE_RETRY_UNIT_MS='1'
  await f.act('resume',{consent:true})
  const v=await f.settle()
  assert.equal(calls,2)
  assert.equal(v.wizard!.step,'verify',v.wizard!.stepError)
  assert.ok(v.wizard!.dropped.some(d=>d.kind==='lineGap'&&d.reason.includes('3 个事件')))
  const j=await f.journal()
  assert.equal(j.artifacts.filter(a=>a.kind==='worldline').length,3)
  assert.equal(j.wizard!.worldTimeline?.events,stage==='timeline'?undefined:3)
  assert.equal(j.wizard!.worldGrouped,undefined)
  assert.equal(f.calls(stage).length,2)
 }finally{process.env.SHAKEINK_LINE_RETRY_UNIT_MS=previous;await f.dispose()}
})

test('716 同轮过滤耗尽与额度拒绝并发时先报额度，恢复后仅重发欠费批次',async()=>{
 const keys:string[]=[],count=new Map<string,number>()
 let ready=false
 const f=await setup(base=>async r=>{
  if(r.kind==='worldline'&&r.phase==='analyze'&&!r.intent){
   const id=r.units[0].id
   if(!keys.includes(id))keys.push(id)
   const n=(count.get(id)??0)+1;count.set(id,n)
   if(!ready&&keys.indexOf(id)<2){
    if(n===6&&id===keys[1]){await sleep(40);throw Error('模型接口请求失败（HTTP 402）')}
    throw Error('模型服务因内容过滤未返回本批结果，已保留其他结果。')
   }
  }
  return base(r)
 },16,1)
 try{
  await f.start()
  const failed=await f.settle()
  assert.match(failed.wizard!.stepError!,/402/)
  assert.equal(count.get(keys[0]),6)
  assert.equal(count.get(keys[1]),6)
  ready=true;await f.act('wizard-redetect')
  const v=await f.settle(),j=await f.journal()
  assert.equal(v.wizard!.step,'verify',v.wizard!.stepError)
  assert.equal(count.get(keys[0]),6)
  assert.equal(count.get(keys[1]),7)
  assert.ok(!j.coverage.worldline.includes(keys[0])&&j.coverage.worldline.includes(keys[1]))
  assert.ok(j.wizard!.lineFiltered?.worldline?.includes(keys[0]))
 }finally{await f.dispose()}
})

test('716 若最终一轮是网络错误，不能用更早的过滤代替当前错误',async()=>{
 let withheld='',calls=0
 const f=await setup(base=>async r=>{
  if(r.kind==='worldline'&&r.phase==='analyze'&&!r.intent){
   withheld||=r.units[0].id
   if(r.units[0].id===withheld)throw Error(++calls<6?'模型服务因内容过滤未返回本批结果，已保留其他结果。':'模型接口请求失败（HTTP 503）')
  }
  return base(r)
 },12,1)
 try{
  await f.start()
  const v=await f.settle()
  assert.equal(calls,6)
  assert.equal(v.wizard!.stepState.worldline,'failed')
  assert.match(v.wizard!.stepError!,/503/)
  assert.ok(!v.wizard!.dropped.some(d=>d.kind==='lineGap'))
 }finally{await f.dispose()}
})

for(const part of ['extract','timeline'] as const)test('716 '+part+' 先过滤后断网，暂停恢复不误记为缺口也不重复发受限内容',async()=>{
 const previous=process.env.SHAKEINK_LINE_RETRY_UNIT_MS
 process.env.SHAKEINK_LINE_RETRY_UNIT_MS='2000'
 let calls=0,key=''
 const f=await setup(base=>async r=>{
  if(r.kind==='worldline'&&r.phase==='analyze'&&(part==='extract'?!r.intent:r.intent==='timeline')){
   key||=r.units[0]?.id??'timeline'
   if(part==='timeline'||r.units[0]?.id===key)
    throw Error(++calls===1?'模型服务因内容过滤未返回本批结果，已保留其他结果。':'模型接口请求失败（HTTP 503）')
  }
  return base(r)
 },12,1)
 try{
  await f.start()
  await until(()=>f.progress.some(p=>p.stage===part&&p.retry===2))
  await f.act('pause');await f.settle()
  process.env.SHAKEINK_LINE_RETRY_UNIT_MS='1'
  await f.act('resume',{consent:true})
  const v=await f.settle()
  assert.equal(calls,2)
  assert.equal(v.wizard!.stepState.worldline,'failed')
  assert.ok(!v.wizard!.dropped.some(d=>d.kind==='lineGap'))
  assert.equal((await f.journal()).wizard!.worldTimeline,undefined)
 }finally{process.env.SHAKEINK_LINE_RETRY_UNIT_MS=previous;await f.dispose()}
})
