import {test} from 'node:test'
import assert from 'node:assert/strict'
import {importAiPrompt,assertImportFixedPromptReserve,serializeImportAiPayload} from '../../desktop/core/novel-import-ai-payload'
import {generateImportAiJson} from '../../desktop/service/novel-import-ai'
import type {ImportAiRequest} from '../../desktop/shared/novel-import'
import type {ResolvedModel} from '../../src/lib/ai/provider'
import {model} from '../helpers/novel-import-wizard-fixture'

const quote='合成目标的潮水上涨时，船工收起木桨，将渡船拴在石桥下。'
const lines=['## 水乡','','  旧桥','| 位置 | 状态 |','|---|---|','| 溪南 | 通行 |','  保留缩进']
const evidence=[{optionIndex:0}]
const five={openness:55,conscientiousness:74,extraversion:64,agreeableness:68,neuroticism:45}
function packet(kind:'world'|'character'|'item'):ImportAiRequest{
 const id='target',name='合成目标',world=kind==='world'
 return {phase:'analyze',semanticVersion:1,intent:'entity',kind,operationId:'synthetic',workingRevision:0,artifacts:[],
  executionBudget:{version:2,characters:80000,maxUnits:300,contextWindow:1048576},models:{text:{...model,provider:'deepseek',protocol:'openai',endpoint:'https://api.deepseek.com',modelId:'deepseek-flash',contextWindow:1048576}},
  entities:world?[{kind,id,name,entityType:'WORLD',parentId:'outer'},{kind,id:'outer',name:'外层',entityType:'WORLD'}]:[{kind,id,name}],
  entityTarget:{id,aliases:[],evidenceOptions:[{unitId:'u',quote}],...(kind==='character'?{roleType:'SUPPORTING'}:{})},
  units:[{fileId:'f',id:'u',kind:'body',start:0,end:quote.length,text:quote}]}
}
function run(request:ImportAiRequest,value:unknown,finishReason:'length'|'stop'|'content-filter'='stop'){
 const schemas:string[]=[]
 const result=generateImportAiJson(request,{userId:'test',resolvedModel:{} as ResolvedModel},new AbortController().signal,importAiPrompt(request),{
  generateText:async opts=>{
   schemas.push(JSON.stringify(opts.jsonOutputSchema??null))
   return {text:typeof value==='string'?value:JSON.stringify(value),promptTokens:0,completionTokens:0,cost:0,finishReason}
  }
 })
 return {schemas,result}
}
test('718 世界介绍按行传输，保留空行、表格、出处与父子关系，兼容完整旧回复',async()=>{
 const r=packet('world'),facts={reliability:'人物推测',attribution:'船工'}
 const prompt=importAiPrompt(r)
 assert.match(prompt.split('<novel-import-data>')[0],/lines/)
 assert.doesNotMatch(prompt,/WORLD 的介绍 text/u)
 assertImportFixedPromptReserve(prompt,serializeImportAiPayload(r))
 const g=run(r,{evidence,lines,facts}),a=(await g.result).artifacts![0]
 assert.equal(g.schemas.length,1)
 assert.match(g.schemas[0],/"lines"/)
 assert.doesNotMatch(g.schemas[0],/合成目标|外层|潮水|"artifacts"/)
 assert.deepEqual(a.facts,{entityType:'WORLD',parentId:'outer',...facts})
 assert.equal(a.text,lines.join('\n'))
 assert.deepEqual(a.evidence,r.entityTarget!.evidenceOptions)
 assert.deepEqual((await run(r,{artifacts:[{text:a.text,evidence,facts}]}).result).artifacts![0],a)
 assert.doesNotMatch(importAiPrompt({...r,executionBudget:undefined}).split('<novel-import-data>')[0],/"lines"/)
})
test('718 世界介绍不能覆盖重名字段、混用正文、错引证据、错误归属或截断',async()=>{
 const r=packet('world'),ok={evidence,lines}
 for(const bad of [{...ok,text:'替代正文'},{...ok,lines:[' ']},{...ok,lines:[123]},{...ok,evidence:[{optionIndex:1}]},{...ok,facts:{parentId:'wrong'}},{...ok,facts:{reliability:'人物推测'}},{...ok,extra:1},JSON.stringify(ok).replace('"lines":','"lines":["旧内容"],"lines":')]){
  await assert.rejects(run(r,bad).result)
 }
 for(const cause of ['length','content-filter'] as const){
  const g=run(r,ok,cause)
  await assert.rejects(g.result)
  assert.equal(g.schemas.length,1)
 }
})
for(const kind of ['character','item'] as const)test('718 '+kind+' 原生字段与引文约束仅用于预算充足的受支持详情，保留原始校验',async()=>{
 const r=packet(kind)
 const facts=kind==='character'?{roleType:'SUPPORTING',bigFive:five,personality:'行事谨慎'}:{effects:[{name:'引航',description:'荡开水面'}]}
 const row={id:'target',origin:'inferred',kind,name:'合成目标',text:'条目介绍',evidence,facts}
 const first=run({...r,instruction:'上一次结果字段结构不合法'}, {artifacts:[row]})
 await first.result
 assert.deepEqual(first.schemas,['null'])
 const correction:ImportAiRequest={...r,profileCorrection:true}
 assert.equal(serializeImportAiPayload(correction),serializeImportAiPayload(r))
 const g=run(correction,{artifacts:[row]})
 const card=(await g.result).artifacts![0]
 assert.equal(g.schemas.length,1)
 const schema=g.schemas[0]
 assert.match(schema,kind==='character'?/bigFive.*openness/:/effects.*description/)
 if(kind==='character')assert.deepEqual(JSON.parse(schema).properties.artifacts.items.properties.facts.properties.roleType.enum,['SUPPORTING'])
 assert.match(schema,/optionIndex/)
 assert.doesNotMatch(schema,/合成目标|潮水/)
 assert.deepEqual(card.evidence,r.entityTarget!.evidenceOptions)
 const duplicate=JSON.stringify({artifacts:[row]}).replace('"text":','"text":"冲突的旧说明","text":')
 await assert.rejects(run(r,duplicate).result)
 await assert.rejects(run(correction,duplicate).result)
 const field=kind==='character'?'bigFive':'effects'
 assert.deepEqual(JSON.parse(card.facts[field]),facts[field])
 for(const bad of [{evidence:[{optionIndex:7}]},{facts:{...facts,...(kind==='character'?{bigFive:{...five,openness:101}}:{effects:[{description:'缺少字段'}]})}}]){
  await assert.rejects(run(r,{artifacts:[{...row,...bad}]}).result)
 }
 for(const altered of [{...r,executionBudget:undefined},{...r,models:{text:{...r.models.text!,contextWindow:8192}}},{...r,models:{text:{...r.models.text!,endpoint:'https://example.invalid'}}}]){
  const prior=run({...altered,profileCorrection:true},{artifacts:[row]})
  await prior.result
  assert.deepEqual(prior.schemas,['null'])
 }
})

