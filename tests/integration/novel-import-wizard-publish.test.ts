import assert from 'node:assert/strict'
import {before,after,test} from 'node:test'
import {mkdir,mkdtemp,realpath,rm,readdir,stat} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {Workspaces} from '../../desktop/service/workspaces'
import {loadDatabaseSeed} from '../../desktop/service/database/seed'
import {prisma} from '../../src/lib/db'
import {publishNovelImport,readNovelImportRecord} from '../../desktop/service/novel-import-publish'
import {importPlanHash} from '../../desktop/core/novel-import'
import {importSemanticResultHash} from '../../desktop/core/novel-import-semantic-state'
import {entriesFor,groupsFor} from '../../src/components/content/character-relations/model'
import {syncTargets} from '../../src/components/content/character-relations/sync-plan'
import type {CharacterRecord} from '../../src/components/content/types'
import {resolveReferenceAnchor} from '../../src/lib/foreshadow-reference'
import {storedChapterProse} from '../helpers/import-stored-prose'
import {validatePlanning} from '../../src/lib/planning/domain'
import {legacySceneFixture,fixture,filesF,bodyF,source,rosterAi,toTree,toStep,linesAi,timelineCatalog,touchesAi,entityResult,entityName,type Ai} from '../helpers/novel-import-wizard-fixture'
import type {ImportPublishInput,ImportSession} from '../../desktop/shared/novel-import'

/* Synthetic fixture only: drive the real controller to step 21, then publish into a disposable PGlite
 * workspace. No user workspace, provider, key or real book is opened. */
let root:string,works:Workspaces
before(async()=>{root=await realpath(await mkdtemp(join(tmpdir(),'niw-publish-')));await mkdir(join(root,'app'));works=new Workspaces(join(root,'app'),resolve('prisma/migrations'),await loadDatabaseSeed(resolve('prisma/empty-database.json')));await works.initialize()})
after(async()=>{await works?.close();if(root)await rm(root,{recursive:true,force:true})})

const profile={height:'178cm',build:'瘦削',habits:'思考时捏袖口',personalityTags:'["沉稳"]',motivations:'[{"items":[{"text":"找回父亲","importance":5}]}]',beliefs:'{"values":"守诺"}',bigFive:'{"openness":60}',abilities:'辨识古物',backstory:'渡口长大',arcStages:'[{"id":"s1","name":"出走","chapterIndex":0,"description":"离开渡口","isDebut":true}]'}
function richAi(base:Ai):Ai{return async r=>{
 if(r.intent==='entity'&&r.kind==='character'){const name=entityName(r);return entityResult(r,():Record<string,string>=>name==='沈砚'?{...profile,relationships:JSON.stringify([{target:'林舟',description:'旧识',relation:'旧识',characterId:r.entities!.find(e=>e.name==='林舟')!.id}])}:{})}
 if(r.intent==='entity'&&r.kind==='scene'){const own=r.entities!.find(e=>e.name===entityName(r))!;return entityResult(r,():Record<string,string>=>({...(own.parentId?{parentId:own.parentId}:{}),exteriorDescription:'青石城墙'}))}
 if(r.intent==='entity'&&r.kind==='item')return entityResult(r,()=>({appearance:'锈蚀的青铜',aliases:JSON.stringify(Array.from({length:12},(_,i)=>'别名'+i)),tags:JSON.stringify(['信物'])}))
 if(r.intent==='entity'&&r.kind==='world')return entityResult(r)
 return base(r)
}}
/** Publish the controller's frozen request into the shared PGlite workspace instead of the fake. */
async function publishedWork(select?:(indices:number[],chapters:{title:string;volume?:string}[])=>number[]){
 const f=await legacySceneFixture(filesF(),rosterAi());f.setAi(touchesAi(linesAi(richAi(f.handler()))))
 let captured:ImportPublishInput|undefined
 f.options.publish=async input=>{captured=structuredClone(input) as ImportPublishInput;return publishNovelImport(works,input)}
 const v0=await toTree(f)
 if(select)await f.act('wizard-select-chapters',{indices:select(v0.wizard!.structure!.map((_,i)=>i),v0.wizard!.structure!)})
 await f.act('wizard-next',{consent:true});const v=await toStep(f,'verify')
 assert.ok((await f.settle()).wizard!.checks!.every(c=>c.ok),JSON.stringify(v.wizard!.checks))
 await f.act('wizard-next');const done=await f.settle();assert.equal(done.phase,'completed',done.error)
 return {f,input:captured!,session:captured!.session as ImportSession,novelId:done.publication!.novelId!,workId:done.publication!.workId!}
}

