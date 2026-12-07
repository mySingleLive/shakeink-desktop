// Real 《诡秘之主》 import through the 22-step wizard (docs/lotm-wizard-import/02-test-cases.md).
// Clicks only the wizard's own buttons. File and directory pickers are controlled (dialog.showOpenDialog
// returns fixed paths); this is recorded in the evidence. Re-run to resume after any stop.
// Exit codes: 0 completed, 2 needs a decision, 3 stalled, 4 performance budget exceeded, 1 driver error.
import {_electron as electron} from '/Users/dt_flys/Projects/shakeink-desktop/node_modules/playwright/index.mjs'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdir,readFile,writeFile,appendFile,readdir} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {startImageServer} from './image-server-617.mjs'

// 493 item-import timing: volume 1 (小丑) only; characters, scenes and items are inferred with default selections; times step 14 (导入物品) from the 导入 N 个物品 click until the wizard leaves import-item, deadline 30000 ms. Private, not in the repository.
const VOLUME='小丑'
const repo=resolve('.'),root=process.env.LOTM_WIZARD_ROOT??'/private/tmp/shakeink-lotm-wizard-20261029',baseline=process.env.LOTM_BASELINE??'/private/tmp/shakeink-lines-517/baseline'
const appRoot=process.env.LOTM_APP_ROOT??'/private/tmp/shakeink-lotm-runtime-20261027/app-data-wizard-20261029'
// docs/581 WU-91 (G11): import from the copy in the root's sources/, target under the test works dir, never ~/Documents.
const source=join(process.env.LOTM_SOURCES_DIR,'诡秘之主-原始文本.txt'),target=join(process.env.LOTM_WORKS_DIR,process.env.LOTM_WIZARD_WORK)
assert.ok(!source.includes('/Documents/')&&!target.includes('/Documents/'),'source and target must stay in the test roots')
// LOTM_ROSTER_ONLY=1 measures step 9 (docs/239 RR): time, live count samples and screenshots, then stops.
const rosterOnly=process.env.LOTM_ROSTER_ONLY==='1'
// Scoped acceptance for docs/243: stop as soon as the full character import has passed.
const charactersOnly=process.env.LOTM_CHARACTERS_ONLY==='1'
const scenesOnly=process.env.LOTM_SCENES_ONLY==='1',itemsOnly=process.env.LOTM_ITEM_IMPORT_ONLY==='1',worldMode=process.env.LOTM_WORLD==='1'
let itemResult,worldStartedTick,worldStartedAt;const worldCalls=new Map(),worldDeadlineMs=60000
assert.ok([rosterOnly,charactersOnly,scenesOnly,itemsOnly].filter(Boolean).length<=1,'choose only one scoped acceptance mode')
assert.ok(appRoot.startsWith('/private/tmp/')||appRoot.startsWith('/Users/dt_flys/shakeink-test-roots/'),'this driver requires an isolated test root')
const label=process.env.LOTM_EVIDENCE_LABEL;assert.ok(label,'LOTM_EVIDENCE_LABEL is required');const evidence=join(root,'evidence',label);await mkdir(join(root,'evidence'),{recursive:true});await mkdir(evidence,{recursive:false})
// docs/617: controlled image endpoint for the whole run; requests during import must be 0.
const imageServer=process.env.LOTM_IMAGES==='1'?await startImageServer(join(evidence,'image-requests.jsonl')):null
const run=JSON.parse(await readFile(join(baseline,'run.json'),'utf8')),expected=JSON.parse(await readFile(join(baseline,'expected-chapters.json'),'utf8'))
const worldOnly=process.env.LOTM_WORLD_ONLY==='1',settingsOnly=process.env.LOTM_SETTINGS_ONLY==='1',worldSettings=process.env.LOTM_WORLD_SETTINGS==='1'
const linesMode=process.env.LOTM_LINES==='1';let linesStartedTick,linesStartedAt,linesStepTicks={};const linesDeadlineMs=120000
const foreshadowMode=process.env.LOTM_FORESHADOW==='1';let fsStartedTick,fsStartedAt;const fsDeadlineMs=120000,fsSamples=[]
// 539: verify (step 21) timing, then 保存作品 unconditionally and a read-back of the saved work.
const worldlineOnly=process.env.LOTM_WORLDLINE_ONLY==='1'
const verifyMode=worldlineOnly||process.env.LOTM_VERIFY==='1';let vfStartedTick,vfStartedAt,vfResult;const vfDeadlineMs=120000,vfSamples=[]
const outlineMode=process.env.LOTM_OUTLINE==='1';let outlineStartedTick,outlineStartedAt;const outlineDeadlineMs=120000
const TARGETS=process.env.LOTM_TARGETS?process.env.LOTM_TARGETS.split(','):worldlineOnly?['worldline']:foreshadowMode?['character','worldline','narrative','outline','foreshadow']:outlineMode?['character','worldline','narrative','outline']:linesMode?['character','worldline','narrative']:itemsOnly?(worldSettings?['world','theme','style','goldenFinger','trope']:settingsOnly?['theme','style','goldenFinger','trope']:worldOnly?['world']:worldMode?['character','scene','item','world']:['character','scene','item']):scenesOnly?['character','scene']:['outline','theme','style','character','item','scene','world','foreshadow','trope','worldline','narrative'],LABELS={outline:'大纲',theme:'主题',style:'文风',character:'角色',item:'物品',scene:'场景',world:'世界观',foreshadow:'伏笔',goldenFinger:'金手指',trope:'爽点/泪点',worldline:'世界线',narrative:'叙事线'}
const sha=value=>createHash('sha256').update(value).digest('hex'),sorted=list=>[...list].sort()
const save=(name,value)=>writeFile(join(evidence,name),JSON.stringify(value,null,2)+'\n',{flag:'wx'})
const log=async(event,details={})=>{const line=JSON.stringify({at:new Date().toISOString(),event,...details});console.log(line);await appendFile(join(evidence,'events.jsonl'),line+'\n')}
const sourceHash=sha(await readFile(source));assert.equal(sourceHash,run.sourceSha256,'source file changed')
await mkdir(target,{recursive:true})

const app=await electron.launch({executablePath:process.env.LOTM_ELECTRON_RUNTIME,args:[repo],env:{...process.env,SHAKEINK_TEST_ROOT:appRoot,SHAKEINK_IMPORT_DEBUG:scenesOnly?'0':'1',SHAKEINK_IMPORT_ANCHOR_DIAGNOSTICS:'1'},timeout:60000})
app.process().stderr.on('data',bytes=>void appendFile(join(evidence,'app-stderr.log'),bytes.toString().split(/\r?\n/u).filter(l=>l&&!/sandbox_extension|disk_cache|Shared Dictionary|Unable to create cache/u.test(l)).map(l=>l.slice(0,600)+'\n').join('')))
let page,exitCode=1,acted=0,rosterStart,lastShot=0,lastStash=[],isolatedConfirmed=false,roleStartedAt,roleStartedTick,entityStartedAt,entityStartedTick
let sceneStartedAt,sceneStartedTick,sceneEntityStartedAt,sceneEntityStartedTick,sceneSessionId,sceneCheckpointSaved=false
const sceneDeadlineMs=420000,itemDeadlineMs=30000
let itemStartedAt,itemStartedTick,itemRecognitionStartedTick,itemRecognitionMs,firstEntityCallAt
// 识别场景 (step 11) alone must finish within 2 minutes, from entering the step to the waiting or failed state.
const sceneRecognitionDeadlineMs=120000
let sceneRecognitionStartedTick,sceneRecognitionResult
const samples=[]
let done618=false
const current=async()=>{for(let k=0;k<20;k++){const v=(await page.evaluate(()=>window.desktop.novelImport({type:'current'}))).view;if(v||k===19)return v;await page.waitForTimeout(250)}}
const shot=async name=>page.screenshot({path:join(evidence,`${String(++acted).padStart(3,'0')}-${name}.png`)})
const journal=async id=>JSON.parse(await readFile(join(appRoot,'novel-imports',id,'session.json'),'utf8'))
async function preserveSceneCheckpoint(reason,id=sceneSessionId){
 if(!scenesOnly||!isolatedConfirmed||sceneCheckpointSaved)return
 id??=(await current())?.id
 if(!id)return
 assert.ok(resolve(evidence).startsWith('/private/tmp/'),'scene checkpoints require private evidence')
 const snapshot=await journal(id)
 await writeFile(join(evidence,`scene-${reason}-session-private.json`),JSON.stringify(snapshot,null,2)+'\n',{flag:'wx',mode:0o600})
 sceneCheckpointSaved=true
}
const brief=v=>({revision:v.revision,phase:v.phase,step:v.wizard?.step,state:v.wizard?.stepState?.[v.wizard?.step],error:v.error,stepError:v.wizard?.stepError,lineProgress:v.wizard?.lineProgress})
const button=name=>page.getByRole('button',{name,exact:true})
const click=async(name,why)=>{if(charactersOnly&&name==='允许分析并导入'&&roleStartedTick===undefined){roleStartedAt=new Date().toISOString();roleStartedTick=performance.now()}if(scenesOnly&&name==='允许分析并导入'&&sceneStartedTick===undefined){sceneStartedAt=new Date().toISOString();sceneStartedTick=performance.now()}await log('click',{button:name,why});await button(name).click()}
const until=async(test,timeout=120000)=>{const end=Date.now()+timeout;for(;;){const v=await current();if(await test(v))return v;if(Date.now()>end)throw Error('timed out waiting for wizard state');await page.waitForTimeout(1000)}}
async function close(){
 if((charactersOnly||scenesOnly||itemsOnly)&&isolatedConfirmed)await app.evaluate(({dialog})=>{const original=dialog.showMessageBox.bind(dialog);dialog.showMessageBox=async(...args)=>{const options=args.at(-1);if(options?.message==='停止正在执行的任务后关闭？'&&options.buttons?.includes('停止任务并继续'))return {response:options.buttons.indexOf('停止任务并继续'),checkboxChecked:false};return original(...args)}})
 const exited=new Promise(r=>app.process().once('exit',(code,signal)=>r({code,signal})));await app.evaluate(({app})=>app.quit());return exited
}
// Retry a failed entity task once through the wizard's own 重试 button; never skip.
const retried=new Set(),characterRetries=new Map(),observedCharacterCalls=new Map()
const transientCharacterError=error=>/^模型服务返回(?:请求频率限制|服务器错误|服务过载)提示，请稍后重试$/u.test(error??'')

