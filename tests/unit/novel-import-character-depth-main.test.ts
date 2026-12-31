import assert from 'node:assert/strict'
import {test} from 'node:test'
import {fixture,source,model,review,rosterAi,toRoster,entityTarget,SYNTHETIC_BIG_FIVE} from '../helpers/novel-import-wizard-fixture'
import type {ImportAiRequest,ImportAiResult,ImportSession,ImportUnit} from '../../desktop/shared/novel-import'

// docs/615 cases CD-M*: a synthetic book where the protagonist needs six segments (no real novel text).
const roles={沈砚:'PROTAGONIST',林舟:'SUPPORTING',顾三:'ANTAGONIST',白鹭:'SUPPORTING',杜衡:'SUPPORTING'} as const
const minors=Array.from({length:40},(_,i)=>'路人'+'子丑寅卯辰巳午未申酉'[i%10]+'东南西北'[Math.floor(i/10)])
function book(){
 let text='第一部 甲卷\n\n'
 for(let i=0;i<200;i++){
  if(i%20===0)text+=`第${i/20+1}章 合成章${i/20+1}\n\n`
  const names=['沈砚',...(i%10===0?['林舟']:[]),...(i%20===5?['顾三']:[]),...(i%40===7?['白鹭']:[]),...(i===3||i===150?['杜衡']:[]),...(i<40?[minors[i]]:[])]
  text+=names.join('与')+'在北城相见。'+'风'.repeat(880)+'。\n\n'
 }
 return text
}
const big={...model,contextWindow:262144},bigReview={...review,contextWindow:262144},BUDGET=16384
const roster=(r:ImportAiRequest):ImportAiResult=>({roster:[...Object.keys(roles),...minors].flatMap(name=>{const unit=r.units.find(u=>u.text.includes(name));return unit?[{name,aliases:[],roleType:(roles as Record<string,'PROTAGONIST'|'SUPPORTING'|'ANTAGONIST'>)[name]??'SUPPORTING',evidence:{unitId:unit.id,quote:name}}]:[]})})
const nameOf=(r:ImportAiRequest)=>r.entities!.find(e=>e.id===entityTarget(r))!.name
function profile(r:ImportAiRequest,extra:Record<string,string>={},text?:string):ImportAiResult{
 const id=entityTarget(r),name=nameOf(r),unit=r.units.find(u=>u.text.includes(name))??r.units[0]
 return {artifacts:[{id,kind:'character',name,text:text??name+'的资料。',facts:{roleType:r.entityTarget!.roleType!,bigFive:SYNTHETIC_BIG_FIVE,...extra},evidence:[{unitId:unit.id,quote:unit.text.includes(name)?name:unit.text.slice(0,8)}],sourceUnitIds:[unit.id],origin:'inferred'}]}
}
type Entity=(r:ImportAiRequest)=>Promise<ImportAiResult>
async function setup(entity:Entity){
 const base=rosterAi({'roster:character':roster})
 const f=await fixture([source(book(),'正文.txt','f-body')],async r=>r.intent==='entity'?entity(r):base(r),{models:{text:big,review:bigReview}})
 return f
}
const entityRequests=(f:{requests:ImportAiRequest[]})=>f.requests.filter(r=>r.intent==='entity')
const chars=(units:ImportUnit[])=>units.reduce((n,u)=>n+u.text.length,0)
const hitsOf=(units:ImportUnit[],name:string)=>units.filter(u=>u.text.includes(name)).length