test('718 controller binds the correction to the malformed profile only, not evidence or truncated replies',async()=>{
 const {fixture,rosterAi,toImportChar,entityResult}=await import('../helpers/novel-import-wizard-fixture')
 const f=await fixture(undefined,rosterAi(),{models:{text:packet('character').models.text,review:model}}),base=f.handler()
 let attempts=0
 try{
  f.setAi(async r=>{
   if(r.intent!=='entity')return base(r)
   if(r.entityTarget?.roleType==='SUPPORTING'){
    const why=['模型返回的角色字段结构无效（性格五维），请核对后重试','模型证据无法定位（no-match）','模型输出未完整结束'][attempts++]
    if(why)throw Error(why)
   }
   return entityResult(r)
  })
  await toImportChar(f)
  await f.settle()
  const own=f.requests.filter(r=>r.entityTarget?.roleType==='SUPPORTING')
  assert.deepEqual(own.map(r=>r.profileCorrection),[undefined,true,undefined,undefined])
  assert.ok(f.requests.filter(r=>!own.includes(r)).every(r=>!r.profileCorrection))
 }finally{await f.dispose()}
})

test('718 a typed item schema failure reaches the controller and only its existing retry uses the native schema',async()=>{
 const {fixture,rosterAi,toImportItem,entityResult}=await import('../helpers/novel-import-wizard-fixture')
 const f=await fixture(undefined,rosterAi(),{models:{text:packet('item').models.text,review:model}}),base=f.handler()
 const seen:boolean[]=[]
 try{
  f.setAi(async r=>{
   if(r.intent!=='entity')return base(r)
   const {id,kind,name,origin,text}=entityResult(r).artifacts![0]
   const facts={effects:[seen.length?{name:'开启',description:'用于开锁'}:{description:'缺少名称'}]}
   const g=run(r,{artifacts:[{id,kind,name,origin,text,evidence,facts}]})
   try{return await g.result}finally{seen.push(g.schemas[0]!=='null')}
  })
  await toImportItem(f)
  const v=await f.settle(),own=f.requests.filter(r=>r.intent==='entity'&&r.kind==='item')
  assert.deepEqual(own.map(r=>r.profileCorrection),[undefined,true])
  assert.deepEqual(seen,[false,true])
  assert.equal(v.wizard!.tasks.find(t=>t.candidateId===own[0].entityTarget?.id)?.state,'done')
  assert.deepEqual(own[0].units,own[1].units)
  assert.deepEqual(own[0].entityTarget,own[1].entityTarget)
 }finally{await f.dispose()}
})
