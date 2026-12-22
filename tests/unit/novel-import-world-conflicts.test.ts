import {test} from 'node:test'
import assert from 'node:assert/strict'
import {NovelImportController} from '../../desktop/main/novel-import'
import {importAiPrompt,serializeImportAiPayload} from '../../desktop/core/novel-import-ai-payload'
import {normalizeReviewReply} from '../../desktop/service/novel-import-ai'
import type {ImportAiRequest,ImportAiResult,ImportArtifact,ImportConflict,ImportSession,ImportUnit} from '../../desktop/shared/novel-import'

const intro='## 港口\n\n当地的商人每到夜里就在码头等候，直到河岸的最后一盏灯熄灭才肯离开'
const text=intro+'。\n\n他们推测码头在东岸，尚未确认。\n\n'+'行船记录。'.repeat(410)+'\n\n渡口已开放整整二十年。'
const quote='渡口已开放整整二十年'
const units=[{id:'u',text:'商人说码头也许在东岸。'},{id:'v',text:quote+'。'}] as ImportUnit[]
const byId=new Map(units.map(u=>[u.id,u]))
function sample(map=true){
 const content=JSON.stringify({text})
 const a={id:'w',name:'渡口',kind:'world',origin:'inferred',facts:{entityType:'SETTING',settingType:map?'MAP':'SOCIETY',content},text,
  evidence:[{unitId:'u',quote:'也许在东岸'}],sourceUnitIds:['u']} as ImportArtifact
 const value=map?intro+'；但记录只说'+quote+'，并未提及地点。':text
 const c={source:{artifactId:'w',value:content,text:content},candidate:{value,text:value,...(map?{}:{artifactId:'w'})},
  type:'setting-body',kind:'world',status:'pending',field:'content',evidence:map?[{unitId:'v',quote}]:a.evidence} as ImportConflict
 const s={artifacts:[a],decisions:[],semanticState:{locks:[]}} as unknown as ImportSession
 const calls:ImportAiRequest[]=[]
 const host=Object.assign(Object.create(NovelImportController.prototype),{
  executionBudget:()=>({}),requestSnapshot:(_:unknown,r:object)=>({...r,semanticVersion:1}),requestFits:()=>true,
  ai:async(_:unknown,_epoch:number,r:ImportAiRequest)=>{calls.push(r);return reply()}
 })
 let reply:()=>ImportAiResult=()=>({conflicts:[]})
 const seen=new Set<string>()
 const check=(result?:()=>ImportAiResult)=>{if(result)reply=result;return host.worldReviewDisposition(s,0,a,c,byId,seen)}
 return {s,a,c,calls,host,check}
}
test('661 same single-field body is an echo, no model call or rewrite',async()=>{
 const {check,a,c,calls}=sample(false),original=structuredClone(a)
 assert.equal(await check(),'unchanged')
 assert.deepEqual(a,original)
 c.candidate.value=c.candidate.text=text+'。'
 assert.equal(await check(),undefined)
 assert.equal(calls.length,0)
})
test('661 preserve independent, locked, reasoned, unsupported and noncanonical disputes',async()=>{
 for(const map of [true,false])for(const change of [
  ({a})=>{a.origin='source'},({a})=>{a.facts.content=JSON.stringify({text,extra:1})},({a})=>{a.facts.content='{'},({a})=>{a.text+='附注'},
  ({c})=>{c.source.artifactId='other'},({c})=>{c.candidate.artifactId='other'},({c})=>{c.reason='存在反证'},
  ({c})=>{c.status='resolved'},({c})=>{c.evidence=[]},({c})=>{c.evidence=[{unitId:'u',quote:'西岸'}]},
  ({c})=>{c.source.value='旧字段'},({c})=>{c.candidate.text+='另有异议'},({a})=>{a.evidence=[]},
  ({s})=>{Object.assign(s.semanticState!,{locks:[{artifactId:'w',field:'text'}]})},
  ({s})=>{Object.assign(s.semanticState!,{locks:[{artifactId:'w',field:'content'}]})}
 ] as ((x:ReturnType<typeof sample>)=>void)[]){
  const x=sample(map);change(x)
  assert.equal(await x.check(),undefined)
  assert.equal(x.calls.length,0)
 }
})
test('661 verify a truncated suggestion against the full article and both sources, once',async()=>{
 const {check,s,c,calls}=sample(),before=structuredClone(s)
 assert.equal(await check(),'unconfirmed')
 assert.equal(await check(),undefined)
 assert.equal(calls.length,1)
 const [request]=calls
 assert.deepEqual(request.artifacts,before.artifacts)
 assert.deepEqual(request.units,units)
 assert.ok(request.instruction?.includes(JSON.stringify(c.candidate.value)))
 assert.equal(request.executionLane,'wizard-review-v1')
 const wire=JSON.parse(serializeImportAiPayload(request))
 assert.equal(wire.artifacts[0].text,text)
 assert.equal(wire.artifacts[0].facts.content,JSON.stringify({text}))
 assert.match(importAiPrompt(request),/推测与已确认事实/u)
 assert.doesNotMatch(importAiPrompt(request),/无法从本段判断的，不算矛盾/u)
 assert.match(importAiPrompt(request),/无法核实.*保留争议/u)
 assert.doesNotMatch(importAiPrompt({...request,artifacts:[],instruction:''}),/推测与已确认事实/u)
 assert.equal(normalizeReviewReply(request,'{"conflicts":[],"error":"incomplete"}',s=>JSON.parse(s)),undefined)
 assert.deepEqual(s,before)
})
test('661 incomplete verification, conflicts and local errors cannot dismiss a dispute',async()=>{
 const real=sample().c
 for(const result of [{},{conflicts:[real]},{conflicts:[],reviewRepairs:{droppedConflicts:1}},{conflicts:[],missingTargets:[{}]}]){
  assert.equal(await sample().check(()=>result as ImportAiResult),undefined)
 }
 const limited=sample()
 limited.host.requestFits=()=>false
 assert.equal(await limited.check(),undefined)
 assert.equal(limited.calls.length,0)
 assert.equal(await sample().check(()=>{throw Error('offline')}),undefined)
 for(const name of ['AbortError','ModelAuthorizationError']){
  await assert.rejects(sample().check(()=>{throw Object.assign(Error(name),{name})}),{name})
 }
})

test('661 a new claim or an unrelated citation cannot trigger an empty-result dismissal',async()=>{
 for(const suffix of ['；港口未来将开放。','；记录只说另一条运河开放，未提及地点。']){
  const {c,check,calls}=sample()
  c.candidate.text=c.candidate.value=intro+suffix
  assert.equal(await check(),undefined)
  assert.equal(calls.length,0)
 }
})

