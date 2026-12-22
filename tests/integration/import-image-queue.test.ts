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
async function craft(jobs:ImportImageJobInput[],contextGrants:Partial<Record<ImportImageJobInput['owner'],{allowContext?:true}>>={character:{allowContext:true},item:{allowContext:true},scene:{allowContext:true}}){const m=await currentModel();await run(async()=>{await prisma.systemConfig.deleteMany({where:{key:IMPORT_IMAGE_QUEUE_KEY}});await prisma.$transaction(tx=>createImportImageQueue(tx,{contextGrants,models:{character:{id:m.id,name:m.name,authRevision:m.authRevision},scene:{id:m.id,name:m.name,authRevision:m.authRevision},item:{id:m.id,name:m.name,authRevision:m.authRevision}},jobs}))})}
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
 assert.deepEqual(q.allowContext,['character','scene','item'])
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

test('696-Q5: authorised jobs use this entity’s clues without filling profile fields or repeating images',{timeout:60000},async()=>{
 const [bio,action,empty]=await characters()
 const scene=await run(()=>prisma.scene.findFirstOrThrow({where:{novelId:work.novelId}}))
 const blank={bio:'',appearance:'',clothing:'',personality:'',occupation:'',habits:'',age:'',gender:'',height:'',weight:'',build:'',faceShape:'',avatarUrl:null,portraitUrl:null}
 await run(async()=>{
  await prisma.character.update({where:{id:bio.id},data:{...blank,bio:'首次登场是一团无五官的雾，后来化作猎犬。'}})
  await prisma.character.update({where:{id:action.id},data:{...blank,habits:'常倒挂在树枝上。'}})
  await prisma.character.update({where:{id:empty.id},data:{...blank,appearance:'未提及'}})
  await prisma.scene.update({where:{id:scene.id},data:{description:'',interiorDescription:'',interiorImageUrl:null,backstory:'这里曾是排练皮影戏的场地。',exteriorDescription:'外墙雕有龙纹。'}})
 })
 const calls=net.prompts.length
 await craft([{owner:'character',entityId:bio.id,kind:'avatar'},{owner:'character',entityId:bio.id,kind:'portrait'},
  {owner:'character',entityId:action.id,kind:'portrait'},{owner:'scene',entityId:scene.id,kind:'interior'},
  {owner:'character',entityId:bio.id,kind:'avatar'},{owner:'character',entityId:empty.id,kind:'avatar'},{owner:'item',entityId:'deleted',kind:'icon'}])
 assert.deepEqual(await drain(6),['done','done','done','done','skipped','skipped'])
 const result=await run(()=>runNextImportImage(work.novelId))
 assert.equal(result.status.done,4);assert.equal(result.status.skipped,3)
 assert.deepEqual(result.status.skipReasons,{missing:1,exists:1,'no-look':1})
 const sent=net.prompts.slice(calls)
 assert.equal(sent.length,4)
 for(const prompt of sent.slice(0,2)){
  assert.match(prompt,/无五官的雾/);assert.match(prompt,/优先.*首次登场/)
  assert.doesNotMatch(prompt,/五官清晰|单人全身站姿|倒挂/)
 }
 assert.match(sent[2],/倒挂/);assert.match(sent[3],/皮影戏/);assert.doesNotMatch(sent[3],/龙纹|内部布局|外立面|入口/)
 const saved=(await characters()).find(c=>c.id===bio.id)!
 assert.equal(saved.appearance,'');assert.equal(saved.clothing,'');assert.ok(saved.avatarUrl&&saved.portraitUrl)
 const savedScene=await run(()=>prisma.scene.findUniqueOrThrow({where:{id:scene.id}}))
 assert.equal(savedScene.interiorDescription,'');assert.ok(savedScene.interiorImageUrl)
 await run(()=>prisma.character.update({where:{id:bio.id},data:{appearance:'扁平的铜片，无面孔',avatarUrl:null,bio:'后期变成石头'}}))
 await craft([{owner:'character',entityId:bio.id,kind:'avatar'}]);assert.deepEqual(await drain(),['done'])
 assert.match(net.prompts.at(-1)!,/扁平的铜片/);assert.doesNotMatch(net.prompts.at(-1)!,/石头|五官清晰/)
})

