import { test } from 'node:test'
import assert from 'node:assert/strict'
const {counts,feed,reason}=require('../../scripts/observe-import-volume.cjs')
test('651 keeps only usage from a fragmented stream and preserves missing fields',()=>{
 const t={decoder:new TextDecoder(),line:'',tokens:null}
 const frame='data: {"message":"synthetic"}\n\ndata: {"usage":{"prompt_tokens":571,"prompt_cache_hit_tokens":400,"completion_tokens":51,"completion_tokens_details":{"reasoning_tokens":40}}}\r\n\r\ndata: [DONE]\n'
 for(const b of Buffer.from(frame))feed(t,Uint8Array.of(b))
 assert.deepEqual(t.tokens,{input:571,output:51,miss:171,hit:400})
 assert.equal(counts({prompt_tokens:2}),null)
 assert.equal(counts({prompt_tokens:2,completion_tokens:3}).miss,null)
 assert.equal(reason('untrusted message value'),'other')
 assert.equal(reason('模型接口请求失败（HTTP 503）'),'HTTP503')
})
test('651 captures Responses usage once across fragmented response.completed events',()=>{
 const t={decoder:new TextDecoder(),line:'',tokens:null}
 const usage={input_tokens:501,input_tokens_details:{cached_tokens:117},output_tokens:42}
 const frame='event: response.completed\ndata: '+JSON.stringify({type:'response.completed',response:{usage}})+'\r\n\r\n'
 for(const b of Buffer.from(frame))feed(t,Uint8Array.of(b))
 assert.deepEqual(t.tokens,{input:501,output:42,hit:117,miss:384})
 assert.equal(counts({input_tokens:1,output_tokens:1,input_tokens_details:{cached_tokens:10}}),null)
})
test('651 the ledger distinguishes lost receipts, corrections and task retries when ticks lag the worker',()=>{
 const {summarize}=require('../../scripts/report-import-volume.cjs')
 const events=[
  {event:'begin',step:'entry'},
  {event:'operation',op:1,kind:'scene',intent:'entity'},
  {event:'http',seq:1,op:1},
  {event:'tick',step:'import-scene'},
  {event:'returned',seq:1,op:1,tokens:null},
  {event:'settled',op:1,error:'format'},
  {event:'task',step:'import-scene',i:0,state:'failed',attempts:4},
  {event:'manual',step:'import-scene',action:'failed'},
  {event:'task',step:'import-scene',i:0,state:'done',attempts:5},
  {event:'tick',step:'verify'},
  {event:'operation',op:2},
  {event:'http',op:2,seq:2},
  {event:'returned',op:2,seq:2,tokens:{hit:1000000,miss:0,input:1000000,output:0}},
  {event:'settled',op:2},
 ].map((e,at)=>({...e,at}))
 const [,scene,verify]=summarize(events.reverse())
 assert.deepEqual([scene.calls,scene.errors,scene.known,scene.fee,scene.auto,scene.retry,scene.done],[1,1,0,null,4,1,1])
 assert.equal(verify.fee,0.02)
})
test('652 a billing pause is separate from actual run time, and rejected commands do not resume work',()=>{
 const {summarize}=require('../../scripts/report-import-volume.cjs')
 const [line,next]=summarize([
  {event:'tick',step:'worldline',at:100},
  {event:'attention',step:'worldline',at:500,error:'HTTP402'},
  {event:'manual',step:'worldline',action:'retry',at:600},
  {event:'rejected',step:'worldline',at:610},
  {event:'manual',step:'worldline',action:'redetect',at:10600},
  {event:'tick',step:'worldline',at:10800},
  {event:'tick',step:'narrative',at:11000},
  {event:'attention',step:'narrative',at:11100,error:'format'},
  {event:'manual',step:'narrative',action:'redetect',at:11200},
  {event:'tick',step:'outline',at:11500}
 ])
 assert.deepEqual([line.ms,line.pausedMs,line.manualRetries],[800,10100,1])
 assert.deepEqual([next.ms,next.pausedMs,next.manualRetries],[500,0,1])
})

