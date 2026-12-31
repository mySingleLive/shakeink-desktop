import assert from 'node:assert/strict'
import {test} from 'node:test'
import type {JSONSchema7} from '@ai-sdk/provider'
import {serializeImportAiPayload} from '../../desktop/core/novel-import-ai-payload'
import {importBudgetProfile} from '../../desktop/core/novel-import-budget-policy'
import {generateImportAiJson,runImportAi} from '../../desktop/service/novel-import-ai'
import type {ImportAiRequest} from '../../desktop/shared/novel-import'
import type {ResolvedModel} from '../../src/lib/ai/provider'
import {model} from '../helpers/novel-import-wizard-fixture'

const hosted={...model,provider:'deepseek',protocol:'openai',endpoint:'https://api.deepseek.com',modelId:'deepseek-flash'}
const line='小棠在石碑下找到了蓝色纸鹤。',next='许白让小棠把纸鹤交给巡夜人。'
const primary={id:'character-A',name:'小棠',kind:'character' as const}
const other={id:'character-B',name:'许白',kind:'character' as const}
const hidden={id:'absent-C',name:'远行客',kind:'character' as const,unitIds:['other-unit']}
const item={id:'item-X',name:'纸鹤',kind:'item' as const}
function packet(entities:ImportAiRequest['entities']=[primary,other,hidden,item]):ImportAiRequest{
 return {operationId:'synthetic',models:{text:hosted},phase:'analyze',kind:'worldline',semanticVersion:1,workingRevision:2,
  executionBudget:{version:2,...importBudgetProfile(hosted.contextWindow,2)},executionLane:'wizard-lines-v1',selectedTargets:['worldline'],
  units:[{id:'source-A',kind:'body',fileId:'test',text:line,start:0,end:line.length},
   {id:'source-B',kind:'body',fileId:'test',text:next,start:line.length,end:line.length+next.length}],
  chapters:[{id:'chapter-X',title:'青石路',start:0,end:line.length+next.length}],entities,artifacts:[],semanticLocks:[]}
}
function wire(r:ImportAiRequest){
 const data=JSON.parse(serializeImportAiPayload(r)) as {actors:[string,string][];units:{passages:[number,number,string][]}[]}
 return {actors:data.actors,refs:data.units.flatMap(u=>u.passages.map(([ref])=>ref))}
}
const entry=(r:ImportAiRequest,people:string[]=[])=>({name:'寻获纸鹤',text:line,people,reliability:'客观事实',evidence:[wire(r).refs[0]]})
async function send(r:ImportAiRequest,events:unknown[]){
 let schema:JSONSchema7|undefined
 const result=await runImportAi(r,new AbortController().signal,{
  resolve:async()=>r.models.text,assert:async()=>{},generate:async(input,_model,signal,prompt)=>
   generateImportAiJson(input,{userId:'test',resolvedModel:{model:{},modelRecord:{},providerOptions:{}} as unknown as ResolvedModel},signal,prompt,{
    generateText:async options=>{
     schema=options.jsonOutputSchema
     return {text:JSON.stringify({events}),finishReason:'stop',cost:0,promptTokens:0,completionTokens:0}
    }
   })
 })
 return {schema,result}
}
function fields(schema:JSONSchema7|undefined){
 assert.ok(schema,'受控的原生请求应携带世界事件约束')
 const events=schema.properties?.events as JSONSchema7
 const row=events.items as JSONSchema7
 return {people:row.properties!.people as JSONSchema7,evidence:row.properties!.evidence as JSONSchema7}
}
test('714 世界线生成约束只含当批角色键和整数原文编号，系统结构不带原文、名称或用户标识',async()=>{
 const r=packet(),{actors,refs}=wire(r)
 const {schema}=await send(r,[entry(r)])
 const {people,evidence}=fields(schema)
 assert.deepEqual(actors.map(([,name])=>name),[primary.name,other.name])
 const keys=actors.map(([key])=>key)
 assert.ok(keys.every(key=>key.startsWith('@c')))
 assert.equal(new Set(keys).size,2)
 assert.deepEqual((people.items as JSONSchema7).enum,keys)
 assert.equal((evidence.items as JSONSchema7).type,'integer')
 assert.deepEqual((evidence.items as JSONSchema7).enum,refs)
 const serialized=JSON.stringify(schema)
 for(const value of [line,next,'蓝色纸鹤','青石路','source-A','source-B',...r.entities!.flatMap(e=>[e.name,e.id])])
  assert.equal(serialized.includes(value),false,value)
 const empty=packet([item,hidden])
 assert.deepEqual(wire(empty).actors,[])
 assert.equal(fields((await send(empty,[entry(empty)])).schema).people.maxItems,0)
})
test('714 代理端点、未知模型和不匹配的提供商不启用受控世界事件 schema',async()=>{
 for(const override of [{endpoint:'https://proxy.invalid/'},{modelId:'unlisted'},{provider:'custom'}]){
  const r=packet()
  r.models.text={...hosted,...override}
  assert.equal((await send(r,[entry(r)])).schema,undefined)
 }
})
test('714 仅本批角色可依键引用，拒绝错键、隐藏角色和跨类别引用',async()=>{
 const r=packet(),{actors}=wire(r)
 const key=actors[0][0]
 assert.match(key,/^@c/u)
 const {result}=await send(r,[entry(r,[key])])
 assert.equal(result.artifacts![0].facts.people,JSON.stringify([primary.id]))
 const withHidden=packet([primary,other,{...hidden,unitIds:['source-B']},item])
 const hiddenKey=wire(withHidden).actors.find(([,name])=>name===hidden.name)![0]
 assert.ok(!actors.some(([k])=>k===hiddenKey))
 for(const ref of [key+'-unknown',hiddenKey,hidden.id,item.id,item.name])
  await assert.rejects(send(r,[entry(r,[key,ref])]))
 const edited=packet()
 edited.units[0].text=line.replace('蓝色','绿色')
 assert.notEqual(wire(edited).actors[0][0],key)
 await assert.rejects(send(edited,[entry(edited,[key])]))
 const collision=packet([primary,other,{...item,id:key}])
 await assert.rejects(send(collision,[entry(collision,[key])]))
})
test('714 同名角色有独立短键，禁止将同名字符串绑定到任意一人',async()=>{
 const r=packet([primary,{...other,name:primary.name}]),{actors}=wire(r)
 assert.equal(actors.length,2)
 assert.notEqual(actors[0][0],actors[1][0])
 const {result}=await send(r,actors.map(([key],i)=>({...entry(r,[key]),name:'事件'+i})))
 assert.deepEqual(result.artifacts!.map(a=>JSON.parse(a.facts.people)),[[primary.id],[other.id]])
 await assert.rejects(send(r,[entry(r,[primary.name])]))
})
test('714 非法初步分类与重要度分开计数，保留事件、有效属性、人物、整句证据，仍拒绝错误引用',async()=>{
 const r=packet(),base={...entry(r,[primary.name]),reliability:'角色有限事实',attribution:'当事人自述',temporalScope:'当晚'}
 const events=[{...base,category:'未知分类',importance:2},{...base,name:'交付纸鹤',category:'关系',importance:9,evidence:[wire(r).refs[1]]}]
 const {result}=await send(r,events)
 assert.equal(result.linesRepairs?.droppedGrades,2)
 assert.equal(result.linesRepairs?.droppedEvidence,0)
 assert.equal(result.linesRepairs?.droppedLinks,0)
 assert.equal(result.artifacts!.length,2)
 const [a,b]=result.artifacts!
 assert.equal(a.facts.category,undefined);assert.equal(a.facts.importance,'2')
 assert.equal(b.facts.category,'关系');assert.equal(b.facts.importance,undefined)
 for(const card of [a,b]){
  assert.equal(card.facts.people,JSON.stringify([primary.id]))
  assert.equal(card.facts.reliability,base.reliability)
  assert.equal(card.facts.attribution,base.attribution)
  assert.equal(card.facts.temporalScope,base.temporalScope)
 }
 assert.deepEqual(a.evidence,[{unitId:'source-A',quote:line}])
 assert.deepEqual(b.evidence,[{unitId:'source-B',quote:next}])
 await assert.rejects(send(r,[events[0],{...events[1],evidence:[...events[1].evidence,0]}]))
 await assert.rejects(send(r,[events[0],{...events[1],people:['@c-not-a-key']}]))
})

