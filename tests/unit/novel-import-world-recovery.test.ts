import assert from 'node:assert/strict'
import {test} from 'node:test'
import {generateImportAiJson,importAiResponseSchema,runImportAi} from '../../desktop/service/novel-import-ai'
import {IMPORT_WORLD_SETTING_TYPES,validateImportSemanticArtifact,type ImportWorldSettingType} from '../../desktop/core/novel-import-semantics'
import type {ImportAiRequest} from '../../desktop/shared/novel-import'
import type {ResolvedModel} from '../../src/lib/ai/provider'
import {IMPORT_JSON_WRAPPER_RESERVE_BYTES,importAiPrompt,serializeImportAiPayload,assertImportFixedPromptReserve} from '../../desktop/core/novel-import-ai-payload'
import {model} from '../helpers/novel-import-wizard-fixture'

const text='合成盐湖位于城北，商会在湖边建了仓库。'
const markdown='## 合成盐湖\n\n**北岸**与“商会”\n\n| 区域 | 地点 |\n|---|---|\n| 湖边 | 仓库 |'
function sample(type:ImportWorldSettingType){
 if(type==='CONCEPT')return {concepts:[{term:'盐湖',explanation:markdown}]}
 if(type==='FACTION')return {factions:[{id:'guild',name:'商会',description:markdown,relations:'仓库归属商会'}]}
 if(type==='LEVEL_SYSTEM')return {scope:'GENERAL',form:'SINGLE',description:markdown,rules:'合成规则',levels:[],pathways:[]}
 return {text:markdown}
}
function request(settingType:ImportWorldSettingType):ImportAiRequest{
 return {operationId:'world-normalization',semanticVersion:1,phase:'analyze',intent:'entity',kind:'world',
  units:[{id:'u',fileId:'f',start:0,end:text.length,text,kind:'body'}],artifacts:[],workingRevision:0,models:{text:model},
  entityTarget:{id:'setting',aliases:[]},entities:[
   {id:'world',name:'合成世界',kind:'world',entityType:'WORLD'},
   {id:'setting',name:'合成盐湖',kind:'world',entityType:'SETTING',worldId:'world',settingType},
  ]}
}
function reply(settingType:ImportWorldSettingType,content:unknown,fields:Record<string,unknown>={},meta:Record<string,unknown>={}){
 return {artifacts:[{id:'setting',name:'合成盐湖',kind:'world',origin:'inferred',text:'另一段合成摘要。',
  evidence:[{unitId:'u',quote:text}],sourceUnitIds:['u'],facts:{entityType:'SETTING',worldId:'world',settingType,content,...fields},...meta}]}
}
function bridge(r:ImportAiRequest,value:unknown){
 let calls=0
 const result=runImportAi(r,new AbortController().signal,{resolve:async()=>model,assert:async()=>{},generate:async(input,_m,signal,prompt)=>
  generateImportAiJson(input,{userId:'synthetic',resolvedModel:{} as ResolvedModel},signal,prompt,{generateText:async()=>{
   calls++
   return {text:JSON.stringify(value),promptTokens:0,completionTokens:0,cost:0,finishReason:'stop'}
  }})})
 return {result,get calls(){return calls}}
}
for(const encoding of ['object','canonical','double'] as const)test('651 world settings preserve native content and evidence on first generation with '+encoding,async()=>{
 for(const type of IMPORT_WORLD_SETTING_TYPES){
  const content=sample(type),canonical=JSON.stringify(content,null,encoding==='object'?undefined:2)
  const value=encoding==='object'?content:encoding==='canonical'?canonical:JSON.stringify(canonical)
  const input=request(type),raw=reply(type,value),before=structuredClone(raw)
  const parsed=importAiResponseSchema(input).parse(raw)
  assert.equal(parsed.artifacts![0].facts.content,canonical,type)
  assert.deepEqual(raw,before)
  const g=bridge(input,raw),actual=(await g.result).artifacts![0]
  assert.equal(g.calls,1,type)
  assert.deepEqual(actual.facts,{...before.artifacts[0].facts,content:canonical})
  assert.deepEqual(actual.evidence,before.artifacts[0].evidence)
  const native=validateImportSemanticArtifact(actual).native
  assert.ok(native?.kind==='world'&&native.entityType==='SETTING')
  assert.deepEqual(native.content,content,type)
 }
})

test('651 double encoding never relaxes native shape, target, owner or evidence checks',async()=>{
 const twice=(value:unknown)=>JSON.stringify(JSON.stringify(value))
 for(const bad of [null,[],{},{text:'  '},{text:42},{text:'资料',extra:'不支持'},sample('FACTION'),JSON.stringify(sample('MAP'))]){
  await assert.rejects(bridge(request('MAP'),reply('MAP',twice(bad))).result)
 }
 const good=twice(sample('MAP'))
 for(const raw of [
  reply('MAP',good,{entityType:'WORLD'}),reply('MAP',good,{worldId:'foreign'}),reply('MAP',good,{extra:'无效'}),
  reply('MAP',good,{reliability:42}),reply('MAP',good,{parentId:'foreign'}),
  reply('MAP',good,{},{id:'world'}),reply('MAP',good,{},{name:'合成他处'}),
  reply('MAP',good,{},{evidence:[]}),reply('MAP',good,{},{evidence:[{unitId:'u',quote:'错误引文'}]}),
 ])await assert.rejects(bridge(request('MAP'),raw).result)
 await assert.rejects(bridge(request('FACTION'),reply('FACTION',twice({factions:[{name:'甲',description:'合成描述',relations:['不支持']}]}))).result)
 await assert.rejects(bridge(request('LEVEL_SYSTEM'),reply('LEVEL_SYSTEM',twice({...sample('LEVEL_SYSTEM'),scope:'BAD'}))).result)
})

