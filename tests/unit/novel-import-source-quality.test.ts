import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {test} from 'node:test'
import {buildWizardCandidates,type WizardRosterStashEntry} from '../../desktop/core/novel-import-wizard-roster'
import {createSceneIdentityLedger,appendSceneRosterBatch,planSceneCleanup,applySceneCleanup} from '../../desktop/core/novel-import-scene-identity'
import {ImportRuntimeProofTracker,importRuntimeAiCallSchema} from '../../desktop/core/novel-import-runtime-proof'
import type {ImportUnit} from '../../desktop/shared/novel-import'

const unit=(text:string):ImportUnit=>({id:'active',fileId:'working-0',start:0,end:text.length,kind:'body',text})
const book=unit('桌上的一本“航海簿”记载着航线。船长说：“收好这航海簿，别掉进水里。”隔日他翻开航海簿。')
async function items(body:ImportUnit,entries:WizardRosterStashEntry[]=[],taken=new Set<string>()){
 const {withItemEvidence}=await import('../../desktop/core/novel-import-item-evidence')
 return buildWizardCandidates('item',withItemEvidence(entries,[body]),[],[{content:body.text}],taken)
}
test('Q3: recover a handed-over document and a used token even in one chapter, retaining the exact unit',async()=>{
 const a=await items(book)
 assert.equal(a.length,1);assert.equal(a[0].name,'航海簿');assert.deepEqual(a[0].evidenceUnitIds,['active'])
 assert.deepEqual((await items(unit('他接过青羽令牌。隔日出示青羽令牌入关。'))).map(c=>c.name),['青羽令牌'])
 const guessed=unit('莫非他接过青羽令牌？青羽令牌下落不明。他收好这份心意。收好这本手册。她摘下门牌。')
 assert.deepEqual(await items(guessed),[])
 for(const text of ['传说他接过青羽令牌。有人猜测他出示青羽令牌。','如果他接过青羽令牌，就得出示青羽令牌。','他接过青羽令牌了吗？他出示青羽令牌了吗？','他没接过青羽令牌。他不曾出示青羽令牌。'])assert.deepEqual(await items(unit(text)),[])
 assert.deepEqual(await items(unit('访客随即离去。')),[])
})
test('Q3: upgrade only unambiguous item evidence without adding duplicate aliases or extra category votes',async()=>{
 const entry:WizardRosterStashEntry={name:'船长日记',aliases:['航海簿'],category:'item',important:false}
 assert.deepEqual((await items(book,[entry])).map(c=>c.name),['船长日记'])
 assert.equal(entry.important,false)
 assert.deepEqual(await items(book,[entry,{...entry,category:'concept'}]),[])
 assert.deepEqual(await items(book,[{...entry,category:'organization'}]),[])
 assert.deepEqual(await items(book,[],new Set(['航海簿'])),[])
})
test('Q3: a physical building can share its name with a group, even if the mention window only covers its name',()=>{
 function excluded(text:string){
  const u=unit(text),s={workingRevision:0,workingUnits:[u],sourceBlocks:[]},evidence={unitId:u.id,quote:'藏风社。'}
  const l=appendSceneRosterBatch(createSceneIdentityLedger(s),[{name:'藏风社',aliases:[],mentions:[{literal:'藏风社',evidence}],context:[],links:[]}],[u],s)
  const packet=planSceneCleanup(l,s,()=>true).packets[0]
  return applySceneCleanup(l,[{packet,decisions:[{index:0,action:'drop',evidence}]}],s).excluded.length
 }
 assert.equal(excluded('门楼的牌匾上写着三个大字：藏风社。'),0)
 assert.equal(excluded('门楼的牌匾上写着海棠居。他加入了藏风社。'),1)
 assert.equal(excluded('他们自称藏风社。'),1)
})
test('Q4: rejected calls distinguish structural, evidence and timeout errors without recording raw content',async()=>{
 for(const [message,failureKind] of [['引文无法定位','evidence'],['JSON 格式无效','structure'],['请求超时','timeout']]){
  const id=randomUUID(),tracker=new ImportRuntimeProofTracker(id)
  await assert.rejects(tracker.invoke({version:1,processRunId:id,sessionId:randomUUID(),operationId:randomUUID(),epoch:1,phase:'analyze',kind:'world',intent:'entity',workingRevision:0,scopeHash:'a'.repeat(64),payloadHash:'b'.repeat(64),startedAt:new Date().toISOString()},()=>Promise.reject(new Error(message+' PRIVATE'))))
  const c=importRuntimeAiCallSchema.parse(tracker.last)
  assert.equal(c.state,'settled')
  assert.equal(c.failureKind,failureKind)
  assert.ok(!JSON.stringify(c).includes('PRIVATE'))
  assert.equal(importRuntimeAiCallSchema.safeParse({...c,outcome:'fulfilled'}).success,false)
 }
})

test('Q1–Q4: current analysis requests distinguish hearsay, names and valid catalogue IDs',async()=>{
 const {importAiPrompt}=await import('../../desktop/core/novel-import-ai-payload')
 const {importBudgetProfile}=await import('../../desktop/core/novel-import-budget-policy')
 const {model}=await import('../helpers/novel-import-wizard-fixture')
 const base={semanticVersion:1 as const,phase:'analyze' as const,operationId:'synthetic',models:{text:model,review:model},executionBudget:{version:2 as const,...importBudgetProfile(model.contextWindow,2)},instruction:'',units:[book],artifacts:[]}
 const roles=importAiPrompt({...base,kind:'character',intent:'roster'})
 assert.match(roles,/核心冲突.*PROTAGONIST/)
 assert.match(roles,/称谓.*对话/)
 assert.match(importAiPrompt({...base,kind:'item',intent:'roster'}),/单章/)
 assert.match(importAiPrompt({...base,kind:'narrative'}),/旁白.*省略.*narrator/)
 assert.match(importAiPrompt({...base,kind:'theme'}),/中性称谓/)
 assert.match(importAiPrompt({...base,kind:'style',intent:undefined,executionLane:'wizard-settings-v1'}),/quote.*单元.*标点/)
 assert.match(importAiPrompt({...base,kind:'outline'}),/推测.*事实/)
})