test('NIW-S06/S07/S08/S09/S15: wizard publication writes only selected chapters, v2 profiles, touches and the record',{timeout:180000},async()=>{
 const w=await publishedWork((all,chapters)=>all.filter(i=>chapters[i].title!=='第一章 再起'&&chapters[i].volume!=='丙卷'&&chapters[i].title!=='后记'))
 try{
  await works.run(w.workId,async()=>{
   const volumes=await prisma.volume.findMany({where:{novelId:w.novelId},orderBy:{index:'asc'},include:{chapters:{orderBy:{index:'asc'}}}})
   assert.deepEqual(volumes.map(v=>[v.index,v.title,v.chapters.length]),[[1,'甲卷',4],[2,'乙卷',2]])
   assert.deepEqual(volumes[1].chapters.map(c=>[c.index,c.title]),[[1,'第二章 再承'],[2,'第三章 再终']])
   const all=volumes.flatMap(v=>v.chapters),stored=storedChapterProse(w.session);for(const [k,c] of all.entries()){assert.equal(c.content,stored[k]);assert.doesNotMatch(c.content,/^第|\n(?!\n)|\n{3}/u);assert.equal(c.wordCount,Array.from(c.content).length)}
   // docs/610: chapter 1 is stored without 「第一部 甲卷」「第一章 起」.
   assert.equal(all[0].content,'沈砚在北城南巷拾起青铜钥匙。起之夜。')
   assert.ok(!all.some(c=>/再起|三起|后记/u.test(c.content)))
   const characters=await prisma.character.findMany({where:{novelId:w.novelId}}),shen=characters.find(c=>c.name==='沈砚')!,lin=characters.find(c=>c.name==='林舟')!
   assert.equal(shen.height,'178cm');assert.equal(shen.habits,'思考时捏袖口');assert.deepEqual(shen.personalityTags,['沉稳']);assert.deepEqual(shen.motivations,[{items:[{text:'找回父亲',importance:5}]}]);assert.deepEqual(shen.beliefs,{values:'守诺'});assert.equal(shen.abilities,'辨识古物')
   const arc=shen.arcStages as {startChapter:{chapterId:string;volumeId:string;label:string}|null}[];assert.equal(arc[0].startChapter?.chapterId,all[0].id);assert.equal(arc[0].startChapter?.volumeId,all[0].volumeId);assert.equal(arc[0].startChapter!.label,'第一部 甲卷 · 第一章 起')
   assert.deepEqual(shen.relationships,[{target:'林舟',description:'旧识',characterId:lin.id}])
   assert.equal(entriesFor(shen as unknown as CharacterRecord,{})[0].name,'旧识')
   const items=await prisma.item.findMany({where:{novelId:w.novelId}});assert.equal(items.length,1);assert.equal((items[0].aliases as string[]).length,10);assert.equal(items[0].appearance,'锈蚀的青铜')
   const scenes=await prisma.scene.findMany({where:{novelId:w.novelId}});assert.ok(scenes.some(s=>s.exteriorDescription==='青石城墙'))
   const foreshadows=await prisma.foreshadow.findMany({where:{novelId:w.novelId},include:{touches:{include:{references:true}}}});assert.equal(foreshadows.length,1);assert.equal(foreshadows[0].status,'PLANTED')
   const touch=foreshadows[0].touches[0],contentRef=touch.references.find(r=>r.targetType==='CHAPTER_CONTENT')!,chapter=all.find(c=>c.id===touch.chapterId)!
   const anchor=resolveReferenceAnchor(chapter.content,contentRef);assert.equal(anchor?.start,contentRef.startOffset);assert.ok(contentRef.quote);assert.equal(chapter.content.slice(contentRef.startOffset!,contentRef.endOffset!),contentRef.quote);assert.ok(contentRef.startOffset!<w.session.chapters[all.indexOf(chapter)].content.indexOf(contentRef.quote!),'offset was remapped past the removed headings');assert.ok(touch.references.some(r=>r.targetType==='CHAPTER_OUTLINE'))
   const planning=validatePlanning((await prisma.planningDocument.findUnique({where:{novelId:w.novelId}}))!.data)
   assert.ok(planning.events.some(e=>e.materialRefs.some(m=>m.kind==='foreshadow'&&m.id===foreshadows[0].id)))
   const {record}=await readNovelImportRecord(w.novelId) as unknown as {record:{wizard?:{chapterSelection:number[];candidates:{selected:boolean}[];skipped:unknown[];dropped:unknown[]}}}
   assert.ok(record.wizard,'record keeps wizard choices');assert.equal(record.wizard!.chapterSelection.length,6);assert.ok(record.wizard!.candidates.length>0);assert.ok(Array.isArray(record.wizard!.dropped))
  })
 }finally{await w.f.controller.close();await rm(w.f.root,{recursive:true,force:true})}
})

/** Freeze a real wizard publication request. Only the model and receipt are synthetic. */
async function characterRequest(f:Awaited<ReturnType<typeof fixture>>,ai:Ai,skipFailed?:string){
 let frozen:ImportPublishInput|undefined
 const capture=f.options.publish
 f.options.publish=async input=>{frozen=structuredClone(input);return capture(input)}
 f.setAi(ai)
 await f.act('choose',{mode:'files'});await f.act('wizard-next')
 await f.act('set-title',{title:'合成人物关系'});await f.act('choose-target');await f.act('wizard-next')
 await f.act('classify',{mode:'ai',consent:true});await f.settle()
 await f.act('select',{selected:['body'],targets:['character'],infer:true})
 await f.act('wizard-next',{consent:true});await f.settle()
 await f.act('wizard-next',{consent:true})
 if(skipFailed){
  await f.settle();await f.act('wizard-next');await f.settle()
  await f.act('wizard-task',{op:'skip-failed'})
  assert.deepEqual((await f.settle()).wizard!.skipped.map(s=>s.label),[skipFailed])
 }
 await toStep(f,'verify')
 await f.act('wizard-next')
 const done=await f.settle()
 assert.equal(done.phase,'completed',done.error??done.wizard?.stepError)
 assert.ok(frozen)
 return frozen
}