try{
 page=await app.firstWindow({timeout:60000});page.setDefaultTimeout(60000)
 const errors=[];page.on('pageerror',e=>errors.push(e.message))
 await button('导入作品').waitFor({timeout:60000})
 const boot=await page.evaluate(()=>window.desktop.bootstrap());assert.equal(boot.dataRoot,appRoot);isolatedConfirmed=true
 await app.evaluate(({dialog},paths)=>{dialog.showOpenDialog=async(...args)=>{const options=args.at(-1);return {canceled:false,filePaths:[options?.properties?.includes('openFile')?paths.source:paths.target]}}},{source,target})
 await save('launch.json',{launchedAt:new Date().toISOString(),pid:app.process().pid,picker:'controlled (dialog.showOpenDialog replaced), not the native dialog',shutdownConfirmation:charactersOnly||scenesOnly?'controlled stop prompt after evidence is preserved':'native',models:boot.models.map(m=>({name:m.name,modelId:m.modelId,provider:m.provider}))})
 let v=await current()
 if(scenesOnly||itemsOnly||verifyMode)assert.ok(!v,'scene performance acceptance requires a fresh session; existing progress cannot receive a new clock')
 if(!v){await log('new-session');await click('导入作品','start a new import');v=await until(v=>v?.wizard?.step==='files',180000);await save('session.json',{id:v.id,createdAt:(await journal(v.id)).createdAt,wizardVersion:(await journal(v.id)).wizardVersion})}
 else{assert.ok(v.wizard,'existing session is not a wizard session');await log('resume-session',{id:v.id,...brief(v)});if(!await page.locator('.ni-dialog').isVisible())await page.locator('.ni-task-button').click()}
 const id=v.id;sceneSessionId=id;let lastSignature='',lastChange=Date.now()
 for(;;){
  v=await current();const w=v.wizard,step=w.step,state=w.stepState[step]
  if(scenesOnly&&step==='detect-scene'&&sceneRecognitionStartedTick===undefined)sceneRecognitionStartedTick=performance.now()
  if(scenesOnly&&sceneRecognitionStartedTick!==undefined&&!sceneRecognitionResult&&(step!=='detect-scene'||state==='waiting'||state==='failed')){
   const durationMs=Math.round(performance.now()-sceneRecognitionStartedTick);sceneRecognitionResult={durationMs,deadlineMs:sceneRecognitionDeadlineMs,state,stepError:w.stepError??null,performancePassed:state!=='failed'&&durationMs<=sceneRecognitionDeadlineMs}
   await save('scene-recognition-timing.json',sceneRecognitionResult);await log('scene-recognition-timing',sceneRecognitionResult)
  }
  // 486: timing is recorded, not a pass condition. A step that makes no progress for 30 minutes is a stall.
  if(charactersOnly){const runtime=await readFile(join(appRoot,'novel-imports',id,'runtime.json'),'utf8').then(JSON.parse).catch(()=>null);for(const call of runtime?.calls??[])if(call.intent==='entity'&&call.kind==='character')observedCharacterCalls.set(call.operationId,{operationId:call.operationId,state:call.state,outcome:call.outcome,startedAt:call.startedAt,settledObservedAt:call.settledObservedAt})}
  if(imageServer&&step==='done'&&imageServer.state.requestsAtSave===undefined)imageServer.state.requestsAtSave=imageServer.state.requests
  const signature=JSON.stringify([v.revision,v.phase,step,state]);if(signature!==lastSignature){lastSignature=signature;lastChange=Date.now();await log('state',brief(v))}
  if(itemsOnly&&step==='detect-item'&&state==='failed'){await save('item-failed.json',{...brief(v)});await shot('detect-item-failed');exitCode=2;break}
  if(itemsOnly&&step==='detect-item'&&itemRecognitionStartedTick===undefined)itemRecognitionStartedTick=performance.now()
  if(itemsOnly&&step==='detect-item'&&state==='waiting'&&itemRecognitionMs===undefined){itemRecognitionMs=Math.round(performance.now()-itemRecognitionStartedTick);await log('item-recognition-timing',{durationMs:itemRecognitionMs})}
  if(itemsOnly&&step==='import-item'&&(v.error&&!/重新允许/u.test(v.error)||w.tasks.some(t=>t.state==='failed'))){
   const runtime=await readFile(join(appRoot,'novel-imports',id,'runtime.json'),'utf8').then(JSON.parse).catch(()=>null)
   await save('item-import-failed.json',{...brief(v),elapsedMs:itemStartedTick===undefined?null:Math.round(performance.now()-itemStartedTick),failed:w.tasks.filter(t=>t.state==='failed').map(t=>({id:t.id,error:t.error,attempts:t.attempts})),calls:(runtime?.calls??[]).filter(c=>c.intent==='entity'&&c.kind==='item').map(({startedAt,settledObservedAt,outcome,state})=>({startedAt,settledObservedAt,outcome,state}))})
   await shot('item-import-failed');await save('item-failed-session-private.json',await journal(id));if(v.phase==='running')await click('暂停','preserve the failure and stop new requests');exitCode=2;break
  }
  if(itemsOnly&&itemStartedTick!==undefined&&!itemResult&&step!=='import-item'){
   const completedTick=performance.now(),completedAt=new Date().toISOString(),durationMs=Math.round(completedTick-itemStartedTick)
   const s=await journal(id),list=(s.wizard.candidates.item??[]),chosen=list.filter(c=>c.selected),tasks=s.wizard.tasks.filter(t=>list.some(c=>c.id===t.candidateId)),artifacts=s.artifacts.filter(a=>a.kind==='item')
   const runtime=await readFile(join(appRoot,'novel-imports',id,'runtime.json'),'utf8').then(JSON.parse).catch(()=>null),calls=(runtime?.calls??[]).filter(c=>c.intent==='entity'&&c.kind==='item')
   const spans=calls.filter(c=>c.settledObservedAt).map(c=>Date.parse(c.settledObservedAt)-Date.parse(c.startedAt)).sort((a,b)=>a-b),pct=q=>spans.length?spans[Math.min(spans.length-1,Math.floor(q*spans.length))]:null
   assert.ok(chosen.length>0,'items were selected');assert.ok(tasks.every(t=>t.kind==='entity'),'no image tasks');assert.deepEqual(sorted(tasks.map(t=>t.candidateId)),sorted(chosen.map(c=>c.id)),'one task per selected item')
   assert.ok(tasks.every(t=>t.state==='done'),'every item task done');assert.deepEqual(s.wizard.skipped,[]);assert.deepEqual(sorted(artifacts.map(a=>a.id)),sorted(chosen.map(c=>c.id)),'artifact ids equal selected items')
   assert.equal(sha(await readFile(source)),sourceHash);assert.equal(s.workingRevision,0);assert.deepEqual(errors,[])
   const performancePassed=durationMs<=itemDeadlineMs
   const result={sessionId:id,chapters:s.chapters.length,units:s.workingUnits.length,items:list.length,selected:chosen.length,done:tasks.filter(t=>t.state==='done').length,failed:0,skipped:0,artifacts:artifacts.length,retriedTasks:tasks.filter(t=>t.attempts>0).length,itemDropped:s.wizard.dropped.length,observedEntityCalls:calls.length,callOutcomes:calls.reduce((o,c)=>(o[c.outcome??c.state]=(o[c.outcome??c.state]??0)+1,o),{}),callMs:{min:spans[0]??null,p50:pct(0.5),p90:pct(0.9),max:spans.at(-1)??null},firstEntityCallAt:calls.map(c=>c.startedAt).sort()[0]??null,itemRecognitionMs,itemStartedAt,completedAt,durationMs,deadlineMs:itemDeadlineMs,nextStep:step,performancePassed,bodyUnchanged:true,pageErrors:errors}
   await save('item-import-completed.json',result);await save('item-import-session-private.json',s);await log('item-import-completed',{durationMs,items:chosen.length,performancePassed});await shot('item-import-completed')
   try{const latest=await current();if(latest.phase==='running'&&await button('暂停').isVisible())await button('暂停').click({timeout:5000})}catch{}
   if(!worldMode||!performancePassed){exitCode=performancePassed?0:4;break}
   itemResult=result;continue
  }
  // 539: verify timing from entering step 21 until checks are shown and the step is waiting/failed; then 保存作品 regardless.
  if(verifyMode&&step==='verify'&&vfStartedTick===undefined){vfStartedTick=performance.now();vfStartedAt=new Date().toISOString();await log('verify-step-start')}
  if(verifyMode&&step==='verify'&&!vfResult&&Date.now()-lastShot>5000){lastShot=Date.now();vfSamples.push({ms:Math.round(performance.now()-vfStartedTick),state,checks:(w.checks??[]).map(c=>c.key+':'+c.ok)});await log('verify-progress',{state,checks:w.checks?.length??0})}
  if(verifyMode&&step==='verify'&&!vfResult&&(state==='waiting'||state==='failed')&&w.checks?.length){
   const durationMs=Math.round(performance.now()-vfStartedTick),s=await journal(id),rt=await readFile(join(appRoot,'novel-imports',id,'runtime.json'),'utf8').then(JSON.parse).catch(()=>null)
   const calls=(rt?.calls??[]).filter(c=>c.phase==='review'||c.intent==='reconcile').map(c=>({phase:c.phase,outcome:c.outcome??c.state,startedAt:c.startedAt,ms:c.settledObservedAt?Date.parse(c.settledObservedAt)-Date.parse(c.startedAt):null}))
   const l=calls.filter(c=>c.ms!==null&&c.startedAt>=vfStartedAt).map(c=>c.ms).sort((a,b)=>a-b)
   vfResult={performancePassed:durationMs<=vfDeadlineMs,durationMs,deadlineMs:vfDeadlineMs,stepState:state,checks:w.checks,verify:w.verify??null,pendingConflicts:v.conflicts.filter(c=>c.status==='pending').length,calls:{n:l.length,p50:l[l.length>>1]??null,max:l.at(-1)??null},dropped:w.dropped.map(d=>d.kind+':'+d.label+':'+d.reason).slice(0,200),samples:vfSamples,vfStartedAt}
   await save('verify-completed.json',vfResult);await save('verify-session-private.json',s);await log('verify-completed',{durationMs,performancePassed:vfResult.performancePassed});await shot('verify-completed')
   const saveButton=button('保存作品');assert.ok(await saveButton.isEnabled(),'保存作品 must be clickable after verify');await click('保存作品','539: save regardless of verify result');continue
  }
  // 535: foreshadow (step 20) timing, from entering step foreshadow until the wizard leaves it.
  if(foreshadowMode&&step==='foreshadow'&&fsStartedTick===undefined){fsStartedTick=performance.now();fsStartedAt=new Date().toISOString();await log('foreshadow-step-start')}
  if(foreshadowMode&&fsStartedTick!==undefined&&step!=='foreshadow'){
   const durationMs=Math.round(performance.now()-fsStartedTick),s=await journal(id),rt=await readFile(join(appRoot,'novel-imports',id,'runtime.json'),'utf8').then(JSON.parse).catch(()=>null)
   const calls=(rt?.calls??[]).filter(c=>c.phase==='analyze'&&c.intent==='touches').map(c=>({outcome:c.outcome??c.state,startedAt:c.startedAt,ms:c.settledObservedAt?Date.parse(c.settledObservedAt)-Date.parse(c.startedAt):null}))
   const fs=s.artifacts.filter(a=>a.kind==='foreshadow'),touches=fs.flatMap(a=>JSON.parse(a.facts.touches??'[]')),kinds=touches.reduce((o,t)=>(o[t.kind]=(o[t.kind]??0)+1,o),{}),status=fs.reduce((o,a)=>(o[a.facts.status]=(o[a.facts.status]??0)+1,o),{})
   const dropped=s.wizard.dropped.filter(d=>d.kind==='touch'||d.kind==='materialRef'),reasons=dropped.reduce((o,d)=>(o[d.kind+':'+d.reason]=(o[d.kind+':'+d.reason]??0)+1,o),{})
   const quality={foreshadows:fs.length,touches:touches.length,touchKinds:kinds,status,chaptersTouched:new Set(touches.map(t=>t.chapterIndex)).size,withEvent:touches.filter(t=>t.eventId).length,withNarrative:touches.filter(t=>t.narrativeId).length,refs:(s.wizard.foreshadowRefs??[]).length,droppedReasons:reasons,coverage:{touches:(s.coverage.touches??[]).length,units:s.workingUnits.length},titles:fs.map(a=>a.name)}
   const l=calls.filter(c=>c.ms!==null).map(c=>c.ms).sort((a,b)=>a-b)
   // 535 3R-2/3R-3: hard quality metrics against fs-r1, plus output usage of touches generations in this run.
   const spans=fs.map(a=>{const c=JSON.parse(a.facts.touches??'[]').map(t=>t.chapterIndex);return {n:c.length,span:c.length?Math.max(...c)-Math.min(...c):0}})
   const usage=(await readFile(join(evidence,'app-stderr.log'),'utf8').catch(()=>'')).split('\n').filter(l=>l.startsWith('import-usage ')).map(l=>{try{return JSON.parse(l.slice(13))}catch{return null}}).filter(u=>u&&u.intent==='touches')
   const out=usage.map(u=>u.outputTokens).sort((a,b)=>a-b),droppedTouches=dropped.filter(d=>d.kind==='touch').length
   const hard={resolved:status.RESOLVED??0,multiTouch:spans.filter(x=>x.n>1).length,span4:spans.filter(x=>x.span>=4).length,foreshadows:fs.length,dropRate:touches.length+droppedTouches?droppedTouches/(touches.length+droppedTouches):0}
   const hardPassed=hard.resolved>=20&&hard.multiTouch>=28&&hard.span4>=10&&hard.foreshadows>=100&&hard.dropRate<=0.1
   Object.assign(quality,{hard,hardPassed,usage:{generations:usage.length,lengthStops:usage.filter(u=>u.finishReason==='length').length,outputP50:out[out.length>>1]??null,outputMax:out.at(-1)??null,lanes:[...new Set(usage.map(u=>u.lane))]}})
   const result={performancePassed:durationMs<=fsDeadlineMs&&s.wizard.stepState.foreshadow==='done',durationMs,deadlineMs:fsDeadlineMs,stepState:s.wizard.stepState.foreshadow,calls:{n:calls.length,p50:l[l.length>>1]??null,max:l.at(-1)??null,sum:l.reduce((a,b)=>a+b,0)},callOutcomes:calls.reduce((o,c)=>(o[c.outcome]=(o[c.outcome]??0)+1,o),{}),quality,uiSamples:fsSamples,fsStartedAt,nextStep:step,pageErrors:errors}
   await save('foreshadow-calls.json',calls);await save('foreshadow-import-completed.json',result);await save('foreshadow-session-private.json',s);await log('foreshadow-import-completed',{durationMs,performancePassed:result.performancePassed,foreshadows:fs.length});await shot('foreshadow-completed')
   exitCode=result.performancePassed?0:4;break
  }
  if(foreshadowMode&&step==='foreshadow'&&state==='failed'){await save('foreshadow-failed.json',{...brief(v),elapsedMs:Math.round(performance.now()-fsStartedTick)});await save('foreshadow-failed-session-private.json',await journal(id));await shot('foreshadow-failed');exitCode=2;break}
  if(foreshadowMode&&step==='foreshadow'&&Date.now()-lastShot>5000){lastShot=Date.now();const text=await page.locator('.ni-progress-hero').innerText().catch(()=>null);fsSamples.push({ms:Math.round(performance.now()-fsStartedTick),text,foreshadowProgress:w.foreshadowProgress??null});await log('foreshadow-progress',{text,foreshadowProgress:w.foreshadowProgress??null});if(fsSamples.length===3)await shot('foreshadow-progress')}
  // 531: outline (step 19) timing, from entering step outline until the wizard leaves it.
  if(outlineMode&&step==='outline'&&outlineStartedTick===undefined){outlineStartedTick=performance.now();outlineStartedAt=new Date().toISOString();await log('outline-step-start')}
  if(outlineMode&&outlineStartedTick!==undefined&&step!=='outline'){
   const durationMs=Math.round(performance.now()-outlineStartedTick),s=await journal(id),rt=await readFile(join(appRoot,'novel-imports',id,'runtime.json'),'utf8').then(JSON.parse).catch(()=>null)
   const calls=(rt?.calls??[]).filter(c=>c.phase==='analyze'&&c.kind==='outline').map(c=>({outcome:c.outcome??c.state,startedAt:c.startedAt,ms:c.settledObservedAt?Date.parse(c.settledObservedAt)-Date.parse(c.startedAt):null}))
   const outl=s.artifacts.filter(a=>a.kind==='outline'&&a.facts.chapterIndex!==undefined),lens=outl.map(a=>a.text.length).sort((a,b)=>a-b)
   const quality={chapterOutlines:outl.length,chapters:s.chapters.length,distinctChapters:new Set(outl.map(a=>a.facts.chapterIndex)).size,textLen:{min:lens[0]??null,p50:lens[lens.length>>1]??null,max:lens.at(-1)??null,sum:lens.reduce((a,b)=>a+b,0)},evidence:outl.reduce((n,a)=>n+a.evidence.length,0),coverage:{outline:(s.coverage.outline??[]).length,units:s.workingUnits.length}}
   const l=calls.filter(c=>c.ms!==null).map(c=>c.ms).sort((a,b)=>a-b)
   const result={performancePassed:durationMs<=outlineDeadlineMs&&s.wizard.stepState.outline==='done',durationMs,deadlineMs:outlineDeadlineMs,stepState:s.wizard.stepState.outline,calls:{n:calls.length,p50:l[l.length>>1]??null,max:l.at(-1)??null,sum:l.reduce((a,b)=>a+b,0)},callOutcomes:calls.reduce((o,c)=>(o[c.outcome]=(o[c.outcome]??0)+1,o),{}),quality,outlineStartedAt,nextStep:step,pageErrors:errors}
   await save('outline-calls.json',calls);await save('outline-import-completed.json',result);await save('outline-session-private.json',s);await log('outline-import-completed',{durationMs,performancePassed:result.performancePassed});await shot('outline-completed')
   try{const latest=await current();if(latest.phase==='running'&&await button('暂停').isVisible())await button('暂停').click({timeout:5000})}catch{}
   exitCode=result.performancePassed?0:4;break
  }
  if(outlineMode&&step==='outline'&&state==='failed'){await save('outline-failed.json',{...brief(v),elapsedMs:Math.round(performance.now()-outlineStartedTick)});await save('outline-failed-session-private.json',await journal(id));await shot('outline-failed');exitCode=2;break}
  if(outlineMode&&step==='outline'&&Date.now()-lastShot>10000){lastShot=Date.now();await log('outline-progress',{lineProgress:w.lineProgress})}
  // 517: worldline+narrative timing, from entering step 17 (worldline) until the wizard leaves step 18 (narrative).
  if(linesMode&&(step==='worldline'||step==='narrative')&&!linesStepTicks[step]){linesStepTicks[step]=performance.now();if(step==='worldline'){linesStartedTick=linesStepTicks[step];linesStartedAt=new Date().toISOString()}await log('lines-step-start',{step})}
  if(linesMode&&linesStartedTick!==undefined&&step!=='worldline'&&step!=='narrative'){
   const durationMs=Math.round(performance.now()-linesStartedTick),s=await journal(id),rt=await readFile(join(appRoot,'novel-imports',id,'runtime.json'),'utf8').then(JSON.parse).catch(()=>null)
   const calls=(rt?.calls??[]).filter(c=>c.phase==='analyze'&&(c.kind==='worldline'||c.kind==='narrative')).map(c=>({kind:c.kind,outcome:c.outcome??c.state,startedAt:c.startedAt,ms:c.settledObservedAt?Date.parse(c.settledObservedAt)-Date.parse(c.startedAt):null}))
   const events=s.artifacts.filter(a=>a.kind==='worldline'),narr=s.artifacts.filter(a=>a.kind==='narrative'),eventIds=new Set(events.map(e=>e.id))
   const refs=narr.flatMap(a=>JSON.parse(a.facts.refs??'[]')),people=events.flatMap(a=>JSON.parse(a.facts.people??'[]'))
   const quality={events:events.length,lines:new Set(events.map(e=>e.facts.lineId)).size,eventsWithPeople:events.filter(a=>JSON.parse(a.facts.people??'[]').length).length,peopleRefs:people.length,timeKinds:events.reduce((o,a)=>(o[a.facts.timeKind]=(o[a.facts.timeKind]??0)+1,o),{}),eventParents:events.filter(a=>a.facts.parentId).length,narratives:narr.length,chaptersWithNarrative:new Set(narr.map(a=>a.facts.chapterIndex)).size,chapters:s.chapters.length,narrativeRefs:refs.length,danglingRefs:refs.filter(r=>!eventIds.has(r.eventId)).length,narrativesWithNarrator:narr.filter(a=>a.facts.narrator).length,eventsReferenced:new Set(refs.map(r=>r.eventId)).size,evidence:[...events,...narr].reduce((n,a)=>n+a.evidence.length,0),coverage:{worldline:(s.coverage.worldline??[]).length,narrative:(s.coverage.narrative??[]).length,units:s.workingUnits.length}}
   const per=k=>{const l=calls.filter(c=>c.kind===k&&c.ms!==null).map(c=>c.ms).sort((a,b)=>a-b);return {n:calls.filter(c=>c.kind===k).length,p50:l[Math.floor(l.length/2)]??null,max:l.at(-1)??null,sum:l.reduce((a,b)=>a+b,0)}}
   const result={performancePassed:durationMs<=linesDeadlineMs&&s.wizard.stepState.worldline==='done'&&s.wizard.stepState.narrative==='done',durationMs,deadlineMs:linesDeadlineMs,worldlineMs:Math.round((linesStepTicks.narrative??performance.now())-linesStartedTick),narrativeMs:linesStepTicks.narrative?Math.round(performance.now()-linesStepTicks.narrative):null,stepState:{worldline:s.wizard.stepState.worldline,narrative:s.wizard.stepState.narrative},calls:{worldline:per('worldline'),narrative:per('narrative')},callOutcomes:calls.reduce((o,c)=>(o[c.kind+':'+c.outcome]=(o[c.kind+':'+c.outcome]??0)+1,o),{}),quality,dropped:s.wizard.dropped.filter(d=>d.kind!=='settings'),linesStartedAt,nextStep:step,pageErrors:errors}
   await save('lines-calls.json',calls);await save('lines-import-completed.json',result);await save('lines-session-private.json',s);await log('lines-import-completed',{durationMs,performancePassed:result.performancePassed});await shot('lines-completed')
   try{const latest=await current();if(latest.phase==='running'&&await button('暂停').isVisible())await button('暂停').click({timeout:5000})}catch{}
   exitCode=result.performancePassed?0:4;break
  }
  if(linesMode&&(step==='worldline'||step==='narrative')&&state==='failed'){await save(`lines-failed-${step}.json`,{...brief(v),elapsedMs:Math.round(performance.now()-linesStartedTick)});await save('lines-failed-session-private.json',await journal(id));await shot('lines-failed');exitCode=2;break}
  if(linesMode&&(step==='worldline'||step==='narrative')&&Date.now()-lastShot>10000){lastShot=Date.now();await log('lines-progress',{step,lineProgress:w.lineProgress})}
  // 510: settings-only runs have no detect-world click; the clock starts on entering import-world.
  if(settingsOnly&&step==='import-world'&&worldStartedTick===undefined){worldStartedAt=new Date().toISOString();worldStartedTick=performance.now();await log('settings-clock-start')}
  if(settingsOnly&&step==='import-world'&&Date.now()-lastShot>5000){lastShot=Date.now();await log('settings-progress',{tasks:w.tasks.filter(t=>t.kind==='settings').map(t=>t.settingsKind+':'+t.state)})}
  if(worldMode&&step==='import-world'){const rt=await readFile(join(appRoot,'novel-imports',id,'runtime.json'),'utf8').then(JSON.parse).catch(()=>null);for(const c of rt?.calls??[])if(c.phase==='analyze'&&(c.intent==='entity'&&c.kind==='world'||!c.intent&&['theme','style','goldenFinger','trope'].includes(c.kind)))worldCalls.set(c.operationId,{kind:c.kind,intent:c.intent??null,state:c.state,outcome:c.outcome??null,startedAt:c.startedAt,settledObservedAt:c.settledObservedAt??null})}
  if(worldMode&&step==='import-world'&&(v.error&&!/重新允许/u.test(v.error)||w.tasks.some(t=>t.state==='failed'))){await save('world-calls-on-failure.json',[...worldCalls.values()]);await save('world-import-failed.json',{...brief(v),failed:w.tasks.filter(t=>t.state==='failed').map(t=>({id:t.id,candidateId:t.candidateId,settingsKind:t.settingsKind,error:t.error,attempts:t.attempts}))});await shot('world-import-failed');await save('world-failed-session-private.json',await journal(id));if(v.phase==='running')await click('暂停','preserve the failure');exitCode=2;break}
  if(worldMode&&worldStartedTick!==undefined&&step!=='import-world'){
   const s=await journal(id),list=s.wizard.candidates.world??[],tasks=s.wizard.tasks.filter(t=>list.some(c=>c.id===t.candidateId)||t.kind==='settings'),artifacts=s.artifacts.filter(a=>a.kind==='world')
   const calls=[...worldCalls.values()],spans=calls.filter(c=>c.settledObservedAt).map(c=>Date.parse(c.settledObservedAt)-Date.parse(c.startedAt)).sort((a,b)=>a-b),pct=q=>spans.length?spans[Math.min(spans.length-1,Math.floor(q*spans.length))]:null
   const mainTask=tasks.find(t=>list.find(c=>c.id===t.candidateId&&c.kind==='world'&&!c.parentId)),durationMs=Math.round(performance.now()-worldStartedTick)
   const result={performancePassed:durationMs<=worldDeadlineMs&&tasks.every(t=>t.state==='done'),deadlineMs:worldDeadlineMs,observedCalls:calls.length,callOutcomes:calls.reduce((o,c)=>(o[c.outcome??c.state]=(o[c.outcome??c.state]??0)+1,o),{}),callMs:{min:spans[0]??null,p50:pct(0.5),p90:pct(0.9),max:spans.at(-1)??null},retriedTasks:tasks.filter(t=>t.attempts>0).length,mainWorldAttempts:mainTask?.attempts??null,sessionId:id,worlds:list.filter(c=>c.kind==='world').length,settings:list.filter(c=>c.kind==='world-setting').length,tasks:tasks.length,done:tasks.filter(t=>t.state==='done').length,failed:tasks.filter(t=>t.state==='failed').length,skipped:s.wizard.skipped,dropped:s.wizard.dropped,artifacts:artifacts.length,durationMs,worldStartedAt,nextStep:step,item:itemResult,pageErrors:errors}
   await save('world-calls.json',calls.map(c=>({kind:c.kind,intent:c.intent,outcome:c.outcome,startedAt:c.startedAt,ms:c.settledObservedAt?Date.parse(c.settledObservedAt)-Date.parse(c.startedAt):null})));await save('world-import-completed.json',result);await save('world-import-session-private.json',s);await log('world-import-completed',{done:result.done,tasks:result.tasks,durationMs:result.durationMs});await shot('world-import-completed')
   try{const latest=await current();if(latest.phase==='running'&&await button('暂停').isVisible())await button('暂停').click({timeout:5000})}catch{}
   exitCode=result.failed||tasks.some(t=>t.state!=='done'&&t.state!=='skipped')?2:result.performancePassed?0:4;break
  }
  if(itemsOnly&&step==='import-item'&&Date.now()-lastShot>5000){lastShot=Date.now();await log('item-progress',{done:w.tasks.filter(t=>t.state==='done').length,total:w.tasks.length,running:w.tasks.filter(t=>t.state==='running').length})}
  if(charactersOnly&&step==='detect-scene'){
   const completedAt=new Date().toISOString(),completedTick=performance.now(),roleDurationMs=roleStartedTick===undefined?null:Math.round(completedTick-roleStartedTick),entityDurationMs=entityStartedTick===undefined?null:Math.round(completedTick-entityStartedTick),performancePassed=roleDurationMs!==null&&roleDurationMs<=300000
   const s=await journal(id),list=s.wizard.candidates.character,tasks=s.wizard.tasks.filter(t=>t.kind==='entity'&&list.some(c=>c.id===t.candidateId)),artifacts=s.artifacts.filter(a=>a.kind==='character')
   assert.ok(list.length>0&&list.every(c=>c.selected));assert.equal(tasks.length,list.length);assert.deepEqual(sorted(tasks.map(t=>t.candidateId)),sorted(list.map(c=>c.id)));assert.ok(tasks.every(t=>t.state==='done'));assert.deepEqual(s.wizard.skipped,[]);assert.deepEqual(s.wizard.dropped,[])
   assert.deepEqual(sorted(artifacts.map(a=>a.id)),sorted(list.map(c=>c.id)))
   const {importNativeMappings}=await import('/Users/dt_flys/Projects/shakeink-desktop/desktop/core/novel-import-semantic-state.ts'),mapping=importNativeMappings(artifacts),ids=new Set(artifacts.map(a=>a.id))
   assert.equal(mapping.projectableIds.length,list.length);assert.equal(mapping.mappingWarnings.length,0)
   let relationships=0,linkedRelationships=0
   for(const a of artifacts)for(const relation of JSON.parse(a.facts.relationships??'[]')){relationships++;if(relation.characterId){linkedRelationships++;assert.ok(ids.has(relation.characterId))}}
   assert.equal(sha(await readFile(source)),sourceHash);assert.equal(s.chapters.length,expected.length);assert.equal(sha(s.workingProse),run.expectedBodySha256);assert.equal(s.workingRevision,0);assert.deepEqual(errors,[])
   await save('characters-completed.json',{sessionId:id,sourceSha256:sourceHash,chapters:s.chapters.length,characters:list.length,done:tasks.length,failed:0,skipped:0,dropped:0,relationships,linkedRelationships,mappingWarnings:mapping.mappingWarnings.length,bodyUnchanged:true,pageErrors:errors,nextStep:step,retries:Object.fromEntries(characterRetries),observedEntityCalls:[...observedCharacterCalls.values()],roleStartedAt,entityStartedAt,completedAt,roleDurationMs,entityDurationMs,deadlineMs:300000,performancePassed})
   // Raw material stays only in the isolated /private/tmp run, never in repository evidence.
   await save('characters-session-private.json',s);exitCode=performancePassed?0:4
   // All character assertions and the fixed timing are already preserved. The
   // next recognition may finish before its pause button renders; closing the
   // isolated app below also drains it through the declared stop confirmation.
   try{const latest=await current();if(latest.phase==='running'&&await button('暂停').isVisible()){await log('click',{button:'暂停',why:'character evidence saved; stop the next recognition'});await button('暂停').click({timeout:5000})}await shot('characters-completed')}catch(error){await log('post-character-cleanup',{message:String(error?.message??error).slice(0,300)})}
   break
  }
  if(charactersOnly&&step==='import-char'&&(v.error&&!/重新允许/u.test(v.error)||w.tasks.some(t=>t.state==='failed'&&!transientCharacterError(t.error)))){
   await save(`characters-failed-r${v.revision}.json`,{...brief(v),roleDurationMs:roleStartedTick===undefined?null:Math.round(performance.now()-roleStartedTick),entityDurationMs:entityStartedTick===undefined?null:Math.round(performance.now()-entityStartedTick),observedEntityCalls:[...observedCharacterCalls.values()],failed:w.tasks.filter(t=>t.state==='failed').map(t=>({id:t.id,error:t.error,attempts:t.attempts}))});await shot('characters-failed');await save('characters-failed-session-private.json',await journal(id))
   if(v.phase==='running')await click('暂停','preserve a non-transient failure for repair and stop new requests')
   exitCode=2;break
  }
  if(charactersOnly&&step==='import-char')await log('character-progress',{tasks:w.tasks.length,done:w.tasks.filter(t=>t.state==='done').length,failed:w.tasks.filter(t=>t.state==='failed').length,running:w.tasks.filter(t=>t.state==='running').length})
  if(scenesOnly&&step==='verify'&&!retried.has('scene-evidence')){
   const completedAt=new Date().toISOString(),completedTick=performance.now(),durationMs=sceneStartedTick===undefined?null:completedTick-sceneStartedTick,entityDurationMs=sceneEntityStartedTick===undefined?null:completedTick-sceneEntityStartedTick,performancePassed=durationMs!==null&&entityDurationMs!==null&&durationMs<=sceneDeadlineMs
   // 486: every selected scene imported, deferred ones listed; the step advanced on its own.
   const s=await journal(id),list=s.wizard.candidates.scene??[],chosen=list.filter(c=>c.selected),tasks=s.wizard.tasks.filter(t=>t.kind==='entity'&&list.some(c=>c.id===t.candidateId)),artifacts=s.artifacts.filter(a=>a.kind==='scene')
   assert.ok(chosen.length>0);assert.deepEqual(sorted(tasks.map(t=>t.candidateId)),sorted(chosen.map(c=>c.id)),'one task per selected scene and none for deferred or excluded');assert.ok(tasks.every(t=>t.state==='done'));assert.deepEqual(sorted(artifacts.map(a=>a.id)),sorted(chosen.map(c=>c.id)))
   assert.deepEqual(s.wizard.skipped,[]);assert.deepEqual(sorted(s.coverage['roster:scene']),sorted(s.workingUnits.map(u=>u.id)));assert.ok(artifacts.every(a=>list.find(c=>c.id===a.id)?.name===a.name))
   await log('dotted-names',{count:list.filter(c=>c.name.includes('·')).length})
   const mapping={mappingWarnings:[]}
   const keep=expected.filter(c=>c.volumeName===VOLUME);assert.equal(s.chapters.length,keep.length);for(const [i,c] of s.chapters.entries())assert.equal(c.title,keep[i].title)
   const ids=new Set(artifacts.map(a=>a.id));for(const a of artifacts)if(a.facts.parentId)assert.ok(ids.has(a.facts.parentId),'imported parent exists');const probe=s.wizard.candidates.scene.find(c=>c.id===globalThis.uncheckedParent?.childId);if(probe){const a=artifacts.find(a=>a.id===probe.id);assert.ok(a,'child of the unchecked parent imported');assert.equal(a.facts.parentId,undefined,'child becomes top level')}await save('parent-probe.json',{...globalThis.uncheckedParent,childImported:!!probe,dropped:s.wizard.dropped.filter(d=>d.kind==='parent')})
   assert.equal(sha(await readFile(source)),sourceHash);assert.equal(s.workingRevision,0);assert.deepEqual(errors,[])
   const summary=v.wizard.sceneIdentitySummary
   await save('scenes-completed.json',{sessionId:id,chapters:s.chapters.length,units:s.workingUnits.length,scenes:list.length,selected:chosen.length,excluded:list.filter(c=>c.sceneExcluded).length,deferred:summary?.deferredTotal??summary?.deferred?.length??0,states:tasks.reduce((o,t)=>(o[t.state]=(o[t.state]??0)+1,o),{}),artifacts:artifacts.length,parents:artifacts.filter(a=>a.facts.parentId).length,dropped:s.wizard.dropped.length,mappingWarnings:mapping.mappingWarnings.length,pageErrors:errors,sceneStartedAt,sceneEntityStartedAt,completedAt,durationMs,entityDurationMs})
   await save('scenes-session-private.json',s);await shot('scenes-completed');retried.add('scene-evidence')
  }
  if(scenesOnly&&step==='import-scene'&&(v.error&&!/重新允许/u.test(v.error)||w.tasks.some(t=>t.state==='failed'))){await save(`scene-failed-r${v.revision}.json`,{...brief(v),failed:w.tasks.filter(t=>t.state==='failed').map(t=>({id:t.id,error:t.error}))});await save('scene-failed-session-private.json',await journal(id));await shot('scene-failed');exitCode=2;break}
  if(v.phase==='completed'&&verifyMode){
   const novelId=v.publication?.novelId;assert.ok(novelId,'publication novelId');const s=JSON.parse(await readFile(join(evidence,'verify-session-private.json'),'utf8'))
   const get=async path=>page.evaluate(async path=>{const r=await fetch(path);return {status:r.status,body:await r.json()}},path)
   const pick=async(path,key)=>{const r=await get(`/api/novels/${novelId}/${path}`);assert.equal(r.status,200,path);return r.body[key]}
   const work={characters:await pick('characters','characters'),scenes:await pick('scenes','scenes'),items:await pick('items','items'),worlds:await pick('worlds','worlds'),foreshadows:await pick('foreshadows','foreshadows'),tropes:await pick('tropes','tropes'),theme:await pick('theme','theme'),settings:await pick('settings','settings'),volumes:await pick('outline','volumes'),planning:(await get(`/api/novels/${novelId}/planning`)).body}
   const saved=JSON.parse(await readFile(join(appRoot,'novel-imports',id,'session.json'),'utf8').catch(()=>'null'))??s
   const art=saved.artifacts,kind=k=>art.filter(a=>a.kind===k),names=list=>sorted(list.map(x=>x.name??x.title??x.category))
   const chapters=work.volumes.flatMap(vol=>vol.chapters),bodies=[]
   for(const c of chapters){const r=await get(`/api/novels/${novelId}/chapters/${c.id}`);bodies.push(r.body.chapter)}
   const cmp={
    characters:{work:work.characters.length,session:kind('character').length,namesEqual:JSON.stringify(names(work.characters))===JSON.stringify(sorted(kind('character').map(a=>a.name)))},
    scenes:{work:work.scenes.length,session:kind('scene').length},
    items:{work:work.items.length,session:kind('item').length,namesEqual:JSON.stringify(names(work.items))===JSON.stringify(sorted(kind('item').map(a=>a.name)))},
    worlds:{work:work.worlds.length,settings:work.settings.length,session:kind('world').length},
    foreshadows:{work:work.foreshadows.length,session:kind('foreshadow').length},
    tropes:{work:work.tropes.length,session:kind('trope').length},
    theme:{work:!!work.theme?.synopsis,session:kind('theme').length},
    style:{session:kind('style').length,workStyle:work.settings.filter(x=>x.type==='STYLE').length},
    goldenFinger:{session:kind('goldenFinger').length,work:work.settings.filter(x=>x.type==='GOLD_FINGER').length},
    worldline:{session:kind('worldline').length,workEvents:work.planning?.planning?.events?.length??work.planning?.events?.length??null},
    narrative:{session:kind('narrative').length,workCards:work.planning?.planning?.cards?.length??work.planning?.cards?.length??null},
    chapters:{work:chapters.length,session:saved.chapters.length,bodyEqual:saved.chapters.every((c,i)=>bodies[i]?.content===c.content),outlineEqual:saved.chapters.every((c,i)=>(chapters[i]?.outline??'')===(c.outline??'')),outlinesFilled:chapters.filter(c=>c.outline).length}
   }
   await save('work-readback.json',{novelId,cmp});
   if(worldlineOnly||process.env.LOTM_TARGETS){const p=work.planning?.planning??work.planning?.data??work.planning;const worlds=p?.worlds??[],events=p?.events??[];{const n=events.length||1;await save('grade-stats.json',{events:events.length,categoryNotOther:events.filter(e=>(e.category??'其他')!=='其他').length/n,importanceNot1:events.filter(e=>(e.importance??1)!==1).length/n,peopleNonEmpty:events.filter(e=>(e.people?.length??0)>0).length/n,byCategory:Object.fromEntries(['冲突','谋划','揭示','关系','成长','变故','其他'].map(c=>[c,events.filter(e=>(e.category??'其他')===c).length])),byImportance:[1,2,3].map(i=>events.filter(e=>(e.importance??1)===i).length),hierarchy:(()=>{const parents=events.filter(e=>events.some(c=>c.parent===e.id)),children=events.filter(e=>e.parent);const sizes=parents.map(p=>events.filter(c=>c.parent===p.id).length).sort((x,y)=>x-y);return {parents:parents.length,children:children.length,childShare:children.length/n,sizeMin:sizes[0]??0,sizeMedian:sizes[sizes.length>>1]??0,sizeMax:sizes.at(-1)??0,parentByCategory:Object.fromEntries(["冲突","谋划","揭示","关系","成长","变故","其他"].map(c=>[c,parents.filter(e=>e.category===c).length])),parentByImportance:[1,2,3].map(i=>parents.filter(e=>e.importance===i).length)}})()})}const ev=events.map(e=>({id:e.id,line:e.line,title:e.title,kind:e.time?.kind,value:e.time?.value,label:e.time?.label,people:e.people?.length??0}));const pending=ev.filter(e=>e.kind==='unknown').length;let monotone=true;for(const w of worlds){const l=ev.filter(e=>e.line===w.id);for(let i=1;i<l.length;i++)if(!(l[i].value>l[i-1].value))monotone=false}
    const text=e=>(e.title+' '+(events.find(x=>x.id===e.id)?.fact??''));const find=re=>ev.findIndex(e=>re.test(text(e)));const anchors={firstZangwill:find(/赞格威尔|0-08/u),crossing:find(/穿越|周明瑞/u),joinNighthawks:find(/加入值夜者|成为值夜者|值夜者小队/u),leaveTingen:ev.length-1-[...ev].reverse().findIndex(e=>/离开廷根|前往贝克兰德|火车|离开/u.test(text(e))),last:ev.length-1};const chaptersWithEvents=new Set((s.artifacts??[]).filter(a=>a.kind==='worldline').map(a=>a.evidence?.[0]?.unitId)).size
    {const parents=events.filter(e=>events.some(c=>c.parent===e.id));await save('group-sample.json',parents.map(p=>({parent:p.title,category:p.category,importance:p.importance,members:events.filter(c=>c.parent===p.id).map(c=>c.title)})))}
    await save('worldline-anchors.json',{anchors,first5:ev.slice(0,5).map(e=>[e.title,e.label]),last5:ev.slice(-5).map(e=>[e.title,e.label]),eventUnits:chaptersWithEvents})
    await save('worldline-readback.json',{novelId,worlds:worlds.map(w=>({id:w.id,name:w.name,calendar:w.calendar,events:ev.filter(e=>e.line===w.id).length})),events:ev.length,pending,strictlyIncreasingInSavedOrder:monotone,list:ev});await log('worldline-readback',{worlds:worlds.length,events:ev.length,pending,monotone})
    try{await page.keyboard.press('Escape').catch(()=>{});await page.waitForTimeout(1000);const row=page.locator('.tree-scroll').getByText('世界线',{exact:true}).first();if(!await row.isVisible().catch(()=>false)){await page.locator(`.tree-scroll [title="${v.title}"]`).first().click({timeout:10000});await page.waitForTimeout(1500)}await row.click({timeout:10000});await page.waitForTimeout(3000);await shot('worldline-timeline');const tb=page.getByRole('button',{name:'事件表',exact:true}).first();await tb.click({timeout:10000});await page.waitForTimeout(2000);await shot('worldline-table')}catch(error){await log('worldline-panel-failed',{error:String(error).slice(0,200)})}
   }await log('work-readback',cmp)
   // 542: no knowledge notes anywhere in the saved work; theme position fields inferred.
   {const note=/[（(]\s*(?:可靠性|信息来源|信息归属|适用时间范围|适用时段)\s*[：:]/u,deep=v=>typeof v==='string'?[v]:Array.isArray(v)?v.flatMap(deep):v&&typeof v==='object'?Object.values(v).flatMap(deep):[]
    const groups={characters:work.characters,scenes:work.scenes,items:work.items,worlds:work.worlds,foreshadows:work.foreshadows,tropes:work.tropes,theme:work.theme,settings:work.settings,volumes:work.volumes.map(v=>({title:v.title,summary:v.summary,chapters:v.chapters.map(c=>({title:c.title,outline:c.outline}))})),planning:work.planning,chapterOutlines:bodies.map(b=>b?.outline??'')}
    const hits={};let total=0;for(const [k,v] of Object.entries(groups)){const texts=deep(v).filter(t=>note.test(t));hits[k]=texts.length;total+=texts.length}
    const t=work.theme??{},theme={channel:t.channel,genre:t.genre,length:t.length,tags:t.tags,sellingPoints:(t.sellingPoints??'').slice(0,200),targetAudience:(t.targetAudience??'').slice(0,200),synopsis:(t.synopsis??'').slice(0,300),synopsisChars:[...(t.synopsis??'')].length,authorPosition:t.authorPosition??null}
    const profile=art.find(a=>a.id==='import-theme-profile')
    await save('quality-readback.json',{novelId,annotationHits:hits,annotationTotal:total,theme,profileArtifact:!!profile,dropped:w.dropped?.filter(d=>d.kind==='settings')});await log('quality-readback',{total,hits,theme})
    // Theme panel screenshot: open 主题 from the work tree.
    try{const themeRow=page.locator('.tree-scroll').getByText('主题',{exact:true}).first();if(!await themeRow.isVisible().catch(()=>false)){await page.locator(`.tree-scroll [title="${v.title}"]`).first().click({timeout:10000});await page.waitForTimeout(1500)}await themeRow.click({timeout:10000});await page.waitForTimeout(3000);await shot('theme-panel')}catch(error){await log('theme-panel-failed',{error:String(error).slice(0,200)})}
   }
   // Right-side navigation: the imported work and its expanded tree.
   await page.keyboard.press('Escape').catch(()=>{});await page.waitForTimeout(1500);await shot('nav-after-save')
   try{await page.getByText(v.title,{exact:true}).first().click({timeout:10000});await page.waitForTimeout(2000);await shot('nav-work-expanded')}catch(error){await log('nav-expand-failed',{error:String(error).slice(0,200)})}
   if(imageServer){assert.equal(imageServer.state.requestsAtSave,0,'IIQ-E03: no image request before saving');const s617=JSON.parse(await readFile(join(appRoot,'novel-imports',id,'session.json'),'utf8').catch(()=>'null'));const done=await page.locator('.ni-notice').allInnerTexts().catch(()=>[])
    await save('image-import-phase.json',{imageRequestsDuringImport:imageServer.state.requestsAtSave??imageServer.state.requests,imageTasks:(s617?.wizard?.tasks??[]).filter(t=>t.kind==='image').length,deferredImages:s617?.wizard?.deferredImages?{character:s617.wizard.deferredImages.character?.images}:null,completionNotices:done})}
   await save('completed.json',{publication:v.publication,summary:v.summary,notFound:v.notFound,checks:w.checks});exitCode=0;break
  }
  if(v.phase==='completed'){const s=await journal(id);if(scenesOnly){assert.ok(retried.has('scene-evidence'));assert.equal(sha(await readFile(source)),sourceHash);assert.deepEqual(errors,[]);await save('published-session-private.json',s)}await save('completed.json',{publication:v.publication,summary:v.summary,notFound:v.notFound,checks:w.checks});await shot('completed');exitCode=0;break}
  if(v.phase==='conflicts'&&!(verifyMode&&(step==='verify'||step==='done'))){await preserveSceneCheckpoint('conflicts',id);await save(`conflicts-r${v.revision}.json`,{conflicts:v.conflicts.filter(c=>c.status==='pending').map(c=>({id:c.id,kind:c.kind,field:c.field,artifactName:c.artifactName}))});await shot('conflicts');exitCode=2;break}
  if(state==='failed'){
   await save(`failed-${step}-r${v.revision}.json`,{...brief(v),tasks:w.tasks?.filter(t=>t.state==='failed').map(t=>({id:t.id,kind:t.kind,error:t.error,attempts:t.attempts}))});await shot(`failed-${step}`)
   // A failed recognition or line step gets one 重新识别/重试 through the real UI per driver run; never 跳过.
   if(scenesOnly){await save('scene-failed-session-private.json',await journal(id));exitCode=2;break}
   const again=[button('重新识别'),button('重试')];let clicked=false
   if(!retried.has('step:'+step))for(const b of again)if(await b.first().isVisible()){retried.add('step:'+step);await log('click',{button:await b.first().innerText(),why:'retry a failed step once',error:w.stepError});await b.first().click();clicked=true;break}
   if(!clicked){exitCode=2;break}
   await page.waitForTimeout(3000);continue
  }
  // After a restart every grant is gone. The wizard shows 允许并继续(导入) whenever it needs permission again;
  // a paused step that waits for the author continues with its own buttons below.
  if(worldMode&&(v.phase==='paused'||v.error&&/重新允许/u.test(v.error))){const s=await journal(id);await save(`unexpected-pause-r${v.revision}.json`,{...brief(v),epoch:s.epoch,resumePhase:s.resumePhase,error:s.error,targetNeedsAuthorization:s.targetNeedsAuthorization,pauseProof:s.runtimePauseProof?{state:s.runtimePauseProof.state,calls:s.runtimePauseProof.calls?.length}:null,running:s.wizard.tasks.filter(t=>t.state==='paused'||t.state==='running').length});await shot('unexpected-pause');exitCode=2;break}
  if(v.phase==='paused'||v.error&&/重新允许/u.test(v.error)){
   const resume=[button('允许并继续导入'),button('允许并继续')];let clicked=false
   for(const b of resume)if(await b.first().isVisible()){await shot('resume-consent');await log('click',{button:await b.first().innerText(),why:'resume after restart; the user approved the full run'});await b.first().click();clicked=true;break}
   if(clicked){await page.waitForTimeout(3000);continue}
   if(state!=='waiting'){await save(`paused-no-resume-r${v.revision}.json`,brief(v));await shot('paused-no-resume');exitCode=2;break}
  }
  if(rosterOnly&&step==='detect-char'&&state==='running'){
   const n=w.rosterFound??0;if(samples.at(-1)?.n!==n){samples.push({ms:Date.now()-rosterStart,n,revision:v.revision});await log('roster-count',{ms:Date.now()-rosterStart,n});if(process.env.LOTM_ROSTER_STASH)try{lastStash=(await journal(id)).wizard.rosterStash?.character??lastStash}catch{}}
   if(Date.now()-lastShot>=8000){lastShot=Date.now();await shot(`detect-char-running-${n}`)}
   await page.waitForTimeout(250);continue
  }
  if(v.phase==='running'||v.phase==='recognizing'||v.phase==='publishing'||state==='running'){
   if(Date.now()-lastChange>30*60*1000){await save(`stalled-r${v.revision}.json`,brief(v));await shot('stalled');exitCode=3;break}
   if(step==='import-scene'&&Date.now()-lastShot>20000){lastShot=Date.now();const done=w.tasks.filter(t=>t.state==='done').length;await log('scene-progress',{done,total:w.tasks.length,failed:w.tasks.filter(t=>t.state==='failed').length});await shot(`import-scene-${done}`)}
   await page.waitForTimeout(charactersOnly||scenesOnly||itemsOnly||linesMode||outlineMode||foreshadowMode||verifyMode?500:15000);continue
  }
  if(state!=='waiting'){await page.waitForTimeout(3000);continue}
  switch(step){
   case 'files':{const f=v.files;assert.equal(f.length,1);assert.equal(f[0].hash,run.sourceSha256);assert.equal(f[0].characters,run.utf16Characters);assert.equal(f[0].encoding,'gb18030');assert.equal(f[0].requiresEncodingConfirmation,false)
    await save('step02-files.json',{files:f.map(({name,characters,encoding,requiresEncodingConfirmation,unitCount,unknownCount,hash})=>({name,characters,encoding,requiresEncodingConfirmation,unitCount,unknownCount,hash}))});await shot('files');await click('继续','files confirmed');break}
   case 'work':{if(!v.targetLabel){await click('选择目录','choose the empty target directory');await until(v=>!!v.targetLabel)}await save('step03-work.json',{title:(await current()).title,targetLabel:(await current()).targetLabel});await shot('work');await click('继续','work title and directory set');break}
   case 'kinds':{
    // Body only from the file; infer exactly the 11 target kinds (golden finger is not part of this task).
    // The body's chapter headings are the file outline and are imported with it.
    for(const kind of v.selected.filter(k=>k!=='body'&&k!=='outline')){const name={outline:'大纲',theme:'主题',style:'文风',world:'世界观',character:'角色',scene:'场景',item:'物品',foreshadow:'伏笔',goldenFinger:'金手指',trope:'爽点/泪点',worldline:'世界线',narrative:'叙事线'}[kind];await log('uncheck-source',{kind});await page.locator('.ni-direct-option',{hasText:name}).locator('input').click();await until(v=>!v.selected.includes(kind),60000)}
    // Controlled checkboxes change only after the IPC round trip, so click and wait for the session.
    v=await current();for(const kind of v.targets.filter(k=>!TARGETS.includes(k))){await log('uncheck-target',{kind});await page.locator('.ni-target-card',{hasText:LABELS[kind]}).locator('input').click();v=await until(v=>!v.targets.includes(kind),60000)}
    assert.deepEqual(sorted(v.selected),['body','outline']);assert.deepEqual(sorted(v.targets),sorted(TARGETS));assert.equal(v.infer,true)
    // Local rules must classify every unit; an unclassified notice is a failure, not something to send to the model.
    if(!v.sourceReady){await save(`step04-unclassified-r${v.revision}.json`,{found:v.found,unknown:v.files[0].unknownCount,error:v.error});await shot('kinds-unclassified');exitCode=2;break}
    const s=await journal(id),counts={};for(const u of s.units)counts[u.kind]=(counts[u.kind]??0)+1
    await save(`step04-kinds-r${v.revision}.json`,{found:v.found,selected:v.selected,targets:v.targets,infer:v.infer,unitKinds:counts,excluded:s.units.filter(u=>u.kind==='excluded').map(u=>[u.start,u.end])});await shot('kinds')
    await click('识别卷章','start chapter structure recognition');break}
   case 'tree':{
    const s=await journal(id),structure=s.wizard.structure,got=structure.map((c,i)=>({i,title:c.title,volume:c.volume??null,start:c.start,end:c.end})),body=s.files[0]?undefined:undefined
    const want=expected.map((c,i)=>({i,title:c.title,volume:c.volumeName,start:c.start,end:c.end}))
    const diff=[];for(let i=0;i<Math.max(got.length,want.length);i++){const a=got[i],b=want[i];if(!a||!b||a.title!==b.title||a.volume!==b.volume||a.start!==b.start||a.end!==b.end)diff.push({i,got:a??null,want:b??null})}
    const volumes={};for(const c of got)volumes[c.volume??'(未分卷)']=(volumes[c.volume??'(未分卷)']??0)+1
    await save(`step06-tree-r${v.revision}.json`,{chapters:got.length,volumes,diffCount:diff.length,firstDiffs:diff.slice(0,20),selected:w.chapterSelection.length});await shot('tree')
    if(diff.length){await log('structure-mismatch',{diffCount:diff.length});exitCode=2;break}
    assert.equal(w.chapterSelection.length,expected.length)
    // Keep only volume 1: uncheck every other volume through its own tree checkbox.
    const keep=expected.map((c,i)=>c.volumeName===VOLUME?i:-1).filter(i=>i>=0)
    for(const name of [...new Set(expected.map(c=>c.volumeName))].filter(n=>n!==VOLUME)){await log('uncheck-volume',{volume:name});await page.getByRole('checkbox',{name:'选择 '+name,exact:true}).click();await until(v=>!v.wizard.chapterSelection.some(i=>expected[i].volumeName===name),60000)}
    v=await current();assert.deepEqual(v.wizard.chapterSelection,keep,'only volume 1 stays selected');await save('step06-selection.json',{volume:VOLUME,chapters:keep.length});await shot('tree-volume1')
    await click('允许分析并导入','structure matches the frozen baseline; volume 1 selected');rosterStart=Date.now();break}
   case 'detect-char':if(rosterOnly){
    const list=w.candidates.character??[],elapsed=rosterStart?Date.now()-rosterStart:null,j=await journal(id),call=JSON.parse(await readFile(join(appRoot,'novel-imports',id,'runtime.json'),'utf8')).calls.filter(c=>c.intent==='roster')
    const started=call.map(c=>Date.parse(c.startedAt)),settled=call.filter(c=>c.settledObservedAt).map(c=>Date.parse(c.settledObservedAt))
    await save('roster-timing.json',{driverElapsedMs:elapsed,callWindowMs:started.length&&settled.length?Math.max(...settled)-Math.min(...started):null,calls:call.length,outcomes:call.map(c=>c.outcome),samples,candidates:list.length,covered:(j.coverage['roster:character']??[]).length,units:(j.workingUnits??[]).length,top:[...list].sort((a,b)=>b.chapterCount-a.chapterCount).slice(0,40).map(c=>({name:c.name,aliases:c.aliases,roleType:c.roleType,chapterCount:c.chapterCount}))})
    // Diagnostic only: names and role votes, no text, kept outside the repository.
    if(process.env.LOTM_ROSTER_STASH)await writeFile(process.env.LOTM_ROSTER_STASH,JSON.stringify(lastStash.map(({unitId,name,aliases,roleType})=>({unitId,name,aliases,roleType}))),{flag:'wx'})
    await shot('detect-char-done');exitCode=elapsed!==null&&elapsed<=60000?0:4;break
   }
   case 'detect-char':case 'detect-scene':case 'detect-item':case 'detect-world':{
    const kind={'detect-char':'character','detect-scene':'scene','detect-item':'item','detect-world':'world'}[step],list=w.candidates[kind]??[]
    await save(`step-${step}-r${v.revision}.json`,{count:list.length,selected:list.filter(c=>c.selected).length,candidates:list.map(c=>({id:c.id,kind:c.kind,name:c.name,aliases:c.aliases,roleType:c.roleType,settingType:c.settingType,parentId:c.parentId,chapterCount:c.chapterCount,selected:c.selected}))});await shot(step)
    if(!list.length){await log('empty-roster',{step});exitCode=2;break}
    if(process.env.LOTM_618==='1'&&kind==='character'){
     // docs/618: model settings changed while the wizard is open reach the image options with no wizard action (no current() polling here).
     const opts=page.locator('.ni-w-genopts'),box=n=>opts.getByRole('checkbox',{name:n,exact:true}),note=opts.locator('small'),btn=opts.locator('button')
     const dom=async()=>({note:await note.innerText(),avatarDisabled:await box('生成头像').isDisabled(),portraitDisabled:await box('生成立绘').isDisabled(),button:await btn.count()?await btn.innerText():null})
     const setImage=async id=>{const b=await page.evaluate(()=>window.desktop.bootstrap());const prev=b.settings.agent.imageModelId;await page.evaluate(([rev,settings,id])=>window.desktop.settings({type:'update',revision:rev,settings:{...settings,agent:{...settings.agent,imageModelId:id}}}),[b.revision,b.settings,id]);return prev}
     const a=await dom();await shot('618-a-default');await save('618-a-default.json',a);assert.equal(a.avatarDisabled,false);assert.equal(a.portraitDisabled,false);assert.match(a.note,/受控图像端点/u)
     const imageId=await setImage(null);assert.ok(imageId,'root starts with a default image model')
     await page.waitForFunction(()=>document.querySelector('.ni-w-genopts small')?.textContent?.includes('尚未选择默认文生图模型'),null,{timeout:15000})
     const b=await dom();await shot('618-b-unselected');await save('618-b-unselected.json',b);assert.equal(b.avatarDisabled,true);assert.equal(b.button,'选择默认模型')
     await btn.click();const agentPage=await page.getByText('默认文生图模型').first().isVisible({timeout:10000}).catch(()=>false);await shot('618-c-settings-agent');await save('618-c-settings.json',{agentPageVisible:agentPage});assert.ok(agentPage,'选择默认模型 opens the agent settings page')
     await setImage(imageId);await page.waitForTimeout(500);await shot('618-c2-settings-reselected');await page.getByRole('button',{name:'关闭设置',exact:true}).click()
     await page.waitForFunction(()=>{const i=document.querySelectorAll('.ni-w-genopts input[type=checkbox]');return i.length===2&&[...i].every(x=>!x.disabled)},null,{timeout:15000})
     const c=await dom();await shot('618-d-reselected');await save('618-d-reselected.json',c);assert.match(c.note,/作品保存后，在后台空闲时/u);assert.equal(c.button,null)
     const after=await current();assert.equal(after.revision,v.revision,'model changes made no import session write');assert.equal(after.models.image?.name,'受控图像端点（本机）')
     await save('618-result.json',{passed:true,revisionBefore:v.revision,revisionAfter:after.revision,pageErrors:errors});exitCode=0;done618=true;break
    }
    if(imageServer&&kind==='character'){
     // docs/617 IIQ-E02: with many characters both image options can be ticked through the real checkboxes.
     const before=imageServer.state.requests,toasts=()=>page.locator('[data-sonner-toast][data-type="error"]').allInnerTexts()
     await page.getByRole('checkbox',{name:'生成头像',exact:true}).click();await until(v=>v.wizard.images.avatar===true,30000)
     await page.getByRole('checkbox',{name:'生成立绘',exact:true}).click();await until(v=>v.wizard.images.portrait===true,30000)
     const note=await page.locator('.ni-w-genopts small').innerText()
     await shot('image-options-ticked');await save('image-options.json',{candidates:list.length,selected:list.filter(c=>c.selected).length,avatar:true,portrait:true,note,errorToasts:await toasts(),requestsBefore:before,requestsAfter:imageServer.state.requests})
     assert.deepEqual(await toasts(),[]);assert.match(note,/作品保存后，在后台空闲时/u)
    }else assert.ok(Object.values(w.images).every(x=>!x),'image generation is not part of this task')
    // 486: defaults are all selected except cleanup exclusions and unresolved identities.
    if(kind==='scene'){
     const bad=list.filter(c=>c.selected===!!c.sceneExcluded);assert.equal(bad.length,0,'scene defaults follow cleanup and defer rules')
     const s=await journal(id),names=new Map();for(const c of list.filter(c=>!c.sceneExcluded))names.set(c.name,(names.get(c.name)??0)+1)
     const runtime=await readFile(join(appRoot,'novel-imports',id,'runtime.json'),'utf8').then(JSON.parse).catch(()=>null)
     const byId=new Map(list.map(c=>[c.id,c])),unique=n=>list.filter(c=>c.name===n).length===1,child=list.find(c=>c.selected&&c.parentId&&byId.get(c.parentId)?.selected&&unique(byId.get(c.parentId).name))
     if(child&&!itemsOnly&&!verifyMode){const parent=byId.get(child.parentId);globalThis.uncheckedParent={parentId:parent.id,parentName:parent.name,childId:child.id,childName:child.name};await log('uncheck-parent',globalThis.uncheckedParent);await page.getByRole('checkbox',{name:'选择 '+parent.name,exact:true}).first().click();await until(v=>v.wizard.candidates.scene.find(c=>c.id===parent.id)?.selected===false,60000);await shot('parent-unchecked')}else await log('no-parent-pair')
     await save('scene-roster-summary-private.json',{candidates:list.length,selected:list.filter(c=>c.selected).length,excluded:list.filter(c=>c.sceneExcluded).map(c=>c.name),unresolved:list.filter(c=>c.sceneIdentityState==='unresolved').map(c=>c.name),sameNameGroups:[...names].filter(([,n])=>n>1),hints:list.filter(c=>c.sceneHint).length,cleanup:s.wizard.sceneCleanup?{excluded:s.wizard.sceneCleanup.excluded.length,authorKept:s.wizard.sceneCleanup.authorKept.length}:null,calls:runtime?.calls?.length??null,names:list.map(c=>({name:c.name,aliases:c.aliases,hint:c.sceneHint,selected:c.selected,excluded:!!c.sceneExcluded,state:c.sceneIdentityState}))})
    }
    const go=page.locator('.ni-footer button').filter({hasText:/^(导入 \d+ |跳过导入场景)/u});if(charactersOnly&&kind==='character'&&entityStartedTick===undefined){entityStartedAt=new Date().toISOString();entityStartedTick=performance.now()}if(scenesOnly&&kind==='scene'&&sceneEntityStartedTick===undefined){sceneEntityStartedAt=new Date().toISOString();sceneEntityStartedTick=performance.now()}if(worldMode&&kind==='world'){const roots=list.filter(c=>c.kind==='world'&&!c.parentId),chars=new Set((w.candidates.character??[]).filter(c=>c.selected).flatMap(c=>[c.name,...c.aliases]));await save('world-roster-check.json',{roots:roots.map(c=>({name:c.name,aliases:c.aliases})),childWorlds:list.filter(c=>c.kind==='world'&&c.parentId).map(c=>({name:c.name,parent:list.find(x=>x.id===c.parentId)?.name})),characterNamedWorlds:list.filter(c=>c.kind==='world'&&chars.has(c.name)).map(c=>c.name),settingsByType:list.filter(c=>c.kind==='world-setting').reduce((o,c)=>(o[c.settingType]=(o[c.settingType]??0)+1,o),{})});try{const tree=page.locator('.ni-w-tree').first();for(let k=0;k<6;k++){await tree.evaluate((e,k)=>{let p=e;while(p&&p.scrollHeight<=p.clientHeight)p=p.parentElement;if(p)p.scrollTop=k*p.clientHeight*0.9},k,{timeout:5000});await shot('world-tree-'+k)}}catch(error){await log('world-tree-shot-failed',{error:String(error).slice(0,200)})}worldStartedAt=new Date().toISOString();worldStartedTick=performance.now()}if(itemsOnly&&kind==='item'){assert.ok(Object.values(w.images).every(x=>!x),'item icons stay off');itemStartedAt=new Date().toISOString();itemStartedTick=performance.now()}await log('click',{button:await go.innerText(),why:'keep the default full roster'});await go.click();break}
   case 'import-char':case 'import-scene':case 'import-item':case 'import-world':{
    const failed=w.tasks.filter(t=>t.state==='failed'),fresh=failed.filter(t=>charactersOnly?transientCharacterError(t.error)&&(characterRetries.get(t.id)??0)<3:!retried.has(t.id))
    await save(`step-${step}-wait-r${v.revision}.json`,{tasks:w.tasks.length,done:w.tasks.filter(t=>t.state==='done').length,skipped:w.tasks.filter(t=>t.state==='skipped').length,failed:failed.map(t=>({id:t.id,candidateId:t.candidateId,settingsKind:t.settingsKind,error:t.error,attempts:t.attempts}))})
    // 542: a world/item/scene entry that still fails after its one retry is skipped through the UI's 跳过 button
    // (outside the 542 checks); character failures keep the old stop rule.
    if(!fresh.length&&!charactersOnly&&step!=='import-char'&&failed.length&&failed.length<=3){const cards=page.locator('.ni-w-ent[data-s="failed"]');const n=await cards.count();await log('skip-failed-after-retry',{step,count:failed.length,errors:failed.map(t=>t.error)});for(let k=0;k<n;k++){const b=cards.first().getByRole('button',{name:'跳过',exact:true});if(!await b.isVisible().catch(()=>false))break;const before=(await current()).revision;await b.click();await until(async x=>x.revision>before,30000)}break}
    if(!fresh.length){await shot(`${step}-failed`);exitCode=2;break}
    // Task cards carry no id; click 重试 on failed cards one at a time through the real UI.
    for(const t of fresh){retried.add(t.id);if(charactersOnly)characterRetries.set(t.id,(characterRetries.get(t.id)??0)+1);await log('retry-task',{id:t.id,error:t.error});const before=(await current()).revision;const cards=page.locator('.ni-w-ent[data-s="failed"]'),candidate=w.candidates.character?.find(c=>c.id===t.candidateId);await (charactersOnly&&candidate?cards.filter({has:page.getByText(candidate.name,{exact:true})}):cards).first().getByRole('button',{name:'重试',exact:true}).click();await until(v=>v.revision>before,60000)}
    break}
   case 'verify':{
    if(verifyMode){await page.waitForTimeout(1000);break}
    await save(`step21-verify-r${v.revision}.json`,{checks:w.checks,notFound:v.notFound,pendingConflicts:v.conflicts.filter(c=>c.status==='pending').length,dropped:w.dropped,skipped:w.skipped});await shot('verify')
    if(!w.checks?.every(c=>c.ok)||v.conflicts.some(c=>c.status==='pending')||TARGETS.some(k=>v.notFound.includes(k))){await preserveSceneCheckpoint('verify-failed',id);exitCode=2;break}
    await click('保存作品','all checks passed');break}
   default:await save(`unexpected-${step}-r${v.revision}.json`,brief(v));exitCode=2
  }
  if(exitCode===2||done618||rosterOnly&&exitCode!==1)break
  await page.waitForTimeout(rosterOnly||charactersOnly?250:3000)
 }
 await save('page-errors.json',errors)
}catch(error){if(scenesOnly&&isolatedConfirmed)try{await preserveSceneCheckpoint('driver-error')}catch{await log('scene-checkpoint-save-failed')};if(charactersOnly&&isolatedConfirmed)try{const v=await current();if(v)await save('driver-error-session-private.json',await journal(v.id));await save('driver-error-calls.json',{roleDurationMs:roleStartedTick===undefined?null:Math.round(performance.now()-roleStartedTick),observedEntityCalls:[...observedCharacterCalls.values()]})}catch{}await log('driver-error',{message:String(error?.message??error).slice(0,800)});await shot('driver-error').catch(()=>undefined);exitCode=1}
finally{
 let canClose=true
 if(scenesOnly&&isolatedConfirmed&&exitCode!==0)try{await preserveSceneCheckpoint('before-close')}catch{canClose=false;exitCode=1;await log('scene-checkpoint-save-failed',{keptOpen:true})}
 const exit=canClose?await close().catch(()=>null):null;await log('shutdown',{exit,exitCode,...(!canClose?{keptOpenForCheckpoint:true}:{})});process.exitCode=exitCode
}