test('CD-M01–M06: major characters, segments, merge, shared slots and order',async()=>{
 let inFlight=0,peak=0;const durRelation=new Map<string,string>()
 const f=await setup(async r=>{
  inFlight++;peak=Math.max(peak,inFlight)
  try{
   await new Promise(res=>setTimeout(res,15))
   const t=r.entityTarget!,du=r.entities!.find(e=>e.name==='杜衡')!
   if(t.segment)return profile(r,{relationships:JSON.stringify([{target:'杜衡',description:'第'+(t.segment.index+1)+'段的关系',characterId:du.id}])})
   if(t.drafts){durRelation.set(nameOf(r),du.id);return profile(r,{relationships:JSON.stringify([{target:'杜衡',description:'汇总关系',characterId:du.id}])},nameOf(r)+'的汇总资料。')}
   return profile(r)
  }finally{inFlight--}
 })
 try{
  await toRoster(f);await f.act('wizard-next');const v=await f.settle(),j=await f.journal()
  assert.equal(v.wizard!.step,'detect-scene',JSON.stringify(v.wizard!.tasks.filter(t=>t.state!=='done').map(t=>t.error)))
  const units=j.workingUnits!,total=units.length,list=j.wizard!.candidates.character!
  // The fixture is built so exactly these three are major under the plan's thresholds.
  const major=new Set(list.filter(c=>c.roleType==='PROTAGONIST'||hitsOf(units,c.name)>=Math.max(8,Math.ceil((c.roleType==='ANTAGONIST'?0.04:0.08)*total))).map(c=>c.name))
  assert.deepEqual([...major].sort(),['林舟','沈砚','顾三'].sort())
  const reqs=entityRequests(f),by=(name:string)=>reqs.filter(r=>nameOf(r)===name)
  // CD-M01
  for(const name of major)assert.ok(by(name).every(r=>r.entityTarget!.depth==='major'),name)
  for(const name of ['白鹭','杜衡',...minors])assert.ok(by(name).length===1&&by(name).every(r=>r.entityTarget!.depth===undefined),name)
  // CD-M02
  const segOf=(name:string)=>by(name).filter(r=>r.entityTarget!.segment).sort((a,b)=>a.entityTarget!.segment!.index-b.entityTarget!.segment!.index)
  const hitChars=(name:string)=>chars(units.filter(u=>u.text.includes(name)))
  for(const name of ['沈砚','林舟']){
   const seg=segOf(name),packed=Math.ceil(hitChars(name)/BUDGET);assert.ok(packed>=2)
   assert.equal(seg.length,Math.min(6,Math.max(packed,seg.length>6?0:packed)),name+' segment count');if(packed>6)assert.equal(seg.length,6)
   let last=-1
   for(const [i,r] of seg.entries()){assert.deepEqual(r.entityTarget!.segment,{index:i,count:seg.length});assert.ok(chars(r.units)<=BUDGET);for(let k=1;k<r.units.length;k++)assert.ok(r.units[k-1].start<r.units[k].start);assert.ok(r.units[0].start>last);last=r.units.at(-1)!.start}
  }
  assert.equal(segOf('沈砚').length,6);assert.equal(segOf('顾三').length,0);assert.equal(by('顾三').length,1)
  // CD-M03
  for(const name of ['沈砚','林舟']){
   const merge=by(name).filter(r=>r.entityTarget!.drafts);assert.equal(merge.length,1,name);const m=merge[0],seg=segOf(name)
   assert.deepEqual(m.entityTarget!.drafts!.map(d=>d.segment),seg.map((_,i)=>i))
   const cited=seg.map(r=>(r.units.find(u=>u.text.includes(name))??r.units[0]).id);for(const id of cited)assert.ok(m.units.some(u=>u.id===id),'merge reads every cited unit')
   assert.ok(m.instruction!.includes(durRelation.get(name)!),'catalogue lists the character the drafts link to')
   assert.ok(chars(m.units)+JSON.stringify(m.entityTarget!.drafts).length<=BUDGET)
  }
  // CD-M04
  const shen=j.artifacts.find(a=>a.kind==='character'&&a.name==='沈砚')!;assert.equal(shen.text,'沈砚的汇总资料。');assert.equal(shen.facts.roleType,'PROTAGONIST');assert.equal(j.artifacts.filter(a=>a.kind==='character'&&a.name==='沈砚').length,1)
  // CD-M05/M06
  assert.ok(peak<=31,'in flight '+peak);assert.ok(peak>=20,'the pool was actually exercised: '+peak)
  const firstMinor=reqs.findIndex(r=>!major.has(nameOf(r)));for(const name of major)assert.ok(reqs.findIndex(r=>nameOf(r)===name)<firstMinor,name+' starts before every minor character')
 }finally{await f.dispose()}
})

