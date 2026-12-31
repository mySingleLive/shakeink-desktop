import assert from 'node:assert/strict'
import {test} from 'node:test'
import {worldEventSpans} from '../../desktop/core/novel-import-world-spans'
import {serializeImportAiPayload} from '../../desktop/core/novel-import-ai-payload'
import {importBudgetProfile} from '../../desktop/core/novel-import-budget-policy'
import {generateImportAiJson,runImportAi} from '../../desktop/service/novel-import-ai'
import type {ImportAiRequest} from '../../desktop/shared/novel-import'
import type {ResolvedModel} from '../../src/lib/ai/provider'
import {model} from '../helpers/novel-import-wizard-fixture'

const first='阿槐听说渡口的木桥已于昨夜封闭。',second='到了午后，阿槐亲眼见到木桥重新开放。'
function request():ImportAiRequest{
 const size=first.length,end=size+second.length
 return {operationId:'test',models:{text:model},semanticVersion:1,phase:'analyze',kind:'worldline',
  executionLane:'wizard-lines-v1',executionBudget:{version:2,...importBudgetProfile(model.contextWindow,2)},
  workingRevision:1,selectedTargets:['worldline'],semanticLocks:[],artifacts:[],
  units:[{id:'u',kind:'body',fileId:'f',text:first+second,start:0,end}],
  chapters:[{id:'c1',title:'甲',start:0,end:size},{id:'c2',title:'乙',start:size,end}],
  entities:[{id:'person',name:'阿槐',kind:'character'}]}
}
const refs=(r:ImportAiRequest)=>worldEventSpans(r)!.map(s=>s.ref)
const [firstRef,secondRef]=refs(request())
const event={name:'木桥封闭',text:'阿槐听说昨夜木桥封闭。',people:['阿槐'],reliability:'角色有限事实',
 attribution:'阿槐听说',temporalScope:'昨夜',time:'昨夜',category:'变故',importance:2,evidence:[firstRef]}
const send=(response:unknown,r=request())=>runImportAi(r,new AbortController().signal,{
 resolve:async()=>model,assert:async()=>{},generate:async(input,_model,signal,prompt)=>
  generateImportAiJson(input,{userId:'test',resolvedModel:{model:{},modelRecord:{},providerOptions:{}} as unknown as ResolvedModel},signal,prompt,{generateText:async()=>({
   text:typeof response==='string'?response:JSON.stringify(response),finishReason:'stop',cost:0,promptTokens:0,completionTokens:0
  })})
})
test('714 紧凑世界事件恢复原文整句、人物和可靠性，经过完整服务校验',async()=>{
 const r=request(),before=structuredClone(r)
 const result=await send({events:[event,{name:'桥已开放',text:second,people:['person'],reliability:'客观事实',evidence:[secondRef]}]},r)
 assert.deepEqual(r,before)
 const [a,b]=result.artifacts!
 assert.equal(result.artifacts!.length,2)
 assert.notEqual(a.id,b.id)
 assert.equal(a.kind,'worldline');assert.equal(a.origin,'inferred')
 assert.deepEqual(a.facts,{lineId:'主世界线',lineName:'主世界线',timeKind:'unknown',time:'昨夜',attribution:'阿槐听说',temporalScope:'昨夜',
  reliability:'角色有限事实',people:'["person"]',category:'变故',importance:'2'})
 assert.deepEqual(a.sourceUnitIds,['u'])
 assert.deepEqual(a.evidence,[{unitId:'u',quote:first}])
 assert.deepEqual(b.evidence,[{unitId:'u',quote:second}])
 assert.equal(b.facts.reliability,'客观事实')
 assert.equal(result.linesRepairs,undefined)
})
test('714 空事件需明确 notFound，非向导、非受控请求不接受紧凑响应，旧格式仍有效',async()=>{
 assert.deepEqual(await send({events:[],notFound:true}),{artifacts:[],notFound:true})
 for(const r of [{...request(),executionLane:undefined},{...request(),executionBudget:undefined}])await assert.rejects(send({events:[event]},r))
 const old={id:'x',kind:'worldline',name:'渡口',text:first,origin:'inferred',evidence:[{unitId:'u',quote:first}],sourceUnitIds:['u'],
  facts:{lineId:'main',lineName:'主世界线',timeKind:'unknown',people:'["person"]',reliability:'角色有限事实',attribution:'转述'}}
 assert.deepEqual((await send({artifacts:[old]})).artifacts,[old])
})
test('714 不丢弃坏事件或坏引用，不接受无依据、跨章、错误类型和越权字段',async()=>{
 for(const reply of [{events:[]},{events:[event],notFound:true},{events:[event],artifacts:[]},
  '{"events":[],"events":['+JSON.stringify(event)+']}',
  ...[{people:undefined},{people:['陌生人']},{reliability:undefined},{attribution:undefined},{timeValue:1},{origin:'source'},
   {evidence:[]},{evidence:[[2,'渡口的木桥']]},{evidence:[[1,'阿槐']]},{evidence:[[0,'渡口的木桥']]},{evidence:[[1,'虚构引文']]},
   {evidence:[firstRef,123]},{evidence:[firstRef,secondRef]}]
   .map(fields=>({events:[event,{...event,...fields}]}))])await assert.rejects(send(reply))
 const duplicate=request()
 duplicate.units[0].text=first+first
 duplicate.chapters![1].end=duplicate.units[0].end=first.length*2
 assert.deepEqual(JSON.parse(serializeImportAiPayload(duplicate)).chapterEvidence,[])
 await assert.rejects(send({events:[{...event,evidence:[refs(duplicate)[0]]}]},duplicate))
})