test('652 scheduled world and event extraction reserve more than the 8192 token default only when capacity allows',async()=>{
 const deep={...model,provider:'deepseek' as const,protocol:'openai' as const,modelId:'deepseek-flash',endpoint:'https://api.deepseek.com',contextWindow:1048576}
 const world:ImportAiRequest={...request('CONCEPT'),models:{text:deep},executionBudget:{version:2,contextWindow:1048576,characters:80000,maxUnits:300}}
 const lines:ImportAiRequest={...world,entityTarget:undefined,entities:undefined,kind:'worldline',intent:undefined,executionLane:'wizard-lines-v1'}
 async function cap(r:ImportAiRequest,prompt='合成请求'){
  const caps:(number|undefined)[]=[]
  await generateImportAiJson(r,{userId:'synthetic',resolvedModel:{} as ResolvedModel},new AbortController().signal,prompt,{generateText:async opts=>{
   caps.push(opts.maxOutputTokens)
   return {text:JSON.stringify(r.kind==='world'?reply('CONCEPT',JSON.stringify(sample('CONCEPT'))):{notFound:true}),promptTokens:0,completionTokens:0,cost:0,finishReason:'stop'}
  }})
  assert.ok(caps.length>0)
  return caps[0]
 }
 assert.equal(await cap(world),16384)
 assert.equal(await cap(lines),16384)
 assert.equal(await cap({...lines,kind:'narrative'}),16384)
 for(const intent of ['timeline','grouping'] as const){
  const contract={...lines,executionLane:undefined,intent,units:[]}
  let calls=0
  await generateImportAiJson(contract,{userId:'synthetic',resolvedModel:{} as ResolvedModel},new AbortController().signal,'合成请求',{generateText:async opts=>{
   calls++
   assert.equal(opts.maxOutputTokens,undefined)
   return {text:JSON.stringify(intent==='timeline'?{timeline:[]}:{groups:[],grades:[]}),promptTokens:0,completionTokens:0,cost:0,finishReason:'stop'}
  }})
  assert.equal(calls,1)
 }
 assert.equal(await cap({...world,executionBudget:undefined}),undefined)
 assert.equal(await cap({...world,models:{text:{...deep,endpoint:'https://synthetic.invalid'}}}),undefined)
 const boundary='a'.repeat(deep.contextWindow-IMPORT_JSON_WRAPPER_RESERVE_BYTES-16384-3)+'文'
 assert.equal(await cap(world,boundary),16384)
 assert.equal(await cap(world,boundary+'x'),undefined)
})

test('652 selected world settings give the exact target format without unrelated entity contracts',()=>{
 for(const type of IMPORT_WORLD_SETTING_TYPES){
  const r=request(type),data=serializeImportAiPayload(r),prompt=importAiPrompt(r,data)
  const header=prompt.split('<novel-import-data>')[0]
  assert.ok(header.includes('<world-setting-content-contract>'))
  assert.ok(header.includes('settingType='+type))
  assert.ok(header.includes('sourceUnitIds')&&header.includes('unitId')&&header.includes('quote'))
  assert.ok(header.includes('Markdown')&&header.includes('worldId')&&header.includes('inferred'))
  assert.match(header,/facts.*值.*字符串/)
  if(type==='LEVEL_SYSTEM'){
   assert.match(header,/content直接传JSON对象/);assert.doesNotMatch(header,/content为JSON字符串|双层 JSON 转义/)
   assert.match(header,/核心事实的.*原文/);assert.match(header,/不要逐章重复/);assert.match(header,/可省略空字段/);assert.match(header,/无需复述原文/);assert.match(header,/节点说明各用一句话/);assert.doesNotMatch(header,/独立的 .*mermaid/)
  }else if(type==='CONCEPT'){
   assert.match(header,/"concepts":\[\{"term":".+?","explanation":".+?"\}\]/u)
   assert.doesNotMatch(header,/facts.content|content直接传JSON对象/u)
  }else if(type!=='FACTION'){
   assert.match(header,/text.*完整.*Markdown/)
   assert.doesNotMatch(header,/简短概述|facts.content|content直接传JSON对象/)
  }else{
   assert.match(header,/content直接传JSON对象/)
   assert.doesNotMatch(header,/content为JSON字符串|双层 JSON 转义/)
  }
  assert.match(header,/reliability.*未知.*省略.*客观事实.*角色有限事实.*人物推测.*可能不可靠.*attribution/)
  assert.ok(!header.includes('roleType')&&!header.includes('worldline须'))
  assert.equal(header.includes('MULTI_PATHWAY'),type==='LEVEL_SYSTEM')
  assert.equal(header.includes('relations'),type==='FACTION')
  assert.ok(prompt.endsWith('<novel-import-data>'+data+'</novel-import-data>'))
  assertImportFixedPromptReserve(prompt,data)
 }
})

test('654 sparse generated level trees keep every named stage and only fill omitted empty editor fields',async()=>{
 const stage={name:'合成节点',description:markdown,children:[{name:'第二级',abilities:[{name:'传信',description:'借助飞鸟'}]}]}
 const sparse={scope:'CHARACTER',form:'MULTI_PATHWAY',pathways:[{name:'合成路径',levels:[stage]}]}
 const r=request('LEVEL_SYSTEM')
 for(const content of [sparse,JSON.stringify(sparse),JSON.stringify(JSON.stringify(sparse))]){
  const g=bridge(r,reply('LEVEL_SYSTEM',content))
  const out=(await g.result).artifacts![0]
  assert.equal(g.calls,1)
  const value=JSON.parse(out.facts.content)
  assert.deepEqual(value.pathways[0].levels[0],{...stage,condition:'',tags:[],aliases:[],abilities:[],children:[{...stage.children[0],description:'',condition:'',tags:[],aliases:[],children:[]}]})
  assert.deepEqual(value.levels,[]);assert.equal(value.pathways[0].name,'合成路径')
 }
 const repeated='{"scope":"GENERAL","form":"SINGLE","levels":[{"name":"甲","n\\u0061me":"乙"}]}'
 await assert.rejects(bridge(r,reply('LEVEL_SYSTEM',repeated)).result)
 const single={scope:'ITEM',form:'SINGLE',levels:[stage]}
 const out=await bridge(r,reply('LEVEL_SYSTEM',single)).result
 assert.equal(JSON.parse(out.artifacts![0].facts.content).levels[0].description,markdown)
 await assert.rejects(bridge(r,reply('LEVEL_SYSTEM',single,{worldId:'foreign'})).result)
 await assert.rejects(bridge(r,reply('LEVEL_SYSTEM',single,{},{evidence:[{unitId:'u',quote:'越界'}]})).result)
 for(const bad of [{...sparse,form:'SINGLE'},{...sparse,scope:'invalid'},{...sparse,pathways:[]},
   ...[{name:'甲',aliases:null},{name:'乙',extras:1},{name:'丙',children:'错误'},{description:'缺失名称'}].map(level=>({...sparse,pathways:[{name:'合成路径',levels:[level]}]}))]){
  await assert.rejects(bridge(r,reply('LEVEL_SYSTEM',bad)).result)
 }
})