test('652 an interleaved rejection neither ends the balance wait nor adds manual task retries',()=>{
 const {summarize,reportFields}=require('../../scripts/report-import-volume.cjs')
 const step='import-scene'
 const [row]=summarize([
  {event:'tick',step,at:0},
  {event:'task',step,i:1,state:'failed',attempts:4,at:10},
  {event:'task',step,i:2,state:'failed',attempts:4,at:20},
  {event:'attention',step,error:'HTTP402',at:30},
  {event:'manual',step,action:'failed',at:40},
  {event:'tick',step,at:41},
  {event:'operation',op:1,kind:'scene',intent:'entity',at:42},
  {event:'http',op:1,seq:1,at:43},
  {event:'returned',seq:1,tokens:null,at:44},
  {event:'settled',op:1,at:45},
  {event:'rejected',step,at:46},
  {event:'attention',step,error:'HTTP402',at:50},
  {event:'manual',step,action:'failed',at:70},
  {event:'rejected',step:'worldline',at:75},
  {event:'tick',step,at:80},
  {event:'task',step,i:1,state:'done',attempts:4,at:90},
  {event:'task',step,i:2,state:'done',attempts:5,at:92},
  {event:'tick',step:'verify',at:100},
 ].reverse())
 assert.deepEqual([row.start,row.ms,row.pausedMs,row.manualRetries],[0,60,40,1])
 assert.deepEqual([row.retry,row.auto,row.done,row.http],[2,7,2,1])
 assert.deepEqual(reportFields(row),[step,'0.06',1,0,0,1,1,0,'unknown',7,2,2,0,2,0,'0/0/0/0/1/1/0/0','pausedMs=40','manualRetries=1'])
})

test('652 repeated visits and an open billing wait charge each observed millisecond to just one step',()=>{
 const {summarize}=require('../../scripts/report-import-volume.cjs')
 const step='worldline'
 const [line,next]=summarize([
  {event:'tick',step,at:0},
  {event:'attention',step,error:'HTTP402',at:10},
  {event:'tick',step,at:20},
  {event:'tick',step:'narrative',at:30},
  {event:'recheck',step,at:50},
  {event:'attention',step,error:'HTTP402',at:60},
  {event:'manual',step,action:'repair',at:70},
  {event:'tick',step,at:80},
  {event:'attention',step,error:'HTTP402',at:90},
  {event:'manual',step,action:'retry',at:100},
  {event:'rejected',step,at:105},
  {event:'tick',step,at:120},
 ])
 assert.deepEqual([line.ms,line.pausedMs,line.manualRetries],[40,60,1])
 assert.deepEqual([next.ms,next.pausedMs,next.manualRetries],[20,0,0])
 assert.equal(line.ms+line.pausedMs+next.ms+next.pausedMs,120)
})

test('652 a new decision closes the previous command, accepted skip resumes without counting a retry',()=>{
 const {summarize,reportFields}=require('../../scripts/report-import-volume.cjs')
 const step='worldline'
 const [row]=summarize([
  {event:'tick',step,at:0},
  {event:'manual',step,action:'redetect',at:100},
  {event:'manual',step,action:'retry',at:200},
  {event:'rejected',step,at:250},
  {event:'manual',step,action:'repair',at:300},
  {event:'attention',step,error:'HTTP402',at:500},
  {event:'rejected',step,at:550},
  {event:'manual',step,action:'skip',at:1500},
  {event:'complete',at:2000},
 ])
 assert.deepEqual([row.ms,row.pausedMs,row.manualRetries],[1000,1000,2])
 assert.deepEqual(reportFields(row),[step,'1.00',0,0,0,0,0,0,'0.00000','pausedMs=1000','manualRetries=2'])
})

test('652 gateway retries are additional starts within each operation, even with a local failure',()=>{
 const {summarize}=require('../../scripts/report-import-volume.cjs')
 const [row]=summarize([
  {event:'tick',step:'verify',at:0},
  {event:'operation',op:1,at:1},{event:'settled',op:1,error:'budget',at:2},
  {event:'operation',op:2,at:3},{event:'http',op:2,seq:1,at:4},{event:'returned',seq:1,at:5},
  {event:'http',op:2,seq:2,at:6},{event:'returned',seq:2,at:7},{event:'settled',op:2,at:8}
 ])
 assert.equal(row.extra,1)
 assert.equal(row.http,2)
 assert.equal(row.calls,2)
 assert.equal(row.errors,1)
})

