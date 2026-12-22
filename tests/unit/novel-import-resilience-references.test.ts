import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {importHash} from '../../desktop/core/novel-import'
import {emptyWizardState} from '../../desktop/core/novel-import-wizard-state'
import {importNativeMappings} from '../../desktop/core/novel-import-semantic-state'
import {reconcileWizardReferences,wizardArtifactMarkdown} from '../../desktop/core/novel-import-wizard-references'
import {wizardStructureChecks} from '../../desktop/core/novel-import-wizard-checks'
import type {ImportArtifact,ImportSession} from '../../desktop/shared/novel-import'

function session(...artifacts:ImportArtifact[]) {
 const s=JSON.parse(readFileSync('tests/fixtures/novel-import-wizard/legacy-hash.json','utf8')).session as ImportSession
 s.wizardVersion=1
 s.wizard=emptyWizardState()
 s.artifacts=artifacts
 return s
}
const entry=(kind:ImportArtifact['kind'],id:string,facts:Record<string,string>,origin:ImportArtifact['origin']='inferred'):ImportArtifact=>({
 id,name:id,kind,facts,origin,schema:2,text:'合成描述',evidence:[{unitId:'u',quote:'合成引文'}],sourceUnitIds:['u'],
})
const place=(id:string,fields:Record<string,string>={},origin:ImportArtifact['origin']='inferred')=>entry('scene',id,{entityType:'PLACE',...fields},origin)
const link={target:'甲',description:'往日相识',characterId:'p'}
test('650-06 163 已完成与 240 已跳过，无失败任务，跨阶段和级联失效引用只移除关联',()=>{
 const raw=place('p',{parentId:'absent'},'source')
 const child=place('child',{parentId:'p',sceneId:'p',characterId:'child',itemId:'item'})
 const actor=entry('character','actor',{roleType:'SUPPORTING',relationships:JSON.stringify([link])})
 const extra=Array.from({length:161},(_,i)=>place('scene-'+i))
 const s=session(raw,child,...extra,actor,entry('item','item',{})),w=s.wizard!
 w.tasks=[raw,child,...extra].map(a=>({kind:'entity',candidateId:a.id,id:'task-'+a.id,state:'done',attempts:1}))
 for(let i=0;i<240;i++)w.tasks.push({kind:'entity',candidateId:'x'+i,id:'skip-'+i,state:'skipped',attempts:1})
 const original=structuredClone(s.artifacts)
 assert.throws(()=>importNativeMappings(s.artifacts),/引用类型/)
 reconcileWizardReferences(s)
 assert.deepEqual(w.tasks.reduce<Record<string,number>>((n,t)=>({...n,[t.state]:(n[t.state]??0)+1}),{}),{done:163,skipped:240})
 const a=s.artifacts[1]
 assert.deepEqual(s.artifacts[0],original[0])
 assert.deepEqual(a,{...original[1],facts:{entityType:'PLACE',itemId:'item'}})
 assert.deepEqual(JSON.parse(s.artifacts.at(-2)!.facts.relationships),[{target:'甲',description:'往日相识'}])
 assert.equal(w.tasks[1].resultSha256,importHash(a))
 assert.ok(w.dropped.some(d=>d.kind==='relationship')&&w.dropped.some(d=>d.kind==='parent'))
 assert.ok(!importNativeMappings(s).projectable.has('p'))
 const once=structuredClone(s);reconcileWizardReferences(s);assert.deepEqual(s,once)
})
test('650-06 required world owner cannot be guessed, cross-world MAP edges and cyclic parents cannot be written',()=>{
 const setting=(id:string,worldId:string,parentId:string)=>entry('world',id,{entityType:'SETTING',worldId,settingType:'MAP',content:'{"text":"内容"}',parentId})
 const s=session(entry('world','w',{entityType:'WORLD'}),entry('world','other',{entityType:'WORLD'}),
  setting('orphan','absent','bad'),setting('cross','w','map'),setting('map','other','orphan'),place('a',{parentId:'b'}),place('b',{parentId:'a'}))
 const w=s.wizard!
 w.tasks=[{kind:'entity',id:'ownerless',candidateId:'orphan',state:'done',attempts:1}]
 reconcileWizardReferences(s)
 assert.equal(w.tasks[0].state,'skipped')
 assert.ok(w.dropped.some(d=>d.label==='orphan'&&d.reason.includes('归属')))
 assert.ok(w.dropped.some(d=>d.reason.includes('循环')))
 assert.equal(s.artifacts.filter(a=>a.facts.parentId).length,0)
 assert.deepEqual(importNativeMappings(s).projectableIds,['w','other','cross','map','a','b'])
})
test('650-06 removing an orphan setting clears both conflict sides and only their own decisions',()=>{
 const s=session(entry('world','orphan',{entityType:'SETTING',worldId:'absent',settingType:'MAP',content:'{"text":"内容"}'}),place('a'),place('b'))
 const conflict=(id:string,left:string,right:string):ImportSession['conflicts'][number]=>({
  id,type:'body-body',kind:'world',entity:'设定',field:'text',hash:importHash(id),evidence:[],status:'resolved',
  source:{artifactId:left,value:'旧值',text:'旧值'},candidate:{artifactId:right,value:'新值',text:'新值'},
 })
 s.conflicts=[conflict('left','orphan','a'),conflict('right','b','orphan'),conflict('keep','a','b')]
 s.decisions=s.conflicts.map(c=>({conflictId:c.id,hash:c.hash,choice:'source'}))
 s.wizard!.deferredConflicts=s.conflicts.map(c=>c.id)
 const keep=[s.conflicts[2]],decisions=[s.decisions[2]]
 reconcileWizardReferences(s)
 assert.deepEqual(s.conflicts,keep)
 assert.deepEqual(s.decisions,decisions)
 assert.deepEqual(s.wizard!.deferredConflicts,['keep'])
})
test('650-06 duplicate IDs, author locks and out-of-scope evidence stay hard failures',()=>{
 const a=place('s',{sceneId:'missing'}),s=session(a,place('s')),before=structuredClone(s)
 assert.throws(()=>reconcileWizardReferences(s),/重复|不唯一/);assert.deepEqual(s,before)
 s.artifacts=[a]
 s.semanticState={locks:[{artifactId:'s',field:'sceneId',value:'missing'}]} as ImportSession['semanticState']
 assert.throws(()=>reconcileWizardReferences(s),/锁定/)
 assert.equal(s.artifacts[0].facts.sceneId,'missing')
 delete s.semanticState
 reconcileWizardReferences(s)
 assert.equal(wizardStructureChecks(s).find(c=>c.key==='scope')?.ok,false)
})
test('650-06 invalid lines do not alter evidence, unprojectable sources remain readable',()=>{
 const event=entry('worldline','ev',{lineId:'l',lineName:'主线',timeKind:'unknown',people:'["unknown","actor"]',reliability:'客观事实'})
 const narrative=entry('narrative','n',{chapterIndex:'0',order:'0',narrator:'unknown',refs:'[{"eventId":"ev","character":"unknown","reliability":"客观事实"},{"eventId":"bad","reliability":"客观事实"}]',reliability:'客观事实'})
 const source=entry('world','doc',{entityType:'SETTING',settingType:'CONCEPT',worldId:'absent'},'source')
 const s=session(event,narrative,source,entry('character','actor',{roleType:'PROTAGONIST'}))
 reconcileWizardReferences(s)
 assert.deepEqual(JSON.parse(s.artifacts[0].facts.people),['actor'])
 assert.deepEqual(s.artifacts[1].evidence,narrative.evidence)
 assert.deepEqual(JSON.parse(s.artifacts[1].facts.refs),[{eventId:'ev',reliability:'客观事实'}])
 assert.equal(s.artifacts[1].facts.narrator,undefined)
 assert.equal(wizardStructureChecks(s).find(c=>c.key==='worlds')?.ok,true)
 assert.equal(s.artifacts[2].text,source.text)
})
test('650-09 native world content retains embedded Markdown and structured setting shape',()=>{
 const text='## 阶段\n\n**准备** 与 *完成*\n\n| 一 | 二 |\n|---|---|\n| 甲 | 乙 |\n\n```mermaid\nflowchart LR\n  A --> B\n```'
 const world=entry('world','w',{entityType:'WORLD'})
 const setting=(settingType:string,content:unknown)=>entry('world',settingType,{entityType:'SETTING',worldId:'w',settingType,content:JSON.stringify(content)})
 const map=setting('MAP',{text}),concept=setting('CONCEPT',{concepts:[{term:'术语',explanation:text}]}),faction=setting('FACTION',{factions:[{name:'分支',description:text,relations:'独立'}]})
 const levels=setting('LEVEL_SYSTEM',{scope:'GENERAL',form:'SINGLE',levels:[],pathways:[],description:text,rules:'规则'})
 for(const a of [map,concept,faction,levels]) {
  const before=structuredClone(a)
  assert.ok(wizardArtifactMarkdown(a).includes(text))
  assert.ok(importNativeMappings([world,a]).projectable.has(a.id))
  assert.deepEqual(a,before)
 }
 assert.equal(wizardArtifactMarkdown(map),text)
 assert.equal(wizardArtifactMarkdown(place('p')),'合成描述')
})