test('691: wizard publishes all named relationships without self links and reopens with zero missing names',{timeout:90000},async()=>{
 const files=[source(bodyF().replace('沈砚在','沈砚（阿砚）在'),'正文.txt','f-body')]
 const f=await fixture(files,rosterAi()),base=f.handler()
 const description='沈砚与林舟同窗三年，离开书院后结伴同行。'
 const free={target:'摆渡人',description:'摆渡人从水中救起沈砚。'}
 try{
  const input=await characterRequest(f,async r=>{
   if(r.intent==='roster'&&r.kind==='character'){
    const result=await base(r)
    for(const row of result.roster??[])if(row.name==='沈砚')row.aliases=['阿砚']
    return result
   }
   if(r.intent!=='entity'||r.kind!=='character')return base(r)
   if(entityName(r)!=='沈砚')return entityResult(r)
   const linked={target:'林舟',description,characterId:r.entities!.find(e=>e.name==='林舟')!.id}
   return entityResult(r,id=>({aliases:'["阿砚"]',relationships:JSON.stringify([
    {...linked,relation:'同窗'},
    {...free,relation:'获救者'},
    {...linked,relation:'旅伴'},
    {target:'顾三',description:'二人是同事。',relation:'',characterId:r.entities!.find(e=>e.name==='顾三')!.id},
    {target:'旧称',description:'指向自己的编号。',relation:'同僚',characterId:id},
    {target:'沈砚',description:'同名。',relation:'同乡'},
    {target:'阿砚',description:'本人独有别名。',relation:'旧识'},
   ])}))
  })
  const {workId,novelId}=await publishNovelImport(works,input)
  await works.close()
  await works.run(workId,async()=>{
   const people=await prisma.character.findMany({where:{novelId}}) as unknown as CharacterRecord[]
   const shen=people.find(c=>c.name==='沈砚')!,lin=people.find(c=>c.name==='林舟')!,gu=people.find(c=>c.name==='顾三')!
   assert.ok(shen&&lin&&gu)
   assert.ok(Array.isArray(shen.aliases)&&shen.aliases.includes('阿砚'))
   const linked={target:'林舟',description,characterId:lin.id}
   assert.deepEqual(shen.relationships,[linked,free,linked,{target:'顾三',description:'二人是同事。',characterId:gu.id}])
   const labels=entriesFor(shen,{})
   assert.deepEqual(labels.map(row=>row.name),['同窗','获救者','旅伴','同事'])
   assert.equal(new Set(labels.map(e=>e.key)).size,4)
   assert.deepEqual((shen.extra as Record<string,unknown>).importRelationshipLabels,
    Object.fromEntries(labels.map(row=>[row.key.slice(shen.id.length+1),row.name])))
   for(const person of people){
    const groups=groupsFor(person.id,people,{})
    assert.ok(groups.every(group=>group.key!==person.id))
    assert.equal(syncTargets(person,people,groups).missing,0)
   }
  })
 }finally{await works.close();await f.dispose()}
})

test('691: removing a skipped target ID preserves the real free relationship but no self link',{timeout:90000},async()=>{
 const f=await fixture(filesF(),rosterAi()),base=f.handler()
 const free={target:'顾三',description:'两人曾在同一书院求学。'}
 try{
  const input=await characterRequest(f,async r=>{
   if(r.intent!=='entity'||r.kind!=='character')return base(r)
   if(entityName(r)==='顾三')throw Error('合成的角色导入失败')
   if(entityName(r)!=='沈砚')return entityResult(r)
   const characterId=r.entities!.find(e=>e.name==='顾三')!.id
   return entityResult(r,()=>({relationships:JSON.stringify([
    {target:'沈砚',description:'失效外键解除后指向本人。',relation:'同门',characterId},
    {...free,relation:'同窗',characterId},
   ])}))
  },'顾三')
  const {workId,novelId}=await publishNovelImport(works,input)
  await works.close()
  await works.run(workId,async()=>{
   const people=await prisma.character.findMany({where:{novelId}}) as unknown as CharacterRecord[]
   assert.ok(!people.some(c=>c.name==='顾三'))
   const shen=people.find(c=>c.name==='沈砚')!
   assert.deepEqual(shen.relationships,[free])
   assert.deepEqual(entriesFor(shen,{}).map(row=>row.name),['同窗'])
   assert.equal(syncTargets(shen,people,groupsFor(shen.id,people,{})).missing,0)
  })
 }finally{await works.close();await f.dispose()}
})

