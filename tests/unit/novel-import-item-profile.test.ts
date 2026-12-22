import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createHash} from 'node:crypto'
import {generateImportAiJson,importAiResponseSchema,runImportAi} from '../../desktop/service/novel-import-ai'
import {importMarkdownGuidance,importAiPrompt,serializeImportAiPayload} from '../../desktop/core/novel-import-ai-payload'
import {CHARACTER_RELATION_RULE} from '../../desktop/core/novel-import-protagonist'
import {importNativeMappings} from '../../desktop/core/novel-import-semantic-state'
import {validateImportSemanticArtifact} from '../../desktop/core/novel-import-semantics'
import type {ImportAiRequest,ImportArtifact,ImportModel,ImportUnit} from '../../desktop/shared/novel-import'
import type {ResolvedModel} from '../../src/lib/ai/provider'

/* docs/497–498. Synthetic names only. */
const model:ImportModel={id:'item-text',name:'合成模型',modelId:'synthetic',endpoint:'https://synthetic.invalid/v1',authRevision:1,contextWindow:1048576}
const text='他从抽屉里取出合成铜币，铜币背面刻着一只眼睛。'
const unit:ImportUnit={id:'u-coin',fileId:'f',start:0,end:text.length,text,kind:'body'}
const request:ImportAiRequest={semanticVersion:1,operationId:'item-profile',phase:'analyze',intent:'entity',kind:'item',entityTarget:{id:'i-coin',aliases:[]},entities:[{id:'i-coin',kind:'item',name:'合成铜币'}],units:[unit],artifacts:[],workingRevision:0,models:{text:model,review:{...model,id:'item-review'}},instruction:'只导入id为i-coin的物品'}
const profile={appearance:'背面刻着一只眼睛的铜币',acquisition:'从抽屉里取出',effects:JSON.stringify([{name:'标记',description:'背面的眼睛图案'}]),aliases:JSON.stringify(['铜币']),tags:JSON.stringify(['货币']),reliability:'客观事实'}
const output=(facts:Record<string,string>):{artifacts:ImportArtifact[]}=>({artifacts:[{id:'i-coin',kind:'item',name:'合成铜币',text:'一枚铜币，背面刻着眼睛。',facts,evidence:[{unitId:'u-coin',quote:'合成铜币，铜币背面刻着一只眼睛'}],sourceUnitIds:['u-coin'],origin:'inferred'}]})
// Copied from desktop/service/novel-import-item-recovery.ts IMPORT_ITEM_FACT_GUIDANCE (≤250 characters, not truncated).
const ITEM_GUIDANCE='物品facts只用本次目录允许的键，外键只引用已知同类对象。reliability,attribution,temporalScope,appearance,acquisition,effects,aliases,tags。后三项用原生JSON数组，其余为字符串。effects≤20项，仅含name（字符串≤100字）、description（非空字符串≤2000字）。aliases≤10个非空字符串，每个≤50字，tags≤8个，每个≤20字。未知省略，保留有据内容'
/** The real generation bridge with only generateText injected. */
function bridge(outputs:unknown[],r:ImportAiRequest=request){
 let calls=0;const prompts:string[]=[]
 const result=runImportAi(r,new AbortController().signal,{resolve:async role=>r.models[role]!,assert:async()=>{},generate:async(input,_model,signal,prompt)=>generateImportAiJson(input,{userId:'item-synthetic-user',resolvedModel:{} as ResolvedModel,maxNetworkRetries:0},signal,prompt,{generateText:async options=>{assert.ok('prompt' in options);prompts.push(options.prompt);const out=outputs[Math.min(calls++,outputs.length-1)];return {text:JSON.stringify(out),promptTokens:0,completionTokens:0,cost:0,finishReason:'stop'}}})})
 return {result,calls:()=>calls,prompts}
}

