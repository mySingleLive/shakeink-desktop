import {test} from 'node:test'
import assert from 'node:assert/strict'
import {source,entityResult,fixture,filesF,rosterAi,sleep,toImportScene,toImportItem,toItemRoster,toTree,legacySceneFixture,entityTarget} from '../helpers/novel-import-wizard-fixture'
import type {ImportSession,ImportView} from '../../desktop/shared/novel-import'
import {importNativeMappings} from '../../desktop/core/novel-import-semantic-state'
import {sourceBody} from '../../desktop/core/novel-import'

const until=async(f:Awaited<ReturnType<typeof fixture>>,check:(v:ImportView)=>boolean)=>{
 for(let n=0;n<500;n++){
  const v=await f.view()
  if(check(v))return v
  if(!f.controller.active)break
  await sleep(8)
 }
 throw Error('expected import state never observed')
}
test('v4 03 chapter preview matches whole-book offsets, never exposes an invalid index or another session',async()=>{
 const f=await fixture()
 try{
  await toTree(f)
  const s=await f.journal(),all=s.wizard!.structure!,body=sourceBody(s)
  for(const index of [0,Math.floor(all.length/2),all.length-1]){
   const {preview}=await f.act('wizard-read-chapter',{index})
   assert.equal(preview?.text,body.slice(all[index].start,all[index].end))
  }
  await assert.rejects(f.act('wizard-read-chapter',{index:all.length}))
  await assert.rejects(f.act('wizard-read-chapter',{index:0,revision:0}))
 }finally{await f.dispose()}
})
for(const kind of ['character','scene','item','world'] as const)test('v4 04 transient failures retry only the failed '+kind+' unit',async()=>{
 const base=rosterAi(),calls=new Map<string,number>()
 let flaky=''
 const f=await legacySceneFixture(filesF(),async r=>{
  if(r.intent!=='entity')return base(r)
  const id=entityTarget(r);flaky||=id
  calls.set(id,(calls.get(id)??0)+1)
  if(id===flaky&&calls.get(id)===1)throw Error('模型接口请求失败（HTTP 503）')
  return entityResult(r)
 })
 try{
  const retries:NonNullable<ImportView['wizard']>['tasks']=[]
  Object.assign(f.options,{changed:(v:ImportView|null)=>{
   const waiting=v?.wizard?.tasks.find(t=>t.retryAt)
   if(waiting)retries.push(structuredClone(waiting))
  }})
  await toTree(f);await f.act('wizard-back')
  await f.act('select',{selected:['body'],targets:[kind],infer:true})
  await f.act('wizard-next',{consent:true})
  await f.settle()
  await f.act('wizard-next',{consent:true});await f.settle()
  await f.act('wizard-next')
  const w=(await f.settle()).wizard!,t=retries[0]
  assert.equal(t?.state,'waiting');assert.equal(t.autoRetries,1);assert.ok(t.batchId)
  assert.equal(w.step,'verify');assert.equal(calls.get(flaky),2)
  for(const [id,n] of calls)if(id!==flaky)assert.equal(n,1)
  assert.ok(w.tasks.every(t=>t.state==='done'&&!t.retryAt))
  assert.ok((await f.act('wizard-read-artifact',{candidateId:flaky})).preview?.text)
 }finally{await f.dispose()}
})
test('R1 第五次重试成功后不再调度，前五次失败均显示等待状态',async()=>{
 let sends=0
 const waiting=new Set<number>()
 const base=rosterAi(),f=await fixture(filesF(),async r=>{
  if(r.intent!=='entity')return base(r)
  if(++sends<=5)throw Error('模型返回结构不完整')
  return entityResult(r)
 })
 Object.assign(f.options,{changed:(v:ImportView|null)=>{
  const t=v?.wizard?.tasks.find(t=>t.retryAt)
  if(t?.autoRetries)waiting.add(t.autoRetries)
 }})
 try{
  await toImportItem(f)
  const w=(await f.settle()).wizard!
  assert.equal(sends,6)
  assert.deepEqual([...waiting],[1,2,3,4,5])
  assert.equal(w.step,'verify')
  assert.equal(w.tasks[0].state,'done')
  assert.equal(w.tasks[0].retryAt,undefined)
 }finally{await f.dispose()}
})
for(const [error,count] of [['模型接口请求失败（HTTP 429）',6],['模型接口请求失败（HTTP 401）',1],['模型返回结构不完整',6],['超出模型预算',1]] as const)
test('v4 04 bounded attempts, bulk retry after '+error,async()=>{
 let sends=0
 const base=rosterAi(),f=await fixture(filesF(),async r=>{if(r.intent!=='entity')return base(r);sends++;throw Error(error)})
 try{
  await toImportItem(f)
  const w=(await f.settle()).wizard!
  assert.equal(sends,count);assert.equal(w.tasks[0].state,'failed')
  f.setAi(async r=>r.intent==='entity'?entityResult(r):base(r))
  await f.act('wizard-task',{op:'retry-failed'})
  assert.equal((await f.settle()).wizard!.step,'verify')
 }finally{await f.dispose()}
})
test('v4 07 skip during backoff cancels further requests, stale step cannot skip verification',async()=>{
 let calls=0
 const base=rosterAi(),f=await fixture(filesF(),async r=>{if(r.intent!=='entity')return base(r);calls++;throw Error('模型接口请求失败（HTTP 503）')})
 try{
  await toImportItem(f);await until(f,v=>v.wizard!.tasks.some(t=>!!t.retryAt))
  await f.act('wizard-skip',{step:'import-item'})
  const w=(await f.settle()).wizard!
  assert.equal(w.step,'verify');assert.equal(w.tasks[0].state,'skipped');assert.equal(calls,1)
  await assert.rejects(f.act('wizard-skip',{step:'import-item'}))
  await f.act('wizard-skip',{step:'verify'})
  assert.equal((await f.settle()).phase,'completed')
  assert.ok(f.published?.workingProse)
 }finally{await f.dispose()}
})
test('v4 07 skip recognition also skips its import without sending entity requests',async()=>{
 const f=await fixture(filesF(),rosterAi())
 try{
  await toItemRoster(f);await f.act('wizard-skip',{step:'detect-item'})
  const w=(await f.settle()).wizard!
  assert.equal(w.step,'verify');assert.equal(w.stepState['import-item'],'skipped')
  assert.ok(!f.requests.some(r=>r.intent==='entity'))
 }finally{await f.dispose()}
})

