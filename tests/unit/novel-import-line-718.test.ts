import {test} from 'node:test'
import assert from 'node:assert/strict'
import {model} from '../helpers/novel-import-wizard-fixture'
import type {ImportAiRequest} from '../../desktop/shared/novel-import'
import {importBudgetProfile} from '../../desktop/core/novel-import-budget-policy'
import {worldEventBudget} from '../../desktop/core/novel-import-world-spans'
import {expandWorldEvents,worldPacketContract} from '../../desktop/service/novel-import-world-events'
import {importAiPrompt,serializeImportAiPayload} from '../../desktop/core/novel-import-ai-payload'
import {generateImportAiJson} from '../../desktop/service/novel-import-ai'
import type {ResolvedModel} from '../../src/lib/ai/provider'
import {narrativeContract} from '../../desktop/service/novel-import-narrative-contract'

function sample():ImportAiRequest{
 const text=Array.from({length:240},(_,i)=>i+'号渡船开航，船长站在船头。灯塔照着河面。💡\r\n').join('')
 const cut=text.indexOf('120号')
 return {operationId:'x',kind:'narrative',phase:'analyze',semanticVersion:1,executionLane:'wizard-lines-v1',workingRevision:2,
  selectedTargets:['narrative'],models:{text:{...model,provider:'deepseek',protocol:'openai',endpoint:'https://api.deepseek.com',modelId:'deepseek-flash'}},
  executionBudget:{...importBudgetProfile(model.contextWindow,2),version:2},artifacts:[],
  entities:[{id:'ship',kind:'worldline',name:'渡船开航'},{id:'captain',kind:'character',name:'船长'}],
  units:[{id:'u',fileId:'f',kind:'body',start:0,end:text.length,text}],chapters:[{id:'0',title:'启程',start:0,end:cut},{id:'1',title:'抵达',start:cut,end:text.length}]}
}
function plan(r=sample()){
 const c=narrativeContract(r,16384)!
 const p=JSON.parse(c.payload)
 const data=Object.fromEntries(p.sections.map((s:{key:string;passages:[number,string][]})=>[s.key,[{name:'启航',text:'船长在船头看河面',reliability:'客观事实',narrator:'c1',refs:[{event:'e1',kind:'happen',reliability:'客观事实'}],evidence:[s.passages[0][0]]}]]))
 return {c,p,data}
}
test('718 叙事保留逐字正文、批次和章节引用，单次生成后仍通过原有语义校验',async()=>{
 const r=sample(),initial=structuredClone(r),{c,p,data}=plan(r)
 assert.equal(p.sections.length,2)
 assert.equal(p.sections.flatMap((s:{passages:unknown[][]})=>s.passages.map(row=>row[1])).join(''),r.units[0].text)
 assert.doesNotMatch(JSON.stringify(c.schema),/船长|渡船|captain|ship/u)
 let calls=0
 const result=await generateImportAiJson(r,{userId:'test',resolvedModel:{model:{},modelRecord:{}} as ResolvedModel},new AbortController().signal,importAiPrompt(r),{
  generateText:async opts=>{calls++;assert.ok('prompt' in opts&&opts.prompt.includes(c.payload));assert.deepEqual(opts.jsonOutputSchema,c.schema)
   return {text:JSON.stringify(data),finishReason:'stop',cost:0,promptTokens:0,completionTokens:0}}
 })
 assert.equal(calls,1)
 assert.deepEqual(result.artifacts!.map(a=>a.facts.chapterIndex),['0','1'])
 for(const a of result.artifacts!){
  assert.equal(a.facts.narrator,'captain')
  assert.equal(JSON.parse(a.facts.refs)[0].eventId,'ship')
  assert.equal(a.evidence[0].quote,p.sections[Number(a.facts.chapterIndex)].passages[0][1])
 }
 assert.deepEqual(initial,r)
})
test('718 叙事协议原子拒绝缺章、跨包、重复键、悬空引用与无归属推断',()=>{
 const {c,data}=plan(),[a,b]=Object.keys(data),row=data[a][0]
 for(const patch of [{evidence:data[b][0].evidence},{evidence:[...row.evidence,0]},{narrator:'e1'},{reliability:'人物推测'},{text:' '},{refs:[{event:'e2',kind:'happen',reliability:'客观事实'}]},{refs:[{event:'e1',kind:'happen',reliability:'人物推测'}]}]){
  assert.throws(()=>c.expand(JSON.stringify({...data,[a]:[row,{...row,...patch}]})))
 }
 assert.throws(()=>c.expand('{"__proto__":'+JSON.stringify(data[a])+','+JSON.stringify(data).slice(1)))
 assert.throws(()=>c.expand(JSON.stringify({[a]:data[a]})))
 assert.throws(()=>c.expand(JSON.stringify({...data,[a]:[]})))
 assert.throws(()=>c.expand('{"'+a+'":[], '+JSON.stringify(data).slice(1)))
 assert.throws(()=>plan({...sample(),workingRevision:3}).c.expand(JSON.stringify(data)))
})
test('718 非目标能力和超预算回原路径，世界线首包约束不扩大旧版预算',()=>{
 const r=sample()
 for(const other of [{...r,models:{text:model}},{...r,executionBudget:undefined},{...r,instruction:'本批目标章：[]'},{...r,units:[]}]){
  assert.equal(narrativeContract(other,16384),undefined)
 }
 assert.equal(narrativeContract(r,model.contextWindow),undefined)
 assert.equal(worldEventBudget(r.executionBudget!,[],true).characters,6800)
 assert.equal(worldEventBudget(r.executionBudget!).characters,9000)
 const old={...r.executionBudget!,version:1 as const}
 assert.deepEqual(worldEventBudget(old),old)
})

