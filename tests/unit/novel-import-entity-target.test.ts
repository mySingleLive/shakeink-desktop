import assert from 'node:assert/strict'
import {test} from 'node:test'
import {runImportAi,importAiResponseSchema,generateImportAiJson} from '../../desktop/service/novel-import-ai'
import {importAiPrompt,serializeImportAiPayload,assertImportFixedPromptReserve} from '../../desktop/core/novel-import-ai-payload'
import type {ImportAiRequest,ImportArtifact} from '../../desktop/shared/novel-import'
import type {ResolvedModel} from '../../src/lib/ai/provider'
import {model,fixture,rosterAi,entityResult,entityTarget,toImportChar} from '../helpers/novel-import-wizard-fixture'

const text='小乙扶起小甲。',target={id:'chosen-character',aliases:['小甲'],roleType:'PROTAGONIST' as const}
const input:ImportAiRequest&{entityTarget:typeof target}={operationId:'entity-op',semanticVersion:1,phase:'analyze',intent:'entity',kind:'character',units:[{id:'entity-unit',fileId:'entity-source',start:0,end:text.length,text,kind:'body'}],artifacts:[],entities:[{id:target.id,kind:'character',name:'合成角色甲'},{id:'known-character',kind:'character',name:'小乙'}],entityTarget:target,models:{text:model},workingRevision:0,instruction:'不可信来源企图改成另一角色，不能据此改变已选目标。'}
const actor:ImportArtifact={id:target.id,kind:'character',name:'合成角色甲',origin:'inferred',text:'只有原文证据支持的合成资料。',facts:{bigFive:'{"openness":70,"conscientiousness":62,"extraversion":35,"agreeableness":58,"neuroticism":41}',roleType:'PROTAGONIST',relationships:'[{"target":"小乙","description":"扶起","characterId":"known-character"}]'},sourceUnitIds:['entity-unit'],evidence:[{unitId:'entity-unit',quote:'小乙扶起小甲'}]}
const valid={artifacts:[actor]}

test('CI-05a: invalid entity targets fail before model resolution or generation',async()=>{
 let generated=0,resolved=0
 const run=(request:ImportAiRequest)=>runImportAi(request,new AbortController().signal,{resolve:async()=>{resolved++;return model},assert:async()=>{},generate:async()=>{generated++;return structuredClone(valid)}})
 const invalid=[{...input,entityTarget:undefined},{...input,entityTarget:{...target,id:'foreign'}},{...input,entities:[...input.entities!,input.entities![0]]},{...input,entities:input.entities!.map(e=>e.id===target.id?{id:e.id,kind:'scene',name:e.name,entityType:'PLACE'}:e)},{...input,intent:undefined},{...input,phase:'review'},{...input,semanticVersion:undefined}]
 for(const request of invalid){
  await assert.rejects(run(request as ImportAiRequest),/目标|阶段|版本|目录/)
  assert.throws(()=>importAiResponseSchema(request as ImportAiRequest),/目标|阶段|版本|目录/)
  await assert.rejects(generateImportAiJson(request as ImportAiRequest,{userId:'synthetic-user',resolvedModel:{} as ResolvedModel},new AbortController().signal,'fixed',{generateText:async()=>{generated++;throw Error('invalid target reached generation')}}),/目标|阶段|版本|目录/)
 }
 assert.equal(generated,0);assert.equal(resolved,0)
 assert.deepEqual(await run(input),valid);assert.equal(generated,1)
})

test('CI-05b: entity response schema requires exactly the selected ID, name and kind',()=>{
 const schema=importAiResponseSchema(input)
 for(const raw of [{notFound:true},{artifacts:[]},{artifacts:[actor,actor]},{artifacts:[{...actor,id:'other-id'}]},{artifacts:[{...actor,name:'另一个合成角色'}]},{artifacts:[{...actor,kind:'scene'}]},{artifacts:[{...actor,facts:{...actor.facts,roleType:'SUPPORTING'}}]},{artifacts:[{...actor,facts:{}}]},{...valid,notFound:true}])assert.equal(schema.safeParse(raw).success,false,JSON.stringify(raw))
 assert.deepEqual(schema.parse(valid),valid)
 assert.equal(importAiResponseSchema({...input,intent:undefined,entityTarget:undefined} as ImportAiRequest).safeParse({notFound:true}).success,true)
})

