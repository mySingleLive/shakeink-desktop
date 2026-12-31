import assert from 'node:assert/strict'
import {test} from 'node:test'
import {importGenerationModel,runImportGenerationLane,runImportAi,normalizeLinesReply} from '../../desktop/service/novel-import-ai'
import {importAiPrompt} from '../../desktop/core/novel-import-ai-payload'
import {mergeImportArtifacts,importHash} from '../../desktop/core/novel-import'
import {wizardLinePlan,wizardLineIds,countLineFailure,lineStepRetryableForTest,LINE_STEP_RETRY_DELAYS} from '../../desktop/main/novel-import'
import type {ImportAiRequest,ImportAiResult,ImportArtifact,ImportSession,ImportUnit} from '../../desktop/shared/novel-import'
import {LINE_CONTENT_FILTERED} from '../../desktop/shared/novel-import-wizard'
import type {ResolvedModel} from '../../src/lib/ai/provider'
import {acquireLongTask,longTaskQueue} from '../../src/lib/long-task'
import {fixture,source,rosterAi,model,sleep,linesAi,worldsAi,toStep,outlineTargets,type Ai} from '../helpers/novel-import-wizard-fixture'

/* docs/518. Synthetic text and names only. */
// docs/590: automatic step retries wait 0/1/2/4/8 units; one unit is 1 ms here.
process.env.SHAKEINK_LINE_RETRY_UNIT_MS='1'
const CHAPTERS=64
function body(){let t='';for(let i=0;i<CHAPTERS;i++)t+=`第${i+1}章 篇${i}\n\n沈砚在合成渡口${i}旁停步。${'风声。'.repeat(500)}\n\n`;return t}
const lineRequest=(kind:'worldline'|'narrative'|'outline',over:Partial<ImportAiRequest>={}):ImportAiRequest=>({semanticVersion:1,phase:'analyze',kind,units:[],artifacts:[],executionLane:'wizard-lines-v1',operationId:'op',models:{text:model},workingRevision:0,selectedTargets:[kind],chapters:[],entities:[],...over}) as ImportAiRequest
// Step retries only count extraction. A later verification may request a
// missing chapter overlapping units that already passed the extraction step.
const isLine=(r:ImportAiRequest)=>r.phase==='analyze'&&!r.intent&&(r.kind==='worldline'||r.kind==='narrative'&&!outlineTargets(r))

/** Line requests wait until released; counts peaks per kind. */
function gate(f:Awaited<ReturnType<typeof fixture>>,inner:Ai){
 const pending=new Map<string,{resolve:()=>void;reject:(e:unknown)=>void;r:ImportAiRequest}>();let open=false,running=0,peak=0
 const peaks={worldline:0,narrative:0},runningBy={worldline:0,narrative:0}
 f.setAi(async r=>{
  if(!isLine(r))return inner(r)
  const k=r.kind as 'worldline'|'narrative';running++;runningBy[k]++;peak=Math.max(peak,running);peaks[k]=Math.max(peaks[k],runningBy[k])
  try{if(!open)await new Promise<void>((resolve,reject)=>pending.set(r.operationId,{resolve,reject,r}));return await inner(r)}finally{pending.delete(r.operationId);running--;runningBy[k]--}
 })
 f.options.cancelAi=async id=>{pending.get(id)?.reject(new DOMException('已取消','AbortError'))}
 return {pending,peaks,get peak(){return peak},releaseAll(){open=true;for(const p of pending.values())p.resolve()}}
}
async function linesFixture(ai:(base:Ai)=>Ai=linesAi){
 const f=await fixture([source(body(),'正文.txt','f-body')],rosterAi());f.setAi(ai(worldsAi(f.handler())))
 return f
}
async function toLines(f:Awaited<ReturnType<typeof fixture>>){
 await f.act('choose',{mode:'files'});await f.act('wizard-next');await f.act('set-title',{title:'合成剧情作品'});await f.act('choose-target');await f.act('wizard-next')
 await f.act('classify',{mode:'ai',consent:true});await f.settle()
 await f.act('select',{selected:['body'],targets:['character','worldline','narrative'],infer:true});await f.act('wizard-next',{consent:true});await f.settle()
 assert.equal((await f.view()).wizard!.step,'tree');await f.act('wizard-next',{consent:true})
 // Step through the character roster and import until the wizard starts step 17; line requests may be gated.
 for(let i=0;i<400;i++){const w=(await f.view()).wizard!;if(w.step==='worldline'||w.step==='narrative')return;if(w.stepState[w.step]==='waiting'&&!f.controller.active)await f.act('wizard-next');else await sleep(10)}
 throw Error('未到达世界线步骤')
}
async function until(check:()=>boolean|Promise<boolean>,ms=8000){const end=Date.now()+ms;while(!await check()){if(Date.now()>end)throw Error('等待条件超时');await sleep(5)}}

