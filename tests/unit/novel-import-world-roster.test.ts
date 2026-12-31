import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createHash} from 'node:crypto'
import {importAiPrompt} from '../../desktop/core/novel-import-ai-payload'
import {runImportAi,generateImportAiJson,type ImportAiDependencies} from '../../desktop/service/novel-import-ai'
import type {ResolvedModel} from '../../src/lib/ai/provider'
import {selectWizardWorld,wizardCandidateId,worldRosterTaken,WIZARD_MAIN_WORLD_ID,type WizardCandidate} from '../../desktop/core/novel-import-wizard'
import {buildWizardCandidates,type WizardRosterStashEntry} from '../../desktop/core/novel-import-wizard-roster'
import {emptyWizardState,validateImportWizardState} from '../../desktop/core/novel-import-wizard-state'
import type {ImportAiRequest,ImportArtifact,ImportModel} from '../../desktop/shared/novel-import'

/* docs/504. Synthetic names only; the blacklist below is the only place novel-specific words appear. */
const model:ImportModel={id:'text',name:'合成模型',modelId:'synthetic',endpoint:'https://world.invalid/v1',authRevision:1,contextWindow:1048576}
const text='合成原文首句。\n合成原文次句。'
const request=(intent:'roster'|'entity',kind:ImportAiRequest['kind'],units=[{id:'u1',fileId:'f',start:0,end:text.length,text,kind:'body' as const}]):ImportAiRequest=>({semanticVersion:1,operationId:'33333333-3333-4333-8333-333333333333',phase:'analyze',intent,kind,units,artifacts:[],entities:[],workingRevision:0,models:{text:model}} as ImportAiRequest)
const contract=(prompt:string)=>/<phase-output-contract>([\s\S]*?)<\/phase-output-contract>/u.exec(prompt)?.[1]??''
const sha=(value:string)=>createHash('sha256').update(value).digest('hex')

test('WR-P01: the world roster contract defines a world and its hierarchy',()=>{
 const c=contract(importAiPrompt(request('roster','world')))
 for(const words of ['共同遵守','法则','等级体系','历史','通常只有一个主世界','不是世界','人物不列','parent','parallel','子世界','平行世界','"主世界"','settings','FACTION','WORLD_HISTORY'])assert.ok(c.includes(words),words)
 for(const kind of ['国家','组织','势力','纪元','概念','人物','地点'])assert.ok(c.includes(kind),kind)
})
test('WR-P02: character and scene roster prompts keep the b26975f baseline; world and item moved',()=>{
 const baseline={character:'6ffb4c39c663af39b401d6c9265e372a0f8baf24995ca0eb88c6b4a9850894f7',scene:'14c60245232033c0c696c5364bf55638176dcfad4c3b3441661f1e6970c832aa',world:'3a14664390278832d056e6ed697b5e3c0927f9817f5c8592b5f0613d28d02e7d',item:'5b85aa0fb6e7e13e4262f41c76d3e185c02be1e98dedf56809d782c5d1789fc5'}
 for(const [kind,hash] of Object.entries(baseline))assert.equal(sha(importAiPrompt(request('roster',kind as ImportAiRequest['kind']))),hash,kind)
 assert.notEqual(baseline.world,'c677627093af52e8245a3c4810c4e316a5afc8a7f1872db8127c5325563c7377')
})
// Words from the user's screenshots and one specific novel. They must never appear in a prompt.
const BLACKLIST=['封印物','途径','序列','魔药','非凡','值夜者','鲁恩','因蒂斯','第五纪','第四纪','第一纪','灵视','扮演','老尼尔','黑荆棘','密修会','灰雾','诡秘']
test('WR-P03: no import roster or entity prompt names a concrete novel setting',()=>{
 for(const kind of ['character','scene','item','world'] as const)for(const intent of ['roster','entity'] as const){
  const r=request(intent,kind);if(intent==='entity')Object.assign(r,{entityTarget:{id:'x-1',aliases:[],...(kind==='character'?{roleType:'SUPPORTING'}:{})},entities:[{id:'x-1',kind,name:'甲',...(kind==='scene'?{entityType:'PLACE'}:kind==='world'?{entityType:'WORLD'}:{})}]})
  const prompt=importAiPrompt(r);for(const word of BLACKLIST)assert.ok(!prompt.includes(word),`${intent} ${kind}: ${word}`)
 }
})
test('WR-P04: the item contract keeps its category definition',()=>{
 const c=contract(importAiPrompt(request('roster','item')))
 for(const words of ['category','可被持有','organization','concept','itemType'])assert.ok(c.includes(words),words)
})

