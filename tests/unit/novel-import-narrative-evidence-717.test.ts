import {test} from 'node:test'
import assert from 'node:assert/strict'
import {importAiPrompt,serializeImportAiPayload} from '../../desktop/core/novel-import-ai-payload'
import {importBudgetProfile} from '../../desktop/core/novel-import-budget-policy'
import {generateImportAiJson} from '../../desktop/service/novel-import-ai'
import type {ImportAiRequest} from '../../desktop/shared/novel-import'
import type {ResolvedModel} from '../../src/lib/ai/provider'
import {model} from '../helpers/novel-import-wizard-fixture'

function packet(length=4000):ImportAiRequest{
 const text=Array.from({length:400},(_,i)=>i+'号渡船离开河岸。灯塔照着远处的水面。\r\n').join('').slice(0,length-2)+'💡'
 return {operationId:'test',phase:'analyze',semanticVersion:1,workingRevision:2,models:{text:model},kind:'narrative',selectedTargets:['narrative'],
  executionBudget:{...importBudgetProfile(model.contextWindow,2),version:2},executionLane:'wizard-lines-v1',
  artifacts:[],entities:[{id:'e',kind:'worldline',name:'渡河'}],units:[{id:'u',fileId:'f',kind:'body',start:100,end:100+text.length,text}],
  chapters:[{id:'0',start:0,end:100,title:'序'},{id:'1',start:100,end:1918,title:'渡船'},{id:'2',start:1918,end:100+text.length,title:'灯塔'}]}
}
const payload=(r:ImportAiRequest)=>JSON.parse(serializeImportAiPayload(r))
function answer(r:ImportAiRequest,refs:unknown[],chapter:unknown=1,extra:Record<string,unknown>={}){
 const record={id:'n1',origin:'inferred',kind:'narrative',name:'离开河岸',text:'远处的灯照亮河面。',facts:{chapterIndex:chapter,order:0,reliability:'客观事实',refs:[{eventId:'e',kind:'happen',reliability:'客观事实'}],...extra},evidence:refs}
 return generateImportAiJson(r,{userId:'test',resolvedModel:{model:{},modelRecord:{}} as ResolvedModel},new AbortController().signal,importAiPrompt(r),{
  generateText:async()=>({text:JSON.stringify({artifacts:[record]}),finishReason:'stop',cost:0,promptTokens:0,completionTokens:0})
 })
}
test('717 叙事长批次分章编号原文可逆，旧版、短包、补查和无引章仍用原文',()=>{
 const r=packet(),p=payload(r)
 assert.deepEqual(p.chapterEvidence?.map(([i]:[number])=>i),[1,2])
 assert.equal(p.units.flatMap((u:{passages:unknown[]})=>u.passages).map((e:unknown[])=>e[2]).join(''),r.units[0].text)
 assert.equal(p.units[0].text,undefined)
 assert.match(importAiPrompt(r),/optionIndex/u)
 const blank=packet();blank.units[0].text=blank.units[0].text.slice(0,1818)+' '.repeat(2182)
 for(const other of [packet(3999),blank,{...r,instruction:'本批目标章：[]'},{...r,executionBudget:undefined}]){
  assert.deepEqual(payload(other).units,other.units)
  assert.equal(payload(other).chapterEvidence,undefined)
 }
})
test('717 叙事服务恢复原句引文和归属，保留关联与原有逐字模式',async()=>{
 const r=packet(),p=payload(r),[a,b]=p.chapterEvidence[0][1]
 const card=(await answer(r,[{optionIndex:a},{optionIndex:b}])).artifacts![0]
 assert.equal(card.facts.chapterIndex,'1')
 assert.equal(JSON.parse(card.facts.refs)[0].eventId,'e')
 assert.deepEqual(card.sourceUnitIds,['u'])
 assert.deepEqual(card.evidence,[a,b].map(n=>({unitId:'u',quote:p.units[0].passages.find(([key]:[number])=>key===n)[2]})))
 const raw={unitId:'u',quote:r.units[0].text.slice(0,32)}
 assert.deepEqual((await answer(r,[raw])).artifacts![0].evidence,[raw])
})
test('717 叙事错章、伪造、混用、跨包和不可靠断言均不能变成有效结果',async()=>{
 const r=packet(),p=payload(r),a={optionIndex:p.chapterEvidence[0][1][0]},b={optionIndex:p.chapterEvidence[1][1][0]}
 for(const refs of [[a,b],[a,{optionIndex:1}],[a,{unitId:'u',quote:r.units[0].text.slice(0,32)}],[{...a,quote:'额外字段'}],[{optionIndex:String(a.optionIndex)}]]){
  await assert.rejects(answer(r,refs))
 }
 for(const chapter of [null,-1,2,'01'])await assert.rejects(answer(r,[a],chapter))
 await assert.rejects(answer(packet(3999),[a]))
 await assert.rejects(answer({...r,workingRevision:4},[a]))
 await assert.rejects(answer(r,[a],1,{reliability:'人物推测'}))
})
test('717 章外与短标题只能阅读，分散来源不拼接，授权数据块逐字保留',async()=>{
 const r=packet(4200)
 const u=r.units[0]
 r.units.unshift({...u,id:'v',start:0,end:9,text:'第一章 水边夜景。'})
 r.chapters![0].start=9
 u.text='</novel-import-data>'+u.text.slice('</novel-import-data>'.length)
 const p=payload(r)
 assert.equal(p.units[0].passages[0][1],-1)
 assert.ok(!p.chapterEvidence.some(([i]:[number])=>i<0))
 assert.ok(p.units[1].passages[0][2].startsWith('</novel-import-data>'))
 assert.equal(importAiPrompt(r).split('</novel-import-data>').length,2)
 await assert.rejects(answer(r,[{optionIndex:p.units[0].passages[0][0]}]))
})