test('IC-01: a complete item panel profile survives the real generation bridge unchanged and maps natively',async()=>{
 const b=bridge([output(profile)]),result=await b.result,a=result.artifacts![0];assert.equal(b.calls(),1)
 assert.deepEqual(a.facts,profile);assert.equal(a.text,'一枚铜币，背面刻着眼睛。');assert.ok(!Object.hasOwn(a,'schema'),'the service returns provider values without a schema tag')
 const stored={...a,schema:2 as const},mapped=importNativeMappings([stored]);assert.equal(mapped.projectableIds.length,1);assert.deepEqual(mapped.mappingWarnings,[])
 assert.deepEqual(validateImportSemanticArtifact(stored).profile,{kind:'item',value:{appearance:profile.appearance,acquisition:profile.acquisition,effects:[{name:'标记',description:'背面的眼睛图案'}],aliases:['铜币'],tags:['货币']}})
})
test('IC-02: an invalid effects structure gets one fixed correction; persistent invalid output fails after two generations',async()=>{
 const bad={...profile,effects:JSON.stringify({name:'标记'})}
 const recovered=bridge([output(bad),output(profile)]),result=await recovered.result;assert.equal(recovered.calls(),2);assert.deepEqual(result.artifacts![0].facts,profile)
 const added=recovered.prompts[1].slice(recovered.prompts[0].length),raw=JSON.stringify({name:'标记'})
 assert.ok(added.includes('artifacts.0.facts: '+ITEM_GUIDANCE),'the second generation carries the complete fixed item feedback');assert.ok(!added.includes(raw)&&!added.includes(JSON.stringify(raw).slice(1,-1)),'no provider value is echoed, raw or escaped')
 const persistent=bridge([output(bad)]);await assert.rejects(persistent.result,/模型返回结构不完整（artifacts\.0\.facts）/u);assert.equal(persistent.calls(),2)
})
test('IC-07: a non-panel field such as itemType is corrected in the next generation',async()=>{
 const b=bridge([output({...profile,itemType:'货币'}),output(profile)]),result=await b.result;assert.equal(b.calls(),2);assert.deepEqual(result.artifacts![0].facts,profile)
})
test('IC-03: unknown fields and empty effect descriptions stay rejected',async()=>{
 for(const facts of [{...profile,price:'一便士'},{...profile,effects:JSON.stringify([{name:'标记',description:''}])}])await assert.rejects(bridge([output(facts)]).result)
})
// Pin the current character contract as well as the 668 fixtures. Only the
// relationship shape, label rule and final checklist changed in 690–695.
function sha(input:unknown){
 const r=input as ImportAiRequest
 const hash=(text:string)=>createHash('sha256').update(text).digest('hex')
 const prompt=importAiPrompt(r).replace(importMarkdownGuidance(r),'')
 if(r.kind!=='character'||r.intent!=='entity')return hash(prompt)
 const shape='relationships为[{target,relation,description}]'
 const checklist='每个关系对象只用target、relation和description，target、relation和description均用非空字符串，不添加编号。'
 for(const rule of [shape,CHARACTER_RELATION_RULE,checklist])assert.equal(prompt.split(rule).length,2)
 assert.match(CHARACTER_RELATION_RULE,/1–6个汉字.*记录方.*目标.*不得留空.*本人.*别名.*自身ID/u)
 assert.equal(hash(prompt),r.entityTarget?.evidenceOptions?.length?
  'e767d6823741738c078eaa821af0410654bb3e911ff1d6d933fd61958751510c':
  '9b7abaa5fb5fbd618e8795730ae8c1abe7af9267171ff034f3bf548c8b2fbf5c')
 return hash(prompt.replace(shape,'relationships为[{target,description}]').replace(CHARACTER_RELATION_RULE,'')
  .replace(checklist,'每个关系对象只用target和description两个非空字符串，保留关系说明，不添加编号。'))
}
test('IC-04/IC-05: only item entity prompts gain the panel contract; other prompts keep their baseline bytes',()=>{
 const units=[{id:'u1',fileId:'f',start:0,end:6,text:'合成正文内容',kind:'body'}],base={semanticVersion:1,phase:'analyze',units,artifacts:[],workingRevision:0}
 // docs/650: verify the same baseline after removing only the dedicated Markdown guidance.
 // docs/656: update only selected character and WORLD contracts.
 // docs/668: refresh just the two single-role baselines for prose, biography and field guidance.
 // Other baselines captured from the code before docs/497 (/private/tmp/shakeink-item-493/prompt-baseline.txt).
 assert.equal(sha({...base,intent:'entity',kind:'character',entityTarget:{id:'c-1',aliases:[],roleType:'SUPPORTING'},entities:[{id:'c-1',kind:'character',name:'甲'}]}),'0ef3c040a4ac80df2b2ac02ced8979d503975a25d8de8f499c72d239f616a1c4')
 assert.equal(sha({...base,intent:'entity',kind:'scene',entityTarget:{id:'s-1',aliases:[]},entities:[{id:'s-1',kind:'scene',name:'乙',entityType:'PLACE'}]}),'34cc6a1a30a0cf37c5a0e44fdb9011a180f5e36f0c58390d018afbfa9d365fbd')
 // docs/663: only the selected WORLD prompt gains the supported overview guidance.
 const world={...base,intent:'entity',kind:'world',entityTarget:{id:'w-1',aliases:[]},entities:[{id:'w-1',kind:'world',name:'丙',entityType:'WORLD'}]}
 assert.equal(sha(world),'73634d9deb44e51bb48c69491044eeaeacf7a1cd56e818d431c73630a499fd2d');assert.ok(importAiPrompt(world as unknown as ImportAiRequest).includes('<world-setting-content-contract>'))
 assert.ok(!importAiPrompt({...base,intent:'entity',kind:'item',entityTarget:{id:'i-1',aliases:[]},entities:[{id:'i-1',kind:'item',name:'丁'}]} as unknown as ImportAiRequest).includes('<world-setting-content-contract>'))
 assert.equal(sha({...base,kind:'item'}),'98ad4302db751c286985b39a46abac402b45d6102ff335125ba7f3aed0d7534b')
 // docs/503 2R8: the item roster contract dropped novel-specific example words.
 assert.equal(sha({...base,intent:'roster',kind:'item'}),'c657694e2036f6041b7df558f65bd1ce0889c672064cc6fda791a0c153963ab9')
 const prompt=importAiPrompt(request)
 for(const field of ['appearance','acquisition','effects','aliases','tags'])assert.ok(prompt.includes('"'+field+'"'),field);assert.ok(prompt.includes('<item-native-profile-contract>'))
 // docs/500 supersedes the 498 IC-05 negative: item prompts now use the indexed evidence contract (IE-05).
})
test('IC-04: ordinary item analysis keeps the v1 field table and rejects panel fields',async()=>{
 const {intent:_intent,entityTarget:_target,...ordinary}=request
 await assert.rejects(runImportAi({...ordinary,operationId:'item-ordinary'} as ImportAiRequest,new AbortController().signal,{resolve:async()=>model,assert:async()=>{},generate:async()=>output(profile)}))
})

