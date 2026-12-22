import assert from 'node:assert/strict'
import {test} from 'node:test'
import {importHash} from '../../desktop/core/novel-import'
import {reconcileWizardReferences} from '../../desktop/core/novel-import-wizard-references'
import {emptyWizardState} from '../../desktop/core/novel-import-wizard-state'
import type {ImportArtifact,ImportSession} from '../../desktop/shared/novel-import'
import type {ImportRelationship} from '../../desktop/core/novel-import-semantics'

const row=(target:string,relation='帮助',characterId?:string)=>({target,relation,description:'协助整理资料。',...(characterId?{characterId}:{})})
const actor=(name:string,links:ImportRelationship[]=[],aliases:string[]=[]):ImportArtifact=>({
 id:'key-'+name,name,kind:'character',origin:'inferred',schema:2,text:'合成资料',sourceUnitIds:['u'],evidence:[{unitId:'u',quote:name}],
 facts:{roleType:'SUPPORTING',relationships:JSON.stringify(links),aliases:JSON.stringify(aliases)}
})
function batch(artifacts:ImportArtifact[]){
 const wizard=emptyWizardState()
 wizard.step='import-char'
 wizard.tasks=artifacts.map(a=>({id:'task-'+a.id,kind:'entity',candidateId:a.id,state:'done',attempts:1}))
 return {artifacts,wizard,conflicts:[],decisions:[],chapters:[]} as unknown as ImportSession
}
const links=(s:ImportSession,index=0):ImportRelationship[]=>JSON.parse(s.artifacts[index].facts.relationships)
function settle(s:ImportSession){
 reconcileWizardReferences(s)
 const once=structuredClone(s.artifacts)
 reconcileWizardReferences(s)
 assert.deepEqual(s.artifacts,once)
}
test('695 the ordinary character path resolves both directions after the last job, before task hashes',()=>{
 const a=actor('石桥',[row('林·溪'),row('小鹿'),row('外地访客')]),b=actor('林·溪',[row(a.name)]),c=actor('南谷',[],['小鹿'])
 for(const list of [[a,b,c],[c,a,b]]){
  const s=batch(list)
  s.wizard!.tasks[2].state='running'
  reconcileWizardReferences(s)
  assert.deepEqual(s.artifacts,list)
  s.wizard!.tasks[2].state='done'
  settle(s)
  assert.deepEqual(links(s,list.indexOf(a)).map(r=>r.characterId),[b.id,c.id,undefined])
  assert.equal(links(s,list.indexOf(b))[0].characterId,a.id)
  assert.equal(links(s,list.indexOf(a))[1].target,'小鹿')
  s.artifacts.forEach((p,i)=>assert.equal(s.wizard!.tasks[i].resultSha256,importHash(p)))
 }
})
test('695 a confirmed index accepts complete names, ignores repeated aliases, and merges duplicate layers',()=>{
 const b=actor('林·溪',[],['林溪','林•溪'])
 const s=batch([actor('石桥',[row('林 溪','朋友'),row('林·溪','好友',b.id),row('林·溪','交易'),row('林')]),b])
 settle(s)
 assert.deepEqual(links(s).map(r=>[r.characterId,r.relation]),[[b.id,'好友'],[b.id,'交易'],[undefined,'帮助']])
})
test('695 official name versus alias, duplicate aliases, skipped names and preserved explicit IDs',()=>{
 const b=actor('林溪',[],['文文']),c=actor('青叶',[],['林溪','文文'])
 const s=batch([actor('石桥',[row('林溪'),row('文文'),row('林溪','求助',b.id),row('旧雨','联系','gone')]),b,c,actor('旧雨')])
 s.wizard!.candidates.character=[{id:'gone',name:'旧雨',aliases:[],selected:false,sources:['body'],sourceArtifactIds:[],kind:'character',chapterCount:1}]
 settle(s)
 assert.deepEqual(links(s).map(r=>r.characterId),[undefined,undefined,b.id,undefined])
})
test('695 keep source, mixed, locked and published fields untouched, never bind a self alias',()=>{
 for(const mode of ['source','mixed','locked','published','self']){
  const a=actor('石桥',[row(mode==='self'?'小石':'南谷')],['小石']),b=actor('南谷')
  const s=batch([a,b])
  if(mode==='source')a.origin='source'
  if(mode==='published')s.publication={} as ImportSession['publication']
  if(mode==='locked')s.semanticState={locks:[{artifactId:a.id,field:'relationships',value:a.facts.relationships}]} as ImportSession['semanticState']
  if(mode==='mixed')s.wizard!.candidates.character=[{id:a.id,name:a.name,aliases:[],selected:true,sources:['body','source'],sourceArtifactIds:[],kind:'character',chapterCount:1}]
  const before=structuredClone(s.artifacts)
  settle(s)
  if(mode==='self')assert.deepEqual(links(s),[])
  else assert.deepEqual(s.artifacts,before)
 }
})
function witness(actors:ImportArtifact[],content:string){
 const s=batch(actors)
 s.chapters=[{content}] as ImportSession['chapters']
 settle(s)
 return s
}
const claim=(target:string,relation:string,description:string)=>({target,relation,description})
test('695 exclude proven institutional subjects from individual links, never silently discard the names',()=>{
 const a=actor('流光',[claim('白鹭','压制','此前公会占据主流并压制其势力。'),claim('荷舟','威逼者','荷舟曾令流光公会低头。')])
 const b=actor('荷舟')
 const s=witness([a,b],'流光公会一直压制白鹭公会。荷舟让各国低头。后来流光公会参与推翻荷舟。')
 assert.deepEqual(links(s),[])
 assert.equal(s.wizard!.dropped.length,2)
 const direct=witness([a,b],'流光公会一直压制白鹭公会。流光压制白鹭。荷舟曾令流光公会低头。流光威逼荷舟。')
 assert.equal(links(direct).length,2)
})
test('695 a cited recollection or a planned encounter alone does not establish personal ties',()=>{
 const a=actor('山青',[claim('云溪','同僚','小川并列回忆的已故同伴群体成员。'),claim('若水','同僚','他们在港口共事。')])
 const b=actor('云溪',[claim('山青','同伴','两人同属小川口中在回忆中并列提及的已故队友。'),claim('若水','同僚','与山青同为同僚。')])
 const c=actor('若水',[claim('云溪','同僚','与山青同为同僚。')])
 const s=witness([a,b,c],'小川说：“我记得山青，也记得云溪。”')
 assert.deepEqual(links(s).map(r=>r.target),['若水'])
 assert.deepEqual(links(s,1),[])
 assert.deepEqual(links(s,2),[])
 const party=actor('秋塘',[claim('小川','聚会主人','小川计划在秋塘家的聚会上见朋友。')])
 assert.equal(links(witness([party,actor('小川')],'小川想，明天秋塘家有一场聚会。')).length,0)
 assert.equal(links(witness([party,actor('小川')],'小川想，明天秋塘家有一场聚会。后来小川出席了秋塘家的聚会。')).length,1)
})
test('695 vetoed names cannot be resolved again by passive or group normalization',()=>{
 for(const mixed of [false,true]){
  const a=actor('秋水',[row('冬雪','被利用'),row('冬雪','同僚'),row('仲夏','同僚')])
  const s=batch([a,actor('冬雪'),actor('仲夏')])
  s.wizard!.candidates.character=[{id:mixed?a.id:'skipped',name:mixed?a.name:'冬雪',selected:mixed,aliases:[],kind:'character',
   chapterCount:1,sources:mixed?['source','body']:['body'],sourceArtifactIds:[]}]
  settle(s)
  assert.equal(links(s,1).length,0)
  assert.equal(links(s,2).length,0)
  assert.equal(links(s)[0].characterId,undefined)
 }
})
test('695 a denied purchase, negated institution or subsequent invitation does not erase personal history',()=>{
 for(const [label,desc,text] of [
  ['手稿持有者','冬雪没有购得秋水手稿。','冬雪没有购得秋水手稿。'],
  ['压制','秋水为公会击败对手，压制了冬雪。','秋水公会从未压制冬雪公会。秋水压制了冬雪。'],
  ['聚会主人','秋水昨天招待冬雪，冬雪还计划再去。','昨天秋水在家招待了冬雪。明天秋水家还有一场舞会。']
 ]){
  const s=witness([actor('秋水',[claim('冬雪',label,desc)]),actor('冬雪')],text)
  assert.equal(links(s)[0]?.relation,label)
  assert.equal(links(s,1).length,0)
 }
})
test('695 historical group belief, a written work and an invitation have named participants and direction',()=>{
 const a=actor('东园',[claim('初晴','曾受信仰','初晴自述族人一脉曾经信仰东园。'),claim('雨野','手稿持有者','雨野购得东园手稿。'),claim('半夏','举办方','东园发出邀请，半夏拒绝。')])
 const s=witness([a,actor('初晴'),actor('雨野'),actor('半夏')],'初晴说：“我们曾经信仰的是东园。”雨野购得东园手稿。东园邀请半夏，半夏拒绝。')
 assert.deepEqual(links(s).map(r=>r.relation),['邀请'])
 assert.equal(links(s,1)[0].relation,'提及')
 assert.equal(links(s,2)[0].relation,'持有手稿')
 assert.ok([1,2].every(i=>links(s,i)[0].characterId===a.id))
})
test('695 distinguish a professional investigation from personal hostility and a crowd instruction from a personal request',()=>{
 const subject=actor('初晴',[claim('三川','敌人','三川随队检查初晴母亲遗体，没有外伤。'),claim('白雨','求助','白雨招呼众人并带初晴离开。')])
 const witnessCard=actor('白雨',[claim('初晴','陪同','在白雨的招呼下，初晴和众人退出房间。')])
 const s=witness([subject,actor('三川'),witnessCard],'三川仔细查看初晴母亲遗体，死亡超过一天，没有外伤。在白雨的招呼下，人们退出了初晴的家。')
 assert.deepEqual(links(s),[])
 assert.equal(links(s,1)[0].relation,'协查')
 assert.equal(links(s,2)[0].relation,'陪同')
})
test('695 keep the event while avoiding unsupported duration, conclusions and delivery guarantees',()=>{
 const a=actor('柚青',[
  claim('小禾','宿敌','小禾参与追踪与围捕。'),
  claim('老贾','儿子','其遗体在屋中被杀，死因不明；柚青被指为嫌疑人。'),
  claim('夏枝','间接付款对象','报酬由牧春转交给夏枝，作为公司的账目。')])
 const s=witness([a,actor('小禾'),actor('老贾'),actor('夏枝')],'柚青在围捕中与小禾交战。老贾没有外伤，柚青被通缉。牧春把钱交给林朵：“你拿给夏枝。”')
 assert.equal(links(s)[0].relation,'敌对')
 assert.doesNotMatch(links(s)[1].description,/被杀/)
 assert.match(links(s)[2].description,/请林朵转交给夏枝/)
 const contrary=witness([a,actor('小禾'),actor('老贾'),actor('夏枝')],'柚青与小禾是宿敌。老贾死于谋杀。牧春已直接付款给夏枝。')
 assert.equal(links(contrary)[0].relation,'宿敌')
 assert.match(links(contrary)[1].description,/被杀/)
 assert.doesNotMatch(links(contrary)[2].description,/林朵/)
})
