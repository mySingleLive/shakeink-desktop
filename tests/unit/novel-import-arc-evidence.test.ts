import assert from 'node:assert/strict'
import {test} from 'node:test'
import {repairArcEvidence} from '../../desktop/core/novel-import-arc-evidence'
import type {ImportArtifact} from '../../desktop/shared/novel-import'

const people=[{id:'x',name:'杜南栖',aliases:['小栖']},{id:'y',name:'辛北茗'}]
const chapters=(...texts:string[])=>texts.map(content=>({content}))
const makeCard=(...stages:object[]):ImportArtifact=>({
 id:'x',name:'杜南栖',kind:'character',origin:'inferred',schema:2,
 sourceUnitIds:['u'],evidence:[{unitId:'u',quote:'杜南栖'}],text:'合成人物资料。',
 facts:{arcStages:JSON.stringify(stages),occupation:'剧团成员',personality:'沉着'},
})
const stages=(card:ImportArtifact)=>JSON.parse(card.facts.arcStages)

test('694: keep a zero-based event anchor, including after an earlier mention of a related clue',()=>{
 const card=makeCard({id:'event',name:'发现暗号的用途',description:'在排练中发现幕后暗号的含义。',chapterIndex:3})
 const volume=chapters('杜南栖读到暗号。','辛北茗正在排练。','剧团暂停演出。','杜南栖在排练中发现幕后暗号的含义。')
 assert.equal(repairArcEvidence(card,volume,people),card)
})

const earlier={id:'before',name:'抄谱员',description:'在剧团担任抄谱员，负责整理手稿；当日请假。',chapterIndex:1,isDebut:true}
const later={id:'after',name:'成为“调音师”',description:'离开抄谱员岗位，成为调音师。',chapterIndex:3,tags:['转职']}
const other={id:'third',name:'巡演',chapterIndex:4,description:'带团远行。',markers:[{kind:'event',text:'登台'}]}
const career=makeCard(earlier,later,other)
const titles=['剧团开幕。','当天，“调音师”杜南栖请假，演出延期。','杜南栖归队。','剧团准备远行。','小栖早已成为“调音师”。','杜南栖原先是从抄谱员转来的。']

test('694: distinguish a later retrospective from the date of a role change, retain the leave as a separate fact',()=>{
 const before=structuredClone(career),volume=chapters(...titles)
 const updated=repairArcEvidence(career,volume,people)
 assert.deepEqual(stages(updated),[
  {...earlier,chapterIndex:null,description:'在剧团担任抄谱员，负责整理手稿。'},
  {...later,chapterIndex:null,description:later.description+'\n\n“调音师”杜南栖请假。'},other,
 ])
 assert.deepEqual(career,before)
 assert.equal(repairArcEvidence(updated,volume,people),updated)
})

test('694: no role correction on leave alone, a namesake, a negated or conflicting account, or evidence only after the transition',()=>{
 for(const lines of [
  titles.with(1,'杜南栖请假。'),titles.with(1,'“调音师”辛北茗请假。'),
  titles.with(1,'并非“调音师”杜南栖请假。'),titles.with(1,'“调音师”杜南栖没有请假。'),
  titles.with(4,'小栖并未成为“调音师”。'),titles.with(5,'辛北茗原先是从抄谱员转来的。'),
  titles.with(5,'杜南栖并非从抄谱员转来的。'),titles.slice(0,4),
  titles.with(1,'剧团开幕。').with(4,titles[1]).concat(titles[4]),
  titles.concat('杜南栖再次成为“调音师”。'),titles.concat('小栖从调音师转回抄谱员。'),
  titles.concat('杜南栖转任“调音师”。'),
 ]){
  assert.equal(repairArcEvidence(career,chapters(...lines),people),career)
 }
 for(const extra of [{id:'z',name:'杜南栖'},{id:'z',name:'叶青',aliases:['小栖']}]){
  assert.equal(repairArcEvidence(career,chapters(...titles),[...people,extra]),career)
 }
 const repeated=makeCard(earlier,later,other,{...later,id:'back',chapterIndex:5})
 assert.equal(repairArcEvidence(repeated,chapters(...titles),people),repeated)
})