test('661 review exposes a mirror once and updates both bodies only after a clean independent check',async()=>{
 for(const block of ['','text','content','peer','other-id','short-budget','late','challenge','stale']){
  const {a,s,c,host}=sample()
  const old='渡口位于西岸。',revised='渡口也许在东岸。'
  a.text=old;a.facts.content=JSON.stringify({text:old});a.facts.worldId='parent'
  const parent={...a,id:'parent',name:'合成大陆',text:'大陆',facts:{entityType:'WORLD'}}
  c.id='issue';c.field='text';c.source={artifactId:a.id,value:old,text:old};c.candidate={value:revised,text:revised};c.evidence=a.evidence
  const u={...units[0],start:0,end:units[0].text.length,fileId:'f',kind:'body'}
  Object.assign(s,{artifacts:[parent,a],files:[],targets:['world'],selected:['body'],chapters:[],units:[u],workingUnits:[u],workingProse:u.text,workingRevision:0,conflicts:[c]})
  const lock=(field:string)=>s.semanticState!.locks.push({artifactId:a.id,field,value:old})
  if(block==='text'||block==='content')lock(block)
  if(block==='other-id')c.candidate.artifactId=parent.id
  if(block==='short-budget')host.requestFits=()=>false
  if(block==='peer')s.conflicts.push({...c,field:'content',id:'other'})
  const w={deferredConflicts:['issue']}
  host.wizard=()=>w
  host.checkpoint=async(_:unknown,_epoch:number,mutate:()=>void)=>mutate()
  let called=0
  host.ai=async(_:unknown,_epoch:number,r:ImportAiRequest)=>{
   called++
   assert.equal(r.artifacts[0].text,revised)
   assert.equal(JSON.parse(r.artifacts[0].facts.content).text,revised)
   if(block==='late')lock('content')
   if(block==='stale')a.text='已更新'
   return {conflicts:block==='challenge'?[{...c,field:'content'}]:[]}
  }
  const fragment=host.reviewMaterials(s,[u])
  assert.equal(fragment.artifacts[1].facts.content,undefined)
  assert.ok(fragment.projection[1].fullFactKeys.includes('content'))
  assert.equal(fragment.artifacts[1].text,old)
  await host.repairConflicts(s,0,false)
  assert.equal(c.status,block?'pending':'resolved',block)
  assert.equal(s.artifacts[1].text,block==='stale'?'已更新':block?old:revised,block)
  assert.equal(JSON.parse(s.artifacts[1].facts.content).text,block?old:revised,block)
  assert.equal(called>0,!['text','content','peer','other-id','short-budget'].includes(block),block)
 }
})

import {worldReviewPlan} from '../../desktop/main/novel-import-world-review'
import {generateImportAiJson} from '../../desktop/service/novel-import-ai'
import type {ResolvedModel} from '../../src/lib/ai/provider'
import {model} from '../helpers/novel-import-wizard-fixture'

