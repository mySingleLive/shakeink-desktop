import assert from 'node:assert/strict'
import {importAiPrompt} from '../../desktop/core/novel-import-ai-payload'
import {test} from 'node:test'
import {filesF,fullAi,legacySceneFixture,rosterAi,sleep,toVerify,injectJournalEdit,type Ai} from '../helpers/novel-import-wizard-fixture'
import type {ImportAiRequest,ImportAiResult} from '../../desktop/shared/novel-import'

/* docs/539–540 VS-10..VS-44: wizard step 21 on chapter packets, automatic repairs, [修复] and saving. Synthetic data only. */
const isReview=(r:ImportAiRequest)=>r.phase==='review'
/** A review reply reporting that the first cited character's text contradicts the body. */
function contradiction(r:ImportAiRequest,value='另一种说法'):ImportAiResult|undefined{
 const a=r.artifacts.find(a=>a.kind==='character'),u=a&&r.units.find(u=>u.text.includes(a.name))
 if(!a||!u)return undefined
 return {conflicts:[{id:'x',type:'setting-body',kind:'character',entity:a.name,field:'text',source:{text:a.text,value:a.text,artifactId:a.id},candidate:{text:value,value},evidence:[{unitId:u.id,quote:a.name}],status:'pending',hash:'h'}]}
}
async function verifyFixture(review:(r:ImportAiRequest,base:Ai)=>Promise<ImportAiResult>){
 const f=await legacySceneFixture(filesF(),rosterAi());const base=fullAi(f)
 f.setAi(async r=>isReview(r)?review(r,base):base(r))
 return f
}