test('v4 10 unnumbered EPUB follows its readable spine and preserves whitespace in prose without a model',async()=>{
 const first='A heading\n\nAlpha\tBeta\n\n',second='Second title\n\nWords in the second section.'
 const text=first+second
 const f=await fixture([{...filesF()[0],text,name:'book.epub',format:'epub',parts:[{name:'a.xhtml',start:0,end:first.length,kind:'body'},{name:'b.xhtml',start:first.length,end:text.length,kind:'body'}]}],undefined,{models:{}})
 try{
  const chosen=await f.act('choose',{mode:'files'})
  assert.equal(chosen.view?.files[0].unknownCount,0)
  await f.act('wizard-next');await f.act('choose-target');await f.act('wizard-next')
  await f.act('select',{selected:['body'],targets:[],infer:false});await f.act('wizard-next')
  const v=await f.settle()
  assert.deepEqual(v.wizard?.structure?.map(c=>c.title),['A heading','Second title'])
  assert.equal((await f.act('wizard-read-chapter',{index:0})).preview?.text,first)
  assert.equal(f.requests.length,0)
 }finally{await f.dispose()}
})

test('v4 07 skip drains the scheduler even when a provider ignores cancellation, discarding late success',async()=>{
 let release!:()=>void,entered!:()=>void
 const started=new Promise<void>(resolve=>{entered=resolve}),hold=new Promise<void>(resolve=>{release=resolve})
 const base=rosterAi(),f=await fixture(filesF(),async r=>{
  if(r.intent!=='entity')return base(r)
  entered();await hold;return entityResult(r)
 })
 try{
  await toImportItem(f);await started
  const skipped=f.act('wizard-skip',{step:'import-item'})
  assert.equal(await Promise.race([skipped.then(()=>true),sleep(1000).then(()=>false)]),true)
  const v=await f.settle()
  assert.equal(v.wizard!.step,'verify')
  release();await sleep(80)
  const s=await f.journal()
  assert.ok(!s.artifacts.some(a=>a.kind==='item'))
  assert.equal(s.wizard!.tasks[0].state,'skipped')
  assert.notEqual(s.runtimePauseProof?.state,'drained')
 }finally{release();await f.dispose()}
})
test('v4 10 an EPUB setting heading cannot swallow a later unnumbered spine section',async()=>{
 const first='世界观\n\n大陆。\n\n',second='A quiet day\n\nWords in the second section.'
 const f=await fixture([{...filesF()[0],text:first+second,name:'book.epub',format:'epub',parts:[{name:'a',start:0,end:first.length,kind:'body'},{name:'b',start:first.length,end:first.length+second.length,kind:'body'}]}])
 try{
  await f.act('choose',{mode:'files'})
  const units=(await f.journal()).units
  assert.equal(units[0].kind,'world')
  assert.equal(units.filter(u=>u.kind==='body').map(u=>u.text).join(''),second)
 }finally{await f.dispose()}
})
test('v4 08 default import with no model accepts local cuts without any inference action',async()=>{
 const f=await fixture([filesF()[0]],undefined,{models:{}})
 try{
  await f.act('choose',{mode:'files'});await f.act('wizard-next');await f.act('choose-target')
  await f.act('wizard-next');await f.act('wizard-next')
  assert.equal((await f.settle()).wizard?.step,'tree')
  await f.act('wizard-next')
  assert.equal((await f.settle()).wizard?.step,'verify')
  await f.act('wizard-next')
  const done=await f.settle()
  assert.equal(done.phase,'completed')
  assert.equal(done.wizard!.stepState.done,'done')
  assert.ok(!done.notFound.includes('outline'))
  assert.equal(f.requests.length,0)
 }finally{await f.dispose()}
})

