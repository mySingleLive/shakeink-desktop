import {test} from 'node:test'
import assert from 'node:assert/strict'
import {normalizeWizardRelationships,importRelationshipRoster} from '../../desktop/core/novel-import-relationship-roster'
import type {ImportArtifact,ImportSession} from '../../desktop/shared/novel-import'
import type {ImportRelationship as Row} from '../../desktop/core/novel-import-semantics'

function card(name:string,occupation:string,rows:Row[]=[],text=occupation):ImportArtifact{
 return {kind:'character',origin:'inferred',schema:2,id:'id-'+name,name,text,facts:{occupation,roleType:'SUPPORTING',relationships:JSON.stringify(rows)},sourceUnitIds:['unit'],evidence:[{unitId:'unit',quote:name}]}
}
const link=(target:string,relation:string,description:string,free=false):Row=>({target,relation,description,...free?{}:{characterId:'id-'+target}})
const rows=(a:ImportArtifact)=>JSON.parse(a.facts.relationships) as Row[]
const labels=(a:ImportArtifact,b:ImportArtifact)=>rows(a).filter(r=>r.characterId===b.id).map(r=>r.relation).sort()
function apply(artifacts:ImportArtifact[],content:string,lock?:ImportArtifact){
 const s={artifacts,chapters:[{content}],semanticState:{locks:lock?[{artifactId:lock.id,field:'relationships'}]:[]}} as unknown as ImportSession
 const run=()=>normalizeWizardRelationships(s,artifacts,importRelationshipRoster(s))
 run();const once=structuredClone(artifacts);run();assert.deepEqual(artifacts,once)
}
const staff=()=>[
 card('小禾','云岑名下织坊的女工',[link('云岑','雇主','小禾在云岑名下的织坊做工。'),link('阿沐','雇主管家','管家阿沐按吩咐给小禾的家人送去补偿。',true)]),
 card('云岑','织坊东家',[link('小禾','雇主','小禾是云岑名下织坊的女工。')]),
 card('阿沐','云岑的管家'),
]
const proof='小禾在云岑名下的织坊做工，领到薪水。云岑吩咐管家阿沐支付补偿，阿沐拿钱给小禾的家人。'
test('694 bind the unique named agent, preserve beneficiary and correct reciprocal employment',()=>{
 const [a,b,c]=staff()
 apply([a,b,c],proof)
 assert.deepEqual(labels(a,b),['雇员'])
 assert.deepEqual(labels(b,a),['雇主'])
 assert.deepEqual(labels(c,a),['经办补偿'])
 assert.match(rows(c)[0].description,/家人/)
})
test('694 no relink based on a common name, no job inferred from a bystander, no locked or copied field edits',()=>{
 for(const text of ['小禾与云岑经过一间织坊。','如果小禾在云岑名下的织坊做工，能领到薪水吗？','小禾没有在云岑名下的织坊做工。']){
  const list=staff(),before=structuredClone(list)
  apply(list,text);assert.deepEqual(list,before)
 }
 const [a,b,c]=staff(),other={...c,id:'different'}
 apply([a,b,c,other],proof)
 assert.equal(rows(a)[1].characterId,undefined)
 for(const copied of [true,false]){
  const list=staff()
  if(copied)list[0].origin='source'
  const before=structuredClone(list);apply(list,proof,copied?undefined:list[0]);assert.deepEqual(list,before)
 }
})
function members(){
 const desk=card('小满','棋艺俱乐部接待员',[link('初夏','同僚','同属棋艺俱乐部，小满通知初夏来客。'),link('青石','同僚','同属棋艺俱乐部，青石是会员的导师。'),link('白露','接待','为白露办理入会登记。')])
 const learner=card('初夏','棋艺俱乐部会员')
 const tutor=card('青石','棋艺俱乐部常驻导师')
 const visitor=card('白露','棋艺俱乐部会员',[link('小满','同僚','棋艺俱乐部接待员，替他登记。'),link('蓝烟','同事','两人同在报社任职。')])
 return [desk,learner,tutor,visitor,card('蓝烟','编辑')]
}
const lesson='小满在棋艺俱乐部为会员登记。她说：“青石正在讲解棋谱，你可以旁听。”白露走进教室听讲。初夏在旁听青石讲课。“你好，我是初夏。”“你好，白露。”初夏说每次听到讲解都想睡觉。'
test('694 venue staff, members and instructor do not create a phantom workplace or lose real interactions',()=>{
 const people=members(),[desk,a,b,c,co]=people
 apply(people,lesson)
 for(const person of [a,b,c,co])assert.ok(!labels(desk,person).includes('同僚'))
 assert.deepEqual(labels(c,desk),['会员'])
 assert.ok(labels(c,co).length)
 assert.deepEqual(labels(b,a),['授课'])
 assert.deepEqual(labels(b,c),['授课'])
 assert.deepEqual(labels(a,c),['结识'])
 assert.deepEqual(labels(desk,co),[])
})
test('694 scrub only matching machine inferences on review, not independent layers or quoted hearsay',()=>{
 const people=members(),[,a,b]=people
 a.facts.relationships=JSON.stringify([link('青石','同僚','与小满同为同僚。'),link('青石','交易','买下棋子。')])
 b.facts.relationships=JSON.stringify([link('初夏','同僚','与小满同为同僚。')])
 apply(people,'小满为棋艺俱乐部会员登记。初夏和青石都来了。据说青石正在讲解棋谱，初夏可能会来听课。')
 assert.deepEqual(labels(a,b),['交易'])
 assert.deepEqual(labels(b,a),[])
})
test('694 same fraud and investment evidence corroborates a role without erasing independent employment',()=>{
 for(const together of [false,true]){
  const a=card('秋芦','投资者',[link('曲尘','同僚',together?'两人同在商号任职，也是同案投资人。':'两人同为这次骗局的投资者，结伴报案。')])
  const b=card('曲尘','投资者',[link('秋芦','同案受害者','与他同因投资受骗。')])
  apply([a,b],'曲尘和秋芦一起报案，两人投资受骗，损失惨重。')
  assert.deepEqual(labels(a,b),[together?'同僚':'同案受害者'])
 }
 const a=card('秋芦','职员',[link('曲尘','同事','同为投资者。')])
 apply([a,card('曲尘','职员')],'秋芦和曲尘分别在两次投资案中受骗。')
 assert.equal(rows(a)[0].relation,'同事')
})
test('694 no role transfer to an ambiguous, full, inconsistent or protected target',()=>{
 for(const issue of ['capacity','locked','ambiguous','source','wrong-id']){
  const [a,b,c]=staff(),other=card('晴月','店主')
  if(issue==='locked'||issue==='source')c.origin=issue==='locked'?'inferred':'source'
  if(issue==='capacity')c.facts.relationships=JSON.stringify(Array.from({length:50},(_,i)=>link('访客'+i,'好友','旧识',true)))
  if(issue==='wrong-id'){const list=rows(a);list[1].characterId=other.id;a.facts.relationships=JSON.stringify(list)}
  if(issue==='ambiguous')other.facts.aliases=JSON.stringify([c.name])
  const before=rows(c)
  apply([a,b,c,other],proof,issue==='locked'?c:undefined)
  assert.ok(rows(a).some(r=>r.target===c.name))
  assert.deepEqual(rows(c),before)
  assert.equal(rows(other).length,0)
 }
})
test('694 no invented attendance from an invitation or third party',()=>{
 for(const text of ['青石正在讲解棋谱，初夏可以来旁听。','青石正在讲课，初夏没有听课。','青石在门口，初夏在旁听另一人讲课。']){
  const people=members()
  apply(people,'小满为棋艺俱乐部的会员登记。'+text)
  assert.deepEqual(labels(people[2],people[1]),[])
 }
})
test('694 reported monetary losses allow an unrelated negative clause, not a denial of the investment',()=>{
 for(const denied of [true,false]){
  const a=card('兰川','投资人',[link('嘉宁','同事','同为这次投资案的投资者。')])
  const b=card('嘉宁','投资人',[link('兰川','同案受害者','同因投资而受骗。')])
  apply([a,b],'嘉宁说：“受害者很多，我损失了三元，没有负债，兰川'+(denied?'并未':'')+'投资了四元。”')
  assert.equal(rows(a)[0].relation,denied?'同事':'同案受害者')
 }
})
test('694 only one direction is an aunt when both cards and a spoken introduction agree',()=>{
 const a=card('夏映','裁缝',[link('桃桃','姨妈','桃桃是她的外甥女。')])
 const b=card('桃桃','学生',[link('夏映','姨妈','夏映是桃桃母亲的姐姐。')])
 apply([a,b],'夏映说：“这是我的外甥女桃桃。”')
 assert.deepEqual(labels(b,a),['外甥女'])
 assert.deepEqual(labels(a,b),['姨妈'])
})
test('694 preserve another compensation record and do not upgrade questions or invitations into events',()=>{
 const people=staff(),[a,,c]=people
 c.facts.relationships=JSON.stringify([link(a.name,'经办补偿','另一笔赔款。')])
 apply(people,proof)
 const all=[...rows(a),...rows(c)].map(r=>r.description).join('')
 assert.match(all,/另一笔赔款/)
 assert.match(all,/家人/)
 const hypothetical=staff()
 apply(hypothetical,'小禾在云岑名下的织坊做工吗？')
 assert.deepEqual(labels(hypothetical[0],hypothetical[1]),['雇主'])
 for(const text of ['初夏不想听讲。','白露走进隔壁教室听讲。','初夏真的去听讲了吗？','初夏想邀请白露听讲。','第二天初夏走进教室听讲。']){
  const list=members()
  apply(list,'小满在棋艺俱乐部为初夏和白露登记会员。青石正在讲解棋谱。'+text)
  assert.deepEqual(rows(list[2]),[])
 }
})
test('694 indirect introduction requires matching kinship and unambiguous participants',()=>{
 const a=card('夏映','裁缝',[link('桃桃','姨妈','桃桃是她的外甥女，母亲是她的姐姐。')])
 const b=card('桃桃','学生',[link('夏映','姨妈','夏映是桃桃母亲的妹妹。')])
 apply([a,b],'夏映看了看门口的伙计，轻声说道：“迟到了。”\n她指着旁边的人说：“这是我的外甥女桃桃，她的母亲是我的姐姐。”')
 assert.deepEqual(labels(b,a),['外甥女'])
})
test('694 an explicit sibling order fixes a reversed explanation only for the named parent',()=>{
 for(const [account,result] of [['长姐','妹妹'],['妹妹','姐姐'],['姐姐','妹妹'],['亲人','姐姐']]){
  const a=card('夏映','裁缝',[link('桃桃','姨妈','桃桃是她的外甥女，母亲是她的'+account+'。')])
  const b=card('桃桃','学生',[link('夏映','姨妈','夏映是桃桃母亲的姐姐，常来探望。')])
  apply([a,b],'夏映说：“这是我的外甥女桃桃，她的母亲是我的'+account+'。”')
  assert.equal(rows(b)[0].description,'夏映是桃桃母亲的'+result+'，常来探望。')
 }
})
test('694 do not transfer a relative, a payment, or a victim role from a different speaker or subject',()=>{
 for(const text of ['夏映的姐姐说：“这是我的外甥女桃桃。”','夏映没说：“这是我的外甥女桃桃。”','夏映说：“这是我的外甥女桃桃红。”','假如夏映说：“这是我的外甥女桃桃。”']){
  const a=card('夏映','裁缝',[link('桃桃','姨妈','桃桃是她的外甥女。')])
  const b=card('桃桃','学生',[link('夏映','姨妈','夏映是桃桃母亲的姐姐。')])
  apply([a,b],text)
  assert.deepEqual(labels(b,a),['姨妈'])
 }
 const people=staff()
 apply(people,'阿沐拿了补偿，晴月付钱给小禾的家人。')
 assert.equal(rows(people[2]).length,0)
 for(const text of ['兰川和嘉宁一起调查投资诈骗。','兰川和嘉宁一起帮助受害者报案。','兰川和嘉宁一起投资受骗了吗？','据传兰川和嘉宁一起投资受骗。']){
  const a=card('兰川','投资人',[link('嘉宁','同事','同为这次投资案的投资者。')])
  const b=card('嘉宁','投资人',[link('兰川','同案受害者','同因投资而受骗。')])
  apply([a,b],text);assert.equal(rows(a)[0].relation,'同事')
 }
})
test('694 distinguish a quoted diagnosis from the employer and change from the amount received',()=>{
 const [a,b]=staff(),speaker=card('溪亭','顾问')
 const entry=rows(a)[0]
 entry.description+='她离开后，他称她是事故的见证人，派人去找她。'
 a.facts.relationships=JSON.stringify([entry])
 apply([a,b,speaker],proof+'云岑说：“怎么办？”\n　溪亭回答：“听我说。”\n　“小禾已经离开。她是事故的见证人。”')
 assert.match(rows(a)[0].description,/溪亭称她是事故的见证人。云岑派人去找她/)
 for(const clear of [true,false]){
  const p=card('南枝','顾客',[link('雨花','求助','她找雨花帮忙，并留下五元作小费。')])
  const q=card('雨花','店主')
  apply([p,q],clear?'南枝拿出五元递给雨花：“余下的部分就算是小费。”':'南枝另给雨花五元小费。')
  assert.match(rows(p)[0].description,clear?/支付五元，余款作为小费/:/留下五元作小费/)
 }
})
test('694 never apply body-only evidence over a mixed or author-locked profile',()=>{
 for(const condition of ['source','mixed','lock']){
  const [a,b,c]=staff(),artifacts=[a,b,c]
  if(condition==='source')a.origin='source'
  const s={artifacts,chapters:[{content:proof}],wizard:{candidates:{character:[{id:a.id,selected:true,sources:condition==='mixed'?['source','body']:['body'],sourceArtifactIds:[],aliases:[]}]}},
   semanticState:{locks:condition==='lock'?[{artifactId:a.id,field:'relationships'}]:[]}} as unknown as ImportSession
  const original=structuredClone(artifacts)
  normalizeWizardRelationships(s,artifacts,importRelationshipRoster(s))
  assert.deepEqual(artifacts,original)
 }
})