test('691: a verified wizard request cannot publish an unnamed relationship after rehashing',{timeout:90000},async()=>{
 const f=await fixture(filesF(),rosterAi())
 try{
  const input=await characterRequest(f,richAi(f.handler()))
  const s=input.session
  const lead=s.artifacts.find(a=>a.kind==='character'&&a.name==='沈砚')!
  const rows=JSON.parse(lead.facts.relationships)
  assert.equal(rows.length,1)
  lead.facts.relationships=JSON.stringify([{...rows[0],description:'两人在路上擦肩而过。',relation:''}])
  if(s.semanticState)s.semanticState.verifiedHash=importSemanticResultHash(s)
  input.importHash=importPlanHash(s)
  await assert.rejects(publishNovelImport(works,input),/关系名称|人物关系/u)
  assert.deepEqual(await readdir(f.target),[])
 }finally{await works.close();await f.dispose()}
})
test('NIW-S14: the import initializer has an asset store',{timeout:60000},async()=>{
 const target=await realpath(await mkdtemp(join(root,'assets-'))),s=await stat(target,{bigint:true})
 const work=await works.create({path:target,device:String(s.dev),inode:String(s.ino)},{title:'资产上下文',requestId:'niw-assets-context-01'},()=>{},{importHash:'a'.repeat(64),verify:async()=>{},initialize:async()=>{const {currentWorkAssets}=await import('../../desktop/service/image-assets');currentWorkAssets()}})
 assert.ok(work.id);assert.ok((await readdir(target)).length>0)
})
/** docs/571: one event per chapter that the batch covers (the default fixture gives one per batch). */
function chapterEvents(base:Ai):Ai{return async r=>{
 if(!(r.phase==='analyze'&&!r.intent&&r.kind==='worldline'))return base(r)
 const chapters=r.chapters!.map((c,i)=>({c,i})).filter(({c})=>r.units.some(u=>u.start<c.end&&u.end>c.start))
 return {artifacts:chapters.map(({c,i})=>{const u=r.units.find(u=>u.start<=c.start&&u.end>c.start)??r.units.find(u=>u.start<c.end&&u.end>c.start)!,from=Math.max(0,c.start-u.start);return {id:'ev-'+i,kind:'worldline' as const,name:'第'+i+'章事件',text:'发生了一件事。',facts:{lineId:'main',lineName:'主世界线',timeKind:'unknown',people:'[]',reliability:'客观事实'},evidence:[{unitId:u.id,quote:u.text.slice(from,from+6)}],sourceUnitIds:[u.id],origin:'inferred' as const}})}
}}
/** docs/571: only characters and the worldline, so the flow does not depend on scene, item or world steps. */
async function worldlineWork(ai:(f:Awaited<ReturnType<typeof fixture>>)=>Ai,files=filesF()){
 const f=await fixture(files,rosterAi());f.setAi(ai(f))
 let captured:ImportPublishInput|undefined
 f.options.publish=async input=>{captured=structuredClone(input) as ImportPublishInput;return publishNovelImport(works,input)}
 await f.act('choose',{mode:'files'});await f.act('wizard-next');await f.act('set-title',{title:'合成世界线作品'});await f.act('choose-target');await f.act('wizard-next')
 await f.act('classify',{mode:'ai',consent:true});await f.settle()
 await f.act('select',{selected:['body'],targets:['character','worldline'],infer:true});await f.act('wizard-next',{consent:true});await f.settle()
 await f.act('wizard-next',{consent:true});await toStep(f,'verify')
 await f.act('wizard-next');const done=await f.settle();assert.equal(done.phase,'completed',done.error??done.wizard?.stepError)
 return {f,session:captured!.session as ImportSession,novelId:done.publication!.novelId!,workId:done.publication!.workId!}
}
test('WT-30/WT-50/WT-51: step 17 places every event on the one worldline, published in time order',{timeout:180000},async()=>{
 const w=await worldlineWork(f=>chapterEvents(linesAi(richAi(f.handler()))))
 try{
  const timeline=w.f.requests.filter(r=>r.intent==='timeline'),batches=w.f.requests.filter(r=>r.phase==='analyze'&&!r.intent&&r.kind==='worldline')
  assert.equal(timeline.length,1,'one timeline request');assert.ok(w.f.requests.indexOf(timeline[0])>Math.max(...batches.map(r=>w.f.requests.indexOf(r))),'after every batch')
  assert.deepEqual(timeline[0].units,[]);assert.equal(timeline[0].executionLane,undefined)
  const events=w.session.artifacts.filter(a=>a.kind==='worldline')
  assert.ok(events.length>1,String(events.length));assert.ok(events.every(a=>a.facts.lineId==='import-main-worldline'&&a.facts.lineName==='主世界线'&&a.facts.timeKind==='exact'))
  assert.deepEqual(w.session.wizard!.worldTimeline,{version:1,calendar:'fixed',epoch:'故事开始',events:events.length})
  const planning=await works.run(w.workId,async()=>validatePlanning((await prisma.planningDocument.findUnique({where:{novelId:w.novelId}}))!.data))
  assert.deepEqual(planning.worlds.map(x=>[x.id,x.name,x.calendar.kind]),[['import-world-import-main-worldline','主世界线','fixed']])
  const values=planning.events.map(e=>e.time.value);assert.ok(planning.events.every(e=>e.time.kind==='exact'&&e.time.precision==='hour'))
  assert.deepEqual(values,values.map((_,i)=>i*24),'saved in strictly increasing time, one day per rank')
 }finally{await w.f.controller.close();await rm(w.f.root,{recursive:true,force:true})}
})
test('TA-10c/589-M7: the timeline request carries narration date clues (not dialogue) after the catalogue; every event is placed',{timeout:180000},async()=>{
 // Synthetic body: one narration date and one date inside dialogue; the fixture's first "之夜。" is in chapter 0.
 const files=filesF(),text=bodyF().replace('之夜。','之夜。六月底的渡口很热。“九月初再来”，他说。')
 files[0]=source(text,'正文.txt','f-body',{encoding:'gb18030'})
 const w=await worldlineWork(f=>chapterEvents(linesAi(richAi(f.handler()))),files)
 try{
  const timeline=w.f.requests.filter(r=>r.intent==='timeline');assert.equal(timeline.length,1)
  const lines=timeline[0].instruction!.split('\n');assert.ok(lines.length>=2)
  const clueLine=lines.find(l=>l.includes('日期线索'));assert.ok(clueLine,'date clue section')
  const clues=JSON.parse(clueLine!.slice(clueLine!.indexOf('：')+1));assert.ok(clues.some((c:[number,string])=>c[0]===0&&c[1].includes('六月底')),JSON.stringify(clues))
  assert.ok(!clueLine!.includes('九月初'),'dialogue dates are left out')
  assert.ok(timelineCatalog(timeline[0]).length>1,'the catalogue still parses')
  const events=w.session.artifacts.filter(a=>a.kind==='worldline'),values=events.map(a=>Number(a.facts.timeValue))
  assert.ok(events.every(a=>a.facts.timeKind==='exact'));assert.ok(values.every((v,i)=>i===0||v>values[i-1]))
 }finally{await w.f.controller.close();await rm(w.f.root,{recursive:true,force:true})}
})
test('EC-70/EC-71/WT-51b: a calendar reply gives an era worldline with event precisions and era periods',{timeout:180000},async()=>{
 // Reverse reading order: the first ranked event is in an earlier era, the second has a present-era date, the rest are undated.
 const calendar={eras:[{name:'青石纪',aliases:[],years:null,startAgo:null},{name:'赤铜纪',aliases:['赤铜纪元'],years:null,startAgo:null}],present:{era:'赤铜纪',year:1349}}
 const dated=(f:Awaited<ReturnType<typeof fixture>>):Ai=>{const inner=chapterEvents(linesAi(richAi(f.handler())));return async r=>r.intent==='timeline'?{calendar,timeline:timelineCatalog(r).reverse().map((e,order)=>({id:e.id,order,...(order===0?{era:'青石纪'}:order===1?{era:'赤铜纪元',year:1349,month:6,day:26}:{})}))}:inner(r)}
 const w=await worldlineWork(dated)
 try{
  const planning=await works.run(w.workId,async()=>validatePlanning((await prisma.planningDocument.findUnique({where:{novelId:w.novelId}}))!.data))
  assert.equal(planning.worlds.length,1);const world=planning.worlds[0]
  assert.equal(world.calendar.kind,'gregorian');assert.deepEqual(world.calendar.eras.map(e=>e.name),['青石纪','赤铜纪']);assert.equal(world.calendar.eras[1].start,0)
  const t=w.session.wizard!.worldTimeline!;assert.equal(t.calendar,'gregorian')
  const precisions=t.calendar==='gregorian'?t.precisions:{}
  assert.ok(planning.events.every(e=>e.time.precision===precisions[e.id.slice('import-event-'.length)]),'event precision follows the timeline')
  assert.equal(planning.events[0].time.precision,'era');assert.equal(planning.events[1].time.precision,'day')
  assert.ok(planning.events[0].time.value<world.calendar.eras[1].start&&planning.events[0].time.value>=world.calendar.eras[0].start)
  const values=planning.events.map(e=>e.time.value);assert.ok(values.every((v,i)=>i===0||v>values[i-1]))
  const catalog=w.session.artifacts.filter(a=>a.kind==='worldline');assert.equal(planning.events[0].id,'import-event-'+catalog[0].id,'the session also lists events in story order')
  assert.ok(planning.events.slice(2).every(e=>e.time.label.endsWith('（按先后推定）')),'undated events are marked as inferred')
  assert.deepEqual(planning.periods.map(p=>[p.id,p.title,p.line,p.start,p.end,p.ongoing]),[['import-era-0','青石纪',world.id,world.calendar.eras[0].start,0,false],['import-era-1','赤铜纪',world.id,0,null,true]])
 }finally{await w.f.controller.close();await rm(w.f.root,{recursive:true,force:true})}
})
/** docs/587: groups every three neighbouring events under one parent; grades the first event of each group. */
function groupingEvery3(base:Ai):Ai{return async r=>{
 if(!(r.phase==='analyze'&&r.intent==='grouping'))return base(r)
 const rows=JSON.parse(r.instruction!.slice(r.instruction!.indexOf('['))) as [string][],groups=[]
 for(let i=0;i+1<rows.length;i+=3)groups.push({name:'合成大事'+i,summary:'合成经过'+i+'。',category:'谋划',importance:2,members:rows.slice(i,i+3).map(x=>x[0])})
 return {groups,grades:rows.map(([key],k)=>[key,k%3?'其他':'揭示',k%3?1:3] as [string,string,number])}
}}
test('WG-20/WG-38: grouped events publish as parent and children inside the parent range, with type and importance',{timeout:180000},async()=>{
 const w=await worldlineWork(f=>groupingEvery3(chapterEvents(linesAi(richAi(f.handler())))))
 try{
  const state=w.session.wizard!.worldGrouped!;assert.ok(state.parents.length>=1,JSON.stringify(state))
  const planning=await works.run(w.workId,async()=>validatePlanning((await prisma.planningDocument.findUnique({where:{novelId:w.novelId}}))!.data))
  const parents=planning.events.filter(e=>planning.events.some(c=>c.parent===e.id));assert.equal(parents.length,state.parents.length)
  for(const p of parents){
   const kids=planning.events.filter(c=>c.parent===p.id);assert.ok(kids.length>=2)
   assert.equal(p.category,'谋划');assert.ok(p.importance>=Math.max(...kids.map(k=>k.importance)))
   const end=p.time.value+(p.duration||24);assert.ok(kids.every(k=>k.time.value>=p.time.value&&k.time.value<=end))
   assert.ok(planning.events.indexOf(p)<Math.min(...kids.map(k=>planning.events.indexOf(k))),'parent before its children')
  }
  assert.ok(planning.events.some(e=>e.category==='揭示'&&e.importance===3))
 }finally{await w.f.controller.close();await rm(w.f.root,{recursive:true,force:true})}
})

