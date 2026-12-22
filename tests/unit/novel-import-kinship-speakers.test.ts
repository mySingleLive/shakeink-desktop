import assert from 'node:assert/strict'
import {test} from 'node:test'
import {buildWizardCandidates} from '../../desktop/core/novel-import-wizard-roster'
import {wizardCandidateId} from '../../desktop/core/novel-import-wizard'
import type {ImportUnit} from '../../desktop/shared/novel-import'

const first='“奶奶，列车到了吗？”小禾仰头问道。'
const next='“奶奶，什么时候到？”小禾又问。'
const answer='“再过一站。”奶奶笑着答道。'
const opening='“小禾，看到站牌了吗？”一个头发花白的老妇人低声问眼前的孩子。'
const reply='“再过一站。”老妇人答道。'
function setup(text:string){
 const chapters=[{start:0,content:text}]
 const list=buildWizardCandidates('character',[{name:'小禾',aliases:['禾禾'],roleType:'PROTAGONIST'}],[],chapters)
 const units:ImportUnit[]=[{id:'u',kind:'body',start:0,end:text.length,text,fileId:'f'}]
 return {chapters,list,units}
}
test('696 dialogs add a missing kinship speaker only once, with an explicit in-scope title, type and evidence',async()=>{
 const {supplementKinshipSpeakers:add}=await import('../../desktop/core/novel-import-kinship-speakers')
 for(const text of [first+answer+next,opening+first+reply+next,first+'奶奶回答：“再过一站。”'+next,first+'“放心，奶奶会叫醒你的。”'+next]){
  const {list,chapters,units}=setup(text)
  const before=structuredClone(list)
  const got=add(list,chapters,units)
  assert.deepEqual(list,before)
  assert.deepEqual(got,[...before,{name:'奶奶',aliases:[],kind:'character',roleType:'SUPPORTING',id:wizardCandidateId('character','奶奶'),chapterCount:1,sources:['body'],sourceArtifactIds:[],selected:true,evidenceUnitIds:['u']}])
  assert.deepEqual(add(got,chapters,units),got)
 }
})
test('696 reject a bystander, mere mention, ambiguous or ungrounded response, multiple families and non-body units',async()=>{
 const {supplementKinshipSpeakers:add}=await import('../../desktop/core/novel-import-kinship-speakers')
 for(const text of [
  first+answer,first+next,first+'“你奶奶已经回家了。”售票员说。'+next,
  first+reply+next,opening+first+'“到了。”另一位老妇人回答。'+next,
  first+answer+next.replace('小禾','小云'),first+answer+next+'“奶奶，快来！”小云喊道。',
  first.replace('仰头问道','听见隔壁的声音')+answer+next.replace('又问','听见隔壁的声音'),
  '小禾回忆起奶奶，奶奶已经走了。',first+'“还早。”她答道。'+next,
 ]){
  const {list,chapters,units}=setup(text)
  assert.deepEqual(add(list,chapters,units),list,text)
 }
 const {list,chapters,units}=setup(first+answer+next)
 assert.deepEqual(add(list,chapters,[]),list)
 assert.deepEqual(add(list,[{start:0,content:first+answer},{start:(first+answer).length,content:next}],units),list)
})
test('696 protect deselections, registered aliases, named elders and existing descriptions',async()=>{
 const {supplementKinshipSpeakers:add}=await import('../../desktop/core/novel-import-kinship-speakers')
 const {list,chapters,units}=setup(opening+first+reply+next)
 for(const extra of [{name:'林清',aliases:['奶奶']},{name:'小禾的祖母',aliases:[]},{name:'老妇人',aliases:[]},{name:'小青',aliases:['小禾']}]){
  const roster=[...list,...buildWizardCandidates('character',[{...extra,roleType:'SUPPORTING'}],[],chapters)]
  assert.deepEqual(add(roster,chapters,units),roster)
 }
 list[0].selected=false
 assert.deepEqual(add(list,chapters,units),list)
})
test('696 bounded consecutive gestures and discourse particles retain the same directly addressed adult only',async()=>{
 const {supplementKinshipSpeakers:add}=await import('../../desktop/core/novel-import-kinship-speakers')
 const before='“禾禾，看到车站了吗？”一位银发的妇人坐在长椅上，抬头问身旁的孩子。'
 const child='“奶奶，那边是站台吗？”小禾托着下巴，站在台阶上好奇地问道。'
 const response='“对呀。”那位女士点点头，笑着说。'
 const after='“可是，奶奶，怎么没有车呢？”禾禾歪着头又问。'
 for(const text of [before+child+response+after,before+child+'“对呀。”“等一等。”那妇人站了起来，摆摆手解释道。'+after]){
  const {list,chapters,units}=setup(text)
  assert.equal(add(list,chapters,units)[1]?.name,'奶奶')
 }
 for(const text of [before+child+'“是的。”那位先生笑着说。'+after,before+child+'“是的。”小云回答。'+response+after,before+child+'“是的。”那位女士笑着说，另一位老妇人抢话。'+after]){
  const {list,chapters,units}=setup(text)
  assert.deepEqual(add(list,chapters,units),list)
 }
 const {list,chapters,units}=setup(before+child+response+after)
 const roster=[...list,...buildWizardCandidates('character',[{name:'银发女士',aliases:[]},{name:'年长的妇人',aliases:[]}],[],chapters)]
 assert.deepEqual(add(roster,chapters,units),roster)
})
test('696 an unnamed first answer needs an explicit later reply to the same child from the uniquely introduced speaker',async()=>{
 const {supplementKinshipSpeakers:add}=await import('../../desktop/core/novel-import-kinship-speakers')
 const opening='“嘿，小禾，看见站牌了吗？”一位中年女士坐在长椅上，问眼前的小孩。'
 const voices='“妈妈，要下车了吗？”小禾双手捂着耳朵，眨巴着眼睛问道。“还早。”\n“可是妈妈，不是到站了吗？”'
 const close='那女士站了起来，走到小禾身边，轻声解释道：“还没到。”'
 const {list,chapters,units}=setup(opening+voices+close)
 assert.equal(add(list,chapters,units)[1]?.name,'妈妈')
 for(const text of [opening+voices+close.replace('小禾','小云'),opening.replace('小禾','小云')+voices+close,
  opening+voices.replace('“还早。”','“还早。”小云答道。')+close,opening+voices+'谁也没有回答。',
  opening+voices+close.replace('那女士','售票员'),opening+voices+close.replace('那女士','另一位女士')]){
  const other=setup(text)
  assert.deepEqual(add(other.list,other.chapters,other.units),other.list,text)
 }
})
test('696 consecutive reply fragments must share the same narrative attribution, not a separate later conversation',async()=>{
 const {supplementKinshipSpeakers:add}=await import('../../desktop/core/novel-import-kinship-speakers')
 const a='“喂，小禾，车来了吗？”一位银发妇人坐在长椅上，问身旁的孩子。'
 const b='“奶奶，车还远吗？”小禾双手捂着脸，眨着眼睛问道。“不远啦。”\n“可是，奶奶，哪辆车才对？”'
 const reply='“再等等。”那妇人放下水杯，俯到小禾耳边低语：“蓝色的那辆。”'
 for(const [suffix,want] of [[reply,2],[reply.replace('小禾','小云'),1],[reply.replace('那妇人','小云回答。那妇人'),1],[reply.replace('那妇人','天色已晚。那妇人'),1],[reply.replace('那妇人','另一位妇人'),1]] as const){
  const {list,chapters,units}=setup(a+b+suffix)
  assert.equal(add(list,chapters,units).length,want,suffix)
 }
})
test('696 a question about a relative cannot supply the missing reply',async()=>{
 const {supplementKinshipSpeakers:add}=await import('../../desktop/core/novel-import-kinship-speakers')
 for(const phrase of ['“奶奶会来接我们吗？”','“奶奶会来接你吗？”','“奶奶会来接我们。”']){
  const {list,chapters,units}=setup(first+phrase+next)
  assert.deepEqual(add(list,chapters,units),list)
 }
})
test('696 the character who notices a question is not necessarily the speaker',async()=>{
 const {supplementKinshipSpeakers:add}=await import('../../desktop/core/novel-import-kinship-speakers')
 for(const label of ['小禾抬起头看见小安问道','小禾抬起头看到小安问道','小禾抬起头，听见小安问道']){
  const {list,chapters,units}=setup(first.replace('小禾仰头问道',label)+answer+next)
  assert.deepEqual(add(list,chapters,units),list)
 }
})
test('696 an explicit identity elsewhere in the selected chapters prevents a duplicate kinship card',async()=>{
 const {supplementKinshipSpeakers:add}=await import('../../desktop/core/novel-import-kinship-speakers')
 for(const evidence of ['奶奶就是林清。','祖母名叫阿清。','林清是小禾的奶奶。']){
  const {list,chapters,units}=setup(first+answer+next)
  chapters.push({content:evidence,start:chapters[0].content.length})
  list.push(...buildWizardCandidates('character',[{name:'林清',aliases:['阿清'],roleType:'SUPPORTING'}],[],chapters))
  assert.deepEqual(add(list,chapters,units),list)
 }
})