function dispute(type='MAP'){
 const {a,c,s,host}=sample()
 const lines=['渡口登记的通行证编号是4-1234，三天有效。','旅人出示的渡口通行证编号是4-1243，期限三天。']
 const units=lines.map((text,i)=>({id:String(i),text,fileId:'f',kind:'body',start:i?lines[0].length:0,end:i?lines.join('').length:text.length} as ImportUnit))
 const faction=(description:string)=>JSON.stringify({factions:[{name:a.name,description,relations:'由商会经营'}]})
 const native=type==='FACTION'
 a.text='## 渡口\n\n通行证编号是4-1234，三天有效。'
 a.facts={entityType:'SETTING',settingType:type,worldId:'parent',content:native?faction('客人停留三天'):JSON.stringify({text:a.text})}
 a.sourceUnitIds=['0','1'];a.evidence=lines.map((quote,i)=>({unitId:String(i),quote}))
 const proposal=native?faction('客人可停留三日'):type==='WORLD_HISTORY'?a.text:a.text.replace('4-1234','4-1243').replace('\n','')
 Object.assign(c,{id:'issue',hash:'hash',entity:a.name,source:{artifactId:a.id,text:a.facts.content,value:a.facts.content},candidate:{value:proposal,text:proposal},evidence:[a.evidence[1]]})
 const parent={...a,id:'parent',name:'合成大陆',text:'大陆',facts:{entityType:'WORLD'}}
 Object.assign(s,{artifacts:[parent,a],files:[],targets:['world'],selected:['body'],chapters:[],units,workingUnits:units,workingProse:lines.join(''),workingRevision:0,conflicts:[c],epoch:1})
 const w={deferredConflicts:['issue']}
 host.wizard=()=>w
 host.checkpoint=async(_:unknown,_epoch:number,mutate:()=>void)=>mutate()
 const plan=()=>worldReviewPlan(a,c,a,new Map(units.map(u=>[u.id,u])))
 const run=async(fn?:(r:ImportAiRequest)=>ImportAiResult)=>{
  const p=plan()
  assert.ok(p)
  const calls:ImportAiRequest[]=[]
  host.ai=async(_:unknown,_epoch:number,r:ImportAiRequest)=>{calls.push(r);return fn?fn(r):{conflicts:[]}}
  await host.repairConflicts(s,1,false,[p])
  return calls
 }
 return {host,a,c,s,run,plan,units,w}
}
test('662 full-context faction review preserves original, history echo requires no AI, map retains both variants',async()=>{
 for(const type of ['FACTION','WORLD_HISTORY','MAP']){
  const {a,c,s,run,units,w}=dispute(type),before=structuredClone(a)
  const calls=await run()
  assert.equal(c.status,'resolved',type)
  assert.equal(w.deferredConflicts.length,0)
  assert.equal(calls.length,type==='WORLD_HISTORY'?0:1)
  if(calls.length){assert.deepEqual(calls[0].units,units);assert.equal(calls[0].artifacts.length,1);assert.match(calls[0].instruction!,/^\[world-context-v1\]/)}
  const saved=s.artifacts[1]
  if(type!=='MAP')assert.deepEqual(saved,before)
  else{
   assert.ok(saved.text.startsWith(before.text+'\n\n'))
   assert.match(saved.text,/4-1234.*4-1243/u)
   assert.equal(JSON.parse(saved.facts.content).text,saved.text)
   assert.ok(saved.evidence.some(e=>e.quote.includes('4-1234'))&&saved.evidence.some(e=>e.quote.includes('4-1243')))
  }
 }
})
test('662 preserve independent, stale, ambiguous, differently named and unsupported suggestions',()=>{
 for(const type of ['MAP','WORLD_HISTORY','FACTION']){
  for(const change of ['source','peer','candidate','evidence','id','origin']){
   const {plan,a,c}=dispute(type)
   if(change==='source')c.source.text=c.source.value='old'
   if(change==='peer')c.candidate.artifactId='other'
   if(change==='candidate')c.candidate.text='other'
   if(change==='evidence')c.evidence=[{unitId:'1',quote:'不在原文'}]
   if(change==='id')c.source.artifactId='wrong'
   if(change==='origin')a.origin='confirmed'
   assert.equal(plan(),undefined,change)
  }
 }
 for(const change of ['other','longer','fence','duplicate','different','extra']){
  const {plan,a,c,units}=dispute()
  if(change==='other')units[0].text=units[0].text.replace('通行证编号','另一仓库')
  if(change==='longer')units[0].text=units[0].text.replace('1234','12345')
  a.evidence[0].quote=units[0].text
  if(change==='fence'||change==='duplicate'){
   const tail=change==='fence'?'\n```mermaid':'\n4-1243'
   a.text+=tail;c.candidate.text=c.candidate.value+=tail
   c.source.value=c.source.text=a.facts.content=JSON.stringify({text:a.text})
  }
  if(change==='different')c.candidate.value=c.candidate.text=c.candidate.text.replace('4-','5-')
  if(change==='extra')c.candidate.value=c.candidate.text=c.candidate.text+'另有说明'
  assert.equal(plan(),undefined,change)
 }
 const p=dispute('FACTION')
 p.c.candidate.text=p.c.candidate.value=p.c.candidate.value.replace('渡口','仓库')
 assert.equal(p.plan(),undefined)
})
test('662 do not dismiss or edit with competing objections, locks, late results or an uncertain review',async()=>{
 for(const type of ['FACTION','MAP'])for(const cause of ['lock','competing','late','changed','late-source','missing','dispute','repairs','timeout']){
  const {s,c,a,run,units}=dispute(type)
  const lock=()=>s.semanticState!.locks.push({artifactId:a.id,field:'text',value:a.text})
  if(cause==='lock')lock()
  if(cause==='competing')s.conflicts.push({...c,id:'second',field:'text'})
  const calls=await run(()=>{
   if(cause==='late')lock()
   if(cause==='changed')c.candidate.value='changed'
   if(cause==='late-source')units[0].text='changed'
   if(cause==='missing')return {}
   if(cause==='dispute')return {conflicts:[c]}
   if(cause==='repairs')return {conflicts:[],reviewRepairs:{droppedConflicts:1}}
   if(cause==='timeout')throw Error('timeout')
   return {conflicts:[]}
  })
  assert.equal(c.status,'pending',cause)
  assert.equal(calls.length,['lock','competing'].includes(cause)?0:1)
 }
})
test('662 scoped review requires one complete undamaged response before it can clear an objection',async()=>{
 const input=(await dispute('FACTION').run())[0]
 const generate=(text:string,finishReason='stop')=>generateImportAiJson({...input,models:{review:model,text:model}},{userId:'synthetic',resolvedModel:{} as ResolvedModel},new AbortController().signal,'合成核查',{generateText:async()=>({text,finishReason:finishReason as 'stop',cost:0,promptTokens:0,completionTokens:0})})
 for(const raw of ['{"conflicts":[1],"conflicts":[]}','答复 {"conflicts":[]}', '{"conflicts":[]} ignored','{"conflicts":[],"missingTargets":[]}','```json\n{"conflicts":[]}\n```'])await assert.rejects(generate(raw))
 await assert.rejects(generate('{"conflicts":[]}','length'))
 assert.deepEqual(await generate(' { "conflicts": [] } '),{conflicts:[]})
})
test('662 only complete source identifiers and properly paired fences qualify',()=>{
 for(const suffix of ['\n```mermaid\n~~~','\n````mermaid\n```','']){
  const {plan,a,c,units}=dispute()
  if(suffix){
   a.text+=suffix;c.candidate.text=c.candidate.value+=suffix
   c.source.value=c.source.text=a.facts.content=JSON.stringify({text:a.text})
  }else{
   units[1].text=units[1].text.replace('1243','12435')
   c.evidence=[{unitId:'1',quote:units[1].text.split('5')[0]}]
   a.evidence[1].quote=units[1].text
  }
  assert.equal(plan(),undefined)
 }
})
test('662 a map text proposal cannot fall back to one-sided replacement after a failed contextual review',async()=>{
 for(const challenge of [false,true]){
  const {host,a,c,s,run}=dispute()
  c.field='text';c.source.text=c.source.value=a.text
  assert.equal(host.autoRepairable(s,c),undefined)
  const calls=await run(()=>({conflicts:challenge?[c]:[]}))
  assert.equal(calls.length,1)
  assert.equal(c.status,challenge?'pending':'resolved')
  if(challenge)assert.equal(s.artifacts[1].text,a.text)
  else assert.match(s.artifacts[1].text,/4-1234.*4-1243/)
 }
})
test('662 request only raw JSON for an exact verdict, preserve normal prompts',async()=>{
 const input=(await dispute('FACTION').run())[0]
 for(const scoped of [true,false]){
  let prompt=''
  await generateImportAiJson({...input,instruction:scoped?input.instruction:'合成核对',models:{review:model,text:model}},{userId:'synthetic',resolvedModel:{} as ResolvedModel},new AbortController().signal,'合成核查',{generateText:async opts=>{
   prompt=String('prompt' in opts?opts.prompt:'')
   return {text:'{"conflicts":[]}',finishReason:'stop',cost:0,promptTokens:0,completionTokens:0}
  }})
  assert.equal(prompt.includes('```json'),!scoped)
 }
})
test('662 a faction review includes every directly named unit, bounded, and never borrows it as a stored quote',async()=>{
 const {s,a,run,units}=dispute('FACTION')
 const before=structuredClone(a)
 units.push({...units[0],id:'2',text:'渡口曾由城南商会经营。'},{...units[1],id:'3',text:'无关材料。'})
 const calls=await run()
 assert.deepEqual(calls[0].units.map(u=>u.id),['0','1','2'])
 assert.deepEqual(s.artifacts[1],before)
 const limited=dispute('FACTION')
 for(let i=0;i<25;i++)limited.units.push({...limited.units[0],id:String(i+2)})
 assert.equal(limited.plan(),undefined)
})
test('662 faction review judges the native profile against the book without mistaking the proposed rewrite for a fact',async()=>{
 const {c,run}=dispute('FACTION')
 const [r]=await run()
 assert.ok(!r.instruction?.includes('客人可停留三日'))
 assert.ok(r.artifacts[0].facts.content.includes('客人停留三天'))
 assert.match(importAiPrompt(r),/独立核对.*势力/)
})
test('662 independent review of a short geographical edit and an unstructured single concept never rewrites either field',async()=>{
 for(const type of ['GEOGRAPHY','CONCEPT']){
  const x=dispute(type)
  const {a,c,units}=x
  const geo=type==='GEOGRAPHY'
  units.push({...units[0],id:'2',text:'记录另有收渡费的说法。'})
  if(geo){
   a.text+='\n\n'+('商户在北岸经营。'.repeat(32))
   a.facts.content=JSON.stringify({text:a.text})
   c.field='text'
  }else{
   a.facts.content=JSON.stringify({concepts:[{term:a.name,explanation:'通行证的起点。'.repeat(24)}]})
   c.evidence=[{unitId:'2',quote:units[2].text}]
  }
  c.source.text=c.source.value=geo?a.text:a.facts.content
  c.candidate.text=c.candidate.value=geo?'南岸':'渡口的新释义'
  c.reason=geo?'南岸的说法没有提及北岸':'通行费记载不符'
  const original=structuredClone(a)
  const calls=await x.run()
  assert.equal(calls.length,1)
  assert.ok(calls[0].instruction!.includes(c.reason))
  assert.ok(!calls[0].instruction!.includes('新释义'))
  assert.equal(calls[0].units.length,geo?2:3)
  assert.equal(c.status,'resolved')
  assert.deepEqual(x.s.artifacts[1],original)
  c.status='pending'
  if(geo)c.source.text=c.source.value='未校验'
  else{
   a.facts.content=JSON.stringify({concepts:[{term:a.name,explanation:'一'},{term:'其他',explanation:'二'}]})
   c.source.text=c.source.value=a.facts.content
  }
  assert.equal(x.plan(),undefined)
 }
})
test('662 a rejected short geography challenge cannot request a second, writable edit',async()=>{
 const {a,c,run,host,s}=dispute('GEOGRAPHY')
 a.text+='\n\n'+'北岸的商户在此经营。'.repeat(26)
 a.facts.content=JSON.stringify({text:a.text})
 c.field='text';c.source.text=c.source.value=a.text
 c.candidate.text=c.candidate.value='南岸'
 c.reason='材料未提到南岸'
 assert.equal(host.autoRepairable(s,c),undefined)
 assert.equal((await run(()=>({conflicts:[c]}))).length,1)
 assert.equal(c.status,'pending')
})
test('662 explicit objections to an echoed projection require complete context even on identical text',async()=>{
 const {a,c,s,run,units,plan}=dispute('WORLD_HISTORY')
 c.reason='现有资料所述时间与引文不一致'
 c.field='text';c.source.text=c.source.value=a.text
 for(let i=2;i<64;i++)units.push({...units[0],id:String(i)})
 const calls=await run(()=>({conflicts:[c]}))
 assert.equal(calls.length,1);assert.equal(calls[0].units.length,64)
 assert.ok(calls[0].instruction!.includes(c.reason))
 assert.equal(c.status,'pending')
 units.push({...units[0],id:'64'})
 assert.equal(plan(),undefined)
 assert.equal(s.decisions.length,0)
})
test('662 only bind a literal projection and retain the entire article for a partial challenge',()=>{
 const {a,c,units}=dispute('SOCIETY')
 a.text+='篇'.repeat(2000);a.facts.content=JSON.stringify({text:a.text})
 const fragment={...a,text:a.text.slice(0,2000)}
 c.field='text';c.reason='地理归属矛盾'
 c.source.value=c.source.text=c.candidate.text=c.candidate.value=fragment.text
 const plan=()=>worldReviewPlan(a,c,fragment,new Map(units.map(u=>[u.id,u])))
 assert.equal(plan()?.proposed.text,a.text)
 c.source.value=c.source.text=fragment.text.slice(0,-2)
 assert.equal(plan(),undefined)
 c.source.value=c.source.text=fragment.text+='非原文'
 assert.equal(plan(),undefined)
})
test('662 world-only chapter contract asks for real opposing claims and keeps other lanes intact',()=>{
 const {host,s,units}=dispute()
 const request:ImportAiRequest={...host.reviewRequest(s,units,{}),selectedTargets:['world']}
 assert.match(importAiPrompt(request),/<world-packet-review>/)
 assert.match(importAiPrompt(request),/必须报告/)
 for(const patch of [{selectedTargets:['world','character'] as ImportAiRequest['selectedTargets']},{instruction:'[world-context-v1]{}'},{instruction:'[field-correction-v1]{}'},{reviewProjection:undefined}])
  assert.doesNotMatch(importAiPrompt({...request,...patch}),/<world-packet-review>/)
})
test('662 packet prefilter cannot discard a reasoned same-value objection',async()=>{
 const {reviewMismatch}=await import('../../desktop/core/novel-import-conflict-choices')
 for(const field of ['text','content']){
  const {a,c,units}=dispute('WORLD_HISTORY')
  c.field=field
  c.source.text=c.source.value=c.candidate.text=c.candidate.value=field==='text'?a.text:a.facts.content
  c.reason='实际成立时间与原文冲突'
  assert.equal(reviewMismatch(a,c,[],new Map(units.map(u=>[u.id,u]))),undefined)
 }
})
test('662 a longer faction name must remain identical, with only a relationship challenged',()=>{
 const {a,c,plan}=dispute('FACTION')
 const value=(name:string,description:string,relations:string)=>JSON.stringify({factions:[{name,description,relations}]})
 a.facts.content=c.source.value=c.source.text=value('渡口管理处','管理','北岸')
 c.reason='管理处的地区归属有疑问'
 c.candidate.value=c.candidate.text=value('渡口管理处','管理','东岸')
 assert.equal(plan()?.action,'faction')
 for(const bad of [value('渡口公司','管理','东岸'),value('渡口管理处','出资','东岸')]){
  c.candidate.value=c.candidate.text=bad
  assert.equal(plan(),undefined)
 }
})