/** docs/615 CD-I01: Big Five passes the real service gate and the publish mapping and is read back from the database. */
test('CD-I01: an inferred Big Five reaches Character.bigFive through the real service and publish chain',{timeout:180000},async()=>{
 const {runImportAi,generateImportAiJson}=await import('../../desktop/service/novel-import-ai')
 const {model}=await import('../helpers/novel-import-wizard-fixture')
 const scores={沈砚:{openness:72,conscientiousness:81,extraversion:28,agreeableness:55,neuroticism:34},林舟:{openness:64,conscientiousness:47,extraversion:76,agreeableness:69,neuroticism:52},顾三:{openness:41,conscientiousness:66,extraversion:39,agreeableness:18,neuroticism:61}} as Record<string,Record<string,number>>
 const service=(base:Ai):Ai=>async r=>{
  if(r.intent!=='entity'||r.kind!=='character')return base(r)
  const raw=entityResult(r,(_id,name)=>({roleType:r.entityTarget!.roleType!,bigFive:JSON.stringify(scores[name])}))
  return runImportAi(r,new AbortController().signal,{resolve:async()=>model,assert:async()=>{},generate:async(_r,_m,signal,prompt)=>generateImportAiJson(r,{userId:'synthetic-user',resolvedModel:{} as never},signal,prompt,{generateText:async()=>({text:JSON.stringify(raw),promptTokens:0,completionTokens:0,cost:0,finishReason:'stop'})})})
 }
 const w=await worldlineWork(f=>chapterEvents(linesAi(service(f.handler()))))
 const characters=await works.run(w.workId,()=>prisma.character.findMany({where:{novelId:w.novelId}}))
 assert.ok(characters.length>=3)
 for(const c of characters)assert.deepEqual(c.bigFive,scores[c.name],c.name)
})