test('CD-M07: merge calls go ahead of queued ordinary calls',async()=>{
 const f=await setup(async r=>{await new Promise(res=>setTimeout(res,r.entityTarget!.segment?40:25));return profile(r)})
 try{
  await toRoster(f);await f.act('wizard-next');await f.settle()
  const reqs=entityRequests(f),merge=reqs.findIndex(r=>nameOf(r)==='沈砚'&&r.entityTarget!.drafts),lastMinor=reqs.map(r=>minors.includes(nameOf(r))).lastIndexOf(true)
  assert.ok(merge>0&&merge<lastMinor,`merge ${merge} before last minor ${lastMinor}`)
 }finally{await f.dispose()}
})

test('CD-M08/M08b/M12: one failed segment cancels its siblings, sends no merge; retry re-sends all segments',async()=>{
 const held=new Map<string,(e:unknown)=>void>(),cancelled:string[]=[];let failing=true
 const f=await setup(async r=>{
  const t=r.entityTarget!
  if(failing&&nameOf(r)==='沈砚'&&t.segment){
   if(t.segment.index===1)return {artifacts:[]}
   return new Promise((_,reject)=>held.set(r.operationId,reject))
  }
  return profile(r)
 })
 f.options.cancelAi=async(id:string)=>{cancelled.push(id);held.get(id)?.(new DOMException('aborted','AbortError'));held.delete(id)}
 try{
  await toRoster(f);await f.act('wizard-next');const v=await f.settle()
  const segs=entityRequests(f).filter(r=>nameOf(r)==='沈砚'&&r.entityTarget!.segment)
  assert.ok(!entityRequests(f).some(r=>nameOf(r)==='沈砚'&&r.entityTarget!.drafts),'no merge after a failed segment')
  const second=segs.filter(r=>r.entityTarget!.segment!.index===1);assert.equal(second.length,6,'one initial generation and five scheduled retries')
  const others=segs.filter(r=>r.entityTarget!.segment!.index!==1);assert.ok(others.length>=1);for(const r of others)assert.ok(cancelled.includes(r.operationId),'sibling cancelled');assert.ok(others.every(r=>others.filter(x=>x.entityTarget!.segment!.index===r.entityTarget!.segment!.index).length<=6),'each cancelled sibling starts at most once per scheduled attempt')
  const task=v.wizard!.tasks.find(t=>t.candidateId===v.wizard!.candidates!.character!.find(c=>c.name==='沈砚')!.id)!;assert.equal(task.state,'failed');assert.equal(task.error,'模型未返回该项内容','the task keeps the original segment failure, not a sibling cancellation')
  assert.ok(v.wizard!.tasks.filter(t=>t.id!==task.id&&t.kind==='entity').every(t=>t.state==='done'),'other characters complete')
  // CD-M12
  failing=false;const before=f.requests.length;await f.act('wizard-task',{taskId:task.id,op:'retry'});const after=await f.settle()
  const again=f.requests.slice(before).filter(r=>r.intent==='entity'&&nameOf(r)==='沈砚');assert.equal(again.filter(r=>r.entityTarget!.segment).length,6);assert.equal(again.filter(r=>r.entityTarget!.drafts).length,1)
  assert.equal(after.wizard!.step,'detect-scene')
 }finally{await f.dispose()}
})

test('CD-M09/M09b: skipping a task mid-segments sends no merge and the step continues',async()=>{
 const held:(()=>void)[]=[];let release=false
 const f=await setup(async r=>{if(nameOf(r)==='沈砚'&&r.entityTarget!.segment&&!release){await new Promise<void>(res=>held.push(res))}return profile(r)})
 try{
  await toRoster(f);await f.act('wizard-next')
  for(let i=0;i<400&&held.length<6;i++)await new Promise(res=>setTimeout(res,10))
  assert.equal(held.length,6)
  const v=await f.view(),task=v.wizard!.tasks.find(t=>t.candidateId===v.wizard!.candidates!.character!.find(c=>c.name==='沈砚')!.id)!
  await f.act('wizard-task',{taskId:task.id,op:'skip'});release=true;for(const r of held)r()
  const done=await f.settle()
  assert.ok(!entityRequests(f).some(r=>nameOf(r)==='沈砚'&&r.entityTarget!.drafts));assert.equal(done.wizard!.tasks.find(t=>t.id===task.id)!.state,'skipped')
  assert.equal(done.wizard!.step,'detect-scene','the step finishes without the skipped task')
 }finally{await f.dispose()}
})