test('LP-01/LP-19: wizard line requests use the import lane and keep the saved model options',async()=>{
 const resolved={model:{},modelRecord:{},providerOptions:{openai:{store:false}}} as unknown as ResolvedModel
 const deepseek={provider:'deepseek',protocol:'openai',modelId:'synthetic',thinkingLevels:['low','high'],defaultThinking:'high'}
 // docs/517 3R2-1 (user choice 2026-11-06): the lines lane uses the light extraction policy; other line requests keep the saved options.
 for(const kind of ['worldline','narrative','outline'] as const)assert.deepEqual(importGenerationModel(lineRequest(kind),resolved,deepseek).providerOptions,{openai:{store:false},deepseek:{thinking:{type:'disabled'}}},kind)
 for(const r of [lineRequest('worldline',{executionLane:undefined}),lineRequest('narrative',{phase:'review'}),lineRequest('outline',{executionLane:undefined}),lineRequest('worldline',{kind:'theme'})])assert.equal(importGenerationModel(r,resolved,deepseek),resolved)
 // Inside the import lane a nested acquireLongTask is a no-op; outside it the work would queue behind the held slot.
 const release=await acquireLongTask(undefined,1)
 try{
  const nested=(r:ImportAiRequest)=>Promise.race([runImportGenerationLane(r,async()=>{const inner=await acquireLongTask(undefined,1);inner();return 'ran'}),sleep(200).then(()=>'blocked')])
  assert.equal(await nested(lineRequest('worldline')),'ran','a line-lane request does not wait for a chat slot')
  assert.equal(await nested(lineRequest('worldline',{executionLane:undefined})),'blocked','without the lane the request queues as before')
 }finally{release();await sleep(250)}
 void longTaskQueue
})
test('LP-02: the lines lane is refused outside wizard worldline/narrative/outline analysis',async()=>{
 for(const over of [{kind:'theme'},{phase:'review'},{intent:'touches'}] as Partial<ImportAiRequest>[]){
  const request=lineRequest('worldline',{...over,operationId:'op-x',units:[{id:'u',fileId:'f',kind:'body',start:0,end:4,text:'合成文字'} as ImportUnit]})
  await assert.rejects(runImportAi(request,new AbortController().signal,{resolve:async()=>model,assert:async()=>{},generate:async()=>({notFound:true})}),/导入调度通道无效/u,JSON.stringify(over))
 }
 // The lane is accepted for wizard worldline/narrative and (docs/531, OP-01) chapter outline analysis.
 for(const kind of ['worldline','narrative','outline'] as const){
  const request=lineRequest(kind,{operationId:'op-ok',units:[{id:'u',fileId:'f',kind:'body',start:0,end:4,text:'合成文字'} as ImportUnit]})
  assert.deepEqual(await runImportAi(request,new AbortController().signal,{resolve:async()=>model,assert:async()=>{},generate:async()=>({notFound:true})}),{notFound:true},kind)
 }
})
test('LP-03/LP-18: chapter-aligned batches cover every unit once and never split a chapter',()=>{
 const chapters=Array.from({length:10},(_,i)=>({start:i*1000,end:(i+1)*1000}))
 const units:ImportUnit[]=chapters.flatMap((c,i)=>[0,1,2].map(k=>({id:`u${i}-${k}`,fileId:'f',kind:'body',start:c.start+k*333,end:k===2?c.end:c.start+(k+1)*333,text:'x'.repeat(k===2?334:333)} as ImportUnit)))
 const batches=wizardLinePlan(units,chapters,{characters:120000,maxUnits:300},4)
 assert.deepEqual(batches.flat().map(u=>u.id),units.map(u=>u.id),'complete, ordered and without repeats')
 assert.ok(batches.length>=3&&batches.length<=4,String(batches.length))
 const owner=(u:ImportUnit)=>chapters.findIndex(c=>u.start>=c.start&&u.start<c.end)
 const sets=batches.map(b=>new Set(b.map(owner)));for(let i=0;i<sets.length;i++)for(let j=i+1;j<sets.length;j++)assert.ok(![...sets[i]].some(c=>sets[j].has(c)),'a chapter stays in one batch')
 // A cap smaller than one chapter still keeps whole chapters (the longest chapter is the floor).
 assert.ok(wizardLinePlan(units,chapters,{characters:120000,maxUnits:300},1000).every(b=>new Set(b.map(owner)).size===1))
 // The profile limit wins over the chapter floor: an oversized chapter is cut by units.
 assert.ok(wizardLinePlan(units,chapters,{characters:500,maxUnits:300},1).every(b=>b.reduce((n,u)=>n+u.text.length,0)<=500))
})
test('LP-06/LP-16/LP-17: ids are made unique per batch, same-name entries reuse the stored id, in-batch links follow',()=>{
 const event=(id:string,name:string,facts:Record<string,string>={}):ImportArtifact=>({id,kind:'worldline',name,text:'事件。',facts:{lineId:'x',lineName:'主线',timeKind:'unknown',people:'[]',reliability:'客观事实',...facts},evidence:[{unitId:'u1',quote:'合成'}],sourceUnitIds:['u1'],origin:'inferred'})
 const stored=[event('wl-old','渡口相遇')]
 const a=wizardLineIds('worldline',[event('ev-1','新事件'),event('ev-2','子事件',{parentId:'ev-1'}),event('ev-3','渡口相遇')],'u1',stored)
 const b=wizardLineIds('worldline',[event('ev-1','另一事件')],'u9',stored)
 assert.match(a[0].id,/^wl-[0-9a-f]{16}$/u);assert.notEqual(a[0].id,b[0].id,'the same model id in two batches gives two ids')
 assert.equal(a[1].facts.parentId,a[0].id,'an in-batch parent follows the rename');assert.equal(a[2].id,'wl-old','a same-name entry keeps the stored id')
 assert.deepEqual(wizardLineIds('worldline',[event('ev-1','新事件')],'u1',stored).map(x=>x.id),[a[0].id],'deterministic')
 assert.notEqual(a[0].facts.lineId,'x');assert.equal(a[0].facts.lineId,b[0].facts.lineId,'one lineName gives one lineId')
 assert.equal(wizardLineIds('worldline',[event('e','甲',{lineName:'主 线'})],'u1',[])[0].facts.lineId,a[0].facts.lineId,'whitespace is ignored')
 assert.notEqual(wizardLineIds('worldline',[event('e','甲',{lineName:'支线'})],'u1',[])[0].facts.lineId,a[0].facts.lineId)
 const narrative:ImportArtifact={id:'nr',kind:'narrative',name:'讲述',text:'讲述。',facts:{chapterIndex:'0',order:'0',refs:JSON.stringify([{eventId:'wl-old',reliability:'客观事实'}]),reliability:'客观事实'},evidence:[{unitId:'u1',quote:'合成'}],sourceUnitIds:['u1'],origin:'inferred'}
 const [n]=wizardLineIds('narrative',[narrative],'u1',[]);assert.match(n.id,/^nr-[0-9a-f]{16}$/u);assert.equal(JSON.parse(n.facts.refs)[0].eventId,'wl-old','catalog references stay')
})
test('LP-16b: same-name events join people; same-title narrative points join their refs without a conflict',()=>{
 const base=(kind:'worldline'|'narrative',id:string,facts:Record<string,string>):ImportArtifact=>({id,kind,name:kind==='worldline'?'渡口相遇':'第一章 起',text:'合成。',facts,evidence:[{unitId:'u1',quote:'合成'}],sourceUnitIds:['u1'],origin:'inferred'})
 const ev=(id:string,people:string[])=>base('worldline',id,{lineId:'l',lineName:'主线',timeKind:'unknown',people:JSON.stringify(people),reliability:'客观事实'})
 const w=mergeImportArtifacts([ev('a',['甲'])],[ev('b',['乙','甲'])],1);assert.equal(w.conflicts.length,0);assert.deepEqual(JSON.parse(w.artifacts[0].facts.people),['甲','乙'])
 const nr=(id:string,refs:object[])=>base('narrative',id,{chapterIndex:'0',order:'0',refs:JSON.stringify(refs),reliability:'客观事实'})
 const r1={eventId:'e1',reliability:'客观事实'},r2={eventId:'e2',kind:'mention',reliability:'人物推测',attribution:'甲'}
 const n=mergeImportArtifacts([nr('a',[r1])],[nr('b',[r2,r1])],1);assert.equal(n.conflicts.length,0);assert.deepEqual(JSON.parse(n.artifacts[0].facts.refs),[r1,r2])
 assert.equal(mergeImportArtifacts([ev('a',['甲'])],[{...ev('b',['甲']),facts:{...ev('b',['甲']).facts,timeKind:'exact',timeValue:'1'}}],1).conflicts.length,1,'other differing fields stay author conflicts')
})
test('LP-16c: reconciliation only joins two inferred entries without locks; source copies and narrators stay conflicts',()=>{
 const ev=(id:string,people:string[],origin:'inferred'|'source'='inferred'):ImportArtifact=>({id,kind:'worldline',name:'渡口相遇',text:'合成。',facts:{lineId:'l',lineName:'主线',timeKind:'unknown',people:JSON.stringify(people),reliability:'客观事实'},evidence:[{unitId:'u1',quote:'合成'}],sourceUnitIds:['u1'],origin})
 assert.equal(mergeImportArtifacts([ev('a',['甲'],'source')],[ev('b',['乙'])],1).conflicts.length,1,'source copy vs inferred stays a conflict')
 assert.equal(mergeImportArtifacts([ev('a',['甲'])],[ev('b',['乙'])],1,[{artifactId:'a',field:'people'}]).conflicts.length,1,'a locked field is not joined')
 const time=(t:string)=>({...ev('a',['甲']),facts:{...ev('a',['甲']).facts,time:t}})
 assert.equal(mergeImportArtifacts([time('六月底')],[{...time('六月底凌晨'),id:'b'}],1).artifacts[0].facts.time,'六月底凌晨','time joins by containment')
 const nr=(id:string,narrator:string):ImportArtifact=>({id,kind:'narrative',name:'第一章 起',text:'讲述。',facts:{chapterIndex:'0',order:'0',refs:'[]',narrator,reliability:'客观事实'},evidence:[{unitId:'u1',quote:'合成'}],sourceUnitIds:['u1'],origin:'inferred'})
 assert.equal(mergeImportArtifacts([nr('a','c-1')],[nr('b','c-2')],1).conflicts.length,1,'other narrative fields are not joined')
})
test('LP-07b: a source-copy worldline keeps its lineId; inferred ones get the exact derived id',()=>{
 const ev=(origin:'inferred'|'source',lineName:string):ImportArtifact=>({id:'e',kind:'worldline',name:'事件',text:'合成。',facts:{lineId:'main',lineName,timeKind:'unknown',people:'[]',reliability:'客观事实'},evidence:[{unitId:'u1',quote:'合成'}],sourceUnitIds:['u1'],origin})
 assert.equal(wizardLineIds('worldline',[ev('source','主线')],'u1',[])[0].facts.lineId,'main')
 assert.equal(wizardLineIds('worldline',[ev('inferred','主 线')],'u1',[])[0].facts.lineId,'line-'+importHash('主线').slice(0,16))
 assert.notEqual(wizardLineIds('worldline',[ev('inferred','Main')],'u1',[])[0].facts.lineId,wizardLineIds('worldline',[ev('inferred','main')],'u1',[])[0].facts.lineId,'NFKC does not fold case')
})
test('LP-09b: a structure failure that survives the re-run splits the batch; every unit is still covered',async()=>{
 let target:string|undefined
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{if(isLine(r)&&r.kind==='narrative'&&r.units.length>1&&(!target||target===r.units[0].id)){target=r.units[0].id;throw Error('模型返回结构不完整（artifacts）')}return inner(r)}})
 try{
  await toLines(f);const v=await toStep(f,'outline').catch(async()=>f.settle()),j=await f.journal()
  assert.equal(v.wizard!.stepState.narrative,'done',v.wizard!.stepError);assert.deepEqual([...j.coverage.narrative].sort(),j.workingUnits!.map(u=>u.id).sort())
 }finally{await f.dispose()}
})
test('LP-23: lines-lane replies get shape-only fixes; content and other lanes are untouched',()=>{
 const unit={id:'u1',fileId:'f',kind:'body',start:0,end:20,text:'沈砚在合成渡口旁停步，风声很大。'} as ImportUnit
 const request=lineRequest('worldline',{units:[unit],entities:[{id:'c-1',kind:'character',name:'沈砚'}]})
 const parse=<T,>(text:string)=>JSON.parse(text) as T
 const reply={artifacts:[{id:'e',kind:'worldline',name:'停步',text:'沈砚停步。',facts:{lineId:'x',lineName:'主线',timeKind:'window',timeValue:'六月底',timeEnd:'七月初',time:'夏',people:JSON.stringify(['沈砚','无名路人']),eventId:'e',parentId:' ',reliability:'客观事实'},evidence:[{unitId:'u1',quote:'沈砚在合成渡口'},{unitId:'u1',quote:'模型虚构的引文'}],sourceUnitIds:['u1','u-other'],origin:'inferred'}]}
 const out=JSON.parse(normalizeLinesReply(request,JSON.stringify(reply),parse)!.text).artifacts[0]
 assert.deepEqual(out.facts,{lineId:'x',lineName:'主线',timeKind:'unknown',time:'夏 — 六月底 — 七月初',people:'["c-1"]',reliability:'客观事实'},'a unique name becomes its id; an unknown person is not a link')
 assert.equal(out.text,'沈砚停步。');assert.equal(out.name,'停步');assert.deepEqual(out.evidence,[{unitId:'u1',quote:'沈砚在合成渡口'}]);assert.deepEqual(out.sourceUnitIds,['u1'])
 const missing=JSON.parse(normalizeLinesReply(request,JSON.stringify({artifacts:[{...reply.artifacts[0],facts:{lineId:'x',lineName:'主线',reliability:'客观事实'}}]}),parse)!.text).artifacts[0]
 assert.equal(missing.facts.timeKind,'unknown');assert.equal(missing.facts.people,'[]')
 // All quotes unlocatable: evidence stays for the strict check (correction / split), nothing is invented.
 const none=JSON.parse(normalizeLinesReply(request,JSON.stringify({artifacts:[{...reply.artifacts[0],evidence:[{unitId:'u1',quote:'虚构'}]}]}),parse)!.text).artifacts[0];assert.deepEqual(none.evidence,[{unitId:'u1',quote:'虚构'}])
 const valid={artifacts:[{...reply.artifacts[0],facts:{lineId:'x',lineName:'主线',timeKind:'unknown',people:'["c-1"]',reliability:'客观事实'},evidence:[{unitId:'u1',quote:'沈砚在合成渡口'}],sourceUnitIds:['u1']}]}
 assert.equal(normalizeLinesReply(request,JSON.stringify(valid),parse),undefined,'a valid reply passes unchanged')
 assert.equal(normalizeLinesReply(request,'not json',parse),undefined)
})
test('LP-23b: narrative replies get position and link-shape fixes only',()=>{
 const unit={id:'u1',fileId:'f',kind:'body',start:100,end:120,text:'沈砚在合成渡口旁停步，风声很大。'} as ImportUnit
 const request=lineRequest('narrative',{units:[unit],chapters:[{id:'c0',title:'甲',start:0,end:100},{id:'c1',title:'乙',start:100,end:200}],entities:[{id:'c-1',kind:'character',name:'沈砚'},{id:'wl-1',kind:'worldline',name:'停步'}]})
 const parse=<T,>(text:string)=>JSON.parse(text) as T
 const item=(facts:Record<string,string>,id='n')=>({id,kind:'narrative',name:'讲述',text:'讲述。',facts,evidence:[{unitId:'u1',quote:'沈砚在合成渡口'}],sourceUnitIds:['u1'],origin:'inferred'})
 const out=JSON.parse(normalizeLinesReply(request,JSON.stringify({artifacts:[item({narrator:'说书人',characterId:'wl-1',reliability:'客观事实',refs:JSON.stringify([{eventId:'wl-1',reliability:'客观事实',character:'沈砚'},{eventId:'wl-unknown',reliability:'客观事实'}])}),item({reliability:'客观事实'},'c-1')]}),parse)!.text).artifacts
 assert.deepEqual(out[0].facts,{reliability:'客观事实',refs:JSON.stringify([{eventId:'wl-1',reliability:'客观事实',character:'c-1'}]),chapterIndex:'1',order:'0'})
 assert.equal(out[1].facts.order,'1');assert.equal(out[1].facts.refs,'[]');assert.equal(out[1].id,'c-1','ids are never changed (3R3-2)')
 assert.equal(out[0].text,'讲述。')
 assert.deepEqual(JSON.parse(normalizeLinesReply(request,JSON.stringify({artifacts:[]}),parse)!.text),{artifacts:[],notFound:true})
 // A filled order continues after the chapter's explicit orders.
 const filled=JSON.parse(normalizeLinesReply(request,JSON.stringify({artifacts:[item({chapterIndex:'1',order:'4',refs:'[]',reliability:'客观事实'}),item({chapterIndex:'1',refs:'[]',reliability:'客观事实'},'m')]}),parse)!.text).artifacts
 assert.equal(filled[1].facts.order,'5')
})
test('LP-17b: repeated model ids in one reply are not renamed; the strict check still rejects them',()=>{
 const unit={id:'u1',fileId:'f',kind:'body',start:0,end:20,text:'沈砚在合成渡口旁停步，风声很大。'} as ImportUnit
 const request=lineRequest('narrative',{units:[unit],chapters:[{id:'c0',title:'甲',start:0,end:100}],entities:[{id:'c-1',kind:'character',name:'沈砚'}]})
 const item=(order:string)=>({id:'n',kind:'narrative',name:'讲述'+order,text:'讲述。',facts:{chapterIndex:'0',order,refs:'[]',reliability:'客观事实'},evidence:[{unitId:'u1',quote:'沈砚在合成渡口'}],sourceUnitIds:['u1'],origin:'inferred'})
 const out=normalizeLinesReply(request,JSON.stringify({artifacts:[item('0'),item('1')]}),<T,>(t:string)=>JSON.parse(t) as T)
 assert.deepEqual((out?JSON.parse(out.text):{artifacts:[item('0'),item('1')]}).artifacts.map((a:{id:string})=>a.id),['n','n'])
})
test('LP-23c: link repairs are counted; unique names become ids; attribution is never filled',()=>{
 const unit={id:'u1',fileId:'f',kind:'body',start:0,end:20,text:'沈砚在合成渡口旁停步，风声很大。'} as ImportUnit
 const request=lineRequest('narrative',{units:[unit],chapters:[{id:'c0',title:'甲',start:0,end:100}],entities:[{id:'c-1',kind:'character',name:'沈砚'},{id:'wl-1',kind:'worldline',name:'停步'}]})
 const parse=<T,>(t:string)=>JSON.parse(t) as T
 const reply={artifacts:[{id:'n',kind:'narrative',name:'讲述',text:'讲述。',facts:{chapterIndex:'0',order:'0',narrator:'说书人',reliability:'客观事实',refs:JSON.stringify([{eventId:'wl-1',reliability:'客观事实',character:'沈砚'},{eventId:'wl-x',reliability:'客观事实'}])},evidence:[{unitId:'u1',quote:'沈砚在合成渡口'},{unitId:'u1',quote:'虚构'}],sourceUnitIds:['u1'],origin:'inferred'},
  {id:'m',kind:'narrative',name:'讲述二',text:'讲述。',facts:{chapterIndex:'0',order:'1',narrator:'沈砚',reliability:'客观事实',refs:'[]'},evidence:[{unitId:'u1',quote:'沈砚在合成渡口'}],sourceUnitIds:['u1'],origin:'inferred'}]}
 const out=normalizeLinesReply(request,JSON.stringify(reply),parse)!,[a,b]=JSON.parse(out.text).artifacts
 assert.deepEqual(JSON.parse(a.facts.refs),[{eventId:'wl-1',reliability:'客观事实',character:'c-1'}],'a unique name becomes the id; the unknown event link is dropped')
 assert.equal(a.facts.narrator,undefined);assert.equal(a.facts.attribution,undefined,'attribution is never written');assert.equal(b.facts.narrator,'c-1')
 assert.deepEqual(out.counts,{droppedEvidence:1,droppedLinks:2},'the unknown event link and the unknown narrator')
 // Non-objective without attribution and with an unknown narrator still has no attribution: the strict rule rejects it.
 const strict=JSON.parse(normalizeLinesReply(request,JSON.stringify({artifacts:[{...reply.artifacts[0],facts:{...reply.artifacts[0].facts,reliability:'人物推测'}}]}),parse)!.text).artifacts[0]
 assert.equal(strict.facts.reliability,'人物推测');assert.equal(strict.facts.attribution,undefined)
})
test('LP-26: linesRepairs is accepted only from the lines lane; ambiguous names are not links',async()=>{
 const unit={id:'u',fileId:'f',kind:'body',start:0,end:4,text:'合成文字'} as ImportUnit
 const deps=(extra:object)=>({resolve:async()=>model,assert:async()=>{},generate:async()=>({notFound:true,...extra})})
 await assert.rejects(runImportAi(lineRequest('worldline',{executionLane:undefined,units:[unit]}),new AbortController().signal,deps({linesRepairs:{droppedEvidence:1,droppedLinks:0}})),/越权内容/u)
 assert.deepEqual(await runImportAi(lineRequest('worldline',{units:[unit]}),new AbortController().signal,deps({linesRepairs:{droppedEvidence:1,droppedLinks:0}})),{notFound:true,linesRepairs:{droppedEvidence:1,droppedLinks:0}})
 await assert.rejects(runImportAi(lineRequest('worldline',{units:[unit]}),new AbortController().signal,deps({linesRepairs:{droppedEvidence:0,droppedLinks:0}})),/结构或类别无效/u,'all-zero counts are refused')
 const two=lineRequest('worldline',{units:[{id:'u1',fileId:'f',kind:'body',start:0,end:20,text:'沈砚在合成渡口旁停步，风声很大。'} as ImportUnit],entities:[{id:'c-1',kind:'character',name:'沈砚'},{id:'c-2',kind:'character',name:'沈砚'}]})
 const reply={artifacts:[{id:'e',kind:'worldline',name:'停步',text:'沈砚停步。',facts:{lineId:'x',lineName:'主线',timeKind:'unknown',people:JSON.stringify(['沈砚','c-2']),reliability:'客观事实'},evidence:[{unitId:'u1',quote:'沈砚在合成渡口'}],sourceUnitIds:['u1'],origin:'inferred'}]}
 const out=normalizeLinesReply(two,JSON.stringify(reply),<T,>(t:string)=>JSON.parse(t) as T)!
 assert.equal(JSON.parse(out.text).artifacts[0].facts.people,'["c-2"]','a name shared by two characters is not resolved');assert.deepEqual(out.counts,{droppedEvidence:0,droppedLinks:1})
})
test('LP-24: the line plan minimises the largest batch and sends the longest first',()=>{
 const sizes=[4000,4000,4000,4000,9000,1000,1000,1000,1000,1000]
 let at=0;const chapters=sizes.map(n=>{const c={start:at,end:at+n};at+=n;return c})
 const units:ImportUnit[]=chapters.map((c,i)=>({id:'u'+i,fileId:'f',kind:'body',start:c.start,end:c.end,text:'x'.repeat(c.end-c.start)} as ImportUnit))
 const batches=wizardLinePlan(units,chapters,{characters:120000,maxUnits:300},4),size=(b:ImportUnit[])=>b.reduce((n,u)=>n+u.text.length,0)
 assert.ok(batches.length<=4);assert.equal(Math.max(...batches.map(size)),9000,'no batch is larger than needed (the 9000 chapter)')
 assert.deepEqual(batches.flat().map(u=>u.id).sort(),units.map(u=>u.id).sort())
 for(let i=1;i<batches.length;i++)assert.ok(size(batches[i-1])>=size(batches[i]),'longest first')
})
test('LP-25: generated ids avoid ids already held by another stored entry',()=>{
 const event=(id:string,name:string):ImportArtifact=>({id,kind:'worldline',name,text:'事件。',facts:{lineId:'x',lineName:'主线',timeKind:'unknown',people:'[]',reliability:'客观事实'},evidence:[{unitId:'u1',quote:'合成'}],sourceUnitIds:['u1'],origin:'inferred'})
 const taken=wizardLineIds('worldline',[event('ev-1','甲')],'u1',[])[0].id
 const again=wizardLineIds('worldline',[event('ev-1','乙')],'u1',[event(taken,'甲')])[0].id
 assert.notEqual(again,taken);assert.match(again,/^wl-[0-9a-f]{16}$/u)
})
test('LP-16d: same-name narrative points in one chapter keep the smaller order without a conflict',()=>{
 const nr=(id:string,order:string):ImportArtifact=>({id,kind:'narrative',name:'第一章 起',text:'讲述'+order,facts:{chapterIndex:'0',order,refs:'[]',reliability:'客观事实'},evidence:[{unitId:'u1',quote:'合成'}],sourceUnitIds:['u1'],origin:'inferred'})
 const m=mergeImportArtifacts([nr('a','3')],[nr('b','1')],1);assert.equal(m.conflicts.length,0);assert.equal(m.artifacts[0].facts.order,'1')
 // Another chapter: the chapterIndex conflict blocks every reconciled value, order included.
 const other={...nr('c','1'),facts:{...nr('c','1').facts,chapterIndex:'2'}};const x=mergeImportArtifacts([nr('a','3')],[other],1);assert.ok(x.conflicts.some(c=>c.field==='chapterIndex'));assert.equal(x.artifacts[0].facts.order,'3')
 assert.ok(mergeImportArtifacts([nr('a','3')],[nr('b','1')],1,[{artifactId:'a',field:'order'}]).conflicts.some(c=>c.field==='order'),'a locked order stays a conflict')
})
test('LP-12: only lines-lane prompts carry the story-line and refs rules',()=>{
 const unit={id:'u',fileId:'f',kind:'body',start:0,end:4,text:'合成文字'} as ImportUnit
 const lane=(kind:'worldline'|'narrative')=>importAiPrompt(lineRequest(kind,{units:[unit]})),plain=(kind:'worldline'|'narrative')=>importAiPrompt(lineRequest(kind,{units:[unit],executionLane:undefined}))
 // docs/570: lane worldline batches use the one worldline (story lines are no longer separate worldlines).
 assert.match(lane('worldline'),/lineName一律写"主世界线"/u);assert.doesNotMatch(plain('worldline'),/lineName一律写"主世界线"/u)
 assert.match(lane('narrative'),/每一章都须至少返回一个叙事点/u);assert.doesNotMatch(plain('narrative'),/每一章都须至少返回一个叙事点/u)
 assert.match(lane('narrative'),/refs写入对应eventId/u);assert.doesNotMatch(plain('narrative'),/refs写入对应eventId/u)
})
test('LP-04/LP-05/LP-15: both steps run their batches in parallel and keep every result',async()=>{
 const f=await linesFixture(),p=gate(f,f.handler())
 try{
  await toLines(f);await until(()=>p.pending.size>=8);await sleep(30)
  assert.ok(p.pending.size>1&&p.pending.size<=31,String(p.pending.size));assert.ok([...p.pending.values()].every(e=>e.r.kind==='worldline'))
  assert.ok([...p.pending.values()].every(e=>e.r.executionLane==='wizard-lines-v1'))
  p.releaseAll();const v=await toStep(f,'outline').catch(async()=>f.settle()),j=await f.journal()
  assert.equal(v.wizard!.stepState.worldline,'done',v.wizard!.stepError);assert.equal(v.wizard!.stepState.narrative,'done',v.wizard!.stepError)
  assert.ok(p.peaks.worldline>1&&p.peaks.narrative>1,JSON.stringify(p.peaks));assert.ok(p.peak<=31)
  const sent=(k:string)=>f.requests.filter(r=>isLine(r)&&r.kind===k)
  assert.equal(j.artifacts.filter(a=>a.kind==='worldline').length,sent('worldline').length,'one event per batch, none lost')
  const supplements=f.requests.filter(r=>r.kind==='narrative'&&outlineTargets(r)).flatMap(r=>outlineTargets(r)!)
  assert.equal(j.artifacts.filter(a=>a.kind==='narrative').length,sent('narrative').length+supplements.length)
  assert.equal(new Set(supplements).size,supplements.length)
  const lastWorld=Math.max(...sent('worldline').map(r=>f.requests.indexOf(r))),firstNarrative=Math.min(...sent('narrative').map(r=>f.requests.indexOf(r)));assert.ok(lastWorld<firstNarrative)
  const units=j.workingUnits!.map(u=>u.id).sort();assert.deepEqual([...j.coverage.worldline].sort(),units);assert.deepEqual([...j.coverage.narrative].sort(),units)
 }finally{p.releaseAll();await f.dispose()}
})
test('LP-08: a multi-unit batch with a model-output failure is split by chapters at once; a single unit is re-run once',async()=>{
 let first:ImportAiRequest|undefined
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{if(isLine(r)&&r.kind==='worldline'&&!first&&r.units.length>1){first=r;throw Error('模型返回结构不完整（artifacts.0.evidence）')}return inner(r)}})
 try{
  await toLines(f);const v=await toStep(f,'outline').catch(async()=>f.settle())
  assert.equal(v.wizard!.stepState.worldline,'done',v.wizard!.stepError)
  const ids=new Set(first!.units.map(u=>u.id)),after=f.requests.slice(f.requests.findIndex(r=>r.operationId===first!.operationId)+1).filter(r=>isLine(r)&&r.kind==='worldline'&&r.units.some(u=>ids.has(u.id)))
  assert.ok(!after.some(r=>r.units.length===first!.units.length),'no full re-run of the failed batch');assert.ok(after.every(r=>r.units.every(u=>ids.has(u.id))))
  const halves=after.slice(0,2);assert.deepEqual(halves.flatMap(r=>r.units.map(u=>u.id)).sort(),[...ids].sort(),'the first two requests are the halves, covering the batch exactly once')
 }finally{await f.dispose()}
})
test('LP-08b: a single-unit batch failing twice fails the step; a batch failing every time stops after two split levels',async()=>{
 const seen=new Map<string,number>()
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{if(isLine(r)&&r.kind==='worldline'&&r.units.some(u=>u.id===firstUnit)){const k=r.units.map(u=>u.id).join(',');seen.set(k,(seen.get(k)??0)+1);throw Error('模型返回结构不完整（artifacts）')}return inner(r)}})
 let firstUnit:string|undefined
 const original=f.handler();f.setAi(async r=>{if(isLine(r)&&r.kind==='worldline')firstUnit??=r.units[0].id;return original(r)})
 try{
  await toLines(f);const v=await f.settle()
  assert.equal(v.wizard!.stepState.worldline,'failed');assert.match(v.wizard!.stepError??'',/结构不完整/u)
  // docs/590: the step itself is tried 1+5 times, each with at most 1+2+4+4 requests for the batch.
  const requests=[...seen.values()].reduce((a,b)=>a+b,0);assert.ok(requests<=6*11,'at most 6×(1+2+4+4) requests for one batch: '+requests)
 }finally{await f.dispose()}
})
test('LP-09: a batch whose quotes still cannot be located is split in halves',async()=>{
 let target:string|undefined
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{if(isLine(r)&&r.kind==='worldline'&&r.units.length>1&&(!target||target===r.units[0].id)){target=r.units[0].id;throw Error('模型证据无法定位（no-match）')}return inner(r)}})
 try{
  await toLines(f);const v=await toStep(f,'outline').catch(async()=>f.settle())
  assert.equal(v.wizard!.stepState.worldline,'done',v.wizard!.stepError)
  assert.ok(f.requests.some(r=>isLine(r)&&r.instruction?.includes('上一次引文未通过定位校验')))
  assert.deepEqual([...(await f.journal()).coverage.worldline].sort(),(await f.journal()).workingUnits!.map(u=>u.id).sort())
 }finally{await f.dispose()}
})
test('LP-10: a lasting failure stops new batches, keeps the committed ones and a retry sends only the rest',async()=>{
 let bad:string|undefined,healed=false
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{if(isLine(r)&&r.kind==='worldline'){bad??=r.units[0].id;if(!healed&&r.units.some(u=>u.id===bad))throw Error('模型接口请求失败（HTTP 500）')}return inner(r)}})
 try{
  await toLines(f);const v=await f.settle()
  assert.equal(v.wizard!.step,'worldline');assert.equal(v.wizard!.stepState.worldline,'failed');assert.match(v.wizard!.stepError??'',/HTTP 500/u)
  const j=await f.journal(),covered=new Set(j.coverage.worldline??[]);assert.ok(covered.size>0&&!covered.has(bad!),'committed batches stay covered')
  const before=f.requests.length;healed=true;await f.act('wizard-redetect');await toStep(f,'outline').catch(async()=>f.settle())
  const resent=f.requests.slice(before).filter(r=>isLine(r)&&r.kind==='worldline');assert.ok(resent.length>0);assert.ok(resent.every(r=>r.units.every(u=>!covered.has(u.id))),'only uncovered units are sent again')
 }finally{await f.dispose()}
})
test('LP-15b: a batch whose merge fails leaves no partial artifacts or coverage; the others are kept',async()=>{
 let bad:string|undefined
 // A parent that exists nowhere passes the per-artifact checks but fails importNativeMappings inside the checkpoint.
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{if(isLine(r)&&r.kind==='worldline'){const out=await inner(r);if(bad===undefined||r.units.some(u=>u.id===bad)){bad??=r.units[0].id;const a=out.artifacts![0];return {artifacts:[{...a,facts:{...a.facts,parentId:'wl-missing'}}]}}return out}return inner(r)}})
 try{
  await toLines(f);const v=await f.settle(),j=await f.journal(),covered=new Set(j.coverage.worldline??[]),batch=f.requests.find(r=>isLine(r)&&r.units.some(u=>u.id===bad))!
  assert.equal(v.wizard!.stepState.worldline,'failed',v.wizard!.stepError)
  // docs/590: later tries split the batch, so its other halves may be covered; the failing unit never is.
  assert.ok(batch,'the bad batch was sent');assert.ok(!covered.has(bad!),'the failing unit is not covered');assert.ok(covered.size>0,'other batches stay covered')
  const names=j.artifacts.filter(a=>a.kind==='worldline').map(a=>a.name);assert.equal(names.length,new Set(names).size,'no half-merged duplicate')
 }finally{await f.dispose()}
})
/** docs/517 3R5: one slow original batch; every other request answers quickly. `winner` decides which path ends first:
 * 'halves' — the original stays until it is cancelled; 'original' — the original answers as soon as both halves are out,
 * and the halves answer only after that. */
