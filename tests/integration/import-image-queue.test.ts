import assert from 'node:assert/strict'
import {before,after,test} from 'node:test'
import {mkdir,mkdtemp,realpath,rm} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import sharp from 'sharp'
import {Workspaces} from '../../desktop/service/workspaces'
import {loadDatabaseSeed} from '../../desktop/service/database/seed'
import {prisma} from '../../src/lib/db'
import {publishNovelImport,readNovelImportRecord} from '../../desktop/service/novel-import-publish'
import {ModelRepository,type ModelDraft} from '../../desktop/main/model-repository'
import {ModelGateway} from '../../desktop/core/model-authorization'
import {ModelService} from '../../desktop/main/model-service'
import {configureModelTransport} from '../../desktop/service/models'
import {longTaskQueue} from '../../src/lib/long-task'
import {IMPORT_IMAGE_QUEUE_KEY,controlImportImages,createImportImageQueue,readImportImageStatus,runNextImportImage,type ImportImageJobInput,type ImportImageQueue} from '../../desktop/service/import-image-queue'
import {GET as routeGet,POST as routePost} from '../../desktop/handlers/novels/[id]/import-images/route'
import {legacySceneFixture,filesF,rosterAi,toTree,toStep,linesAi,touchesAi,entityResult,entityName,type Ai} from '../helpers/novel-import-wizard-fixture'
import type {ImportModel} from '../../desktop/shared/novel-import'

/* docs/617 IIQ-I*: a synthetic import drives the real controller and publish into a disposable PGlite workspace;
 * images come from the real main-process ModelService over a controlled in-test image endpoint. No user data, key or book. */
const protection={isEncryptionAvailable:()=>true,encryptString:(s:string)=>Buffer.from(s),decryptString:(b:Buffer)=>b.toString()}
const draft:ModelDraft={name:'受控图像端点',provider:'custom',protocol:'openai',modelId:'controlled-image',endpoint:'http://127.0.0.1:19617/v1',kind:'IMAGE',contextWindow:0,enabled:true,thinkingLevels:[],defaultThinking:'default',apiKey:'controlled-key'}
let root:string,works:Workspaces,repository:ModelRepository,service:ModelService,png:Buffer
const net={prompts:[] as string[],active:0,max:0,delay:0,fail:(_prompt:string)=>false as boolean}
const starts:Record<string,unknown>[]=[]
let work:{workId:string;novelId:string}
const targets:string[]=[]
async function currentModel():Promise<ImportModel>{const m=(await repository.read()).models[0];return {id:m.id,name:m.name,modelId:m.modelId,endpoint:m.endpoint,authRevision:m.authRevision,contextWindow:0}}
before(async()=>{
 root=await realpath(await mkdtemp(join(tmpdir(),'iiq-')));await mkdir(join(root,'app'))
 works=new Workspaces(join(root,'app'),resolve('prisma/migrations'),await loadDatabaseSeed(resolve('prisma/empty-database.json')));await works.initialize()
 png=await sharp({create:{width:8,height:8,channels:4,background:'#456'}}).png().toBuffer()
 const gateway=new ModelGateway({keyFor:(id,rev)=>repository.keyFor(id,rev),fetch:async(_url,init)=>{
  const prompt=String(JSON.parse(String(init?.body)).prompt);net.prompts.push(prompt);net.active++;net.max=Math.max(net.max,net.active)
  try{if(net.delay)await new Promise((r,j)=>{const t=setTimeout(r,net.delay);init?.signal?.addEventListener('abort',()=>{clearTimeout(t);j(init.signal!.reason)},{once:true})})
   if(net.fail(prompt))return Response.json({error:{message:'controlled failure'}},{status:500})
   return Response.json({data:[{url:'http://127.0.0.1:19617/a.png'}]})}finally{net.active--}
 },imageResource:{fetch:async()=>new Response(Uint8Array.from(png))}})
 repository=new ModelRepository(join(root,'state.json'),protection,gateway);service=new ModelService(repository,gateway)
 let state=await repository.saveModel(0,draft);state.settings.agent.imageModelId=state.models[0].id;await repository.updateSettings(state.revision,state.settings)
 configureModelTransport(async(method,value)=>{
  if(method==='model.defaults')return service.defaults() as never
  if(method==='model.resolve')return service.resolve(value) as never
  if(method==='model.image.start'){starts.push(structuredClone(value) as Record<string,unknown>);return service.startImage(value) as never}
  if(method==='model.read')return service.read(value) as never
  if(method==='model.cancel')return service.cancel(value) as never
  throw Error('Unexpected main request: '+method)
 })
})
after(async()=>{await service?.close();await works?.close();for(const t of targets)await rm(t,{recursive:true,force:true});if(root)await rm(root,{recursive:true,force:true})})

