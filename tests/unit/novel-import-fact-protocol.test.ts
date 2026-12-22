import assert from 'node:assert/strict'
import {test} from 'node:test'
import {importAiPrompt,importMarkdownGuidance,assertImportFixedPromptReserve,serializeImportAiPayload} from '../../desktop/core/novel-import-ai-payload'
import {createImportReviewProjection} from '../../desktop/core/novel-import-semantics'
import {generateImportAiJson,importAiResponseSchema,normalizeReviewReply,runImportAi} from '../../desktop/service/novel-import-ai'
import type {ImportAiRequest,ImportArtifact} from '../../desktop/shared/novel-import'
import type {ResolvedModel} from '../../src/lib/ai/provider'
import {model,review} from '../helpers/novel-import-wizard-fixture'

const quote='陆平原是家中次子，兄长才叫陆大。'
const evidence=[{unitId:'u',quote}]
const actor:ImportArtifact={id:'a',kind:'character',name:'陆平',origin:'inferred',schema:2,
 text:'船工陆平是家中长子。',facts:{roleType:'SUPPORTING',aliases:'["陆大"]',personality:'## 家世\n\n他身为**长子**。'},evidence,sourceUnitIds:['u']}
const edits=['text','personality'].map(field=>({field,before:'长子',after:'次子'}))
const header=(check=false,field='text')=>'[fact-review-v1]'+JSON.stringify({field,check,evidence,...(check?{changes:edits}:{})})+'\n'
const request:ImportAiRequest={operationId:'fact-test',semanticVersion:1,phase:'review',executionLane:'wizard-review-v1',
 models:{text:model,review},units:[{id:'u',fileId:'f',kind:'body',text:quote,start:0,end:quote.length}],
 artifacts:[actor],selectedTargets:['character'],instruction:header()}
const corrected={...actor,text:actor.text.replace('长子','次子'),facts:{...actor.facts,personality:actor.facts.personality.replace('长子','次子')}}
const check:ImportAiRequest={...request,artifacts:[corrected],instruction:header(true)}
const verdict=(verdict:string,patch:object={})=>({factReview:{verdict,reason:'核对了家庭排行。',evidence,...patch}})
const supported=verdict('supported'),correct=verdict('correct',{edits}),confirmed=verdict('confirmed')
const signal=new AbortController().signal
function run(r:ImportAiRequest,reply:unknown){
 return runImportAi(r,signal,{resolve:async()=>review,assert:async()=>{},generate:async()=>reply as never})
}
async function generate(r:ImportAiRequest,text:string,finishReason='stop'){
 let calls=0
 try{
  return await generateImportAiJson(r,{userId:'synthetic',resolvedModel:{} as ResolvedModel},signal,importAiPrompt(r),{generateText:async options=>{
   calls++
   assert.equal(options.role,'review')
   return {text,promptTokens:0,completionTokens:0,cost:0,finishReason}
  }})
 }finally{if(r.instruction?.startsWith('[fact-review-v1]'))assert.equal(calls,1)}
}

test('669-F1 对整条资料定向核对，初次裁决和修订后确认互斥，保留精确证据',async()=>{
 for(const [r,out] of [[request,supported],[request,correct],[check,confirmed],[request,verdict('uncertain',{evidence:[]})],[check,verdict('uncertain',{evidence:[]})]] as const){
  assert.deepEqual(await run(r,out),out)
  assert.deepEqual(await generate(r,'  '+JSON.stringify(out)+'\n'),out)
 }
 for(const out of [supported,correct,verdict('confirmed',{evidence:[]})])await assert.rejects(run(check,out))
 await assert.rejects(run(request,confirmed))
 const removal=verdict('correct',{edits:[{field:'aliases',before:'陆大',after:''}]})
 assert.deepEqual(await run({...request,instruction:header(false,'aliases')},removal),removal)
})