async function slowFixture(winner:'halves'|'original'|'fallback'){
 let slow:ImportAiRequest|undefined,cancelled=0,halvesOut=0,originalDone=false
 const isHalf=(r:ImportAiRequest)=>!!slow&&r.operationId!==slow.operationId&&r.units.length<slow.units.length&&r.units.every(u=>slow!.units.some(x=>x.id===u.id))
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{
  if(isLine(r)&&r.kind==='worldline'&&!slow&&r.units.length>1){slow=r
   await new Promise<void>((resolve,reject)=>{
    const timeout=setTimeout(()=>{clearInterval(tick);reject(Error('fixture: slow batch received '+halvesOut+' halves'))},20000)
    const tick=setInterval(()=>{
     if(winner==='halves'||halvesOut<2)return
     clearInterval(tick);clearTimeout(timeout);setTimeout(resolve,winner==='fallback'?200:0)
    },5)
    f.options.cancelAi=async id=>{if(id===r.operationId){
     cancelled++;clearInterval(tick);clearTimeout(timeout);reject(new DOMException('已取消','AbortError'))
    }}
   })
   const out=await inner(r);originalDone=true;return out}
  // A half waits for the original, but never longer than 3 s, so a slow machine cannot leave work running.
  if(isLine(r)&&r.kind==='worldline'&&isHalf(r)){halvesOut++;if(winner==='original'){const end=Date.now()+3000;while(Date.now()<end&&!(originalDone&&(await f.journal()).coverage.worldline?.includes(slow!.units[0].id)))await sleep(10)}}
  if(isLine(r)&&r.kind==='worldline'&&isHalf(r)&&winner==='fallback')throw Error('模型接口请求失败（HTTP 500）')
  return inner(r)}})
 return {f,get slow(){return slow},get cancelled(){return cancelled},isHalf}
}
test('LP-27: a slow batch also sends its chapter halves; the halves are adopted and the slow request is cancelled',async()=>{
 // Give ordinary batches time to finish under concurrent disk activity.
 // Only the deliberately gated original should compete for the split budget.
 process.env.SHAKEINK_LINES_EARLY_MS='2000'
 const x=await slowFixture('halves')
 try{
  await toLines(x.f);const v=await toStep(x.f,'outline').catch(async()=>x.f.settle()),j=await x.f.journal()
  assert.equal(v.wizard!.stepState.worldline,'done',v.wizard!.stepError)
  const halves=x.f.requests.filter(r=>isLine(r)&&r.kind==='worldline'&&x.isHalf(r))
  assert.equal(halves.length,2,'two halves sent while the slow batch runs');assert.equal(x.cancelled,1,'the losing slow request is cancelled')
  const names=j.artifacts.filter(a=>a.kind==='worldline').map(a=>a.name);assert.equal(names.length,new Set(names).size)
  assert.deepEqual([...j.coverage.worldline].sort(),j.workingUnits!.map(u=>u.id).sort())
 }finally{delete process.env.SHAKEINK_LINES_EARLY_MS;await x.f.dispose()}
})
test('LP-28: when the slow batch returns first its halves are discarded; nothing is merged twice',async()=>{
 // Give ordinary batches time to finish under concurrent disk activity.
 // Only the deliberately gated original should compete for the split budget.
 process.env.SHAKEINK_LINES_EARLY_MS='2000'
 const x=await slowFixture('original')
 try{
  await toLines(x.f);const v=await toStep(x.f,'outline').catch(async()=>x.f.settle()),j=await x.f.journal()
  assert.equal(v.wizard!.stepState.worldline,'done',v.wizard!.stepError)
  const sent=x.f.requests.filter(r=>isLine(r)&&r.kind==='worldline'),halves=sent.filter(x.isHalf)
  assert.equal(halves.length,2,'the halves were sent')
  const names=j.artifacts.filter(a=>a.kind==='worldline').map(a=>a.name)
  assert.ok(names.includes('事件'+x.slow!.units[0].start),'the original result is adopted')
  assert.ok(!halves.some(h=>h.units[0].id!==x.slow!.units[0].id&&names.includes('事件'+h.units[0].start)),'the second half adds nothing')
  const inSlow=j.artifacts.filter(a=>a.kind==='worldline'&&a.sourceUnitIds.every(id=>x.slow!.units.some(u=>u.id===id)))
  assert.equal(inSlow.length,1,'exactly the original result covers the slow batch region');assert.equal(names.length,new Set(names).size)
 }finally{delete process.env.SHAKEINK_LINES_EARLY_MS;await x.f.dispose()}
})
test('LP-08c: the step-wide budget caps extra requests across batches; once spent the step retries itself (docs/590)',async()=>{
 // Every multi-unit batch fails once; its halves succeed. Halves cost 2 each, so the budget (= planned batches)
 // runs out after about half of the batches and the first try fails; the automatic retry then sends the rest.
 const failedOnce=new Set<string>();let planned=0,firstTry:number|undefined,firstPlanned=0
 // Each unit fails once, the first time it is in a multi-unit batch (docs/590), so later tries do not fail again.
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{if(isLine(r)&&r.kind==='worldline'&&r.units.length>2&&r.units.some(u=>!failedOnce.has(u.id))){for(const u of r.units)failedOnce.add(u.id);planned++;throw Error('模型返回结构不完整（artifacts）')}return inner(r)}})
 const log=console.error,debug=process.env.SHAKEINK_IMPORT_DEBUG;process.env.SHAKEINK_IMPORT_DEBUG='1'
 console.error=(...a:unknown[])=>{if(typeof a[0]==='string'&&a[0].startsWith('line-step-retry ')&&firstTry===undefined){firstTry=f.requests.filter(r=>isLine(r)&&r.kind==='worldline').length;firstPlanned=planned}}
 try{
  await toLines(f);const v=await toStep(f,'narrative').catch(async()=>f.settle())
  assert.ok(planned>2,'several original batches failed: '+planned)
  assert.ok(firstTry!==undefined,'the budget runs out before every batch is split, so the first try fails')
  assert.ok(firstTry!-firstPlanned<=firstPlanned+1,'extra requests of the first try ≤ planned batches (+1 for the last split): '+JSON.stringify({firstTry,firstPlanned}))
  assert.equal(v.wizard!.stepState.worldline,'done',v.wizard!.stepError);assert.equal(v.wizard!.stepError,undefined)
  const j=await f.journal();assert.deepEqual([...j.coverage.worldline].sort(),j.workingUnits!.map(u=>u.id).sort(),'the retry covers every unit')
 }finally{console.error=log;if(debug===undefined)delete process.env.SHAKEINK_IMPORT_DEBUG;else process.env.SHAKEINK_IMPORT_DEBUG=debug;await f.dispose()}
})
test('LP-15c: going back to an earlier list clears the line repair counts with the line coverage',async()=>{
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{const out=await inner(r);if(isLine(r)&&r.kind==='worldline'&&out.artifacts?.length)return {...out,linesRepairs:{droppedEvidence:1,droppedLinks:0}};return out}})
 try{
  await toLines(f);const at=await f.settle()
  let j=await f.journal();assert.ok((j.wizard!.lineRepairs?.worldline?.droppedEvidence??0)>0,'counts kept: '+at.wizard!.step+' '+at.phase);assert.ok(j.wizard!.dropped.some(d=>d.kind==='lines'))
  await f.act('wizard-revise',{to:'detect-char'});await f.settle();j=await f.journal()
  assert.equal(j.wizard!.lineRepairs,undefined,'counts are cleared with the coverage');assert.ok(!j.wizard!.dropped.some(d=>d.kind==='lines'))
 }finally{await f.dispose()}
})
test('LP-29: when both early halves fail for good the original is adopted and the step completes',async()=>{
 // Give ordinary batches time to finish under concurrent disk activity.
 // Only the deliberately gated original should compete for the split budget.
 process.env.SHAKEINK_LINES_EARLY_MS='2000'
 const x=await slowFixture('fallback')
 try{
  await toLines(x.f);const v=await toStep(x.f,'outline').catch(async()=>x.f.settle()),j=await x.f.journal()
  assert.equal(v.wizard!.stepState.worldline,'done',v.wizard!.stepError)
  assert.equal(x.f.requests.filter(r=>isLine(r)&&r.kind==='worldline'&&x.isHalf(r)).length,2,'the halves were sent and failed')
  assert.ok(j.artifacts.some(a=>a.kind==='worldline'&&a.name==='事件'+x.slow!.units[0].start),'the original result is adopted')
  assert.deepEqual([...j.coverage.worldline].sort(),j.workingUnits!.map(u=>u.id).sort())
 }finally{delete process.env.SHAKEINK_LINES_EARLY_MS;await x.f.dispose()}
})
test('715 世界线抢跑半包已发出时原包先报 HTTP 401，半包的 HTTP 500 不能触发重试或掩盖鉴权失败',async()=>{
 const previous=process.env.SHAKEINK_LINES_EARLY_MS
 process.env.SHAKEINK_LINES_EARLY_MS='2000'
 let original:ImportAiRequest|undefined,denied=false
 const halves:ImportAiRequest[]=[]
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{
  if(!isLine(r)||r.kind!=='worldline')return inner(r)
  if(!original&&r.units.length>1){
   original=r
   await until(()=>halves.length>=2,20000)
   denied=true
   throw Error('模型接口请求失败（HTTP 401）')
  }
  if(original&&r.units.some(u=>original!.units.some(v=>u.id===v.id))){
   halves.push(r)
   await until(()=>denied,20000)
   throw Error('模型接口请求失败（HTTP 500）')
  }
  return inner(r)
 }})
 try{
  await toLines(f);const v=await f.settle()
  assert.ok(denied)
  assert.equal(v.wizard!.stepState.worldline,'failed')
  assert.equal(halves.length,2,'仅允许鉴权失败前已在途的两个半包')
  assert.match(v.wizard!.stepError??'',/401/u)
  const covered=new Set((await f.journal()).coverage.worldline??[])
  assert.ok(covered.size>0&&original!.units.every(u=>!covered.has(u.id)))
 }finally{
  if(previous===undefined)delete process.env.SHAKEINK_LINES_EARLY_MS;else process.env.SHAKEINK_LINES_EARLY_MS=previous
  await f.dispose()
 }
})
test('LP-30: no early split below three finished batches or for a single-chapter batch; at most one per batch',async()=>{
 process.env.SHAKEINK_LINES_EARLY_MS='100'
 // Every multi-unit worldline batch is slow, so no batch finishes before the others: fewer than three samples exist
 // while they run, and nothing may split early.
 let slowOnes=0
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{if(isLine(r)&&r.kind==='worldline'&&r.units.length>1&&slowOnes<200){slowOnes++;await sleep(400)}return inner(r)}})
 try{
  process.env.SHAKEINK_IMPORT_DEBUG='1';const lines:string[]=[],error=console.error;console.error=(...a:unknown[])=>{lines.push(String(a[0]));error(...a)}
  try{await toLines(f);await toStep(f,'outline').catch(async()=>f.settle())}finally{console.error=error;delete process.env.SHAKEINK_IMPORT_DEBUG}
  const early=lines.filter(l=>l.startsWith('lines-early-split')&&l.includes('worldline'))
  assert.equal(early.length,0,'all batches start together: no three samples before any is slow')
 }finally{delete process.env.SHAKEINK_LINES_EARLY_MS;await f.dispose()}
})
test('LP-20: pausing waits for every in-flight line request before the step returns',async()=>{
 const f=await linesFixture(),p=gate(f,f.handler())
 try{
  await toLines(f);await until(()=>p.pending.size>=4);const inflight=p.pending.size;assert.ok(inflight>=4)
  await f.act('pause');await f.settle();assert.equal(p.pending.size,0,'no request left in flight')
  const j=await f.journal();assert.notEqual(j.wizard!.stepState.worldline,'failed');assert.equal((j.coverage.worldline??[]).length,0,'unsettled batches are not covered')
 }finally{p.releaseAll();await f.dispose()}
})
// LP-22 is replaced by docs/532 OP-04 (wizard outlines run on the lines lane) and OP-14 (other flows stay serial).
export type {ImportAiResult}

