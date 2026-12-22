import assert from 'node:assert/strict'
import {test} from 'node:test'
import {importBudgetProfile} from '../../desktop/core/novel-import-budget-policy'
import {generateImportAiJson,runImportAi} from '../../desktop/service/novel-import-ai'
import type {ImportAiRequest} from '../../desktop/shared/novel-import'
import type {ResolvedModel} from '../../src/lib/ai/provider'
import {model} from '../helpers/novel-import-wizard-fixture'

const source='合成甲害怕渡河，仍决定带合成乙出城。两人抵达对岸，合成甲终于放下心。'
const target={id:'a',name:'合成甲',kind:'character'} as const
const request:ImportAiRequest={
 semanticVersion:1,operationId:'protagonist',phase:'analyze',kind:'character',intent:'entity',workingRevision:0,
 models:{text:model},executionBudget:{version:2,...importBudgetProfile(model.contextWindow,2)},
 units:[{id:'u',fileId:'body',start:0,end:source.length,text:source,kind:'body'}],artifacts:[],
 entities:[target,{id:'b',kind:'character',name:'合成乙'}],
 entityTarget:{id:'a',aliases:[],roleType:'PROTAGONIST',depth:'major',evidenceOptions:[{unitId:'u',quote:source}]},
}
const bigFive={openness:40,conscientiousness:70,extraversion:35,agreeableness:80,neuroticism:66}
const facts={
 personality:'## 危局中的选择\n\n合成甲**畏水**，仍然带人渡河。',fears:'畏水',desires:'带同伴出城',
 motivations:[{items:[{text:'护送同伴',importance:5}]}],bigFive,
 growthArc:'从担心渡河到带同伴过河，终于安心。',
 arcStages:[{id:'s1',name:'渡河',description:'合成甲决定渡河。'},{id:'s2',name:'抵岸',description:'担忧消解。'}],
 relationships:[{target:'合成乙',description:'一同渡河',relation:'同伴',characterId:'b'}],
}
const short={text:'合成甲畏水，却仍带同伴渡河。',evidence:[{optionIndex:0}],facts}
const full={...short,...target,origin:'inferred',facts:{...facts,roleType:'PROTAGONIST'}}
type Options=Partial<NonNullable<ImportAiRequest['entityTarget']>>
async function generate(row:unknown,extra:Options={}){
 const input={...request,entityTarget:{...request.entityTarget!,...extra}}
 let calls=0
 try{
  const result=await runImportAi(input,new AbortController().signal,{
   resolve:async()=>model,assert:async()=>{},
   generate:async(r,_m,signal,prompt)=>generateImportAiJson(r,{userId:'synthetic',resolvedModel:{} as ResolvedModel},signal,prompt,{
    generateText:async()=>{
     calls++
     return {text:JSON.stringify({artifacts:[row]}),promptTokens:0,completionTokens:0,cost:0,finishReason:'stop'}
    },
   }),
  })
  return result.artifacts![0]
 }finally{assert.equal(calls,1,'one scheduled generation including rejected attempts')}
}

test('687 P1 single, segment and synthesis accept compact and legacy profiles on first generation',async()=>{
 for(const extra of [{},{segment:{index:0,count:2}},{drafts:[{segment:0,text:short.text,facts:{fears:facts.fears}}]}]){
  const actual=await generate(short,extra)
  assert.deepEqual(actual,await generate(full,extra))
  assert.equal(actual.id,target.id)
  assert.equal(actual.name,target.name)
  assert.equal(actual.facts.roleType,'PROTAGONIST')
  assert.equal(actual.origin,'inferred')
  assert.deepEqual(actual.evidence,[{unitId:'u',quote:source}])
  assert.deepEqual(actual.sourceUnitIds,['u'])
  assert.deepEqual(JSON.parse(actual.facts.bigFive),bigFive)
 }
})