const units=[{id:'u1',fileId:'f',start:0,end:10,text:'甲会的人走进城。',kind:'body' as const},{id:'u2',fileId:'f',start:10,end:20,text:'乙界之门开了。',kind:'body' as const}]
const run=(raw:unknown)=>runImportAi(request('roster','world',units),new AbortController().signal,{resolve:async()=>model,assert:async()=>{},generate:async()=>structuredClone(raw)} as ImportAiDependencies)
test('WR-S01: a world named nowhere is located by one of its settings',async()=>{
 const out=await run({roster:[{name:'主世界',aliases:[],settings:[{settingType:'FACTION',name:'甲会'}]}]})
 assert.deepEqual(out.roster,[{name:'主世界',aliases:[],settings:[{settingType:'FACTION',name:'甲会'}],evidence:{unitId:'u1',quote:'甲会'}}])
})
test('WR-S02: a world whose name and settings are all absent is dropped',async()=>{
 const out=await run({roster:[{name:'主世界',aliases:[],settings:[{settingType:'FACTION',name:'无此会'}]}]});assert.deepEqual(out.roster,[]);assert.deepEqual(out.rosterRepairs,{droppedInvalid:0,droppedUnlocatable:1})
})
test('WR-S03: parallel is an optional boolean and one bad value drops only its entry',async()=>{
 assert.equal((await run({roster:[{name:'乙界',aliases:[],parallel:true,settings:[]}]})).roster![0].parallel,true)
 const out=await run({roster:[{name:'乙界',aliases:[],parallel:'yes',settings:[]},{name:'乙界',aliases:[],parallel:true,settings:[]}]});assert.equal(out.roster!.length,1);assert.deepEqual(out.rosterRepairs,{droppedInvalid:1,droppedUnlocatable:0})
})
test('WR-S04: a located world name keeps its own evidence',async()=>{
 assert.deepEqual((await run({roster:[{name:'乙界',aliases:[],settings:[{settingType:'FACTION',name:'甲会'}]}]})).roster![0].evidence,{unitId:'u2',quote:'乙界'})
})

type Setting={settingType:NonNullable<WizardRosterStashEntry['settings']>[number]['settingType'];name:string}
const e=(name:string,settings:Setting[]=[],extra:Partial<WizardRosterStashEntry>={}):WizardRosterStashEntry=>({name,aliases:[],settings,...extra})
const f=(name:string):Setting=>({settingType:'FACTION',name}),h=(name:string):Setting=>({settingType:'WORLD_HISTORY',name}),k=(name:string):Setting=>({settingType:'CONCEPT',name})
const ch=[{content:'甲国乙会丙纪丁念'}]
const build=(entries:WizardRosterStashEntry[],sources:ImportArtifact[]=[],taken=new Set<string>())=>buildWizardCandidates('world',entries,sources,ch,taken)
const worldsOf=(list:WizardCandidate[])=>list.filter(c=>c.kind==='world')
const settingsOf=(list:WizardCandidate[],id:string)=>list.filter(c=>c.kind==='world-setting'&&c.parentId===id).map(c=>c.name).sort()

