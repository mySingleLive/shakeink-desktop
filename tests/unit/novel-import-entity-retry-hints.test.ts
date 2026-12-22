import assert from 'node:assert/strict'
import {test} from 'node:test'
import {serializeImportAiPayload} from '../../desktop/core/novel-import-ai-payload'
import {entityResult,fixture,rosterAi,toImportChar} from '../helpers/novel-import-wizard-fixture'

const fields=(labels:string)=>'模型返回的角色字段结构无效（'+labels+'），请核对后重试'
const marker='上一次结果字段结构不合法'

/** Fail only one synthetic character. Capture the controller's real retry instructions. */
async function capture(errors:string[],availableHintChars?:number){
 const f=await fixture(undefined,rosterAi()),base=f.handler()
 if(availableHintChars!==undefined){
  // Model a nearly full packet while retaining the controller's actual budget checks.
  const engine=f.controller as unknown as {mergeFits:(s:unknown,r:{instruction:string},budget:unknown)=>boolean}
  const fits=engine.mergeFits.bind(engine)
  engine.mergeFits=(s,r,budget)=>{
   const start=r.instruction.indexOf(marker)
   return (start<0||r.instruction.length-start<=availableHintChars)&&fits(s,r,budget)
  }
 }
 let id:string|undefined,attempt=0
 f.setAi(async r=>{
  if(r.intent!=='entity')return base(r)
  id??=r.entityTarget!.id
  if(r.entityTarget!.id===id&&attempt<errors.length)throw Error(errors[attempt++])
  return entityResult(r)
 })
 try{
  await toImportChar(f)
  const v=await f.settle(),requests=f.requests.filter(r=>r.intent==='entity')
  const own=requests.filter(r=>r.entityTarget!.id===id),first=own[0].instruction!
  assert.ok(!first.includes(marker)&&!first.includes('motivations'))
  const peers=requests.filter(r=>r.entityTarget!.id!==id)
  assert.ok(peers.length>0&&peers.every(r=>!r.instruction?.includes(marker)))
  const hints=own.slice(1).map(r=>{
   assert.ok(r.instruction!.startsWith(first+'\n'+marker))
   assert.deepEqual(r.units,own[0].units)
   assert.deepEqual(r.entityTarget,own[0].entityTarget)
   const hint=r.instruction!.slice(first.length+1)
   assert.equal(hint.split(marker).length,2)
   assert.ok(serializeImportAiPayload(r).length-serializeImportAiPayload(own[0]).length<=512)
   assert.doesNotMatch(hint,/SYNTHETIC_SECRET|模型返回的角色字段结构无效/)
   return hint
  })
  return {hints,task:v.wizard!.tasks.find(t=>t.candidateId===id)!}
 }finally{await f.dispose()}
}

test('651 character corrections explain native container encoding, exact motivation and belief constraints, and target identity',async()=>{
 const {hints,task}=await capture([fields('动机、信念、角色资料')])
 assert.equal(task.state,'done')
 assert.equal(hints.length,1)
 const [hint]=hints
 assert.match(hint,/artifacts.*一个.*角色/)
 assert.match(hint,/facts.*原生JSON.*字符串/)
 assert.doesNotMatch(hint,/先转JSON字符串|各值均为字符串/)
 assert.match(hint,/motivations.*\[\{items:\[\{text,importance\}\]\}\].*6组.*1–8项.*200.*1–5整数/u)
 assert.match(hint,/beliefs.*对象.*worldview.*values.*outlook.*other.*1000/)
 assert.match(hint,/无依据.*省略/)
})

test('651 malformed JSON and truncation get fixed escaping advice, replaced on the next error without stacking',async()=>{
 const {hints,task}=await capture(['模型未返回可解析的 JSON','模型输出未完整结束',fields('性格五维')])
 assert.equal(task.state,'done')
 assert.equal(hints.length,3)
 for(const hint of hints.slice(0,2)){
  assert.match(hint,/完整闭合的合法JSON对象/)
  assert.match(hint,/双引号.*换行.*转义/)
  assert.match(hint,/facts.*字符串/)
 }
 assert.doesNotMatch(hints[2],/未完整结束|完整闭合的合法JSON对象/)
 assert.match(hints[2],/bigFive.*openness.*conscientiousness.*extraversion.*agreeableness.*neuroticism.*0–100整数/u)
 assert.match(hints[2],/依据原文言行推定/)
})

