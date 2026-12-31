import assert from 'node:assert/strict'
import {test} from 'node:test'
import {RecognitionRun} from '../../desktop/main/novel-import-recognition'
import type {ImportSession} from '../../desktop/shared/novel-import'

const session=()=>({
 phase:'recognizing',
 files:[{id:'f',included:true}],
 units:[{id:'u1',fileId:'f'},{id:'u2',fileId:'f'},{id:'u3',fileId:'f',kind:'excluded'}],
 coverage:{classify:['u1','u2','u2','u3']},
} as unknown as ImportSession)
function structure(s:ImportSession,ids=['a','b','c','d','e']){
 Object.assign(s,{structureGrant:{hash:'scope'},structureDraft:{
  scopeHash:'scope',candidates:ids.map(id=>({id})),batches:[],
 }})
 return s.structureDraft!
}

test('C5 仅已写入的候选决定计数，重试与轮询均不虚增进度或重置等待',t=>{
 t.mock.timers.enable({apis:['Date'],now:100000})
 const s=session(),run=new RecognitionRun(s,[])
 const source=run.view(s)
 assert.equal(source.stage,'classify')
 assert.deepEqual([source.done,source.total],[2,2])
 assert.equal(source.structure,undefined)
 t.mock.timers.tick(5000)
 const draft=structure(s)
 run.update(s)
 const initial=run.view(s)
 assert.equal(initial.stage,'structure')
 assert.deepEqual(initial.structure,{done:0,total:5,retries:0})
 assert.equal(initial.lastProgressAt,Date.now())
 t.mock.timers.tick(4000)
 Object.assign(draft,{retry:{retries:1}})
 run.update(s)
 const retry=run.view(s)
 assert.deepEqual(retry.structure,{done:0,total:5,retries:1})
 assert.equal(retry.lastProgressAt,initial.lastProgressAt)
 t.mock.timers.tick(2000)
 const confirmed=Date.now()
 draft.batches.push({key:'one',unitIds:['a','b']})
 Object.assign(draft,{retry:{retries:2,lastProgressAt:confirmed}})
 run.update(s)
 const received=run.view(s)
 assert.deepEqual(received.structure,{done:2,total:5,retries:2,lastConfirmedAt:confirmed})
 assert.deepEqual([received.done,received.total],[2,2])
 assert.equal(received.lastProgressAt,confirmed)
 t.mock.timers.tick(65000)
 draft.batches.push({key:'repeat',unitIds:['a','other']})
 Object.assign(draft,{retry:{retries:3,lastProgressAt:confirmed}})
 run.update(s)
 const waiting=run.view(s)
 assert.deepEqual(waiting.structure,{done:2,total:5,retries:3,lastConfirmedAt:confirmed})
 assert.equal(waiting.lastProgressAt,confirmed)
 assert.equal(received.structure?.retries,2)
 assert.deepEqual(run.view(s),waiting)
})

test('C5 暂停或失败后仍显示已确认的卷章和时间，恢复后等待从当前请求开始',t=>{
 t.mock.timers.enable({apis:['Date'],now:100000})
 const s=session(),draft=structure(s)
 draft.batches.push({key:'one',unitIds:['a','b','c']})
 Object.assign(draft,{retry:{retries:2,lastProgressAt:63000}})
 const run=new RecognitionRun(s,[],undefined,true)
 const progress={done:3,total:5,retries:2,lastConfirmedAt:63000}
 assert.deepEqual(run.view(s).structure,progress)
 t.mock.timers.tick(5000)
 run.finish();s.phase='paused'
 const paused=run.view(s)
 t.mock.timers.tick(120000)
 assert.equal(paused.state,'paused')
 assert.deepEqual(paused.structure,progress)
 assert.deepEqual(run.view(s),paused)
 s.phase='recognizing'
 const resumed=new RecognitionRun(s,[],run,true)
 assert.equal(resumed.view(s).lastProgressAt,Date.now())
 assert.deepEqual(resumed.view(s).structure,progress)
 t.mock.timers.tick(1000)
 Object.assign(draft,{retry:{retries:3,lastProgressAt:63000}})
 resumed.update(s)
 resumed.finish(Error('请求失败'));s.phase='failed'
 assert.equal(resumed.view(s).state,'failed')
 assert.deepEqual(resumed.view(s).structure,{...progress,retries:3})
 assert.equal(resumed.view(s).elapsedMs,6000)
})

test('C5 旧草稿可还原候选计数，不虚构时间，范围不匹配或无候选时不显示百分比',()=>{
 const s=session(),run=new RecognitionRun(s,[],undefined,true)
 assert.equal(run.view(s).stage,'structure')
 assert.equal(run.view(s).structure,undefined)
 structure(s,[]);run.update(s)
 assert.equal(run.view(s).structure,undefined)
 const draft=structure(s)
 draft.batches.push({key:'old',unitIds:['a','b']})
 const reopened=new RecognitionRun(s,[],undefined,true)
 assert.deepEqual(reopened.view(s).structure,{done:2,total:5,retries:0})
 s.structureGrant!.hash='another';reopened.update(s)
 assert.equal(reopened.view(s).structure,undefined)
})

test('F5 当前批量取自实际派发，缩批重试不计入确认，提交后清空',t=>{
 t.mock.timers.enable({apis:['Date'],now:100000})
 const s=session(),draft=structure(s)
 const run=new RecognitionRun(s,[],undefined,true)
 const grantTime=run.view(s).lastProgressAt
 const pending=(count:number,retries:number)=>{
  Object.assign(draft,{retry:{modelKey:'private-model',stalled:retries,retries,pending:{count,key:'private-key'}}})
  run.update(s,true)
  return run.view(s)
 }
 const first=pending(4,0)
 assert.deepEqual(first.structure,{done:0,total:5,retries:0,pendingCount:4})
 t.mock.timers.tick(35000)
 const smaller=pending(2,1)
 assert.deepEqual(smaller.structure,{done:0,total:5,retries:1,pendingCount:2})
 assert.equal(smaller.lastProgressAt,grantTime)
 assert.equal(first.structure?.pendingCount,4)
 draft.batches.push({key:'confirmed',unitIds:['a','b']})
 Object.assign(draft,{retry:{retries:1,lastProgressAt:Date.now()}})
 run.update(s)
 assert.deepEqual(run.view(s).structure,{done:2,total:5,retries:1,lastConfirmedAt:Date.now()})
 for(const count of [0,4,1.5])assert.equal(pending(count,1).structure?.pendingCount,undefined)
})

test('F5 停止中及暂停、失败时不再将未完成的批次显示为正在核对',()=>{
 const s=session(),draft=structure(s)
 Object.assign(draft,{retry:{retries:2,pending:{count:3,key:'uncommitted'}}})
 const run=new RecognitionRun(s,[],undefined,true)
 assert.equal(run.view(s).structure?.pendingCount,undefined)
 run.update(s,true)
 assert.equal(run.view(s).structure?.pendingCount,3)
 run.stop(Error('停止'))
 assert.deepEqual(run.view(s).structure,{done:0,total:5,retries:2})
 run.finish();s.phase='paused'
 assert.equal(run.view(s).structure?.pendingCount,undefined)
 s.phase='recognizing'
 const resumed=new RecognitionRun(s,[],run,true)
 assert.equal(resumed.view(s).structure?.pendingCount,undefined)
 resumed.update(s,true)
 resumed.finish(Error('请求失败'));s.phase='failed'
 assert.deepEqual(resumed.view(s).structure,{done:0,total:5,retries:2})
})