test('650-06/08 scene-only: unprojectable legacy source remains in the record while valid scenes publish', {timeout:90000}, async()=>{
 const notes='# 场景\n\n## 北城\n\n城门常开。\n\n## 南巷\n\n石板路。\n'
 const f=await legacySceneFixture([source(notes,'场景.md','f-scenes')],async()=>{throw Error('仅原资料导入不发送请求')},{models:{}})
 f.options.publish=async input=>publishNovelImport(works,input)
 try{
  await f.act('choose')
  await f.act('wizard-next')
  await f.act('set-title',{title:'合成场景'})
  await f.act('choose-target')
  await f.act('wizard-next')
  await f.act('select',{selected:['scene'],targets:['scene'],infer:false})
  await f.act('wizard-next')
  const view=await toStep(f,'verify')
  assert.ok(view.wizard!.checks?.every(c=>c.ok))
  // Simulate an old journal with an unprojectable v2 raw source at finalization.
  const s=(f.controller as unknown as {session:ImportSession}).session
  const raw=s.artifacts.find(a=>a.name==='北城')!
  assert.equal(raw.origin,'source')
  raw.schema=2
  raw.facts.parentId=''
  await f.act('wizard-next')
  const done=await f.settle()
  assert.equal(done.phase,'completed',done.error)
  assert.equal(f.requests.length,0)
  const {workId,novelId}=done.publication!
  await works.run(workId!,async()=>{
   const scenes=await prisma.scene.findMany({where:{novelId}})
   assert.deepEqual(scenes.map(a=>a.name),['南巷'])
   const {record,page}=await readNovelImportRecord(novelId!,{material:raw.id})
   assert.equal(page?.text,raw.text)
   assert.ok(record?.mappingWarnings?.some(m=>m.artifactId===raw.id))
  })
 }finally{await f.controller.close();await rm(f.root,{recursive:true,force:true})}
})

test('650-06/08/09 skipped scene, valid child and world Markdown survive verification and publication', {timeout:90000}, async()=>{
 const md='## 城门\n\n**开放** 与 *关闭*\n\n| 街道 | 状态 |\n|---|---|\n| 南巷 | 开放 |\n\n```mermaid\nflowchart LR\n A --> B\n```'
 const f=await legacySceneFixture(filesF(),rosterAi()),base=f.handler()
 f.setAi(async r=>{
  if(r.intent!=='entity')return base(r)
  if(r.kind==='scene'){
   if(entityName(r)==='北城')throw Error('模型接口请求失败（HTTP 401）')
   const parentId=r.entities!.find(e=>e.name==='北城')!.id
   return entityResult(r,()=>({parentId,sceneId:parentId}))
  }
  const result=entityResult(r),a=result.artifacts![0]
  if(a.facts.entityType==='SETTING')a.facts.content=JSON.stringify({text:md})
  return result
 })
 f.options.publish=async input=>publishNovelImport(works,input)
 try{
  await toTree(f)
  await f.act('wizard-back')
  await f.act('select',{selected:['body'],targets:['scene','world'],infer:true})
  await f.act('wizard-next',{consent:true});await f.settle()
  await f.act('wizard-next',{consent:true})
  const stop=await toStep(f,'import-scene')
  assert.equal(stop.wizard!.tasks.filter(t=>t.state==='failed').length,1)
  await f.act('wizard-skip',{step:'import-scene'})
  const verify=await toStep(f,'verify')
  assert.ok(verify.wizard!.checks?.every(c=>c.ok))
  const setting=(await f.journal()).artifacts.find(a=>a.facts.entityType==='SETTING')!
  assert.equal((await f.act('wizard-read-artifact',{candidateId:setting.id})).preview?.text,md)
  await f.act('wizard-next')
  const done=await f.settle()
  assert.equal(done.phase,'completed',done.error)
  const {workId,novelId}=done.publication!
  await works.run(workId!,async()=>{
   const scenes=await prisma.scene.findMany({where:{novelId}})
   assert.deepEqual(scenes.map(a=>[a.name,a.parentId]),[['南巷',null]])
   const row=await prisma.setting.findFirstOrThrow({where:{novelId,name:setting.name}})
   assert.deepEqual(row.content,{text:md})
   const {record}=await readNovelImportRecord(novelId!) as unknown as {record:{wizard:{dropped:{kind:string}[]}}}
   assert.ok(record.wizard.dropped.some(d=>d.kind==='parent'))
  })
 }finally{await f.controller.close();await rm(f.root,{recursive:true,force:true})}
})

