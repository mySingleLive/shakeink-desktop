import assert from 'node:assert/strict'
import {test} from 'node:test'
import {fixture,model,review,source,type Ai} from '../helpers/novel-import-wizard-fixture'
import {importStructureBatchKey,importStructureCandidateMetadata,importStructureDraftHash,localImportStructureDecision,validateImportStructureDraft,type ImportStructureDraft} from '../../desktop/core/novel-import-structure'
import type {ImportAiRequest,ImportRecognitionView,ImportSession,ImportView} from '../../desktop/shared/novel-import'

const story=Array.from({length:108},(_,i)=>'行记片段 '+i+'\n\n雨后的屋顶闪着微光，巷子里的人们陆续醒来了。\n\n').join('')
const files=[source(story,'校稿.txt','s')]
const ids=(r:ImportAiRequest)=>r.units.map(u=>u.id)
const rig=(handler:Ai,inputs=files)=>fixture(inputs,async r=>r.intent==='structure'?handler(r):{classifications:r.units.map(u=>({unitId:u.id,kind:'body' as const}))})
type Rig=Awaited<ReturnType<typeof rig>>
const calls=(f:Rig)=>f.requests.filter(r=>r.intent==='structure')
async function begin(f:Rig){
 await f.act('choose',{mode:'files'});await f.act('wizard-next');await f.act('choose-target')
 const {view}=await f.act('wizard-next')
 await f.act('classify',{mode:'ai',consent:true,modelKey:view!.recognitionModelKey})
 return f.settle()
}
async function again(f:Rig){
 await f.act('resume',{consent:true,modelKey:(await f.view()).recognitionModelKey})
 return f.settle()
}
// Reload the on-disk checkpoint inside this task. Closing the application
// deliberately discards unpublished imports and is not a recovery path.
async function reloadCheckpoint(f:Rig){
 const stored=await f.journal()
 const c=f.controller as unknown as {session:ImportSession;validJournal(s:ImportSession,id:string):boolean}
 assert.ok(c.validJournal(stored,stored.id))
 delete stored.classificationGrant;delete stored.structureGrant
 c.session=stored
}
function rehash(draft:ImportStructureDraft){
 const {resultHash,...content}=draft
 return {...content,resultHash:importStructureDraftHash(content)}
}
const invalid:Ai=async()=>({chapterCuts:[],ignoredStarts:[]})

const longFiles=[source(story.repeat(2),'长文.txt','long')]
test('F4/F5 失败保存的待重试前缀不会在真正派发前冒充正在核对',async()=>{
 const sent=Promise.withResolvers<void>(),release=Promise.withResolvers<void>()
 const progress:number[]=[]
 let n=0
 const f=await rig(async r=>{
  if(++n===1)return invalid(r)
  if(n===2){
   sent.resolve()
   await release.promise
   throw Error('HTTP 429')
  }
  return localImportStructureDecision(r.units)
 })
 Object.assign(f.options,{changed:(v:ImportView|null)=>{
  const count=v?.recognition?.structure?.pendingCount
  if(n===1&&count)progress.push(count)
 }})
 try{
  const first=begin(f)
  await sent.promise
  assert.equal((await f.view()).recognition?.structure?.pendingCount,32)
  release.resolve()
  assert.equal((await first).recognition?.state,'failed')
  assert.equal((await f.journal()).structureDraft?.retry?.pending?.count,32)
  assert.ok(!progress.includes(32))
  assert.ok((await again(f)).sourceReady)
  assert.ok(calls(f).slice(2).every(r=>r.units.length<=32))
 }finally{release.resolve();await f.dispose()}
})

