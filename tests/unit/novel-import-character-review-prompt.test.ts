import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assertImportFixedPromptReserve,importAiPrompt,REVIEW_LOCAL_EDIT,serializeImportAiPayload} from '../../desktop/core/novel-import-ai-payload'
import {createImportReviewProjection} from '../../desktop/core/novel-import-semantics'
import type {ImportAiRequest,ImportArtifact} from '../../desktop/shared/novel-import'
import {model} from '../helpers/novel-import-wizard-fixture'

const text='北岸来了一位领航员。她对同行的领航员说：“这里有暗礁。”'
const person:ImportArtifact={id:'person',kind:'character',name:'领航员',origin:'inferred',text:'在北岸会合。',sourceUnitIds:['u'],
 facts:{roleType:'SUPPORTING',sampleDialogue:'“这里有暗礁。”'},evidence:[{unitId:'u',quote:text}]}
const item:ImportArtifact={...person,id:'item',name:'罗盘',kind:'item',facts:{}}
function prompt(artifacts:ImportArtifact[],extra:Partial<ImportAiRequest>={}){
 const r:ImportAiRequest={semanticVersion:1,phase:'review',executionLane:'wizard-review-v1',operationId:'review-character',
  models:{text:model,review:model},units:[{id:'u',fileId:'f',start:0,end:text.length,text,kind:'body'}],artifacts,
  reviewProjection:artifacts.map(a=>createImportReviewProjection(a,a,{start:0,end:a.text.length})),
  instruction:'核对本段资料与正文事实',...extra}
 const data=serializeImportAiPayload(r),p=importAiPrompt(r,data)
 assertImportFixedPromptReserve(p,data)
 assert.equal(p.split(data).length,2)
 return p.split('<novel-import-data>')[0]
}

test('692 wizard chapter reviews distinguish contradictory evidence from missing context',()=>{
 for(const artifacts of [[person],[item,person]]){
  const p=prompt(artifacts)
  const review=p.split('<wizard-review-contract>')[1].split('</wizard-review-contract>')[0]
  assert.match(review,/同场.*同称谓.*行动者.*对象/)
  assert.match(review,/记录方.*目标.*方向/)
  assert.match(review,/职级.*警衔.*直属/)
  assert.match(review,/台词.*说话人.*连续原文.*不得拼接/)
  assert.match(review,/误拼.*编号异文.*不能.*反证/)
  assert.match(review,/跨章.*未提及.*反证/)
  assert.match(review,/因果.*整卡/)
  assert.match(review,/evidence.*sourceUnitIds.*元数据.*冲突/)
  assert.match(review,/只返回\{"conflicts":\[...\]\}/)
  assert.doesNotMatch(review,/missingTargets:\[|artifactEdits:\[/)
 }
})

test('692 only the wizard chapter review contract changes for character packets',()=>{
 const regular=prompt([person],{executionLane:undefined})
 assert.equal(prompt([person]).replace(/<wizard-review-contract>[^]*?<\/wizard-review-contract>\n/u,''),regular)
 for(const p of [regular,prompt([item]),prompt([person],{instruction:REVIEW_LOCAL_EDIT+'{}'})]){
  assert.doesNotMatch(p,/同场.*同称谓.*行动者|误拼.*编号异文/)
 }
})
