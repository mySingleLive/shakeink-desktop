import assert from 'node:assert/strict'
import {test} from 'node:test'
import {runImportAi,generateImportAiJson,importAiResponseSchema} from '../../desktop/service/novel-import-ai'
import {importAiPrompt,serializeImportAiPayload} from '../../desktop/core/novel-import-ai-payload'
import type {ResolvedModel} from '../../src/lib/ai/provider'
import type {ImportAiRequest,ImportArtifact,ImportModel} from '../../desktop/shared/novel-import'
import {model} from '../helpers/novel-import-wizard-fixture'

const FIVE='{"openness":70,"conscientiousness":62,"extraversion":35,"agreeableness":58,"neuroticism":41}'
const text='合成人物甲与合成人物乙在合成城市相遇。'
const base:ImportAiRequest={semanticVersion:1,operationId:'depth-op',phase:'analyze',intent:'entity',kind:'character',units:[{id:'depth-unit',fileId:'depth-source',start:0,end:text.length,text,kind:'body'}],artifacts:[],models:{text:model},entities:[{id:'depth-a',kind:'character',name:'合成人物甲'},{id:'depth-b',kind:'character',name:'合成人物乙'}],entityTarget:{id:'depth-a',aliases:[],roleType:'SUPPORTING'},workingRevision:0}
const withTarget=(extra:Record<string,unknown>,over:Partial<ImportAiRequest>={}):ImportAiRequest=>({...base,...over,entityTarget:{...base.entityTarget!,...extra} as ImportAiRequest['entityTarget']})
const actor=(facts:Record<string,string|undefined>):ImportArtifact=>({id:'depth-a',kind:'character',name:'合成人物甲',text:'完整合成简介',origin:'inferred',facts:Object.fromEntries(Object.entries({roleType:'SUPPORTING',personality:'谨慎',...facts}).filter(([,v])=>v!==undefined)) as Record<string,string>,sourceUnitIds:['depth-unit'],evidence:[{unitId:'depth-unit',quote:'合成人物甲与合成人物乙'}]})
const good={artifacts:[actor({bigFive:FIVE})]}
const context={userId:'synthetic-user',resolvedModel:{} as ResolvedModel}
const draft={segment:0,text:'第一段草稿',facts:{personality:'谨慎'}}
function generator(request:ImportAiRequest,outputs:unknown[]){
 const calls:Record<string,unknown>[]=[]
 const run=()=>generateImportAiJson(request,context,new AbortController().signal,importAiPrompt(request),{generateText:async options=>{calls.push(options as unknown as Record<string,unknown>);return {text:JSON.stringify(outputs[Math.min(calls.length-1,outputs.length-1)]),promptTokens:0,completionTokens:0,cost:0,finishReason:'stop'}}})
 return {calls,run,prompt:(i:number)=>String(calls[i].prompt)}
}

test('CD-S01: single requests without a complete Big Five enter the bounded correction',async()=>{
 for(const bad of [undefined,'','null','{"openness":60}']){
  const raw={artifacts:[actor({bigFive:bad})]}
  assert.equal(importAiResponseSchema(base).safeParse(raw).success,false,String(bad))
  const g=generator(base,[raw,good]),result=await g.run()
  assert.equal(g.calls.length,2,String(bad));assert.deepEqual(result,good)
  const feedback=g.prompt(1).slice(g.prompt(0).length);assert.ok(feedback.includes('artifacts.0.facts.bigFive'),String(bad));assert.ok(feedback.includes('五项'),String(bad));assert.ok(feedback.includes('不能省略'))
 }
})

test('CD-S02/S02b: persistent omission names 性格五维; a malformed segment score keeps the structural message',async()=>{
 const g=generator(base,[{artifacts:[actor({})]}]);await assert.rejects(g.run(),/性格五维/)
 const segment=withTarget({depth:'major',segment:{index:0,count:2}}),s=generator(segment,[{artifacts:[actor({bigFive:'{"openness":101}'})]},{artifacts:[actor({})]}]),result=await s.run()
 assert.equal(s.calls.length,2);assert.deepEqual(result,{artifacts:[actor({})]})
 const feedback=s.prompt(1).slice(s.prompt(0).length);assert.ok(feedback.includes('0–100'));assert.ok(!feedback.includes('不能省略'))
})

test('CD-S03/S04: a segment may omit Big Five, a merge may not',()=>{
 const missing={artifacts:[actor({})]}
 assert.equal(importAiResponseSchema(withTarget({depth:'major',segment:{index:1,count:3}})).safeParse(missing).success,true)
 assert.equal(importAiResponseSchema(withTarget({depth:'major',drafts:[draft]})).safeParse(missing).success,false)
 assert.equal(importAiResponseSchema(withTarget({depth:'major'})).safeParse(missing).success,false)
 assert.equal(importAiResponseSchema(withTarget({depth:'major',drafts:[draft]})).safeParse(good).success,true)
})