for(const limit of [16,8])test('F4 超过 '+limit+' 项总是缺决定时，小批成功后全书沿用，不重发已确认的候选',async()=>{
 const f=await rig(async r=>r.units.length>limit?invalid(r):localImportStructureDecision(r.units),longFiles)
 try{
  const ready=await begin(f),sent=calls(f)
  const failed=limit===8?[64,32,16]:[64,32]
  assert.deepEqual(sent.slice(0,failed.length+1).map(r=>r.units.length),[...failed,limit])
  assert.ok(sent.slice(failed.length).every(r=>r.units.length<=limit),JSON.stringify(sent.map(r=>r.units.length)))
  assert.ok(ready.sourceReady&&!ready.recognition)
  const accepted=sent.slice(failed.length).flatMap(ids)
  assert.equal(accepted.length,216)
  assert.equal(new Set(accepted).size,accepted.length)
  assert.ok(sent.length<=Math.ceil(216/limit)+failed.length)
 }finally{await f.dispose()}
})

for(const replace of [false,true])test('F4 重开检查点后'+(replace?'更换模型丢弃':'同模型复用')+'已验证批量，确认内容不重发',async()=>{
 let completed=0
 const f=await rig(async r=>{
  if(completed>=64)throw Error('HTTP 429')
  if(r.units.length>16)return invalid(r)
  completed+=r.units.length
  return localImportStructureDecision(r.units)
 },longFiles)
 try{
  assert.equal((await begin(f)).recognition?.state,'failed')
  const draft=(await f.journal()).structureDraft!,before=calls(f)
  assert.equal(draft.retry?.batchLimit,16)
  assert.equal(before.at(-1)?.units.length,16)
  assert.equal(draft.batches.flatMap(b=>b.unitIds).length,64)
  for(const batchLimit of [1,8,16.5,64])assert.throws(()=>validateImportStructureDraft(rehash({...draft,retry:{...draft.retry!,batchLimit}})))
  assert.throws(()=>validateImportStructureDraft(rehash({...draft,scopeHash:'1'.repeat(64)})))
  await reloadCheckpoint(f)
  if(replace)f.setModels({text:{...model,authRevision:2},review})
  f.setAi(async r=>localImportStructureDecision(r.units))
  assert.ok((await again(f)).sourceReady)
  const rest=calls(f).slice(before.length)
  assert.equal(rest[0].units.length,replace?64:16)
  assert.ok(rest.every(r=>r.units.length<=(replace?64:16)))
  assert.deepEqual([...draft.batches.flatMap(b=>b.unitIds),...rest.flatMap(ids)],draft.candidates.map(u=>u.id))
 }finally{await f.dispose()}
})

test('F4 缩小到单条后手动恢复成功不会让后续批量退化为单条',async()=>{
 const f=await rig(invalid,longFiles)
 try{
  assert.equal((await begin(f)).recognition?.state,'failed')
  assert.deepEqual(calls(f).map(r=>r.units.length),[64,32,16,8,4,2])
  const draft=(await f.journal()).structureDraft!,before=calls(f).length
  assert.equal(draft.retry?.pending?.count,1)
  assert.equal(draft.retry?.batchLimit,undefined)
  f.setAi(async r=>localImportStructureDecision(r.units))
  assert.ok((await again(f)).sourceReady)
  assert.deepEqual(calls(f).slice(before,before+2).map(r=>r.units.length),[1,64])
 }finally{await f.dispose()}
})

test('F4 内部决定缺失给出安全的卷章提示，截断拆分不改变后续批量',async()=>{
 const f=await rig(invalid)
 try{
  const v=await begin(f)
  assert.match(v.error??'',/卷章.*未确认.*重试/u)
  assert.equal(v.wizard?.stepError,v.error)
 }finally{await f.dispose()}
 let first=true
 const g=await rig(async r=>{
  if(first){first=false;throw Error('模型输出未完整结束')}
  return localImportStructureDecision(r.units)
 },longFiles)
 try{
  assert.ok((await begin(g)).sourceReady)
  assert.deepEqual(calls(g).slice(0,4).map(r=>r.units.length),[64,32,32,64])
 }finally{await g.dispose()}
})