test('662 only an explicitly scoped omission may take the visible, unique world projection',()=>{
 const {host,s,units,a,c}=dispute('SOCIETY')
 const request:ImportAiRequest={...host.reviewRequest(s,units,{}),selectedTargets:['world']}
 const result=(source:object,field?:string,req=request)=>{
  const conflict={...c,source,field,reason:'期限相互矛盾'}
  return JSON.parse(normalizeReviewReply(req,JSON.stringify({conflicts:[conflict]}),t=>JSON.parse(t))!.text).conflicts[0]?.source.value
 }
 const id={artifactId:a.id}
 assert.equal(result(id,'text'),a.text)
 for(const v of ['',1,undefined,'过期'])assert.notEqual(result({...id,value:v??null},'text'),a.text)
 assert.notEqual(result(id),a.text)
 assert.notEqual(result(id,'content'),a.facts.content)
 assert.notEqual(result(id,'text',{...request,selectedTargets:['character','world']}),a.text)
 assert.notEqual(result(id,'text',{...request,reviewProjection:undefined}),a.text)
})
test('662 a localized world packet challenge cannot clear with unsafe input and never becomes a write',()=>{
 const {a,c,units}=dispute('CULTURE')
 c.field='text';c.source.value=c.source.text=a.text
 c.candidate.value=c.candidate.text='提及但并未采纳的习惯'
 c.reason='习惯的归属有分歧'
 const plan=(packet:boolean)=>worldReviewPlan(a,c,a,new Map(units.map(u=>[u.id,u])),packet)
 assert.equal(plan(false),undefined)
 assert.equal(plan(true)?.action,'context')
 assert.deepEqual(plan(true)?.proposed,a)
 for(const source of ['','不匹配']){
  c.source.value=c.source.text=source
  assert.equal(plan(true),undefined)
 }
})
test('662 world-only objections cannot use a writable fallback after independent verification fails',async()=>{
 const {a,c,s,units,host}=dispute('CULTURE')
 c.field='text';c.source.value=c.source.text=a.text
 c.candidate.value=c.candidate.text='其他内容'
 c.reason='习惯归属有分歧'
 const plan=worldReviewPlan(a,c,a,new Map(units.map(u=>[u.id,u])),true)
 assert.ok(plan)
 const before=structuredClone(a)
 let n=0
 host.ai=async()=>{n++;return {conflicts:[c]}}
 await host.repairConflicts(s,1,false,[plan])
 assert.equal(n,1)
 assert.equal(c.status,'pending')
 assert.deepEqual(s.artifacts[1],before)
})