test('669-F2 禁止夹带字段、伪造引文、无理由、空结论、重复字段、失真或越界词语替换',async()=>{
 const edit=edits[0]
 const invalid=[{}, {conflicts:[]}, {...supported,conflicts:[]}, {...supported,reviewRepairs:{droppedConflicts:1}},
  verdict('supported',{reason:'  '}),verdict('supported',{reason:'甲'.repeat(301)}),verdict('supported',{other:true}),
  verdict('unsupported'),verdict('correct'),verdict('correct',{edits:[]}),verdict('supported',{edits}),verdict('uncertain',{edits}),
  ...[[],Array(9).fill(evidence[0]),[{unitId:'missing',quote}],[{unitId:'u',quote:'家中 次子'}],[{unitId:'u',quote:'伪造'}],
   [{unitId:'u',quote,anchor:0}],[{unitId:'u',quote:''}]].map(evidence=>verdict('supported',{evidence})),
  ...[{before:''},{after:''},{before:'子。'},{after:'**次子**'},{after:'别处'},{before:'从未出现'},{after:'长子'},{field:'unknown'},
    {after:'甲'.repeat(33)},{before:'甲'.repeat(33)},{extra:1}].map(p=>verdict('correct',{edits:[{...edit,...p}]})),
  verdict('correct',{edits:[edit,edit]}),verdict('correct',{edits:[edit,{...edits[1],after:'兄长'}]}),
  verdict('correct',{edits:[edit,{...edits[1],before:'身为'}]})]
 for(const [i,out] of invalid.entries())await assert.rejects(run(request,out),String(i))
 const repeated={...actor,text:actor.text.repeat(2)}
 await assert.rejects(run({...request,artifacts:[repeated]},correct))
 for(const edit of [{before:'陆',after:''},{before:'陆大',after:'兄长'}])
  await assert.rejects(run({...request,instruction:header(false,'aliases')},verdict('correct',{edits:[{field:'aliases',...edit}]})))
})

test('669-F3 生成只接受完整单一对象，拒绝重复键、附言、围栏、嵌套结果、截断与通用复核的结果混用',async()=>{
 const good=JSON.stringify(supported)
 for(const text of ['前言'+good,good+'附言','```json\n'+good+'\n```',good+good,'['+good+']',
   good.replace('"verdict":','"verdict":"uncertain","verdict":'),good.replace('"quote":','"\\u0071uote":"伪造","quote":'),
   '{"conflicts":[]}',JSON.stringify({...supported,conflicts:[]})])await assert.rejects(generate(request,text))
 await assert.rejects(generate(request,good,'length'))
 const ordinary={...request,instruction:'核对本段资料与正文事实'}
 await assert.rejects(run(ordinary,supported))
 await assert.rejects(generate(ordinary,JSON.stringify({...supported,conflicts:[]})))
 assert.deepEqual(await run(ordinary,{conflicts:[]}),{conflicts:[]})
})

test('669-F4 不对非专用阶段、不完整片段、多条资料或世界观接受定向裁决',()=>{
 const partial={...actor,text:actor.text.slice(0,3)}
 for(const patch of [{phase:'analyze'},{executionLane:undefined},{intent:'entity'},{artifacts:[actor,actor]},
  {artifacts:[{...actor,kind:'world'}]},{instruction:'[fact-review-v1]{}\n'},
  {artifacts:[partial],reviewProjection:[createImportReviewProjection(actor,partial,{start:0,end:3})]}]){
  assert.throws(()=>importAiResponseSchema({...request,...patch} as ImportAiRequest).parse(supported))
 }
 const full=createImportReviewProjection(actor,actor,{start:0,end:actor.text.length})
 assert.deepEqual(importAiResponseSchema({...request,reviewProjection:[full]}).parse(supported),supported)
})