test('F4 验证错误只显示安全说明，不展示返回字段原文',async()=>{
 const f=await rig(async()=>{throw Error('模型返回结构不完整（chapterCuts.不可显示的测试值）')})
 try{
  const v=await begin(f)
  assert.equal(v.recognition?.state,'failed')
  assert.match(v.error??'',/卷章.*格式.*未确认.*重试/u)
  assert.doesNotMatch(JSON.stringify([v.error,v.wizard?.stepError]),/chapterCuts|不可显示/u)
  assert.equal((await f.journal()).structureDraft?.retry?.batchLimit,undefined)
 }finally{await f.dispose()}
})

test('F4 已缩小的后续常规批次不得将同一起点目录与题头拆开',async()=>{
 const many=Array.from({length:54},(_,i)=>source('第一章 标题\n巷口传来脚步声。'+i+'\n',i===33?'独立.txt':'卷'+i+'/正文.txt','f'+i))
 const f=await rig(async r=>r.units.length>16?invalid(r):localImportStructureDecision(r.units),many)
 try{
  const ready=await begin(f),accepted=calls(f).filter(r=>r.units.length<=16)
  assert.ok(ready.sourceReady&&!ready.recognition)
  assert.equal(ready.chapters.length,many.length)
  assert.ok(accepted.some(r=>r.units.length===15))
  const starts=new Set<number>()
  for(const r of accepted)for(const start of new Set(r.units.map(u=>u.start))){
   assert.ok(!starts.has(start))
   starts.add(start)
  }
  assert.equal(starts.size,many.length)
 }finally{await f.dispose()}
})

test('C4 重读检查点从失败子批继续缩小，保留已确认批次和累计重试，成功后清零连续无进展计数',async()=>{
 let n=0
 const f=await rig(async r=>++n===2?localImportStructureDecision(r.units):invalid(r))
 const progress:NonNullable<ImportRecognitionView['structure']>[]=[]
 Object.assign(f.options,{changed:(v:ImportView|null)=>{
  if(v?.recognition?.structure)progress.push(v.recognition.structure)
 }})
 try{
  assert.equal((await begin(f)).recognition?.state,'failed')
  const draft=(await f.journal()).structureDraft!,sent=calls(f)
  assert.deepEqual(sent.map(r=>r.units.length),[64,32,32,16,8,4,2])
  assert.deepEqual(draft.batches[0].unitIds,ids(sent[1]))
  assert.equal(draft.retry?.retries,sent.length-1)
  assert.ok(draft.retry?.lastProgressAt)
  assert.equal(draft.retry.stalled,5)
  assert.throws(()=>validateImportStructureDraft(rehash({...draft,ignoredStarts:[],chapterCuts:[]})))
  await reloadCheckpoint(f)
  assert.equal(calls(f).length,sent.length)
  f.setAi(async r=>localImportStructureDecision(r.units))
  const ready=await again(f)
  assert.ok(ready.sourceReady&&!ready.recognition)
  const resumed=calls(f).slice(sent.length)
  assert.deepEqual(ids(resumed[0]),ids(sent.at(-1)!).slice(0,1))
  assert.deepEqual([...ids(sent[1]),...resumed.flatMap(ids)],draft.candidates.map(u=>u.id))
  assert.ok(progress.some(p=>p.done===32&&p.retries===6&&p.lastConfirmedAt===draft.retry?.lastProgressAt))
  assert.ok(progress.some(p=>p.done===33&&p.retries===7))
  assert.equal(progress.at(-1)?.done,draft.candidates.length)
  assert.ok(progress.every((p,i)=>i===0||p.done>=progress[i-1].done&&p.retries>=progress[i-1].retries))
 }finally{await f.dispose()}
})