import {worldPacketIssue} from '../../desktop/main/novel-import-world-review'
import {REVIEW_WORLD_ISSUE} from '../../desktop/core/novel-import-ai-payload'
function issue(type='GEOGRAPHY'){
 const d=dispute(type),{a,c,units,s,host}=d
 a.text='## 渡口\n\n北岸通行证有效期是三天。所有旅人需要提前登记，原有说明及表格应当保留。'
 if(type!=='FACTION')a.facts.content=JSON.stringify({text:a.text})
 c.field=type==='FACTION'?'content':'text'
 c.source.value=c.source.text=c.field==='content'?a.facts.content:a.text
 c.candidate={value:a.text,text:a.text,artifactId:a.id}
 c.evidence=[a.evidence[0]]
 const plan=(fragment=a)=>worldPacketIssue(a,c,fragment,new Map(units.map(u=>[u.id,u])))
 const calls:ImportAiRequest[]=[]
 const run=async(fn?:(n:number)=>ImportAiResult)=>{
  const p=plan();assert.ok(p)
  host.ai=async(_:unknown,_epoch:number,r:ImportAiRequest)=>{calls.push(r);return fn?fn(calls.length):{conflicts:[]}}
  await host.repairConflicts(s,1,false,[p])
  return calls
 }
 return {...d,plan,run}
}
test('663 equal full articles and one final LF need no write or inference, partial and reasoned challenges do',async()=>{
 for(const end of ['','\n']){
  const {a,c,plan,run,s}=issue()
  a.text+=end;a.facts.content=JSON.stringify({text:a.text})
  c.source.text=c.source.value=a.text
  assert.equal(plan()?.action,'exact')
  const original=structuredClone(a)
  assert.equal((await run()).length,0)
  assert.equal(c.status,'resolved')
  assert.deepEqual(s.artifacts[1],original)
 }
 for(const mode of ['reason','partial','peer','source','citation','confirmed','blank']){
  const {a,c,plan}=issue()
  if(mode==='reason')c.reason='日期不一致'
  if(mode==='partial')c.candidate.text=c.candidate.value=a.text.slice(0,-2)
  if(mode==='peer')c.candidate.artifactId='foreign'
  if(mode==='source')c.source.value='曾经的原值'
  if(mode==='citation')c.evidence=[{unitId:'0',quote:'未曾出现'}]
  if(mode==='confirmed')a.origin='confirmed'
  if(mode==='blank')c.candidate.text=c.candidate.value=''
  assert.equal(plan()?.action,['reason','partial'].includes(mode)?'inspect':undefined,mode)
 }
})
test('663 check disputed native data without accepting snippets, conflicting values or excerpts as replacements',async()=>{
 for(const type of ['FACTION','GEOGRAPHY','POWER_SYSTEM']){
  const {a,c,run,s,units}=issue(type)
  c.candidate={text:a.text,value:type==='FACTION'?'请重新核对':a.text.slice(0,7)}
  const saved=structuredClone(a)
  const [r]=await run()
  assert.ok(r.instruction!.startsWith(REVIEW_WORLD_ISSUE))
  assert.deepEqual(r.units,units)
  assert.deepEqual(r.artifacts,[saved])
  assert.deepEqual(s.artifacts[1],saved)
  assert.equal(c.status,'resolved')
 }
})
test('663 a scoped literal correction must be validated again and commit both mirrors atomically',async()=>{
 for(const mode of ['ok','rebuttal','timeout','lock','stale','competition','changed','evidence','absent','markup','cancel','late','extra']){
  const {a,c,s,run,units}=issue('WORLD_HISTORY')
  c.reason='北岸通行证的名称存在矛盾'
  const original=a.text
  const patch={...c,source:{...c.source,value:'北岸',text:'北岸'},candidate:{text:'渡口',value:'渡口'},evidence:[a.evidence[0]]}
  if(mode==='evidence')patch.evidence=[{unitId:'1',quote:'不存在的渡口'}]
  if(mode==='absent')patch.source.value=patch.source.text='别处'
  if(mode==='markup')patch.source.value=patch.source.text='##'
  if(mode==='competition')s.conflicts.push({...c,id:'second',hash:'other'})
  const calls=await run(n=>{
   if(mode==='timeout')throw Error('timeout')
   if(n===1)return mode==='extra'?{conflicts:[],reviewRepairs:{droppedConflicts:1}}:{conflicts:[patch]}
   if(mode==='lock')s.semanticState!.locks.push({artifactId:a.id,field:'facts.content',value:a.facts.content})
   if(mode==='stale')c.reason='另一异议'
   if(mode==='changed')units[0].text='来源改变'
   if(mode==='cancel')s.epoch++
   if(mode==='late')a.text='作者新内容'
   return {conflicts:mode==='rebuttal'?[c]:[]}
  })
  assert.equal(c.status,mode==='ok'?'resolved':'pending',mode)
  const expected=mode==='ok'?original.replace('北岸','渡口'):original
  assert.equal(s.artifacts[1].text,mode==='late'?'作者新内容':expected,mode)
  assert.equal(JSON.parse(s.artifacts[1].facts.content).text,expected,mode)
  if(mode==='ok')assert.equal(calls.length,2)
 }
})
test('663 duplicate keys, partial or extra verdicts must not be treated as a clean result',async()=>{
 const {c,run}=issue()
 c.reason='日期有误'
 const input=(await run())[0]
 const generate=(text:string,finishReason='stop')=>generateImportAiJson({...input,models:{review:model,text:model}},{userId:'synthetic',resolvedModel:{} as ResolvedModel},new AbortController().signal,'合成核查',{generateText:async()=>({text,finishReason:finishReason as 'stop',cost:0,promptTokens:0,completionTokens:0})})
 const edit={before:'北岸',after:'渡口',unitId:'0',quote:input.units[0].text,reason:'名称有误'}
 for(const raw of ['{"conflicts":[{}],"conflicts":[]}','说明 {"conflicts":[]}', '{"conflicts":[],"ok":true}', '{"conflicts":[1]}',JSON.stringify({conflicts:[{...edit,extra:true}]})])await assert.rejects(generate(raw))
 await assert.rejects(generate('{"conflicts":[]}','length'))
 assert.deepEqual(await generate('{"conflicts":[]}'),{conflicts:[]})
 assert.equal((await generate(JSON.stringify({conflicts:[edit]}))).conflicts?.[0].candidate.value,'渡口')
})
test('663 a stored unresolved world issue never falls back to generic editing after resuming',async()=>{
 const {host,s,a,c,units,plan}=issue('POWER_SYSTEM')
 s.wizardVersion=1
 a.facts.temporalScope='建国1200年后'
 c.field='temporalScope'
 c.source.value=c.source.text=c.candidate.text=c.candidate.value=a.facts.temporalScope
 c.reason='建国时间有误'
 assert.equal(plan()?.action,'inspect')
 c.candidate.text=c.candidate.value='建国1201年后'
 delete c.reason
 assert.equal(host.autoRepairable(s,c),undefined)
 c.source.value='旧值'
 assert.equal(plan(),undefined)
 c.source.value=c.source.text
 s.coverage={review:units.map(u=>u.id)}
 host.ai=async()=>{throw Error('not expected')}
 await host.repairConflicts(s,1,false,[])
 assert.equal(c.status,'pending')
})
import {issueCorrection} from '../../desktop/main/novel-import-world-review'
test('663 atomic name repair keeps one literal label in sync, never edits a diagram command or unrelated date',()=>{
 const {a,c,plan}=issue('WORLD_HISTORY')
 c.reason='北岸的名称有误'
 const change={...c,source:{...c.source,text:'北岸',value:'北岸'},candidate:{text:'渡口',value:'渡口'}}
 const check=(t:string)=>{
  a.text=t
  a.facts.content=JSON.stringify({text:t})
  c.source.value=c.source.text=t
  return issueCorrection(plan()!,change)
 }
 const t='### 位置\n原有**北岸**、码头。\n\n```mermaid\nflowchart LR\n  A --> B["北岸 / 西街"]\n```'
 assert.equal(check(t)?.text,t.replaceAll('北岸','渡口'))
 assert.equal(check(t.replace('["北岸 / 西街"]','["文字"]\n  北岸 --> A')),undefined)
 assert.equal(check('前文很长。\n````\n```\n北岸\n````'),undefined)
 c.reason='日期不明'
 assert.equal(check('早年已经在北岸地区营运。'),undefined)
 c.reason='北岸有误'
 c.evidence=[{unitId:'0',quote:'三天有效'}]
 assert.equal(check('早年已经在北岸地区营运。'),undefined)
})