test('CD-M11/M11b: cut-off output gets one resend; all five merge retries reuse completed segments and insist on Big Five',async()=>{
 let baiAttempts=0,mergeAttempts=0
 const f=await setup(async r=>{
  const key=nameOf(r)+(r.entityTarget!.drafts?':merge':r.entityTarget!.segment?':'+r.entityTarget!.segment.index:'')
  if(key==='白鹭'&&++baiAttempts===1||key==='沈砚:merge'&&++mergeAttempts<=5)throw Error('模型输出未完整结束')
  return profile(r)
 })
 try{
  await toRoster(f);await f.act('wizard-next');const v=await f.settle();assert.equal(v.wizard!.step,'detect-scene')
  const bai=entityRequests(f).filter(r=>nameOf(r)==='白鹭');assert.equal(bai.length,2);assert.ok(bai[1].instruction!.includes('完整闭合的合法JSON'));assert.ok(bai[1].instruction!.includes('bigFive不属于可省略字段'))
  const merge=entityRequests(f).filter(r=>nameOf(r)==='沈砚'&&r.entityTarget!.drafts);assert.equal(merge.length,6);assert.ok(merge.slice(1).every(r=>r.instruction!.includes('bigFive不属于可省略字段')))
  const segments=entityRequests(f).filter(r=>nameOf(r)==='沈砚'&&r.entityTarget!.segment)
  assert.equal(segments.length,6,'merge retry reuses every valid segment')
  assert.equal(new Set(segments.map(r=>r.entityTarget!.segment!.index)).size,6)
  assert.doesNotMatch(segments[0].instruction!,/artifact.id必须等于/)
 }finally{await f.dispose()}
})

test('CD-M07b/M10b: the slot pool grants high priority first and rejects every waiter once stopped',{timeout:5000},async()=>{
 const {importCallSlots}=await import('../../desktop/main/novel-import')
 const slots=importCallSlots(1),order:string[]=[]
 await slots.acquire();const low=slots.acquire().then(()=>order.push('low')),high=slots.acquire(true).then(()=>order.push('high'))
 slots.release();await new Promise(res=>setTimeout(res,20));assert.deepEqual(order,['high'],'the high-priority waiter is granted first');slots.release();await Promise.all([high,low]);assert.deepEqual(order,['high','low'])
 const stopped=importCallSlots(1);await stopped.acquire();const waiting=[stopped.acquire(),stopped.acquire(true)],error=Error('stopped step')
 stopped.fail(error);for(const w of waiting)await assert.rejects(w,/stopped step/);await assert.rejects(stopped.acquire(),/stopped step/);stopped.release();assert.equal(stopped.inUse,0)
})

test('CD-M08b: a segment whose resend comes after a sibling failed sends nothing more',async()=>{
 // Segment 0 answers with a cut-off reply only after the step has cancelled it, i.e. after segment 1 failed for good.
 const cancelled=new Map<string,()=>void>()
 const f=await setup(async r=>{
  const t=r.entityTarget!
  if(nameOf(r)==='沈砚'&&t.segment){
   if(t.segment.index===1)return {artifacts:[]}
   if(t.segment.index===0){await new Promise<void>(res=>cancelled.set(r.operationId,res));throw Error('模型输出未完整结束')}
  }
  return profile(r)
 })
 f.options.cancelAi=async(id:string)=>{cancelled.get(id)?.()}
 try{
  await toRoster(f);await f.act('wizard-next');await f.settle()
  const first=entityRequests(f).filter(r=>nameOf(r)==='沈砚'&&r.entityTarget!.segment?.index===0)
  assert.equal(first.length,6,'each cancelled segment runs once per scheduled attempt, without nested corrections')
  assert.ok(first.every(r=>cancelled.has(r.operationId)))
  assert.ok(!entityRequests(f).some(r=>nameOf(r)==='沈砚'&&r.entityTarget!.drafts))
 }finally{await f.dispose()}
})