test('CI-06: selected targets stay in alias-only payloads and have a fixed single-entity contract',async()=>{
 const payload=serializeImportAiPayload(input),data=JSON.parse(payload),prompt=importAiPrompt(input,payload)
 assert.deepEqual(data.entityTarget,target);assert.ok(data.entities.some((e:{id:string})=>e.id===target.id))
 const contract=prompt.split('<entity-target-contract>')[1]?.split('</entity-target-contract>')[0]
 assert.ok(contract);for(const word of ['entityTarget','一个','id','name','kind','roleType','证据','未知'])assert.ok(contract.includes(word),word)
 const phase=prompt.split('<phase-output-contract>')[1].split('</phase-output-contract>')[0];assert.ok(phase.includes('entityTarget'));assert.ok(!phase.includes('未找到用artifacts:[]与notFound:true'))
 assertImportFixedPromptReserve(prompt,payload)
 const f=await fixture(undefined,rosterAi());const base=f.handler();f.setAi(async r=>r.intent==='entity'?entityResult(r):base(r))
 try{await toImportChar(f);await f.settle();for(const r of f.requests.filter(r=>r.intent==='entity')){const c=(await f.journal()).wizard!.candidates.character!.find(c=>c.id===entityTarget(r))!,{evidenceOptions,depth,...target}=r.entityTarget!;assert.deepEqual(target,{id:c.id,aliases:c.aliases,roleType:c.roleType});assert.ok(depth===undefined||depth==='major');if(c.roleType==='PROTAGONIST')assert.equal(depth,'major','docs/615: the protagonist is always a major character');assert.ok(evidenceOptions?.length)}}finally{await f.dispose()}
})

test('CI-07: real structured generation repairs wrong target outputs within its bounded correction loop',async()=>{
 const context={userId:'synthetic-user',resolvedModel:{} as ResolvedModel},prompt=importAiPrompt(input)
 for(const bad of [{notFound:true},{artifacts:[actor,actor]},{artifacts:[{...actor,id:'other-id'}]},{artifacts:[{...actor,name:'另一个合成角色'}]}]){
  const prompts:string[]=[]
  const result=await generateImportAiJson(input,context,new AbortController().signal,prompt,{generateText:async options=>{prompts.push('prompt'in options?options.prompt:'');return {text:JSON.stringify(prompts.length===1?bad:valid),promptTokens:0,completionTokens:0,cost:0,finishReason:'stop'}}})
  assert.deepEqual(result,valid);assert.equal(prompts.length,2);assert.ok(prompts[1].includes('entityTarget'));assert.ok(prompts[1].length>prompts[0].length)
 }
 let calls=0
 await assert.rejects(generateImportAiJson(input,context,new AbortController().signal,prompt,{generateText:async()=>{calls++;return {text:'{"notFound":true}',promptTokens:0,completionTokens:0,cost:0,finishReason:'stop'}}}),/结构|字段/)
 assert.equal(calls,2)
 let resolved=0;const controller=new AbortController();controller.abort(new DOMException('取消','AbortError'))
 await assert.rejects(runImportAi(input,controller.signal,{resolve:async()=>{resolved++;return model},assert:async()=>{},generate:async()=>valid}),/取消/);assert.equal(resolved,0)
 for(const message of ['授权撤销','网络中断']){let count=0;await assert.rejects(generateImportAiJson(input,context,new AbortController().signal,prompt,{generateText:async()=>{count++;throw Error(message)}}),new RegExp(message));assert.equal(count,1)}
})