test('696-Q5: stored queues created before expanded consent stay limited to the original fields',{timeout:60000},async()=>{
 const [c]=await characters()
 const sc=await run(()=>prisma.scene.findFirstOrThrow({where:{novelId:work.novelId}}))
 await run(async()=>{
  await prisma.character.update({where:{id:c.id},data:{appearance:'',clothing:'',bio:'守夜的更夫',avatarUrl:null}})
  await prisma.scene.update({where:{id:sc.id},data:{description:'用于晾晒药草的屋子。',interiorDescription:'',interiorImageUrl:null}})
 })
 const jobs:ImportImageJobInput[]=[{owner:'character',kind:'avatar',entityId:c.id},{owner:'scene',kind:'interior',entityId:sc.id}]
 await craft(jobs)
 const legacy=(await queue())!
 delete legacy.allowContext
 await run(()=>prisma.systemConfig.update({where:{key:IMPORT_IMAGE_QUEUE_KEY},data:{value:legacy}}))
 const calls=net.prompts.length
 assert.deepEqual(await drain(),['skipped','skipped'])
 assert.equal(net.prompts.length,calls)
 // A saved v1 draft may already contain an old character grant before
 // the author confirms the scene roster in the new version.
 await craft(jobs,{character:{},scene:{allowContext:true}})
 assert.deepEqual((await queue())!.allowContext,['scene'])
 assert.deepEqual(await drain(),['skipped','done'])
 assert.equal(net.prompts.length,calls+1)
 await run(()=>prisma.scene.update({where:{id:sc.id},data:{interiorImageUrl:null}}))
 await craft(jobs)
 assert.deepEqual(await drain(),['done','done'])
 assert.match(net.prompts.at(-2)!,/守夜的更夫/);assert.match(net.prompts.at(-1)!,/晾晒药草/)
})

test('696-Q5: item headings, empty labels and unknowns do not trigger image generation or enter the prompt',{timeout:60000},async()=>{
 const item=await run(()=>prisma.item.findFirstOrThrow({where:{novelId:work.novelId}}))
 const jobs:ImportImageJobInput[]=[{owner:'item',kind:'icon',entityId:item.id}]
 const description='## 物品简介\n'+item.name+'的资料。\n- **外观**：原文未提及。\n- 用途：暂无描述。\n![示意图](https://invalid.example/sample.png)'
 const update=(appearance:string)=>run(()=>prisma.item.update({where:{id:item.id},data:{appearance,description,iconUrl:null}}))
 const calls=net.prompts.length
 await update('外形不详。');await craft(jobs)
 assert.deepEqual(await drain(),['skipped']);assert.equal(net.prompts.length,calls)
 await update('没有刻度的[铜尺](https://invalid.example/link)。');await craft(jobs)
 assert.deepEqual(await drain(),['done']);assert.equal(net.prompts.length,calls+1)
 assert.match(net.prompts.at(-1)!,/没有刻度的铜尺/)
 assert.doesNotMatch(net.prompts.at(-1)!,/invalid\.example|暂无描述|原文未提及/)
 const after=await run(()=>prisma.item.findUniqueOrThrow({where:{id:item.id}}))
 assert.ok(after.iconUrl);assert.equal(after.description,description)
})

test('696-Q5: migrated queues with unclassified skips report totals only',{timeout:60000},async()=>{
 await craft([{owner:'item',kind:'icon',entityId:'removed'}])
 const legacy=(await queue())!
 legacy.skipped=1;legacy.total=2
 await run(()=>prisma.systemConfig.update({where:{key:IMPORT_IMAGE_QUEUE_KEY},data:{value:legacy}}))
 const result=await run(()=>runNextImportImage(work.novelId))
 assert.equal(result.status.skipped,2)
 assert.equal(result.status.skipReasons,undefined)
})