function lookAi(base:Ai):Ai{return async r=>{
 if(r.intent==='entity'&&r.kind==='character')return entityResult(r,():Record<string,string>=>entityName(r)==='顾三'?{}:{appearance:'清瘦',clothing:'青布长衫'})
 if(r.intent==='entity'&&r.kind==='scene'){const own=r.entities!.find(e=>e.name===entityName(r))!;return entityResult(r,():Record<string,string>=>({...(own.parentId?{parentId:own.parentId}:{}),exteriorDescription:'青石城墙'}))}
 if(r.intent==='entity'&&r.kind==='item')return entityResult(r,()=>({appearance:'锈蚀的青铜'}))
 if(r.intent==='entity'&&r.kind==='world')return entityResult(r)
 return base(r)
}}
const run=<T,>(fn:()=>Promise<T>)=>works.run(work.workId,fn)
const queue=()=>run(async()=>{const row=await prisma.systemConfig.findUnique({where:{key:IMPORT_IMAGE_QUEUE_KEY}});return row?.value as unknown as ImportImageQueue|undefined})
async function drain(limit=50){const results:string[]=[];for(let i=0;i<limit;i++){const r=await run(()=>runNextImportImage(work.novelId));results.push(r.result);if(r.result==='idle'||r.result==='paused'||r.status.state==='finished'||r.status.state==='none')break}return results}
async function craft(jobs:ImportImageJobInput[]){const m=await currentModel();await run(async()=>{await prisma.systemConfig.deleteMany({where:{key:IMPORT_IMAGE_QUEUE_KEY}});await prisma.$transaction(tx=>createImportImageQueue(tx,{models:{character:{id:m.id,name:m.name,authRevision:m.authRevision},scene:{id:m.id,name:m.name,authRevision:m.authRevision},item:{id:m.id,name:m.name,authRevision:m.authRevision}},jobs}))})}
const characters=()=>run(()=>prisma.character.findMany({where:{novelId:work.novelId},orderBy:{name:'asc'}}))

test('IIQ-U07/I01/I02/I04/I05: the wizard imports without images and the save queues one per imported entity and kind',{timeout:240000},async()=>{
 const f=await legacySceneFixture(filesF(),rosterAi());f.setAi(touchesAi(linesAi(lookAi(f.handler()))));f.setImageModel(await currentModel())
 f.options.publish=async input=>publishNovelImport(works,input)
 try{
  await toTree(f);await f.act('wizard-next',{consent:true})
  await toStep(f,'detect-char');await f.act('wizard-set-images',{avatar:true,portrait:true});await f.act('wizard-next',{imageConsent:true})
  let v=await toStep(f,'detect-scene');await f.act('wizard-set-images',{exterior:true});await f.act('wizard-next',{imageConsent:true})
  v=await toStep(f,'detect-item');await f.act('wizard-set-images',{icon:true});await f.act('wizard-next',{imageConsent:true})
  v=await toStep(f,'verify');assert.ok(v.wizard!.tasks.every(t=>t.kind!=='image'),'no image task while importing')
  assert.equal(net.prompts.length,0,'no image request while importing')
  assert.deepEqual(v.wizard!.deferredImages?.character,{images:['avatar','portrait'],model:{id:(await currentModel()).id,name:'受控图像端点'}})
  await f.act('wizard-next');const done=await f.settle();assert.equal(done.phase,'completed',done.error)
  work={workId:done.publication!.workId!,novelId:done.publication!.novelId!}
  // The saved work lives in the fixture's target folder; only the import journal is removed here.
 }finally{await f.controller.close().catch(()=>undefined);await rm(f.root,{recursive:true,force:true});targets.push(f.target)}
 const q=(await queue())!,cs=await characters(),items=await run(()=>prisma.item.findMany({where:{novelId:work.novelId}})),scenes=await run(()=>prisma.scene.findMany({where:{novelId:work.novelId}}))
 assert.ok(scenes.length>0&&items.length>0)
 assert.equal(q.total,cs.length*2+scenes.length+items.length);assert.equal(q.jobs.length,q.total)
 assert.deepEqual(q.jobs.map(j=>j.owner),[...Array(cs.length*2).fill('character'),...Array(scenes.length).fill('scene'),...Array(items.length).fill('item')])
 assert.ok(q.jobs.filter(j=>j.owner==='scene').every(j=>j.kind==='exterior'&&scenes.some(x=>x.id===j.entityId)))
 assert.deepEqual(new Set(q.jobs.filter(j=>j.owner==='character').map(j=>j.entityId)),new Set(cs.map(c=>c.id)))
 assert.ok(q.jobs.filter(j=>j.owner==='item').every(j=>items.some(i=>i.id===j.entityId)&&j.kind==='icon'))
 assert.equal(q.models.character?.id,(await currentModel()).id);assert.equal(q.models.scene?.id,(await currentModel()).id)
 const record=await run(()=>readNovelImportRecord(work.novelId)) as {record:{wizard:{queuedImages?:Record<string,boolean>}}}
 assert.deepEqual(record.record.wizard.queuedImages,{avatar:true,portrait:true,exterior:true,icon:true})
 assert.equal(net.prompts.length,0)
})