test('655 world setting resolves an explicit scoped citation, preserving native content and direct quotes',async()=>{
 for(const type of IMPORT_WORLD_SETTING_TYPES){
  const r=request(type),entry={unitId:'u',quote:text},content=sample(type)
  r.entityTarget!.evidenceOptions=[entry]
  const payload=serializeImportAiPayload(r),prompt=importAiPrompt(r,payload)
  assert.equal(JSON.parse(payload).entityTarget.evidenceOptions[0].optionIndex,0)
  assert.match(prompt.split('<novel-import-data>')[0],/optionIndex/)
  assertImportFixedPromptReserve(prompt,payload)
  for(const e of [{optionIndex:0},entry]){
   const g=bridge(r,reply(type,content,{},{evidence:[e],sourceUnitIds:undefined}))
   const a=(await g.result).artifacts![0]
   assert.equal(g.calls,1);assert.deepEqual(a.sourceUnitIds,['u']);assert.deepEqual(a.evidence,[entry])
   assert.deepEqual(JSON.parse(a.facts.content),content)
  }
 }
})
test('655 world options do not authorize foreign targets, invented units or mixed reference keys',async()=>{
 const r=request('MAP'),e={unitId:'u',quote:text},index={optionIndex:0}
 r.entityTarget!.evidenceOptions=[e]
 const make=(meta:Record<string,unknown>)=>reply('MAP',sample('MAP'),{},{evidence:[index],...meta})
 for(const entry of [{optionIndex:-1},{optionIndex:1},{optionIndex:'0'},{...index,...e},{unitId:'u',quote:'无此引文'}]){
  await assert.rejects(bridge(r,make({evidence:[entry]})).result)
 }
 await assert.rejects(bridge(r,make({sourceUnitIds:['other']})).result)
 for(const option of [{unitId:'v',quote:text},{unitId:'u',quote:'商会在湖边建了仓库。'},{unitId:'u',quote:'合成盐湖不在此地'}]){
  const next={...r,entityTarget:{...r.entityTarget!,evidenceOptions:[option]}}
  await assert.rejects(bridge(next,make({})).result)
 }
 await assert.rejects(bridge(request('MAP'),make({})).result)
})

function container(child=false):ImportAiRequest{
 const r=request('MAP')
 r.entityTarget={id:'world',aliases:['合成界']}
 if(child){
  r.entities!.push({id:'parent',kind:'world',entityType:'WORLD',name:'上界'})
  r.entities![0].parentId='parent'
 }
 return r
}
const intro={text:markdown,evidence:[{unitId:'u',quote:text}]}
test('659 W1 world introductions need no echoed catalogue fields and preserve Markdown, provenance and a fixed parent',async()=>{
 for(const child of [false,true])for(const fields of [
  {},{aliases:[],facts:{aliases:[]}}, {aliases:['合成界'],facts:{aliases:['合成界']}},
  {id:'world',kind:'world',name:'合成世界',origin:'inferred',facts:{entityType:'WORLD'},sourceUnitIds:['u']},
 ]){
  const r=container(child),value={artifacts:[{...intro,...fields}]},before=structuredClone(value)
  const g=bridge(r,value),item=(await g.result).artifacts![0]
  assert.equal(g.calls,1);assert.deepEqual(value,before)
  assert.deepEqual(item,{...intro,id:'world',kind:'world',name:'合成世界',origin:'inferred',sourceUnitIds:['u'],facts:{entityType:'WORLD',...(child?{parentId:'parent'}:{})}})
 }
 const r=container(),facts={reliability:'人物推测',attribution:'旁观者'}
 const rich=await bridge(r,{artifacts:[{...intro,facts}]}).result
 assert.deepEqual(rich.artifacts![0].facts,{...facts,entityType:'WORLD'})
 const p=importAiPrompt(r).split('<novel-import-data>')[0]
 assert.match(p,/不要.*aliases/);assert.match(p,/sourceUnitIds由应用/);assert.match(p,/text.*evidence/)
 assertImportFixedPromptReserve(importAiPrompt(r),serializeImportAiPayload(r))
})
test('659 W1 selected settings retain their native content while deriving fixed fields from the approved target',async()=>{
 for(const type of IMPORT_WORLD_SETTING_TYPES){
  const r=request(type),content=sample(type),g=bridge(r,{artifacts:[{...intro,facts:{content}}]})
  const a=(await g.result).artifacts![0]
  assert.equal(g.calls,1);assert.equal(a.id,'setting');assert.deepEqual(a.sourceUnitIds,['u'])
  assert.equal(a.facts.worldId,'world');assert.equal(a.facts.settingType,type)
  assert.deepEqual(JSON.parse(a.facts.content),content)
 }
})
test('659 W2 catalog defaults never override supplied conflicts or validate foreign, empty or invented evidence',async()=>{
 const r=container(true)
 for(const fields of [
  {name:'别处'},{kind:'scene'},{origin:'source'},{id:'parent'},{aliases:['不存在']},{aliases:null},
  {facts:{aliases:['合成界','其它']}},{facts:{content:{text}}},{facts:{entityType:'SETTING'}},
  {facts:{parentId:'world'}},{facts:{parentId:null}},{facts:null},{facts:{unexpected:'x'}},
  {sourceUnitIds:['absent']},{sourceUnitIds:[]},{evidence:[]},{evidence:[{optionIndex:0}]},
  {evidence:[{unitId:'u',quote:'缺失的原文'}]},{unknown:1},
 ])await assert.rejects(bridge(r,{artifacts:[{...intro,...fields}]}).result,JSON.stringify(fields))
 await assert.rejects(bridge(r,{artifacts:[intro,intro]}).result)
 await assert.rejects(bridge({...r,intent:undefined,entityTarget:undefined},{artifacts:[intro]}).result)
 await assert.rejects(bridge(request('MAP'),{artifacts:[{...intro,facts:{content:sample('MAP'),worldId:'foreign'}}]}).result)
})