test('693 final review normalizes revised labels before task hashes, leaving frozen publication plans unchanged',()=>{
 const links=['看顾','照管','受委托'].map(relation=>({target:'乙',characterId:'乙',description:relation,relation}))
 const a=entry('character','甲',{roleType:'SUPPORTING',relationships:JSON.stringify(links)})
 const b=entry('character','乙',{roleType:'SUPPORTING'})
 const s=session(a,b),w=s.wizard!
 delete s.publication
 w.step='verify';w.stepState['import-char']='done'
 w.tasks=[a,b].map(card=>({kind:'entity',candidateId:card.id,id:'task-'+card.id,state:'done',attempts:1}))
 const frozen=structuredClone(s)
 frozen.publication={requestId:frozen.id}
 const before=structuredClone(frozen)
 reconcileWizardReferences(frozen)
 assert.deepEqual(frozen,before)
 reconcileWizardReferences(s)
 assert.deepEqual(s.artifacts.map(card=>JSON.parse(card.facts.relationships).map((r:{relation:string})=>r.relation)),[['照顾'],['委托']])
 assert.deepEqual(w.tasks.map(t=>t.resultSha256),s.artifacts.map(a=>importHash(a)))
 const once=structuredClone(s);reconcileWizardReferences(s);assert.deepEqual(s,once)
})