test('C4 相同候选与授权连续无进展有终态，重开也不能继续重发，更新授权后可再次明确允许',async()=>{
 const f=await rig(invalid)
 try{
  await begin(f)
  let v=await again(f)
  for(let i=0;i<5&&!v.error?.includes('更换模型');i++)v=await again(f)
  assert.match(v.error??'',/更换模型/u)
  const count=calls(f).length
  assert.ok(count<=8)
  await reloadCheckpoint(f)
  assert.match((await again(f)).error??'',/更换模型/u)
  await f.act('wizard-review-sources')
  await f.act('wizard-next')
  const {view}=await f.act('wizard-next')
  assert.ok(view?.recognitionNeedsStructure)
  await f.act('classify',{mode:'ai',consent:true,structureOnly:true,modelKey:view.recognitionModelKey})
  assert.match((await f.settle()).error??'',/更换模型/u)
  assert.equal(calls(f).length,count)
  f.setModels({text:{...model,authRevision:2},review})
  f.setAi(async r=>localImportStructureDecision(r.units))
  assert.ok((await again(f)).sourceReady)
  assert.deepEqual(ids(calls(f)[count]),ids(calls(f)[0]))
 }finally{await f.dispose()}
})

test('C4 同起点子批不可拆散，拒绝损坏或换范围的恢复记录，兼容没有重试字段的旧检查点',async()=>{
 const many=Array.from({length:18},(_,i)=>source('第一章 标题\n远方传来脚步声。'+i+'\n','卷'+i+'/正文.txt','f'+i))
 const f=await rig(invalid,many)
 try{
  await begin(f)
  const draft=(await f.journal()).structureDraft!,{retry,...legacy}=draft
  assert.doesNotThrow(()=>validateImportStructureDraft(rehash(legacy)))
  assert.ok(retry?.pending)
  assert.equal(draft.candidates[0].start,draft.candidates[1].start)
  const split={count:1,key:importStructureBatchKey(draft.scopeHash,draft.candidates.slice(0,1))}
  for(const patch of [{pending:split},{stalled:-1},{retries:0.5},{lastProgressAt:-1},{modelKey:'x'},{pending:{...retry.pending,key:'0'.repeat(64)}}]){
   assert.throws(()=>validateImportStructureDraft(rehash({...draft,retry:{...retry,...patch}})))
  }
  assert.throws(()=>validateImportStructureDraft(rehash({...draft,scopeHash:'0'.repeat(64)})))
  await again(f)
  for(const r of calls(f))for(const u of r.units)assert.deepEqual(ids(r).filter(id=>draft.candidates.find(c=>c.id===id)?.start===u.start),draft.candidates.filter(c=>c.start===u.start).map(c=>c.id))
 }finally{await f.dispose()}
})

test('C4 失败提示无法写入检查点，停止且不得继续拆批',async()=>{
 const f=await rig(invalid)
 const controller=f.controller as unknown as {checkpoint:(s:ImportSession,epoch:number,fn:()=>void)=>Promise<void>}
 const checkpoint=controller.checkpoint.bind(controller)
 controller.checkpoint=async(s,epoch,fn)=>{
  if(calls(f).length)throw Error('模型输出未完整结束')
  return checkpoint(s,epoch,fn)
 }
 try{
  assert.equal((await begin(f)).recognition?.state,'failed')
  assert.equal(calls(f).length,1)
 }finally{await f.dispose()}
})

test('C4 非自动重试错误只在用户确认后发送，手动连续失败同样受限',async()=>{
 const f=await rig(async()=>{throw Error('HTTP 429')})
 try{
  await begin(f)
  assert.equal(calls(f).length,1)
  for(let i=1;i<8;i++){
   await again(f)
   assert.equal(calls(f).length,i+1)
  }
  assert.match((await again(f)).error??'',/更换模型/u)
  assert.equal(calls(f).length,8)
  assert.equal((await f.journal()).structureDraft?.retry?.retries,7)
 }finally{await f.dispose()}
})