/* docs/571 §三: the step-17 timeline request on the synthetic book (64 chapters). */
const isTimeline=(r:ImportAiRequest)=>r.phase==='analyze'&&r.intent==='timeline'
const worldBatches=(f:Awaited<ReturnType<typeof fixture>>)=>f.requests.filter(r=>isLine(r)&&r.kind==='worldline').length
test('WT-31: a timeline failure is re-run once; the event batches are not sent again',async()=>{
 let fail=1
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{if(isTimeline(r)&&fail-->0)return {timeline:'bad'} as never;return inner(r)}})
 try{
  await toLines(f);const v=await toStep(f,'narrative').catch(async()=>f.settle());assert.equal(v.wizard!.stepState.worldline,'done',v.wizard!.stepError)
  assert.equal(f.requests.filter(isTimeline).length,2);const j=await f.journal();assert.ok(j.wizard!.worldTimeline)
  assert.ok(j.artifacts.filter(a=>a.kind==='worldline').every(a=>a.facts.timeKind==='exact'&&a.facts.lineId==='import-main-worldline'))
 }finally{await f.dispose()}
})
test('WT-32: a timeline exhausting five retries fails step 17; a retry sends only the timeline request',async()=>{
 let broken=true
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{if(isTimeline(r)&&broken)throw Error('模型接口请求失败（HTTP 500）');return inner(r)}})
 try{
  await toLines(f);let v=await f.settle();assert.equal(v.wizard!.step,'worldline');assert.equal(v.wizard!.stepState.worldline,'failed');assert.ok(v.wizard!.stepError)
  let j=await f.journal();assert.equal(j.wizard!.worldTimeline,undefined);assert.equal(f.requests.filter(isTimeline).length,6,'one original request and five retries (docs/712)')
  const batches=worldBatches(f);broken=false;await f.act('wizard-redetect');v=await toStep(f,'narrative').catch(async()=>f.settle())
  assert.equal(worldBatches(f),batches,'no event batch is sent again');assert.equal(f.requests.filter(isTimeline).length,7)
  j=await f.journal();assert.ok(j.wizard!.worldTimeline);assert.equal(v.wizard!.stepState.worldline,'done')
 }finally{await f.dispose()}
})
test('WT-33: pausing during the timeline request resumes with only that request',async()=>{
 let hold:(()=>void)|undefined,held=false
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{if(isTimeline(r)&&!held){held=true;await new Promise<void>(resolve=>{hold=resolve})}return inner(r)}})
 f.options.cancelAi=async()=>{hold?.()}
 try{
  await toLines(f);await until(()=>!!hold);const batches=worldBatches(f)
  await f.act('pause');await f.settle();let j=await f.journal();assert.equal(j.wizard!.worldTimeline,undefined,'a paused timeline writes nothing')
  await f.act('resume',{consent:true});const v=await toStep(f,'narrative').catch(async()=>f.settle())
  assert.equal(worldBatches(f),batches);assert.equal(v.wizard!.stepState.worldline,'done',v.wizard!.stepError)
  j=await f.journal();assert.ok(j.wizard!.worldTimeline);assert.ok(f.requests.filter(isTimeline).length>=2)
 }finally{hold?.();await f.dispose()}
})
test('WT-34: without inferred events no timeline request is sent',async()=>{
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>isLine(r)&&r.kind==='worldline'?{notFound:true}:inner(r)})
 try{
  await toLines(f);const v=await toStep(f,'narrative').catch(async()=>f.settle())
  assert.equal(f.requests.filter(isTimeline).length,0);const j=await f.journal();assert.ok(j.notFound.includes('worldline'));assert.equal(j.wizard!.worldTimeline,undefined);void v
 }finally{await f.dispose()}
})
test('WT-35: going back to the character list or retrying it at step 21 clears the timeline; step 17 orders the events again',async()=>{
 const f=await linesFixture()
 try{
  await toLines(f);await toStep(f,'verify').catch(async()=>f.settle());let j=await f.journal();assert.ok(j.wizard!.worldTimeline,'placed once')
  const before=f.requests.filter(isTimeline).length
  await f.act('wizard-retry-kind',{kind:'character'});j=await f.journal();assert.equal(j.wizard!.worldTimeline,undefined,'retrying a list clears the timeline')
  await toStep(f,'verify').catch(async()=>f.settle());j=await f.journal();assert.ok(j.wizard!.worldTimeline);assert.equal(f.requests.filter(isTimeline).length,before+1)
  await f.act('wizard-revise',{to:'detect-char'});j=await f.journal();assert.equal(j.wizard!.worldTimeline,undefined,'going back to a list clears the timeline')
 }finally{await f.dispose()}
})
test('WT-35b: every place that drops the worldline results also drops the timeline marker',async()=>{
 const {readFile}=await import('node:fs/promises'),source=await readFile('desktop/main/novel-import.ts','utf8')
 // Each statement that removes worldline artifacts or lineRepairs must delete worldTimeline in the same statement group.
 const sites=source.split('\n').filter(l=>/delete (w|this\.wizard\(s\))\.lineRepairs/u.test(l))
 assert.equal(sites.length,3,'three cleanup sites');assert.ok(sites.every(l=>/delete (w|this\.wizard\(s\))\.worldTimeline/u.test(l)))
})
test('WT-39: a chapter left without an event is asked once more on its own before the order is decided',async()=>{
 // One event per chapter a batch starts, except the last chapter. Requests sent once every unit is covered are the
 // re-ask; they report the last chapter.
 const reasks:ImportAiRequest[]=[];let full=false
 const perChapter=(r:ImportAiRequest)=>{const last=r.chapters!.length-1
  const onlyLast=full;if(onlyLast)reasks.push(r)
  const starts=r.chapters!.map((c,i)=>({c,i})).filter(({c,i})=>(onlyLast?i===last:i!==last)&&r.units.some(u=>u.start<c.end&&u.end>c.start)&&(onlyLast||r.units.some(u=>u.start<=c.start&&u.end>c.start)))
  return starts.length?{artifacts:starts.map(({c,i})=>{const u=r.units.find(u=>u.start<=c.start&&u.end>c.start)??r.units.find(u=>u.start<c.end&&u.end>c.start)!,from=Math.max(0,c.start-u.start);return {id:'ev-'+i,kind:'worldline' as const,name:'第'+i+'章事件',text:'发生了一件事。',facts:{lineId:'main',lineName:'主世界线',timeKind:'unknown',people:'[]',reliability:'客观事实'},evidence:[{unitId:u.id,quote:u.text.slice(from,from+6)}],sourceUnitIds:[u.id],origin:'inferred' as const}})}:{notFound:true}}
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{if(isLine(r)&&r.kind==='worldline'){const j=await f.journal();full=(j.coverage.worldline??[]).length===j.workingUnits!.length;return perChapter(r)}return inner(r)}})
 try{
  await toLines(f);const v=await toStep(f,'narrative').catch(async()=>f.settle());assert.equal(v.wizard!.stepState.worldline,'done',v.wizard!.stepError)
  const j=await f.journal(),ev=j.artifacts.filter(a=>a.kind==='worldline')
  assert.ok(reasks.length>=1,'asked once more');assert.ok(reasks.every(r=>r.units.length<=2),'only the empty chapter is sent');assert.ok(ev.some(a=>a.name==='第63章事件'),'the re-asked chapter now has its event')
  assert.equal(j.wizard!.worldGapsAsked,true);assert.ok(ev.every(a=>a.facts.timeKind==='exact'))
  assert.ok(f.requests.indexOf(reasks[0])<f.requests.findIndex(isTimeline),'the order is decided after the re-ask')
 }finally{await f.dispose()}
})

