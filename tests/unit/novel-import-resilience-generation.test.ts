import {test} from 'node:test'
import assert from 'node:assert/strict'
import {generateImportAiJson} from '../../desktop/service/novel-import-ai'
import {importAiPrompt} from '../../desktop/core/novel-import-ai-payload'
import type {ImportAiRequest} from '../../desktop/shared/novel-import'
import type {ResolvedModel} from '../../src/lib/ai/provider'
import {model} from '../helpers/novel-import-wizard-fixture'

const request:ImportAiRequest={semanticVersion:1,operationId:'synthetic',phase:'analyze',intent:'entity',kind:'item',
 entityTarget:{id:'i',aliases:[]},entities:[{id:'i',kind:'item',name:'铜币'}],units:[{id:'u',fileId:'f',start:0,end:4,text:'一枚铜币',kind:'body'}],
 artifacts:[],workingRevision:0,models:{text:model},executionBudget:{version:2,contextWindow:model.contextWindow,characters:80000,maxUnits:300}}
test('650-04 a scheduled entity attempt cannot multiply controller retries by SDK retries or JSON corrections',async()=>{
 const retries:(number|undefined)[]=[]
 await assert.rejects(generateImportAiJson(request,{userId:'synthetic',resolvedModel:{} as ResolvedModel,maxNetworkRetries:5},new AbortController().signal,importAiPrompt(request),{generateText:async opts=>{
  retries.push(opts.maxNetworkRetries)
  return {text:'{}',promptTokens:0,completionTokens:0,cost:0,finishReason:'stop'}
 }}))
 assert.deepEqual(retries,[0])
})
test('650-09 rich Markdown only in long fields of new material, never in source, evidence, metadata or structure',()=>{
 const world:ImportAiRequest={...request,kind:'world',entityTarget:{id:'w',aliases:[]},entities:[{id:'w',kind:'world',name:'世界',entityType:'WORLD'}]}
 const prompt=importAiPrompt(world)
 for(const marker of ['Markdown','标题','加粗','斜体','表格','mermaid','flowchart','block','mindmap','evidence','JSON'])assert.ok(prompt.includes(marker),marker)
 // Text settings now use one Markdown field. Native settings still require structured content.
 assert.doesNotMatch(prompt,/facts\.content/)
 assert.match(prompt,/text写世界介绍/)
 const setting=importAiPrompt({...world,entityTarget:{id:'s',aliases:[]},entities:[...world.entities!,{id:'s',kind:'world',name:'风俗',entityType:'SETTING',worldId:'w',settingType:'CULTURE'}]})
 assert.doesNotMatch(setting,/facts\.content/)
 assert.match(setting,/text 写完整的 Markdown/)
 const faction=importAiPrompt({...world,entityTarget:{id:'s',aliases:[]},entities:[...world.entities!,{id:'s',kind:'world',name:'商会',entityType:'SETTING',worldId:'w',settingType:'FACTION'}]})
 assert.match(faction,/facts\.content/)
 assert.match(setting,/<import-markdown>/)
 for(const kind of ['scene','item','character','world'] as const)assert.match(importAiPrompt({...request,kind}),/<import-markdown>/)
 for(const kind of ['style','theme','goldenFinger','trope'] as const)assert.match(importAiPrompt({...request,kind,intent:undefined,entityTarget:undefined,executionLane:'wizard-settings-v1'}),/<import-markdown>/)
 for(const options of [{intent:'roster'},{phase:'review',intent:undefined},{phase:'classify',intent:'structure'},{phase:'patch',intent:undefined},{kind:'theme',intent:undefined,themeProfile:true} ] as const)assert.doesNotMatch(importAiPrompt({...world,...options},"{}"),/<import-markdown>/)
})

test('651 remove only an outer generated Markdown envelope, preserving literal text, evidence and source copies',async()=>{
 const {stripArtifactAnnotations}=await import('../../desktop/service/novel-import-ai')
 const inner='## 资料\n\n**事实**\n\n```mermaid\nflowchart LR\nA --> B\n```'
 const text='<import-markdown>'+inner+'</import-markdown>'
 const a={id:'1',kind:'character' as const,name:text,text,facts:{},sourceUnitIds:['a'],evidence:[{unitId:'a',quote:text}],origin:'inferred' as const}
 const copied={...a,origin:'source' as const}
 stripArtifactAnnotations(a)
 assert.equal(a.text,inner)
 assert.equal(a.name,text)
 assert.equal(a.evidence[0].quote,text)
 stripArtifactAnnotations(copied)
 assert.equal(copied.text,text)
 for(const literal of [text+'后记','前言'+text,text+text,'<import-markdown>无结尾','<import-markdown> </import-markdown>']){
  a.text=literal;stripArtifactAnnotations(a);assert.equal(a.text,literal)
 }
})
test('651 item generation distinguishes full Markdown descriptions from structured facts',()=>{
 assert.match(importAiPrompt(request),/物品.*text.*外观.*用途/)
})
test('651 generated scene diagrams get syntax guardrails and retain a readable description',()=>{
 const guidance=importAiPrompt({...request,kind:'scene'})
 for(const rule of ['英文短 ID','标签用双引号','columns','正文可独立阅读','不要输出标签本身'])assert.ok(guidance.includes(rule),rule)
})
