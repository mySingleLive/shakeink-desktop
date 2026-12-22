import {test} from 'node:test'
import assert from 'node:assert/strict'
import type {ImportAiRequest,ImportSession} from '../../desktop/shared/novel-import'
import {assertOutlines,assertPreserved,localOutline,onlyTarget} from '../../scripts/recheck-import-integrity'
const unit={id:'u',start:5,end:11,text:'甲乙丙丁戊己'},other={...unit,id:'v'}
const s={chapters:[{start:0,end:8},{start:8,end:11}],workingUnits:[unit,other]} as unknown as ImportSession
test('653 outline audit distinguishes adjacent, crossing, and locally supported quotes',()=>{
 const local=(quote:string)=>localOutline(s,{facts:{chapterIndex:'1'},evidence:[{unitId:'u',quote}]})
 assert.equal(local('甲乙'),false);assert.equal(local('丙丁'),false);assert.equal(local('戊己'),true)
})
test('653 recheck refuses neighboring targets, missing or tampered units and unrelated requests',()=>{
 const req={phase:'analyze',kind:'outline',units:[unit,other],executionLane:'wizard-lines-v1',instruction:'本批目标章：[{"index":1}]'} as unknown as ImportAiRequest
 const valid=(patch:object)=>onlyTarget({...req,...patch},1,s.workingUnits!)
 assert.ok(valid({}))
 for(const patch of [{kind:'narrative'},{units:[unit]},{units:[unit,unit]},{units:[unit,{...other,text:'篡改'}]},{instruction:'本批目标章：[{"index":1},{"index":2}]'},{intent:'entity'},{executionLane:undefined}])assert.equal(valid(patch),false)
 assert.ok(valid({phase:'review',kind:undefined,units:[other],executionLane:'wizard-review-v1'}))
 assert.equal(valid({phase:'review',units:[{...other,start:4}],executionLane:'wizard-review-v1'}),false)
})

const material=(i:number,quote:string)=>({id:'o'+i,kind:'outline',origin:'inferred',name:'概要'+i,text:'正文'+i,facts:{chapterIndex:String(i)},sourceUnitIds:['u'],evidence:[{unitId:'u',quote}]})
test('653 validate exactly one adjacent chapter problem and preserve all unrelated data',()=>{
 const session={...s,artifacts:[material(0,'丁戊'),material(1,'己')],conflicts:[],decisions:[]} as unknown as ImportSession
 assert.equal(assertOutlines(session,true)?.id,'o0')
 assert.doesNotThrow(()=>assertPreserved(session,session))
 for(const quote of ['丙丁','全无','', '甲乙']){
  const changed=structuredClone(session)
  changed.artifacts[0].evidence[0].quote=quote
  assert.throws(()=>assertOutlines(changed,true))
  assert.throws(()=>assertPreserved(changed,session))
 }
 const duplicate=structuredClone(session)
 duplicate.artifacts[1].facts.chapterIndex='0'
 assert.throws(()=>assertOutlines(duplicate,true))
 duplicate.artifacts.push(duplicate.artifacts[0])
 assert.throws(()=>assertPreserved(duplicate,session))
})