test('WR-B01: entries without parent merge into one fixed-id main world',()=>{
 const list=build([e('甲国',[f('乙会')]),e('丙纪',[h('丙纪')]),e('丁念',[k('丁念')])])
 assert.equal(worldsOf(list).length,1);assert.equal(worldsOf(list)[0].id,WIZARD_MAIN_WORLD_ID)
 assert.deepEqual(settingsOf(list,WIZARD_MAIN_WORLD_ID),['丁念','丙纪','乙会'])
})
test('WR-B02: the main world takes its most used name; 主世界 only when nothing else',()=>{
 const main=worldsOf(build([e('甲国'),e('戊界'),e('戊界'),e('主世界'),e('主世界'),e('主世界')]))[0]
 assert.equal(main.name,'戊界');assert.deepEqual(main.aliases.sort(),['甲国'])
 assert.equal(worldsOf(build([e('主世界',[f('乙会')])]))[0].name,'主世界')
})
test('WR-B03: character-named entries give settings but no name',()=>{
 const list=build([e('林舟',[f('乙会')],{aliases:['舟哥']}),e('戊界')],[],new Set(['林舟','舟哥']))
 const main=worldsOf(list)[0];assert.equal(worldsOf(list).length,1);assert.equal(main.name,'戊界');assert.deepEqual(main.aliases,[])
 assert.deepEqual(settingsOf(list,main.id),['乙会'])
})
test('WR-B04: a child world named like a setting stays a setting of the main world',()=>{
 const list=build([e('戊界',[f('甲国')]),e('甲国',[f('乙会')],{parent:'戊界'})])
 assert.equal(worldsOf(list).length,1);assert.deepEqual(settingsOf(list,WIZARD_MAIN_WORLD_ID),['乙会','甲国'])
})
test('WR-B05: child parents resolve through every main world name',()=>{
 const many=Array.from({length:60},(_,i)=>e('名'+i)),list=build([...many,e('名0'),e('子一',[],{parent:'主世界'}),e('子二',[],{parent:'名3'}),e('子三',[],{parent:'名58'})])
 for(const name of ['子一','子二','子三'])assert.equal(list.find(c=>c.name===name)!.parentId,WIZARD_MAIN_WORLD_ID,name)
})
test('WR-B06: a child world parent is decided by vote',()=>{
 const list=build([e('戊界'),e('子一',[],{parent:'甲梦',parallel:false}),e('甲梦',[],{parallel:true}),e('子一',[],{parent:'戊界'}),e('子一',[],{parent:'戊界'})])
 assert.equal(list.find(c=>c.name==='子一')!.parentId,WIZARD_MAIN_WORLD_ID)
})
test('WR-B07: a parent cycle is broken onto the main world',()=>{
 const list=build([e('戊界'),e('子一',[],{parent:'子二'}),e('子二',[],{parent:'子一'})])
 for(const name of ['子一','子二'])assert.equal(list.find(c=>c.name===name)!.parentId,WIZARD_MAIN_WORLD_ID,name)
 assert.doesNotThrow(()=>selectWizardWorld(list,WIZARD_MAIN_WORLD_ID,false))
})
test('WR-B08: parallel worlds stay top level unless they share a main world name',()=>{
 const list=build([e('戊界',[f('乙会')]),e('己界',[k('丁念')],{parallel:true}),e('戊界',[h('丙纪')],{parallel:true})])
 const ws=worldsOf(list);assert.equal(ws.length,2);assert.ok(ws.every(w=>!w.parentId))
 assert.deepEqual(settingsOf(list,WIZARD_MAIN_WORLD_ID),['丙纪','乙会'])
})
test('WR-B09: without main entries no main world is built',()=>{
 const list=build([e('子一',[f('乙会')],{parent:'无名'})])
 assert.deepEqual(worldsOf(list).map(w=>[w.name,w.parentId]),[['子一',undefined]])
})
test('WR-B10: one setting per world; its type is the majority vote',()=>{
 const list=build([e('戊界',[k('乙会')]),e('戊界',[f('乙会')]),e('甲国',[f('乙会')]),e('甲国',[{settingType:'SOCIETY',name:'丙纪'},h('丙纪')])])
 const s=list.filter(c=>c.kind==='world-setting');assert.deepEqual(s.map(c=>[c.name,c.settingType]).sort(),[['丙纪','SOCIETY'],['乙会','FACTION']])
})
test('WR-B11: main world and setting ids do not follow the winning name',()=>{
 const a=build([e('甲国',[f('乙会')])]),b=build([e('戊界',[f('乙会')]),e('戊界'),e('甲国')])
 assert.equal(worldsOf(a)[0].name,'甲国');assert.equal(worldsOf(b)[0].name,'戊界')
 assert.deepEqual(a.filter(c=>c.kind==='world-setting').map(c=>c.id),b.filter(c=>c.kind==='world-setting').map(c=>c.id))
})
const source=(text:string):ImportArtifact=>({id:'a-world',kind:'world',name:'世界观.md',text,facts:{},evidence:[],sourceUnitIds:[],origin:'source'} as unknown as ImportArtifact)
test('WR-B12: a single source world absorbs the body main world',()=>{
 const neutral=build([e('戊界',[f('乙会')])],[source('## 风俗\n上元灯会。\n')]),ws=worldsOf(neutral)
 assert.equal(ws.length,1);assert.equal(ws[0].name,'戊界');assert.deepEqual(ws[0].sourceArtifactIds,['a-world']);assert.deepEqual(settingsOf(neutral,ws[0].id),['乙会','风俗'])
 const named=build([e('戊界',[f('乙会')])],[source('# 庚界\n## 风俗\n上元灯会。\n')]),wn=worldsOf(named)
 assert.equal(wn.length,1);assert.equal(wn[0].name,'庚界');assert.deepEqual(settingsOf(named,wn[0].id),['乙会','风俗'])
})
test('WR-B13: old stash entries and drafts with parallel are read',()=>{
 assert.equal(worldsOf(build([{name:'戊界',aliases:[],settings:[f('乙会')]} as WizardRosterStashEntry])).length,1)
 const state=emptyWizardState();state.rosterStash={world:[{name:'戊界',aliases:[],parallel:true,settings:[]}]}
 assert.doesNotThrow(()=>validateImportWizardState({wizardVersion:1,wizard:state}))
})
test('WR-M01: the world taken set holds selected characters only',()=>{
 const base={chapterCount:0,sources:['body' as const],sourceArtifactIds:[]}
 const taken=worldRosterTaken({candidates:{character:[{...base,id:'c-1',kind:'character',name:'林舟',aliases:['舟哥'],selected:true},{...base,id:'c-2',kind:'character',name:'顾三',aliases:[],selected:false}],scene:[{...base,id:'s-1',kind:'scene',name:'北城',aliases:[],selected:true}]}})
 assert.deepEqual([...taken].sort(),['林舟','舟哥'].sort())
 assert.notEqual(WIZARD_MAIN_WORLD_ID,wizardCandidateId('world','主世界'))
})
test('WR-S05: a world setting with a wrong content shape gets one correction round',async()=>{
 const target={id:'ws-1',aliases:[]},entities=[{id:'w-1',kind:'world' as const,name:'戊界',entityType:'WORLD' as const},{id:'ws-1',kind:'world' as const,name:'乙会',entityType:'SETTING' as const,worldId:'w-1',settingType:'POWER_SYSTEM' as const}]
 const r={...request('entity','world',units),entityTarget:target,entities} as ImportAiRequest
 const artifact=(content:string)=>({artifacts:[{id:'ws-1',kind:'world',name:'乙会',text:'乙会的力量。',facts:{entityType:'SETTING',worldId:'w-1',settingType:'POWER_SYSTEM',content},evidence:[{unitId:'u1',quote:'甲会的人'}],sourceUnitIds:['u1'],origin:'inferred'}]})
 const replies=[artifact(JSON.stringify({text:'甲',levels:[]})),artifact(JSON.stringify({text:'乙会的力量。'}))];let calls=0
 const out=await runImportAi(r,new AbortController().signal,{resolve:async()=>model,assert:async()=>{},generate:async(input,_model,signal,prompt)=>generateImportAiJson(input,{userId:'world-synthetic-user',resolvedModel:{} as ResolvedModel,maxNetworkRetries:0},signal,prompt,{generateText:async()=>({text:JSON.stringify(replies[Math.min(calls++,1)]),promptTokens:0,completionTokens:0,cost:0,finishReason:'stop'})})} as ImportAiDependencies)
 assert.equal(calls,2);assert.equal(JSON.parse(out.artifacts![0].facts.content).text,'乙会的力量。')
})