test('C4 收到无效回执但重试前授权发生变化，拒发的请求不计作一次重试',async()=>{
 const f=await rig(async()=>{
  f.setModels({text:{...model,authRevision:2},review})
  throw Error('模型输出未完整结束')
 })
 try{
  await begin(f)
  const draft=(await f.journal()).structureDraft!
  assert.equal(calls(f).length,1)
  assert.equal(draft.retry?.retries,0)
  assert.equal(draft.retry?.stalled,1)
  f.setAi(async r=>localImportStructureDecision(r.units))
  assert.ok((await again(f)).sourceReady)
  assert.deepEqual(ids(calls(f)[1]),ids(calls(f)[0]))
 }finally{await f.dispose()}
})

const titleAsVolume=(r:ImportAiRequest)=>({ignoredStarts:[],chapterCuts:r.units.map(u=>{
  const title=importStructureCandidateMetadata(u).title
  return {start:u.start,candidateId:u.id,title,volume:title}
 })})
test('C4 两批单独合法但合并后卷名回跳，禁止自动重发，手动无进展仍受限',async()=>{
 const text=Array.from({length:98},(_,i)=>'行记片段 '+(i===75?20:i)+'\n\n一阵雨过后，院子里的孩子纷纷跑了出来。\n\n').join('')
 const f=await rig(async r=>titleAsVolume(r),[source(text,'异名卷.txt','v')])
 try{
  assert.equal((await begin(f)).recognition?.state,'failed')
  assert.deepEqual(calls(f).map(r=>r.units.length),[64,34])
  const accepted=ids(calls(f)[0])
  for(let i=0;i<9;i++)await again(f)
  assert.equal(calls(f).length,9)
  const draft=(await f.journal()).structureDraft!
  assert.equal(draft.retry?.stalled,8)
  assert.deepEqual(draft.batches.flatMap(b=>b.unitIds),accepted)
  assert.ok(calls(f).slice(1).every(r=>ids(r).every(id=>!accepted.includes(id))))
  assert.match((await f.view()).error??'',/更换模型/u)
 }finally{await f.dispose()}
})

const explicit='第一卷 晨空\n第一章 远野\n雨后的屋顶闪着微光。\n\n未署名小节\n\n雨后的屋顶闪着微光。\n\n第二章 再见\n黎明屋顶上的猫还在。\n\n第二卷 长风\n第一章 昏月\n树梢有人影晃动。\n'
for(const extra of ['',story])test('C4 明确卷名被模型改成章节标题时不记成功，可重试修正 '+(extra?'非终批':'终批'),async()=>{
 const f=await rig(async r=>titleAsVolume(r),[source(explicit+'\n'+extra,'卷标.txt','v')])
 try{
  const v=await begin(f)
  assert.equal(v.recognition?.state,'failed')
  assert.equal(v.recognition.structure?.done,0)
  assert.match(v.error??'',/卷归属/u)
  assert.equal(calls(f).length,1)
  assert.equal((await f.journal()).structureDraft?.retry?.stalled,1)
  f.setAi(async r=>localImportStructureDecision(r.units))
  const ready=await again(f)
  assert.ok(ready.sourceReady&&!ready.recognition)
  assert.deepEqual(ids(calls(f)[0]),ids(calls(f)[1]))
  assert.deepEqual(ready.chapters.map(c=>c.volume),['晨空','晨空','长风'])
 }finally{await f.dispose()}
})