test('IIQ-I10/I11/I16/I17/I23/U23: the queue makes each image through the panel path in the background, skipping entities without a look',{timeout:120000},async()=>{
 const before=(await queue())!.total
 const results=await drain()
 const cs=await characters(),gu=cs.find(c=>c.name==='顾三')!,others=cs.filter(c=>c.id!==gu.id)
 assert.ok(others.length>0)
 for(const c of others){assert.ok(c.avatarUrl?.startsWith('/_desktop/assets/'+work.workId+'/'),c.name);assert.ok(c.portraitUrl)}
 assert.equal(gu.avatarUrl,null,'no look, no image')
 const images=await run(()=>prisma.characterImage.findMany({where:{characterId:{in:others.map(c=>c.id)}}}))
 assert.equal(images.length,others.length*2);assert.ok(images.every(i=>i.source==='AI'&&i.prompt))
 const items=await run(()=>prisma.item.findMany({where:{novelId:work.novelId}}));assert.ok(items.every(i=>i.iconUrl))
 const scenes=await run(()=>prisma.scene.findMany({where:{novelId:work.novelId},include:{images:true}}))
 for(const sc of scenes){assert.ok(sc.exteriorImageUrl?.startsWith(`/api/novels/${work.novelId}/scenes/${sc.id}/images/`),sc.name);assert.equal(sc.images.filter(i=>i.kind==='exterior'&&i.source==='AI').length,1);assert.equal(sc.interiorImageUrl,null)}
 assert.equal(await queue(),undefined,'finished queue is removed')
 assert.equal(results.filter(r=>r==='skipped').length,2);assert.equal(results.filter(r=>r==='done').length,before-2)
 assert.equal(net.max,1,'one image at a time');assert.ok(starts.length>0&&starts.every(s=>s.background===true),'background calls only')
 assert.equal(service.activeCount,0)
 assert.deepEqual(await run(()=>readImportImageStatus()),{state:'none',total:0,done:0,skipped:0,failed:0,pending:0,failures:[]})
})

test('IIQ-I12/I13: nothing starts while other AI work runs, and one work runs one image at a time',{timeout:60000},async()=>{
 const [c]=await characters();await run(()=>prisma.character.update({where:{id:c.id},data:{avatarUrl:null}}))
 await craft([{owner:'character',entityId:c.id,kind:'avatar'}]);const calls=net.prompts.length
 const release=await longTaskQueue.acquire()
 try{assert.equal((await run(()=>runNextImportImage(work.novelId))).result,'busy');assert.equal(net.prompts.length,calls)}finally{release()}
 net.delay=300
 try{const [a,b]=await Promise.all([run(()=>runNextImportImage(work.novelId)),new Promise(r=>setTimeout(r,50)).then(()=>run(()=>runNextImportImage(work.novelId)))])
  assert.deepEqual([a.result,b.result].sort(),['busy','done']);assert.equal(net.prompts.length,calls+1)}finally{net.delay=0}
})

