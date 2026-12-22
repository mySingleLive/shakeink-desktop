// Node 24 --import tsx scripts/compare-import-volume.cjs before.ndjson after.ndjson
// Both runs must be on the same verified Flash off-peak rate. Only aggregates leave this process.
const {readFileSync}=require('node:fs')
const {WIZARD_STEPS,WIZARD_STEP_TITLES}=require('../desktop/shared/novel-import-wizard.ts')
const {summarize}=require('./report-import-volume.cjs')
const rate=(n,d)=>d?(100*n/d).toFixed(2)+'%':''
const sec=ms=>(ms/1000).toFixed(3)
const fields={
 服务错误率:r=>rate(r.errors,r.calls),扣余额等待后秒:r=>sec(r.ms),再扣人工等待后秒:r=>sec(r.ms-r.operatorMs),
 回执折算元:r=>r.fee===null?'未知':r.fee.toFixed(8),缺回执:r=>r.http-r.known,
 服务调用:'calls',服务错误:'errors',取消:'cancel',网关峰值:'peak',网关请求:'http',调用内追加请求:'extra',
 手动重试指令:'manualRetries',有回执:'known',缓存命中输入:'hit',缓存未命中输入:'miss',输出:'out',
 人工等待秒:r=>sec(r.operatorMs),余额等待秒:r=>sec(r.pausedMs),
}
const entity={
 实体首轮失败率:r=>rate(r.firstFailed,r.firstFailed+r.initial),实体任务:'taskCount',首轮失败:'firstFailed',首轮未知:'firstUnknown',
 自动重试次数:'auto',自动重试涉及项:'autoTasks',手动重试项次:'retry',手动重试去重项:'retryTasks',成功任务:'done',跳过任务:'skipped',
}
function comparisonCsv(before,after){
 const names=Object.keys({...fields,...entity})
 const header=['序号','步骤',...names.flatMap(name=>['前_'+name,'后_'+name])]
 const lines=WIZARD_STEPS.map((step,i)=>{
  const pair=[before,after].map(run=>run.find(r=>r.step===step))
  const get=(r,field)=>{
   if(!r)return '未观测'
   if(Object.hasOwn(entity,field)&&!['import-char','import-scene','import-item','import-world'].includes(step))return ''
   const key=fields[field]??entity[field]
   if(['hit','miss','out'].includes(key)&&!r.known)return ''
   return typeof key==='function'?key(r):r[key]
  }
  return [i+1,WIZARD_STEP_TITLES[step],...names.flatMap(name=>pair.map(r=>get(r,name)))]
 })
 return '\ufeff'+[header,...lines].map(row=>row.join(',')).join('\n')+'\n'
}
module.exports={comparisonCsv}
if(require.main===module){
 const [before,after]=process.argv.slice(2).map(path=>summarize(readFileSync(path,'utf8').trim().split('\n').map(line=>JSON.parse(line))))
 process.stdout.write(comparisonCsv(before,after))
}