/* docs/587 WG-30..WG-38: step 17 groups and grades the placed events after the timeline. Synthetic text only. */
const isGrouping=(r:ImportAiRequest)=>r.phase==='analyze'&&r.intent==='grouping'
/** Groups the first two catalogue rows and grades the first as 冲突/3. */
function groupingAi(inner:Ai):Ai{return async r=>{if(!isGrouping(r))return inner(r);const rows=JSON.parse(r.instruction!.slice(r.instruction!.indexOf('['))) as [string][];return {groups:rows.length>1?[{name:'合成父事件',summary:'合成经过。',category:'冲突',importance:2,members:[rows[0][0],rows[1][0]]}]:[],grades:rows.map(([key],k)=>[key,k?'其他':'冲突',k?1:3] as [string,string,number])}}}
test('WG-30/WG-38: step 17 sends grouping after the timeline; the parent and grades are written once',async()=>{
 const f=await linesFixture(base=>groupingAi(linesAi(base)))
 try{
  await toLines(f);const v=await toStep(f,'narrative').catch(async()=>f.settle());assert.equal(v.wizard!.stepState.worldline,'done',v.wizard!.stepError)
  const g=f.requests.filter(isGrouping),t=f.requests.filter(isTimeline);assert.equal(g.length,1);assert.ok(f.requests.indexOf(g[0])>f.requests.indexOf(t.at(-1)!),'after the timeline')
  assert.deepEqual(g[0].units,[]);assert.deepEqual(g[0].artifacts,[]);assert.equal(g[0].executionLane,undefined)
  const j=await f.journal(),state=j.wizard!.worldGrouped!;assert.equal(state.parents.length,1);assert.equal(state.groups,1)
  const parent=j.artifacts.find(a=>a.id===state.parents[0])!;assert.equal(parent.name,'合成父事件');assert.equal(j.artifacts.filter(a=>a.facts.parentId===parent.id).length,2)
  assert.equal(j.wizard!.worldTimeline!.events,j.artifacts.filter(a=>a.kind==='worldline').length-1,'the timeline counts only the placed events')
  assert.ok(j.artifacts.some(a=>a.kind==='worldline'&&a.facts.category==='冲突'&&a.facts.importance==='3'))
  // A later step does not ask again.
  assert.equal(f.requests.filter(isGrouping).length,1)
 }finally{await f.dispose()}
})
test('WG-31/WG-32: grouping exhausting five retries fails step 17 with the timeline kept; a retry sends only grouping',async()=>{
 let broken=true
 const f=await linesFixture(base=>{const inner=groupingAi(linesAi(base));return async r=>{if(isGrouping(r)&&broken)throw Error('模型接口请求失败（HTTP 500）');return inner(r)}})
 try{
  await toLines(f);let v=await f.settle();assert.equal(v.wizard!.stepState.worldline,'failed');assert.equal(f.requests.filter(isGrouping).length,6,'one original request and five retries (docs/712)')
  let j=await f.journal();assert.ok(j.wizard!.worldTimeline,'the timeline stays');assert.equal(j.wizard!.worldGrouped,undefined);assert.ok(!j.artifacts.some(a=>a.facts.parentId))
  const batches=worldBatches(f),timelines=f.requests.filter(isTimeline).length;broken=false;await f.act('wizard-redetect');v=await toStep(f,'narrative').catch(async()=>f.settle())
  assert.equal(worldBatches(f),batches);assert.equal(f.requests.filter(isTimeline).length,timelines,'no timeline again');assert.equal(f.requests.filter(isGrouping).length,7)
  j=await f.journal();assert.equal(j.wizard!.worldGrouped!.parents.length,1);assert.equal(v.wizard!.stepState.worldline,'done')
 }finally{await f.dispose()}
})
test('WG-37: pausing during grouping writes nothing; resuming sends only grouping',async()=>{
 let hold:(()=>void)|undefined,held=false
 const f=await linesFixture(base=>{const inner=groupingAi(linesAi(base));return async r=>{if(isGrouping(r)&&!held){held=true;await new Promise<void>(resolve=>{hold=resolve})}return inner(r)}})
 f.options.cancelAi=async()=>{hold?.()}
 try{
  await toLines(f);await until(()=>!!hold);const timelines=f.requests.filter(isTimeline).length
  await f.act('pause');await f.settle();let j=await f.journal();assert.equal(j.wizard!.worldGrouped,undefined);assert.ok(!j.artifacts.some(a=>a.facts.parentId))
  await f.act('resume',{consent:true});const v=await toStep(f,'narrative').catch(async()=>f.settle())
  assert.equal(f.requests.filter(isTimeline).length,timelines);assert.equal(v.wizard!.stepState.worldline,'done',v.wizard!.stepError)
  j=await f.journal();assert.equal(j.wizard!.worldGrouped!.parents.length,1)
 }finally{hold?.();await f.dispose()}
})
test('WG-34: retrying the character list clears grouping; step 17 groups again with the same parent id',async()=>{
 const f=await linesFixture(base=>groupingAi(linesAi(base)))
 try{
  await toLines(f);await toStep(f,'verify').catch(async()=>f.settle());let j=await f.journal();const first=j.wizard!.worldGrouped!.parents[0]
  await f.act('wizard-retry-kind',{kind:'character'});j=await f.journal();assert.equal(j.wizard!.worldGrouped,undefined)
  await toStep(f,'verify').catch(async()=>f.settle());j=await f.journal();assert.equal(j.wizard!.worldGrouped!.parents[0],first)
 }finally{await f.dispose()}
})
test('WG-35: step-21 review packets leave out made parents',async()=>{
 const f=await linesFixture(base=>groupingAi(linesAi(base)))
 try{
  await toLines(f);await toStep(f,'verify').catch(async()=>f.settle());const j=await f.journal(),parent=j.wizard!.worldGrouped!.parents[0]
  const reviews=f.requests.filter(r=>r.phase==='review');assert.ok(reviews.length);assert.ok(reviews.every(r=>!r.artifacts.some(a=>a.id===parent)))
 }finally{await f.dispose()}
})
test('WG-13: the controller refuses artifacts or notFound in a grouping reply',async()=>{
 for(const bad of [{groups:[],grades:[],artifacts:[{id:'x'}]},{notFound:true}]){
  const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>isGrouping(r)?bad as never:inner(r)})
  try{await toLines(f);const v=await f.settle();assert.equal(v.wizard!.stepState.worldline,'failed');assert.equal(f.requests.filter(isGrouping).length,6)}finally{await f.dispose()}
 }
})
test('WT-35b/587: every cleanup site that drops the timeline also drops the grouping marker',async()=>{
 const {readFile}=await import('node:fs/promises'),source=await readFile('desktop/main/novel-import.ts','utf8')
 const sites=source.split('\n').filter(l=>/delete (w|this\.wizard\(s\))\.worldTimeline/u.test(l)&&/delete (w|this\.wizard\(s\))\.lineRepairs/u.test(l))
 assert.equal(sites.length,3);assert.ok(sites.every(l=>/delete (w|this\.wizard\(s\))\.worldGrouped/u.test(l)))
})
test('WG-16/S5: a grouping reply with drops leaves a step-21 notice; no candidates sends no request',async()=>{
 const f=await linesFixture(base=>{const inner=groupingAi(linesAi(base));return async r=>{if(!isGrouping(r))return inner(r);const x=await inner(r) as {groups:unknown[];grades:[string,string,number][]};return {...x,grades:[...x.grades,['e999','冲突',1]]} as ImportAiResult}})
 try{
  await toLines(f);await toStep(f,'narrative').catch(async()=>f.settle());const j=await f.journal()
  assert.ok(j.wizard!.worldGrouped!.dropped>=1);assert.ok(j.wizard!.dropped.some(d=>d.kind==='lines'&&d.label==='世界线归组'&&/丢弃/u.test(d.reason)))
 }finally{await f.dispose()}
 const g=await linesFixture(base=>{const inner=linesAi(base);return async r=>r.phase==='analyze'&&!r.intent&&r.kind==='worldline'?{notFound:true}:inner(r)})
 try{await toLines(g);await toStep(g,'narrative').catch(async()=>g.settle());assert.equal(g.requests.filter(isGrouping).length,0)}finally{await g.dispose()}
})