test('IIQ-I14/I15: a changed image model pauses the queue until the author picks the current one',{timeout:60000},async()=>{
 const [c]=await characters();await run(()=>prisma.character.update({where:{id:c.id},data:{avatarUrl:null}}))
 await craft([{owner:'character',entityId:c.id,kind:'avatar'}])
 const m=(await repository.read()).models[0];await repository.saveModel((await repository.read()).revision,{...draft,id:m.id,apiKey:'rotated-key'})
 assert.notEqual((await currentModel()).authRevision,m.authRevision)
 const calls=net.prompts.length,r=await run(()=>runNextImportImage(work.novelId))
 assert.equal(r.result,'paused');assert.equal(r.status.paused,'model');assert.equal(r.status.currentModelName,'受控图像端点');assert.equal(net.prompts.length,calls)
 await assert.rejects(run(()=>controlImportImages({action:'resume'})),/图像模型配置已变化/)
 const s=await run(()=>controlImportImages({action:'resume',useCurrentModel:true}));assert.equal(s.state,'active')
 assert.equal((await queue())!.models.character!.authRevision,(await currentModel()).authRevision)
 assert.equal((await run(()=>runNextImportImage(work.novelId))).result,'done')
})

test('IIQ-I16b/I18/I21: an existing image is kept; two failures mark a job failed until retried',{timeout:60000},async()=>{
 const cs=await characters(),[a,b]=cs.filter(c=>c.name!=='顾三')
 await run(()=>prisma.character.update({where:{id:b.id},data:{portraitUrl:null}}))
 await craft([{owner:'character',entityId:a.id,kind:'avatar'},{owner:'character',entityId:b.id,kind:'portrait'}])
 const calls=net.prompts.length;let r=await run(()=>runNextImportImage(work.novelId))
 assert.equal(r.result,'skipped','a already has an avatar');assert.equal(net.prompts.length,calls)
 assert.equal((await characters()).find(c=>c.id===a.id)!.avatarUrl,a.avatarUrl)
 net.fail=()=>true
 try{
  r=await run(()=>runNextImportImage(work.novelId));assert.equal(r.result,'failed');assert.equal((await queue())!.jobs[0].attempts,1);assert.equal((await queue())!.jobs[0].state,'pending')
  r=await run(()=>runNextImportImage(work.novelId));assert.equal(r.status.failed,1);assert.equal(r.status.state,'finished');assert.equal(r.status.failures[0].name,b.name);assert.match(r.status.failures[0].error,/[一-龥]/u)
  assert.equal((await run(()=>runNextImportImage(work.novelId))).result,'idle')
 }finally{net.fail=()=>false}
 const s=await run(()=>controlImportImages({action:'retry'}));assert.equal(s.pending,1);assert.equal((await queue())!.jobs[0].attempts,0)
 assert.equal((await run(()=>runNextImportImage(work.novelId))).result,'done');assert.equal(await queue(),undefined)
})

test('IIQ-I19/I20/I22: pausing stops the image in flight and keeps it; a result merges with changes made meanwhile; dismiss removes the list',{timeout:60000},async()=>{
 const cs=(await characters()).filter(c=>c.name!=='顾三')
 for(const c of cs)await run(()=>prisma.character.update({where:{id:c.id},data:{avatarUrl:null}}))
 await craft(cs.map(c=>({owner:'character',entityId:c.id,kind:'avatar'})))
 net.delay=2000
 try{
  const running=run(()=>runNextImportImage(work.novelId));await new Promise(r=>setTimeout(r,300))
  const paused=await run(()=>controlImportImages({action:'pause'}));assert.equal(paused.paused,'user')
  const r=await running;assert.equal(r.result,'stopped');const q=(await queue())!;assert.equal(q.jobs.length,cs.length);assert.equal(q.jobs[0].attempts,0);assert.equal(q.paused,'user')
  assert.equal((await run(()=>runNextImportImage(work.novelId))).result,'paused')
  await run(()=>controlImportImages({action:'resume'}))
  net.delay=600
  const second=run(()=>runNextImportImage(work.novelId));await new Promise(r=>setTimeout(r,200))
  await run(()=>prisma.$transaction(async tx=>{const row=await tx.systemConfig.findUnique({where:{key:IMPORT_IMAGE_QUEUE_KEY}});const v=row!.value as unknown as ImportImageQueue;v.jobs[1].state='failed';v.jobs[1].error='外部标记';await tx.systemConfig.update({where:{key:IMPORT_IMAGE_QUEUE_KEY},data:{value:v as never}})}))
  assert.equal((await second).result,'done');const merged=(await queue())!;assert.equal(merged.done,1);assert.equal(merged.jobs[0].state,'failed');assert.equal(merged.jobs[0].error,'外部标记')
 }finally{net.delay=0}
 const s=await run(()=>controlImportImages({action:'dismiss'}));assert.equal(s.state,'none');assert.equal(await queue(),undefined)
})

