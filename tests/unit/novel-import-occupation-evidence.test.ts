import assert from 'node:assert/strict'
import test from 'node:test'
import type {ImportArtifact} from '../../desktop/shared/novel-import'
import {repairOccupationEvidence} from '../../desktop/core/novel-import-occupation-evidence'

const owner={id:'roster-a',name:'方青禾',aliases:['青禾']}
const peer={id:'roster-b',name:'乔安宁'}
const people=[owner,peer]
const card=(occupation:string):ImportArtifact=>({
 id:owner.id,name:owner.name,kind:'character',origin:'inferred',schema:2,text:'经历记载。',
 facts:{occupation,backstory:'背景原样保留。',personality:'其他字段不改。'},sourceUnitIds:['unit'],evidence:[],
})
const chapters=(...content:string[])=>content.map(content=>({content}))
const refuge='破产后暂住城北收容所'
const homeless=card('无业，'+refuge)
const lost='破产的方青禾暂住城北收容所。'
const held=card('掌柜；前商会会长；前画师')
const introduction='“乔安宁提到过我，我是布店的掌柜方青禾。”那人鞠了一躬。\n前商会会长……据说曾经还当过画师……店员向掌柜问好。'

test('694: remove only the independent employment inference when bankruptcy and shelter both have clear evidence',()=>{
 for(const [source,target] of [
  [homeless,card(refuge)],
  [card(refuge+'，无业'),card(refuge)],
  [card('前店员；无业；'+refuge),card('前店员；'+refuge)],
 ]){
  const original=structuredClone(source)
  const result=repairOccupationEvidence(source,chapters(lost),people)
  assert.deepEqual(result,target)
  assert.deepEqual(source,original)
  assert.equal(repairOccupationEvidence(result,chapters(lost),people),result)
 }
 assert.deepEqual(repairOccupationEvidence(homeless,chapters('方青禾破产后，暂住城北收容所。'),people),card(refuge))
})

test('694: explicit unemployment, ambiguous inactivity, insufficient evidence and mixed subjects preserve the field',()=>{
 for(const evidence of [
  ['方青禾离开了小店。'],['破产的方青禾在门前等候。'],['方青禾暂住城北收容所。'],
  ['城北收容所内，破产的乔安宁在门前等候。'],['破产的乔安宁带着方青禾暂住城北收容所。'],
  ['乔安宁失业后，破产的方青禾暂住城北收容所。'],['方青禾没有破产，只在城北收容所住过。'],
  [lost,'方青禾已经失业。'],[lost,'青禾丢了工作。'],[lost,'方青禾没有工作。'],
  [lost,'方青禾无事可做，整日闲逛。'],[lost+'他没有固定工作。'],[lost,'方青禾曾被解雇。'],
 ])assert.equal(repairOccupationEvidence(homeless,chapters(...evidence),people),homeless)
 for(const other of [card('无业'),card('无业游民，'+refuge),card('无业，破产'),card('暂时无业，'+refuge)]){
  assert.equal(repairOccupationEvidence(other,chapters(lost),people),other)
 }
})

test('694: a reported former role keeps its qualifier when directly attributed or anchored by self-introduction and matching position',()=>{
 const result=repairOccupationEvidence(held,chapters(introduction),people)
 assert.deepEqual(result,card('掌柜；前商会会长；据说曾是画师'))
 assert.equal(repairOccupationEvidence(result,chapters(introduction),people),result)
 for(const text of ['方青禾据说当过画师。','据说方青禾曾经是画师。','方青禾，听说他曾任画师。']){
  assert.deepEqual(repairOccupationEvidence(held,chapters(text),people),card('掌柜；前商会会长；据说曾是画师'))
 }
})

test('694: other subjects, negation, unrelated reports and direct confirmation in another chapter do not qualify the role',()=>{
 for(const body of [
  ['方青禾开门。乔安宁据说当过画师。'],['方青禾说乔安宁据说当过画师。'],
  ['方青禾据说没有当过画师。'],['方青禾据说当过画师助理。'],['方青禾据说做过学徒，后来当过画师。'],
  ['方青禾担任掌柜。\n前商会会长……据说曾经还当过画师。'],
  [introduction.replace('前商会会长','前学堂管事')],[introduction.replace('我是布店的掌柜方青禾','我是布店的掌柜乔安宁')],
  [introduction,'方青禾曾经当过画师。'],[introduction,'青禾曾是画师。'],[introduction,'方青禾没有当过画师。'],
 ])assert.equal(repairOccupationEvidence(held,chapters(...body),people),held)
})

test('694: source copies, confirmations, noncharacters and ambiguous names remain untouched',()=>{
 for(const [subject,text] of [[homeless,lost],[held,introduction]] as const){
  for(const source of [{...subject,origin:'source' as const},{...subject,origin:'confirmed' as const},{...subject,kind:'scene' as const}]){
   assert.equal(repairOccupationEvidence(source,chapters(text),people),source)
  }
  for(const conflicting of [{...peer,name:owner.name},{...peer,aliases:[owner.name]}]){
   assert.equal(repairOccupationEvidence(subject,chapters(text),[owner,conflicting]),subject)
  }
 }
})

