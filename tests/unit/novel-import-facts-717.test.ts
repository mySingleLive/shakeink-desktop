import {test} from 'node:test'
import assert from 'node:assert/strict'
import {importAiPrompt,serializeImportAiPayload} from '../../desktop/core/novel-import-ai-payload'
import {importBudgetProfile} from '../../desktop/core/novel-import-budget-policy'
import {generateImportAiJson} from '../../desktop/service/novel-import-ai'
import type {ImportAiRequest} from '../../desktop/shared/novel-import'
import type {ResolvedModel} from '../../src/lib/ai/provider'
import {model} from '../helpers/novel-import-wizard-fixture'

const budget={version:2 as const,...importBudgetProfile(model.contextWindow,2)}
function job(kind:'character'|'item'|'world'|'scene'|'worldline'|'narrative'):ImportAiRequest{
 const line=kind==='worldline'||kind==='narrative'
 return {operationId:'synthetic',workingRevision:1,phase:'analyze',semanticVersion:1,models:{text:model},executionBudget:budget,kind,selectedTargets:[kind],
  ...(line?{executionLane:'wizard-lines-v1' as const}:{intent:'roster' as const}),
  ...(kind==='scene'?{sceneIdentity:{version:1 as const,mode:'roster' as const}}:{}),
  units:[{id:'u',fileId:'s',kind:'body',start:0,end:8,text:'晨光下桥旁有只青'},{id:'v',fileId:'s',kind:'body',start:18,end:26,text:'雀鸟在河边衔着花'}],
  artifacts:[],chapters:[{id:'a',title:'归途',start:0,end:26}]}
}
test('717 六类提取都以文学事实为目标，指令在原文之外，旧版协议保持原样',()=>{
 for(const kind of ['character','item','scene','world','worldline','narrative'] as const){
  const req=job(kind),prompt=importAiPrompt(req)
  assert.ok(prompt.indexOf('<literary-facts>')>=0&&prompt.indexOf('</literary-facts>')<prompt.indexOf('<novel-import-data>'),kind)
  if(kind==='worldline')assert.match(prompt,/时间词.*字段/u)
  for(const u of req.units)assert.ok(prompt.includes(u.text))
  assert.doesNotMatch(importAiPrompt({...req,executionBudget:undefined}),/literary-facts/u)
 }
})
test('717 目录不跨空隙猜测实体，保留同名、关系、上下级和原有事实',()=>{
 const req=job('character')
 req.entities=[{id:'a',kind:'character',name:'青雀'},{id:'b',kind:'character',name:'故友'},{id:'c',kind:'character',name:'故友'},{id:'d',name:'古桥',kind:'scene',parentId:'e'},{id:'e',name:'河谷',kind:'scene'}]
 req.artifacts=[{id:'obj',kind:'item',name:'花',origin:'source',text:'举手',facts:{relationships:'[{"character":"故友"}]',sceneId:'d'},sourceUnitIds:[],evidence:[]}]
 const ids=()=>JSON.parse(serializeImportAiPayload(req)).entities.map((e:{id:string})=>e.id)
 assert.deepEqual(ids(),['b','c','d','e'])
 req.units[1].start=8;req.units[1].end=16
 assert.deepEqual(ids(),['a','b','c','d','e'])
})
test('717 明确过滤不做格式纠错，普通长度截断仍可纠错，绝不回显原文',async()=>{
 for(const kind of ['character','item','world','scene'] as const)for(const reason of ['content-filter','length'] as const){
  const r=job(kind)
  let calls=0
  await assert.rejects(generateImportAiJson(r,{userId:'synthetic',resolvedModel:{model:{},modelRecord:{}} as ResolvedModel},new AbortController().signal,importAiPrompt(r),{
   generateText:async()=>{calls++;return {text:'不能回显',finishReason:reason,cost:0,promptTokens:0,completionTokens:0}}
  }),e=>e instanceof Error&&!e.message.includes('不能回显')&&(reason==='length'?/未完整结束/.test(e.message):/内容过滤/.test(e.message)))
  assert.equal(calls,reason==='length'&&kind!=='scene'?2:1,kind)
 }
})

