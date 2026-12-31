import {test} from 'node:test'
import assert from 'node:assert/strict'
import {WorldlineWork} from '../../desktop/main/novel-import-worldline'
import {IMPORT_AUTO_RETRIES,LINE_CONTENT_FILTERED} from '../../desktop/shared/novel-import-wizard'

const limit=IMPORT_AUTO_RETRIES+1
const noop=()=>{}
const ok=(n:number)=>({order:[{id:String(n),rank:0}]})
const refusal=()=>Error(LINE_CONTENT_FILTERED)
const fatal=(error:unknown)=>error instanceof Error&&error.message==='HTTP 402'

for(const stage of ['timeline','grouping'] as const)test('716 '+stage+' 过滤只隔离用尽次数的分片，后续分片继续，原顺序汇总且进度只算通过的分片',async()=>{
 const work=new WorldlineWork(noop),calls:number[]=[],held:number[][]=[],failed:number[]=[]
 const plan=Array.from({length:11},(_,n)=>[n])
 const run=()=>work.run(stage,'one',plan,noop,async ([n],track)=>{
  calls.push(n)
  const attempt=calls.filter(i=>i===n).length
  track(attempt)
  if(n===1||n===2&&attempt<limit)throw refusal()
  return stage==='timeline'?ok(n):{catalog:[],reply:{groups:[],grades:[['e1',String(n),1] as [string,string,number]]}}
 },fatal,undefined,n=>failed.push(n),rows=>held.push(rows))
 for(let i=1;i<limit;i++)await assert.rejects(run,/内容过滤/u)
 assert.ok(work.catalogueHeld)
 assert.deepEqual(held,[])
 const replies=await run()
 assert.equal(work.catalogueHeld,false)
 assert.ok(failed.every(n=>n<limit))
 assert.deepEqual(held,[[1]])
 assert.deepEqual(replies.map(r=>'order' in r?r.order[0].id:r.reply.grades[0][1]),plan.flat().filter(n=>n!==1).map(String))
 assert.deepEqual(plan.flat().map(n=>calls.filter(i=>i===n).length),[1,6,6,1,1,1,1,1,1,1,1])
 const v=work.view()!
 assert.deepEqual([v.done,v.total,v.completed,v.batches,v.active],[10,11,10,11,0])
})

test('716 受限叶段和同时失败的兄弟各自计数，重入不发已耗尽片段，切换范围清空缓存',async()=>{
 const work=new WorldlineWork(noop),held:number[][]=[],failed:number[]=[],calls:number[][]=[]
 const plan=[Array.from({length:12},(_,i)=>i)]
 const run=(key:string)=>work.run('timeline',key,plan,noop,async (rows,track)=>{
  calls.push(rows)
  if(key!=='first'){track(1);return ok(0)}
  if(rows.length===12){track(1);throw Error('模型返回结构不完整')}
  if(rows[0]===0){track(limit);throw refusal()}
  if(calls.length===3){track(2);throw Error('HTTP 429')}
  track(3);return ok(rows[0])
 },fatal,undefined,n=>failed.push(n),rows=>held.push(rows))
 await assert.rejects(run('first'),/HTTP 429/u)
 assert.deepEqual(failed,[2])
 assert.deepEqual(held,[])
 assert.deepEqual(await run('first'),[ok(6)])
 assert.deepEqual(held,[plan[0].slice(0,6)])
 assert.deepEqual(calls.map(r=>[r[0],r.length]),[[0,12],[0,6],[6,6],[6,6]])
 assert.deepEqual(await run('changed'),[ok(0)])
 assert.equal(held.length,1)
 assert.equal(calls.length,5)
})

test('716 已过滤的片段最后一次遇到网络错误，不能按内容缺口继续',async()=>{
 const work=new WorldlineWork(noop)
 let attempt=0
 const run=()=>work.run('timeline','one',[[1]],noop,async (_,track)=>{
  track(++attempt)
  throw attempt===limit?Error('HTTP 500'):refusal()
 },fatal,undefined,noop,()=>assert.fail('非过滤不能作为缺口'))
 for(let i=1;i<limit;i++)await assert.rejects(run,/内容过滤/u)
 await assert.rejects(run,/HTTP 500/u)
 assert.equal(work.view()?.done,0)
})

test('716 额度恢复首包、未实际发送或未开启自动继续时，过滤不能转为缺口',async()=>{
 for(const mode of ['credit','unsent','legacy'] as const){
  const work=new WorldlineWork(noop),calls:number[]=[]
  const fail=()=>assert.fail('未通过的请求不能解锁额度或转成缺口')
  await assert.rejects(work.run('timeline','one',[[1],[2]],noop,async ([n],track)=>{
   calls.push(n)
   if(mode!=='unsent')track(limit)
   throw refusal()
  },fatal,mode==='credit'?fail:undefined,noop,mode==='legacy'?undefined:fail),/内容过滤/u)
  if(mode==='credit')assert.deepEqual(calls,[1])
  assert.equal(work.view()?.done,0)
 }
})

test('716 过滤与额度拒绝同轮结算，以额度拒绝为准，流程不能继续',async()=>{
 const work=new WorldlineWork(noop)
 await assert.rejects(work.run('timeline','one',[[1],[2]],noop,async ([n],track)=>{
  track(n===1?limit:1)
  throw n===1?refusal():Error('HTTP 402')
 },fatal,undefined,noop,()=>assert.fail('未正常结束前不提交缺口')),/HTTP 402/u)
 assert.equal(work.view()?.done,0)
})

test('716 目录全部过滤时没有成功回复，保留全部缺口，重置后可按新进度处理同一范围',async()=>{
 const work=new WorldlineWork(noop),held:number[][]=[]
 const plan=[[1,2],[3]]
 const out=await work.run('timeline','scope',plan,noop,async (_,track)=>{
  track(limit);throw refusal()
 },fatal,undefined,noop,rows=>held.push(rows))
 assert.deepEqual(out,[])
 assert.deepEqual(held,plan)
 assert.equal(work.view()?.done,0)
 assert.equal(work.view()?.completed,0)
 work.reset()
 const fresh=await work.run('timeline','scope',plan,noop,async ([n],track)=>{
  track(1);return ok(n)
 },fatal,undefined,noop,()=>assert.fail('不应沿用旧缺口'))
 assert.deepEqual(fresh,[ok(1),ok(3)])
 assert.equal(work.view()?.done,3)
})