test('660 one Markdown field preserves the entire native text and never substitutes for a malformed response',async()=>{
 for(const type of IMPORT_WORLD_SETTING_TYPES){
  const r=request(type)
  if(['FACTION','CONCEPT','LEVEL_SYSTEM'].includes(type)){
   await assert.rejects(bridge(r,{artifacts:[intro]}).result)
   continue
  }
  for(const extra of [{},{facts:{reliability:'人物推测',attribution:'旅人'}}]){
   const a=(await bridge(r,{artifacts:[{...intro,...extra}]}).result).artifacts![0]
   assert.equal(a.text,markdown)
   assert.deepEqual(a.facts,{entityType:'SETTING',settingType:type,worldId:'world',content:JSON.stringify({text:markdown}),...extra.facts})
   assert.deepEqual(a.sourceUnitIds,['u'])
  }
 }
 for(const extra of [{text:'  '},{facts:null},{facts:{content:markdown}},{facts:{content:{description:markdown}}},{facts:{reliability:'人物推测'}},{facts:{worldId:'other'}},{facts:{unexpected:'x'}}]){
  await assert.rejects(bridge(request('MAP'),{artifacts:[{...intro,...extra}]}).result)
 }
})
test('660 world options are checked against sole ownership, source and current index before accepting the introduction',async()=>{
 const r=container()
 r.entityTarget!.evidenceOptions=intro.evidence
 const data=serializeImportAiPayload(r)
 assert.equal(JSON.parse(data).entityTarget.evidenceOptions[0].optionIndex,0)
 assert.match(importAiPrompt(r,data).split('<novel-import-data>')[0],/格式示例 .*"artifacts".*"text".*"evidence".*"optionIndex"/)
 assertImportFixedPromptReserve(importAiPrompt(r,data),data)
 const make=(option:object={optionIndex:0})=>({artifacts:[{text:markdown,evidence:[option]}]})
 const item=(await bridge(r,make()).result).artifacts![0]
 assert.deepEqual(item.evidence,intro.evidence);assert.deepEqual(item.sourceUnitIds,['u'])
 for(const option of [{optionIndex:1},{optionIndex:0,unitId:'u'},{optionIndex:0,quote:text},{optionIndex:'0'}])await assert.rejects(bridge(r,make(option)).result)
 for(const change of ['foreign','same-name','missing','repeated','absent','different']){
  const altered=structuredClone(r)
  const child=altered.entities![1]
  if(change==='foreign')child.worldId='elsewhere'
  if(change==='same-name')altered.entities!.push({...child,id:'other',worldId:'elsewhere'})
  if(change==='missing')altered.entities!.pop()
  if(change==='repeated')altered.units.push({...altered.units[0],id:'v'})
  if(change==='absent')altered.entityTarget!.evidenceOptions=[{unitId:'v',quote:text}]
  if(change==='different')altered.entityTarget!.evidenceOptions=[{unitId:'u',quote:'商会在湖边建了仓库。'}]
  await assert.rejects(bridge(altered,make()).result,change)
 }
})

test('660 derived content keeps only the unwrapped Markdown, existing content stays independent',async()=>{
 const r=request('CULTURE'),row={...intro,text:'<import-markdown>'+markdown+'</import-markdown>'}
 const out=(await bridge(r,{artifacts:[row]}).result).artifacts![0]
 assert.equal(out.text,markdown)
 assert.deepEqual(JSON.parse(out.facts.content),{text:markdown})
 const other={text:'独立的详情'}
 const old=(await bridge(r,{artifacts:[{...row,facts:{content:other}}]}).result).artifacts![0]
 assert.deepEqual(JSON.parse(old.facts.content),other)
})

test('660 only new single-field world descriptions convert a literal labeled block to a safe wireframe',async()=>{
 const source=['开头','','```mermaid','block','  block 分区示意','    北门: 驿站、茶铺','    南门: 渡口；桥','  end','```','','结尾'].join('\n')
 const r=request('GEOGRAPHY')
 const get=async(text:string)=>(await bridge(r,{artifacts:[{...intro,text}]}).result).artifacts![0]
 const a=await get(source)
 assert.match(a.text,/block-beta\ncolumns 1/)
 for(const term of ['开头','分区示意','北门: 驿站、茶铺','南门: 渡口；桥','结尾'])assert.ok(a.text.includes(term))
 assert.equal(JSON.parse(a.facts.content).text,a.text)
 assert.equal((await get(a.text)).text,a.text)
 for(const raw of [source.replace('mermaid','text'),source.replace('茶铺','茶铺"] click A'),source.replace('桥','<script>'),source.replace('  end',''),source.slice(0,-7),'````text\n'+source+'\n````']){
  assert.equal((await get(raw)).text,raw)
 }
 const old=(await bridge(r,{artifacts:[{...intro,text:source,facts:{content:{text:source}}}]}).result).artifacts![0]
 assert.equal(old.text,source);assert.equal(JSON.parse(old.facts.content).text,source)
})

test('660 repair only unambiguous Mermaid delimiters, not an unknown edge destination',async()=>{
 const r=request('MAP')
 const get=async(source:string)=>{
  const row={...intro,text:'段落。\n```mermaid\n'+source+'\n```'}
  const out=(await bridge(r,{artifacts:[row]}).result).artifacts![0]
  return out.text.split('\n').slice(2,-1).join('\n')
 }
 const broken='flowchart LR\n A["北门"] --> B["南门"]]\n B --> C["高"塔"]\n C["北"] -.->|"往|南"|'
 const expected='flowchart LR\n A["北门"] --> B["南门"]\n B --> C["高#quot;塔"]\n C["北"] -.->|"往|南"|'
 assert.equal(await get(broken),expected);assert.equal(await get(expected),expected)
 assert.equal(await get('sequenceDiagram\n  甲->>乙：出发：渡口'), 'sequenceDiagram\n  甲->>乙: 出发：渡口')
 assert.equal(await get('block\n columns 1\n A["北" ]'),'block\n columns 1\n A["北"]')
 for(const valid of ['flowchart LR\n A[["甲"]]','flowchart LR\n A["甲"] --> B["乙"]','sequenceDiagram\n甲->>乙: 从前：出发','block-beta\n columns 2\n A["甲"] B["乙"]']){
  assert.equal(await get(valid),valid)
 }
})

test('660 level examples are exclusive wire shapes, with defaults supplied only for omitted containers',async()=>{
 const r=request('LEVEL_SYSTEM')
 const prompt=importAiPrompt(r).split('<novel-import-data>')[0]
 assert.match(prompt,/只选一种结构/)
 for(const form of ['SINGLE','MULTI_PATHWAY']){
  const line=prompt.split('示例 ').find(part=>part.startsWith('{"scope"')&&part.split('。')[0].includes('"'+form+'"'))
  assert.ok(line)
  const content=JSON.parse(line.split('。')[0])
  assert.notEqual('levels' in content,'pathways' in content)
  const row=(await bridge(r,reply('LEVEL_SYSTEM',content)).result).artifacts![0]
  assert.equal(JSON.parse(row.facts.content).form,form)
 }
})