test('CD-M10: pausing during segments cancels them; resuming runs every segment again',async()=>{
 const held=new Map<string,(e:unknown)=>void>();let hold=true
 const f=await setup(async r=>{if(hold&&nameOf(r)==='沈砚'&&r.entityTarget!.segment)return new Promise((_,reject)=>held.set(r.operationId,reject));return profile(r)})
 f.options.cancelAi=async(id:string)=>{held.get(id)?.(new DOMException('aborted','AbortError'));held.delete(id)}
 try{
  await toRoster(f);await f.act('wizard-next')
  for(let i=0;i<400&&held.size<6;i++)await new Promise(res=>setTimeout(res,10))
  assert.equal(held.size,6)
  await f.act('pause');await f.settle();assert.equal(held.size,0,'every held segment was cancelled')
  hold=false;const before=f.requests.length;await f.act('resume',{consent:true});const v=await f.settle()
  const again=f.requests.slice(before).filter(r=>r.intent==='entity'&&nameOf(r)==='沈砚')
  assert.equal(again.filter(r=>r.entityTarget!.segment).length,6);assert.equal(again.filter(r=>r.entityTarget!.drafts).length,1)
  assert.equal(v.wizard!.step,'detect-scene')
 }finally{await f.dispose()}
})

for(const [reason,message] of [
 ['filter','模型服务因内容过滤未返回本批结果，已保留其他结果。'],
 ['field','模型返回的角色字段结构无效（信念），请核对后重试'],
 ['truncation','模型输出未完整结束'],
 ['JSON','模型未返回可解析的 JSON'],
])test('651 a correctable segment failure keeps already dispatched siblings and only resends the failed part: '+reason,async()=>{
 const calls=new Map<number,number>(),cancelled=new Set<string>()
 const f=await setup(async r=>{
  const part=r.entityTarget?.segment?.index
  if(nameOf(r)!=='沈砚'||part===undefined)return profile(r)
  const n=(calls.get(part)??0)+1;calls.set(part,n)
  if(n===1){
   await new Promise(res=>setTimeout(res,part===1?20:70))
   if(part===1)throw Error(message)
   if(cancelled.has(r.operationId))throw new DOMException('aborted','AbortError')
  }
  return profile(r)
 })
 f.options.cancelAi=async id=>{cancelled.add(id)}
 try{
  await toRoster(f);await f.act('wizard-next')
  const v=await f.settle()
  assert.equal(v.wizard!.step,'detect-scene')
  assert.equal(cancelled.size,0,'a correctable error did not discard another paid in-flight answer')
  assert.equal(calls.size,6)
  for(const [i,n] of calls)assert.equal(n,i===1?2:1)
  const retry=entityRequests(f).filter(r=>nameOf(r)==='沈砚'&&r.entityTarget?.segment?.index===1)[1]
  if(reason==='filter'){
   const original=entityRequests(f).find(r=>nameOf(r)==='沈砚'&&r.entityTarget?.segment?.index===1)!
   assert.equal(retry.instruction,original.instruction)
   assert.deepEqual(retry.units,original.units)
   return
  }
  assert.match(retry.instruction!,reason==='field'?/beliefs/:/完整闭合的合法JSON对象/)
  assert.doesNotMatch(retry.instruction!,/facts各值均为字符串|先转JSON字符串|先编码为JSON字符串/)
  assert.match(retry.instruction!,/原生JSON/)
  assert.match(retry.instruction!,/evidence和notes.*字符串数组.*人物：.*心理：.*动机：.*恐惧：.*转折：/)
  assert.doesNotMatch(retry.instruction!,/facts中的数组|按原生JSON直接写入facts/)
  assert.equal(entityRequests(f).filter(r=>nameOf(r)==='沈砚'&&!!r.entityTarget?.drafts).length,1)
 }finally{await f.dispose()}
})

async function waitUntil(check:()=>boolean){
 for(let i=0;i<1000&&!check();i++)await new Promise(resolve=>setTimeout(resolve,10))
 assert.ok(check(),'expected synthetic dispatch barrier')
}

