// Paid opt-in acceptance. Node 24 --import tsx scripts/verify-import-volume.ts --full-ai <first-volume.txt> <empty-private-dir>
// The graphics model is always disabled. Never log a view, a request, a provider error or a path.
import {_electron} from 'playwright-core'
import {execFileSync} from 'node:child_process'
import {appendFileSync,readFileSync,existsSync} from 'node:fs'
import {mkdtemp,mkdir,readFile,readdir,realpath,rm,stat,writeFile,chmod,symlink,unlink} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {homedir,tmpdir} from 'node:os'
import {setTimeout as wait} from 'node:timers/promises'
import {IMPORT_TARGETS,type ImportView,type ImportSession,type ImportAction} from '../desktop/shared/novel-import'
import {WIZARD_STEPS} from '../desktop/shared/novel-import-wizard'
const {reason,runTargets}=require('./observe-import-volume.cjs')
function check(value:unknown,code:string):asserts value {if(!value)throw Error(code)}
let stage='setup'
async function main(){
 const [mode,book,out,replay,kind,limit,start,tries,indices]=process.argv.slice(2)
 const targets:typeof IMPORT_TARGETS=runTargets(mode,replay,IMPORT_TARGETS),worldOnly=mode==='--world-ai'||mode==='--world-roster',characterOnly=mode==='--character-ai'
 check(book&&out,'arguments')
 const source=await realpath(book),output=await realpath(out)
 const dirInfo=await stat(output)
 check(output.startsWith('/private/tmp/')&&!(dirInfo.mode&0o077),'private')
 const opinions=kind==='character-disputes'
 if(kind==='protagonist')check(mode==='--full-ai'&&replay&&['1','3','4','10'].includes(limit)&&process.argv.length===8&&dirInfo.isDirectory()&&
  dirInfo.uid===process.getuid?.()&&!(await readdir(output)).length,'protagonist arguments')
 if(opinions)check(mode==='--full-ai'&&replay&&limit==='13'&&process.argv.length===8&&dirInfo.isDirectory()&&
  dirInfo.uid===process.getuid?.()&&!(await readdir(output)).length,'character review arguments')
 const bytes=await readFile(source),text=new TextDecoder('gb18030',{fatal:true}).decode(bytes)
 check(bytes.length===1460672&&text.length===741482&&[...text.matchAll(/^\s*第[零〇一二三四五六七八九十百千万两0-9]+章/gmu)].length===213,'volume')
 const log=join(output,'events.ndjson')
 await writeFile(log,'',{flag:'wx',mode:0o600})
 const emit=(event:string,details:object={})=>appendFileSync(log,JSON.stringify({at:Date.now(),event,...details})+'\n')
 const dir=await realpath(await mkdtemp(join(tmpdir(),'shakeink-import-abandon-')))
 const root=join(dir,'data'),target=join(dir,'works'),state=join(root,'state.json')
 const active=join(output,'active')
 await symlink(dir,active)
 let app:Awaited<ReturnType<typeof _electron.launch>>|undefined
 try{
  stage='seed'
  execFileSync(process.execPath,['--import','tsx','scripts/seed-import-abandon.ts',dir],{stdio:'pipe'})
  await mkdir(target)
  const isolated=JSON.parse(await readFile(state,'utf8'))
  const current=JSON.parse(await readFile(join(homedir(),'.shakeink','state.json'),'utf8')).value
  const agent=current.settings.agent
  const model=current.models.find((m:{id:string})=>m.id===agent.textModelId)
  check(model?.enabled&&model.kind==='TEXT'&&model.encryptedKey&&agent.reviewModelId===model.id,'model')
  check(model.modelId==='deepseek-flash'&&new URL(model.endpoint).origin==='https://api.deepseek.com','rate')
  isolated.value.models=[model]
  Object.assign(isolated.value.settings.agent,{textModelId:model.id,reviewModelId:model.id,imageModelId:null})
  await chmod(state,0o600);await writeFile(state,JSON.stringify(isolated))
  const env:Record<string,string>={}
  for(const [k,v] of Object.entries(process.env))if(v!==undefined&&!/^(?:SHAKEINK_|ELECTRON_RUN_AS_NODE|PWDEBUG|DEBUG|NODE_OPTIONS)/.test(k))env[k]=v
  Object.assign(env,{SHAKEINK_TEST_ROOT:root,SHAKEINK_IMPORT_AUDIT:output,SHAKEINK_IMPORT_DEBUG:'0'})
  if(worldOnly)env.SHAKEINK_WORLD_AUDIT='1'
  if(replay?.endsWith('/world-stalled.json')&&kind==='world')env.SHAKEINK_AUDIT_LEVEL_SHAPE='1'
  if(replay?.endsWith('/world-first.json')&&kind==='world'&&limit==='6'&&!start)env.SHAKEINK_AUDIT_LEVEL_SHAPE='setting'
  if(replay&&/\/failed-\d+\.json$/u.test(replay)&&kind==='world'&&limit==='1'&&!start)env.SHAKEINK_AUDIT_LEVEL_SHAPE='setting'
  if(replay?.endsWith('/acceptance/before-review.json')&&kind==='world'&&['7','8'].includes(limit)&&!start)env.SHAKEINK_WORLD_AUDIT='1'
  if(replay&&(kind==='character-sample'||kind==='protagonist'))env.SHAKEINK_AUDIT_CHARACTER_SHAPE='1'
  if(replay)env.SHAKEINK_AUDIT_REPLAY=kind==='narrative'?'gaps':kind==='outline'?'outline':kind==='disputes'||kind==='level-review'||kind==='world-review'||opinions?'disputes':'1'
  stage='launch'
  app=await _electron.launch({args:['--require',resolve('scripts/observe-import-volume.cjs'),resolve('.')],env,timeout:90000})
  const page=await app.firstWindow({timeout:90000})
  check(await app.evaluate(({app},root)=>process.env.SHAKEINK_TEST_ROOT===root&&app.getPath('userData')===root+'-bootstrap'&&!app.commandLine.hasSwitch('use-mock-keychain'),root),'isolation')
  await app.evaluate(({dialog},{source,target})=>{
   dialog.showOpenDialog=async(first:Electron.BaseWindow|Electron.OpenDialogOptions,second?:Electron.OpenDialogOptions)=>{
    const opts=second??first
    if(!('properties' in opts)||!opts.properties)throw Error('unexpected picker')
    const file=opts.properties.includes('openFile')?source:opts.properties.includes('openDirectory')?target:null
    if(!file)throw Error('unexpected picker')
    return {canceled:false,filePaths:[file]}
   }
  },{source,target})
  const send=async(type:ImportAction['type'],extra:object={})=>page.evaluate(async({type,extra})=>{
   const bridge=window.desktop!
   const v=type==='current'||type==='choose'?null:(await bridge.novelImport({type:'current'})).view
   return (await bridge.novelImport({type,...(v?{id:v.id,revision:v.revision}:{}),...extra} as ImportAction)).view
  },{type,extra})
  stage='ready'
  for(let i=0;;i++)try{await send('current');break}catch(e){if(i>200)throw e;await wait(300)}
  check(readFileSync(log,'utf8').includes('"observer"'),'observer')
  await page.evaluate(()=>{
   const host=window as unknown as {ticks:unknown[]}
   host.ticks=[]
   window.desktop!.subscribe(e=>{
    if(e.type!=='novel-import'||!e.view?.wizard)return
    const {step,stepState,tasks}=e.view.wizard
    host.ticks.push({at:Date.now(),step,state:stepState[step],rev:e.view.revision,phase:e.view.phase,
     running:tasks.filter(t=>t.state==='running').length,done:tasks.filter(t=>t.state==='done').length,
     failures:tasks.filter(t=>t.state==='failed').length,backoff:tasks.filter(t=>t.retryAt).length})
   })
  })
  const drain=async()=>{
   const ticks=await page.evaluate(()=>(window as unknown as {ticks:object[]}).ticks.splice(0))
   for(const t of ticks)emit('tick',t)
  }
  stage='files';if(!opinions)emit('begin',{step:'entry'})
  const read=await send('choose',{mode:'files'})
  check(read&&read.sourceReady&&read.files.length===1&&read.files[0].included&&read.files[0].characters===741482&&read.models.text&&read.models.review,'source')
  if(replay){
   stage='replay'
   const {recheck}=await import('./verify-import-recheck')
   await recheck({app,source,root,output,replay,kind,limit:Number(limit),start:Number(start??0),tries:Number(tries??1),indices:indices?.split(',').map(Number),emit})
   return
  }
  const journal=async()=>JSON.parse(await readFile(join(root,'novel-imports',read.id,'session.json'),'utf8')) as ImportSession
  await send('wizard-next');await send('set-title',{title:'全卷导入验收'});await send('choose-target');await send('wizard-next')
  stage='selection'
  const selection=await send('select',{selected:['body'],targets,...(worldOnly||characterOnly?{}:{tropeKinds:['thrill','tear']}),infer:true})
  check(selection?.targets.length===targets.length&&selection.infer&&targets.every(t=>selection.targets.includes(t)),'selection')
  await drain();stage='structure';emit('consent',{targets:targets.length})
  await send('wizard-next',{consent:true})
  const seen=new Map<string,string>(),confirmed=new Set<string>()
  let prev='',last=Date.now()
  const ask=async(step:string,v:ImportView)=>{
   check(mode!=='--world-roster','roster-only')
   const decision=join(output,'action')
   emit('attention',{step,state:v.wizard?.stepState[v.wizard.step],phase:v.phase,error:reason(v.wizard?.stepError??v.error)})
   console.log('attention',step)
   for(;;){
    if(existsSync(decision)){
     const cmd=(await readFile(decision,'utf8')).trim().split(' ')
     await unlink(decision)
     if(cmd[0]!==step)continue
     const now=await send('current')
     if(!now?.wizard||now.wizard.step!==step||now.revision!==v.revision){emit('stale',{step});return}
     emit('manual',{step,action:['skip','retry','failed','skip-failed','next','repair','stop','redetect'].includes(cmd[1])?cmd[1]:'other'})
     if(cmd[1]==='stop')throw Error('operator')
     try{
      if(cmd[1]==='skip')await send('wizard-skip',{step})
      else if(cmd[1]==='retry')await send('retry',{consent:true})
      else if(cmd[1]==='redetect')await send('wizard-redetect')
      else if(cmd[1]==='failed'||cmd[1]==='skip-failed')await send('wizard-task',{op:cmd[1]==='failed'?'retry-failed':'skip-failed'})
      else if(cmd[1]==='next')await send('wizard-next',{consent:true})
      else if(cmd[1]==='repair')await send('wizard-verify-repair')
      else continue
      return
     }catch(e){emit('rejected',{step,error:reason(e)})}
    }
    await wait(1000)
   }
  }
  let snapshot:ImportSession|undefined,enteredReview=false
  for(;;){
   await wait(900)
   const v=await send('current')
   check(v?.wizard&&v.id===read.id,'current')
   await drain()
   const w=v.wizard,step=w.step,state=w.stepState[step]
   stage=step
   if(mode==='--world-roster')check(WIZARD_STEPS.indexOf(step)<=WIZARD_STEPS.indexOf('detect-world'),'roster-only')
   if(worldOnly&&step==='verify'&&!enteredReview){
    await writeFile(join(output,'before-review.json'),JSON.stringify(await journal()),{flag:'wx',mode:0o600})
    enteredReview=true
   }
   if(worldOnly&&step==='import-world'&&state!=='running'&&w.tasks.some(t=>t.state==='failed')){
    const file=join(output,'failed-'+v.revision+'.json')
    if(!existsSync(file))await writeFile(file,JSON.stringify(await journal()),{flag:'wx',mode:0o600})
   }
   const signature=step+':'+state+':'+v.phase+':'+v.revision
   if(signature!==prev){
    const summary={step,state,phase:v.phase,rev:v.revision,states:w.stepState,failedPackets:w.verify?.failedPackets.length,omitted:w.rosterIncomplete,dropped:w.dropped.length,
     tasks:w.tasks.length,done:w.tasks.filter(t=>t.state==='done').length,skipped:w.tasks.filter(t=>t.state==='skipped').length,
     error:v.error||w.stepError?reason(w.stepError??v.error):null}
    emit('view',summary)
    for(const [i,t] of w.tasks.entries()){
     const key=[t.state,t.autoRetries,t.attempts,t.batchId].join(':')
     if(seen.get(t.id)===key)continue
     seen.set(t.id,key)
     emit('task',{step,i,type:t.kind,state:t.state,retries:t.autoRetries??0,attempts:t.attempts,batch:t.batchId,error:t.error?reason(t.error):undefined})
    }
    prev=signature;last=Date.now()
   }
   if(v.phase==='completed'){
    check(v.publication?.novelId&&snapshot,'receipt')
    emit('complete',{states:w.stepState,chapters:v.chapters.length})
    break
   }
   if(step==='verify'&&state!=='running'&&v.phase!=='publishing'){
    const previous=snapshot?.revision
    snapshot=await journal()
    if(!characterOnly&&previous!==snapshot.revision)await writeFile(join(output,'verified-'+snapshot.revision+'.json'),JSON.stringify(snapshot),{flag:'wx',mode:0o600})
   }
   if(v.phase==='failed'||v.phase==='paused'||v.phase==='conflicts'||state==='failed'||Date.now()-last>900000){await ask(step,v);last=Date.now();continue}
   if(state==='running'||v.phase==='publishing'||v.phase==='running'||v.phase==='recognizing')continue
   if(step==='tree'){
    check(w.structure?.length===213&&w.chapterSelection?.length===213,'tree')
    const s=await journal()
    check(s.wizard?.chapterSelection?.every((n,i)=>n===i),'range')
    if(characterOnly)check(s.targets.length===1&&s.targets[0]==='character'&&!Object.values(w.images).some(Boolean),'character-scope')
    if(worldOnly)check(s.targets.length===1&&s.targets[0]==='world'&&!Object.values(w.images).some(Boolean),'world-scope')
    emit('confirmed',{step,count:213})
    await send('wizard-next',{consent:true});continue
   }
   const detectors={'detect-char':'character','detect-scene':'scene','detect-world':'world','detect-item':'item'} as const
   const kind=detectors[step as keyof typeof detectors]
   if(kind&&!confirmed.has(step)){
    const list=w.candidates[kind]??[]
    const s=await journal()
    check(s.wizard?.grantedChapters?.length===213&&s.wizard.grantedChapters.every((n,i)=>i===n),'grant')
    check(!Object.values(w.images).some(Boolean),'images')
    if(characterOnly)check(kind==='character'&&list.every(c=>c.selected),'character-target')
    if(worldOnly){
     check(kind==='world','world-target')
     await writeFile(join(output,'recognized-'+s.revision+'.json'),JSON.stringify(s),{flag:'wx',mode:0o600})
    }
    emit('roster',{step,total:list.length,selected:list.filter(x=>x.selected).length,missing:w.rosterIncomplete??0})
    if(mode==='--world-roster')return
    if(!list.length||w.rosterIncomplete){await ask(step,v);continue}
    confirmed.add(step)
    try{await send('wizard-next')}catch{await ask(step,v)}
    continue
   }
   if(step==='verify'){
    snapshot??=await journal()
    emit('checks',{total:w.checks?.length,bad:w.checks?.filter(c=>!c.ok).length,packets:w.verify?.failedPackets.length,chapters:snapshot.chapters.length})
    if(characterOnly){
     const selected=snapshot.wizard!.candidates.character!.filter(c=>c.selected)
     const roles=snapshot.artifacts.filter(a=>a.kind==='character')
     check(selected.length&&selected.length===roles.length&&selected.every(c=>roles.some(a=>a.id===c.id&&a.origin==='inferred')),'character-count')
     const {auditCharacterWriting}=await import('./verify-import-volume-storage')
     emit('extracted',auditCharacterWriting(roles.map(a=>({bio:a.text,personality:a.facts.personality??''}))))
    }
    if(worldOnly){
     const selected=snapshot.wizard!.candidates.world!.filter(c=>c.selected)
     const ids=new Set(snapshot.artifacts.filter(a=>a.kind==='world'&&!a.text.startsWith('## 原文摘录（本地整理）')).map(a=>a.id))
     check(selected.length&&selected.every(c=>ids.has(c.id))&&!snapshot.conflicts.some(c=>c.status==='pending')&&
      !snapshot.decisions.some(d=>d.choice==='kept')&&w.checks?.length,'automatic endpoint')
    }
    if(w.verify?.failedPackets.length||!w.checks||w.checks.some(c=>!c.ok)){await ask(step,v);continue}
    try{await send('wizard-next')}catch{await ask(step,v)}
    continue
   }
   await ask(step,v)
  }
  await drain()
  stage='reopen';await app.close();app=undefined
  const {verifyVolumeStorage}=await import('./verify-import-volume-storage')
  await verifyVolumeStorage(root,target,snapshot!,text,emit)
  emit('verified',{steps:WIZARD_STEPS.length})
 }finally{
  try{if(app)await app.close()}finally{await unlink(active);await rm(dir,{recursive:true,force:true})}
 }
}
main().catch(e=>{
 const line=String(e.stack??'').match(/verify-import-volume\.ts:(\d+)/)?.[1]
 console.error('Stopped',stage,reason(e),line)
 process.exitCode=1
})