test('IIQ-I18s/I19s/I26: scene images keep stop and model errors, use a new claim per attempt, and retry after two failures',{timeout:90000},async()=>{
 const [scene]=await run(()=>prisma.scene.findMany({where:{novelId:work.novelId},orderBy:{name:'asc'}}))
 const clear=()=>run(()=>prisma.scene.update({where:{id:scene.id},data:{exteriorImageUrl:null}}))
 await clear();await craft([{owner:'scene',entityId:scene.id,kind:'exterior'}])
 // A stop from main (close) is not a failure: the job stays pending with no attempt counted.
 net.delay=2000
 try{const r=run(()=>runNextImportImage(work.novelId));await new Promise(x=>setTimeout(x,300));await service.cancelBackground();assert.equal((await r).result,'stopped')}finally{net.delay=0;service.resume()}
 let q=(await queue())!;assert.equal(q.jobs[0].attempts,0);assert.equal(q.jobs[0].state,'pending')
 // Two real failures, then 重试失败项 makes the image: each attempt has its own claim.
 net.fail=()=>true
 try{for(let i=0;i<2;i++)assert.equal((await run(()=>runNextImportImage(work.novelId))).result,'failed')}finally{net.fail=()=>false}
 q=(await queue())!;assert.equal(q.jobs[0].state,'failed')
 await run(()=>controlImportImages({action:'retry'}))
 assert.equal((await run(()=>runNextImportImage(work.novelId))).result,'done')
 const after=await run(()=>prisma.scene.findUnique({where:{id:scene.id}}));assert.ok(after!.exteriorImageUrl)
 const claims=await run(()=>prisma.sceneImageRequest.findMany({where:{sceneId:scene.id,operationId:{startsWith:'import-image-'}}}))
 assert.equal(new Set(claims.map(c=>c.operationId)).size,claims.length)
 const mine=claims.filter(c=>c.operationId.startsWith('import-image-'+q.id!.slice(0,8)));assert.equal(mine.length,4,'stop, two failures and the retry each had their own claim');assert.equal(mine.filter(c=>c.status==='complete').length,1)
 // A claim left pending by a crash is never taken as a made image.
 await clear();await craft([{owner:'scene',entityId:scene.id,kind:'exterior'}])
 const fresh=(await queue())!.id!.slice(0,8)
 await run(()=>prisma.sceneImageRequest.create({data:{userId:'local-author',novelId:work.novelId,sceneId:scene.id,kind:'exterior',operationId:`import-image-${fresh}-j-0-1`,requestHash:'x'}}))
 const r=await run(()=>runNextImportImage(work.novelId));assert.equal(r.result,'failed');assert.equal((await queue())!.jobs[0].attempts,1)
 assert.equal((await run(()=>prisma.scene.findUnique({where:{id:scene.id}})))!.exteriorImageUrl,null)
 await run(()=>controlImportImages({action:'dismiss'}))
})

test('IIQ-I27: a foreground task waiting for a slot stops the background image, which stays pending',{timeout:60000},async()=>{
 const [c]=(await characters()).filter(c=>c.name!=='顾三');await run(()=>prisma.character.update({where:{id:c.id},data:{avatarUrl:null}}))
 await craft([{owner:'character',entityId:c.id,kind:'avatar'}]);net.delay=3000
 assert.equal(longTaskQueue.limit,2,'default of two long tasks')
 try{
  const bg=run(()=>runNextImportImage(work.novelId));for(let i=0;i<300&&!net.active;i++)await new Promise(r=>setTimeout(r,10));assert.equal(net.active,1);assert.equal(longTaskQueue.active,1)
  // The author starts one task (a free slot), then a second one that would have to wait behind the image.
  const first=await longTaskQueue.acquire()
  const t=performance.now(),second=await longTaskQueue.acquire(),waited=performance.now()-t;second();first()
  assert.ok(waited<1000,`foreground waited ${Math.round(waited)} ms`);assert.equal((await bg).result,'busy')
  const q=(await queue())!;assert.equal(q.jobs[0].state,'pending');assert.equal(q.jobs[0].attempts,0)
 }finally{net.delay=0}
 assert.equal((await run(()=>runNextImportImage(work.novelId))).result,'done')
})