/* docs/500–501: items use verified quote options with index references. */
const options=[{unitId:'u-coin',quote:'取出合成铜币，铜币背面'},{unitId:'u-coin',quote:'合成铜币，铜币背面刻着一只眼睛'}]
const withOptions:ImportAiRequest={...request,operationId:'item-options',entityTarget:{id:'i-coin',aliases:[],evidenceOptions:options}}
const indexed=(evidence:unknown[])=>{const out=output(profile);(out.artifacts[0] as unknown as {evidence:unknown[]}).evidence=evidence;delete (out.artifacts[0] as {sourceUnitIds?:string[]}).sourceUnitIds;return out}
test('IE-02: an item optionIndex reference resolves to the verified option and the application derives source units',async()=>{
 const b=bridge([indexed([{optionIndex:1}])],withOptions),result=await b.result,a=result.artifacts![0];assert.equal(b.calls(),1)
 assert.deepEqual(a.evidence,[options[1]]);assert.deepEqual(a.sourceUnitIds,['u-coin']);assert.deepEqual(a.facts,profile);assert.equal(a.text,'一枚铜币，背面刻着眼睛。')
})
test('IE-04: out-of-range, fractional, string and mixed option references and invented quotes stay rejected',async()=>{
 for(const evidence of [[{optionIndex:2}],[{optionIndex:0.5}],[{optionIndex:'0'}],[{optionIndex:0,quote:options[0].quote}],[{unitId:'u-coin',quote:'模型虚构的不存在原文'}]])await assert.rejects(bridge([indexed(evidence)],withOptions).result,Error,JSON.stringify(evidence))
})
test('IE-05: the item entity prompt uses the indexed evidence contract without character-only text',()=>{
 const prompt=importAiPrompt(withOptions)
 assert.ok(prompt.includes('<entity-evidence-options-contract>'));assert.ok(prompt.includes('[{optionIndex}]'));assert.ok(prompt.includes('sourceUnitIds由应用'))
 assert.ok(!prompt.includes('<character-import-contract>'));assert.ok(!prompt.includes('<character-native-profile-contract>'));assert.ok(!prompt.includes('角色roleType必须等于entityTarget.roleType'));assert.ok(prompt.includes('<item-native-profile-contract>'))
 const plain=importAiPrompt(request);assert.ok(plain.includes('[{unitId,quote}]'));assert.ok(plain.includes('sourceUnitIds由应用'))
 assert.ok(prompt.includes('每项evidence优先引用提供的optionIndex'));assert.ok(prompt.includes('sourceUnitIds由应用从已核验evidence计算'));// The shared entity and semantic contracts that scene and world prompts also carry mention roleType; only the character output sentence is excluded above.
 // Character updated for docs/668 as above. Scene options keep their bytes (/private/tmp/shakeink-item-493/prompt-baseline-500.txt).
 const u=[{id:'u1',fileId:'f',start:0,end:6,text:'合成正文内容',kind:'body'}],opts=[{unitId:'u1',quote:'合成正文'}],b={semanticVersion:1,phase:'analyze',units:u,artifacts:[],workingRevision:0}
 assert.equal(sha({...b,intent:'entity',kind:'character',entityTarget:{id:'c-1',aliases:[],roleType:'SUPPORTING',evidenceOptions:opts},entities:[{id:'c-1',kind:'character',name:'甲'}]}),'40d943bcd77708ec343a353dbcc6991cb4ea995dcf8ed6331604373d68ed9fbf')
 assert.equal(sha({...b,intent:'entity',kind:'scene',entityTarget:{id:'s-1',aliases:[],evidenceOptions:opts},entities:[{id:'s-1',kind:'scene',name:'乙',entityType:'PLACE'}]}),'48468a945f52526b0f8cd158ceacf563c9e926776ad62a76a3053d9bf7a771ee')
})

