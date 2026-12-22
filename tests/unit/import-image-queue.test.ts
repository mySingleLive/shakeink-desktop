import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFile} from 'node:fs/promises'
import {fixture,legacySceneFixture,filesF,rosterAi,toRoster,toStep,entityResult,entityName,injectJournalEdit,imageModel,type Ai} from '../helpers/novel-import-wizard-fixture'
import {emptyWizardState,validateImportWizardState} from '../../desktop/core/novel-import-wizard-state'
import {ModelService} from '../../desktop/main/model-service'
import {wizardImageOptionNote,wizardQueuedImageCount} from '../../src/lib/desktop/novel-import-wizard'
import {createRefreshThrottle,importImageNotice,nextImportImageDelay} from '../../src/lib/desktop/import-image-queue'
import type {ImportImageStatus} from '../../desktop/service/import-image-queue-store'
import type {ImportSession} from '../../desktop/shared/novel-import'

/* docs/617 IIQ-U*: wizard state and actions on the synthetic controller fixture; no model, key or book. */
function lookAi(base:Ai):Ai{return async r=>{
 if(r.intent==='entity'&&r.kind==='character')return entityResult(r,()=>({appearance:'清瘦',clothing:'青布长衫'}))
 if(r.intent==='entity'&&r.kind==='scene'){const own=r.entities!.find(e=>e.name===entityName(r))!;return entityResult(r,():Record<string,string>=>({...(own.parentId?{parentId:own.parentId}:{}),exteriorDescription:'青石城墙'}))}
 if(r.intent==='entity'&&(r.kind==='item'||r.kind==='world'))return entityResult(r)
 return base(r)
}}
async function withModel(legacyScenes=false){const f=legacyScenes?await legacySceneFixture(filesF(),rosterAi()):await fixture(filesF(),rosterAi());f.setAi(lookAi(f.handler()));const calls:string[]=[];f.setImageModel(imageModel,async(_m:unknown,prompt:string)=>{calls.push(prompt);throw Error('图像模型不应在导入时调用')});return {f,calls}}
const many=<T extends {id:string;name:string}>(first:T,n:number):T[]=>Array.from({length:n},(_,i)=>({...first,id:first.id.slice(0,2)+(0x100000+i).toString(16).padStart(16,'0'),name:first.name+i}))

test('IIQ-U01/U04: any number of characters can have avatar and portrait; no image model still refuses',async()=>{
 const {f}=await withModel()
 try{
  await toRoster(f);const first=(await f.journal()).wizard!.candidates.character![0]
  const c=await injectJournalEdit(f,j=>{j.wizard!.candidates.character=many(first,5000)})
  let v=(await c.act({type:'current'})).view!
  await c.act({type:'wizard-set-images',id:v.id,revision:v.revision,avatar:true});v=(await c.act({type:'current'})).view!
  await c.act({type:'wizard-set-images',id:v.id,revision:v.revision,portrait:true});v=(await c.act({type:'current'})).view!
  assert.equal(v.wizard!.images.avatar,true);assert.equal(v.wizard!.images.portrait,true)
  f.setImageModel(undefined);await assert.rejects(c.act({type:'wizard-set-images',id:v.id,revision:v.revision,avatar:false,portrait:true}),/尚未配置图像模型/)
 }finally{await f.dispose()}
})

test('IIQ-U02: 3000 scenes can have exterior and interior images, 5000 items an icon',async()=>{
 const {f}=await withModel(true)
 try{
  await toRoster(f);await f.act('wizard-next');await toStep(f,'detect-scene')
  let first=(await f.journal()).wizard!.candidates.scene![0]
  let c=await injectJournalEdit(f,j=>{j.wizard!.candidates.scene=many(first,3000)})
  let v=(await c.act({type:'current'})).view!
  await c.act({type:'wizard-set-images',id:v.id,revision:v.revision,exterior:true,interior:true});v=(await c.act({type:'current'})).view!
  assert.equal(v.wizard!.images.exterior,true);assert.equal(v.wizard!.images.interior,true)
  await c.act({type:'wizard-set-images',id:v.id,revision:v.revision,exterior:false,interior:false})
  await c.act({type:'wizard-select-candidates',id:v.id,revision:(await c.act({type:'current'})).view!.revision,kind:'scene',ids:many(first,3000).slice(1).map(x=>x.id),selected:false})
  await f.act('wizard-next');await toStep(f,'detect-item')
  first=(await f.journal()).wizard!.candidates.item![0]
  c=await injectJournalEdit(f,j=>{j.wizard!.candidates.item=many(first,5000)})
  v=(await c.act({type:'current'})).view!
  await c.act({type:'wizard-set-images',id:v.id,revision:v.revision,icon:true});v=(await c.act({type:'current'})).view!
  assert.equal(v.wizard!.images.icon,true)
 }finally{await f.dispose()}
})