// Hold the first segment in the real model lookup, before an operation ID has been registered.
async function holdFirstLookup(f:Awaited<ReturnType<typeof setup>>){
 const roster=await toRoster(f),list=roster.wizard!.candidates.character!,id=list.find(c=>c.name==='沈砚')!.id
 await f.act('wizard-select-candidates',{kind:'character',ids:list.filter(c=>c.id!==id).map(c=>c.id),selected:false})
 const engine=f.controller as unknown as {session:ImportSession;operations:Set<string>;runtime:{pending():unknown[]};skipWaiters:Set<unknown>}
 const task=()=>engine.session.wizard!.tasks.find(t=>t.candidateId===id)!
 const models=f.options.models
 let held=false,release!:()=>void
 const barrier=new Promise<void>(resolve=>{release=resolve})
 f.options.models=async()=>{
  if(!held&&task()?.state==='running'){held=true;await barrier}
  return models()
 }
 const drained=()=>{
  assert.equal(engine.operations.size,0)
  assert.equal(engine.runtime.pending().length,0)
  assert.equal(engine.skipWaiters.size,0)
 }
 return {release,held:()=>held,task,drained,epoch:()=>engine.session.epoch}
}

for(const action of ['skip','pause'])test('651 '+action+' while resolving a model cannot launch a late segment',async()=>{
 const f=await setup(async r=>profile(r))
 let release=()=>{}
 try{
  const held=await holdFirstLookup(f);release=held.release
  await f.act('wizard-next')
  await waitUntil(()=>held.held()&&entityRequests(f).length===5)
  const epoch=held.epoch()
  const stop=action==='skip'?f.act('wizard-task',{taskId:held.task().id,op:'skip'}):f.act('pause')
  await waitUntil(()=>action==='skip'?held.task().state==='skipped':held.epoch()!==epoch)
  release()
  await stop
  const done=await f.settle()
  assert.equal(entityRequests(f).length,5,'only the five already dispatched siblings reached the provider')
  if(action==='pause')assert.equal(done.phase,'paused')
  else{assert.equal(held.task().state,'skipped');assert.equal(done.wizard!.step,'detect-scene')}
  held.drained()
 }finally{release();await f.dispose()}
})

test('651 grace cancels a hanging sibling, and an unadmitted segment keeps its own retry state',async()=>{
 const calls=new Map<number,number>(),cancelled:string[]=[]
 let blockedId='',release=()=>{},abort=()=>{},started=0
 const f=await setup(async r=>{
  const index=r.entityTarget?.segment?.index
  if(index===undefined)return profile(r)
  const n=(calls.get(index)??0)+1;calls.set(index,n)
  if(index===1&&n===1)throw Error('模型返回的角色字段结构无效（信念），请核对后重试')
  if(index===2&&n===1){
   blockedId=r.operationId;started=Date.now()
   return new Promise((_,reject)=>{abort=()=>reject(new DOMException('aborted','AbortError'))})
  }
  return profile(r)
 })
 f.options.cancelAi=async id=>{cancelled.push(id);if(id===blockedId)abort()}
 try{
  const held=await holdFirstLookup(f);release=held.release
  await f.act('wizard-next')
  await waitUntil(()=>held.held()&&!!blockedId&&cancelled.includes(blockedId))
  assert.ok(Date.now()-started>=300,'allow in-flight drafts to finish before cancelling')
  release()
  const done=await f.settle()
  assert.deepEqual(cancelled,[blockedId],'an unregistered operation must not be sent or cancelled')
  assert.equal(done.wizard!.step,'detect-scene')
  assert.equal(held.task().autoRetries,1)
  assert.equal(calls.size,6)
  for(const [index,count] of calls)assert.equal(count,index===1||index===2?2:1)
  const sent=entityRequests(f)
  assert.equal(sent.filter(r=>!!r.entityTarget?.drafts).length,1)
  assert.deepEqual(sent.filter(r=>r.instruction?.includes('上一次结果字段结构不合法')).map(r=>r.entityTarget?.segment?.index),[1])
  held.drained()
 }finally{release();abort();await f.dispose()}
})