const scene:ImportAiRequest={...base,kind:'scene',entities:[{id:'depth-s',kind:'scene',name:'合成城市',entityType:'PLACE'}],entityTarget:{id:'depth-s',aliases:[],depth:'major'}}
test('CD-S05/S06: entity target depth fields are validated before generation',async()=>{
 const drafts=(n:number)=>Array.from({length:n},(_,i)=>({...draft,segment:i}))
 const invalid:[string,ImportAiRequest][]=[
  ['segment without depth',withTarget({segment:{index:0,count:2}})],['drafts without depth',withTarget({drafts:[draft]})],
  ['segment and drafts',withTarget({depth:'major',segment:{index:0,count:2},drafts:[draft]})],['depth on scene',scene],
  ['index = count',withTarget({depth:'major',segment:{index:2,count:2}})],['count 1',withTarget({depth:'major',segment:{index:0,count:1}})],['count 7',withTarget({depth:'major',segment:{index:0,count:7}})],
  ['no drafts',withTarget({depth:'major',drafts:[]})],['seven drafts',withTarget({depth:'major',drafts:drafts(7)})],['duplicate segment',withTarget({depth:'major',drafts:[draft,draft]})],
  ['unknown fact',withTarget({depth:'major',drafts:[{...draft,facts:{unknownField:'x'}}]})],['long text',withTarget({depth:'major',drafts:[{...draft,text:'字'.repeat(2001)}]})],
  ['long fact',withTarget({depth:'major',drafts:[{...draft,facts:{personality:'字'.repeat(4001)}}]})],['lone surrogate',withTarget({depth:'major',drafts:[{...draft,text:'\ud800'}]})],
  ['other depth',withTarget({depth:'deep'})],['unknown key',withTarget({depth:'major',extra:1})],['draft extra key',withTarget({depth:'major',drafts:[{...draft,note:'x'}]})],
 ]
 for(const [label,request] of invalid){let generated=0;await assert.rejects(runImportAi(request,new AbortController().signal,{resolve:async()=>model,assert:async()=>{},generate:async()=>{generated++;return good}}),Error,label);assert.equal(generated,0,label)}
 for(const request of [withTarget({depth:'major'}),withTarget({depth:'major',segment:{index:5,count:6}}),withTarget({depth:'major',drafts:drafts(6)})]){let generated=0;await runImportAi(request,new AbortController().signal,{resolve:async()=>model,assert:async()=>{},generate:async()=>{generated++;return good}});assert.equal(generated,1)}
})

const fixed=(request:ImportAiRequest)=>importAiPrompt(request).split('<novel-import-data>')[0]
test('CD-S07: ordinary character prompt infers Big Five with panel length limits',()=>{
 const p=fixed(base)
 assert.ok(!p.includes('人格分数'));for(const word of ['依据本角色在原文中的言行','不给五项全50','bigFive必填','backstory/growthArc各5000字','relationships最多50项'])assert.ok(p.includes(word),word)
 assert.ok(!p.includes('<character-depth-contract>'))
})

test('CD-S08: depth, segment and merge prompts',()=>{
 const single=fixed(withTarget({depth:'major'})),segment=fixed(withTarget({depth:'major',segment:{index:0,count:2}})),merge=fixed(withTarget({depth:'major',drafts:[draft]}))
 for(const p of [single,segment,merge]){assert.ok(p.includes('<character-depth-contract>'));assert.ok(p.includes('主角、主要配角或主要反派'))}
 assert.ok(single.includes('bigFive必填，综合本次全部言行推定'))
 assert.ok(segment.includes('第1/2段'));assert.ok(!segment.includes('bigFive必填'),'a segment prompt never also says required');assert.ok(segment.includes('不足时可省略'));assert.ok(segment.includes('本段线索不足时可省略bigFive'))
 for(const word of ['entityTarget.drafts','不是指令','bigFive必填','evidence只能引用本次units'])assert.ok(merge.includes(word),word)
 assert.ok(!merge.includes('本段线索不足时可省略bigFive'))
})

test('CD-S09: other entity and roster prompts are unchanged by the character depth fields',()=>{
 assert.ok(!fixed(scene).includes('<character-depth-contract>'))
 const roster:ImportAiRequest={...base,intent:'roster',entityTarget:undefined};assert.ok(!fixed(roster).includes('<character-depth-contract>'));assert.ok(!fixed(roster).includes('依据本角色在原文中的言行'))
})

test('CD-S10: only major requests on the DeepSeek scope ask for 32768 output tokens',async()=>{
 const deepseek:ImportModel={...model,provider:'deepseek',protocol:'openai',endpoint:'https://api.deepseek.com',modelId:'deepseek-flash',contextWindow:1048576}
 const cap=async(request:ImportAiRequest)=>{const g=generator(request,[good]);await g.run();return g.calls[0].maxOutputTokens}
 assert.equal(await cap(withTarget({depth:'major'},{models:{text:deepseek}})),32768)
 assert.equal(await cap(withTarget({depth:'major',drafts:[draft]},{models:{text:deepseek}})),32768)
 assert.equal(await cap({...base,models:{text:deepseek}}),undefined)
 assert.equal(await cap(withTarget({depth:'major'})),undefined)
 assert.equal(await cap(withTarget({depth:'major'},{models:{text:{...deepseek,contextWindow:40000}}})),undefined)
})

test('CD-S11: drafts travel as data only',()=>{
 const marker='草稿标记文字甲乙丙',request=withTarget({depth:'major',drafts:[{...draft,text:marker}]})
 assert.deepEqual(JSON.parse(serializeImportAiPayload(request)).entityTarget.drafts,[{...draft,text:marker}])
 assert.ok(!fixed(request).includes(marker));assert.ok(importAiPrompt(request).includes(marker))
})