test('IIQ-U05/U06/U07/U14: confirming needs consent, records the queued kinds and model, and imports with no image task',async()=>{
 const {f,calls}=await withModel()
 try{
  await toRoster(f);await f.act('wizard-set-images',{avatar:true,portrait:true})
  await assert.rejects(f.act('wizard-next'),/允许/)
  await f.act('wizard-next',{imageConsent:true});const v=await f.settle()
  const j=await f.journal()
  assert.deepEqual(j.wizard!.deferredImages,{character:{allowContext:true,images:['avatar','portrait'],model:{id:imageModel.id,name:imageModel.name,authRevision:imageModel.authRevision}}})
  assert.deepEqual(j.wizard!.imageGrants,{});assert.equal(j.wizard!.tasks.filter(t=>t.kind==='image').length,0);assert.equal(calls.length,0)
  assert.notEqual(v.wizard!.step,'import-char','the import step finishes without waiting for images')
  assert.deepEqual(v.wizard!.deferredImages,{character:{images:['avatar','portrait'],model:{id:imageModel.id,name:imageModel.name}}})
 }finally{await f.dispose()}
})

test('IIQ-U08/U10/U11/U12: unticked lists drop their entry; rename keeps it; returning to a list or earlier clears it',async()=>{
 const {f}=await withModel(true),entries=async()=>Object.keys((await f.journal()).wizard!.deferredImages??{}).sort()
 try{
  await toRoster(f);await f.act('wizard-set-images',{avatar:true});await f.act('wizard-next',{imageConsent:true})
  let v=await toStep(f,'detect-scene');await f.act('wizard-set-images',{exterior:true});await f.act('wizard-next',{imageConsent:true})
  v=await toStep(f,'detect-item');await f.act('wizard-set-images',{icon:true});await f.act('wizard-next',{imageConsent:true})
  v=await toStep(f,'detect-world');assert.deepEqual(await entries(),['character','item','scene'])
  await f.act('wizard-revise',{to:'work'});assert.deepEqual(await entries(),['character','item','scene'],'rename keeps every entry');await f.act('wizard-next')
  v=await f.settle();assert.equal(v.wizard!.step,'detect-world')
  await f.act('wizard-revise',{to:'detect-scene'});await f.settle();assert.deepEqual(await entries(),['character'],'scene and the later item list are cleared')
  await f.act('wizard-revise',{to:'detect-char'});v=await f.settle();assert.deepEqual(await entries(),[])
  await f.act('wizard-set-images',{avatar:false});await f.act('wizard-next');assert.deepEqual(await entries(),[],'an unticked list records nothing')
 }finally{await f.dispose()}
})

test('IIQ-U09: deferred images survive the grant revocation of a restart during saving',async()=>{
 const {f}=await withModel()
 try{
  await toRoster(f);await f.act('wizard-set-images',{avatar:true});await f.act('wizard-next',{imageConsent:true});await f.settle()
  const c=await injectJournalEdit(f,j=>{j.publication={requestId:j.id}})
  await c.close()
  const {NovelImportController}=await import('../../desktop/main/novel-import')
  const again=new NovelImportController(f.options as never);await again.initialize()
  const s=(again as unknown as {session:ImportSession}).session
  assert.ok(s,'a session that began saving is kept');assert.deepEqual(s.wizard!.imageGrants,{});assert.equal(s.wizard!.deferredImages?.character?.allowContext,true)
  await again.close()
 }finally{await f.dispose()}
})