test('652 the publication receipt stops the step clock before polling and cold reopening',()=>{
 const {summarize}=require('../../scripts/report-import-volume.cjs')
 const [row]=summarize([
  {event:'tick',step:'done',phase:'publishing',at:0},{event:'tick',step:'done',phase:'completed',at:500},
  {event:'view',step:'done',phase:'completed',at:900},{event:'complete',at:901},{event:'verified',at:8000}
 ])
 assert.equal(row.ms,500)
})

test('653 separates operator waits, retries and unique retried tasks without treating a rejected command as a retry',()=>{
 const {summarize}=require('../../scripts/report-import-volume.cjs')
 const step='import-char'
 const [row]=summarize([
  {event:'tick',step,at:0},{event:'task',step,i:1,state:'failed',attempts:4,at:100},
  {event:'attention',step,error:'format',at:101},
  {event:'manual',step,action:'failed',at:111},{event:'rejected',step,at:112},
  {event:'manual',step,action:'failed',at:121},
  {event:'task',step,i:1,state:'failed',attempts:8,at:200},
  {event:'attention',step,error:'format',at:200},{event:'manual',step,action:'failed',at:250},
  {event:'task',step,i:1,state:'done',attempts:9,at:300},{event:'task',step,i:2,state:'done',attempts:1,at:300},
  {event:'attention',step,error:'HTTP402',at:301},{event:'manual',step,action:'next',at:401},
  {event:'tick',step:'done',phase:'completed',at:500},
 ])
 assert.deepEqual([row.ms,row.pausedMs,row.operatorMs],[400,100,70])
 assert.deepEqual([row.auto,row.retry,row.autoTasks,row.retryTasks,row.manualRetries],[8,2,2,1,2])
})

test('653 compares every stage and keeps partly known versus entirely missing costs distinct',()=>{
 const {comparisonCsv}=require('../../scripts/compare-import-volume.cjs')
 const row={step:'import-scene',ms:2300,operatorMs:300,pausedMs:0,calls:5,errors:2,cancel:0,http:6,known:0,fee:null,taskCount:4,initial:3,firstFailed:1,firstUnknown:0,done:4}
 const csv=comparisonCsv([row],[{...row,known:5,fee:1.25}]).trim().split('\n')
 assert.equal(csv.length,28)
 assert.match(csv[12],/40.00%,40.00%,2.300,2.300,2.000,2.000,未知,1.25000000,6,1,/)
 assert.match(csv[12],/25.00%,25.00%/)
 assert.match(csv[13],/未观测/)
})

test('653 tasks with no observed outcome do not become first attempt failures',()=>{
 const {summarize}=require('../../scripts/report-import-volume.cjs')
 const step='import-world'
 const [row]=summarize([{event:'tick',step,at:0},...['waiting','running','skipped','done','done','failed','skipped'].map((state,i)=>({
  event:'task',step,i,state,attempts:[0,0,0,0,2,4,4][i],at:i+1,
 }))])
 assert.equal(row.taskCount,7)
 assert.deepEqual([row.initial,row.firstFailed,row.firstUnknown],[1,3,3])
})
test('653 stale revision ends a quota pause and ignored input does not end operator wait',()=>{
 const {summarize}=require('../../scripts/report-import-volume.cjs')
 const step='import-world'
 const [row]=summarize([
  {event:'tick',step,at:0},{event:'attention',step,error:'HTTP402',at:30},{event:'stale',step,at:100},
  {event:'tick',step,at:120},{event:'attention',step,error:'format',at:150},
  {event:'manual',step,action:'other',at:180},{event:'manual',step,action:'failed',at:210},
  {event:'tick',step:'done',phase:'completed',at:230},
 ])
 assert.deepEqual([row.pausedMs,row.ms,row.operatorMs,row.manualRetries],[70,160,60,1])
})