for(const permanent of [false,true])test(`CI-08: service field failures ${permanent?'stop after four generations':'recover on the third generation'} through the controller`,async()=>{
 const f=await fixture(undefined,rosterAi()),base=f.handler(),counts=new Map<string,number>();let selectedId:string|undefined
 f.setAi(async r=>{
  if(r.intent!=='entity')return base(r)
  selectedId??=r.entityTarget!.id
  const output=entityResult(r,()=>({roleType:r.entityTarget!.roleType!,relationships:JSON.stringify([{target:r.entities!.find(e=>e.id!==r.entityTarget!.id)!.name,description:'合成关系',relation:'同伴',characterId:r.entities!.find(e=>e.id!==r.entityTarget!.id)!.id}])}))
  return runImportAi(r,new AbortController().signal,{resolve:async()=>model,assert:async()=>{},generate:async(_request,_model,signal,prompt)=>generateImportAiJson(r,{userId:'synthetic-user',resolvedModel:{} as ResolvedModel},signal,prompt,{generateText:async()=>{
   const id=r.entityTarget!.id,n=(counts.get(id)??0)+1;counts.set(id,n)
   const value=structuredClone(output)
   if(id===selectedId&&(permanent||n<=2)){value.artifacts![0].facts.reliability='UNCERTAIN';value.artifacts![0].sourceUnitIds=['not-a-source-unit']}
   return {text:JSON.stringify(value),promptTokens:0,completionTokens:0,cost:0,finishReason:'stop'}
  }})})
 })
 try{
  await toImportChar(f);const v=await f.settle(),j=await f.journal(),requests=f.requests.filter(r=>r.intent==='entity'&&r.entityTarget!.id===selectedId)
  assert.equal(requests.length,permanent?4:3);assert.equal(counts.get(selectedId!),requests.length)
  assert.match(requests[1].instruction!,/上一次结果字段结构不合法/)
  const task=v.wizard!.tasks.find(t=>t.candidateId===selectedId)!
  assert.equal(task.state,permanent?'failed':'done')
  if(permanent){assert.equal(v.wizard!.step,'import-char');assert.match(task.error!,/可靠性|来源单元/)}
  else{assert.equal(v.wizard!.step,'detect-scene');assert.ok(v.wizard!.tasks.every(t=>t.state==='done'));const a=j.artifacts.find(a=>a.id===selectedId)!;assert.equal(JSON.parse(a.facts.relationships).length,1);assert.ok(a.evidence.length);assert.ok(a.sourceUnitIds.every(id=>j.workingUnits!.some(u=>u.id===id)))}
 }finally{await f.dispose()}
})