import {fixture,filesF,rosterAi,toTree,source,bodyF} from '../helpers/novel-import-wizard-fixture'
import {LINE_CONTENT_FILTERED,IMPORT_ATTEMPTS} from '../../desktop/shared/novel-import-wizard'
test('717 清单过滤保留整批范围与上限，未确认范围不进入覆盖，其他批次仍然提交',async()=>{
 const scopes=new Map<string,number>()
 let held:string[]=[]
 const files=filesF()
 files[0]=source(bodyF().replaceAll('之夜。','之夜。'+('沿岸有小舟。'.repeat(280)+'\n\n').repeat(5)),'正文.txt','f-body')
 const f=await fixture(files,rosterAi({'roster:character':r=>{
  const ids=r.units.map(u=>u.id)
  if(!held.length)held=ids
  if(!ids.some(id=>held.includes(id)))return undefined
  const key=ids.join(',')
  scopes.set(key,(scopes.get(key)??0)+1)
  throw Error(scopes.get(key)===1?LINE_CONTENT_FILTERED:'模型返回结构不完整')
 }}))
 try{
  await toTree(f);await f.act('wizard-next',{consent:true});const v=await f.settle(),j=await f.journal()
  assert.ok(held.length>1)
  assert.deepEqual([...scopes],[[held.join(','),IMPORT_ATTEMPTS]])
  assert.ok(v.wizard!.rosterIncomplete)
  assert.ok(!(j.coverage['roster:character']??[]).some((id:string)=>held.includes(id)))
 }finally{await f.dispose()}
})

test('717 事件提取按章选取推断细纲，保留全局、原始、同章、跨章、锁定和引证资料',()=>{
 const req=job('worldline')
 req.chapters!.push({id:'b',title:'相会',start:26,end:44})
 const card={kind:'outline' as const,origin:'inferred' as const,name:'细纲',text:'仅供核对',sourceUnitIds:[],evidence:[],facts:{chapterIndex:'1'}}
 req.artifacts=[{...card,id:'remote'},{...card,id:'current',facts:{chapterIndex:'0'}},{...card,id:'whole',facts:{}},
  {...card,id:'locked'},{...card,id:'source',origin:'source'},{...card,id:'cited',sourceUnitIds:['u'],evidence:[{unitId:'u',quote:req.units[0].text}]}]
 req.semanticLocks=[{artifactId:'locked',field:'text',value:card.text}]
 const snapshot=structuredClone(req),payload=()=>JSON.parse(serializeImportAiPayload(req))
 assert.deepEqual(payload().artifacts,req.artifacts.slice(1))
 assert.deepEqual(req,snapshot)
 req.units[1].text+='。';req.units[1].end++
 assert.deepEqual(payload().artifacts,req.artifacts)
 req.units=snapshot.units;req.executionBudget=undefined
 assert.deepEqual(payload().artifacts,req.artifacts)
})

test('717 同一原则覆盖其他设定和细纲，补查、审校、分类、排序沿用独立契约',()=>{
 const r=job('narrative')
 for(const kind of ['theme','style','trope','goldenFinger','foreshadow'] as const){
  assert.match(importAiPrompt({...r,kind,executionLane:'wizard-settings-v1'}),/<literary-facts>/u)
 }
 assert.match(importAiPrompt({...r,kind:'outline'}),/<literary-facts>/u)
 for(const other of [{...r,instruction:'本批目标章：[]'},{...r,phase:'classify' as const},{...r,phase:'review' as const},
   {...job('worldline'),intent:'timeline' as const,instruction:'资料'}]){
  assert.doesNotMatch(importAiPrompt(other),/<literary-facts>/u)
 }
})

test('717 事件提取只保留一份等价世界目录，非本章主题不能充当事实，锁、来源及角色关系完整保留',()=>{
 const r=job('worldline')
 const entry={name:'水乡',id:'s',kind:'world' as const,origin:'inferred' as const,text:'整理后的介绍',evidence:[],sourceUnitIds:[],facts:{parentId:'p'}}
 const theme={...entry,id:'t',name:'其他章节的主题',kind:'theme' as const,text:'后文的推测',facts:{}}
 r.artifacts=[entry,theme,{...theme,id:'q',name:'晨光'},{...theme,id:'l'},{...theme,id:'b',origin:'source'},
  {...entry,id:'r',facts:{relationships:'[{"characterId":"z"}]'}}]
 r.entities=[{id:'s',name:'水乡',kind:'world',parentId:'p'},{id:'p',kind:'world',name:'江南'},{id:'z',kind:'character',name:'陶然'}]
 r.semanticLocks=[{artifactId:'l',field:'text',value:theme.text}]
 const raw=structuredClone(r)
 const payload=JSON.parse(serializeImportAiPayload(r))
 assert.deepEqual(payload.entities,r.entities)
 assert.deepEqual(payload.artifacts.map((a:{id:string})=>a.id),['q','l','b','r'])
 assert.deepEqual(payload.artifacts[3].facts,r.artifacts[5].facts)
 assert.deepEqual(r,raw)
})
