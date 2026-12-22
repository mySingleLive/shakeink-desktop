import assert from 'node:assert/strict'
import {test} from 'node:test'
import {splitSentenceWorkingUnits} from '../../desktop/core/novel-import'
import {appearanceContext} from '../../desktop/core/novel-import-character-dialogue'
import {assertImportFixedPromptReserve,importAiPrompt,serializeImportAiPayload,type ImportPayloadRequest} from '../../desktop/core/novel-import-ai-payload'
import {fixture,source,rosterAi,entityResult,toImportChar} from '../helpers/novel-import-wizard-fixture'

const intro='第一章 码头\n那旅客一身风衣，面容模糊，拎着旧皮箱。'
const novel=intro+'雨'.repeat(999-intro.length)+'。'+'旅客回答说，自己名叫林舟。林舟上了船。'
const units=splitSentenceWorkingUnits({id:'working',text:novel}).units
const file=source(novel,'正文.txt','f-body')
const s={originalProse:novel,workingProse:novel,files:[file],units:units.map(u=>({...u,fileId:file.id})),chapters:[{id:'c',title:'码头',start:0,end:novel.length,content:novel}]}
const budget={characters:5000,maxUnits:100 as const,version:2 as const,contextWindow:16000}
test('697 a visual introduction before the first name is context only, inside the selected chapter and budget',()=>{
 const batch=[units[1]],names=['林舟']
 assert.equal(appearanceContext(s,units,batch,names,budget),units[0])
 for(const cap of [{characters:novel.length-1,maxUnits:100},{characters:5000,maxUnits:1}])assert.equal(appearanceContext(s,units,batch,names,cap),undefined)
 for(const change of [{workingProse:'已修改'},{chapters:[{...s.chapters[0],start:1000}]},{units:[s.units[1]]}])
  assert.equal(appearanceContext({...s,...change},units,batch,names,budget),undefined)
 assert.equal(appearanceContext(s,units,batch,['未登场'],budget),undefined)
 assert.equal(appearanceContext(s,units,[...batch,units[0]],names,budget),undefined)
 for(const body of [novel.replace('那旅客','那船员'),novel.replace('那旅客一身风衣，面容模糊','那码头泊船。船员双眼红').replace('旅客回答说','码头上有人回答说'),novel.replace('面容模糊','不紧不慢').replace('风衣','货物')]){
  const chunks=splitSentenceWorkingUnits({id:'working',text:body}).units
  assert.equal(appearanceContext({...s,originalProse:body,workingProse:body,units:chunks.map(u=>({...u,fileId:file.id}))},chunks,[chunks[1]],names,budget),undefined)
 }
})
test('697 the character controller includes late naming context while keeping evidence with the actual character',async()=>{
 const f=await fixture([file],rosterAi()),base=f.handler()
 f.setAi(async r=>r.intent==='entity'?entityResult(r):base(r))
 try{
  await toImportChar(f);await f.settle()
  const calls=f.requests.filter(r=>r.intent==='entity'&&r.kind==='character')
  assert.equal(calls.length,1)
  assert.equal(calls[0].units.length,2)
  assert.match(calls[0].instruction!,/仅作上下文/u)
  assert.ok(calls[0].entityTarget?.evidenceOptions?.every(e=>e.quote.includes('林舟')))
 }finally{await f.dispose()}
})
test('697 analyze at the original time of each action, including transfer, manufacture, and first appearance',()=>{
 const input:ImportPayloadRequest={semanticVersion:1,phase:'analyze',units:[units[1]],artifacts:[],workingRevision:0,executionBudget:budget}
 const check=(r:ImportPayloadRequest,words:string[])=>{
  const payload=serializeImportAiPayload(r),p=importAiPrompt(r)
  assertImportFixedPromptReserve(p,payload)
  assert.equal(p.split(payload).length,2)
  const fixed=p.split('<source-continuity>')[1]?.split('</source-continuity>')[0]
  for(const word of words)assert.ok(fixed?.includes(word),word)
 }
 for(const roleType of ['SUPPORTING','PROTAGONIST'] as const)check({...input,kind:'character',intent:'entity',entityTarget:{id:'c',aliases:[],roleType,depth:'major'}},['首次登场','五官','称谓','转述','年龄段'])
 check({...input,kind:'item',intent:'entity',entityTarget:{id:'i',aliases:[]}},['形成过程','外形','推测'])
 for(const kind of ['narrative','outline','worldline'] as const)check({...input,kind,executionLane:'wizard-lines-v1'},['计划','实施','称谓'])
 check({...input,intent:'touches'},['计划','实施'])
 check({...input,kind:'trope',executionLane:'wizard-settings-v1'},['人称','称谓'])
 check({...input,kind:'theme',themeProfile:true},['计划','实施'])
 for(const off of [{...input,sharedSource:{version:1 as const,windows:[{index:0,unitIds:[units[1].id]}],extraUnitIds:[]},intent:'roster' as const,kind:'character' as const},{...input,intent:'roster' as const,kind:'character' as const},{...input,phase:'classify' as const}])
  assert.doesNotMatch(importAiPrompt(off),/source-continuity/)
})

test('697 both roster layouts distinguish an evidenced alias from another physical copy',()=>{
 const input:ImportPayloadRequest={semanticVersion:1,phase:'analyze',intent:'roster',kind:'item',units:[units[1]],artifacts:[],workingRevision:0,executionBudget:budget}
 const sharedSource={version:1 as const,windows:[{index:0,unitIds:[units[1].id]}],extraUnitIds:[]}
 for(const r of [input,{...input,sharedSource}]){
  const payload=serializeImportAiPayload(r),prompt=importAiPrompt(r)
  assert.equal(prompt.split(payload).length,2)
  assert.equal(prompt.split('<item-identity>').length,2)
  assert.ok(prompt.includes('同种多件'))
  assert.ok(prompt.includes('原文称呼可区分'))
  assert.ok(prompt.includes('仅凭名称后缀'))
  assert.ok(prompt.includes('连续交接'))
  assert.ok(prompt.includes('独立实物'))
  assertImportFixedPromptReserve(prompt,payload)
  for(const off of [{...r,kind:'character' as const},{...r,executionBudget:undefined}])
   assert.doesNotMatch(importAiPrompt(off),/item-identity/u)
 }
})
