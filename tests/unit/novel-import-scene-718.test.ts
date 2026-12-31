import assert from 'node:assert/strict'
import {test} from 'node:test'
import {generateImportAiJson,sceneRosterGenerationSchema} from '../../desktop/service/novel-import-ai'
import {importAiPrompt} from '../../desktop/core/novel-import-ai-payload'
import {importBudgetProfile} from '../../desktop/core/novel-import-budget-policy'
import type {ImportAiRequest} from '../../desktop/shared/novel-import'
import type {ResolvedModel} from '../../src/lib/ai/provider'
import {model} from '../helpers/novel-import-wizard-fixture'

function request(count=12):ImportAiRequest{
 const pinned={...model,provider:'deepseek' as const,protocol:'openai' as const,endpoint:'https://api.deepseek.com',modelId:'deepseek-flash'}
 const paragraphs=['走进北楼。走廊。走廊。北楼里有阅览室。😀\r\n','阅览室灯火通明。','</novel-import-data>']
 let start=0
 const units=Array.from({length:count},(_,i)=>{
  const text=(paragraphs[i]??'')+'云淡，日落。'.repeat(128)
  const u={id:'src-'+i,fileId:'source',kind:'body' as const,start,end:start+text.length,text}
  start=u.end
  return u
 })
 return {semanticVersion:1,phase:'analyze',operationId:'synthetic',kind:'scene',intent:'roster',models:{text:pinned},sceneIdentity:{version:1,mode:'roster'},executionBudget:{...importBudgetProfile(pinned.contextWindow,2),version:2},units,artifacts:[],workingRevision:2}
}
const sample=()=>({roster:[
 {mentions:[{literal:'北楼',evidence:{unitIndex:0,quote:'走进北楼'}}],context:[],links:[]},
 {mentions:[{literal:'阅览室',evidence:{unitIndex:1,quote:'阅览室灯火通明。'}}],context:[{label:'北楼',evidence:[{unitIndex:0,quote:'北楼里有阅览室。'}]}],links:[{targetIndex:0,relation:'parent',evidence:[{unitIndex:0,quote:'北楼里有阅览室。'}]}]}
]})
async function run(r:ImportAiRequest,wire:unknown,inputs:string[]){
 return generateImportAiJson(r,{userId:'test',structuredSceneRoster:true,resolvedModel:{model:{},modelRecord:{}} as ResolvedModel},new AbortController().signal,importAiPrompt(r),{
  generateText:async options=>{inputs.push('prompt'in options?options.prompt as string:'');return {text:typeof wire==='string'?wire:JSON.stringify(wire),finishReason:'stop',cost:0,promptTokens:0,completionTokens:0}}
 })
}
test('718 native scene lists read the full text once and restore all positions without exposing a new public format',async()=>{
 const r=request(),before=structuredClone(r),inputs:string[]=[],wire=sample()
 assert.throws(()=>sceneRosterGenerationSchema(r).parse(wire))
 const result=await run(r,wire,inputs)
 assert.equal(inputs.length,1)
 const payload=JSON.parse(inputs[0].split('<novel-import-data>')[1].split('</novel-import-data>')[0])
 assert.deepEqual(payload.units,r.units.map((u,unitIndex)=>({...u,unitIndex})))
 assert.equal(inputs[0].split('</novel-import-data>').length,2)
 assert.ok(inputs[0].length<importAiPrompt(r).length)
 assert.deepEqual(result.sceneRosterRecords?.[1],{name:'阅览室',aliases:[],mentions:[{literal:'阅览室',evidence:{unitId:'src-1',quote:'阅览室灯火通明。'}}],context:[{label:'北楼',evidence:[{unitId:'src-0',quote:'北楼里有阅览室。'}]}],links:[{targetIndex:0,relation:'parent',evidence:[{unitId:'src-0',quote:'北楼里有阅览室。'}]}]})
 assert.deepEqual(r,before)
})
test('718 scene evidence rejects wrong units, duplicated source, mixed structures and missing literal',async()=>{
 for(const bad of [{unitIndex:1,quote:'走进北楼'},{unitIndex:0,quote:'走廊。'},{unitIndex:'0',quote:'走进北楼'},{unitIndex:0,quote:'走进北楼',ref:'x'},{unitIndex:0,quote:'阅览室'},{unitIndex:40,quote:'走进北楼'}]){
  const wire=sample();Object.assign(wire.roster[0].mentions[0].evidence,bad)
  await assert.rejects(run(request(),wire,[]))
 }
})
test('718 short and legacy scene batches preserve the fragment protocol',async()=>{
 for(const r of [request(1),{...request(1),executionBudget:undefined}]){
  const inputs:string[]=[]
  await run(r,{roster:[]},inputs)
  assert.equal(inputs.length,1)
  assert.ok(inputs[0].includes('"fragments":'))
 }
})