const ambiguous='第一卷 旅程\n第四十一章 新的旅程\n'+'主线正文。'.repeat(30)+'\n\n番外\n\n番外\n\n一个普通人的日常（一）\n'+'番外正文。'.repeat(30)+'\n\n未署名小节\n\n又一天过去了。'
function ambiguousParentDecision(r:ImportAiRequest){
  const chosen=r.units.filter(u=>['第一卷 旅程','一个普通人的日常（一）'].includes(importStructureCandidateMetadata(u).title))
  return {chapterCuts:chosen.map((u,i)=>({start:u.start,candidateId:u.id,title:importStructureCandidateMetadata(u).title,volume:i?'番外':'旅程'})),ignoredStarts:r.units.filter(u=>!chosen.includes(u)).map(u=>u.start)}
}
for(const extra of ['',story])test('C4 多个候选父卷无法唯一归一化，验证失败不落成确认 '+(extra?'非终批':'终批'),async()=>{
 let initial=true
 const f=await rig(async r=>{
  if(!initial)return localImportStructureDecision(r.units)
  initial=false
  return ambiguousParentDecision(r)
 },[source(ambiguous+'\n\n'+extra,'父卷.txt','v')])
 try{
  const v=await begin(f)
  assert.equal(v.recognition?.state,'failed')
  assert.equal(calls(f).length,1)
  const draft=(await f.journal()).structureDraft!
  assert.equal(draft.batches.length,0)
  assert.equal(draft.retry?.stalled,1)
  f.setAi(async r=>localImportStructureDecision(r.units))
  assert.ok((await again(f)).sourceReady)
  assert.equal(calls(f).length,extra?3:2)
  assert.deepEqual(ids(calls(f)[1]),ids(calls(f)[0]))
 }finally{await f.dispose()}
})

for(const [book,invalidBatch,index] of [[explicit,titleAsVolume,0],[explicit,titleAsVolume,1],[ambiguous,ambiguousParentDecision,0]] as const)test('C4 旧草稿已记完成但'+(book===explicit?'卷名冲突':'父卷不唯一')+'，更换模型后只重新核对错误的第 '+(index+1)+' 批',async()=>{
 const text=index===0?book+'\n\n'+story:story+book
 const f=await rig(async r=>{if(r.units.length===64)return localImportStructureDecision(r.units);throw Error('HTTP 401')},[source(text,'旧稿.txt','v')])
 try{
  await begin(f)
  const stored=await f.journal(),draft=stored.structureDraft!,sent=calls(f)
  assert.equal(draft.batches.length,1)
  const {retry,...legacy}=draft,wrong=invalidBatch(sent[index]),right=localImportStructureDecision(sent[1-index].units)
  const batches=sent.map(r=>({key:importStructureBatchKey(draft.scopeHash,r.units),unitIds:ids(r)}))
  stored.structureDraft=rehash({...legacy,batches,chapterCuts:[...right.chapterCuts,...wrong.chapterCuts],ignoredStarts:[...right.ignoredStarts,...wrong.ignoredStarts]})
  validateImportStructureDraft(stored.structureDraft)
  const c=f.controller as unknown as {session:ImportSession}
  c.session=stored
  f.setModels({text:{...model,authRevision:2},review})
  f.setAi(async r=>localImportStructureDecision(r.units))
  const ready=await again(f)
  assert.ok(ready.sourceReady&&!ready.recognition)
  assert.equal(calls(f).length,3)
  assert.deepEqual(ids(calls(f)[2]),ids(sent[index]))
 }finally{await f.dispose()}
})

for(const count of [48,60,63])test('F4 非整批 '+count+' 项在模型仅接受 8 项时，一次授权覆盖所有候选',async()=>{
 const input=story.split('行记片段 ').slice(1,count+1).map(x=>'行记片段 '+x).join('')
 const f=await rig(async r=>r.units.length>8?invalid(r):localImportStructureDecision(r.units),[source(input,'分册.txt','odd')])
 try{
  const result=await begin(f),sent=calls(f),sizes=sent.map(r=>r.units.length)
  assert.equal(sizes[0],count)
  assert.ok(result.sourceReady&&!result.recognition,JSON.stringify(sizes))
  assert.ok(sizes.slice(sizes.indexOf(8)).every(n=>n<=8))
  const accepted=sent.filter(r=>r.units.length<=8).flatMap(ids)
  assert.equal(accepted.length,count)
  assert.equal(new Set(accepted).size,count)
 }finally{await f.dispose()}
})