import {fixture,filesF,rosterAi,toTree,injectJournalEdit} from '../helpers/novel-import-wizard-fixture'
test('WR-M04: an unfinished roster reply is re-run on the same units and the step succeeds',async()=>{
 let fail=1
 const f=await fixture(filesF(),rosterAi({'roster:character':()=>{if(fail>0){fail--;throw Error('模型输出未完整结束')}return undefined}}));try{
  await toTree(f);await f.act('wizard-next',{consent:true});const v=await f.settle()
  assert.equal(v.wizard!.stepState['detect-char'],'waiting',v.wizard!.stepError);assert.equal(v.wizard!.candidates.character!.length,3)
 }finally{await f.dispose()}
})
test('WR-M04 R2: a fifth single-unit reply completes the roster after malformed batches',async()=>{
 const attempts=new Map<string,number>()
 const f=await fixture(filesF(),rosterAi({'roster:character':r=>{
  if(r.units.length===1){
   const key=r.units[0].id,n=(attempts.get(key)??0)+1
   attempts.set(key,n)
   if(n>=5)return undefined
  }
  throw Error('模型输出未完整结束')
 }}))
 try{
  await toTree(f);await f.act('wizard-next',{consent:true});const v=await f.settle(),j=await f.journal()
  assert.ok(attempts.size>0)
  for(const count of attempts.values())assert.equal(count,5)
  assert.equal(v.wizard!.rosterIncomplete??0,0)
  assert.equal(v.wizard!.candidates.character!.length,3)
  assert.deepEqual(new Set(j.coverage['roster:character']),new Set(attempts.keys()))
 }finally{await f.dispose()}
})
test('WR-M05 R2: exhausted unit failures stay incomplete without blocking retry or other results',async()=>{
 let fail=true,calls=0
 const f=await fixture(filesF(),rosterAi({'roster:character':()=>{if(fail){calls++;throw Error('模型输出未完整结束')}return undefined}}));try{
  await toTree(f);await f.act('wizard-next',{consent:true});let v=await f.settle(),j=await f.journal(),units=j.workingUnits??[]
  assert.equal(v.wizard!.stepState['detect-char'],'waiting');assert.equal(v.wizard!.stepError,undefined);assert.equal(v.error,undefined);assert.equal(v.wizard!.rosterIncomplete,units.length);assert.equal(j.coverage['roster:character']?.length??0,0)
  const attempts=new Map<string,number>();for(const r of f.requests.filter(r=>r.intent==='roster'&&r.kind==='character'&&r.units.length===1))attempts.set(r.units[0].id,(attempts.get(r.units[0].id)??0)+1)
  assert.equal(attempts.size,units.length);for(const [id,count] of attempts)assert.equal(count,5,id);assert.ok(calls>0)
  const before=f.requests.length,covered=new Set(j.coverage['roster:character']??[]),uncovered=units.filter(u=>!covered.has(u.id)).map(u=>u.id).sort();fail=false;await f.act('wizard-redetect');v=await f.settle();j=await f.journal()
  const resent=f.requests.slice(before).filter(r=>r.intent==='roster'&&r.kind==='character');assert.deepEqual([...new Set(resent.flatMap(r=>r.units.map(u=>u.id)))].sort(),uncovered)
  assert.equal(v.wizard!.stepState['detect-char'],'waiting');assert.equal(v.wizard!.candidates.character!.length,3);assert.equal(v.wizard!.rosterIncomplete??0,0);assert.equal(j.wizard!.rosterStash?.character,undefined)
 }finally{await f.dispose()}
})
test('WR-B14: country, era and concept names that are also settings never name the main world',()=>{
 const list=build([e('甲国',[f('甲国'),f('乙会')]),e('丙纪',[h('丙纪')]),e('甲国',[k('丁念')])]),main=worldsOf(list)[0]
 assert.equal(main.name,'主世界');assert.deepEqual(main.aliases,[])
 const demoted=build([e('戊界',[f('甲国')]),e('甲国',[f('乙会')],{parent:'戊界',aliases:['甲邦']})])
 assert.equal(worldsOf(demoted)[0].name,'戊界');assert.deepEqual(worldsOf(demoted)[0].aliases,[])
})
test('WR-B15: parent votes count different names of one world together',()=>{
 const list=build([e('戊界',[],{aliases:['戊']}),e('庚界',[],{parallel:true}),e('子一',[],{parent:'庚界'}),e('子一',[],{parent:'庚界'}),e('子一',[],{parent:'戊'}),e('子一',[],{parent:'戊界'}),e('子一',[],{parent:'主世界'})])
 assert.equal(list.find(c=>c.name==='子一')!.parentId,WIZARD_MAIN_WORLD_ID)
})
test('WR-B16: a single source world takes child worlds when the body has no main entries',()=>{
 const list=build([e('子一',[f('乙会')],{parent:'无名'})],[source('# 庚界\n## 风俗\n上元灯会。\n')]),top=worldsOf(list).find(w=>!w.parentId)!
 assert.equal(top.name,'庚界');assert.equal(list.find(c=>c.name==='子一')!.parentId,top.id)
 const renamed=build([e('戊界',[f('乙会')])],[source('## 风俗\n上元灯会。\n')]);assert.ok(worldsOf(renamed)[0].aliases.includes('世界'),'the source container name stays an alias')
})
test('WR-B17: parallel wins over a parent; unresolvable parent names do not vote',()=>{
 const p=build([e('戊界'),e('庚界',[],{parallel:true,parent:'戊界'})]);assert.equal(p.find(c=>c.name==='庚界')!.parentId,undefined)
 const v=build([e('戊界'),e('庚界',[],{parallel:true}),...['甲','乙','丙'].map(x=>e('子一',[],{parent:x+'无'})),e('子一',[],{parent:'庚界'}),e('子一',[],{parent:'庚界'})])
 assert.equal(v.find(c=>c.name==='子一')!.parentId,v.find(c=>c.name==='庚界')!.id)
})
test('WR-B18: a source setting type overrides the body vote; source world id is the candidate id',()=>{
 const list=build([e('戊界',[f('风俗')]),e('戊界',[f('风俗')])],[source('## 风俗\n上元灯会。\n')])
 assert.equal(list.find(c=>c.name==='风俗')!.settingType,'CULTURE');assert.equal(worldsOf(list)[0].id,wizardCandidateId('world','世界'))
})