import {issueTimeProposal,issueSources} from '../../desktop/main/novel-import-world-review'
test('663 correct an accidental calendar anchor only with an unambiguous source-relative date and separate confirmation',async()=>{
 for(const mode of ['ok','dispute','alternative','unsupported','unrelated','partial','truncated','offset']){
  const {a,c,units,s,plan,run}=issue('POWER_SYSTEM')
  const old='第三纪0888年前后，商人建立渡口'
  const claim='当地人说，渡口是一百多年前商人建立的。'
  const date='另一次搬迁发生在第三纪0888年。'
  a.text='原有渡口一百多年前商人建立。'
  if(mode==='alternative')a.text+='另一本书说三百多年前。'
  a.facts.content=JSON.stringify({text:a.text})
  a.facts.temporalScope=old
  a.evidence=c.evidence=[{unitId:'0',quote:claim},{unitId:'1',quote:date}]
  units[0].text=mode==='unrelated'?claim.replace('渡口','地铁'):claim
  if(mode==='unrelated')c.evidence[0].quote=units[0].text
  units[1].text=date
  c.field='temporalScope'
  c.source.text=c.source.value=old
  c.reason='第三纪0888年前后有误，实际为一百多年前。'
  if(mode==='truncated')c.reason=c.reason.replace('一百','十一百')
  if(mode==='offset'){
   c.evidence[0].quote='百多年前商人建立的。'
   units[0].text+='百多年前另有渡船。'
   a.text=a.text.replace('一百','百')
   c.reason=c.reason.replace('一百','百')
  }
  if(mode==='unsupported')c.reason='日期不清'
  if(mode==='partial')c.reason='第三纪08880年前后有误，原文一百多年前。'
  const v=issueTimeProposal(plan()!)
  if(!['ok','dispute'].includes(mode)){assert.equal(v,undefined,mode);continue}
  assert.equal(v?.facts.temporalScope,'一百多年前，商人建立渡口')
  const calls=await run(()=>({conflicts:mode==='dispute'?[c]:[]}))
  assert.equal(calls.length,1)
  assert.equal(calls[0].artifacts[0].facts.temporalScope,v!.facts.temporalScope)
  assert.equal(s.artifacts[1].facts.temporalScope,mode==='ok'?v!.facts.temporalScope:old)
  assert.equal(c.status,mode==='ok'?'resolved':'pending')
 }
})
test('663 retain required source units and favor the named locations in the actual disputed excerpt',()=>{
 const {a,c,units}=issue()
 c.candidate.text=c.candidate.value='渡口和**长街**。'
 a.text+=c.candidate.value
 const list=[...units,...Array.from({length:90},(_,i)=>({...units[0],id:'more'+i,text:i===89?'长街通往渡口':'渡口商人'}))]
 const found=issueSources(a,c,list)
 assert.equal(found.length,32)
 for(const x of [units[0],units[1],list.at(-1)!])assert.ok(found.includes(x))
})
test('663 omitted native mirror can trigger only a read-only check of a complete, visible text',async()=>{
 const {a,c,plan,units,s,host}=issue('MAP')
 c.field='content'
 c.reason='北岸存在异议'
 c.source.value=c.source.text=a.text
 const fragment=structuredClone(a)
 delete fragment.facts.content
 const p=plan(fragment)
 assert.equal(p?.action,'inspect')
 assert.equal(plan({...fragment,text:fragment.text.slice(0,-1)}),undefined)
 c.source.text=c.source.value='过期'
 assert.equal(plan(fragment),undefined)
 c.source.text=c.source.value=a.text
 assert.equal(plan(fragment)?.action,'inspect')
 c.source.text=c.source.value=a.facts.content
 Object.assign(c,p!.conflict)
 const original=structuredClone(a)
 host.ai=async()=>({conflicts:[{...c,source:{...c.source,value:'北岸',text:'北岸'},candidate:{text:'渡口',value:'渡口'},evidence:[{unitId:units[0].id,quote:units[0].text}]}]})
 await host.repairConflicts(s,1,false,[p])
 assert.equal(c.status,'pending')
 assert.deepEqual(s.artifacts[1],original)
})
test('663 a name in two distinct categories can only be reviewed by original id, owner and type',async()=>{
 for(const mode of ['distinct','same','foreign','changed']){
  const {a,c,s,run}=issue('CULTURE')
  c.reason='历史沿革有误'
  const peer=structuredClone(a);peer.id='peer'
  if(mode!=='same')peer.facts.settingType='SOCIETY'
  if(mode==='foreign')peer.facts.worldId='another'
  s.artifacts.push(peer)
  const original=structuredClone(a)
  const calls=await run(()=>{if(mode==='changed')a.facts.settingType='SOCIETY';return {conflicts:[]}})
  assert.equal(c.status,mode==='distinct'?'resolved':'pending',mode)
  if(mode==='distinct')assert.deepEqual(calls[0].artifacts,[original])
 }
})
test('663 a cross-category name does not permit writing, omitted mirror object must be well formed',async()=>{
 const {a,c,host,units,s,plan,run}=issue('GEOGRAPHY')
 const fragment=structuredClone(a)
 delete fragment.facts.content
 c.field='content';c.reason='北岸名称有误'
 c.source.value=c.source.text=''
 assert.equal(plan(fragment),undefined)
 const req:ImportAiRequest={...host.reviewRequest(s,units,{}),selectedTargets:['world']}
 for(const source of [{artifactId:a.id},{artifactId:a.id,value:null},{artifactId:a.id,text:''}]){
  const row={...c,source}
  const out=JSON.parse(normalizeReviewReply(req,JSON.stringify({conflicts:[row]}),t=>JSON.parse(t))!.text).conflicts[0]
  assert.equal(out.source.value,Object.keys(source).length===1?a.text:'')
 }
 c.field='text';c.source.value=c.source.text=a.text
 const peer=structuredClone(a);peer.id='other';peer.facts.settingType='SOCIETY'
 s.artifacts.push(peer)
 const calls=await run(n=>({conflicts:n===1?[{...c,source:{...c.source,text:'北岸',value:'北岸'},candidate:{value:'渡口',text:'渡口'}}]:[]}))
 assert.equal(calls.length,1)
 assert.equal(c.status,'pending')
})

test('663 inspect each competing issue against unchanged material, no write even after its peer clears',async()=>{
 for(const mode of ['clean','opposed','missing','external','reason','new','edit','no-reason','peer']){
  const {a,c,s,host,units}=issue('SOCIETY')
  const original=structuredClone(a)
  c.reason='通行证的期限存疑'
  const other={...structuredClone(c),id:'second',hash:'second',reason:'北岸通行证的名称有误',evidence:[a.evidence[1]]}
  if(mode==='peer')other.candidate.artifactId='parent'
  if(mode==='no-reason'){other.reason='';other.candidate={text:'短句',value:'短句'}}
  s.conflicts.push(other)
  const plans=s.conflicts.map(x=>worldPacketIssue(a,x,a,new Map(units.map(u=>[u.id,u])))).filter(Boolean)
  if(mode==='missing')plans.pop()
  const calls:string[]=[]
  host.ai=async(_:unknown,_epoch:number,r:ImportAiRequest)=>{
   assert.deepEqual(r.artifacts,[original])
   const reason=JSON.parse(r.instruction!.split('\n')[0].slice(REVIEW_WORLD_ISSUE.length)).reason
   calls.push(reason)
   if(reason===c.reason){
    if(mode==='external')other.status='resolved'
    if(mode==='reason')other.reason='修改后的异议'
    if(mode==='new')s.conflicts.push({...other,id:'third'})
    return {conflicts:[]}
   }
   if(mode==='opposed')throw Error('uncertain')
   if(mode==='edit')return {conflicts:[{...other,source:{...c.source,value:'北岸',text:'北岸'},candidate:{value:'渡口',text:'渡口'}}]}
   return {conflicts:[]}
  }
  await host.repairConflicts(s,1,false,plans)
  const eligible=['clean','opposed','edit'].includes(mode)
  if(eligible)assert.deepEqual(calls,[c.reason,other.reason])
  if(['missing','peer','no-reason'].includes(mode))assert.equal(calls.length,0)
  assert.equal(c.status,eligible?'resolved':'pending',mode)
  assert.equal(other.status,['clean','external'].includes(mode)?'resolved':'pending',mode)
  assert.deepEqual(s.artifacts[1],original)
  assert.equal(s.decisions.length,mode==='clean'?2:eligible?1:0)
 }
})

test('663 a concise objection to omitted content requires a complete visible mirror and an explicit reason',()=>{
 const {host,a,c,s,units,plan}=issue('POWER_SYSTEM')
 c.field='content';c.reason='北岸的地名与原文不符'
 c.candidate={text:'另一个地点',value:'另一个地点'}
 const req:ImportAiRequest={...host.reviewRequest(s,units,{}),selectedTargets:['world']}
 const fragment=req.artifacts.find(v=>v.id===a.id)!
 const raw={...c,source:{artifactId:a.id}}
 const result=(row:object)=>JSON.parse(normalizeReviewReply(req,JSON.stringify({conflicts:[row]}),t=>JSON.parse(t))!.text).conflicts[0].source
 assert.equal(result(raw).value,a.text)
 assert.equal(result({...raw,reason:''}).value,'')
 for(const value of [null,'','旧值'])assert.notEqual(result({...raw,source:{artifactId:a.id,value}}).value,a.text)
 c.source=result(raw)
 assert.equal(plan(fragment)?.action,'inspect')
 assert.equal(plan({...fragment,text:a.text.slice(0,-1)}),undefined)
 a.facts.content=JSON.stringify({text:a.text,note:'other'})
 assert.equal(plan(fragment),undefined)
})