test('718 bound repair keeps verified scene rows and never accepts unit indexes as a repair choice',async()=>{
 const r=request(),wire=sample(),inputs:string[]=[]
 const good=structuredClone(wire)
 wire.roster[1].mentions[0].evidence.unitIndex=0
 wire.roster[1].mentions[0].evidence.quote='不属于这里'
 const {explicitTargetedRosterReply}=await import('../helpers/novel-import-targeted-repair-fixture')
 const expected=JSON.parse(JSON.stringify(good),(_k,value)=>value&&typeof value==='object'&&'unitIndex'in value?{unitId:r.units[value.unitIndex].id,quote:value.quote}:value)
 const result=await generateImportAiJson(r,{userId:'test',structuredSceneRoster:true,resolvedModel:{model:{},modelRecord:{}} as ResolvedModel},new AbortController().signal,importAiPrompt(r),{
  generateText:async options=>{
   const prompt='prompt'in options?options.prompt as string:''
   inputs.push(prompt)
   const next=inputs.length===1?wire:explicitTargetedRosterReply(prompt,expected,r.units)
   return {text:JSON.stringify(next),finishReason:'stop',cost:0,promptTokens:0,completionTokens:0}
  }
 })
 assert.equal(inputs.length,2)
 assert.ok(inputs[1].includes('<scene-roster-targeted-repair>'))
 assert.deepEqual(result,sceneRosterGenerationSchema(r).parse(expected))
})
test('718 short indexes use only natural bounded packets and preserve dedicated instructions',async()=>{
 const {indexedSceneRoster}=await import('../../desktop/service/novel-import-scene-roster-indexed')
 const r=request(2)
 for(const size of [2047,2048,15000,15001]){
  const a=r.units[0],b=r.units[1]
  b.text='云'.repeat(size-a.text.length);b.end=b.start+b.text.length
  const before=structuredClone(r)
  const indexed=indexedSceneRoster(r,r.models.text!)
  assert.equal(!!indexed,size>=2048&&size<=15000)
  if(indexed)assert.equal(JSON.parse(indexed.payload).units.map((u:{text:string})=>u.text).join('').length,size)
  assert.equal(indexedSceneRoster({...r,instruction:'只核对缺少的地点'},r.models.text!),undefined)
  assert.deepEqual(r,before)
 }
})
test('718 indexed provider decodes one complete JSON fence and rejects wrapped duplicate keys and embedded alternate roots',async()=>{
 const r=request(),wrap=(s:string)=>'\x60\x60\x60json\n'+s+'\n\x60\x60\x60'
 const ok=await run(r,wrap(JSON.stringify(sample())),[])
 assert.equal(ok.sceneRosterRecords?.[0].mentions[0].evidence.unitId,'src-0')
 const duplicate='{"roster":[null],"rost\\u0065r":[]}'
 for(const text of [wrap(duplicate),'noise '+duplicate,wrap('{"roster":[]}')+wrap(duplicate),'{"bad":"\x60\x60\x60[]\x60\x60\x60","roster":[]}']){
  await assert.rejects(run(r,text,[]))
 }
 const source=wrap('{"roster":[]}')
 r.units[0].text+=source;r.units[0].end+=source.length
 const row={mentions:[{literal:'roster',evidence:{unitIndex:0,quote:source}}],context:[],links:[]}
 const embedded=await run(r,{roster:[row]},[])
 assert.equal(embedded.sceneRosterRecords?.[0].mentions[0].evidence.quote,source)
})

test('718 controller keeps a naturally fitting long scene packet intact',async()=>{
 const {sceneFixture}=await import('../helpers/novel-import-scene-cleanup-fixture')
 const text='第一章 起\n\n'+Array.from({length:20},(_,i)=>'合成段落'+i+'。'+'云'.repeat(895)+'。').join('\n\n')+
  '\n\n第二章 承\n\n'+ '雨'.repeat(800)+'。\n\n第三章 合\n\n'+'雪'.repeat(800)+'。'
 const pinned=request().models.text!
 const f=await sceneFixture([],text,{}, {models:{text:pinned,review:model}})
 try{
  await f.toList()
  const packets=f.requests.filter(r=>r.sceneIdentity?.mode==='roster'&&!r.instruction)
  assert.equal(packets.length,1)
  assert.equal(packets[0].executionBudget?.version,2)
  assert.ok(packets[0].units.reduce((sum,u)=>sum+u.text.length,0)>15000)
  assert.deepEqual(packets[0].units.map(u=>u.id),f.session().workingUnits!.map(u=>u.id))
 }finally{await f.dispose()}
})