/* docs/590 AR-01..AR-15: steps 17/18 retry a failure on their own, five times per place, 0/1/2/4/8 units apart. */
const timelines=(f:Awaited<ReturnType<typeof fixture>>)=>f.requests.filter(isTimeline).length
/** Line requests (worldline or narrative) whose units include `id`. */
const batchesWith=(f:Awaited<ReturnType<typeof fixture>>,kind:'worldline'|'narrative',id:string)=>f.requests.filter(r=>isLine(r)&&r.kind===kind&&r.units.some(u=>u.id===id)).length
/** Collects `line-step-retry` debug lines while `run` runs. */
async function retryLines<T>(run:()=>Promise<T>){const lines:Record<string,unknown>[]=[],log=console.error,debug=process.env.SHAKEINK_IMPORT_DEBUG;process.env.SHAKEINK_IMPORT_DEBUG='1'
 console.error=(...a:unknown[])=>{if(typeof a[0]==='string'&&a[0].startsWith('line-step-retry '))lines.push(JSON.parse(a[0].slice(16)))}
 try{return {value:await run(),lines}}finally{console.error=log;if(debug===undefined)delete process.env.SHAKEINK_IMPORT_DEBUG;else process.env.SHAKEINK_IMPORT_DEBUG=debug}}
test('AR-00: the waits and the place counter',()=>{
 assert.deepEqual([...LINE_STEP_RETRY_DELAYS],[0,1,2,4,8])
 const tries=new Map<string,number>(),none=new Set<string>()
 for(let n=1;n<=6;n++)assert.equal(countLineFailure(tries,'timeline',none,none),n)
 // A later place clears the earlier ones; a failed batch counts its own units only.
 assert.equal(countLineFailure(tries,'grouping',none,none),1);assert.equal(tries.has('timeline'),false)
 const t2=new Map<string,number>();assert.equal(countLineFailure(t2,'lines',new Set(['a','b']),none),1);assert.equal(countLineFailure(t2,'lines',new Set(['b','c']),none),2);assert.equal(t2.get('unit:c'),1,'c starts at 1')
 assert.equal(countLineFailure(t2,'lines',new Set(['c']),new Set(['a','b'])),2);assert.equal(t2.has('unit:b'),false,'covered units are cleared')
 assert.equal(countLineFailure(t2,'lines',none,none),1,'a failure before any request keys on the part')
 for(const m of ['所选模型的密钥不可用，请在设置中重新配置','模型配置或授权已变化，请重新允许','请重新允许发送本次导入范围','单个导入任务及完整元数据超过模型预算，请核对设定后重试','来源已变化，请重新识别卷章','导入数据根已关闭或变化','导入草稿目录身份变化','导入请求超过模型预算，请继续分批','导入固定提示超过模型预算预留'])assert.equal(lineStepRetryableForTest(Error(m)),false,m)
 assert.equal(lineStepRetryableForTest(Object.assign(Error('ENOSPC: no space left on device, write'),{errno:-28,code:'ENOSPC',syscall:'write'})),false,'a file-system error')
 for(const m of ['模型接口请求失败（HTTP 500）','模型返回结构不完整（artifacts）','模型证据无法定位（no-match）','模型结构化输出请求失败，请核对模型服务后重试'])assert.equal(lineStepRetryableForTest(Error(m)),true,m)
 assert.equal(lineStepRetryableForTest(new DOMException('导入操作已暂停','AbortError')),false)
})
test('AR-01: a timeline failing three tries passes on the fourth; the event batches are not sent again',async()=>{
 let fail=3
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{if(isTimeline(r)&&fail-->0)throw Error('模型接口请求失败（HTTP 500）');return inner(r)}})
 try{
  await toLines(f);const batches0=await (async()=>{await until(()=>timelines(f)>0,20000);return worldBatches(f)})()
  const v=await toStep(f,'narrative').catch(async()=>f.settle());assert.equal(v.wizard!.stepState.worldline,'done',v.wizard!.stepError)
  assert.equal(timelines(f),4);assert.equal(worldBatches(f),batches0,'no event batch is sent again')
 }finally{await f.dispose()}
})
test('AR-02: a timeline failing every time fails after 1+5 tries; the author retry gets 1+5 more',async()=>{
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{if(isTimeline(r))throw Error('模型接口请求失败（HTTP 500）');return inner(r)}})
 try{
  await toLines(f);let v=await f.settle();assert.equal(v.wizard!.stepState.worldline,'failed');assert.match(v.wizard!.stepError??'',/HTTP 500/u);assert.equal(timelines(f),6)
  await f.act('wizard-redetect');v=await f.settle();assert.equal(v.wizard!.stepState.worldline,'failed');assert.equal(timelines(f),12)
 }finally{await f.dispose()}
})
test('AR-03: the waits between tries are 0, 1, 2, 4 and 8 units',async()=>{
 const at:number[]=[]
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{if(isTimeline(r)){at.push(Date.now());throw Error('模型接口请求失败（HTTP 500）')}return inner(r)}})
 process.env.SHAKEINK_LINE_RETRY_UNIT_MS='100'
 try{
  const {lines}=await retryLines(async()=>{await toLines(f);await f.settle()})
  assert.equal(at.length,6)
  // Source checks and runtime journal writes also happen before the next dispatch.
  // Check the exact backoff chosen by the controller independently of that I/O.
  assert.deepEqual(lines.filter(l=>l.stage==='timeline').map(l=>l.delayMs),[0,100,200,400,800])
  // No request can run earlier than its scheduled delay.
  const gaps=[1,2,3,4,5].map(k=>at[k]-at[k-1]);for(const [i,ms] of [0,100,200,400,800].entries())assert.ok(gaps[i]>=ms-5,'gap '+(i+1)+': '+JSON.stringify(gaps))
 }finally{process.env.SHAKEINK_LINE_RETRY_UNIT_MS='1';await f.dispose()}
})
test('AR-04: a passed place resets the count; the next place starts again at 1',async()=>{
 let bad:string|undefined,badTries=0,fail=5
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{
  if(isLine(r)&&r.kind==='worldline'){bad??=r.units[0].id;if(r.units.some(u=>u.id===bad)&&badTries++<3)throw Error('模型接口请求失败（HTTP 500）')}
  if(isTimeline(r)&&fail-->0)throw Error('模型接口请求失败（HTTP 500）');return inner(r)}})
 try{
  await toLines(f);const v=await toStep(f,'narrative').catch(async()=>f.settle());assert.equal(v.wizard!.stepState.worldline,'done',v.wizard!.stepError)
  assert.equal(timelines(f),6,'the timeline passes on its sixth try');assert.ok(batchesWith(f,'worldline',bad!)>=4)
 }finally{await f.dispose()}
})
test('AR-05: a different batch failing on each try is counted per place and the step passes',async()=>{
 // Narrative batches: in each try one new batch fails (none of its units failed before), while unsent batches remain.
 // Each place fails once, so every retry is its first (attempt 1); a step-wide counter would reach 2 on the second.
 const failed=new Set<string>(),seen:Record<string,unknown>[]=[];let failures=0
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{if(isLine(r)&&r.kind==='narrative'&&failures<8&&failures===seen.length&&r.units.every(u=>!failed.has(u.id))){for(const u of r.units)failed.add(u.id);failures++;throw Error('模型接口请求失败（HTTP 500）')}return inner(r)}})
 const log=console.error,debug=process.env.SHAKEINK_IMPORT_DEBUG;process.env.SHAKEINK_IMPORT_DEBUG='1'
 console.error=(...a:unknown[])=>{if(typeof a[0]==='string'&&a[0].startsWith('line-step-retry ')){const l=JSON.parse(a[0].slice(16));if(l.kind==='narrative')seen.push(l)}}
 try{
  await toLines(f);const v=await toStep(f,'outline').catch(async()=>f.settle())
  assert.notEqual(v.wizard!.stepState.narrative,'failed',v.wizard!.stepError);assert.ok(failures>=2,'failures on more than one try: '+failures)
  assert.equal(seen.length,failures,'one retry per failed place');assert.ok(seen.every(l=>l.attempt===1),'every place on its first retry: '+JSON.stringify(seen.map(l=>l.attempt)))
 }finally{console.error=log;if(debug===undefined)delete process.env.SHAKEINK_IMPORT_DEBUG;else process.env.SHAKEINK_IMPORT_DEBUG=debug;await f.dispose()}
})
test('AR-06: two batches failing in the same try both pass on the fifth retry; failing a sixth time fails the step',async()=>{
 for(const limit of [5,6]){
  const ids:string[]=[],count=new Map<string,number>()
  const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{if(isLine(r)&&r.kind==='worldline'){if(ids.length<2&&!ids.includes(r.units[0].id))ids.push(r.units[0].id);const id=ids.find(id=>r.units.some(u=>u.id===id));if(id){const n=(count.get(id)??0)+1;count.set(id,n);if(n<=limit)throw Error('模型接口请求失败（HTTP 500）')}}return inner(r)}})
  try{
   await toLines(f);const v=await toStep(f,'narrative').catch(async()=>f.settle())
   assert.equal(v.wizard!.stepState.worldline,limit===5?'done':'failed',limit+' '+(v.wizard!.stepError??''))
  }finally{await f.dispose()}
 }
})
test('AR-07: a gap re-ask failing every time fails after 1+5 tries, not forever',async()=>{
 // One event per chapter a batch starts, except the last chapter (as WT-39); the re-ask of the last chapter always fails.
 const perChapter=(r:ImportAiRequest)=>{const last=r.chapters!.length-1
  const starts=r.chapters!.map((c,i)=>({c,i})).filter(({c,i})=>i!==last&&r.units.some(u=>u.start<=c.start&&u.end>c.start))
  return starts.length?{artifacts:starts.map(({c,i})=>{const u=r.units.find(u=>u.start<=c.start&&u.end>c.start)!,from=Math.max(0,c.start-u.start);return {id:'ev-'+i,kind:'worldline' as const,name:'第'+i+'章事件',text:'发生了一件事。',facts:{lineId:'main',lineName:'主世界线',timeKind:'unknown',people:'[]',reliability:'客观事实'},evidence:[{unitId:u.id,quote:u.text.slice(from,from+6)}],sourceUnitIds:[u.id],origin:'inferred' as const}})}:{notFound:true}}
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{if(isLine(r)&&r.kind==='worldline'){const j=await f.journal();if((j.coverage.worldline??[]).length===j.workingUnits!.length)throw Error('模型接口请求失败（HTTP 500）');return perChapter(r)}return inner(r)}})
 try{
  const {value:v,lines}=await retryLines(async()=>{await toLines(f);return f.settle()})
  assert.equal(v.wizard!.stepState.worldline,'failed');assert.equal((await f.journal()).wizard!.worldGapsAsked,undefined)
  assert.deepEqual(lines.map(l=>[l.stage,l.attempt]),[1,2,3,4,5].map(n=>['gaps',n]))
 }finally{await f.dispose()}
})
test('AR-08/AR-12: step 18 counts from 1 after step 17 retried; a narrative batch failing every time fails after 1+5 tries and the author retry completes it',async()=>{
 let fail=4,bad:string|undefined,healed=false
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{if(isTimeline(r)&&fail-->0)throw Error('模型接口请求失败（HTTP 500）')
  if(isLine(r)&&r.kind==='narrative'){bad??=r.units[0].id;if(!healed&&r.units.some(u=>u.id===bad))throw Error('模型接口请求失败（HTTP 500）')}return inner(r)}})
 try{
  const {value:v,lines}=await retryLines(async()=>{await toLines(f);return toStep(f,'outline').catch(async()=>f.settle())})
  assert.equal(v.wizard!.stepState.worldline,'done');assert.equal(v.wizard!.step,'narrative');assert.equal(v.wizard!.stepState.narrative,'failed')
  assert.deepEqual(lines.filter(l=>l.stage==='timeline').map(l=>l.attempt),[1,2,3,4])
  assert.deepEqual(lines.filter(l=>l.kind==='narrative').map(l=>l.attempt),[1,2,3,4,5])
  const j=await f.journal(),covered=new Set(j.coverage.narrative??[]),before=f.requests.length;healed=true;await f.act('wizard-redetect');const w=await toStep(f,'outline').catch(async()=>f.settle())
  assert.notEqual(w.wizard!.stepState.narrative,'failed',w.wizard!.stepError);assert.ok(f.requests.slice(before).filter(r=>isLine(r)&&r.kind==='narrative').every(r=>r.units.every(u=>!covered.has(u.id))))
 }finally{await f.dispose()}
})
test('AR-09/AR-10: pausing or cancelling during a wait ends it at once; resuming counts from 1',async()=>{
 for(const stop of ['pause','cancel'] as const){
  let broken=true
  const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{if(isTimeline(r)&&broken)throw Error('模型接口请求失败（HTTP 500）');return inner(r)}})
  process.env.SHAKEINK_LINE_RETRY_UNIT_MS='2000'
  try{
   await toLines(f);await until(()=>timelines(f)>=2,20000);const sent=f.requests.length,t0=Date.now()
   await f.act(stop);await f.settle();assert.ok(Date.now()-t0<1000,stop+' took '+(Date.now()-t0));assert.equal(f.requests.length,sent,'no request during the wait')
   if(stop==='pause'){const j=await f.journal();assert.notEqual(j.wizard!.stepState.worldline,'failed');process.env.SHAKEINK_LINE_RETRY_UNIT_MS='1';const before=timelines(f)
    // Still failing after the resume: a fresh count gives 1+5 more tries (6 requests) before the step fails.
    await f.act('resume',{consent:true});let v=await f.settle();assert.equal(v.wizard!.stepState.worldline,'failed');assert.equal(timelines(f)-before,6)
    broken=false;await f.act('wizard-redetect');v=await toStep(f,'narrative').catch(async()=>f.settle());assert.equal(v.wizard!.stepState.worldline,'done',v.wizard!.stepError)}
  }finally{process.env.SHAKEINK_LINE_RETRY_UNIT_MS='1';await f.dispose()}
 }
})
test('AR-11: authorization failures are not retried',async()=>{
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{if(isTimeline(r))throw Error('所选模型的密钥不可用，请在设置中重新配置');return inner(r)}})
 try{await toLines(f);const v=await f.settle();assert.equal(v.wizard!.stepState.worldline,'failed');assert.equal(timelines(f),1,'one try only')}finally{await f.dispose()}
 // A model change during the step is refused before the next request and not retried.
 const g=await linesFixture(base=>{const inner=linesAi(base);return async r=>{if(isTimeline(r)){g.setModels({text:{...model,authRevision:2},review:model});throw Error('模型接口请求失败（HTTP 500）')}return inner(r)}})
 try{await toLines(g);const v=await g.settle();assert.equal(v.wizard!.stepState.worldline,'failed');assert.match(v.wizard!.stepError??'',/模型配置或授权已变化|重新允许/u);assert.equal(g.requests.filter(isTimeline).length,1)}finally{await g.dispose()}
})
test('AR-14: retries in progress are not shown; the author retry is refused while they run',async()=>{
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{if(isTimeline(r))throw Error('模型接口请求失败（HTTP 500）');return inner(r)}})
 process.env.SHAKEINK_LINE_RETRY_UNIT_MS='200'
 try{
  await toLines(f);await until(()=>timelines(f)>=2,20000)
  for(let i=0;i<5;i++){const v=await f.view();assert.equal(v.wizard!.stepState.worldline,'running');assert.equal(v.wizard!.stepError,undefined);await sleep(20)}
  await assert.rejects(f.act('wizard-redetect'),/导入正在处理|当前步骤没有失败/u)
 }finally{process.env.SHAKEINK_LINE_RETRY_UNIT_MS='1';await f.act('pause').catch(()=>undefined);await f.settle().catch(()=>undefined);await f.dispose()}
})
test('AR-15: the retry debug line has no source text',async()=>{
 let fail=1
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{if(isTimeline(r)&&fail-->0)throw Error('模型接口请求失败（HTTP 500）');return inner(r)}})
 try{const {lines}=await retryLines(async()=>{await toLines(f);return toStep(f,'narrative').catch(async()=>f.settle())})
  assert.deepEqual(lines,[{kind:'worldline',stage:'timeline',attempt:1,delayMs:0,reason:'模型接口请求失败'}]);assert.doesNotMatch(JSON.stringify(lines),/风声|渡口/u)}finally{await f.dispose()}
})
test('AR-16: a failed save at the end of step 17 is not retried, so step 18 is never skipped',async()=>{
 const f=await linesFixture()
 // Fails, once, the save that moves the wizard from step 17 to step 18 (the step's last checkpoint).
 const c=f.controller as unknown as {save:(s?:ImportSession,...a:unknown[])=>Promise<void>},save=c.save.bind(c);let failed=false
 c.save=async(s?:ImportSession,...a:unknown[])=>{const w=(s??(f.controller as unknown as {session?:ImportSession}).session)?.wizard
  if(!failed&&w?.step==='narrative'&&w.stepState.worldline==='done'){failed=true;throw Object.assign(Error('EIO: i/o error, write'),{errno:-5,code:'EIO',syscall:'write'})}return save(s,...a)}
 try{
  await toLines(f);const v=await f.settle();assert.ok(failed,'the end-of-step save failed once')
  assert.equal(f.requests.filter(r=>isLine(r)&&r.kind==='narrative').length,0,'step 18 sent nothing')
  assert.notEqual(v.wizard!.stepState.narrative,'done','step 18 is not marked done without running')
 }finally{c.save=save;await f.dispose()}
})

