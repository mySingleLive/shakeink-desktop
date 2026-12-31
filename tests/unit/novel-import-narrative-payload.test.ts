import assert from 'node:assert/strict'
import {test} from 'node:test'
import {importAiPrompt,serializeImportAiPayload,type ImportPayloadRequest} from '../../desktop/core/novel-import-ai-payload'
import {importBudgetProfile} from '../../desktop/core/novel-import-budget-policy'
import type {ImportArtifact} from '../../desktop/shared/novel-import'

function narrative():ImportPayloadRequest{
 const text='小桥边，红叶回忆渡口相逢。'
 const card=(id:string,kind:ImportArtifact['kind'],facts:Record<string,string>):ImportArtifact=>({
  id,name:id,kind,origin:'inferred',text:'简介'+id,evidence:[],sourceUnitIds:[],facts
 })
 const artifacts=[
  card('客人','character',{aliases:'["红叶"]',roleType:'PROTAGONIST',backstory:'锁定的往事',appearance:'衣着。'.repeat(500),
   relationships:'[{"characterId":"同伴","target":"老友","relation":"故交"}]',reliability:'角色有限事实',attribution:'自述',temporalScope:'渡河前'}),
  card('渡口','scene',{parentId:'古城',entityType:'PLACE'}),
  card('渡河','worldline',{people:'["客人","船夫"]',parentId:'故地重游',timeKind:'unknown',reliability:'客观事实'}),
  ...Array.from({length:12},(_,i)=>card('旅人'+i,'character',{backstory:'旧事。'.repeat(1000),age:'二十'})),
 ]
 return {semanticVersion:1,phase:'analyze',executionLane:'wizard-lines-v1',kind:'narrative',executionBudget:{version:2,...importBudgetProfile(131072,2)},
  units:[{id:'u',fileId:'f',kind:'body',start:108,end:108+text.length,text}],artifacts,
  entities:[...artifacts.map(({id,kind,name})=>({id,kind,name})),{id:'古城',name:'古城',kind:'scene'},{id:'故地重游',name:'归途',kind:'worldline'},
   {id:'同伴',name:'老友',kind:'character'},{id:'船夫',name:'阿九',kind:'character'},
   {id:'记忆',name:'过去',kind:'worldline',unitIds:['u'],parentId:'远游'},{id:'远游',name:'远游',kind:'worldline'},
   {id:'无关',name:'无关',kind:'item'}],
  chapters:[{id:'c0',title:'上',start:0,end:108},{id:'c1',title:'下',start:108,end:108+text.length}],
  semanticLocks:[{artifactId:'客人',field:'backstory',value:'锁定的往事'}],selectedTargets:['narrative']}
}

test('713 叙事线缩减重复背景，保留原文、章号、完整事件、人物关联、归属、知识和锁定值',()=>{
 const r=narrative(),before=structuredClone(r)
 const full=serializeImportAiPayload({...r,executionBudget:undefined}),packet=serializeImportAiPayload(r)
 const {artifacts:old,...rest}=JSON.parse(full),{artifacts,...other}=JSON.parse(packet)
 assert.ok(packet.length<full.length/2)
 assert.deepEqual(other,rest)
 assert.deepEqual(other.units,r.units)
 assert.equal(other.chapters[0].index,1)
 const ids=other.entities.map((e:{id:string})=>e.id)
 for(const id of ['古城','渡河','故地重游','船夫','同伴','记忆','远游'])assert.ok(ids.includes(id))
 assert.ok(!ids.includes('无关'))
 assert.deepEqual(artifacts[2],old[2])
 const {appearance,...kept}=old[0].facts
 assert.ok(appearance)
 assert.deepEqual(artifacts[0].facts,kept)
 assert.deepEqual(artifacts.map((a:ImportArtifact)=>a.id),r.artifacts.map(a=>a.id))
 assert.deepEqual(r,before)
})

test('713 叙事线补查、短背景、普通通道、其他阶段均保留原始资料',()=>{
 const r=narrative()
 for(const request of [{...r,instruction:'本批目标章：[{"index":1}]'},{...r,executionLane:undefined},{...r,executionBudget:undefined},
  {...r,artifacts:r.artifacts.slice(0,2)},{...r,phase:'review' as const},{...r,kind:'worldline' as const}]){
  assert.deepEqual(JSON.parse(serializeImportAiPayload(request)).artifacts,request.artifacts)
 }
})

test('717 仅压缩叙事背景中的空占位和同名简介，真实引文、归属、锁及各事件的时序因果原样保留',()=>{
 const r=narrative()
 const [character,scene,event]=r.artifacts
 character.evidence=[{unitId:'u',quote:'红叶回忆渡口相逢'}]
 character.sourceUnitIds=['u']
 scene.text=scene.name
 event.facts={...event.facts,time:'三年前',cause:'初次相遇',effect:'结伴出发',attribution:'自述'}
 const locked=r.artifacts[3]
 locked.text=locked.name
 r.semanticLocks!.push({artifactId:locked.id,field:'text',value:locked.text})
 r.artifacts[4].text=''
 r.artifacts.push({...event,id:'再渡',facts:{...event.facts,time:'翌日'}},
  {...scene,id:'原始资料',origin:'source'},{...scene,id:'已确认',origin:'confirmed'})
 const before=structuredClone(r)
 const packet=JSON.parse(serializeImportAiPayload(r))
 const {appearance,...facts}=character.facts
 assert.ok(appearance)
 assert.deepEqual(packet.artifacts[0],{...character,facts})
 assert.deepEqual(packet.artifacts[1],{id:scene.id,name:scene.name,kind:scene.kind,origin:scene.origin,facts:scene.facts})
 assert.equal(packet.artifacts[3].text,locked.text)
 assert.equal('text' in packet.artifacts[4],false)
 assert.deepEqual(packet.artifacts[2],event)
 assert.deepEqual(packet.artifacts.slice(-3),r.artifacts.slice(-3))
 assert.deepEqual(packet.semanticLocks,r.semanticLocks)
 assert.deepEqual(packet.units,r.units)
 assert.deepEqual(r,before)
})

test('717 叙事提取限定为中性事实和本章引文，补查及普通通道的提示保持原契约',()=>{
 const r=narrative()
 const prompt=importAiPrompt(r)
 assert.match(prompt,/中性.{0,8}讲述/u)
 for(const term of ['因果','可靠性','逐字引用连续原文','每一章都须至少返回一个叙事点','对应eventId'])assert.ok(prompt.includes(term),term)
 for(const excluded of [{...r,instruction:'本批目标章：[{"index":1}]'},{...r,executionLane:undefined},{...r,executionBudget:undefined}]){
  assert.doesNotMatch(importAiPrompt(excluded),/中性.{0,8}讲述/u)
 }
})