test('661 direct concept rows retain all explanations in order without two nested containers',async()=>{
 const concepts=[{term:'合成盐湖',explanation:markdown},{term:'仓库',explanation:'**位于**湖边'}]
 const row={text:'盐湖与仓库',concepts,evidence:[{unitId:'u',quote:text}]}
 const before=structuredClone(row)
 const g=bridge(request('CONCEPT'),{artifacts:[row]})
 const result=(await g.result).artifacts![0],native=validateImportSemanticArtifact(result).native
 assert.equal(g.calls,1)
 assert.ok(native?.kind==='world'&&native.entityType==='SETTING')
 assert.deepEqual(native.content,{concepts})
 assert.deepEqual(result.evidence,row.evidence)
 assert.deepEqual(row,before)
 const indexed=request('CONCEPT')
 indexed.entityTarget!.evidenceOptions=[{unitId:'u',quote:text}]
 const one=await bridge(indexed,{artifacts:[{...row,evidence:[{optionIndex:0}],facts:{reliability:'人物推测',attribution:'旅人'}}]}).result
 assert.equal(one.artifacts![0].facts.attribution,'旅人')
 assert.deepEqual(one.artifacts![0].evidence,row.evidence)
})
test('661 reject the entire flat concept response on ambiguity, bad fields or bad evidence',async()=>{
 const valid={term:'盐湖',explanation:'湖边有仓库。'}
 const row={text:'合成盐湖',concepts:[valid],evidence:[{unitId:'u',quote:text}]}
 for(const fields of [
  {concepts:[]},{concepts:null},{concepts:[valid,{term:'盐湖',explanation:' '}]},{concepts:[valid,{...valid,extra:1}]},
  {concepts:[valid,{...valid,term:false}]},{concepts:[{...valid,explanation:['湖']}]},{concepts:[{...valid,term:''}]},
  {facts:{content:{concepts:[valid]}}},{facts:{worldId:'alien'}},{facts:{settingType:'FACTION'}},{facts:null},{facts:{extra:'x'}},
  {evidence:[]},{evidence:[{unitId:'u',quote:'不是原文'}]},{name:'别处'},{origin:'source'}
 ])await assert.rejects(bridge(request('CONCEPT'),{artifacts:[{...row,...fields}]}).result)
 await assert.rejects(bridge(request('MAP'),{artifacts:[row]}).result)
})

test('661 native JSON is scoped to supported scheduled world requests and leaves local evidence validation in place',async()=>{
 const deep={...model,provider:'deepseek' as const,protocol:'openai' as const,modelId:'deepseek-flash',endpoint:'https://api.deepseek.com',contextWindow:1048576}
 const budget={version:2,contextWindow:1048576,characters:80000,maxUnits:300} as const
 function scheduled(type:ImportWorldSettingType){
  const r=request(type)
  r.entityTarget!.evidenceOptions=[{unitId:'u',quote:text}]
  return {...r,models:{text:deep},executionBudget:budget}
 }
 async function capture(r:ImportAiRequest,expected:boolean,invalid=false){
  const shapes:unknown[]=[]
  const type=r.entities![1].settingType!
  const raw=reply(type,sample(type),{reliability:'人物推测',attribution:'旅人'},invalid?{evidence:[{unitId:'u',quote:'不在原文中的引文'}]}:{})
  const result=generateImportAiJson(r,{userId:'synthetic',resolvedModel:{} as ResolvedModel},new AbortController().signal,importAiPrompt(r),{generateText:async opts=>{
   shapes.push(opts.jsonOutputSchema)
   return {text:JSON.stringify(raw),promptTokens:0,completionTokens:0,cost:0,finishReason:'stop'}
  }})
  if(invalid)await assert.rejects(result)
  else {
   const a=(await result).artifacts![0]
   assert.equal(a.facts.attribution,'旅人')
   assert.deepEqual(a.evidence,raw.artifacts[0].evidence)
  }
  assert.equal(shapes.length,1)
  assert.equal(!!shapes[0],expected,type)
  if(expected){
   const structure=JSON.stringify(shapes[0])
   assert.match(structure,/optionIndex/u)
   if(type==='MAP'||type==='SOCIETY'||type==='CONCEPT')assert.doesNotMatch(structure,/unitId/u)
   else assert.match(structure,/unitId/u)
   assert.equal(structure.includes('concepts'),type==='CONCEPT')
   assert.equal(structure.includes('relations'),type==='FACTION')
  }
 }
 for(const type of IMPORT_WORLD_SETTING_TYPES)await capture(scheduled(type),type!=='LEVEL_SYSTEM')
 const r=scheduled('FACTION')
 const threshold=Buffer.byteLength(importAiPrompt(r),'utf8')+IMPORT_JSON_WRAPPER_RESERVE_BYTES+16384
 await capture({...r,models:{text:{...deep,contextWindow:threshold}}},false)
 const world={...container(),models:{text:deep},executionBudget:budget}
 world.entityTarget!.evidenceOptions=intro.evidence
 let sent=false
 const response=await generateImportAiJson(world,{userId:'synthetic',resolvedModel:{} as ResolvedModel},new AbortController().signal,importAiPrompt(world),{generateText:async opts=>{
  sent=!!opts.jsonOutputSchema
  return {text:JSON.stringify({artifacts:[{text:markdown,evidence:[{optionIndex:0}]}]}),promptTokens:0,completionTokens:0,cost:0,finishReason:'stop'}
 }})
 assert.ok(sent)
 assert.equal(response.artifacts![0].facts.entityType,'WORLD')
 assert.deepEqual(response.artifacts![0].evidence,intro.evidence)
 await capture(r,true,true)
 await capture({...r,executionBudget:undefined},false)
 await capture({...r,entityTarget:{id:'setting',aliases:[]}},false)
 for(const change of [{endpoint:'https://test.invalid'},{modelId:'unknown'},{contextWindow:16385}]){
  await capture({...r,models:{text:{...deep,...change}}},false)
 }
})

test('661 restore only standalone block diagrams with a complete literal node list and one orphan closing fence',async()=>{
 const {normalizeWorldDiagrams:normalize}=await import('../../desktop/core/novel-import-world-markdown')
 const source='<block-beta>\ncolumns 2\nA["城门"]\nB["东岸"]\n```'
 const end='\n\n### 下文\n后续文字'
 const restored=source.replace('<block-beta>','```mermaid\nblock-beta')+end
 assert.equal(normalize(source+end),restored)
 assert.equal(normalize(restored),restored)
 for(const raw of [source.slice(0,-3),source+'\ncode\n```',source+'\n\n```js\nconst v=1',source.replace('columns 2','columns ?'),source.replace('城门','<script>'),source.replace('城门','https://example.org'),source.replace('B[','click B['),source.replace('B[','A['),'    '+source,'> '+source,'````html\n'+source+'\n````']){
  assert.equal(normalize(raw),raw)
 }
})

