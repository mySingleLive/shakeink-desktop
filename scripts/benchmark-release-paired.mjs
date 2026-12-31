import {mkdir,writeFile} from 'node:fs/promises'
import {dirname,resolve} from 'node:path'
import {measurePackagedRun} from './benchmark-release.mjs'

const baselineArgument=process.argv[2],optimizedArgument=process.argv[3],outputArgument=process.argv[4]
if(!baselineArgument||!optimizedArgument||!outputArgument){
 console.error('usage: node scripts/benchmark-release-paired.mjs <baseline executable> <optimized executable> <output json> [pairs=5]')
 process.exit(2)
}
const baseline=resolve(baselineArgument),optimized=resolve(optimizedArgument),output=resolve(outputArgument),pairs=Number(process.argv[5]??5)
if(!Number.isInteger(pairs)||pairs<1){
 console.error('pairs must be a positive integer')
 process.exit(2)
}
const sequence=['baseline','optimized','optimized','baseline']
const metricKeys=['workingSetKiB','browserWorkingSetKiB','readyMs','scriptBytes','longTaskMs']
const scope='macOS packaged Electron paired ABBA benchmark; each launch uses a fresh isolated empty root; process working set from app.getAppMetrics (KiB); total working set = sum of all processes, browser working set = sum of type Browser entries (0 when absent); pair difference = mean(optimized runs in pair) - mean(baseline runs in pair); side medians = standard median (mean of middle two for even counts); medianDifference = median of per-pair differences; iqr = linear-interpolated q75 - q25; targets recorded in verdict only'

const mean=values=>values.reduce((sum,x)=>sum+x,0)/values.length
const median=values=>{
 const sorted=[...values].sort((a,b)=>a-b),middle=Math.floor(sorted.length/2)
 return sorted.length%2?sorted[middle]:(sorted[middle-1]+sorted[middle])/2
}
const quantile=(values,p)=>{
 const sorted=[...values].sort((a,b)=>a-b)
 if(sorted.length===1)return sorted[0]
 const position=(sorted.length-1)*p,lower=Math.floor(position),upper=Math.ceil(position)
 return sorted[lower]+(sorted[upper]-sorted[lower])*(position-lower)
}
const iqr=values=>quantile(values,0.75)-quantile(values,0.25)
const runSucceeded=run=>run.passed===true&&!run.error&&Array.isArray(run.errors)&&run.errors.length===0&&run.exit?.code===0&&run.exit?.signal===null
const metricsOf=run=>{
 const metrics=run.processes?.metrics??[]
 const total=metrics.reduce((sum,x)=>sum+x.workingSetKiB,0)
 const browser=metrics.filter(x=>x.type==='Browser').reduce((sum,x)=>sum+x.workingSetKiB,0)
 return {workingSetKiB:total,browserWorkingSetKiB:browser,readyMs:run.readyMs,scriptBytes:run.scriptBytes,longTaskMs:run.longTaskMs}
}

const runs=[]
for(let pair=0;pair<pairs;pair++){
 for(let order=0;order<sequence.length;order++){
  const side=sequence[order],executable=side==='baseline'?baseline:optimized,index=runs.length
  let run
  try{run=await measurePackagedRun(executable,{index})}
  catch(error){run={index,errors:[],swap:null,passed:false,error:String(error)}}
  runs.push({...run,side,pair,order})
 }
}

const successful=runs.filter(runSucceeded)
const sideMedians={}
for(const side of ['baseline','optimized']){
 const metrics=successful.filter(run=>run.side===side).map(metricsOf)
 sideMedians[side]=Object.fromEntries(metricKeys.map(key=>[key,metrics.length?median(metrics.map(x=>x[key])):null]))
}

const pairDifferences=[]
for(let pair=0;pair<pairs;pair++){
 const pairRuns=runs.filter(run=>run.pair===pair)
 const baselineMetrics=pairRuns.filter(run=>run.side==='baseline'&&runSucceeded(run)).map(metricsOf)
 const optimizedMetrics=pairRuns.filter(run=>run.side==='optimized'&&runSucceeded(run)).map(metricsOf)
 const difference={pair}
 for(const key of metricKeys){
  difference[key]=baselineMetrics.length&&optimizedMetrics.length?mean(optimizedMetrics.map(x=>x[key]))-mean(baselineMetrics.map(x=>x[key])):null
 }
 pairDifferences.push(difference)
}
const completeDifferences=pairDifferences.filter(difference=>metricKeys.every(key=>typeof difference[key]==='number'&&Number.isFinite(difference[key])))
const medianDifference=Object.fromEntries(metricKeys.map(key=>[key,completeDifferences.length?median(completeDifferences.map(x=>x[key])):null]))
const iqrByMetric=Object.fromEntries(metricKeys.map(key=>[key,completeDifferences.length?iqr(completeDifferences.map(x=>x[key])):null]))

const swap=runs.map(run=>({pair:run.pair,order:run.order,side:run.side,swap:run.swap??null}))
const allRunsSuccessful=runs.length===pairs*sequence.length&&runs.every(runSucceeded)
const failedRuns=runs.filter(run=>!runSucceeded(run)).map(run=>({index:run.index,pair:run.pair,order:run.order,side:run.side,error:run.error??null,errors:run.errors??[]}))
const baselineTotal=sideMedians.baseline.workingSetKiB,optimizedTotal=sideMedians.optimized.workingSetKiB,totalDifference=medianDifference.workingSetKiB
const allowedTotalDifference=baselineTotal===null?null:baselineTotal*0.02
const baselineBrowser=sideMedians.baseline.browserWorkingSetKiB,optimizedBrowser=sideMedians.optimized.browserWorkingSetKiB,browserDifference=medianDifference.browserWorkingSetKiB
const noRegression=allRunsSuccessful&&baselineTotal!==null&&totalDifference!==null&&totalDifference<=allowedTotalDifference
const browserTargetMet=typeof browserDifference==='number'&&browserDifference<=-10240
const verdict={
 noRegression,
 browserTargetMet,
 details:{
  allRunsSuccessful,
  failedRuns,
  totalWorkingSetKiB:{baselineMedian:baselineTotal,optimizedMedian:optimizedTotal,medianDifference:totalDifference,allowedMedianDifferenceKiB:allowedTotalDifference},
  browserWorkingSetKiB:{baselineMedian:baselineBrowser,optimizedMedian:optimizedBrowser,medianDifference:browserDifference,targetMedianDifferenceKiB:-10240},
  readyMs:{baselineMedian:sideMedians.baseline.readyMs,optimizedMedian:sideMedians.optimized.readyMs,medianDifference:medianDifference.readyMs},
  scriptBytes:{baselineMedian:sideMedians.baseline.scriptBytes,optimizedMedian:sideMedians.optimized.scriptBytes,medianDifference:medianDifference.scriptBytes},
  longTaskMs:{baselineMedian:sideMedians.baseline.longTaskMs,optimizedMedian:sideMedians.optimized.longTaskMs,medianDifference:medianDifference.longTaskMs}
 }
}

const report={scope,baseline,optimized,pairs,platform:process.platform,arch:process.arch,node:process.version,runs,sideMedians,pairDifferences,medianDifference,iqr:iqrByMetric,swap,verdict}
await mkdir(dirname(output),{recursive:true})
await writeFile(output,JSON.stringify(report,null,2)+'\n')
console.log(JSON.stringify({medianDifference,verdict:{noRegression,browserTargetMet,allRunsSuccessful}}))
process.exitCode=allRunsSuccessful?0:1