test('669-F5 定向提示、普通分章反证要求与角色提取分开，原有世界观协议不混入',()=>{
 const prompt=(r:ImportAiRequest)=>{
  const result=importAiPrompt(r)
  assertImportFixedPromptReserve(result,serializeImportAiPayload(r))
  return result.split('<novel-import-data>')[0]
 }
 const initial=prompt(request),after=prompt(check)
 for(const term of ['factReview','supported','correct','uncertain','before','after','aliases','personality','backstory','逐字','同一事实'])assert.ok(initial.includes(term),term)
 for(const term of ['confirmed','uncertain','changes','逐字'])assert.ok(after.includes(term),term)
 assert.doesNotMatch(initial+after,/conflicts|missingTargets/)
 const normal=prompt({...request,instruction:'核对本段资料与正文事实'})
 for(const term of ['直接反证','职级','视角','同一事实','reason'])assert.ok(normal.includes(term),term)
 const character=importMarkdownGuidance({...request,phase:'analyze',intent:'entity',kind:'character'})
 for(const term of ['别名','职级','排行','引语','跨字段'])assert.ok(character.includes(term),term)
 assert.doesNotMatch(normal,/factReview/)
})

test('669-F6 二次确认用新引文逐字证实修订词，删除别名则引文必须含原称谓',async()=>{
 const missing=verdict('confirmed',{evidence:[{unitId:'u',quote:'陆平原是家中'}]})
 await assert.rejects(run(check,missing))
 await assert.rejects(generate(check,JSON.stringify(missing)))
 const changes=[{field:'aliases',before:'陆大',after:''}]
 const removed={...request,artifacts:[{...actor,facts:{...actor.facts,aliases:'[]'}}],
  instruction:'[fact-review-v1]'+JSON.stringify({field:'aliases',check:true,changes,evidence})+'\n'}
 assert.deepEqual(await run(removed,confirmed),confirmed)
 await assert.rejects(run(removed,missing))
 await assert.rejects(run({...request,instruction:header(false,'aliases')},verdict('correct',{
  edits:changes,evidence:[{unitId:'u',quote:'陆平原是家中'}]})))
})

test('669-F7 姓名内部允许单空格与间隔号，禁止首尾空白和连续分隔符',async()=>{
 for(const before of ['杜·平','杜 平',' 杜平','杜平 ','杜  平','杜· 平','杜·','·杜平']){
  const out=verdict('correct',{edits:[{field:'text',before,after:'陆平'}]})
  const reply=run({...request,artifacts:[{...actor,text:'船工'+before+'是家中长子。'}]},out)
  if(before==='杜·平'||before==='杜 平')assert.deepEqual(await reply,out)
  else await assert.rejects(reply)
 }
})

const chapter={...request,instruction:'核对本段资料与正文事实'}
const issue={id:'test',type:'setting-body',kind:actor.kind,entity:actor.name,field:'text',
 source:{artifactId:actor.id,text:actor.text,value:actor.text},
 candidate:{text:corrected.text,value:corrected.text},evidence,status:'pending',hash:'h',reason:'核对排行'}
function normalize(r:ImportAiRequest,conflict:unknown){
 const raw=JSON.stringify({conflicts:[conflict]})
 return JSON.parse(normalizeReviewReply(r,raw,text=>JSON.parse(text))?.text??raw).conflicts[0]
}

test('669-F8 修复章节复核结构时保留未绑定标记，不能凭补出的类别、类型、字段或原值自动改资料',async()=>{
 const incomplete={artifactId:actor.id,text:actor.text}
 for(const patch of [{kind:'item'},{kind:undefined},{field:undefined},{field:''},{field:'facts.text'},
  {type:'source-source'},{type:undefined},{type:'错误'},{source:incomplete},{source:{...incomplete,value:null}},
  {source:issue.candidate,candidate:incomplete},{reviewUnbound:true}]){
  const original={...issue,...patch}
  const result=await generate(chapter,JSON.stringify({conflicts:[original]}))
  assert.equal(result.conflicts?.length,1)
  const row=result.conflicts![0]
  assert.equal(row.reviewUnbound,true,JSON.stringify(patch))
  assert.equal(row.kind,actor.kind)
  assert.deepEqual(row.evidence,evidence)
  assert.equal(row.reason,issue.reason)
  assert.equal(normalize(chapter,row).reviewUnbound,true)
  const rebound=await run(chapter,result)
  assert.equal(rebound.conflicts?.[0].reviewUnbound,true)
 }
})