test('663 only a visible, unique challenge to a truncated mirror may trigger an independent full read',async()=>{
 for(const mode of ['ok','rejected','edit','partial','repeated','absent','split','invisible','noncanonical','empty','stale','prefix-value','prefix-text','prefix-both']){
  const {host,a,c,s,units}=issue('WORLD_HISTORY')
  const phrase='北岸通行'
  a.text='沿革'.repeat(mode==='invisible'?1010:mode==='split'?999:930)+phrase+'。'+
   '细节'.repeat(320)+(mode==='repeated'?phrase:'')
  a.facts.content=JSON.stringify({text:a.text})
  const original=structuredClone(a)
  c.field='content'
  c.reason='关于'+phrase+'的沿革存疑'
  c.candidate={text:phrase+'后改名',value:phrase+'后改名'}
  if(mode==='absent')c.candidate={text:'无关',value:'无关'}
  const req:ImportAiRequest={...host.reviewRequest(s,units,{}),selectedTargets:['world']}
  const fragment=req.artifacts.find(v=>v.id===a.id)!
  assert.equal(fragment.text.length,2000)
  const source=mode==='prefix-value'?{artifactId:a.id,value:fragment.text}:mode==='prefix-text'?{artifactId:a.id,text:fragment.text}:
   mode==='prefix-both'?{artifactId:a.id,value:fragment.text,text:fragment.text}:mode==='stale'?{artifactId:a.id,value:'旧值'}:mode==='empty'?{artifactId:a.id,value:''}:{artifactId:a.id}
  const row=JSON.parse(normalizeReviewReply(req,JSON.stringify({conflicts:[{...c,source}]}),t=>JSON.parse(t))!.text).conflicts[0]
  if(mode==='partial')fragment.text=fragment.text.slice(0,1980)
  if(mode==='noncanonical')a.facts.content=JSON.stringify({text:a.text,note:'注'})
  const p=worldPacketIssue(a,row,fragment,new Map(units.map(u=>[u.id,u])))
  if(!['ok','rejected','edit'].includes(mode)){assert.equal(p,undefined,mode);continue}
  assert.ok(p)
  assert.equal(p.action,'inspect')
  Object.assign(c,p.conflict)
  const calls:ImportAiRequest[]=[]
  host.ai=async(_:unknown,_epoch:number,r:ImportAiRequest)=>{
   calls.push(r)
   if(mode==='rejected')throw Error('uncertain')
   return mode==='edit'?{conflicts:[c]}:{conflicts:[]}
  }
  await host.repairConflicts(s,1,false,[p])
  assert.equal(calls.length,1)
  assert.deepEqual(calls[0].artifacts,[original])
  assert.deepEqual(calls[0].units,units)
  assert.equal(c.status,mode==='ok'?'resolved':'pending')
  assert.deepEqual(s.artifacts[1],original)
 }
})

function attributedHistory(mode='ok'){
 const d=issue('WORLD_HISTORY'),{s,units,c,a,host}=d
 const subject='渡口行会'
 const phrase=mode==='misplaced'?'全员夜行且从不交班':'全员夜行'
 const claim=(mode.startsWith('era')?'第三纪':'')+'负责夜班，全员夜行且从不交班'
 const row='| **'+subject+'** | '+claim+' |'
 const article='## 沿革\n\n| 团体 | 情况 |\n|---|---|\n'+row+'\n| **南岸** | 水运 |'
 const line='渡口行会的成员全员夜行且从不交班，这只是民间的一种说法，至今无法证实。'
 let source=line
 if(mode==='whole')source=line.replace('的成员','负责夜班，成员')
 if(mode.startsWith('era'))source='渡口行会在第三纪负责夜班，那时全员夜行且从不交班，这都是老林的说法，暂时无法证实。'
 if(mode==='era-switch')source=source.replace('那时','后来搬到码头，那时')
 if(mode==='era-after')source=source.replace('那时','').replace('这都是','那时这都是')
 if(mode==='misplaced')source='渡口行会的传说在全员夜行时无法证实。'
 if(mode==='other')source=line.replace(subject,'另一个行会')
 if(mode==='true')source=line.replace('无法证实','已经证实')
 if(mode==='unrelated')source=line.replace('，这只是','。另有渡船失窃，这只是')
 if(mode==='different')source=line.replace('，这只是','，另有渡船失窃，这只是')
 if(mode==='missing')source='其它资料'
 const add=(v:string)=>{
  const start=s.workingProse!.length
  units.push({...units[0],id:'u'+units.length,text:v,start,end:start+v.length})
  s.workingProse+=v
 }
 add(source)
 if(mode==='repeat'){for(let i=0;i<32;i++)add('旧事'+i);add(source)}
 a.text=mode==='fence'?'~~~\n'+article+'\n~~~':mode==='double'?article+'\n'+row:mode==='qualified'?article.replace(phrase,'传闻'+phrase):article
 a.facts.content=JSON.stringify({text:a.text})
 if(mode==='other-type')a.facts.settingType='CULTURE'
 c.field='content';c.source.text=c.source.value=a.facts.content
 c.candidate={text:subject+'并非'+phrase,value:subject+'并非'+phrase}
 c.reason=subject+'并非'+phrase+'，另有白日交班的记载'
 c.evidence=[a.evidence[1]]
 const p=d.plan()
 assert.ok(p)
 const calls:ImportAiRequest[]=[]
 host.ai=async(_:unknown,_epoch:number,r:ImportAiRequest)=>{
  calls.push(r)
  if(mode==='first'&&calls.length===1||mode==='second'&&calls.length===2)return {conflicts:[c]}
  if(calls.length===2){
   if(mode==='lock')s.semanticState!.locks.push({artifactId:a.id,field:'text',value:a.text})
   if(mode==='new')s.conflicts.push({...c,id:'other'})
   if(mode==='late')add(line)
   if(mode==='changed')units[2].text='资料更新'
   if(mode==='changed-reason')c.reason='另一条意见'
  }
  return {conflicts:[]}
 }
 return {...d,calls,line,article,run:()=>host.repairConflicts(s,1,false,[p])}
}
test('664 history table hearsay needs an exact warrant and independent acceptance of the full revision',async()=>{
 for(const mode of ['ok','whole','first','second','lock','new','changed','late','changed-reason']){
  const {s,c,a,calls,article,line,run}=attributedHistory(mode)
  const original=structuredClone(a)
  await run()
  assert.equal(calls.length,mode==='first'?1:2,mode)
  assert.deepEqual(calls[0].artifacts,[original])
  const source=mode==='whole'?line.replace('的成员','负责夜班，成员'):line
  assert.ok(calls[0].units.some(u=>u.text===source))
  const edited=article.replace(mode==='whole'?'负责夜班':'全员夜行','据未经证实的说法，$&')
  if(calls.length===2)assert.equal(calls[1].artifacts[0].text,edited)
  const accepted=mode==='ok'||mode==='whole'
  assert.equal(c.status,accepted?'resolved':'pending',mode)
  const saved=s.artifacts[1]
  if(!accepted){assert.deepEqual(saved,original);assert.equal(s.decisions.length,0);continue}
  assert.equal(c.resolution,'auto-body')
  assert.equal(saved.text,edited)
  assert.equal(saved.facts.content,JSON.stringify({text:edited}))
  assert.ok(saved.evidence.some(e=>e.quote===source&&saved.sourceUnitIds.includes(e.unitId)))
 }
})
test('664 explicit narrator and shared historical period belong to the whole account',async()=>{
 const {s,run,calls,article}=attributedHistory('era')
 await run()
 assert.equal(calls.length,2)
 assert.equal(s.artifacts[1].text,article.replace('第三纪负责夜班，全员夜行且从不交班','据老林的说法（当时尚未证实），第三纪负责夜班，全员夜行且从不交班。这段转述仅涉及第三纪，不能据此推断其他时期的情况。'))
})
test('664 time changes and late time markers cannot establish a single historical period',async()=>{
 for(const mode of ['era-switch','era-after']){
  const {s,run}=attributedHistory(mode)
  await run()
  assert.doesNotMatch(s.artifacts[1].text,/仅涉及/)
 }
})
test('664 no qualification of an ambiguous, affirmed, unrelated or already attributed statement',async()=>{
 for(const mode of ['misplaced','other','true','unrelated','different','missing','repeat','fence','double','qualified','other-type']){
  const {a,s,calls,run}=attributedHistory(mode)
  const original=structuredClone(a)
  await run()
  assert.deepEqual(s.artifacts[1],original,mode)
  assert.equal(calls.length,1,mode)
 }
})
test('664 a blank verdict is never an approval of a historical qualification',async()=>{
 const {run,calls}=attributedHistory()
 await run()
 const input=calls[0]
 const generate=(text:string,finishReason='stop')=>generateImportAiJson({...input,models:{review:model,text:model}},{userId:'synthetic',resolvedModel:{} as ResolvedModel},new AbortController().signal,'合成核查',{generateText:async()=>({text,finishReason:finishReason as 'stop',cost:0,promptTokens:0,completionTokens:0})})
 assert.deepEqual(await generate('{"attribution":"supported"}'),{conflicts:[]})
 for(const v of ['{"conflicts":[]}','{"attribution":"unknown"}','{"attribution":"supported","attribution":"supported"}','{"attribution":"supported","note":""}'])await assert.rejects(generate(v))
 await assert.rejects(generate('{"attribution":"supported"}','length'))
})