test('696-Q5: avatar and portrait share subject-only cues with evidence-specific anatomy',{timeout:60000},async()=>{
 const [c,other]=await characters()
 const update=(appearance:string,bio:string,personality='')=>run(()=>prisma.character.update({where:{id:c.id},data:{
  bio,personality,appearance,clothing:'',habits:'',occupation:'',age:'',gender:'',height:'',weight:'',build:'',faceShape:'',avatarUrl:null,portraitUrl:null,
 }}))
 const pair=async()=>{
  await craft([{owner:'character',entityId:c.id,kind:'avatar'},{owner:'character',entityId:c.id,kind:'portrait'}])
  assert.deepEqual(await drain(),['done','done'])
  const [avatar,portrait]=net.prompts.slice(-2)
  assert.match(avatar,/头像/);assert.match(portrait,/立绘/)
  assert.ok(avatar.includes('主体：'+c.name))
  assert.equal(avatar.slice(avatar.indexOf('主体：')),portrait.slice(portrait.indexOf('主体：')))
  return avatar
 }
 const bio='向长辈追问传说的小孩，听说'+other.name+'是没有五官的海妖。'
 await update('',bio,other.name+'身披黑甲，手持长矛。')
 const kid=await pair()
 assert.match(kid,/小孩/);assert.ok(!kid.includes(other.name))
 assert.doesNotMatch(kid,/海妖|黑甲|长矛|非人|缺少|无面|五官|背影|轮廓|雾/)
 const saved=await run(()=>prisma.character.findUniqueOrThrow({where:{id:c.id}}))
 assert.equal(saved.bio,bio);assert.equal(saved.appearance,'')
 await update('','照顾小安的孩子。')
 await craft([{owner:'character',entityId:c.id,kind:'avatar'}])
 assert.deepEqual(await drain(),['skipped'],'the object of care is not a cue about the caregiver')
 await update('','负责护送'+other.name+'的孩子。')
 await run(()=>prisma.character.update({where:{id:c.id},data:{occupation:'成年护卫'}}))
 const adult=await pair()
 assert.match(adult,/成年护卫/);assert.doesNotMatch(adult,/孩子|护送/)
 await update('青铜巨像，脸上没有五官，后来长出两只眼睛。','镇守遗迹的造物。')
 const bare=await pair()
 assert.match(bare,/青铜巨像/);assert.match(bare,/脸上没有五官/)
 assert.match(bare,/连续.*空白|空白.*连续/);assert.doesNotMatch(bare,/长出|眼睛|五官清晰|石头/)
 await update('白瓷人偶，原本没有眼睛、鼻子和嘴巴。','')
 assert.match(await pair(),/连续.*空白|空白.*连续/)
 await update('蒙住双眼的舞者，面部没有面纱。','')
 assert.doesNotMatch(await pair(),/空白/)
 await update('圆脸，五官清秀，头发乌黑。','传说其族人都没有五官。')
 assert.doesNotMatch(await pair(),/空白|没有五官|缺少|非人/)
})

test('696-Q5: missing view uses only compatible function or space, inside a building or within open grounds',{timeout:60000},async()=>{
 const sc=await run(()=>prisma.scene.findFirstOrThrow({where:{novelId:work.novelId}}))
 const draw=async(name:string,description:string,backstory='',exteriorDescription='外墙绘有青龙。')=>{
  await run(()=>prisma.scene.update({where:{id:sc.id},data:{name,description,backstory,exteriorDescription,interiorDescription:'',interiorImageUrl:null}}))
  await craft([{owner:'scene',entityId:sc.id,kind:'interior'}])
  const before=net.prompts.length,result=await drain()
  if(result[0]==='skipped'){assert.equal(before,net.prompts.length);return ''}
  assert.deepEqual(result,['done']);return net.prompts.at(-1)!
 }
 const inside=await draw('清风剧院','屋顶铺满金瓦，外墙高耸。这里用于排演木偶戏。')
 assert.match(inside,/镜头.*室内/);assert.match(inside,/木偶戏/);assert.doesNotMatch(inside,/屋顶|金瓦|外墙|青龙|外立面|入口/)
 const field=await draw('露天练兵场','城门外的大道直达此地。','士兵们在这里操练，地面铺着细沙。')
 assert.match(field,/场地内/);assert.match(field,/细沙/);assert.doesNotMatch(field,/室内|房间|城门|大道|外墙|青龙/)
 const partial=await draw('钟楼','','','用于报时的钟楼，屋顶是青铜色。')
 assert.match(partial,/报时/);assert.doesNotMatch(partial,/屋顶|青铜色/)
 const library=await draw('江湾图书馆','','','屋顶嵌有红宝石。')
 assert.match(library,/室内/);assert.doesNotMatch(library,/屋顶|红宝石/)
 assert.equal(await draw('江湾图书馆','','',''),'')
 assert.equal(await draw('无名处','外墙刻着莲花。','','周围都是松树。'),'')
})