test('v4 06 a scene finalization failure after all tasks settle still allows skip, verify and save',async()=>{
 const names=Array.from({length:403},(_,i)=>'北城街巷'+String(i).padStart(3,'0'))
 const base=rosterAi(),book=source('第一章 北城\n\n'+names.join('。')+'。','正文.txt','f-body')
 let n=0
 const f=await legacySceneFixture([book],async r=>{
  if(r.intent==='roster')return {roster:r.units.flatMap(u=>names.filter(name=>u.text.includes(name)).map(name=>({name,aliases:[],evidence:{unitId:u.id,quote:name}})))}
  if(r.intent!=='entity')return base(r)
  if(++n>163)throw Error('模型接口请求失败（HTTP 401）')
  return entityResult(r)
 })
 let injected=false
 const controller=f.controller as unknown as {resolveWizardReferences(s:ImportSession):void}
 const resolve=controller.resolveWizardReferences.bind(controller)
 controller.resolveWizardReferences=s=>{
  if(!injected&&s.wizard?.step==='import-scene'&&s.wizard.tasks.length&&s.wizard.tasks.every(t=>t.state==='done'||t.state==='skipped')){
   injected=true
   // Reproduce the old finalizer with a scene id in a reference meant for a character.
   const [scene,other]=s.artifacts.filter(a=>a.kind==='scene')
   scene.facts.characterId=other.id
   importNativeMappings(s.artifacts)
  }
  resolve(s)
 }
 try{
  await toImportScene(f)
  const first=await f.settle()
  assert.equal(first.wizard!.tasks.filter(t=>t.state==='failed').length,240)
  await f.act('wizard-task',{op:'skip-failed'})
  const failed=await f.settle()
  assert.ok(injected)
  assert.equal(failed.wizard!.stepState['import-scene'],'failed')
  assert.match(failed.wizard!.stepError??failed.error??'',/导入实体引用类型或归属无效/)
  assert.equal(failed.wizard!.tasks.filter(t=>t.state==='done').length,163)
  assert.equal(failed.wizard!.tasks.filter(t=>t.state==='skipped').length,240)
  assert.equal(failed.wizard!.step,'import-scene')
  assert.ok(failed.wizard!.tasks.every(t=>t.state==='done'||t.state==='skipped'))
  const sends=f.requests.filter(r=>r.intent==='entity').length
  await f.act('wizard-skip',{step:'import-scene'})
  const w=(await f.settle()).wizard!
  assert.equal(w.step,'verify')
  assert.equal(w.stepState['import-scene'],'skipped')
  assert.equal(sends,403)
  assert.equal(f.requests.filter(r=>r.intent==='entity').length,sends)
  assert.ok(w.dropped.some(d=>d.kind==='relationship'))
  await f.act('wizard-next')
  assert.equal((await f.settle()).phase,'completed')
  assert.equal(f.published?.artifacts.filter(a=>a.kind==='scene').length,163)
 }finally{await f.dispose()}
})

test('v4 08 skipping the only selected content ends without a publication or model dispatch',async()=>{
 const f=await fixture(filesF(),rosterAi())
 try{
  await toTree(f,{selected:['body'],infer:true})
  const before=f.requests.length
  await f.act('wizard-skip',{step:'tree'})
  const v=await f.settle()
  assert.equal(v.wizard!.step,'verify')
  await f.act('wizard-skip',{step:'verify'})
  const done=await f.settle()
  assert.equal(done.phase,'completed')
  assert.equal(done.wizard!.step,'done')
  assert.equal(done.wizard!.stepState.done,'done')
  assert.ok(!done.publication)
  assert.ok(!f.published)
  assert.equal(f.requests.length,before)
 }finally{await f.dispose()}
})