test('714 证据编号绑定整个批次，重排、改字、空白和标题均不能借旧证据过关',async()=>{
 const r=request()
 r.units.push({...r.units[0],id:'v',text:'另一位旅人的故事。'})
 await assert.rejects(send({events:[event]},r))
 r.units[0].text=r.units[0].text.replace('阿槐','故人')
 await assert.rejects(send({events:[event]},r))
 for(const text of ['  ','第一章']){
  const q=request()
  q.units[0].text=text;q.units[0].end=text.length
  q.chapters=[{id:'1',title:'第一章',start:0,end:text.length}]
  await assert.rejects(send({events:[{...event,evidence:[refs(q)[0]]}]},q))
 }
})
test('714 未入目录的人只保留在原文和经过中，不能伪造关联或借用相邻章节角色',async()=>{
 const r=request()
 r.entities=[]
 const res=await send({events:[event]},r)
 assert.equal(res.artifacts![0].facts.people,'[]')
 assert.equal(res.artifacts![0].text,event.text)
 assert.equal(res.linesRepairs?.droppedLinks,1)
 await assert.rejects(send({events:[{...event,people:['午后'],text:'午后'}]},r))
 await assert.rejects(send({events:[event]},{...r,entities:[{id:'s',kind:'scene',name:'阿槐'}]}))
})
test('714 可选分级留至全书核定，逐条计数且不能掩盖错误证据',async()=>{
 const badGrade={...event,category:'不在分类中'}
 const response=await send({events:[badGrade]})
 assert.equal(response.linesRepairs?.droppedGrades,1)
 assert.equal(response.artifacts![0].facts.category,undefined)
 assert.equal(response.artifacts![0].facts.importance,'2')
 assert.deepEqual(response.artifacts![0].evidence,[{unitId:'u',quote:first}])
 await assert.rejects(send({events:[{...badGrade,evidence:[123]}]}))
})

test('714 逐字时间词、直接引用的事件经过不得借用相邻章节的证据',async()=>{
 for(const fields of [{time:'午后'},{time:'除夕'},{time:'昨夜'.repeat(16)},{text:second,time:undefined}]){
  await assert.rejects(send({events:[{...event,...fields}]}))
 }
 const valid={...event,time:'午后',text:second,evidence:[secondRef]}
 assert.equal((await send({events:[valid]})).artifacts![0].facts.time,'午后')
})
