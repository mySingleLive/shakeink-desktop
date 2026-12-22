// Read numerical audit events only. Costs assume CNY per million, DeepSeek Flash off-peak.
// The model and tariff window must be checked for each run before using this report.
const {readFileSync}=require('node:fs')
function summarize(events){
 const ordered=[...events].sort((a,b)=>a.at-b.at)
 const starts=new Map(),commands=new Map(),rejected=new Set()
 // Worker traffic and ticks may interleave a command and its rejection.
 // Only a later decision on the same step ends that command's window.
 for(const e of ordered){
  if(e.event==='tick'&&!starts.has(e.step))starts.set(e.step,e.at)
  if(e.event==='manual')commands.set(e.step,e)
  if(e.event==='rejected'&&commands.has(e.step))rejected.add(commands.get(e.step))
  if(e.event==='attention'||e.event==='rejected')commands.delete(e.step)
 }
 const rows=new Map(),operation=new Map(),sent=new Set(),http=new Map(),tasks=new Map(),manual=new Map()
 const ensure=(step,at)=>{
  if(!rows.has(step))rows.set(step,{step,start:at,ms:0,pausedMs:0,operatorMs:0,autoTasks:0,retryTasks:0,manualRetries:0,calls:0,errors:0,cancel:0,http:0,extra:0,peak:0,active:0,known:0,hit:0,miss:0,out:0,fee:0,auto:0,retry:0,taskCount:0,initial:0,firstFailed:0,firstUnknown:0,done:0,skipped:0,rounds:[0,0,0,0,0,0,0,0]})
  return rows.get(step)
 }
 let curr,clock=0,published=false
 const paused=new Set(),waiting=new Set()
 for(const e of ordered){
  // Count each observed interval once, even across re-entry or an unfinished wait.
  if(curr&&!published){
   const elapsed=e.at-clock
   if(paused.has(curr.step))curr.pausedMs+=elapsed
   else {curr.ms+=elapsed;if(waiting.has(curr.step))curr.operatorMs+=elapsed}
  }
  clock=e.at
  if(e.event==='complete'||e.event==='tick'&&e.phase==='completed')published=true
  if(e.event==='begin'||e.event==='tick'||e.event==='recheck'||e.event==='consent'||e.event==='complete'){
   const step=e.event==='consent'?'detect-struct':e.event==='complete'?'done':e.step??e.kind
   if(curr&&step!==curr.step){paused.delete(curr.step);waiting.delete(curr.step)}
   curr=ensure(step,clock)
  }
  if(e.event==='attention'){if(e.error==='HTTP402')paused.add(e.step);else waiting.add(e.step)}
  if(e.event==='stale'){waiting.delete(e.step);paused.delete(e.step)}
  if(e.event==='manual'){
   if(rejected.has(e)||e.action==='other')continue
   paused.delete(e.step);waiting.delete(e.step)
   const row=rows.get(e.step)
   if(row&&['retry','redetect','failed','repair'].includes(e.action))row.manualRetries++
  }
  if(e.event==='operation'){
   // A long save or a renderer tick may lag the worker. Prefer the RPC contract to timing.
   const prefix=e.intent==='roster'?'detect-':e.intent==='entity'?'import-':null
   const key=prefix?prefix+(e.kind==='character'?'char':e.kind):null
   const r=key&&starts.has(key)?ensure(key,starts.get(key)):curr??ensure(e.kind,clock)
   r.calls++;operation.set(e.op,r)
  }
  if(e.event==='settled'){
   const r=operation.get(e.op)
   if(e.error==='cancel')r.cancel++
   else if(e.error)r.errors++
  }
  if(e.event==='http'){
   const r=operation.get(e.op)??curr
   if(operation.has(e.op)){
    if(sent.has(e.op))r.extra++
    sent.add(e.op)
   }
   r.http++;r.peak=Math.max(r.peak,++r.active)
   http.set(e.seq,r)
  }
  if(e.event==='returned'){
   const r=http.get(e.seq)
   if(!r)continue
   http.delete(e.seq);r.active--
   const u=e.tokens
   if(u&&[u.hit,u.miss,u.output].every(v=>Number.isSafeInteger(v)&&v>=0)&&u.hit+u.miss===u.input){
    r.known++;r.hit+=u.hit;r.miss+=u.miss;r.out+=u.output
   }
  }
  if(e.event==='manual'&&e.action==='failed'){
   for(const [i,t] of tasks)if(t.r.step===e.step&&t.last.state==='failed'){
    t.r.retry++;manual.set(i,(manual.get(i)??0)+1)
   }
  }
  if(e.event==='task'){
   const t=tasks.get(e.i)??{r:rows.get(e.step)??curr}
   t.last=e
   if(e.state==='done')t.done=e
   tasks.set(e.i,t)
  }
 }
 for(const [i,{r,last,done}]of tasks){
  r.taskCount++
  if(last.state==='skipped')r.skipped++
  if(last.state==='done')r.done++
  if(done)r.rounds[done.attempts]=(r.rounds[done.attempts]??0)+1
  if(done?.attempts===0)r.initial++
  else if(last.attempts>0)r.firstFailed++
  else r.firstUnknown++
  // An exhausted task ends in a failure, which has no subsequent retry.
  const auto=Math.max(0,last.attempts-(manual.get(i)??0)-(done?0:1))
  r.auto+=auto
  if(auto)r.autoTasks++
  if(manual.has(i))r.retryTasks++
 }
 const out=Array.from(rows.values())
 for(const r of out)r.fee=r.http&&!r.known?null:(r.hit*2+r.miss*100+r.out*400)/1e8
 return out
}
function reportFields(r){
 const {step,ms,calls,errors,cancel,http,peak,known,fee,auto,retry,taskCount,initial,done,skipped,rounds,pausedMs,manualRetries}=r
 // Keep existing positional fields and distinguish manual commands from affected tasks.
 return [step,(ms/1000).toFixed(2),calls,errors,cancel,http,peak,known,fee===null?"unknown":fee.toFixed(5),...(taskCount?[auto,retry,taskCount,initial,done,skipped,rounds.join('/')]:[]),
  'pausedMs='+pausedMs,'manualRetries='+manualRetries]
}
module.exports={summarize,reportFields}
if(require.main===module){
 for(const file of process.argv.slice(2)){
  const data=readFileSync(file,'utf8').split('\n').filter(l=>l.endsWith('}')).map(l=>JSON.parse(l))
  const rows=summarize(data)
  for(const r of rows)console.log(...reportFields(r))
 }
}