test('697 R3: derive an identity without a named mentor’s visual details, and preserve consent and ownership',async()=>{
 const [c,peer]=await characters()
 const blank={appearance:'',clothing:'',personality:'',habits:'',occupation:'',age:'',gender:'',height:'',weight:'',build:'',faceShape:'',avatarUrl:null,portraitUrl:null}
 const jobs:ImportImageJobInput[]=[{owner:'character',entityId:c.id,kind:'avatar'},{owner:'character',entityId:c.id,kind:'portrait'}]
 const bio=peer.name+'的徒弟，师父戴红帽，白胡须。'
 await run(()=>prisma.character.update({where:{id:c.id},data:{...blank,bio,personality:'本人是'+peer.name+'的首徒。'}}))
 await craft(jobs,{character:{}})
 assert.deepEqual(await drain(),['skipped','skipped'])
 await craft(jobs)
 assert.deepEqual(await drain(),['done','done'])
 const [a,b]=net.prompts.slice(-2)
 assert.equal(a.slice(a.indexOf('主体：')),b.slice(b.indexOf('主体：')))
 assert.match(a,/徒弟|首徒/)
 assert.ok(!a.includes(peer.name))
 assert.doesNotMatch(a,/红帽|白胡须|师父/)
 assert.equal((await run(()=>prisma.character.findUniqueOrThrow({where:{id:c.id}}))).bio,bio)
 for(const bio of ['护送'+peer.name+'的徒弟。',peer.name+'是白发首徒。','未提及。',c.name]){
  await run(()=>prisma.character.update({where:{id:c.id},data:{...blank,bio}}))
  await craft(jobs.slice(0,1));assert.deepEqual(await drain(),['skipped'],bio)
 }
})
test('697 R3: portray one life stage and the subject’s own era, preserving obscured or absent features',async()=>{
 const [c,peer]=await characters()
 const draw=async(appearance:string,bio='',clothing='')=>{
  await run(()=>prisma.character.update({where:{id:c.id},data:{appearance,bio,clothing,avatarUrl:null}}))
  await craft([{owner:'character',entityId:c.id,kind:'avatar'}])
  assert.deepEqual(await drain(),['done'])
  return net.prompts.at(-1)!
 }
 const first=await draw('初登时是一道发光的人影，没有明确的五官。自燃后满身焦痕，变老后皮肤松弛。','','最初穿白袍，受伤后换上黑衣。')
 assert.match(first,/发光.*没有明确的五官.*连续.*空白/u)
 assert.match(first,/白袍/u)
 assert.doesNotMatch(first,/焦痕|松弛|黑衣|自燃|受伤|变老/u)
 const mist=await draw('身形笼在雾中，看不清面容。')
 assert.match(mist,/看不清面容.*(?:模糊|遮蔽|朦胧)/u)
 assert.doesNotMatch(mist,/空白|五官清晰/u)
 const kid=await draw('穿着蓝色短衫。','当代听长辈讲古代故事的小孩，追问'+peer.name+'的经历。')
 assert.match(kid,/当代/u);assert.match(kid,/小孩/u)
 assert.doesNotMatch(kid,/古代|故事|追问/u)
 assert.ok(!kid.includes(peer.name))
})
test('697 R3: the object is shown in its own original form, without the holder or a later damaged form',async()=>{
 const item=await run(()=>prisma.item.findFirstOrThrow({where:{novelId:work.novelId}}))
 await run(()=>prisma.item.update({where:{id:item.id},data:{appearance:'蓝色的圆形瓷盘。碎裂后只剩一片残瓷。',description:'侍者穿红袍把盘子交给客人。',iconUrl:null}}))
 await craft([{owner:'item',entityId:item.id,kind:'icon'}])
 assert.deepEqual(await drain(),['done'])
 const p=net.prompts.at(-1)!
 assert.match(p,/单品特写.*蓝色的圆形瓷盘/u);assert.doesNotMatch(p,/侍者|红袍|客人|碎裂|残瓷/u)
})