import {entityResult,entityName} from '../helpers/novel-import-wizard-fixture'
type Fx=Awaited<ReturnType<typeof fixture>>
/** Body only, world target only: the wizard goes tree → detect-world. */
async function toWorldRoster(f:Fx){
 await f.act('choose',{mode:'files'});await f.act('wizard-next');await f.act('set-title',{title:'合成世界作品'});await f.act('choose-target');await f.act('wizard-next')
 await f.act('classify',{mode:'ai',consent:true});await f.settle();await f.act('select',{selected:['body'],targets:['world'],infer:true});await f.act('wizard-next',{consent:true});await f.settle()
 await f.act('wizard-next',{consent:true});return f.settle()
}
// An unnamed main world, named only through its settings 城制 and 山川; the body names 北城.
const unnamed=(over:(r:ImportAiRequest)=>import('../../desktop/shared/novel-import').ImportAiResult|undefined=()=>undefined)=>rosterAi({'roster:world':r=>over(r)??(()=>{const u=r.units.find(u=>u.text.includes('北城'));return u?{roster:[{name:'主世界',aliases:[],settings:[{settingType:'SOCIETY' as const,name:'城制'},{settingType:'GEOGRAPHY' as const,name:'山川'}],evidence:{unitId:u.id,quote:'北城'}}]}:{roster:[]}})()})
const withEntities=(f:Fx,seen:string[]=[])=>{const base=f.handler();f.setAi(async r=>{if(r.intent==='entity'){if(r.kind==='world')seen.push(entityName(r));return entityResult(r)}return base(r)});return seen}
test('WR-M02: a main world named 主世界 imports from its cited units',async()=>{
 const f=await fixture(filesF(),unnamed());const seen=withEntities(f)
 try{
  let v=await toWorldRoster(f);assert.equal(v.wizard!.step,'detect-world',v.wizard!.stepError)
  const main=v.wizard!.candidates.world!.find(c=>c.kind==='world')!;assert.equal(main.name,'主世界');assert.ok(main.evidenceUnitIds?.length,'cited units recorded')
  await f.act('wizard-next');v=await f.settle()
  assert.ok(seen.includes('主世界'),seen.join(','));const task=v.wizard!.tasks.find(t=>t.candidateId===main.id)!;assert.equal(task.state,'done',task.error)
 }finally{await f.dispose()}
})
test('WR-M03: unchecked main world settings stay unchecked after redetect',async()=>{
 const f=await fixture(filesF(),unnamed());withEntities(f)
 try{
  let v=await toWorldRoster(f);const off=v.wizard!.candidates.world!.find(c=>c.name==='山川')!
  await f.act('wizard-select-candidates',{kind:'world',ids:[off.id],selected:false})
  const j=await f.journal();delete j.coverage['roster:world'];await injectJournalEdit(f,x=>{delete x.coverage['roster:world']})
  await f.act('wizard-redetect');v=await f.settle()
  const again=v.wizard!.candidates.world!.find(c=>c.name==='山川')!;assert.equal(again.id,off.id);assert.equal(again.selected,false)
 }finally{await f.dispose()}
})
test('WR-M06: a non-retryable roster error ends the step at once',async()=>{
 let calls=0
 const f=await fixture(filesF(),unnamed(()=>{calls++;throw Error('模型接口请求失败（HTTP 400）')}));try{
  const v=await toWorldRoster(f)
  assert.equal(v.wizard!.stepState['detect-world'],'failed');assert.equal(calls,f.requests.filter(r=>r.intent==='roster'&&r.kind==='world').length)
 }finally{await f.dispose()}
})
test('WR-M06b: a local transport failure remains a global step failure',async()=>{
 const f=await fixture(filesF(),unnamed(()=>{throw Error('本地服务已断开')}));try{const v=await toWorldRoster(f);assert.equal(v.wizard!.stepState['detect-world'],'failed');assert.equal(v.wizard!.stepError,'导入处理失败，请核对来源、模型配置后重试')}finally{await f.dispose()}
})
test('WR-M07: a malformed world reply is re-sent; every unit ends covered and the step succeeds',async()=>{
 let first=true
 const f=await fixture(filesF(),unnamed(()=>{if(first){first=false;throw Error('模型返回结构不完整（roster.0.settings）')}return undefined}));try{
  const v=await toWorldRoster(f);assert.equal(v.wizard!.stepState['detect-world'],'waiting',v.wizard!.stepError)
  const covered=new Set((await f.journal()).coverage['roster:world']),sent=f.requests.filter(r=>r.intent==='roster'&&r.kind==='world')
  assert.ok(sent.length>=2,'re-sent');assert.ok(sent.every(r=>r.units.every(u=>covered.has(u.id))))
 }finally{await f.dispose()}
})