test('662 map and society Markdown line transport is lossless, scoped and checked',async()=>{
 const lines=['## 城区','','**北岸**','    缩进','| 码头 | 费率 |','|---|---|','| 北岸 | 一文 |','','```mermaid','flowchart LR','  A --> B','```']
 const evidence=[{unitId:'u',quote:text}]
 const row={lines,evidence}
 for(const type of ['MAP','SOCIETY'] as const){
  const r=request(type)
  r.entityTarget!.evidenceOptions=evidence
  assert.match(importAiPrompt(r),/"lines":\[/)
  const g=bridge(r,{artifacts:[{lines,evidence:[{optionIndex:0}]}]})
  const a=(await g.result).artifacts![0]
  assert.equal(a.text,lines.join('\n'))
  const multiline={...row,lines:[lines.slice(0,4).join('\n'),...lines.slice(4)]}
  const preserved=(await bridge(r,{artifacts:[multiline]}).result).artifacts![0]
  assert.equal(preserved.text,lines.join('\n'))
  assert.equal(preserved.facts.content,JSON.stringify({text:preserved.text}))
  assert.equal(a.facts.content,JSON.stringify({text:a.text}))
  assert.deepEqual(a.evidence,evidence)
  assert.equal(g.calls,1)
  for(const bad of [{lines:[]},{lines:['','  ']},{lines:[1]},{text:'x'},{facts:{content:{text:'x'}}},{facts:{worldId:'elsewhere'}},{evidence:[{optionIndex:1}]}]){
   await assert.rejects(bridge(r,{artifacts:[{...row,...bad}]}).result)
  }
  await assert.rejects(bridge(r,{artifacts:[row,row]}).result)
  assert.equal((await bridge(r,{artifacts:[{text:markdown,evidence}]}).result).artifacts![0].text,markdown)
 }
 for(const type of ['WORLD_HISTORY','FACTION'] as const)await assert.rejects(bridge(request(type),{artifacts:[row]}).result)
})

test('662 only restore complete single-world replies with up to three excess closers',async()=>{
 const {completeWorldEnvelope}=await import('../../desktop/service/novel-import-json-container')
 const r=request('SOCIETY')
 r.entityTarget!.evidenceOptions=[{unitId:'u',quote:text}]
 const lines=['## 北岸','标记 ]} 与 "引号"']
 const valid=JSON.stringify({artifacts:[{lines,evidence:[{optionIndex:0}]}]})
 for(const tail of [']','}\n]\t}'])assert.equal(completeWorldEnvelope(valid+tail),valid)
 for(const raw of [valid,valid.slice(0,-1),valid+'\u00a0}',valid+'}}}}',valid+valid,valid+'oops}',valid.replace('"lines"', '"lines":[],"lines"')+'}', '{"x":[]}}'])
  assert.equal(completeWorldEnvelope(raw),raw)
 const scheduled:ImportAiRequest={...r,executionBudget:{version:2 as const,characters:80000,maxUnits:300,contextWindow:1048576}}
 const run=(value:string,finishReason:'stop'|'length'='stop',req:ImportAiRequest=scheduled)=>generateImportAiJson(req,
  {userId:'synthetic',resolvedModel:{} as ResolvedModel},new AbortController().signal,importAiPrompt(req),
  {generateText:async()=>({text:value,finishReason,cost:0,promptTokens:0,completionTokens:0})})
 assert.equal((await run(valid+'}')).artifacts![0].text,lines.join('\n'))
 await assert.rejects(run(valid+'}','length'))
 await assert.rejects(run(valid.replace('Index":0','Index":8')+'}'))
 await assert.rejects(run(valid+'}','stop',r))
})

test('663 introduction and map ask for supported details, not padding sparse articles',()=>{
 assert.match(importAiPrompt(container(false)),/跨主题/)
 assert.match(importAiPrompt(request('MAP')),/相对方位/)
 assert.doesNotMatch(importAiPrompt(request('SOCIETY')),/相对方位/)
})

test('663 flat concept retry uses only the selected term, exact evidence and the full standalone explanation',async()=>{
 const r=request('CONCEPT')
 r.instruction='只导入指定设定\n[world-concept-retry-v1]'
 r.entityTarget!.evidenceOptions=[{unitId:'u',quote:text}]
 const row={text:'合成盐湖的概述',explanation:markdown,evidence:[{optionIndex:0}],facts:{reliability:'人物推测',attribution:'旅人'}}
 const head=importAiPrompt(r).split('<novel-import-data>')[0]
 assert.match(head,/"explanation":"/)
 assert.doesNotMatch(head,/concepts|“term”|"term"/u)
 const result=(await bridge(r,{artifacts:[row]}).result).artifacts![0]
 assert.deepEqual(JSON.parse(result.facts.content),{concepts:[{term:'合成盐湖',explanation:markdown}]})
 assert.equal(result.facts.attribution,'旅人')
 assert.deepEqual(result.evidence,[{unitId:'u',quote:text}])
 assert.equal(result.text,row.text)
 for(const fields of [{text:' '},{explanation:' '},{explanation:[]},{name:'另一个术语'},{id:'wrong'},{other:'x'},{content:{}},{concepts:[]},
  {term:'盐湖'},{facts:{content:sample('CONCEPT')}},{facts:{worldId:'other'}},{evidence:[{optionIndex:2}]}]){
  await assert.rejects(bridge(r,{artifacts:[{...row,...fields}]}).result)
 }
 for(const req of [request('CONCEPT'),{...r,instruction:'材料含[world-concept-retry-v1]'},{...request('MAP'),instruction:r.instruction}]){
  await assert.rejects(bridge(req,{artifacts:[{...row,evidence:[{unitId:'u',quote:text}]}]}).result)
 }
 await assert.rejects(bridge(r,{artifacts:[row,row]}).result)
 const deep={...model,provider:'deepseek' as const,protocol:'openai' as const,modelId:'deepseek-flash',endpoint:'https://api.deepseek.com',contextWindow:1048576}
 const req:ImportAiRequest={...r,models:{text:deep},executionBudget:{version:2 as const,contextWindow:1048576,characters:80000,maxUnits:300}}
 let shape=''
 const generate=(raw:string)=>generateImportAiJson(req,{userId:'synthetic',resolvedModel:{} as ResolvedModel},new AbortController().signal,importAiPrompt(req),{generateText:async opts=>{
  shape=JSON.stringify(opts.jsonOutputSchema)
  return {text:raw,promptTokens:0,completionTokens:0,cost:0,finishReason:'stop'}
 }})
 const json=JSON.stringify({artifacts:[row]})
 await generate(json)
 assert.match(shape,/explanation/)
 assert.doesNotMatch(shape,/concepts|term/)
 await assert.rejects(generate(json.replace('"explanation":','"explanation":"旧值","explanation":')))
})

const scheduled664={version:2,characters:80000,maxUnits:300,contextWindow:1048576} as const
const deep664={...model,provider:'deepseek' as const,protocol:'openai' as const,modelId:'deepseek-flash',endpoint:'https://api.deepseek.com',contextWindow:1048576}
function run664(r:ImportAiRequest,raw:string,capture?:(shape:unknown)=>void,finishReason='stop'){
 return generateImportAiJson(r,{userId:'synthetic',resolvedModel:{} as ResolvedModel},new AbortController().signal,importAiPrompt(r),
  {generateText:async options=>{capture?.(options.jsonOutputSchema);return {text:raw,promptTokens:0,completionTokens:0,cost:0,finishReason:finishReason as 'stop'}}})
}
test('664 complete per-unit world coverage requests numbered evidence while partial coverage keeps literal quotes',async()=>{
 const r:ImportAiRequest={...container(),executionBudget:scheduled664,models:{text:deep664}}
 const e=intro.evidence[0]
 r.entityTarget!.evidenceOptions=[e]
 const raw=JSON.stringify({artifacts:[{text:markdown,evidence:[{optionIndex:0}]}]})
 const header=()=>importAiPrompt(r).split('<novel-import-data>')[0]
 assert.match(header(),/只用.*optionIndex/)
 assert.doesNotMatch(header(),/自行摘引|自行摘取/)
 assert.match(header(),/2000至3000/)
 const result=await run664(r,raw,shape=>assert.doesNotMatch(JSON.stringify(shape),/unitId/))
 assert.deepEqual(result.artifacts![0].evidence,[e])
 await assert.rejects(run664(r,raw.replace('Index":0','Index":9')))
 r.units.push({...r.units[0],id:'v',text:'合成第二单元',start:text.length,end:text.length+6})
 r.entityTarget!.evidenceOptions=[e,{...e,quote:text.slice(0,10)}]
 assert.match(header(),/自行摘引/)
 await run664(r,raw,shape=>assert.match(JSON.stringify(shape),/unitId/))
 assert.match(importAiPrompt(request('WORLD_HISTORY')),/传闻.*未证实/)
})
test('664 a single map accepts only an intact direct object or a unique compatible envelope',async()=>{
 const r:ImportAiRequest={...request('MAP'),executionBudget:scheduled664,models:{text:deep664}}
 r.entityTarget!.evidenceOptions=[{unitId:'u',quote:text}]
 const head=importAiPrompt(r).split('<novel-import-data>')[0]
 assert.match(head,/单个地图对象/)
 assert.doesNotMatch(head,/自行摘引|自行摘取/)
 const partial={...r,units:[...r.units,{...r.units[0],id:'v',text:'另一地点',start:text.length,end:text.length+4}]}
 assert.match(importAiPrompt(partial),/自行摘取/)
 assert.match(head,/1000至1600/)
 const lines=['## 区域','','  方向','| 城区 | 位置 |','|---|---|','| 北岸 | 东 |','两行\n正文']
 const value={lines,evidence:[{optionIndex:0}],facts:{reliability:'人物推测',attribution:'向导'}}
 const raw=JSON.stringify(value),wrap=(x:string)=>'{"artifacts":['+x+']}'
 for(const data of [raw,wrap(raw),raw+'}',wrap(raw)+'}',raw.replace('\\n','\n'),wrap(raw.replace('\\n','\n'))]){
  const a=(await run664(r,data,shape=>assert.doesNotMatch(JSON.stringify(shape),/artifacts|unitId/))).artifacts![0]
  assert.equal(a.text,lines.join('\n'))
  assert.equal(a.facts.content,JSON.stringify({text:a.text}))
  assert.equal(a.facts.attribution,'向导')
  assert.deepEqual(a.evidence,[{unitId:'u',quote:text}])
 }
 const malformed=[JSON.stringify({...value,facts:'{"worldId":"wrong","worldId":"world"}'}),
  raw.replace('"lines":','"li\\u006ees":[],"lines":'),raw.replace('向导','向\n导'),raw.replace('Index":0','Index":1'),
  raw.replace('\\n','\\x'),raw.replace('"facts":{','"facts":{"worldId":"wrong",'),raw.replace('"lines":','"text":"y","lines":'),
  raw.replace('"lines":','"extra":"x","lines":'),raw.replace('"evidence":','"missing":'),raw.slice(0,-3)]
 for(const bad of malformed)for(const data of [bad,wrap(bad)])await assert.rejects(run664(r,data))
 for(const data of [raw+raw,wrap(raw+','+raw),wrap(raw).replace('"artifacts":','"other":[],"artifacts":'),raw+'} note'])await assert.rejects(run664(r,data))
 await assert.rejects(run664(r,raw,undefined,'length'))
 await assert.rejects(run664({...r,executionBudget:undefined},raw))
 const society={...request('SOCIETY'),executionBudget:scheduled664}
 society.entityTarget!.evidenceOptions=r.entityTarget!.evidenceOptions
 assert.equal((await run664(society,raw)).artifacts![0].facts.settingType,'SOCIETY')
 const noNative={...r,models:{text:{...deep664,endpoint:'https://test.invalid'}}}
 await run664(noNative,raw,shape=>assert.equal(shape,undefined))
})

test('665 scheduled concepts retain ordered pairs, complete legacy rows and reject ambiguous payloads',async()=>{
 const r:ImportAiRequest={...request('CONCEPT'),executionBudget:scheduled664,models:{text:deep664}}
 r.entityTarget!.evidenceOptions=[{unitId:'u',quote:text}]
 const pairs=[['盐湖',markdown],['渡船','第一行\n\n**次行**']]
 const obj=pairs.map(([term,explanation])=>({term,explanation}))
 const pack=(concepts:unknown)=>JSON.stringify({artifacts:[{concepts,text:'概述',evidence:[{optionIndex:0}]}]})
 assert.match(importAiPrompt(r),/二元数组/)
 for(const value of [pairs,obj]){
  const a=(await run664(r,pack(value),shape=>assert.match(JSON.stringify(shape),/"maxItems":2/))).artifacts![0]
  assert.deepEqual(JSON.parse(a.facts.content),{concepts:obj})
  assert.equal(a.text,'概述')
 }
 for(const bad of [[],[pairs[0],obj[1]],[['盐湖','   ']],[['盐湖','解释','来源']],[['盐湖',{text:'注'}]],[{...obj[0],extra:1}]]){
  await assert.rejects(run664(r,pack(bad)))
 }
 await assert.rejects(run664(r,pack(pairs).replace('"concepts":','"facts":'+JSON.stringify('{"worldId":"wrong","worldId":"world"}')+',"concepts":')))
 for(const raw of [pack(pairs).replace('"concepts":','"concepts":[],"concepts":'),pack(pairs).replace('Index":0','Index":9'),pack(pairs).slice(0,-1)])await assert.rejects(run664(r,raw))
 await assert.rejects(run664(r,pack(pairs),undefined,'length'))
 await assert.rejects(run664({...r,executionBudget:undefined},pack(pairs)))
})

test('665 evidence-first concepts accept one direct row and keep every citation and ownership check',async()=>{
 const r:ImportAiRequest={...request('CONCEPT'),executionBudget:scheduled664,models:{text:deep664}}
 r.entityTarget!.evidenceOptions=[{unitId:'u',quote:text}]
 const row={text:'概述',concepts:[['盐湖',markdown]],evidence:[{optionIndex:0}]}
 const raw=JSON.stringify(row)
 const head=importAiPrompt(r).split('<novel-import-data>')[0]
 assert.match(head,/\{"evidence":.*"text":.*"concepts":/u)
 assert.doesNotMatch(head,/自行摘引|自行摘取|artifacts/u)
 const obj=[{term:'盐湖',explanation:markdown}]
 for(const concepts of [row.concepts,obj]){
  const a=(await run664(r,JSON.stringify({...row,concepts}),shape=>{
   assert.doesNotMatch(JSON.stringify(shape),/artifacts|unitId/u)
   assert.deepEqual(Object.keys((shape as {properties:object}).properties).slice(0,3),['evidence','text','concepts'])
  })).artifacts![0]
  assert.deepEqual(JSON.parse(a.facts.content),{concepts:obj})
  assert.deepEqual(a.evidence,r.entityTarget!.evidenceOptions)
 }
 const partial={...r,units:[...r.units,{...r.units[0],id:'v',text:'另一地点',start:text.length,end:text.length+4}]}
 assert.match(importAiPrompt(partial),/自行摘引/u)
 await run664(partial,JSON.stringify({...row,evidence:[{unitId:'v',quote:'另一地点'}]}),shape=>assert.match(JSON.stringify(shape),/unitId/u))
 for(const change of [{evidence:undefined},{evidence:[]},{evidence:[{optionIndex:3}]},{artifacts:[row]},{facts:{worldId:'wrong'}},{facts:{content:{concepts:obj}}},{name:'wrong'},{extra:true}]){
  await assert.rejects(run664(r,JSON.stringify({...row,...change})))
 }
 for(const bad of [raw.replace('"evidence":','"evidence":[],"evidence":'),raw+raw,raw.slice(0,-1)])await assert.rejects(run664(r,bad))
 await assert.rejects(run664({...r,executionBudget:undefined},raw))
})

test('665 society accepts a single complete row only, with the same strict ownership and citation checks',async()=>{
 const r:ImportAiRequest={...request('SOCIETY'),executionBudget:scheduled664,models:{text:deep664}}
 r.entityTarget!.evidenceOptions=[{unitId:'u',quote:text}]
 const row={lines:markdown.split('\n'),evidence:[{optionIndex:0}]}
 assert.match(importAiPrompt(r),/单个社会/)
 for(const good of [row,{artifacts:[row]}]){
  const a=(await run664(r,JSON.stringify(good))).artifacts![0]
  assert.equal(a.text,markdown);assert.equal(a.facts.settingType,'SOCIETY')
 }
 for(const bad of [{artifacts:[row,row]},{...row,artifacts:[row]},{...row,facts:{worldId:'other'}},{...row,text:'重复正文'},{...row,evidence:[]}])await assert.rejects(run664(r,JSON.stringify(bad)))
 await assert.rejects(run664({...r,executionBudget:undefined},JSON.stringify(row)))
})

test('666 one evidence-first society text keeps all Markdown and rejects mixed or unverified data',async()=>{
 const r:ImportAiRequest={...request('SOCIETY'),executionBudget:scheduled664,models:{text:deep664}}
 r.entityTarget!.evidenceOptions=[{unitId:'u',quote:text}]
 const body=markdown+'\n\n  有人说“归航”。\n\n~~~mermaid\nflowchart LR\nA[岸] --> B[船]\n~~~'
 const data={evidence:[{optionIndex:0}],text:body}
 const head=importAiPrompt(r).split('<novel-import-data>')[0]
 assert.match(head,/"evidence":.*"text":/u)
 assert.doesNotMatch(head,/\blines\b/u)
 const raw=JSON.stringify(data)
 for(const response of [raw,raw.replaceAll('\\n','\n'),JSON.stringify({artifacts:[data]})]){
  const a=(await run664(r,response,shape=>{
   assert.deepEqual(Object.keys((shape as {properties:object}).properties),['evidence','text','facts'])
  })).artifacts![0]
  assert.deepEqual(a.evidence,r.entityTarget!.evidenceOptions)
  assert.equal(a.text,body)
  assert.deepEqual(JSON.parse(a.facts.content),{text:body})
 }
 for(const change of [{lines:['旧正文']},{artifacts:[data]},{text:' '},{evidence:[{optionIndex:9}]},{facts:{worldId:'other'}},{facts:{content:{text:'其他正文'}}},{x:0}]){
  await assert.rejects(run664(r,JSON.stringify({...data,...change})))
 }
 for(const bad of [raw.replace('text','te\nxt'),raw.replace('"text":','"text":"a","text":'),raw.replace('"text":','"facts":{"attribution":"某\n人"},"text":'),
  raw.replace('\\n','\n\\u0000'),raw.replace('{"optionIndex":0}','{"unitId":"u","quote":"甲\n乙"}'),raw.slice(0,-2)])await assert.rejects(run664(r,bad))
 await assert.rejects(run664({...r,executionBudget:undefined},raw))
 await assert.rejects(run664(r,raw,undefined,'length'))
 const wrapped=(content:string)=>JSON.stringify({artifacts:[{...data,facts:{content}}]})
 await run664(r,wrapped(JSON.stringify({text:body})))
 await assert.rejects(run664(r,wrapped(JSON.stringify({text:'不一致'}))))
 const noWorld=reply('SOCIETY',{text:body},{worldId:undefined})
 await assert.rejects(run664(r,JSON.stringify(noWorld)))
 await assert.rejects(run664(r,wrapped('{"text":"不同","text":'+JSON.stringify(body)+'}')))
 const map={...request('MAP'),executionBudget:scheduled664};map.entityTarget!.evidenceOptions=r.entityTarget!.evidenceOptions
 await assert.rejects(run664(map,raw))
})
test('666 a rich introduction requests specific sections and cross-theme evidence without forcing sparse worlds',()=>{
 const r:ImportAiRequest={...container(),executionBudget:scheduled664}
 r.units=Array.from({length:6},(_,i)=>({...r.units[0],id:'unit'+i,text:'合成河岸和社会制度的变迁。'.repeat(72)}))
 r.entityTarget!.evidenceOptions=r.units.map(u=>({unitId:u.id,quote:'合成河岸'}))
 assert.match(importAiPrompt(r),/每个主题.*具体.*对照表/u)
 assert.doesNotMatch(importAiPrompt(container()),/每个主题.*具体.*对照表/u)
})
