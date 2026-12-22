import assert from 'node:assert/strict'
import {test} from 'node:test'
import {correctRelationshipAccounts as correct} from '../../desktop/core/novel-import-relationship-accounts'
import type {RelationPerson} from '../../src/lib/relationship-rules'

const pairs=[
 ['投诉','青禾说被她烦透了，她曾斥责警方，扬言控告。','查问','本案中负责查问，被冬青反复斥责，向同事说自己被冬青烦透了。',
  '小青说：“我被冬青烦透了。”冬青喊道：“我要控告你们渎职！”','投诉','小青查问了冬青。'],
 ['办案','负责青禾死亡案的现场调查，先到现场。','调查','冬青负责青禾死亡案的调查，后来又找到了物证。',
  '冬青负责调查青禾死亡案。','调查','青禾调查了冬青。'],
 ['求助','冬青指定请小青帮忙，后来当面致谢。','求助','求助者，青禾救了冬青，后者前来感谢。',
  '冬青说：“我想请青禾帮我送信。”','求助','青禾也向冬青求助。'],
 ['搭话','听见青禾谈论点心，主动靠近推荐了自己的糕点。','咨询','青禾讲起点心时，冬青插话推荐糕点，青禾因此放心。',
  '冬青进门，听见了青禾的描述。“我推荐你去街角。”冬青轻声推荐道。青禾放心了。','推荐','青禾向冬青咨询过。'],
]
function pair([label,description,other,detail]:string[]):RelationPerson[]{
 return [
  {id:'a',name:'冬青',rows:[{name:label,item:{target:'青禾',characterId:'b',description}}]},
  {id:'b',name:'青禾',aliases:['小青'],rows:[{name:other,item:{target:'冬青',characterId:'a',description:detail}}]},
 ]
}
for(const data of pairs){
 const [first,description,second,detail,body,expected,counter]=data
 test('695 reconcile one witnessed action '+first+'/'+second,()=>{
  const original=pair(data),before=structuredClone(original)
  const result=correct(original,[body],new Set())
  assert.deepEqual(original,before)
  assert.deepEqual(result[0].rows.map(r=>r.name),[expected])
  assert.deepEqual(result[1].rows,[])
  assert.ok(result[0].rows[0].item.description.includes(description))
  if(first!=='投诉')assert.ok(result[0].rows[0].item.description.includes(detail))
  assert.deepEqual(correct(result,[body],new Set()),result)
  assert.deepEqual(correct([...original].reverse(),[body],new Set()),[...result].reverse())
 })
 test('695 do not collapse uncertain or reciprocal '+first+'/'+second,()=>{
  for(const evidence of ['', '如果'+body,'据说'+body,'并非'+body,body+counter]){
   const original=pair(data)
   assert.deepEqual(correct(original,[evidence],new Set()),pair(data))
  }
  for(const change of ['mixed','locked','unbound','wrong','ambiguous','other','duplicate','conditional','paired']){
   const original=pair(data),[a,b]=original
   if(change==='locked')b.locked=true
   if(change==='unbound')delete b.rows[0].item.characterId
   if(change==='wrong')b.rows[0].item.target='陌生人'
   if(change==='ambiguous')original.push({id:'c',name:'新叶',aliases:[b.name],rows:[]})
   if(change==='other')original.push({id:'c',name:'青禾',rows:[]})
   if(change==='duplicate')a.rows.push(structuredClone(a.rows[0]))
   if(change==='conditional')b.rows[0].item.description='假如'+detail
   if(change==='paired')a.rows[0].pair='existing'
   const before=structuredClone(original)
   assert.deepEqual(correct(original,[body],new Set(change==='mixed'?['a']:[])),before)
  }
 })
}
test('695 preserve overlong accounts and contradictory text',()=>{
 for(const text of ['另有约定。'.repeat(95),'青禾也向冬青求助。']){
  const people=pair(pairs[2]);people[1].rows[0].item.description+=text
  const before=structuredClone(people)
  assert.deepEqual(correct(people,[pairs[2][4]],new Set()),before)
 }
})
test('695 a separate duty assignment and the investigator at the scene need one chapter and a death report',()=>{
 const report='检查报告显示，青禾死亡在昨天中午。'
 const task='同事说：“这件事情也由冬青负责。”'
 const site='“这就是发现青禾尸体的地点。”冬青停在门外。'
 const original=pair(pairs[1])
 const actual=correct(original,[report+'检查是否有收获尚不可知。'+task+site],new Set())
 assert.equal(actual[0].rows[0].name,'调查')
 for(const chapters of [[report,task+site],[report+task,site],[report+task],[report+site],
  [report+'假如'+task+site],[report+task+'如果'+site],[report+task.replace('负责。','负责吗？')+site]]){
  assert.deepEqual(correct(original,chapters,new Set()),original)
 }
})
test('695 do not confuse the speaker with relatives or denied speech',()=>{
 for(const prefix of ['冬青的父亲','冬青从未','冬青没有','冬青假装','冬青并不']){
  const original=pair(pairs[2])
  assert.deepEqual(correct(original,[pairs[2][4].replace('冬青',prefix)],new Set()),original)
 }
})
test('695 a subsequent question about the cause does not put the investigation itself in doubt',()=>{
 const original=pair(pairs[1])
 original[0].rows[0].item.description+='事后追问意外是否与死因有关。'
 const result=correct(original,[pairs[1][4]],new Set())
 assert.equal(result[0].rows[0].name,'调查')
 assert.ok(result[0].rows[0].item.description.includes('事后追问'))
})
test('695 echoed complaint is tied to the named speaker and the same reported action',()=>{
 const variation=pairs[0].map(s=>s.replaceAll('烦透了','责备过'))
 const input=pair(variation)
 assert.deepEqual(correct(input,[variation[4]],new Set())[1].rows,[])
 for(const text of [pairs[0][4],variation[4].replace('小青','小青的哥哥'),variation[4].replace('小青','小青梅')]){
  assert.deepEqual(correct(input,[text],new Set()),input)
 }
})
test('695 either side may be an explicit requester and a similarly named bystander does not establish a request',()=>{
 const input=pair(pairs[2])
 for(const text of ['冬青年说：“我想请青禾帮我送信。”',pairs[2][4]+'青禾说：“我也想请冬青帮我买茶。”']){
  assert.deepEqual(correct(input,[text],new Set()),input)
 }
})