test('659 W5 recovered main world and its setting remain bound after publication and reopening',{timeout:90000},async()=>{
 const body='第一章 雾起\n\n青湖的渡船载着北岸旅人穿过晨雾，直到日落才返回。'
 const app=join(root,'world-reopen')
 await mkdir(app)
 const open=async()=>{
  const db=new Workspaces(app,resolve('prisma/migrations'),await loadDatabaseSeed(resolve('prisma/empty-database.json')))
  await db.initialize()
  return db
 }
 let db=await open(),count=0
 const ai=rosterAi({'roster:world':r=>({roster:[{name:'主世界',aliases:[],settings:[{settingType:'GEOGRAPHY',name:'青湖'}],evidence:{unitId:r.units[0].id,quote:'青湖'}}]})})
 const f=await fixture([source(body,'正文.txt','f-body')],async r=>{
  if(r.intent!=='entity')return ai(r)
  if(entityName(r)==='主世界'){count++;throw Error('模型返回结构不完整（artifacts.0）')}
  return entityResult(r)
 })
 try{
  f.options.publish=input=>publishNovelImport(db,input)
  await f.act('choose',{mode:'files'});await f.act('wizard-next');await f.act('set-title',{title:'合成世界'});await f.act('choose-target')
  await f.act('wizard-next');await f.act('classify',{mode:'ai',consent:true});await f.settle()
  await f.act('select',{selected:['body'],targets:['world'],infer:true})
  await f.act('wizard-next',{consent:true});await f.settle()
  await f.act('wizard-next',{consent:true});await toStep(f,'verify')
  assert.equal(count,6)
  const saved=(await f.journal()).artifacts.find(a=>a.facts.entityType==='WORLD')!
  assert.ok(saved.text.includes('原文摘录'))
  await f.act('wizard-next');const done=await f.settle();assert.equal(done.phase,'completed',done.error)
  await db.close();db=await open()
  const {workId,novelId}=done.publication!
  await db.run(workId!,async()=>{
   const worlds=await prisma.world.findMany({where:{novelId}}),settings=await prisma.setting.findMany({where:{novelId}})
   assert.equal(worlds.length,1);assert.equal(settings.length,1)
   assert.equal(worlds[0].description,saved.text)
   assert.equal(settings[0].worldId,worlds[0].id)
   assert.equal(settings[0].name,'青湖')
  })
 }finally{await db.close();await f.dispose()}
})

test('693: normalize roles, voices, distinct layers and colleague group before publication, reopen the real work',{timeout:90000},async()=>{
 const f=await fixture([source(bodyF(),'正文.txt','f-body')],rosterAi()),base=f.handler()
 try{
  const input=await characterRequest(f,async r=>{
   if(r.intent!=='entity'||r.kind!=='character')return base(r)
   const link=(target:string,relation:string,description:string)=>({target,relation,description,characterId:r.entities!.find(e=>e.name===target)!.id})
   const rows=entityName(r)==='沈砚'?[link('林舟','同僚','在同一镖局任职。'),link('顾三','同僚','他们都在同一镖局任职。'),
    link('林舟','朋友','多年相识。'),link('林舟','好友','一度同生共死。'),link('林舟','被利用','林舟借他的名义过关。'),link('顾三','求助对象','沈砚向顾三求助。')]:
    entityName(r)==='林舟'?[link('顾三','交易对象','林舟向顾三购药。'),link('沈砚','利用对象','林舟骗过守卫。')]:[link('林舟','交易伙伴','顾三卖药。')]
   return entityResult(r,()=>({roleType:r.entityTarget!.roleType!,relationships:JSON.stringify(rows)}))
  })
  const {workId,novelId}=await publishNovelImport(works,input)
  await works.close()
  await works.run(workId,async()=>{
   const people=await prisma.character.findMany({where:{novelId}}) as unknown as CharacterRecord[]
   const byName=(name:string)=>people.find(p=>p.name===name)!
   const entries=(owner:string,target:string)=>entriesFor(byName(owner),{}).filter(e=>e.item.characterId===byName(target).id)
   const labels=(a:string,b:string)=>entries(a,b).map(e=>e.name).sort()
   assert.deepEqual(labels('沈砚','林舟'),['同僚','好友'].sort())
   assert.deepEqual(labels('林舟','沈砚'),['利用'])
   assert.deepEqual(labels('沈砚','顾三'),['同僚','求助'].sort())
   assert.match(entries('林舟','沈砚')[0].item.description,/过关/)
   assert.match(entries('林舟','沈砚')[0].item.description,/守卫/)
   for(const [a,b] of [['林舟','顾三'],['顾三','林舟']]){
    assert.deepEqual(labels(a,b),['交易','同僚'].sort())
    assert.ok(groupsFor(byName(a).id,people,{}).find(g=>g.key===byName(b).id)!.rows.every(r=>r.dir==='both'))
   }
  })
 }finally{await works.close();await f.dispose()}
})