function inquest(free=false){
 const deceased=card('林澜','织工',[
  link('亭雨',free?'检验者':'检验','亭雨对她的遗体进行检验，确认死亡已超过3日。',free),
  link('墨远','调查','墨远主持现场调查，听取警员对其身份的说明，询问其女江岚的情况。',free),
  link('江岚','母亲','江岚是林澜的女儿。'),
 ],'林澜死于火灾。')
 const examiner=card('亭雨','法医',[link('林澜','检验对象','尸体由亭雨仔细检查，发现了新线索。')])
 const officer=card('墨远','调查员')
 return [deceased,examiner,officer,card('江岚','学生')]
}
const findings='亭雨说道：“死亡超过3日。”警员看着遗体道：“林澜，和女儿江岚住在这里。”\n“有江岚的资料吗？”墨远问警员。'
test('695 use the examiner and investigator as actors and combine independently supported details',()=>{
 for(const free of [true,false]){
  const group=inquest(free),[subject,examiner,officer,child]=group
  apply(group,findings)
  assert.deepEqual(labels(subject,child),['母亲'])
  assert.equal(rows(subject).length,1)
  assert.deepEqual(labels(examiner,subject),['检验'])
  assert.match(rows(examiner)[0].description,/新线索/)
  assert.match(rows(examiner)[0].description,/死亡已超过3日/)
  assert.deepEqual(labels(officer,subject),['调查'])
 }
})
test('695 no reassignment from unconfirmed, unrelated or unavailable actors',()=>{
 for(const body of [findings.replace('遗体','文件'),findings.replace('林澜','林澜儿'),findings.replace('亭雨说道','亭雨听说，别人说道').replace('墨远问','墨远的弟弟问'),
  findings.replace('超过3日','超过4日').replace('女儿江岚','女儿江澜')]){
  const group=inquest()
  apply(group,body)
  assert.equal(rows(group[0]).length,3)
 }
 for(const issue of ['locked','capacity','length','duplicate','source']){
  const group=inquest(),[subject,examiner]=group
  if(issue==='capacity')examiner.facts.relationships=JSON.stringify(Array.from({length:50},(_,i)=>link('访客'+i,'邻居','同乡',true)))
  if(issue==='length')examiner.facts.relationships=JSON.stringify([link(subject.name,'检验','旧案'.repeat(250))])
  if(issue==='duplicate')group.push({...examiner,id:'other'})
  if(issue==='source')examiner.origin='source'
  apply(group,findings,issue==='locked'?examiner:undefined)
  assert.ok(labels(subject,examiner).includes('检验'))
 }
})
test('695 a rescuer foils the captor, never rescues them, only for the same victim',()=>{
 const event='山月绑架了云铃。韩君救出了云铃。'
 for(const body of [event,'山月绑架了云铃。韩君救出了冰月。','假如山月绑架了云铃。韩君救出了云铃。','山月绑架了云铃。韩君希望救出云铃。','山月绑架了云铃。韩君救出了云铃的母亲。','山月绑架了云铃。韩君救出了云铃吗？']){
  const captor=card('山月','盗匪',[link('韩君','被营救案波及','韩君救出了被山月绑架的云铃。',true),link('云铃','绑架','山月绑架了云铃。')])
  const actor=card('韩君','捕快'),victim=card('云铃','掌柜')
  apply([captor,actor,victim],body)
  assert.deepEqual(labels(actor,captor),body===event?['挫败']:[])
  assert.equal(rows(captor).length,body===event?1:2)
  assert.deepEqual(labels(captor,victim),['绑架'])
 }
})
test('695 corroborate accounts of an abduction and a rescue across attributed sentences',()=>{
 const captor=card('山月','盗匪',[link('韩君','被救援波及','韩君与薛白救出了被山月等人绑架的云铃。'),link('云铃','绑架','山月绑架了云铃。')])
 const actor=card('韩君','捕快'),victim=card('云铃','掌柜')
 apply([captor,actor,victim],'“家人焦急万分。”\n“山月等人以云铃为目标。”\n“他们实施了绑架，将云铃关了起来。”\n“韩君和薛白接受了委托，借助同僚的帮助，合力救出了云铃。”')
 assert.deepEqual(labels(actor,captor),['挫败'])
})
test('695 preserve the original when a different body is identified or the death is denied',()=>{
 for(const content of [findings.replace('亭雨说','亭雨花说'),findings.replace('亭雨说','亭雨看向白雪，白雪说'),findings.replace('遗体','另一具遗体')]){
  const group=inquest()
  apply(group,content)
  assert.deepEqual(labels(group[0],group[1]),['检验'])
 }
 const group=inquest()
 group[0].text='林澜的母亲死于火灾，林澜并未死亡。'
 apply(group,findings)
 assert.equal(rows(group[0]).length,3)
})
test('695 rescue accounts cannot cross a later abduction or a different group of abductors',()=>{
 const group=()=>[card('山月','盗匪',[link('韩君','被营救案波及','韩君救出了被山月绑架的云铃。',true),link('云铃','绑架','山月绑架了云铃。')]),
  card('韩君','捕快'),card('云铃','掌柜')]
 for(const content of ['山月绑架了云铃。云铃已脱身。几日后，云铃再次被人劫持。韩君救出了云铃。','山月的同乡追来，以云铃为目标。他们实施了绑架，将云铃关住。韩君救出了云铃。']){
  const [a,b,c]=group()
  apply([a,b,c],content)
  assert.equal(rows(b).length,0)
 }
})