test('651 account denials stop a timeline immediately and a user retry can resume without repeating stored batches',async()=>{
 for(const message of ['模型接口请求失败（HTTP 402）','Insufficient Balance','Authentication Fails','模型接口请求失败（HTTP 401）','模型接口请求失败（HTTP 403）'])
  assert.equal(lineStepRetryableForTest(Error(message)),false)
 assert.equal(lineStepRetryableForTest(Error('模型接口请求失败（HTTP 429）')),true)
 let denied=true
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{if(isTimeline(r)&&denied)throw Error('模型接口请求失败（HTTP 402）');return inner(r)}})
 try{
  await toLines(f);let v=await f.settle()
  assert.equal(v.wizard!.stepState.worldline,'failed')
  assert.match(v.wizard!.stepError??'',/402.*余额/u);assert.equal(timelines(f),1)
  const before=worldBatches(f)
  denied=false
  await f.act('wizard-redetect');v=await f.settle()
  assert.equal(v.wizard!.stepState.worldline,'done',v.wizard!.stepError)
  assert.equal(worldBatches(f),before)
 }finally{await f.dispose()}
})

test('651 skip an account failure without opening another paid wave until explicit retry',async()=>{
 let denied=true
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{if(isTimeline(r)&&denied)throw Error('模型接口请求失败（HTTP 402）');return inner(r)}})
 try{
  await toLines(f);await f.settle()
  const n=f.requests.length
  await f.act('wizard-skip',{step:'worldline'})
  const v=await f.settle()
  assert.equal(v.wizard!.step,'narrative')
  assert.equal(f.requests.length,n)
  denied=false
  await f.act('wizard-redetect')
  await f.settle()
  assert.ok(f.requests.length>n)
 }finally{await f.dispose()}
})

for(const fault of ['wrong chapter','mixed chapters','adjacent quote','existing name','skip'] as const)test('652 verification repairs only missing narrative cards and preserves siblings: '+fault,async()=>{
 const short=Array.from({length:5},(_,i)=>'第'+(i+1)+'章 合成行程'+i+'\n\n渡口有船'+i+'。'+'雨声。'.repeat(80)+'\n\n').join('')
 const f=await fixture([source(short,'正文.txt','f-body')])
 const requested:number[][]=[]
 let broken=true
 const base=f.handler()
 f.setAi(async r=>{
  if(r.phase!=='analyze'||r.kind!=='narrative')return base(r)
  const chapters=r.chapters!
  const target=r.instruction?.match(/^本批目标章：(.+)/u)
  const indices=target?(JSON.parse(target[1]) as {index:number}[]).map(c=>c.index):chapters.map((_,i)=>i).filter(i=>i!==2)
  if(target){
   requested.push(indices)
   assert.ok(Array.isArray(JSON.parse(target[1])[0].interiorUnitIds))
   assert.match(importAiPrompt(r),/interiorUnitIds.*逐字/)
   assert.match(importAiPrompt(r),/每张卡.*text.*非空.*从0开始/)
  }
  const found=target&&broken&&fault==='wrong chapter'?[0]:indices
  const artifacts=found.flatMap(i=>{
   const c=chapters[i],u=r.units.find(u=>u.start<c.end&&u.end>c.start)
   if(!u)return []
   const offset=Math.max(0,c.start-u.start)
   return [{id:'nr'+i,name:'讲述'+i,text:'保留讲述'+i,origin:'inferred' as const,kind:'narrative' as const,facts:{chapterIndex:String(i),order:'0',refs:'[]',reliability:'客观事实'},sourceUnitIds:[u.id],evidence:[{unitId:u.id,quote:u.text.slice(offset,offset+16)}]}]
  })
  if(target&&artifacts.length){
   const card=artifacts[0]
   if(broken&&fault==='mixed chapters')artifacts.push({...card,name:'邻章',id:'wrong',facts:{...card.facts,chapterIndex:'1'}})
   if(broken&&fault==='existing name')card.name='讲述0'
   if(broken&&fault==='adjacent quote'){
    const u=r.units[0];card.evidence=[{unitId:u.id,quote:u.text.slice(0,16)}]
    assert.ok(u.start<chapters[2].start)
   }
   if(broken&&fault==='skip')return {notFound:true}
   if(!broken)artifacts.push({...card,name:'另一张卡',id:'other',facts:{...card.facts,order:'1'}})
  }
  return artifacts.length?{artifacts}:{notFound:true}
 })
 try{
  await f.act('choose',{mode:'files'});await f.act('wizard-next');await f.act('set-title',{title:'合成补全'});await f.act('choose-target');await f.act('wizard-next')
  await f.act('classify',{mode:'ai',consent:true});await f.settle()
  await f.act('select',{selected:['body'],targets:['narrative'],infer:true})
  await f.act('wizard-next',{consent:true});await f.settle();await f.act('wizard-next',{consent:true})
  const before=await f.settle(),first=await f.journal()
  assert.equal(before.wizard!.step,'verify')
  assert.equal(first.chapters.length,5)
  assert.equal(first.artifacts.filter(a=>a.kind==='narrative').length,4)
  assert.ok(requested.length>0&&requested.length<=2)
  assert.ok(before.wizard!.verify!.repairable)
  assert.ok(before.wizard!.checks?.some(c=>!c.ok&&c.detail.includes('叙事')))
  if(fault==='skip'){
   await f.act('wizard-skip',{step:'verify'})
   assert.equal((await f.settle()).phase,'completed')
   return
  }
  const reviews=f.requests.filter(r=>r.phase==='review').length
  const sent=requested.length
  broken=false
  await f.act('wizard-verify-repair');const after=await f.settle(),next=await f.journal()
  assert.equal(requested.length,sent+1)
  assert.ok(requested.every(r=>r.length===1&&r[0]===2))
  assert.deepEqual(next.artifacts.filter(a=>a.kind==='narrative').map(a=>a.facts.chapterIndex).sort(),['0','1','2','2','3','4'])
  for(const a of first.artifacts)assert.deepEqual(next.artifacts.find(x=>x.id===a.id),a)
  assert.equal(after.wizard!.verify!.repairable,false)
  assert.ok(f.requests.filter(r=>r.phase==='review').length>reviews)
  await f.act('wizard-verify-repair');await f.settle()
  assert.equal(requested.length,sent+1)
 }finally{await f.dispose()}
})

test('652 missing narrative selection ignores skipped, unauthorized and heading-only chapters',async()=>{
 const f=await fixture()
 try{
  const engine=f.controller as unknown as {missingNarratives(s:ImportSession):number[]}
  const text='第一章 行船\n船已启航。\n第二章 港口\n  \n第三章 灯塔\n灯塔亮了。'
  const starts=[0,text.indexOf('第二章'),text.indexOf('第三章')]
  const s={wizardVersion:1,wizard:{stepState:{narrative:'done'}},infer:true,analysisGrant:{},selected:['body'],targets:['narrative'],
   artifacts:[{kind:'narrative',origin:'inferred',facts:{chapterIndex:'0'},evidence:[{unitId:'u',quote:'船已启航。'}]}],workingUnits:[{id:'u',start:0,end:text.length,text,kind:'body'}],
   chapters:['第一章 行船','第二章 港口','第三章 灯塔'].map((title,i)=>({title,start:starts[i],end:starts[i+1]??text.length}))} as unknown as ImportSession
  assert.deepEqual(engine.missingNarratives(s),[2])
  const displaced={...s.artifacts[0],facts:{chapterIndex:'2'}}
  s.artifacts.push(displaced)
  assert.deepEqual(engine.missingNarratives(s),[2],'a card citing only the first chapter cannot cover the third')
  displaced.evidence=[{unitId:'u',quote:'灯塔亮了。'}]
  assert.deepEqual(engine.missingNarratives(s),[])
  s.artifacts.pop()
  s.wizard!.stepState.narrative='skipped'
  assert.deepEqual(engine.missingNarratives(s),[])
  s.wizard!.stepState.narrative='done';delete s.analysisGrant
  assert.deepEqual(engine.missingNarratives(s),[])
 }finally{await f.dispose()}
})