test('660 densely populated worlds remain a single vote and can be checkpointed',async()=>{
 for(const n of [51,64,128,129,140]){
  const settings=Array.from({length:n},()=>({name:'甲会',settingType:'FACTION' as const}))
  const world={name:'主世界',aliases:[],settings}
  const state=emptyWizardState();state.rosterStash={world:[world]}
  const validate=()=>validateImportWizardState({wizardVersion:1,wizard:state})
  if(n>128){
   await assert.rejects(run({roster:[{name:'乙界',settings:[]},world]}));assert.throws(validate)
  }else{
   const out=await run({roster:[world]})
   assert.equal(out.roster!.length,1);assert.equal(out.roster![0].settings!.length,n)
   assert.doesNotThrow(validate)
  }
 }
 assert.match(contract(importAiPrompt(request('roster','world'))),/每个设定只写.*settingType.*name.*不要凑数/)
})
test('660 malformed child settings cannot discard valid siblings, create foreign owners or bypass evidence',async()=>{
 const valid={name:'甲会',settingType:'FACTION'}
 const world={name:'主世界',aliases:[],settings:[valid,{...valid,settingType:'INVALID'},{...valid,worldId:'other'},{...valid,name:'没有原文'}]}
 const result=await run({roster:[world]})
 assert.deepEqual(result.roster,[{name:world.name,aliases:[],settings:[valid],evidence:{unitId:'u1',quote:'甲会'}}])
 assert.equal(result.rosterRepairs?.droppedInvalid,3)
 for(const wrong of [{...world,parent:5},{...world,extra:1},{...world,settings:world.settings.slice(1)}]){
  assert.deepEqual((await run({roster:[wrong]})).roster,[])
 }
})

test('660 a located sibling or parent does not authorize absent or cross-unit setting names',async()=>{
 const valid={name:'甲会',settingType:'FACTION'}
 const settings=[valid,{...valid,name:'原文之外'},{...valid,name:'城。乙界'}]
 const result=await run({roster:[{name:'乙界',aliases:[],settings}]})
 assert.deepEqual(result.roster![0].settings,[valid])
 assert.deepEqual(result.rosterRepairs,{droppedInvalid:0,droppedUnlocatable:2})
})