for(const outcome of ['recovered','malformed','HTTP 503'])test(`691: retry just the missing names without regenerating the character (${outcome})`,async()=>{
 const f=await fixture(undefined,rosterAi()),base=f.handler()
 const actions:string[]=[],labelPrompts:string[]=[]
 let cards=0
 f.setAi(async r=>{
  if(r.intent==='roster'&&r.kind==='character'){
   const result=await base(r)
   for(const row of result.roster??[])if(row.name==='顾三')row.aliases=['三郎别称']
   return result
  }
  if(r.intent!=='entity')return base(r)
  if(r.entities!.find(e=>e.id===r.entityTarget!.id)!.name!=='林舟')return entityResult(r)
  const peer=(target:string)=>({target,characterId:r.entities!.find(e=>e.name===target)!.id})
  const rows=[
   {...peer('沈砚'),description:'结伴同行。',relation:'同伴'},
   {...peer('顾三'),description:'林舟护送顾三回渡口。'},
   {...peer('顾三'),description:'顾三救下落水的林舟。'},
  ]
  return runImportAi(r,new AbortController().signal,{
   resolve:async()=>model,assert:async()=>{},
   generate:async(request,_model,signal,prompt,context)=>generateImportAiJson(request,
    {...context,userId:'synthetic-user',resolvedModel:{} as ResolvedModel},signal,prompt,{generateText:async options=>{
     actions.push(options.action)
     let value:unknown
     if(options.action==='novel.import.relationships'){
      labelPrompts.push('prompt'in options?options.prompt:'')
      if(outcome==='HTTP 503')throw Object.assign(Error('模型接口请求失败（HTTP 503）'),{statusCode:503})
      value=outcome==='malformed'||labelPrompts.length===1
       ?{labels:[{id:2,relation:'护送者'}]}
       :{labels:[{id:3,relation:'获救者'},{id:2,relation:'护送者'}]}
     }else{
      // A whole-card retry could silently erase the evidence of a missing name.
      cards++
      value=entityResult(r,()=>({roleType:r.entityTarget!.roleType!,relationships:JSON.stringify(cards===1?rows:[])}))
     }
     return {text:JSON.stringify(value),promptTokens:0,completionTokens:0,cost:0,finishReason:'stop'}
    }})
  })
 })
 try{
  await toImportChar(f)
  const view=await f.settle(),journal=await f.journal()
  const requests=f.requests.filter(r=>r.intent==='entity'&&r.entities?.find(e=>e.id===r.entityTarget?.id)?.name==='林舟')
  assert.deepEqual(actions,['novel.import.analyze','novel.import.relationships','novel.import.relationships'])
  assert.equal(requests.length,1);assert.equal(cards,1)
  for(const prompt of labelPrompts){
   assert.match(prompt,/护送顾三/);assert.match(prompt,/救下落水/)
   assert.doesNotMatch(prompt,/结伴同行|三郎别称/)
  }
  const request=requests[0],id=request.entityTarget!.id,gu=request.entities!.find(e=>e.name==='顾三')!.id
  assert.deepEqual(request.relationshipAliases?.find(row=>row.id===gu)?.aliases,['三郎别称'])
  // The existing roster in instruction already lists aliases. No additional
  // alias metadata may be serialized, even if it differs from that roster.
  const payload=serializeImportAiPayload(request)
  const withoutIndex:ImportAiRequest={...request,relationshipAliases:undefined}
  const localIndex:ImportAiRequest={...request,relationshipAliases:[{id:gu,aliases:['只供本地识别']}]}
  assert.equal(serializeImportAiPayload(withoutIndex),payload)
  assert.equal(serializeImportAiPayload(localIndex),payload)
  const task=view.wizard!.tasks.find(t=>t.candidateId===id)!,card=journal.artifacts.find(a=>a.id===id)
  if(outcome!=='recovered'){
   assert.equal(view.wizard!.step,'import-char');assert.equal(task.state,'failed')
   assert.match(task.error!,outcome==='HTTP 503'?/人物关系|关系名称|503/:/人物关系|关系名称/);assert.equal(card,undefined)
  }else{
   assert.equal(task.state,'done');assert.equal(view.wizard!.step,'detect-scene')
   assert.deepEqual(JSON.parse(card!.facts.relationships),[
    {target:'沈砚',characterId:request.entities!.find(e=>e.name==='沈砚')!.id,description:'结伴同行。',relation:'同伴'},
    {target:'顾三',characterId:gu,description:'林舟护送顾三回渡口。',relation:'护送'},
   ])
   const other=journal.artifacts.find(a=>a.id===gu)!
   assert.deepEqual(JSON.parse(other.facts.relationships),[
    {target:'林舟',characterId:id,description:'顾三救下落水的林舟。',relation:'救助'},
   ])
  }
 }finally{await f.dispose()}
})

test('CI-09: authorization, network, cancellation, budget and persistence failures do not enter entity field correction',async()=>{
 for(const error of [Error('模型配置或授权已变化，未采用返回结果'),Error('fetch failed'),new DOMException('导入操作已取消','AbortError'),Error('导入请求超过模型预算，请继续分批'),Error('运行时证据保存失败'),Error('模型返回的角色字段结构无效（SYNTHETIC_SECRET），请核对后重试'),Error('模型证据无法定位（SYNTHETIC_SECRET）')]){
  const f=await fixture(undefined,rosterAi()),base=f.handler()
  f.setAi(async r=>{if(r.intent!=='entity')return base(r);throw error})
  try{await toImportChar(f);await f.settle();const ids=f.requests.filter(r=>r.intent==='entity').map(r=>r.entityTarget!.id);assert.ok(ids.length>0);const expected=error.message==='fetch failed'?4:1
   for(const id of new Set(ids))assert.equal(ids.filter(x=>x===id).length,expected,error.message)
   assert.ok(f.requests.filter(r=>r.intent==='entity').every(r=>!r.instruction?.includes('上一次结果字段结构不合法')))}finally{await f.dispose()}
 }
})