test('VS-10/VS-11/VS-12: wizard review uses the light lane on chapter packets with projected materials',async()=>{
 const seen:ImportAiRequest[]=[];let running=0,peak=0
 const f=await verifyFixture(async r=>{seen.push(r);running++;peak=Math.max(peak,running);await sleep(20);running--;return {conflicts:[]}})
 try{
  const v=await toVerify(f)
  assert.ok(seen.length>0);assert.ok(seen.every(r=>r.executionLane==='wizard-review-v1'),'every review is on the lane')
  assert.ok(seen.every(r=>r.reviewProjection?.length===r.artifacts.length),'materials carry projections')
  assert.ok(seen.every(r=>r.artifacts.every(a=>a.evidence.every(e=>r.units.some(u=>u.id===e.unitId)))),'materials cite the packet')
  assert.ok(!f.requests.some(r=>r.phase==='review'&&!r.executionLane),'no full-material fact packets')
  assert.equal(v.wizard!.stepState.verify,'waiting');assert.ok(v.wizard!.checks!.every(c=>c.ok),JSON.stringify(v.wizard!.checks))
  if(seen.length>1)assert.ok(peak>1,'packets run in parallel');assert.ok(peak<=31)
 }finally{await f.dispose()}
})
test('VS-15 R2: a failed runtime write stops review without retrying or crediting the packet',async()=>{
 let failures=0
 const f=await verifyFixture(async()=>{
  Object.assign(f.options,{writeRuntime:async()=>{failures++;throw Error('合成写盘失败')}})
  return {conflicts:[]}
 })
 try{
  const view=await toVerify(f)
  assert.ok(failures>0)
  assert.equal(f.requests.filter(isReview).length,1)
  assert.equal(view.wizard!.stepState.verify,'waiting')
  assert.ok(view.wizard!.stepError)
  assert.equal(view.wizard!.checks!.find(c=>c.key==='consistency')!.ok,false)
  assert.equal((await f.journal()).coverage.review?.length??0,0)
 }finally{await f.dispose()}
})
test('VS-13: a packet that fails twice then succeeds is committed',async()=>{
 let calls=0
 const f=await verifyFixture(async()=>{calls++;if(calls<=2)throw Error('模型返回结构不完整（conflicts.0.kind）');return {conflicts:[]}})
 try{
  const v=await toVerify(f),c=v.wizard!.checks!.find(c=>c.key==='consistency')!
  assert.equal(c.ok,true,c.detail);assert.deepEqual(v.wizard!.verify!.failedPackets,[])
 }finally{await f.dispose()}
})
test('VS-13 R2: each review packet can succeed on its fifth attempt',async()=>{
 const attempts=new Map<string,number>()
 const f=await verifyFixture(async r=>{
  const key=r.units.map(u=>u.id).join('|'),n=(attempts.get(key)??0)+1
  attempts.set(key,n)
  if(n<5)throw Error('Server Error')
  return {conflicts:[]}
 })
 try{
  const v=await toVerify(f)
  assert.ok(attempts.size>0)
  for(const count of attempts.values())assert.equal(count,5)
  assert.deepEqual(v.wizard!.verify!.failedPackets,[])
  assert.ok(v.wizard!.checks!.find(c=>c.key==='consistency')!.ok)
 }finally{await f.dispose()}
})
test('VS-14/VS-30/VS-31/VS-40 R2: a packet failing five times is recorded; manual repair can restart; saving still works',async()=>{
 let broken=true,calls=0
 const f=await verifyFixture(async()=>{calls++;if(broken)throw Error('Server Error');return {conflicts:[]}})
 try{
  let v=await toVerify(f),c=v.wizard!.checks!.find(c=>c.key==='consistency')!
  const packets=v.wizard!.verify!.failedPackets
  assert.equal(c.ok,false);assert.match(c.detail,/复核未完成/);assert.ok(packets.length>0)
  assert.equal(calls,packets.length*5);assert.ok(packets.every(p=>p.attempts===5))
  assert.equal(v.wizard!.stepState.verify,'waiting')
  for(let i=0;i<4;i++){const before=calls;await f.act('wizard-verify-repair');v=await f.settle();assert.equal(calls-before,packets.length*5)}
  broken=false;await f.act('wizard-verify-repair');v=await f.settle()
  assert.ok(v.wizard!.checks!.every(c=>c.ok),JSON.stringify(v.wizard!.checks))
 }finally{await f.dispose()}
 // VS-40: with a lasting failure the work can still be saved.
 const g=await verifyFixture(async()=>{throw Error('Server Error')})
 try{
  const v=await toVerify(g);assert.equal(v.wizard!.checks!.find(c=>c.key==='consistency')!.ok,false)
  await g.act('wizard-next');const done=await g.settle();assert.equal(done.phase,'completed',done.error);assert.ok(g.published)
 }finally{await g.dispose()}
})
for(const failures of [0,4])test('VS-20 R2: fix the contradiction after '+failures+' failures, confirm and save',async()=>{
 let first=true,attempts=0,confirmations=0
 const f=await legacySceneFixture(filesF(),rosterAi()),base=fullAi(f)
 f.setAi(async r=>{
  if(!isReview(r)){
   const result=await base(r)
   for(const a of result.artifacts??[])if(a.kind==='character'&&a.name==='沈砚')a.text='沈砚拾起木制钥匙。'
   return result
  }
  const quote='沈砚在北城南巷拾起青铜钥匙。',u=r.units.find(u=>u.text.includes(quote))
  if(!u)return {conflicts:[]}
  const evidence=[{unitId:u.id,quote}],reason='正文写明是青铜。'
  if(r.instruction?.startsWith('[fact-review-v1]')){
   if(r.artifacts[0].text.includes('青铜')){confirmations++;return {factReview:{verdict:'confirmed',reason,evidence}}}
   if(++attempts<=failures)throw Error('Server Error')
   const edits=['text','personality'].map(field=>({field,before:'木制',after:'青铜'}))
   return {factReview:{verdict:'correct',reason,evidence,edits}}
  }
  if(first){const c=contradiction(r,'沈砚拾起青铜钥匙。');if(c){first=false;c.conflicts![0].evidence=evidence;return c}}
  return {conflicts:[]}
 })
 try{
  const v=await toVerify(f),j=await f.journal(),fixed=j.conflicts.find(c=>c.resolution==='auto-body')
  assert.equal(attempts,failures+1)
  assert.equal(confirmations,1)
  assert.ok(fixed,'conflict auto-resolved');assert.equal(j.artifacts.find(a=>a.id===fixed!.source.artifactId)!.text,'沈砚拾起青铜钥匙。')
  assert.equal(v.wizard!.verify!.fixed.length,2);assert.ok(v.wizard!.checks!.every(c=>c.ok),JSON.stringify(v.wizard!.checks))
  assert.ok(j.decisions.some(d=>d.conflictId===fixed!.id))
  await f.act('wizard-next');const done=await f.settle();assert.equal(done.phase,'completed',done.error)
  assert.ok(f.published!.artifacts.some(a=>a.text==='沈砚拾起青铜钥匙。'&&a.facts.personality.includes('青铜')),'the fixed text is published')
 }finally{await f.dispose()}
})
test('VS-21/VS-40 R2: a repair failing five times stays pending; manual repair grants five more attempts',async()=>{
 let reviews=0,targeted=0
 const f=await verifyFixture(async r=>{reviews++;if(r.instruction?.startsWith('[fact-review-v1]')){targeted++;throw Error('Server Error')}return contradiction(r)??{conflicts:[]}})
 try{
  let v=await toVerify(f);const c=v.wizard!.checks!.find(c=>c.key==='consistency')!
  assert.equal(c.ok,false);assert.match(c.detail,/矛盾待处理/)
  const j=await f.journal(),pending=j.conflicts.filter(c=>c.status==='pending');assert.ok(pending.length>0)
  assert.equal(targeted,5);assert.ok(v.wizard!.verify!.repairs.every(r=>r.attempts===5),JSON.stringify(v.wizard!.verify!.repairs))
  const before=targeted;await f.act('wizard-verify-repair');v=await f.settle();assert.equal(targeted-before,5)
  const texts=new Map((await f.journal()).artifacts.map(a=>[a.id,a.text]))
  await f.act('wizard-next');const done=await f.settle();assert.equal(done.phase,'completed',done.error)
  for(const a of f.published!.artifacts.filter(a=>a.kind==='character'))assert.equal(a.text,texts.get(a.id),'unfixed fields keep the imported value')
  assert.ok(f.published!.conflicts.every(c=>c.status==='resolved'))
  void reviews
 }finally{await f.dispose()}
})
test('VS-24/VS-42: structure faults are fixed deterministically, listed, and the published work omits dropped items',async()=>{
 const f=await verifyFixture(async()=>({conflicts:[]}))
 try{
  await toVerify(f)
  const c=await injectJournalEdit(f,j=>{const a=j.artifacts.find(a=>a.kind==='character')!;a.facts.relationships=JSON.stringify([{target:'无名',description:'旧识',characterId:'c-ffffffffffffffff'}])})
  const v0=(await c.act({type:'current'})).view!;await c.act({type:'resume',id:v0.id,revision:v0.revision,consent:true});const v=await f.settle()
  assert.ok(v.wizard!.checks!.find(x=>x.key==='relationships')!.ok,JSON.stringify(v.wizard!.checks))
  assert.ok(v.wizard!.dropped.some(d=>d.kind==='verify'&&/关系指向未导入的角色/.test(d.reason)))
  await f.act('wizard-next');const done=await f.settle();assert.equal(done.phase,'completed',done.error)
  for(const a of f.published!.artifacts.filter(a=>a.kind==='character'&&a.facts.relationships))assert.ok(!JSON.parse(a.facts.relationships).some((r:{characterId?:string})=>r.characterId==='c-ffffffffffffffff'))
 }finally{await f.dispose()}
})
test('VS-33: the repair action is refused outside step 21',async()=>{
 const f=await verifyFixture(async()=>({conflicts:[]}))
 try{await f.act('choose',{mode:'files'});await assert.rejects(f.act('wizard-verify-repair'),/没有可修复/)}finally{await f.dispose()}
})
test('VS-12/668: send full editable character descriptions, keep the existing limit for other facts',async()=>{
 const seen:ImportAiRequest[]=[]
 const f=await verifyFixture(async r=>{seen.push(r);return {conflicts:[]}})
 try{
  await toVerify(f)
  const c=await injectJournalEdit(f,j=>{const a=j.artifacts.find(a=>a.kind==='character')!;a.text='长'.repeat(2500);a.facts.backstory='背'.repeat(1600);a.facts.personality='详'.repeat(1998)+'🧭'})
  seen.length=0;const v0=(await c.act({type:'current'})).view!;const j=await f.journal()
  const a=j.artifacts.find(a=>a.kind==='character'&&a.text.length===2500)!;await injectJournalEdit(f,x=>{x.coverage.review=[]})
  await c.act({type:'resume',id:v0.id,revision:(await c.act({type:'current'})).view!.revision,consent:true});await f.settle()
  const sent=seen.flatMap(r=>r.artifacts.map((x,i)=>({x,p:r.reviewProjection![i]}))).find(e=>e.x.id===a.id)
  assert.ok(sent,'the long artifact was reviewed');assert.equal(sent!.x.text.length,2000);assert.deepEqual(sent!.p.textRange,{start:0,end:2000});assert.equal(sent!.p.fullTextLength,2500);assert.equal(sent!.x.facts.backstory,undefined);assert.equal(sent!.x.facts.personality,a.facts.personality)
 }finally{await f.dispose()}
})
test('VS-15: an authorization failure stops the review at once without retries',async()=>{
 let calls=0
 const f=await verifyFixture(async()=>{calls++;throw Error('所选模型的密钥不可用，请在设置中重新配置')})
 try{const v=await toVerify(f);assert.ok(calls<=31,`no retries after an authorization failure (${calls})`);assert.ok(v.wizard!.stepError,'the step records the stop');assert.equal(v.wizard!.checks!.find(c=>c.key==='consistency')!.ok,false)}finally{await f.dispose()}
})
test('VS-32: the repair action is refused while the review runs',async()=>{
 let release:(()=>void)|undefined
 const f=await verifyFixture(async()=>{await new Promise<void>(r=>{release=r});return {conflicts:[]}})
 try{
  const done=toVerify(f).catch(()=>undefined)
  for(let i=0;i<4000&&!release;i++)await sleep(5);assert.ok(release)
  await assert.rejects(f.act('wizard-verify-repair'));const t=setInterval(()=>release?.(),5);await done;clearInterval(t)
 }finally{await f.dispose()}
})