import {importBudgetProfile} from '../../desktop/core/novel-import-budget-policy'
const proofText='渡口镇的行船人每年都在北岸组织夜航会，灯火照亮河面。'
const evidence665={slot:0,name:'夜航会',unitId:'u1',quote:'每年都在北岸组织夜航会，灯火照亮河面'}
async function roster665(names:string[],matches:unknown[],options:{scheduled?:boolean,broken?:boolean,abort?:boolean,raw?:string}={}){
 const r=request('roster','world',[{...units[0],text:proofText,end:proofText.length},units[1]])
 if(options.scheduled!==false)r.executionBudget={version:2,...importBudgetProfile(model.contextWindow,2)}
 const controller=new AbortController()
 const prompts:string[]=[]
 const result=await runImportAi(r,controller.signal,{resolve:async()=>model,assert:async()=>{},generate:async(input,_m,signal,prompt)=>
  generateImportAiJson(input,{userId:'synthetic',resolvedModel:{} as ResolvedModel},signal,prompt,{generateText:async opts=>{
   prompts.push('prompt' in opts?opts.prompt:'')
   const roster=[{name:'主世界',aliases:[],settings:[...names.map(name=>({settingType:'SOCIETY',name})),...(options.broken?[{name:'错',settingType:'OTHER'}]:[])]}]
   if(options.abort&&prompts.length===2)controller.abort()
   return {text:prompts.length===1?JSON.stringify({roster}):options.raw??JSON.stringify({matches}),finishReason:'stop',cost:0,promptTokens:0,completionTokens:0}
  }})})
 return {result,calls:prompts.length,names:result.roster?.[0]?.settings?.map(x=>x.name)}
}
test('665 locate literal spelling before the unnamed parent and before discarding mixed siblings',async()=>{
 for(const broken of [false,true]){
  const {result,names,calls}=await roster665(['“夜航会”','渡 口 镇'],[],{broken})
  assert.deepEqual(names,['夜航会','渡口镇'])
  assert.equal(calls,1)
  assert.deepEqual(result.roster?.[0].evidence,{unitId:'u1',quote:'夜航会'})
  assert.equal(result.rosterRepairs?.droppedInvalid??0,Number(broken))
 }
})
test('665 one bounded original-packet check can rescue a missing child, never replace its siblings',async()=>{
 const input=['渡口镇','夜航会制度']
 const out=await roster665(input,[evidence665])
 assert.equal(out.calls,2)
 assert.deepEqual(out.names,['渡口镇','夜航会'])
 assert.equal(out.result.rosterRepairs,undefined)
 assert.deepEqual((await roster665(['夜航会制度'],[evidence665])).names,['夜航会'])
 for(const matches of [[],[evidence665,evidence665],[{...evidence665,slot:3}],[{...evidence665,worldId:'foreign'}],[{...evidence665,name:'北岸'}],[{...evidence665,unitId:'u2'}],[{...evidence665,quote:'夜航会'}],[{...evidence665,quote:'渡口镇的行船人每年都在北岸'}]]){
  const res=await roster665(input,matches)
  assert.deepEqual(res.names,['渡口镇']);assert.equal(res.calls,2);assert.equal(res.result.rosterRepairs?.droppedUnlocatable,1)
 }
 const bad=await roster665(input,[],{raw:'{"matches":[]'})
 assert.equal(bad.calls,2);assert.deepEqual(bad.names,['渡口镇'])
 assert.equal((await roster665(input,[evidence665],{scheduled:false})).calls,1)
 await assert.rejects(roster665(input,[evidence665],{abort:true}),{name:'AbortError'})
})

import {worldMentionPlan} from '../../desktop/service/novel-import-world-mentions'
test('665 recovery cannot borrow the literal evidence of another world or sibling',()=>{
 const row=(name:string,names:string[])=>({name,aliases:[],evidence:{unitId:'u1',quote:'夜航会'},settings:names.map(name=>({name,settingType:'SOCIETY' as const}))})
 for(const rows of [[row('夜航会',['夜航会制度'])],[row('夜航会',['“夜航会”'])],[row('甲界',['夜航会']),row('乙界',['**夜航会**'])],[row('甲界',['“夜航会”','夜航会'])],[row('甲界',['“夜航会”','《夜航会》'])],[row('甲界',['夜航会制度']),row('乙界',['渡口镇'])]]){
  const before=structuredClone(rows)
  worldMentionPlan(rows,[{...units[0],text:proofText}])?.apply([evidence665])
  assert.deepEqual(rows,before)
 }
})
test('665 no supplementary call for an impossible name, ambiguous layout or occupied spelling',async()=>{
 const collision=await roster665(['渡口镇','夜航会组织','夜航会制度'],[evidence665])
 assert.equal(collision.calls,1)
 assert.deepEqual(collision.names,['渡口镇'])
 assert.equal(collision.result.rosterRepairs?.droppedUnlocatable,2)
 for(const name of ['夜航船只','渡口镇制度','原文之外']){
  const out=await roster665(['渡口镇',name],[])
  assert.equal(out.calls,1,name)
  assert.deepEqual(out.names,['渡口镇'])
  assert.equal(out.result.rosterRepairs?.droppedUnlocatable,1)
 }
 const ambiguous={name:'主世界',aliases:[],evidence:{unitId:'u1',quote:'渡口镇'},settings:[{name:'“夜航会”',settingType:'SOCIETY' as const}]}
 assert.equal(worldMentionPlan([ambiguous],[{...units[0],text:proofText+'夜 航会也被提及。'}]),undefined)
 assert.equal(ambiguous.settings[0].name,'“夜航会”')
})