test('669-F9 明确绑定的 setting-body 和 body-body 保留，其他复核通道和独立世界观等协议不变',async()=>{
 for(const patch of [{},{type:'body-body'},{source:{artifactId:actor.id,value:actor.text}},
  {source:issue.candidate,candidate:issue.source},{field:'personality',source:{artifactId:actor.id,value:actor.facts.personality}}]){
  const reply=await generate(chapter,JSON.stringify({conflicts:[{...issue,...patch}]}))
  assert.equal(reply.conflicts?.length,1)
  assert.equal(reply.conflicts![0].reviewUnbound,undefined)
 }
 for(const kind of ['character','item','scene','world','outline','worldline','narrative'] as const){
  const a={...actor,kind,facts:{}}
  const r={...chapter,artifacts:[a],selectedTargets:[kind],reviewProjection:[createImportReviewProjection(a,a,{start:0,end:a.text.length})]}
  const row=normalize(r,{...issue,kind,source:{artifactId:actor.id,text:actor.text}})
  assert.equal(row.reviewUnbound,['character','item','scene'].includes(kind)?true:undefined,kind)
  const parsed=importAiResponseSchema(r).parse({conflicts:[row]})
  assert.equal(parsed.conflicts![0].reviewUnbound,row.reviewUnbound)
 }
 const ordinary={...chapter,executionLane:undefined}
 assert.equal(normalize(ordinary,{...issue,kind:'item'}).reviewUnbound,undefined)
 await assert.rejects(run(ordinary,{conflicts:[{...issue,reviewUnbound:true}]}))
})

const readOnly=(patch:object={}):ImportAiRequest=>({...request,
 instruction:'[fact-review-v1]'+JSON.stringify({field:'text',readOnly:true,check:false,suggestion:actor.text,evidence,...patch})+'\n'})
const contradicted=verdict('contradicted',{reason:'正文明确说陆平是次子，与资料所写长子冲突。'})

test('669-F10 只读核查可按逐字引文认定反证，初判与修订确认不接受反证结论',async()=>{
 const r=readOnly()
 for(const out of [supported,contradicted,verdict('uncertain',{evidence:[]})]){
  assert.deepEqual(await run(r,out),out)
  assert.deepEqual(await generate(r,JSON.stringify(out)),out)
 }
 for(const other of [request,check,chapter]){
  await assert.rejects(run(other,contradicted))
  await assert.rejects(generate(other,JSON.stringify(contradicted)))
 }
 for(const patch of [{readOnly:false},{check:true,changes:edits},{changes:edits},{check:undefined}]){
  assert.throws(()=>importAiResponseSchema(readOnly(patch)))
 }
})

test('669-F11 只读模式禁止修订、夹带其他结论、证据不明或缺少理由',async()=>{
 const r=readOnly({suggestion:'陆平是船工。'})
 for(const out of [correct,confirmed,verdict('supported',{edits}),verdict('uncertain',{edits}),
  verdict('contradicted',{edits}),verdict('contradicted',{edits:[]}),verdict('contradicted',{reason:'  '}),
  verdict('contradicted',{evidence:[]}),verdict('contradicted',{evidence:[{unitId:'other',quote}]}),
  verdict('contradicted',{evidence:[{unitId:'u',quote:'陆平是长子'}]}),{...contradicted,conflicts:[]}]){
  await assert.rejects(run(r,out))
  await assert.rejects(generate(r,JSON.stringify(out)))
 }
 await assert.rejects(generate(r,JSON.stringify(contradicted),'length'))
})

test('669-F12 只读提示独立核查整条记录与异文，不将相同或片面提议作为反证',()=>{
 const r=readOnly(),prompt=importAiPrompt(r)
 assertImportFixedPromptReserve(prompt,serializeImportAiPayload(r))
 const contract=prompt.split('<novel-import-data>')[0]
 for(const term of ['只读','完整资料','相同','不完整','局部','异文','直接反证','supported','contradicted','uncertain','逐字','reason','evidence'])
  assert.ok(contract.includes(term),term)
 assert.doesNotMatch(contract,/correct|confirmed|before|after/)
 assert.doesNotMatch(importAiPrompt(request)+importAiPrompt(check),/contradicted/)
})