test('IIQ-U13: state schema accepts old journals and well-formed entries, rejects mismatched kinds',()=>{
 const base=()=>({wizardVersion:1 as const,wizard:emptyWizardState()})
 const old=base();delete old.wizard.imageQueueVersion;assert.doesNotThrow(()=>validateImportWizardState(old))
 const ok=base();ok.wizard.deferredImages={character:{images:['avatar','portrait'],model:{id:'m',name:'n',authRevision:1}}};assert.doesNotThrow(()=>validateImportWizardState(ok))
 const bad=base();bad.wizard.deferredImages={character:{images:['icon'],model:{id:'m',name:'n',authRevision:1}}};assert.throws(()=>validateImportWizardState(bad))
 const dup=base();dup.wizard.deferredImages={scene:{images:['exterior','exterior'],model:{id:'m',name:'n',authRevision:1}}};assert.throws(()=>validateImportWizardState(dup))
})

test('IIQ-U15/B03-text: completion count and option notes',()=>{
 const cand=(id:string,selected=true)=>({id,kind:'character',name:id,aliases:[],chapterCount:1,sources:[],sourceArtifactIds:[],selected}) as never
 const tasks=[...Array.from({length:7},(_,i)=>({kind:'entity' as const,candidateId:'c'+i,state:'done' as const})),{kind:'entity' as const,candidateId:'c7',state:'failed' as const},{kind:'entity' as const,candidateId:'c8',state:'skipped' as const},...Array.from({length:3},(_,i)=>({kind:'entity' as const,candidateId:'i'+i,state:'done' as const}))]
 assert.equal(wizardQueuedImageCount({deferredImages:{character:{images:['avatar','portrait']},item:{images:['icon']}},candidates:{character:Array.from({length:9},(_,i)=>cand('c'+i)),item:Array.from({length:3},(_,i)=>cand('i'+i))},tasks}),17)
 assert.equal(wizardQueuedImageCount({candidates:{},tasks}),0)
 assert.match(wizardImageOptionNote('character','模型甲',true),/^作品保存后，在后台空闲时为每个导入成功的角色各生成一张，不占用导入时间。勾选并开始导入即允许把外观描述发送给图像模型 模型甲；/)
 assert.match(wizardImageOptionNote('scene','模型甲',false),/^为每个导入成功的场景各生成一张。/)
 assert.equal(wizardImageOptionNote('item',undefined,true),'尚未配置图像模型。')
 // An added model that is not usable is named accurately, never reported as missing.
 assert.equal(wizardImageOptionNote('character',undefined,true,'unselected'),'已添加图像模型，但尚未选择默认文生图模型。')
 assert.equal(wizardImageOptionNote('character',undefined,true,'disabled'),'默认文生图模型已停用。')
})

test('IIQ-U20/U21/U22: background image calls do not count as active tasks and stop on their own',async()=>{
 let release!:()=>void
 const gate=new Promise<void>(r=>{release=r})
 const repository={read:async()=>({settings:{agent:{imageModelId:'00000000-0000-4000-8000-000000000001'}},models:[{id:'00000000-0000-4000-8000-000000000001',kind:'IMAGE',enabled:true,authRevision:1}]}),keyFor:async()=>'k'}
 const gateway={begin:()=>({authRevision:1,signal:new AbortController().signal}),finish:()=>undefined}
 const service=new ModelService(repository as never,gateway as never)
 const internal=service as unknown as {resolve:(v:unknown)=>Promise<unknown>}
 internal.resolve=async()=>{await gate;return {id:'00000000-0000-4000-8000-000000000001',authRevision:1,kind:'IMAGE'}}
 const id=(n:number)=>`00000000-0000-4000-8000-00000000010${n}`,input=(n:number,background?:true)=>({id:id(n),modelId:'00000000-0000-4000-8000-000000000001',authRevision:1,prompt:'p',...(background?{background}:{})})
 await assert.rejects(service.startImage({...input(9),background:false}))
 const bg=service.startImage(input(1,true)).catch(e=>e as Error),fg=service.startImage(input(2)).catch(e=>e as Error)
 await new Promise(r=>setTimeout(r,10))
 assert.equal(service.activeCount,1,'only the foreground call counts')
 const stopping=service.cancelBackground();release();await stopping
 assert.ok((await bg) instanceof Error,'the background call was stopped')
 await assert.rejects(service.startImage(input(3,true)),/MODEL_SERVICE_CLOSING/)
 const foreground=await fg;assert.ok(!(foreground instanceof Error&&['IMAGE_CANCELLED','MODEL_SERVICE_CLOSING'].includes(foreground.message)),'the foreground call was not stopped');service.resume()
 const after=await service.startImage(input(4,true)).then(()=>'started',e=>(e as Error).message)
 // The stub gateway cannot draw; what matters is that the start is no longer refused as closing.
 assert.notEqual(after,'MODEL_SERVICE_CLOSING','background calls start again after resume')
})