test('687 P1 restore unambiguous misplaced fields, retain relationship details and assign only missing stage IDs',async()=>{
 const {fears,...rest}=facts
 const stages=[{name:'决心',chapterIndex:0},...facts.arcStages,{name:'抵达',chapterIndex:null}]
 const relations=[{target:'渡船人',description:'载其渡河',relation:'乘客',characterId:null},...facts.relationships,{target:'路人',description:'问路',relation:'问路者',characterId:''}]
 for(const encode of [(v:unknown)=>v,JSON.stringify]){
  const a=await generate({fears,evidence:short.evidence,facts:{text:short.text,...rest,arcStages:encode(stages),relationships:encode(relations)}})
  assert.equal(a.facts.fears,fears)
  assert.equal(a.text,short.text)
  assert.deepEqual(JSON.parse(a.facts.relationships),[{target:'渡船人',description:'载其渡河',relation:'乘客'},...facts.relationships,{target:'路人',description:'问路',relation:'问路者'}])
  const restored=JSON.parse(a.facts.arcStages) as {id:string}[]
  assert.equal(new Set(restored.map(row=>row.id)).size,4)
  assert.deepEqual(restored,[{...stages[0],id:restored[0].id},...facts.arcStages,{...stages[3],id:restored[3].id}])
 }
 const flat=await generate({text:short.text,evidence:short.evidence,...facts})
 assert.deepEqual(flat,await generate(short))
 const encoded=JSON.stringify(facts.arcStages,null,2)
 const legacy=await generate({...full,facts:JSON.stringify({...facts,arcStages:encoded})})
 assert.equal(legacy.facts.arcStages,encoded)
})

test('687 P1 broken identities, conflicting fields, malformed links and stage IDs must still fail',async()=>{
 for(const extra of [{id:'b'},{name:'合成乙'},{kind:'scene'},{origin:'source'},{id:''},{name:null},{extra:'未知'},{facts:null},
  {fears:'第二份'},{evidence:[{optionIndex:100}]},{evidence:[{unitId:'u',quote:'不是原句'}]}]){
  await assert.rejects(generate({...short,...extra}),/模型|引文/)
 }
 for(const extra of [{roleType:'SUPPORTING'},{roleType:''},{text:'另一份简介'},{extra:'其他'},{['__proto__']:'额外字段'},
  {bigFive:{...bigFive,openness:101}},{arcStages:[{id:'x',name:'决心'},{id:' x ',name:'抵达'}]},
  {arcStages:[{id:'',name:'决心'}]},{arcStages:[{description:'缺名字'}]},
  {relationships:[{target:'合成乙',description:'往来',characterId:'missing'}]},
  {relationships:[{target:' ',description:'往来',characterId:null}]},{relationships:[{target:'合成乙',description:'   '}]},
  {relationships:[{target:'合成乙',description:'往来',extra:0,characterId:''}]},
  {relationships:'[{"target":"冲突","targ\\u0065t":"合成乙","description":"同伴","characterId":null}]'},
  {arcStages:'[{"name":"冲突","name":"渡河"}]'},{beliefs:'{"values":"冲突","values":"互助"}'},
  {motivations:[{items:'[{"text":"冲突","text":"护送","importance":5}]'}]}]){
  await assert.rejects(generate({...full,facts:{...full.facts,...extra}}),/模型/)
 }
 await assert.rejects(generate({...short,facts:'{"roleType":"SUPPORTING","roleType":"PROTAGONIST","bigFive":'+JSON.stringify(bigFive)+'}'}),/模型/)
 await assert.rejects(generate({text:short.text,evidence:short.evidence},{segment:{index:0,count:2}}),/模型/)
})

test('687 P1 never infer missing identities or stage IDs outside a selected major protagonist',async()=>{
 await assert.rejects(generate(short,{depth:undefined}),/模型/)
 await assert.rejects(generate(short,{roleType:'SUPPORTING'}),/模型/)
 await assert.rejects(generate({...full,facts:{...facts,roleType:'SUPPORTING',arcStages:[{name:'渡河'}]}},{roleType:'SUPPORTING'}),/模型/)
})

test('687 P1 reject self-links and links contradicting a unique catalog name',async()=>{
 for(const [name,id] of [['合成乙','a'],['合成甲','b']]){
  await assert.rejects(generate({...short,facts:{...facts,relationships:[{target:name,characterId:id,description:'往来'}]}}),/人物关系/)
 }
})

test('690: protagonist aggregation keeps labels through binding and does not guess ambiguous targets',async()=>{
 const links=[{target:'合成乙',description:'一同渡河',relation:'同伴'},{target:'小乙',description:'偶遇',relation:'偶遇者'}]
 const result=await generate({...short,facts:{...facts,relationships:links}},{drafts:[{segment:0,text:short.text,facts:{fears:facts.fears}}]})
 assert.deepEqual(JSON.parse(result.facts.relationships),[{...links[0],characterId:'b'},links[1]])
})