test('713 叙事线额度拒绝优先于临时错误，恢复前只发一个未完成包，恢复后重新并发',async()=>{
 let mode:'mixed'|'denied'|'restored'='mixed',count=0,active=0,peak=0
 const held=Promise.withResolvers<void>()
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{
  if(!isLine(r)||r.kind!=='narrative')return inner(r)
  const index=++count
  active++;peak=Math.max(peak,active)
  try{
   if(mode==='mixed'){
    if(index===1){await sleep(20);throw Error('模型接口请求失败（HTTP 500）')}
    await sleep(65)
    if(index===2)throw Error('模型接口请求失败（HTTP 402）')
   }else if(mode==='denied'){
    await sleep(30);throw Error('Insufficient Balance')
   }else{
    if(index===1)await held.promise
    await sleep(40)
   }
   return await inner(r)
  }finally{active--}
 }})
 try{
  const {lines}=await retryLines(async()=>{await toLines(f);return f.settle()})
  const v=await f.view()
  assert.equal(v.wizard!.stepState.worldline,'done')
  assert.equal(v.wizard!.stepState.narrative,'failed')
  assert.match(v.wizard!.stepError!,/402|余额/u)
  assert.equal(lines.filter(l=>l.kind==='narrative').length,0)
  assert.ok(peak>1)
  const j=await f.journal(),completed=new Set(j.coverage.narrative)
  assert.ok(completed.size>0)
  const before=f.requests.length
  mode='denied';count=0
  await f.act('wizard-redetect');await f.settle()
  assert.equal(count,1)
  assert.deepEqual((await f.journal()).coverage.narrative,j.coverage.narrative)
  mode='restored';count=0;peak=0
  await f.act('wizard-redetect');await until(()=>count>0);await sleep(80)
  assert.equal(count,1)
  held.resolve()
  const after=await f.settle()
  assert.equal(after.wizard!.stepState.narrative,'done',after.wizard!.stepError)
  assert.ok(peak>1)
  assert.ok(f.requests.slice(before).filter(isLine).every(r=>r.kind==='narrative'&&r.units.every(u=>!completed.has(u.id))))
 }finally{held.resolve();await f.dispose()}
})

for(const status of [429,500])test('713 叙事线临时服务错误按原范围重试，不拆包或追加引文纠错 HTTP '+status,async()=>{
 let first:ImportAiRequest|undefined
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{
  if(!first&&isLine(r)&&r.kind==='narrative'){
   first=r
   throw Error('模型接口请求失败（HTTP '+status+'）')
  }
  return inner(r)
 }})
 try{
  await toLines(f)
  const v=await f.settle()
  assert.equal(v.wizard!.stepState.narrative,'done',v.wizard!.stepError)
  assert.ok(first&&first.units.length>1)
  const ids=new Set(first.units.map(u=>u.id))
  const repeats=f.requests.filter(r=>isLine(r)&&r.kind==='narrative'&&r.operationId!==first!.operationId&&r.units.some(u=>ids.has(u.id)))
  assert.equal(repeats.length,1,'同一包只重发一次')
  assert.deepEqual(repeats[0].units.map(u=>u.id),[...ids])
  assert.equal(repeats[0].instruction,undefined)
 }finally{await f.dispose()}
})

test('713 叙事线引文错误拆分后遇到 HTTP 429，只原样重发限流的半包，保留成功半包',async()=>{
 let original:ImportAiRequest|undefined,accepted:ImportAiRequest|undefined,limited:ImportAiRequest|undefined
 const ids=new Set<string>()
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{
  if(!isLine(r)||r.kind!=='narrative')return inner(r)
  if(!original){
   original=r
   for(const unit of r.units)ids.add(unit.id)
   throw Error('模型证据无法定位（no-match）')
  }
  if(r.units.some(u=>ids.has(u.id))){
   // Leave the larger half pending until the sibling has actually been dispatched.
   if(!limited&&r.units.length>1){
    limited=r
    await until(()=>!!accepted)
    throw Error('模型接口请求失败（HTTP 429）')
   }
   accepted??=r
  }
  return inner(r)
 }})
 try{
  await toLines(f)
  const v=await f.settle()
  assert.equal(v.wizard!.stepState.narrative,'done',v.wizard!.stepError)
  assert.ok(original&&accepted&&limited&&limited.units.length>1)
  assert.match(limited.instruction??'',/上一次引文未通过定位校验/u)
  assert.deepEqual([...accepted.units,...limited.units].map(u=>u.id).sort(),[...ids].sort())
  const related=f.requests.filter(r=>isLine(r)&&r.kind==='narrative'&&r.units.some(u=>ids.has(u.id)))
  const committed=new Set(accepted.units.map(u=>u.id))
  assert.equal(related.filter(r=>r.operationId!==original!.operationId&&r.units.some(u=>committed.has(u.id))).length,1,'成功半包没有重复请求')
  assert.equal(related.length,4,'原包、两个半包和一次限流重试')
  assert.deepEqual(related[3].units.map(u=>u.id),limited.units.map(u=>u.id))
  assert.equal(related[3].instruction,limited.instruction)
  const journal=await f.journal()
  assert.ok([...ids].every(id=>journal.coverage.narrative.includes(id)))
 }finally{await f.dispose()}
})

test('713 叙事线恢复队列再次限流时，尚未发出的纠错半包保留范围与引文提示',async()=>{
 const {WIZARD_LINE_CONCURRENCY:lanes,wizardTouchHalves}=await import('../../desktop/main/novel-import')
 const calls:ImportAiRequest[]=[]
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{
  if(!isLine(r)||r.kind!=='narrative')return inner(r)
  const i=calls.push(r)-1
  // The first 429 stops dispatch before the other in-flight originals fail
  // their quote checks. Their halves now exceed the next wave's capacity.
  if(i<lanes){
   await until(()=>calls.length>=lanes)
   if(i===0)throw Error('模型接口请求失败（HTTP 429）')
   await sleep(20)
   throw Error('模型证据无法定位（no-match）')
  }
  if(i===lanes)throw Error('模型接口请求失败（HTTP 429）')
  if(i<2*lanes)await sleep(20)
  return inner(r)
 }})
 try{
  await toLines(f)
  const v=await f.settle()
  assert.equal(v.wizard!.stepState.narrative,'done',v.wizard!.stepError)
  const ids=(units:ImportUnit[])=>units.map(u=>u.id)
  assert.deepEqual(ids(calls[lanes].units),ids(calls[0].units))
  const halves=calls.slice(1,lanes).flatMap(r=>wizardTouchHalves(r.units,r.chapters!,r.executionBudget!))
  assert.ok(halves.length>lanes,'纠错包数量必须超过一次并发上限')
  for(const half of halves){
   const matches=calls.slice(lanes).filter(r=>r.units.some(u=>u.id===half[0].id))
   assert.equal(matches.length,1,'每个纠错半包恰好送出一次')
   assert.deepEqual(ids(matches[0].units),ids(half),'尚未发出的半包不得重新组包')
   assert.match(matches[0].instruction??'',/上一次引文未通过定位校验/u,'尚未发出的半包保留纠错提示')
  }
 }finally{await f.dispose()}
})

const sameNarrativePacket=(a:ImportAiRequest,b:ImportAiRequest)=>{
 assert.deepEqual(a.units,b.units)
 assert.deepEqual(a.models,b.models)
 assert.equal(a.instruction,b.instruction)
}
test('716 叙事线过滤和限流并发，重试五次后记录缺口，校验不再发相同范围',async()=>{
 const calls:ImportAiRequest[]=[]
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{
  if(!isLine(r)||r.kind!=='narrative')return inner(r)
  const i=calls.push(r)-1
  if(!i)await until(()=>calls.length>=3)
  if(r.units.some(u=>u.id===calls[0].units[0].id))throw Error(LINE_CONTENT_FILTERED)
  if(i===1){await until(()=>calls.length>=3);throw Error('模型接口请求失败（HTTP 429）')}
  return inner(r)
 }})
 try{
  await toLines(f)
  const v=await f.settle(),j=await f.journal()
  const affected=new Set(calls[0].units.map(u=>u.id)),done=new Set(j.coverage.narrative)
  assert.equal(v.wizard!.stepState.narrative,'done',v.wizard!.stepError)
  assert.ok(v.wizard!.dropped.some(d=>d.kind==='lineGap'&&d.label==='叙事线提取'))
  const filtered=calls.filter(r=>r.units.some(u=>affected.has(u.id)))
  assert.equal(filtered.length,6)
  for(const r of filtered)sameNarrativePacket(r,calls[0])
  const throttled=new Set(calls[1].units.map(u=>u.id))
  const limited=calls.filter(r=>r.units.some(u=>throttled.has(u.id)))
  assert.equal(limited.length,2)
  sameNarrativePacket(limited[1],calls[1])
  assert.ok(j.workingUnits!.every(u=>done.has(u.id)!==affected.has(u.id)))
  for(const id of done)assert.equal(batchesWith(f,'narrative',id),throttled.has(id)?2:1)
  assert.ok(!f.requests.some(r=>r.kind==='narrative'&&outlineTargets(r)&&r.units.some(u=>affected.has(u.id))))
 }finally{await f.dispose()}
})

test('715 叙事线过滤在第五次重试恢复，界面依次显示重试进度并在完成后清除',async()=>{
 const sent:ImportAiRequest[]=[],progress:number[]=[]
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{
  if(isLine(r)&&r.kind==='narrative'&&(!sent.length||r.units.some(u=>u.id===sent[0].units[0].id))){
   if(sent.push(r)<=5)throw Error(LINE_CONTENT_FILTERED)
  }
  return inner(r)
 }})
 Object.assign(f.options,{changed:(v:Awaited<ReturnType<typeof f.view>>|null)=>{
  const w=v?.wizard
  if(w?.step==='narrative'&&w.stepState.narrative==='running'&&w.lineRetry&&progress.at(-1)!==w.lineRetry)progress.push(w.lineRetry)
 }})
 try{
  await toLines(f);const v=await f.settle()
  assert.equal(sent.length,6)
  for(const r of sent)sameNarrativePacket(r,sent[0])
  assert.deepEqual(progress,[1,2,3,4,5])
  assert.equal(v.wizard!.lineRetry,undefined)
  assert.equal(v.wizard!.stepState.narrative,'done',v.wizard!.stepError)
  const j=await f.journal()
  assert.equal(new Set(j.coverage.narrative).size,j.workingUnits!.length)
  assert.equal(j.coverage.narrative.length,j.workingUnits!.length)
 }finally{await f.dispose()}
})

test('715 叙事线服务自行中断且本次导入未暂停，自动恢复同一批次',async()=>{
 const sent:ImportAiRequest[]=[]
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{
  if(isLine(r)&&r.kind==='narrative'&&(!sent.length||r.units.some(u=>u.id===sent[0].units[0].id))){
   if(sent.push(r)===1)throw new DOMException('服务端关闭连接','AbortError')
  }
  return inner(r)
 }})
 try{
  await toLines(f);const v=await f.settle()
  assert.equal(sent.length,2)
  sameNarrativePacket(sent[1],sent[0])
  assert.equal(v.wizard!.stepState.narrative,'done',v.wizard!.stepError)
 }finally{await f.dispose()}
})

test('715 叙事线由用户暂停时的 AbortError 不触发补发或失败提示',async()=>{
 const pending=new Map<string,ReturnType<typeof Promise.withResolvers<void>>>()
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{
  if(isLine(r)&&r.kind==='narrative'){
   const hold=Promise.withResolvers<void>()
   pending.set(r.operationId,hold)
   try{await hold.promise}finally{pending.delete(r.operationId)}
  }
  return inner(r)
 }})
 f.options.cancelAi=async id=>{pending.get(id)?.reject(new DOMException('用户暂停','AbortError'))}
 try{
  await toLines(f)
  await until(()=>pending.size>=3)
  await f.act('pause')
  const v=await f.settle()
  assert.equal(v.phase,'paused')
  assert.equal(v.wizard!.step,'narrative')
  assert.equal(v.wizard!.stepError,undefined)
  assert.equal(v.wizard!.lineRetry,undefined)
  assert.equal(pending.size,0)
  const ids=f.requests.filter(r=>isLine(r)&&r.kind==='narrative').flatMap(r=>r.units.map(u=>u.id))
  assert.equal(new Set(ids).size,ids.length)
  assert.equal((await f.journal()).coverage.narrative?.length??0,0)
 }finally{for(const hold of pending.values())hold.resolve();await f.dispose()}
})

test('715 叙事线拆分后的失败单元沿用父请求次数，原请求和所有子包合计至多六次',async()=>{
 const path:ImportAiRequest[]=[]
 const f=await linesFixture(base=>{const inner=linesAi(base);return async r=>{
  if(isLine(r)&&r.kind==='narrative'&&(!path.length||r.units.some(u=>u.id===path[0].units[0].id))){
   path.push(r)
   throw Error('模型证据无法定位（no-match）')
  }
  return inner(r)
 }})
 try{
  await toLines(f);const v=await f.settle(),j=await f.journal()
  assert.equal(v.wizard!.stepState.narrative,'failed')
  assert.ok(path[0].units.length>1&&path.some(r=>r.units.length===1))
  assert.equal(path.length,6,'首次完整包的请求也必须计入失败单元总次数')
  const failed=path[0].units[0].id
  assert.ok(!j.coverage.narrative.includes(failed))
  for(const u of j.workingUnits!)assert.ok(batchesWith(f,'narrative',u.id)<=6)
  for(const u of path[0].units.slice(1))assert.ok(j.coverage.narrative.includes(u.id))
 }finally{await f.dispose()}
})