test('666 name recovery handles paired decoration, middle dots and an explicit category prefix only',async()=>{
 const scheduled=request('roster','world')
 scheduled.executionBudget={version:2,...importBudgetProfile(model.contextWindow,2)}
 assert.match(contract(importAiPrompt(scheduled)),/每个设定只写两个字段.*"settingType".*"name":"原文名称"/u)
 assert.doesNotMatch(importAiPrompt(scheduled),/snippet/u)
 const corrected=await roster665(['【夜航会】','渡口镇'],[])
 assert.deepEqual(corrected.names,['夜航会','渡口镇'])
 assert.equal(corrected.calls,1)
 const fix=await roster665(['渡口镇','社会制度：夜航会'],[evidence665])
 assert.deepEqual(fix.names,['渡口镇','夜航会'])
 assert.equal(fix.calls,2)
 for(const label of ['制度：夜航会组织','地图：夜航会','西部夜航会','社会制度：北岸','夜航组织','夜·航制度','【夜航会》']){
  const out=await roster665(['渡口镇',label],[evidence665])
  assert.equal(out.calls,1,label)
  assert.equal(out.result.rosterRepairs?.droppedUnlocatable,1,label)
 }
 const row=(name:string)=>({name:'主世界',aliases:[],evidence:{unitId:'u1',quote:'渡口镇'},settings:[{name,settingType:'SOCIETY' as const}]})
 for(const [source,expected]of [['渡口镇德•里克协会','德•里克协会'],['德•里克协会和德・里克协会','德·里克协会']]){
  const x=row('德·里克协会')
  worldMentionPlan([x],[{...units[0],text:source}])
  assert.equal(x.settings[0].name,expected)
 }
 const collision=await roster665(['渡口镇','社会制度：夜航会','夜航会制度'],[evidence665])
 assert.equal(collision.calls,1);assert.deepEqual(collision.names,['渡口镇'])
 assert.equal(worldMentionPlan([row('𠮷田制度')],[{...units[0],text:'渡口镇这里也有𠮷田。'}]),undefined)
})
test('666 a third roster field is invalid and cannot prove a missing name',async()=>{
 const r=request('roster','world',[{...units[0],text:proofText,end:proofText.length}])
 r.executionBudget={version:2,...importBudgetProfile(model.contextWindow,2)}
 const run=async (scheduled:boolean,fields:Record<string,unknown>)=>{
  const obj={roster:[{name:'主世界',aliases:[],settings:[{settingType:'MAP',name:'渡口镇'},{settingType:'SOCIETY',name:'夜航会',...fields}]}]}
  return runImportAi(scheduled?r:{...r,executionBudget:undefined},new AbortController().signal,{resolve:async()=>model,assert:async()=>{},generate:async(input,_m,signal,prompt)=>
   generateImportAiJson(input,{userId:'synthetic',resolvedModel:{} as ResolvedModel},signal,prompt,{generateText:async()=>({text:JSON.stringify(obj),finishReason:'stop',cost:0,promptTokens:0,completionTokens:0})})})
 }
 for(const snippet of ['每年都在北岸组织夜航会','伪造提示不写入记录']){
  const result=await run(true,{snippet})
  assert.deepEqual(result.roster![0].settings!.map(c=>c.name),['渡口镇'])
  assert.equal(result.rosterRepairs?.droppedInvalid,1)
  assert.ok(!JSON.stringify(result).includes('snippet')&&!JSON.stringify(result).includes(snippet))
 }
 for(const input of [{snippet:[]},{snippet:'甲'.repeat(141)},{snippet:'引文',outside:'x'},{name:'孤城',snippet:'引文中出现孤城'}])
  assert.deepEqual((await run(true,input)).roster![0].settings!.map(c=>c.name),['渡口镇'])
 assert.deepEqual((await run(false,{snippet:proofText})).roster![0].settings!.map(c=>c.name),['渡口镇'])
})
test('666 literal alphanumeric labels require both a matching wrapper and an intact code',()=>{
 const copy=(name:string,source:string)=>{
  const child={settingType:'CONCEPT' as const,name}
  const x={name:'主世界',aliases:[],evidence:{unitId:'u1',quote:'起点'},settings:[child]}
  assert.equal(worldMentionPlan([x],[{...units[0],text:'起点位于'+source+'之外。'}]),undefined)
  return child.name
 }
 for(const name of ['北港02','A-01','K9','西岸 A1']){
  assert.equal(copy('【'+name+'】',name),name)
  assert.equal(copy('“'+name+'》',name),'“'+name+'》')
 }
 for(const raw of ['XA1','A10','Ａ１','a1','A01','A-1','A1-2','A1·B2','B2・A1','B2•A1'])assert.equal(copy('“A1”',raw),'“A1”')
 for(const name of ['123','A'])assert.equal(copy('“'+name+'”',name),'“'+name+'”')
})