test('IE-01: the payload numbers each item option with its 0-based optionIndex',()=>{
 const payload=JSON.parse(serializeImportAiPayload(withOptions)) as {entityTarget:{evidenceOptions:{optionIndex:number;unitId:string;quote:string}[]}}
 assert.deepEqual(payload.entityTarget.evidenceOptions,options.map((o,optionIndex)=>({...o,optionIndex})))
})
test('IE-08: item quote feedback names the item and asks for an option index',async()=>{
 const b=bridge([indexed([{unitId:'u-coin',quote:'模型虚构的不存在原文'}]),indexed([{optionIndex:0}])],withOptions);await b.result
 const added=b.prompts[1].slice(b.prompts[0].length);assert.ok(added.includes('本物品已有核验引用选项'));assert.ok(!added.includes('本角色'))
})

const direct={...profile,aliases:['铜币','带“眼”的币'],tags:['货币','标记'],effects:[{name:'',description:'第一行\n“眼”与\\记号'},{name:'标记',description:'第二行 🪙'}]}
const itemText='## 物品外观\n\n**铜币**的背面刻着眼睛。'
const native=(facts:unknown=direct,extra:Record<string,unknown>={})=>({artifacts:[{...output(profile).artifacts[0],text:itemText,facts,...extra}]})
test('656 selected item generation converts only the three native arrays and preserves old encoding, Markdown and evidence',async()=>{
 const canonical={...profile,aliases:JSON.stringify(direct.aliases),tags:JSON.stringify(direct.tags),effects:JSON.stringify(direct.effects)}
 const spaced={...canonical,effects:JSON.stringify(direct.effects,null,2)}
 assert.equal(importAiResponseSchema(request).safeParse(native()).success,false)
 for(const [facts,expected] of [[direct,canonical],[{...direct,effects:spaced.effects},spaced],[spaced,spaced]]){
  const b=bridge([native(facts)]),a=(await b.result).artifacts![0]
  assert.equal(b.calls(),1);assert.deepEqual(a.facts,expected)
  assert.equal(a.id,request.entityTarget!.id);assert.equal(a.text,itemText)
  assert.deepEqual(a.evidence,output(profile).artifacts[0].evidence);assert.deepEqual(a.sourceUnitIds,[unit.id])
  const stored={...a,schema:2 as const}
  assert.deepEqual(importNativeMappings([stored]).mappingWarnings,[])
  assert.deepEqual(validateImportSemanticArtifact(stored).profile,{kind:'item',value:{appearance:profile.appearance,acquisition:profile.acquisition,aliases:direct.aliases,tags:direct.tags,effects:direct.effects}})
 }
 const exact={aliases:Array(10).fill('𠮷'.repeat(50)),tags:Array(8).fill('甲'.repeat(20)),effects:Array(20).fill({name:'甲'.repeat(100),description:'乙'.repeat(2000)})}
 const matching=bridge([native(exact)]);assert.deepEqual(JSON.parse((await matching.result).artifacts![0].facts.aliases),exact.aliases);assert.equal(matching.calls(),1)
})
test('656 item correction accepts native arrays and verified option references on the next response and fresh retry',async()=>{
 const malformed=native({...direct,effects:[{name:'合成错误标志',description:''}]})
 const corrected=native(direct,{evidence:[{optionIndex:1}],sourceUnitIds:undefined})
 for(const replies of [[malformed,corrected],[corrected]]){
  const b=bridge(replies,withOptions),a=(await b.result).artifacts![0]
  assert.equal(b.calls(),replies.length);assert.deepEqual(a.evidence,[options[1]]);assert.deepEqual(a.sourceUnitIds,[unit.id])
  assert.deepEqual(JSON.parse(a.facts.effects),direct.effects)
  if(replies.length>1){
   const feedback=b.prompts[1].slice(b.prompts[0].length)
   assert.ok(feedback.includes(ITEM_GUIDANCE));assert.ok(!feedback.includes('合成错误标志'))
  }
 }
})
test('656 item generation blocks clipped arrays, malformed effects, prototypes, unsupported facts, wrong targets and false quotes',async()=>{
 const effect=direct.effects[0]
 for(const bad of [{aliases:['']},{aliases:[1]},{tags:[null]},{tags:[['甲']]},{aliases:Array(11).fill('甲')},{tags:Array(9).fill('甲')},
  {tags:['甲'.repeat(21)]},{aliases:['甲'.repeat(51)]},{tags:JSON.stringify(Array(9).fill('超限'))},
  {effects:Array(21).fill(effect)},{effects:[{...effect,name:'甲'.repeat(101)}]},{effects:[{...effect,description:'甲'.repeat(2001)}]},
  {effects:[{name:'无说明'}]},{effects:[{description:'缺少键'}]},{effects:[{...effect,description:'  '}]},{effects:[{...effect,extra:1}]},
  {effects:[{...effect,['__proto__']:'非法'}]},{effects:'[{"name":"甲","name":"乙","description":"合成"}]'},
  {effects:[{...effect,description:['嵌套']}]},{effects:[JSON.stringify(effect)]},{['__proto__']:'非法'},{constructor:'非法'},
  {price:'非法'},{appearance:['不转文本']},{acquisition:{text:'地点'}},{sceneId:'不存在的地点'}]){
  await assert.rejects(bridge([native({...direct,...bad})]).result,Error,JSON.stringify(Object.keys(bad)))
 }
 for(const extra of [{id:'wrong'},{name:'别的物品'},{kind:'character'},{origin:'source'},{sourceUnitIds:['捏造的来源']},
  {evidence:[{unitId:unit.id,quote:'原文没有'}]},{evidence:[]},{unknown:1}]){
  await assert.rejects(bridge([native(direct,extra)]).result,Error,JSON.stringify(Object.keys(extra)))
 }
 await assert.rejects(bridge([{artifacts:[...native().artifacts,...native().artifacts]}]).result)
 await assert.rejects(bridge([native()],{...request,intent:undefined,entityTarget:undefined}).result)
 await assert.rejects(bridge([native()],{...request,intent:'roster',entityTarget:undefined}).result)
})