test('718 世界事件短键只绑定本包章内原文和已知人物，不接受遗失身份及异包编号',async()=>{
 const r:ImportAiRequest={...sample(),kind:'worldline',selectedTargets:['worldline']}
 const c=worldPacketContract(r,16384)!
 const {packet,actors,chapterEvidence,units}=JSON.parse(c.payload)
 assert.equal(units.flatMap((u:{passages:unknown[][]})=>u.passages.map(p=>p[2])).join(''),r.units[0].text)
 const event={chapterIndex:0,name:'渡船启航',text:'船长站在船头',reliability:'客观事实',people:[actors[0][0]],evidence:[chapterEvidence[0][1][0]]}
 const raw=JSON.stringify({packet,events:[event]})
 const res=await generateImportAiJson(r,{userId:'test',resolvedModel:{model:{},modelRecord:{}} as ResolvedModel},new AbortController().signal,importAiPrompt(r),{
  generateText:async opts=>{assert.deepEqual(opts.jsonOutputSchema,c.schema);return {text:raw,finishReason:'stop',cost:0,promptTokens:0,completionTokens:0}}
 })
 assert.deepEqual(JSON.parse(res.artifacts![0].facts.people),['captain'])
 assert.equal(res.artifacts![0].evidence[0].quote,units[0].passages[0][2])
 assert.equal(worldPacketContract(r,model.contextWindow),undefined)
 for(const patch of [{people:['x']},{chapterIndex:1},{evidence:[chapterEvidence[1][1][0]]},{evidence:[0]}]){
  assert.throws(()=>c.expand(JSON.stringify({packet,events:[event,{...event,...patch}]})))
 }
 assert.throws(()=>c.expand('{"packet":"bad",'+raw.slice(1)))
 assert.throws(()=>c.expand(JSON.stringify({events:[event]})))
 assert.throws(()=>c.expand(JSON.stringify({packet,events:[event],extra:1})))
 assert.throws(()=>worldPacketContract({...r,workingRevision:4},16384)!.expand(raw))
})

test('718 短键不得与目录、资料 ID 或别名同形，章外文字不能误入紧凑协议',()=>{
 const r=sample()
 r.entities!.push({id:'e1',name:'@c1',kind:'character',unitIds:['u']})
 r.artifacts.push({id:'x',name:'岛',kind:'item',origin:'inferred',evidence:[],sourceUnitIds:[],text:'航线',facts:{aliases:'["c1"]'}})
 const {entities}=JSON.parse(narrativeContract(r,16384)!.payload)
 assert.ok(entities.every((e:{key:string})=>!['e1','c1'].includes(e.key)))
 const w:ImportAiRequest={...r,kind:'worldline',selectedTargets:['worldline']}
 assert.ok(JSON.parse(worldPacketContract(w,16384)!.payload).actors.every(([k]:string[])=>k!=='@c1'))
 w.chapters![0].start=50
 assert.equal(worldPacketContract(w,16384),undefined)
})
test('718 证据中的代码围栏作为原文保留，不解析成另一份响应',async()=>{
 for(const kind of ['worldline','narrative'] as const){
  const r:ImportAiRequest={...sample(),kind,selectedTargets:[kind]}
  const u=r.units[0],prefix='```{}```'
  u.text=prefix+u.text.slice(prefix.length)
  const raw=()=>{
   if(kind==='narrative')return JSON.stringify(plan(r).data)
   const {packet,chapterEvidence}=JSON.parse(worldPacketContract(r,16384)!.payload)
   return JSON.stringify({packet,events:[{chapterIndex:0,name:'渡船启航',text:'渡船离岸',reliability:'客观事实',people:[],evidence:[chapterEvidence[0][1][0]]}]})
  }
  const res=await generateImportAiJson(r,{userId:'test',resolvedModel:{model:{},modelRecord:{}} as ResolvedModel},new AbortController().signal,importAiPrompt(r),{
   generateText:async()=>({text:raw(),finishReason:'stop',cost:0,promptTokens:0,completionTokens:0})
  })
  assert.ok(res.artifacts?.[0]?.evidence[0].quote.startsWith(prefix))
 }
})
test('718 旧来源的未结构化别名不进入短键协议',()=>{
 const r=sample()
 r.artifacts.push({id:'i',name:'河流',origin:'source',kind:'item',evidence:[],sourceUnitIds:[],text:'河水',facts:{aliases:'旧称'}})
 assert.equal(narrativeContract(r,16384),undefined)
 assert.equal(worldPacketContract({...r,kind:'worldline',selectedTargets:['worldline']},16384),undefined)
})
test('718 不含数组的旧别名仍可经旧事件协议核实，保留所有证据与人物',()=>{
 const r:ImportAiRequest={...sample(),kind:'worldline',selectedTargets:['worldline']}
 for(const aliases of ['曾用名','"曾用名"']){
  r.artifacts=[{id:'i',name:'船名',origin:'source',kind:'item',evidence:[],sourceUnitIds:[],text:'航行',facts:{aliases}}]
  assert.equal(worldPacketContract(r,16384),undefined)
  const {actors,chapterEvidence}=JSON.parse(serializeImportAiPayload(r))
  const raw=JSON.stringify({events:[{name:'开始航行',text:'渡船启航',people:[actors[0][0]],reliability:'客观事实',evidence:[chapterEvidence[0][1][0]]}]})
  const e=expandWorldEvents(r,raw)!.data.artifacts[0]
  assert.equal(e.evidence.length,1)
  assert.equal(e.facts.people,'["captain"]')
 }
})