test('714 原生约束分章提供证据选择，预分级空值不掩盖同一事件的真实证据',async()=>{
 const r=packet()
 r.chapters=[{id:'ch-1',title:'甲',start:0,end:line.length},{id:'ch-2',title:'乙',start:line.length,end:line.length+next.length}]
 const {schema,result}=await send(r,[{...entry(r),category:null,importance:2.2}])
 assert.equal(result.linesRepairs?.droppedGrades,2)
 const {evidence}=fields(schema)
 assert.deepEqual(evidence.anyOf!.map(s=>((s as JSONSchema7).items as JSONSchema7).enum),wire(r).refs.map(ref=>[ref]))
 await assert.rejects(send(r,[{...entry(r),evidence:wire(r).refs}]))
})

test('714 标题与空白保留原文但不进入证据候选，生成约束与校验一致',async()=>{
 for(const text of ['第二章\n','   \n']){
  const r=packet(),end=line.length+text.length
  r.units=[{...r.units[0],text:line+text,end}]
  r.chapters=[{id:'a',title:'第一章',start:0,end:line.length},{id:'b',title:'第二章',start:line.length,end}]
  const {units,chapterEvidence}=JSON.parse(serializeImportAiPayload(r))
  assert.equal(units[1].passages[0][2],text)
  assert.deepEqual(chapterEvidence,[[0,[wire(r).refs[0]]]])
  const {schema}=await send(r,[entry(r)])
  assert.deepEqual((fields(schema).evidence.items as JSONSchema7).enum,chapterEvidence[0][1])
  await assert.rejects(send(r,[{...entry(r),evidence:[wire(r).refs[1]]}]))
 }
})