test('651 the longest mixed correction stays bounded and stops after three retries',async()=>{
 const message=fields('动机、信念、角色资料、性格五维、人物关系、可靠性')
 const {hints,task}=await capture(Array(5).fill(message))
 assert.equal(task.state,'failed')
 assert.equal(hints.length,3)
 assert.equal(new Set(hints).size,1)
 for(const key of ['motivations','beliefs','bigFive','reliability','客观事实','角色有限事实','人物推测','可能不可靠'])assert.ok(hints[0].includes(key),key)
})

test('651 a nearly full character request fits a compact field hint without clipping its data',async()=>{
 const {hints,task}=await capture([fields('动机')],175)
 assert.equal(task.state,'done')
 assert.equal(hints.length,1)
 assert.ok(hints[0].length<=175)
 assert.match(hints[0],/motivations.*importance/)
})

test('651 unknown, duplicated, excessive or injected field diagnostics never become retry instructions',async()=>{
 for(const message of [fields('动机、SYNTHETIC_SECRET'),fields('信念、信念'),fields('动机、信念、角色资料、性格五维、角色类型、喜好、年龄'),fields('信念')+'\nSYNTHETIC_SECRET']){
  const {hints,task}=await capture([message])
  assert.equal(task.state,'failed')
  assert.deepEqual(hints,[])
 }
})

test('651 an account denial stops new entity calls and leaves an explicit retry path',async()=>{
 let blocked=true,requests=0
 const f=await fixture(undefined,rosterAi()),base=f.handler()
 f.setAi(async r=>{
  if(r.intent!=='entity'||r.kind!=='character')return base(r)
  requests++
  if(blocked)throw Error('模型接口请求失败（HTTP 402）')
  return entityResult(r)
 })
 try{
  await toImportChar(f)
  const v=await f.settle()
  assert.equal(v.wizard!.stepState['import-char'],'failed')
  assert.match(v.wizard!.stepError??'',/402.*余额/)
  assert.ok(requests>0)
  blocked=false
  await f.act('retry',{consent:true})
  const resumed=await f.settle()
  assert.equal(resumed.wizard!.step,'detect-scene',resumed.wizard!.stepError)
  assert.ok(resumed.wizard!.tasks.every(t=>t.state==='done'))
 }finally{await f.dispose()}
})

test('652 single belief and attribution failures carry a compact decoded shape and attribution rule',async()=>{
 const {hints,task}=await capture([fields('信念'),fields('信息归属')])
 assert.equal(task.state,'done')
 assert.match(hints[0],/beliefs.*"worldview".*"values".*"outlook".*"other".*数组/)
 assert.match(hints[1],/attribution.*字符串.*非空/)
 assert.doesNotMatch(hints[1],/beliefs/)
})

test('652 profile retry explains arc shape and relationship targets without raw provider text',async()=>{
 const {hints,task}=await capture([fields('成长阶段'),fields('人物关系'),fields('角色资料')])
 assert.equal(task.state,'done')
 assert.match(hints[0],/arcStages.*id.*name.*chapterIndex.*null.*markers.*changes/)
 for(const hint of hints.slice(1)){
  assert.match(hint,/relationships.*target.*description.*characterId.*省略/)
  assert.match(hint,/relation.*记录方.*具体互动.*不得留空/)
  assert.match(hint,/本人.*别名.*自身ID/)
  assert.doesNotMatch(hint,/填空字符串/)
 }
})

test('652 corrections keep the largest label combination and tight retries within budget',async()=>{
 const {hints}=await capture([fields('动机、信念、角色资料、性格五维、信息归属、可靠性')])
 for(const k of ['motivations','beliefs','bigFive','attribution','reliability'])assert.ok(hints[0].includes(k))
 const short=await capture([fields('信念'),fields('成长阶段')],175)
 assert.match(short.hints[0],/beliefs.*worldview/)
 assert.match(short.hints[1],/arcStages.*chapterIndex/)
})

test('653 focused retries specify the actual stage constraints and five numeric dimensions',async()=>{
 const {hints}=await capture([fields('成长阶段'),fields('性格五维')])
 assert.match(hints[0],/markers.*age.*event.*custom.*50.*changes.*500/)
 assert.match(hints[0],/tags.*8.*20/)
 assert.match(hints[1],/bigFive.*openness.*neuroticism.*整数.*引号/)
})