test('IIQ-I28: a list of 25000 images (5000 of each kind) is stored and one step over it stays cheap',{timeout:120000},async()=>{
 const cs=await characters(),jobs:ImportImageJobInput[]=[]
 for(let i=0;i<10000;i++)jobs.push({owner:'character',entityId:cs[i%cs.length].id,kind:i%2?'portrait':'avatar'})
 for(let i=0;i<10000;i++)jobs.push({owner:'scene',entityId:'scene-'+i,kind:i%2?'interior':'exterior'})
 for(let i=0;i<5000;i++)jobs.push({owner:'item',entityId:'item-'+i,kind:'icon'})
 await craft(jobs)
 const t=performance.now(),r=await run(()=>runNextImportImage(work.novelId)),ms=performance.now()-t
 assert.equal(r.result,'skipped');assert.equal(r.status.total,25000);assert.equal(r.status.pending,24999)
 assert.ok(ms<2000,`one step took ${Math.round(ms)} ms`)
 const size=JSON.stringify((await queue())!).length;assert.ok(size<4_000_000,`stored list is ${size} bytes`)
 await run(()=>controlImportImages({action:'dismiss'}))
})

test('IIQ-I03: the list is written inside the caller transaction, so a failure leaves neither the list nor the other writes',{timeout:60000},async()=>{
 await run(()=>prisma.systemConfig.deleteMany({where:{key:IMPORT_IMAGE_QUEUE_KEY}}))
 const m=await currentModel(),marker='desktop:iiq-i03-marker'
 // An invalid model record makes the list fail its own schema after another row was written in the same transaction.
 await assert.rejects(run(()=>prisma.$transaction(async tx=>{
  await tx.systemConfig.create({data:{key:marker,value:{written:true}}})
  await createImportImageQueue(tx,{models:{character:{id:m.id,name:'名'.repeat(301),authRevision:m.authRevision}},jobs:[{owner:'character',entityId:'x',kind:'avatar'}]})
 })),/后台图片清单无效/)
 assert.equal(await run(()=>prisma.systemConfig.findUnique({where:{key:marker}})),null,'the other write rolled back');assert.equal(await queue(),undefined)
 // No job, no row.
 await run(()=>prisma.$transaction(tx=>createImportImageQueue(tx,{models:{},jobs:[]})));assert.equal(await queue(),undefined)
})

test('IIQ-I24/I25: a damaged list is reported and kept; the route checks its input',{timeout:60000},async()=>{
 const [c]=await characters()
 await run(async()=>{await prisma.systemConfig.create({data:{key:IMPORT_IMAGE_QUEUE_KEY,value:{version:1,jobs:'bad'}}})})
 await assert.rejects(run(()=>runNextImportImage(work.novelId)),/后台图片清单无效/)
 assert.deepEqual((await queue()) as unknown,{version:1,jobs:'bad'})
 const ctx={params:Promise.resolve({id:work.novelId})}
 const got=await run(()=>routeGet(new Request('http://local/x'),ctx));assert.equal(got.status,409)
 await run(()=>prisma.systemConfig.delete({where:{key:IMPORT_IMAGE_QUEUE_KEY}}))
 const post=(body:unknown)=>run(()=>routePost(new Request('http://local/x',{method:'POST',body:JSON.stringify(body)}),ctx))
 assert.equal((await post({action:'explode'})).status,400);assert.equal((await post({action:'run',extra:1})).status,400);assert.equal((await post({action:'resume',useCurrentModel:false})).status,400)
 const ok=await post({action:'run'});assert.equal(ok.status,200);assert.equal((await ok.json() as {result:string}).result,'idle')
 void c
})