test('697 R3: mentor modifiers, unsupported facial records and a partially obscured face',async()=>{
 const [c,peer]=await characters()
 const draw=async(bio:string,appearance:string)=>{
  await run(()=>prisma.character.update({where:{id:c.id},data:{bio,appearance,clothing:'',avatarUrl:null}}))
  await craft([{owner:'character',entityId:c.id,kind:'avatar'}])
  const [state]=await drain()
  return state==='done'?net.prompts.at(-1)!:''
 }
 const apprentice=await draw('戴红帽的'+peer.name+'的徒弟。','')
 assert.match(apprentice,/徒弟/);assert.doesNotMatch(apprentice,/红帽/)
 const profile=await draw('他身形瘦小，是'+peer.name+'的徒弟。','只有一双绿色眼睛，没有明确的五官描述。')
 assert.match(profile,/绿色眼睛/);assert.match(profile,/徒弟/);assert.doesNotMatch(profile,/空白|五官描述/)
 assert.equal(await draw('','没有五官描写。'),'')
 const partial=await draw('','一团银光，无清晰可辨的五官。')
 assert.match(partial,/朦胧/);assert.doesNotMatch(partial,/空白/)
})
test('697 R3: matching scene views keep their initial materials and never exchange interior and exterior',async()=>{
 const sc=await run(()=>prisma.scene.findFirstOrThrow({where:{novelId:work.novelId}}))
 await run(()=>prisma.scene.update({where:{id:sc.id},data:{description:'',exteriorDescription:'屋顶铺着蓝瓦。重建后铺红瓦。',interiorDescription:'房梁涂白漆。重建后涂金漆。',exteriorImageUrl:null,interiorImageUrl:null}}))
 await craft([{owner:'scene',kind:'exterior',entityId:sc.id},{owner:'scene',kind:'interior',entityId:sc.id}])
 assert.deepEqual(await drain(),['done','done'])
 const [exterior,interior]=net.prompts.slice(-2)
 assert.match(exterior,/蓝瓦/);assert.doesNotMatch(exterior,/白漆|红瓦|金漆/)
 assert.match(interior,/白漆/);assert.doesNotMatch(interior,/蓝瓦|红瓦|金漆/)
})

test('697 R3: keep first-view details across semicolons but omit temporary and subsequent stages',async()=>{
 const [c]=await characters()
 const draw=async(appearance:string)=>{
  await run(()=>prisma.character.update({where:{id:c.id},data:{appearance,bio:'',clothing:'',avatarUrl:null,portraitUrl:null}}))
  await craft([{owner:'character',entityId:c.id,kind:'avatar'},{owner:'character',entityId:c.id,kind:'portrait'}])
  assert.deepEqual(await drain(),['done','done'])
  const [avatar,portrait]=net.prompts.slice(-2)
  assert.equal(avatar.slice(avatar.indexOf('主体：')),portrait.slice(portrait.indexOf('主体：')))
  assert.equal((await run(()=>prisma.character.findUniqueOrThrow({where:{id:c.id}}))).appearance,appearance)
  return avatar
 }
 const first=await draw('初见时是一名年轻舞者；脑后系蓝丝带；其余容貌不清；演至中途，摘下丝带，后全身被金粉覆盖；谢幕后，面容瞬间苍老了数十岁。')
 assert.match(first,/年轻舞者.*蓝丝带.*其余容貌不清.*朦胧/u)
 assert.doesNotMatch(first,/演至|摘下|金粉|谢幕|苍老/u)
 const second=await draw('首次出场身着绿衣;双手有淡色疤痕;输液后皮肤变成红色。')
 assert.match(second,/绿衣.*淡色疤痕/u);assert.doesNotMatch(second,/输液|红色/u)
 const temporary=await draw('初登场穿着麻布鞋；背后背着一个竹篓；一度换上胶鞋；裤脚沾满泥水。')
 assert.match(temporary,/麻布鞋.*竹篓/u);assert.doesNotMatch(temporary,/胶鞋|泥水/u)
})