test('IIQ-U24: closing the business gate stops background images before draining requests',async()=>{
 const {BusinessGate}=await import('../../desktop/main/business-gate')
 const events:string[]=[];let finish!:()=>void
 const gate=new BusinessGate({beforeDrain:async()=>{events.push('stop-background');finish()}})
 const request=gate.run(()=>new Promise<void>(r=>{finish=()=>{events.push('request-ends');r()}}))
 await gate.close();await request;assert.deepEqual(events,['stop-background','request-ends'])
 assert.equal(gate.closed,true);await assert.rejects(gate.run(async()=>1),/BUSINESS_CLOSED/)
 const source=await readFile('desktop/main/index.ts','utf8');assert.match(source,/new BusinessGate\(\{beforeDrain:async\(\)=>\{await modelService\?\.cancelBackground\(\)\}\}\)/)
})

test('IIQ-U30/U31/U32: pacing, notice texts and refresh throttle',()=>{
 assert.equal(nextImportImageDelay({result:'done'}),1500);assert.equal(nextImportImageDelay({result:'busy'}),5000);assert.equal(nextImportImageDelay({result:'paused'}),null)
 assert.equal(nextImportImageDelay({result:'idle'}),null);assert.equal(nextImportImageDelay({importRunning:true,result:'done'}),10000)
 assert.deepEqual([1,2,3,4,5].map(errors=>nextImportImageDelay({errors})),[5000,10000,20000,40000,60000])
 const s=(over:Partial<ImportImageStatus>):ImportImageStatus=>({state:'active',total:266,done:10,skipped:2,failed:0,pending:254,failures:[],...over})
 assert.deepEqual(importImageNotice('诡秘',s({})),{title:'正在后台生成《诡秘》的导入图片 12 / 266',description:'已生成 10 张，跳过 2 张。'})
 assert.equal(importImageNotice('诡秘',s({state:'paused',paused:'user'}))!.title,'已暂停后台生成导入图片（12 / 266）')
 assert.match(importImageNotice('诡秘',s({state:'paused',paused:'model',currentModelName:'新模型'}))!.description,/可改用当前图像模型 新模型 继续/)
 assert.match(importImageNotice('诡秘',s({state:'paused',paused:'model',currentModelName:null}))!.description,/请先在设置中配置图像模型/)
 const done=importImageNotice('诡秘',s({state:'finished',done:250,skipped:6,failed:10,pending:0}))!
 assert.equal(done.title,'《诡秘》导入图片已生成 250 张');assert.equal(done.description,'10 张未生成，可在对应面板重新生成；跳过 6 张。')
 assert.equal(importImageNotice('诡秘',s({state:'none'})),null)
 let t=0,refreshed=0;const timers:{run:()=>void;at:number}[]=[]
 const throttle=createRefreshThrottle(()=>refreshed++,8000,()=>t,(run,ms)=>timers.push({run,at:t+ms}))
 throttle.hit();t=1000;throttle.hit();t=2000;throttle.hit();assert.equal(refreshed,1);assert.equal(timers.length,1);assert.equal(timers[0].at,8000)
 t=8000;timers[0].run();assert.equal(refreshed,2);throttle.flush();assert.equal(refreshed,3)
})

test('696-Q5: queued image consent and actual completion counts, including individual skip reasons',()=>{
 assert.match(wizardImageOptionNote('character','模型甲',true),/简介/)
 const s:ImportImageStatus={state:'active',total:8,done:2,skipped:3,failed:1,pending:2,failures:[],skipReasons:{exists:1,'no-look':1,missing:1}}
 const active=importImageNotice('山',s)!
 assert.match(active.description,/已生成 2 张/);assert.match(active.description,/跳过 3 张/);assert.match(active.description,/失败 1 张/)
 const notice=importImageNotice('山',{...s,state:'finished',total:6,pending:0})!
 assert.match(notice.description,/已有图片 1 张/);assert.match(notice.description,/缺少线索 1 张/);assert.match(notice.description,/条目已删除 1 张/)
})