const pay={id:'income',name:'受雇',chapterIndex:2,description:'杜南栖作为年薪约74银元8角的装订师之女暂时离家。',changes:[]}
const salary=makeCard(pay)
const family='她与女儿杜南栖住在工坊。“亡夫是位装订师，女儿长大后继承了父亲的手艺，月薪74银元8角左右。”'
const volume=(line:string)=>chapters('剧团在郊外演出。','辛北茗进城。',line)
test('694: correct only the pay period and recipient linked to the named working child',()=>{
 const before=structuredClone(salary)
 const corrected=repairArcEvidence(salary,volume(family),people)
 const expected=makeCard({...pay,description:'杜南栖作为装订师之女（本人月薪约74银元8角）暂时离家。'})
 assert.deepEqual(corrected,expected)
 assert.deepEqual(salary,before)
 assert.equal(repairArcEvidence(corrected,volume(family),people),corrected)
 const account='团长说：“'+family.replace('。“亡夫','。”\n“她的亡夫').replace('女儿长大后','女儿今年二十五岁，尚未出嫁，')
 assert.deepEqual(repairArcEvidence(salary,volume(account),people),expected)
})

test('694: a salary must match the exact sum, currency, speaker subject and chapter, without denial or ambiguity',()=>{
 for(const source of [
  family.replace('杜南栖','辛北茗'),family.replace('女儿长大后','辛北茗长大后'),
  family.replace('杜南栖','杜南栖和另一个女儿辛北茗'),family.replace('女儿杜南栖','两个女儿杜南栖和辛北茗'),
  family.replace('亡夫','另一户的亡夫'),family.replace('“亡夫','”店主接着说：“亡夫'),
  '“'+family.replace('。“亡夫','。”“亡夫'),family.replace('女儿长大后','女儿辛北茗已经成年，'),
  family.replace('女儿长大后','女儿已经成年，邻居家的孩子长大后，'),
  family.replace('女儿长大后','另一家的女儿长大后'),family.replace('月薪','邻居说自己月薪'),
  family.replace('住在工坊','及小女儿住在工坊'),
  family.replace('父亲','一位邻居'),family.replace('是位装订师','从未当过装订师'),
  family.replace('是位装订师','没当过装订师'),family.replace('父亲','母亲'),
  family.replace('杜南栖','杜南栖和辛北茗'),
  family.replace('女儿长大后','儿子长大后'),family.replace('继承','未继承'),
  family.replace('74银元','174银元'),family.replace('8角','8角5分'),family.replace('银元','铜币'),
  family.replace('月薪','月薪并非'),family.replace('月薪','据说月薪'),
  '杜南栖的父亲是装订师，月薪74银元8角。','杜南栖读报。辛北茗月薪74银元8角。',
  family+'杜南栖日薪74银元8角。',
 ])assert.equal(repairArcEvidence(salary,volume(source),people),salary,source)
 assert.equal(repairArcEvidence(salary,chapters(family,'',''),people),salary)
 assert.equal(repairArcEvidence(salary,volume(family),[...people,{id:'z',name:'杜南栖'}]),salary)
 for(const original of [{...salary,origin:'source' as const},{...salary,origin:'confirmed' as const},
   {...salary,kind:'scene' as const},makeCard({...pay,chapterIndex:null}),makeCard({...pay,chapterIndex:999})]){
  assert.equal(repairArcEvidence(original,volume(family),people),original)
 }
})

for(const [message,lines] of [
 ['leave in a question',titles.with(1,'当天，“调音师”杜南栖请假？')],
 ['a question about the new post',titles.with(4,'小栖早已成为“调音师”了吗？')],
 ['a change to a different post',titles.with(5,'杜南栖原先是从抄谱员转为舞者的。')],
] as const)test('694: preserve role stages for '+message,()=>{
 assert.equal(repairArcEvidence(career,chapters(...lines),people),career)
})

for(const [message,source] of [
 ['a question about the amount','杜南栖月薪74银元8角？'],
 ['a debunked statement','杜南栖月薪74银元8角，这消息纯属谣言。'],
 ['an intervening speaker',family.replace('住在工坊','住在工坊，隔壁店主开口')],
 ['a relative of the parent',family.replace('亡夫','亡夫的哥哥')],
 ['a longer name',family.replace('杜南栖','杜南栖梅')],
])test('694: preserve the salary for '+message,()=>{
 assert.equal(repairArcEvidence(salary,volume(source),people),salary)
})