test('694: ordinary occupations and already qualified wording skip all chapter reads',()=>{
 const never=[{get content():string{throw Error('unexpected chapter access')}}]
 for(const source of [card(''),card('画师'),card('商店的掌柜'),card('据说曾是画师'),card('传闻以前是画师'),card('无业')]){
  assert.equal(repairOccupationEvidence(source,never,people),source)
 }
})

test('694: a visitor, a different address, a rumor and a hypothetical stay are not evidence for the recorded shelter history',()=>{
 for(const text of [
  '城北收容所内，破产的方青禾只是来探访朋友。',
  '城北收容所内，破产的方青禾仅来办事，没有入住。',
  '破产的方青禾只探访过城北收容所，暂住城南收容所。',
  '方青禾破产后暂住城南收容所。','城南收容所内，破产的方青禾坐在柜台边。',
  '方青禾破产后暂住城西救济院。','听说方青禾破产后暂住城北收容所。',
  '传闻方青禾破产后暂住城北收容所。','假设方青禾破产后暂住城北收容所。',
  '如果方青禾破产后暂住城北收容所，店里的工作谁来做？',
 ])assert.equal(repairOccupationEvidence(homeless,chapters(text),people),homeless)
})

test('694: a title inside the corroborating post is not a change of speaker, but a separately named person is',()=>{
 const roster=[owner,{...peer,aliases:['会长']}]
 assert.deepEqual(repairOccupationEvidence(held,chapters(introduction),roster),card('掌柜；前商会会长；据说曾是画师'))
 assert.equal(repairOccupationEvidence(held,chapters(introduction.replace('那人鞠了一躬','乔安宁接过话头')),roster),held)
})

test('694: require a positive statement that the owner stays there, not a relative, a question or mere presence',()=>{
 for(const text of [
  '方青禾破产后，母亲暂住城北收容所。','方青禾破产后暂住城北收容所吗？',
  '城北收容所内，破产的方青禾仅来捐赠衣物。','城北收容所内，破产的方青禾正收拾行李。',
  '破产的方青禾询问母亲是否暂住城北收容所。','破产的方青禾暂住城北收容所？',
  '方青禾破产后，暂住城北收容所的是他的父亲。','方青禾破产后，暂住城北收容所的计划取消了。',
 ])assert.equal(repairOccupationEvidence(homeless,chapters(text),people),homeless)
})

test('694: denied reports and questions do not establish a past occupation even as a rumor',()=>{
 for(const text of [
  '我并没听说方青禾曾是画师。','你听说方青禾曾是画师？','你听说方青禾曾是画师吗？',
  '方青禾据说当过画师？','据说方青禾曾是画师，这是真的？','我从未听说方青禾曾是画师。',
  '我没有听说方青禾曾是画师。','并非据说方青禾曾是画师。','我不曾听说方青禾曾是画师。',
 ])assert.equal(repairOccupationEvidence(held,chapters(text),people),held)
})

test('694: a separate, named overnight witness at the same shelter can corroborate a bankruptcy record',()=>{
 const ledger='城北收容所内，破产的方青禾正在整理行李。'
 const testimony='一行人抵达城北收容所。管理员请来了昨夜睡在方青禾邻铺的住客。'
 assert.deepEqual(repairOccupationEvidence(homeless,chapters(ledger,testimony),people),card(refuge))
 for(const alternative of [
  testimony.replace('城北','城南'),testimony.replace('方青禾','乔安宁'),testimony.replace('睡在','站在'),
  testimony.replace('邻铺','母亲邻铺'),testimony.replace('。管理员','。他们又去了城南收容所。管理员'),
  testimony.replace('。管理员','。据说管理员'),testimony.replace('住客。','住客吗？'),
 ])assert.equal(repairOccupationEvidence(homeless,chapters(ledger,alternative),people),homeless)
 assert.equal(repairOccupationEvidence(homeless,chapters(ledger.replace('正在整理行李','仅来捐赠衣物'),testimony),people),homeless)
})

test('694: explicitly introduced lodging witnesses are distinct from the people summoning them',()=>{
 const roster=[owner,{...peer,aliases:['小乔']},{id:'clerk',name:'柳浩',aliases:['小柳']}]
 const ledger='城北收容所内，破产的方青禾正整理包裹。'
 const scene='一行人抵达城北收容所。'
 const testimony='小乔和小柳请来了昨夜住在方青禾邻铺的几位住客。'
 const apply=(line:string)=>repairOccupationEvidence(homeless,chapters(ledger,scene+line),roster)
 assert.deepEqual(apply(testimony),card(refuge))
 for(const invalid of [
  testimony.replace('方青禾','乔安宁'),testimony.replace('方青禾','方青禾母亲'),
  testimony.replace('方青禾','方青禾和小柳'),testimony.replace('几位住客','旧行李'),
  testimony.replace('请来了','没请来'),testimony.replace('请来了','提到一个传言：'),
  testimony.replace('请来了','身后是'),testimony.replace('昨夜','据说昨夜'),
 ])assert.equal(apply(invalid),homeless)
})
