import {_electron as electron} from 'playwright'
import {mkdtemp,rm,writeFile,mkdir,realpath,stat} from 'node:fs/promises'
import {execFile} from 'node:child_process'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {performance} from 'node:perf_hooks'
import {pathToFileURL} from 'node:url'
import {promisify} from 'node:util'
import assert from 'node:assert/strict'

const execFileAsync=promisify(execFile)
const scope='macOS packaged Electron, isolated fresh empty root; process working set from app.getAppMetrics (KiB), main includes service worker; startup is launch-to-account-control-attached, OS disk cache uncontrolled; no global forced GC'
const medianKeys=['readyMs','workingSetKiB','scriptBytes','longTaskMs']
const swapUnits={K:1024,M:1024**2,G:1024**3,T:1024**4}

function parseSwapUsage(text){
 const field=name=>{
  const match=new RegExp(`${name}\\s*=\\s*([0-9.]+)\\s*([KMGT]?)`,'i').exec(text)
  if(!match)return null
  return Math.round(Number(match[1])*(swapUnits[match[2].toUpperCase()]??1))
 }
 const total=field('total'),used=field('used')
 return total===null||used===null?null:{total,used}
}

async function readSwapUsage(){
 if(process.platform!=='darwin')return null
 try{
  const {stdout}=await execFileAsync('sysctl',['vm.swapusage'],{timeout:5000})
  return parseSwapUsage(stdout)
 }catch{return null}
}

export function createReport(executable){
 return {scope,executable,platform:process.platform,arch:process.arch,node:process.version,runs:[],medians:{}}
}

export function summarizeReport(runs){
 const median=key=>{
  const values=runs.map(x=>x[key]).sort((a,b)=>a-b)
  return values[Math.floor(values.length/2)]
 }
 return {medians:Object.fromEntries(medianKeys.map(key=>[key,median(key)]))}
}

export async function measurePackagedRun(executable,options={}){
 const index=options.index??0,executablePath=resolve(executable)
 const temporary=await realpath(await mkdtemp(join(tmpdir(),'shakeink-perf-')));let app
 const run={index,errors:[],swap:null}
 try{
  const began=performance.now(),env={...process.env,SHAKEINK_TEST_ROOT:join(temporary,'data')};delete env.NODE_OPTIONS;delete env.ELECTRON_RUN_AS_NODE;app=await electron.launch({executablePath,args:[],env,timeout:90000})
  const page=await app.firstWindow({timeout:90000});page.on('pageerror',e=>run.errors.push(e.message))
  await page.getByRole('button',{name:/^账号菜单/,includeHidden:true}).waitFor({state:'attached',timeout:90000});run.readyMs=performance.now()-began
  await page.evaluate(()=>{globalThis.perfTasks=[];globalThis.perfObserver=new PerformanceObserver(list=>globalThis.perfTasks.push(...list.getEntries().map(x=>({start:x.startTime,duration:x.duration}))));globalThis.perfObserver.observe({type:'longtask',buffered:true})})
  await page.waitForTimeout(5000)
  run.processes=await app.evaluate(({app,BrowserWindow})=>({packaged:app.isPackaged,sandbox:BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences().sandbox,metrics:app.getAppMetrics().map(x=>({type:x.type,workingSetKiB:x.memory.workingSetSize,privateKiB:x.memory.privateBytes??null})),servers:process._getActiveHandles().filter(x=>x?.constructor?.name==='Server'&&x.listening).length}))
  run.swap=await readSwapUsage()
  assert.equal(run.processes.packaged,true);assert.equal(run.processes.sandbox,true);assert.equal(run.processes.servers,0)
  run.workingSetKiB=run.processes.metrics.reduce((sum,x)=>sum+x.workingSetKiB,0)
  run.renderer=await page.evaluate(()=>({heap:performance.memory?{used:performance.memory.usedJSHeapSize,total:performance.memory.totalJSHeapSize}:null,resources:performance.getEntriesByType('resource').filter(x=>x.name.includes('/_next/')&&x.name.endsWith('.js')).map(x=>({name:new URL(x.name).pathname,bytes:x.decodedBodySize})),longTasks:globalThis.perfTasks}))
  // Custom protocol ResourceTiming does not expose response sizes. Enumerate
  // parsed scripts through CDP and measure their actual packaged file bytes.
  const cdp=await page.context().newCDPSession(page),urls=new Set()
  cdp.on('Debugger.scriptParsed',event=>{if(event.url.startsWith('shakeink://app/_next/')&&event.url.split('?')[0].endsWith('.js'))urls.add(event.url)})
  await cdp.send('Debugger.enable');await cdp.send('Runtime.evaluate',{expression:'1'});await cdp.detach()
  run.parsedScripts=[]
  for(const url of [...urls].sort()){
   const path=decodeURIComponent(new URL(url).pathname)
   const file=join(executablePath,'../../Resources/app/out',path)
   run.parsedScripts.push({path,bytes:(await stat(file)).size})
  }
  run.scriptBytes=run.parsedScripts.reduce((sum,x)=>sum+x.bytes,0)
  assert(run.scriptBytes>0,'CDP must observe the real parsed startup scripts')
  run.longTaskMs=run.renderer.longTasks.reduce((sum,x)=>sum+x.duration,0)
  const bootstrap=await page.evaluate(()=>window.desktop.bootstrap());assert.equal(bootstrap.models.length,0)
  assert.deepEqual(run.errors,[])
  const child=app.process(),exit=new Promise(resolve=>child.once('exit',(code,signal)=>resolve({code,signal})))
  await app.evaluate(({app})=>{setTimeout(()=>app.quit(),50)});run.exit=await Promise.race([exit,new Promise((_,reject)=>{const t=setTimeout(()=>reject(Error('normal quit timeout')),45000);t.unref()})]);assert.deepEqual(run.exit,{code:0,signal:null});await app.close();app=undefined
  run.passed=true
 }catch(error){run.error=String(error)}
 finally{
  if(app){const guard=setTimeout(()=>app.process().kill('SIGKILL'),10000);try{await app.close()}finally{clearTimeout(guard)}}
  await rm(temporary,{recursive:true,force:true})
 }
 return run
}

const isMain=typeof process.argv[1]==='string'&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url
if(isMain){
 const executable=resolve(process.argv[2]),output=resolve(process.argv[3]),runs=Number(process.argv[4]??3)
 const report=createReport(executable)
 await mkdir(resolve(output,'..'),{recursive:true})
 try{
  for(let index=0;index<runs;index++){
   const run=await measurePackagedRun(executable,{index})
   report.runs.push(run)
   if(!run.passed)throw new Error(run.error??'benchmark run failed')
   await writeFile(output,JSON.stringify(report,null,2)+'\n')
  }
  Object.assign(report,summarizeReport(report.runs))
  await writeFile(output,JSON.stringify(report,null,2)+'\n')
  console.log(JSON.stringify(report.medians))
 }catch(error){
  await writeFile(output,JSON.stringify(report,null,2)+'\n')
  throw error
 }
}