test('664 historical rank names require the correct neighboring owner and both checks',async()=>{
 for(const mode of ['ok','declined','rejected','locked','second-owner','second-owner-in-ref','negated','repeated','number','citation','fence','table','duplicate']){
  const {s,a,c,units,run}=issue('WORLD_HISTORY')
  const ranks='序列4名称是“信差”，序列3是“领航人”'
  const line='关于“渔火”途径，港口最初定名为“水手”；'+ranks+'。最初设立于海上。'
  a.text='## 沿革\n\n'+line+'\n\n## 其他'
  if(mode==='fence')a.text='~~~\n'+a.text+'\n~~~'
  if(mode==='table')a.text='| 名称 | '+line+' |'
  if(mode==='duplicate')a.text+='\n'+line
  a.facts.content=JSON.stringify({text:a.text})
  c.source.value=c.source.text=a.text
  c.reason='报告将“信差”“领航人”列为“渔火”途径的序列4、3，但原文说是“灯塔”途径的序列4、3。'
  c.candidate={value:'一段不应当采纳的改文',text:'一段不应当采纳的改文'}
  let quote='对应序列4的名称是“信差”，序列3则是“领航人”'
  if(mode==='second-owner-in-ref')quote='“海港”途径'+quote
  if(mode==='number')quote=quote.replace('序列4','序列5')
  const subject='沿岸居民对“灯塔”的描述是，'
  let span=subject+quote
  if(mode==='second-owner')span=subject+'还有“海港”，'+quote
  if(mode==='negated')span=subject+'并非'+quote
  if(mode==='citation')span=subject+'别处所载。'+quote
  const first='“渔火”途径最初定名为“水手”'
  const v=first+'。这是“灯塔”途径。'+span+'。'
  const original=v+(mode==='repeated'?v:'')
  units[1].text=original
  units[1].end=units[1].start+original.length
  s.workingProse=units[0].text+original
  a.evidence[1]={unitId:'1',quote:first}
  c.evidence=[{unitId:'1',quote}]
  const old=structuredClone(a)
  const calls=await run(n=>{
   if(n===2&&mode==='locked')s.semanticState!.locks.push({artifactId:a.id,field:'text',value:a.text})
   return mode==='declined'&&n===1||mode==='rejected'&&n===2?{conflicts:[c]}:{conflicts:[]}
  })
  const eligible=['ok','declined','rejected','locked'].includes(mode)
  assert.equal(!!calls[0].instruction?.startsWith('[world-attribution-v1]'),eligible,mode)
  if(mode!=='ok'){assert.deepEqual(s.artifacts[1],old,mode);if(eligible)assert.equal(c.status,'pending');continue}
  assert.equal(calls.length,2)
  assert.match(c.explanation!,/层级.*归属/)
  const edited=old.text.replace('；'+ranks,'').replace('\n\n## 其他','\n\n另据原文，“灯塔”途径的'+ranks+'。\n\n## 其他')
  assert.equal(s.artifacts[1].text,edited)
  assert.equal(s.artifacts[1].facts.content,JSON.stringify({text:edited}))
  assert.deepEqual(calls[1].artifacts,[s.artifacts[1]])
  assert.ok(s.artifacts[1].evidence.some(e=>e.quote===span))
  assert.equal(c.status,'resolved')
 }
})

import {packetReviewField} from '../../desktop/core/novel-import-conflict-choices'
test('666 only an id-only alias on a complete map mirror can open a read-only review',async()=>{
 for(const mode of ['clean','dispute','truncated','unrelated','wrong-field','no-reason','invalid-quote','blank','null','stale','wrong-target','mismatch','extra','duplicate']){
  const {a,c,host,units,s}=issue(mode==='unrelated'?'SOCIETY':'MAP')
  if(mode==='truncated')a.text+='集市。'.repeat(700)
  a.facts.content=JSON.stringify({text:a.text})
  const req:ImportAiRequest={...host.reviewRequest(s,units,{}),selectedTargets:mode==='wrong-target'?['character']:['world']}
  const fragment=req.artifacts.find(v=>v.id===a.id)!
  if(mode==='duplicate')req.artifacts.push(structuredClone(fragment))
  const source={artifactId:a.id,...(mode==='stale'?{value:'旧值'}:mode==='blank'?{text:''}:mode==='null'?{value:null}:mode==='extra'?{extra:true}:{})}
  const record={...c,field:mode==='wrong-field'?'facts.body':'facts.content',source,candidate:{value:'渡口通行证只在南岸有效'},
   evidence:mode==='invalid-quote'?[{unitId:'0',quote:'无关引文'}]:c.evidence,reason:mode==='no-reason'?'':'渡口的通行区域与原文不符'}
  const raw=JSON.parse(normalizeReviewReply(req,JSON.stringify({conflicts:[record]}),t=>JSON.parse(t))!.text).conflicts[0]
  if(mode==='invalid-quote'){assert.equal(raw,undefined);continue}
  if(mode==='mismatch')a.facts.content=JSON.stringify({text:a.text+'有变'})
  const p=worldPacketIssue(a,{...raw,field:packetReviewField(a,raw.field)},fragment,new Map(units.map(u=>[u.id,u])))
  if(!['clean','dispute'].includes(mode)){assert.equal(p,undefined,mode);continue}
  assert.equal(p?.action,'inspect',mode)
  Object.assign(c,p!.conflict)
  const original=structuredClone(a),calls:ImportAiRequest[]=[]
  host.ai=async(_:unknown,_epoch:number,r:ImportAiRequest)=>{calls.push(r);return {conflicts:mode==='clean'?[]:[c]}}
  await host.repairConflicts(s,1,false,[p])
  assert.equal(calls.length,1)
  assert.deepEqual(calls[0].artifacts,[original])
  assert.deepEqual(a,original)
  assert.equal(c.status,mode==='clean'?'resolved':'pending')
 }
})
