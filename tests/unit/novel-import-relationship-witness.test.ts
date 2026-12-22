import assert from 'node:assert/strict'
import {test} from 'node:test'
import {repairWitnessedAction} from '../../desktop/core/novel-import-relationship-witness'
import type {ImportArtifact,ImportUnit} from '../../desktop/shared/novel-import'

const observed='青衣探员和周荣在一旁看着，没有协助搜查'
const intro='紫衣探员和青衣探员随周荣来到店铺。'
const action='白衣探员翻阅了账册。'
const text=intro+action+observed+'。青衣探员询问掌柜，周荣随后离开。'
const before='周荣带头翻阅了账册并搜查'
const people=['青衣探员','周荣','白衣探员','紫衣探员','掌柜'].map((name,i)=>({id:'abcde'[i],name}))
const units=(...parts:string[]):ImportUnit[]=>parts.map((s,i)=>({id:'u'+i,fileId:'f',start:i*100,end:i*100+s.length,text:s,kind:'body'}))
function make(description=before){
 const rows=[
  {target:'周荣',characterId:'b',relation:'同事',description:'周荣递交了文书。'},
  {target:'周荣',characterId:'b',relation:'同僚',description:description+'；此后两人告别。'},
  {target:'掌柜',relation:'问询者',description:'青衣探员询问掌柜。'},
 ]
 const card:ImportArtifact={id:'a',name:'青衣探员',origin:'inferred',kind:'character',text:'执勤。',evidence:[{unitId:'u0',quote:action}],sourceUnitIds:['u0'],
  facts:{roleType:'SUPPORTING',relationships:JSON.stringify(rows)}}
 return card
}
test('692: two linked action witnesses repair a single clause without losing duplicate targets or other text',()=>{
 const card=make(),copy=structuredClone(card)
 assert.deepEqual(repairWitnessedAction(card,units(text),people),make(observed))
 assert.deepEqual(card,copy)
 const prose='紫衣探员走在前面。白衣探员并没有停止翻看图纸的动作，青衣探员解释道：\n　　“按惯例办事。”\n　　这时，周荣和年长的紫衣探员只在旁边看着，没有插言，没有协助搜查。'
 assert.deepEqual(repairWitnessedAction(make('同行的白发探员，率先跟着掌柜进屋搜查并翻看图纸'),units(prose),people),make('这时，周荣和年长的紫衣探员只在旁边看着，没有插言，没有协助搜查'))
})
test('692: untouched if negated, separate event, unrelated object, bystander only, quotation or competing evidence',()=>{
 for(const claim of ['周荣曾经带头翻阅了账册并搜查','周荣此前搜查了渡船','周荣没有搜查过账册','周荣没有翻阅了账册并搜查','周荣带头翻阅了文书并搜查','周荣参与搜查','掌柜带头翻阅了账册并搜查']){
  const card=make(claim)
  assert.equal(repairWitnessedAction(card,units(text),people),card)
 }
 const card=make()
 for(const source of [intro+'白衣探员撒谎说：“那天有很多人。'+action+observed+'。”',intro+action+'次日，'+observed+'。',
  intro+'白衣探员开始搜查。青衣探员去开门。周荣站在一旁整理衣服。',intro+action+'周荣只是站在一旁。',intro+'白衣探员没有翻阅了账册。'+observed+'。',
  intro+'白衣探员让周荣翻阅了账册。'+observed+'。',text+text,'周荣翻阅了账册。'+text]){
  assert.equal(repairWitnessedAction(card,units(source),people),card)
 }
 assert.equal(repairWitnessedAction(card,units(intro+action,observed+'。'),people),card)
})
test('692: shared aliases, unknown targets, wrong IDs and authored sources never count as independent witnesses',()=>{
 const card=make()
 const shared=people.map(p=>({...p,aliases:['老探员']}))
 assert.equal(repairWitnessedAction(card,units(text.replace('白衣探员','老探员')),shared),card)
 assert.equal(repairWitnessedAction(card,units(text),[...people,{name:'路人',id:'f',aliases:['周荣']}]),card)
 assert.equal(repairWitnessedAction(card,units(text),people.filter(p=>p.name!=='紫衣探员')),card)
 const authored={...card,origin:'source' as const}
 assert.equal(repairWitnessedAction(authored,units(text),people),authored)
 const mismatch={...card,facts:{relationships:card.facts.relationships.replaceAll('"b"','"e"')}}
 assert.equal(repairWitnessedAction(mismatch,units(text),people),mismatch)
})
test('692: keep hearsay, time shifts, qualified subjects, ambiguous aliases and references to a named third party',()=>{
 for(const prefix of ['据说','也许','三天后','白衣探员冒充','长得像']){
  const card=make()
  assert.equal(repairWitnessedAction(card,units(text.replace(observed,prefix+observed)),people),card)
 }
 const card=make('同行的白衣探员，带头翻阅了账册并搜查')
 assert.equal(repairWitnessedAction(card,units(text),people),card)
 for(const adjective of ['年轻白发','年长白色发','中年白发']){
  const ambiguous=make('同行的'+adjective+'探员，带头翻阅了账册并搜查')
  const others=people.map(p=>({...p,name:p.name.replace('白衣','白发')}))
  assert.equal(repairWitnessedAction(ambiguous,units(text.replace('白衣','白发')),others),ambiguous)
 }
 const missing=make('同行的红发探员，带头翻阅了账册并搜查')
 missing.facts.relationships=missing.facts.relationships.replaceAll('"characterId":"b",','')
 assert.equal(repairWitnessedAction(missing,units(text),[...people,{id:'f',name:'另一人',aliases:['红发探员']}]),missing)
})