test('652 invalid plain-text replacements for structured growth stages remain actionable without three identical local attempts',async()=>{
 const f=await verifyFixture(async r=>{
  const result=contradiction(r,'这里只是一段合成文字')
  if(!result)return {conflicts:[]}
  const c=result.conflicts![0],a=r.artifacts.find(x=>x.id===c.source.artifactId)!
  c.field='arcStages';c.source.value=a.facts.arcStages??''
  return result
 })
 try{
  const first=await toVerify(f),draft=await f.journal()
  assert.ok(draft.conflicts.some(c=>c.field==='arcStages'&&c.status==='pending'))
  assert.deepEqual(first.wizard!.verify!.repairs,[])
  assert.equal(first.wizard!.verify!.repairable,false)
  await f.act('wizard-verify-repair')
  assert.deepEqual((await f.settle()).wizard!.verify!.repairs,[])
 }finally{await f.dispose()}
})

const longOutline=['## 起点', '清晨，旅人走到渡口。'.repeat(110),'| 人物 | 地点 |','| --- | --- |','| 旅人 | 渡口 |','~~~mermaid','flowchart LR',' A --> B','~~~','## 结尾','乘船离开。'].join('\n')
for(const mode of ['confirmed','no-reason','different-object','wrong-target','empty','unrelated','duplicate','dropped','wrong-field','wrong-source','wrong-quote','disjoint','diagram','failed-check','competing']){
 test('654 only a verified local correction survives a short review suggestion: '+mode,async()=>{
  const f=await legacySceneFixture(filesF(),rosterAi()),base=fullAi(f)
  const original=(mode==='different-object'?'旅人拾起木制戒指。\n':'旅人拾起木制钥匙。\n')+(mode==='wrong-target'?'木制码头就在眼前。\n':'')+longOutline,corrected=mode==='wrong-target'?original.replace('木制码头','青铜码头'):original.replace('木制','青铜')
  let id=''
  const seen:ImportAiRequest[]=[]
  f.setAi(async r=>{
   if(!isReview(r)){
    const out=await base(r)
    for(const a of out.artifacts??[])if(a.kind==='outline')a.text=original
    return out
   }
   const a=r.artifacts.find(x=>x.kind==='outline'&&x.evidence.length&&(!id||x.id===id))
   const u=a&&r.units.find(x=>a.evidence.some(e=>e.unitId===x.id)&&x.text.includes('青铜钥匙'))
   if(!a||!u)return {conflicts:[]}
   const first=!id
   id=a.id
   if(!first){
    seen.push(r)
    if(mode==='empty'||(seen.length===2&&mode!=='failed-check'))return {conflicts:[]}
   }
   const value=first?(mode==='different-object'?'旅人拾起青铜钥匙。':'应为青铜钥匙。'):mode==='diagram'?corrected.replace('A --> B','C --> B'):mode==='unrelated'?original.replace('乘船','骑马'):corrected
   const source=!first&&mode==='wrong-source'?'错误版本':a.text
   const c={id:'short',type:'setting-body' as const,kind:a.kind,entity:a.name,field:!first&&mode==='wrong-field'?'chapterIndex':'text',
    source:{text:source,value:source,artifactId:a.id},candidate:{text:value,value},
    evidence:[{unitId:u.id,quote:!first&&mode==='wrong-quote'?'伪造引文':first&&mode==='disjoint'?'北城南巷':'拾起青铜钥匙'}],
    ...(mode==='no-reason'?{}:{reason:'原文明确记载了钥匙材质。'}),status:'pending' as const,hash:'short'}
   return {conflicts:first&&mode==='competing'||!first&&mode==='duplicate'?[c,{...c,id:'second',hash:'second'}]:[c],
    ...(!first&&mode==='dropped'?{reviewRepairs:{droppedConflicts:1}}:{})}
  })
  try{
   const view=await toVerify(f),j=await f.journal(),ok=mode==='confirmed'||mode==='no-reason'
   assert.ok(id)
   assert.equal(seen.length,mode==='competing'?0:ok||mode==='failed-check'?2:1)
   if(seen.length){
    assert.equal(seen[0].artifacts[0].text,original)
    const fixed=importAiPrompt(seen[0]).split('<novel-import-data>')[0]
    assert.match(fixed,/只替换一个错误词语/);assert.ok(!fixed.includes('青铜钥匙'))
    assert.equal(seen[0].reviewProjection?.[0]?.fullTextLength,original.length)
   }
   if(seen.length===2)assert.equal(seen[1].artifacts[0].text,corrected)
   assert.equal(j.artifacts.find(a=>a.id===id)!.text,ok?corrected:original)
   assert.equal(j.conflicts[0]?.status,ok?'resolved':'pending')
   assert.equal(j.decisions.length,Number(ok));assert.equal(view.wizard!.verify!.fixed.length,Number(ok))
   assert.equal(view.wizard!.verify!.repairable,false)
   if(ok)assert.equal(j.conflicts[0].candidate.value,corrected)
   if(mode==='empty'){
    await f.act('wizard-verify-repair');await f.settle()
    assert.equal(seen.length,1)
   }
  }finally{await f.dispose()}
 })
}
for(const [label,proposal] of Object.entries({
 partial:'改为傍晚。',unchanged:longOutline,annotated:longOutline+'（可靠性：事实）',empty:'（可靠性：事实）',
 prefix:longOutline.slice(0,longOutline.indexOf('| 人物')),
 suffix:longOutline.slice(20),diagramRemoved:longOutline.replace(/~~~mermaid[\s\S]*?~~~/u,''),
 endingRemoved:longOutline.replace('清晨','傍晚').split('## 结尾')[0],
 brokenFence:longOutline.replace('清晨','傍晚').replace('\n~~~\n','\n'),
 tableRemoved:longOutline.replace(/^\|.*$/gmu,''),
 complete:longOutline.replace('清晨','傍晚'),
})){
 test('653 review protects whole outline fields and counts only a real change: '+label,async()=>{
  const f=await legacySceneFixture(filesF(),rosterAi()),base=fullAi(f)
  const update=label==='complete'
  let id='',targeted=0
  f.setAi(async r=>{
   if(!isReview(r)){
    const out=await base(r)
    for(const a of out.artifacts??[])if(a.kind==='outline')a.text=longOutline
    return out
   }
   if(id){if(r.artifacts.length===1&&r.artifacts[0].id===id)targeted++;return {conflicts:[]}}
   const a=r.artifacts.find(x=>x.kind==='outline'&&x.evidence.length)
   if(!a)return {conflicts:[]}
   id=a.id
   return {conflicts:[{id:'test',type:'setting-body',kind:a.kind,entity:a.name,field:'text',
    source:{text:a.text,value:a.text,artifactId:a.id},candidate:{text:proposal,value:proposal},evidence:a.evidence,status:'pending',hash:'test'}]}
  })
  try{
   const view=await toVerify(f),j=await f.journal(),control=j.artifacts.find(a=>a.id===id)
   assert.ok(control);assert.ok(longOutline.length>1000&&longOutline.length<=2000)
   assert.equal(control.text,update?proposal:longOutline)
   if(label==='unchanged'){
    assert.equal(j.conflicts.length,0)
    assert.equal(view.wizard!.verify!.droppedConflicts,1)
   }else assert.equal(j.conflicts[0]?.status,update?'resolved':'pending')
   assert.equal(targeted,Number(update))
   assert.equal(view.wizard!.verify!.fixed.length,Number(update));assert.equal(j.decisions.length,Number(update))
   assert.deepEqual(view.wizard!.verify!.repairs,[])
   await f.act('wizard-verify-repair');await f.settle()
   const again=await f.journal()
   assert.deepEqual(again.artifacts.find(a=>a.id===id),control)
   assert.equal(again.decisions.length,Number(update));assert.equal(targeted,Number(update))
   await f.act('wizard-next');assert.equal((await f.settle()).phase,'completed')
   assert.equal(f.published!.artifacts.find(a=>a.id===id)!.text,control.text)
  }finally{await f.dispose()}
 })
}