test('697 R2 published chapter cards keep outline separate, reading order, event and recall reliability',async()=>{
 const f=await legacySceneFixture(filesF(),rosterAi()),base=touchesAi(linesAi(richAi(f.handler())))
 f.options.publish=input=>publishNovelImport(works,input)
 f.setAi(async r=>{
  const result=await base(r),row=result.artifacts?.[0]
  if(row?.kind!=='narrative'||row.facts.chapterIndex!=='0')return result
  const u=r.units.find(u=>u.text.includes('沈砚在北城南巷'))!
  const eventId=JSON.parse(row.facts.refs)[0].eventId
  return {artifacts:['沈砚在','北城南巷','拾起青铜钥匙','起之夜。'].map((quote,i)=>({...row,id:'card-'+i,name:'片段'+i,
   text:quote,sourceUnitIds:[u.id],evidence:[{unitId:u.id,quote}],facts:{...row.facts,order:String([1,2,0,3][i]),
    refs:JSON.stringify([{eventId,kind:i===2?'recall':'mention',reliability:'客观事实'}])}}))}
 })
 try{
  await toTree(f);await f.act('wizard-next',{consent:true});await toStep(f,'verify');await f.settle()
  await f.act('wizard-next');const done=await f.settle();assert.equal(done.phase,'completed',done.error)
  const {workId,novelId}=done.publication!
  await works.run(workId!,async()=>{
   const planning=validatePlanning((await prisma.planningDocument.findUnique({where:{novelId:novelId!}}))!.data)
   const cards=planning.cards.filter(c=>c.chapter===planning.chapters[0].id).sort((a,b)=>a.order-b.order)
   assert.ok(cards[0].id.startsWith('import-chapter-card-'))
   assert.deepEqual(cards.slice(1).map(c=>c.title),['片段0','片段1','片段2','片段3'])
   assert.equal(new Set(cards.map(c=>c.order)).size,cards.length)
   const ref=cards[3].tellings[0].refs[0]
   assert.ok(planning.events.some(e=>e.id===ref.event))
   assert.equal(ref.source,'导入语义关系：recall');assert.equal(ref.reliability,'客观事实')
  })
 }finally{await f.controller.close();await rm(f.root,{recursive:true,force:true})}
})

test('716 过滤的片段不产生事件，世界线、叙事、细纲和原文章节可保存并从数据库读回',{timeout:180000},async()=>{
 const text=Array.from({length:12},(_,i)=>'第'+(i+1)+'章 航程'+i+'\n\n'+('渔船在港口停泊，岸上的人听见了汽笛声。'.repeat(55)+'\n\n')).join('')
 const f=await fixture([source(text,'正文.txt','f-body')],rosterAi())
 const base=chapterEvents(linesAi(f.handler()))
 const held=new Set<string>()
 let refused=0
 const before=process.env.SHAKEINK_LINE_RETRY_UNIT_MS
 process.env.SHAKEINK_LINE_RETRY_UNIT_MS='1'
 f.setAi(async r=>{
  if(r.kind==='worldline'&&r.phase==='analyze'&&!r.intent){
   if(!held.size)for(const u of r.units)held.add(u.id)
   if(r.units.some(u=>held.has(u.id))){
    refused++
    throw Error('模型服务因内容过滤未返回本批结果，已保留其他结果。')
   }
  }
  return base(r)
 })
 f.options.publish=input=>publishNovelImport(works,input)
 try{
  await f.act('choose',{mode:'files'});await f.act('wizard-next');await f.act('choose-target');await f.act('wizard-next')
  await f.act('classify',{mode:'ai',consent:true});await f.settle()
  await f.act('select',{selected:['body'],targets:['worldline','narrative','outline'],infer:true})
  await f.act('wizard-next',{consent:true});await f.settle()
  await f.act('wizard-next',{consent:true});const check=await f.settle()
  assert.equal(check.wizard!.step,'verify',check.wizard!.stepError)
  const draft=await f.journal(),events=draft.artifacts.filter(a=>a.kind==='worldline')
  assert.equal(refused,6)
  assert.ok(events.length&&events.every(a=>a.evidence.every(e=>!held.has(e.unitId))))
  assert.equal(draft.wizard!.worldTimeline?.events,events.length)
  assert.equal(draft.wizard!.worldGrouped?.graded,events.length)
  assert.ok(draft.artifacts.some(a=>a.kind==='narrative'))
  await f.act('wizard-next')
  const done=await f.settle()
  assert.equal(done.phase,'completed',done.error??done.wizard?.stepError)
  assert.ok(done.wizard!.dropped.some(d=>d.kind==='lineGap'))
  const novelId=done.publication!.novelId!
  await works.run(done.publication!.workId!,async()=>{
   const chapters=await prisma.chapter.findMany({where:{volume:{novelId}},orderBy:{index:'asc'}})
   assert.equal(chapters.length,12)
   assert.deepEqual(chapters.map(c=>c.content),storedChapterProse(draft))
   assert.ok(chapters.every(c=>c.outline))
   const planning=validatePlanning((await prisma.planningDocument.findUnique({where:{novelId}}))!.data)
   assert.deepEqual(planning.events.map(e=>e.title).sort(),events.map(e=>e.name).sort())
  })
 }finally{
  if(before===undefined)delete process.env.SHAKEINK_LINE_RETRY_UNIT_MS
  else process.env.SHAKEINK_LINE_RETRY_UNIT_MS=before
  await works.close();await f.dispose()
 }
})
