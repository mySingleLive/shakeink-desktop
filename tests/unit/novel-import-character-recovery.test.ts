import assert from 'node:assert/strict'
import {test} from 'node:test'
import {importAiPrompt} from '../../desktop/core/novel-import-ai-payload'
import {validateImportSemanticArtifact} from '../../desktop/core/novel-import-semantics'
import {generateImportAiJson,importAiResponseSchema,runImportAi} from '../../desktop/service/novel-import-ai'
import {importCharacterWriting} from '../../desktop/core/novel-import-biography'
import type {ImportAiRequest} from '../../desktop/shared/novel-import'
import type {ResolvedModel} from '../../src/lib/ai/provider'
import {model} from '../helpers/novel-import-wizard-fixture'

const text='合成甲说，先护送合成乙，再赶回渡口。'
const request:ImportAiRequest={
 semanticVersion:1,operationId:'recovery',phase:'analyze',intent:'entity',kind:'character',
 units:[{id:'u',fileId:'f',start:0,end:text.length,text,kind:'body'}],artifacts:[],models:{text:model},
 entities:[{id:'a',kind:'character',name:'合成甲'},{id:'b',kind:'character',name:'合成乙'}],
 entityTarget:{id:'a',aliases:[],roleType:'SUPPORTING'},workingRevision:0,
}
const five={openness:0,conscientiousness:72,extraversion:25,agreeableness:100,neuroticism:40}
const first={text:'护送同伴',importance:5},second={text:'返回渡口',importance:1}
const beliefs={values:'守信',other:'保留换行\n和引号 “约定”'}
const structured={
 aliases:['船客'],personalityTags:['守信'],motivations:[{items:[first,second]}],beliefs,bigFive:five,
 relationships:[{target:'合成乙',description:'同伴',characterId:'b'}],
 arcStages:[{id:'first',name:'登场',chapterIndex:0,isDebut:true,markers:[{kind:'event',text:'护送'}]}],
}
const profile={roleType:'SUPPORTING',bigFive:JSON.stringify(five)}
const actor={id:'a',kind:'character',name:'合成甲',text:'**护送**',origin:'inferred',sourceUnitIds:['u'],evidence:[{unitId:'u',quote:text}]}
const reply=(facts:unknown,extra:Record<string,unknown>={})=>({artifacts:[{...actor,facts,...extra}]})
const context={userId:'synthetic',resolvedModel:{} as ResolvedModel}
function generated(raw:unknown,input=request){
 let sends=0
 const generate=(signal:AbortSignal,prompt:string)=>generateImportAiJson(input,context,signal,prompt,{generateText:async()=>{
  sends++
  return {text:JSON.stringify(raw),promptTokens:0,completionTokens:0,cost:0,finishReason:'stop'}
 }})
 return {
  get sends(){return sends},
  parse:()=>generate(new AbortController().signal,importAiPrompt(input)),
  run:()=>runImportAi(input,new AbortController().signal,{resolve:async()=>model,assert:async()=>{},generate:async(_r,_m,signal,prompt)=>generate(signal,prompt)}),
 }
}

test('651 character recovery keeps native fields, role and evidence intact on the first generation',async()=>{
 const direct={...profile,...structured},encoded=Object.fromEntries(Object.entries(structured).map(([k,v])=>[k,JSON.stringify(v)]))
 for(const facts of [direct,JSON.stringify(direct)]){
  const raw=reply(facts),g=generated(raw)
  assert.equal(importAiResponseSchema(request).safeParse(raw).success,false,'the canonical response schema still requires string facts')
  const a=(await g.run()).artifacts![0]
  assert.equal(g.sends,1)
  assert.deepEqual(a.facts,{...profile,...encoded})
  assert.deepEqual(a.evidence,actor.evidence);assert.deepEqual(a.sourceUnitIds,actor.sourceUnitIds)
  assert.equal(a.id,actor.id);assert.equal(a.name,actor.name);assert.equal(a.text,actor.text)
  const native=validateImportSemanticArtifact({...a,schema:2}).profile
  assert.ok(native?.kind==='character')
  assert.deepEqual(native.value.bigFive,five)
  assert.deepEqual(native.value.motivations,structured.motivations)
  assert.deepEqual(native.value.beliefs,beliefs)
 }
})

test('651 character recovery only restores missing containers and one redundant encoding layer',async()=>{
 const group={items:[first]}
 for(const motivations of [group,first,[first],JSON.stringify([first]),JSON.stringify(JSON.stringify([group]))]){
  const g=generated(reply({...profile,motivations,beliefs:[beliefs],bigFive:JSON.stringify(profile.bigFive)}))
  const a=(await g.parse()).artifacts![0]
  assert.equal(g.sends,1)
  assert.deepEqual(JSON.parse(a.facts.motivations),[group])
  assert.deepEqual(JSON.parse(a.facts.beliefs),beliefs)
  assert.equal(a.facts.bigFive,profile.bigFive)
 }
 const list=generated(reply({...profile,motivations:[first,second]}))
 assert.deepEqual(JSON.parse((await list.parse()).artifacts![0].facts.motivations),structured.motivations)
 const canonical=reply({...profile,motivations:JSON.stringify([group],null,2),beliefs:JSON.stringify(beliefs,null,2)})
 assert.deepEqual(await generated(canonical).parse(),canonical)
})

test('651 malformed, ambiguous, incomplete or out-of-scope character results still fail closed',async()=>{
 const bad=[
  {motivations:['无重要度']},{motivations:[{text:first.text}]},{motivations:[first,{items:[second]}]},
  {motivations:{...first,extra:'禁止'}},{motivations:[{...first,importance:'5'}]},
  {motivations:[{...first,importance:6}]},{motivations:[{...first,importance:0}]},
  {motivations:Array(9).fill(first)},{motivations:[{...first,text:'长'.repeat(201)}]},
  {beliefs:[beliefs,beliefs]},{beliefs:'守信'},{beliefs:['守信']},{beliefs:{values:['守信']}},
  {beliefs:{other:'长'.repeat(1001)}},{beliefs:{...beliefs,unknown:'禁止'}},
  {bigFive:undefined},{bigFive:{openness:3}},{bigFive:{...five,openness:-1}},{bigFive:{...five,neuroticism:101}},
  {bigFive:{...five,extraversion:21.5}},{bigFive:{...five,openness:'1'}},{bigFive:{...five,unknown:3}},
  {roleType:undefined},{roleType:'PROTAGONIST'},{personalityTags:['']},{age:30},{unknown:'禁止'},{['__proto__']:'禁止'},
  {arcStages:[{name:'缺少标识'}]},{relationships:[{target:'合成乙',description:'同伴',characterId:'unknown'}]},
 ]
 for(const invalid of bad)await assert.rejects(generated(reply({...profile,beliefs,...invalid})).run(),JSON.stringify(invalid))
 const facts={...profile,beliefs}
 for(const extra of [{id:'b'},{name:'别人'},{evidence:[]},{evidence:[{unitId:'u',quote:'缺失的证据'}]},{unknown:1}]){
  await assert.rejects(generated(reply(facts,extra)).run())
 }
 const ordinary={...request,intent:undefined,entityTarget:undefined}
 await assert.rejects(generated(reply(facts),ordinary).parse())
})

test('654 only dedicated character requests prefer native structured facts and pin the selected role',()=>{
 const fixed=importAiPrompt(request).split('<novel-import-data>')[0]
 assert.match(fixed,/facts\.roleType.*"SUPPORTING"/)
 assert.match(fixed,/text.*角色简介.*80字/);assert.match(fixed,/facts\.personality.*人物描述.*Markdown/)
 assert.match(fixed,/原生JSON数组/)
 assert.match(fixed,/"bigFive":\{"openness":整数,"conscientiousness":整数,"extraversion":整数,"agreeableness":整数,"neuroticism":整数\}/)
 assert.match(fixed,/age为字符串/)
 assert.match(fixed,/必需键.*bigFive/)
 assert.doesNotMatch(importAiPrompt({...request,entityTarget:{...request.entityTarget!,depth:'major',segment:{index:0,count:2}}}),/必需键.*bigFive/)
 assert.match(fixed,/原生JSON对象/)
 assert.match(fixed,/"motivations":\[\{"items":\[\{"text":"/)
 assert.match(fixed,/extraversion.*neuroticism/)
 assert.doesNotMatch(fixed,/不能直接返回嵌套值|facts是字符串字典|每个值都必须是字符串|roleType":"PROTAGONIST"/)
 const generic=importAiPrompt({...request,intent:undefined,entityTarget:undefined}).split('<novel-import-data>')[0]
 assert.match(generic,/facts的每个值都必须是字符串/)
 assert.doesNotMatch(generic,/原生JSON数组/)
})

test('654 exact redundant wrappers on complete character facts and motivation groups are reversible',async()=>{
 const canonical={...profile,motivations:[{items:[first]},{items:[second]}],beliefs,bigFive:five}
 for(const facts of [
  JSON.stringify(JSON.stringify(canonical)),[canonical],
  {...canonical,motivations:[[first],[second]],bigFive:[five]},
  {...canonical,motivations:[{items:JSON.stringify([first])},{items:[second]}]},
 ]){
  const g=generated(reply(facts)),artifact=(await g.run()).artifacts![0]
  assert.equal(g.sends,1)
  assert.deepEqual(JSON.parse(artifact.facts.motivations),canonical.motivations)
  assert.deepEqual(JSON.parse(artifact.facts.bigFive),five)
  assert.equal(artifact.facts.roleType,'SUPPORTING')
  assert.deepEqual(artifact.evidence,actor.evidence)
 }
})

test('654 wrapper recovery rejects conflicting, incomplete and unsupported contents without coercion',async()=>{
 for(const facts of [[profile,profile],[{...profile,['__proto__']:'禁止'}],JSON.stringify(JSON.stringify({...profile,roleType:'ANTAGONIST'})),
  {...profile,motivations:[[],[first]]},{...profile,motivations:[[first],second]},
  {...profile,motivations:[{items:JSON.stringify([first]),reason:'禁止'}]},
  {...profile,motivations:[[first], [first,second,{text:'缺少重要度'}]]},
  {...profile,bigFive:[{...five,openness:'50'}]},{...profile,bigFive:[five,five]},
  {...profile,bigFive:[{openness:20}]},{...profile,bigFive:[{...five,neuroticism:101}]},
  {...profile,bigFive:[{...five,['__proto__']:'禁止'}]},JSON.stringify(profile).slice(0,-1)]){
  await assert.rejects(generated(reply(facts)).run())
 }
})

test('654 never lose repeated fact keys when converting a string wrapper',async()=>{
 const bad='{"roleType":"PROTAGONIST","role\\u0054ype":"SUPPORTING","bigFive":'+JSON.stringify(five)+'}'
 await assert.rejects(generated(reply(bad)).run())
 const good={...profile,backstory:'他说："重名":不要误判。'}
 assert.equal((await generated(reply(JSON.stringify(good))).run()).artifacts![0].facts.backstory,good.backstory)
})

test('655 native character prose lists preserve every line through the semantic and panel adapters',async()=>{
 const prose={tastes:['温水、米饭','果干','果干'],habits:['抬手'],abilities:['🚢 驾船','辨认潮汐'],desires:['回家'],fears:['雷雨'],sampleDialogue:['“走吧。”','“明天见。”']}
 const g=generated(reply({...profile,...prose,backstory:'按原样保留\n第二行'}))
 const a=(await g.run()).artifacts![0],native=validateImportSemanticArtifact({...a,schema:2}).profile
 assert.equal(g.sends,1);assert.ok(native?.kind==='character')
 for(const [key,values] of Object.entries(prose)){
  assert.deepEqual(a.facts[key].split('\n'),values)
  assert.equal(native.value[key as keyof typeof prose],a.facts[key])
 }
 assert.equal(a.facts.backstory,'按原样保留\n第二行')
 assert.deepEqual(a.evidence,actor.evidence)
 const exact=['甲'.repeat(498),'乙']
 assert.equal((await generated(reply({...profile,habits:exact})).run()).artifacts![0].facts.habits,exact.join('\n'))
})

test('655 no ambiguous lists, truncation, invented scalar types, or conversion outside the target',async()=>{
 for(const facts of [{habits:[]},{habits:['']},{habits:['好','　']},{habits:['好','\u200b']},{habits:[null]},{habits:[42]},
  {tastes:['一\n二','三']},{abilities:[['甲']]},{abilities:[{text:'甲',score:2}]},{abilities:[true]},
  {tastes:['甲'.repeat(2000),'乙']},{habits:['甲'.repeat(499),'乙']},{habits:['甲'],unknown:'多余'},
  {roleType:['SUPPORTING']},{age:['25']},{characterId:['b']},{reliability:['客观事实']},
  {tastes:['素菜'],bigFive:{...five,openness:101}}]){
  await assert.rejects(generated(reply({...profile,...facts})).run())
 }
 const raw=reply({...profile,abilities:['驾驶']})
 await assert.rejects(generated(raw,{...request,intent:undefined,entityTarget:undefined}).parse())
 await assert.rejects(generated(reply({...profile,abilities:['驾驶']},{origin:'source'})).parse())
})

test('655 prose and structured JSON use distinct contracts and Markdown is confined to the detailed profile',()=>{
 const fixed=importAiPrompt(request).split('<novel-import-data>')[0]
 assert.doesNotMatch(fixed,/解码后|<\/character-check>\\n/)
 assert.match(fixed,/character仅为目录分类名，不能作为facts的键/)
 assert.match(fixed,/tastes.*habits.*abilities.*单个字符串/)
 assert.match(fixed,/## .*\*\*.*列表/)
 assert.match(fixed,/原文.*不虚构/)
})

test('668 character guidance applies to ordinary, legacy, segmented and merged roles, but never to roster requests',()=>{
 const major={...request.entityTarget!,depth:'major' as const}
 for(const r of [request,{...request,entityTarget:{...major,segment:{index:0,count:2}}},
  {...request,entityTarget:{...major,drafts:[{segment:0,text:'合成',facts:{}}]}},
  {...request,intent:undefined,entityTarget:undefined},{...request,semanticVersion:undefined,intent:undefined,entityTarget:undefined}]){
  const prompt=importAiPrompt(r).split('<novel-import-data>')[0]
  assert.match(prompt,/text.*角色简介.*一句.*纯文本.*80字/)
  assert.match(prompt,/facts\.personality.*人物描述.*Markdown.*经历.*关系.*列表.*表格.*引用/)
  assert.doesNotMatch(prompt,/mermaid|仅在简介|完整人物简介|细节写入人物简介|角色的 text 写 Markdown/)
 }
 assert.doesNotMatch(importAiPrompt({...request,intent:'roster',entityTarget:undefined}),/600–1200/)
})

test('668 draft content stays exact and excessive final descriptions request a correction without slicing tables',async()=>{
 const original='合成甲在渡口接应。\r\n\r\n旅途有风，同行者带上了 🧭。'
 const input={...request,entityTarget:{...request.entityTarget!,depth:'major' as const,segment:{index:0,count:2}}}
 const draft=(await generated(reply(profile,{text:original}),input).run()).artifacts![0]
 assert.equal(draft.text,original)
 const table='## 选择\n\n| 人物 | 决定 |\n| --- | --- |\n| 𠮷 | 守候 |'
 const personality=table+'\n'+'甲'.repeat(1997-table.length)+'🧭'
 assert.equal(personality.length,2000)
 assert.equal(importAiResponseSchema(request).safeParse(reply({...profile,personality})).success,true)
 const invalid=importAiResponseSchema(request).safeParse(reply({...profile,personality:personality+'甲'}))
 assert.equal(invalid.success,false)
 assert.match(invalid.error!.issues.map(i=>i.message).join(),/personality.*2000/)
})

test('668 short plain synopsis and detailed profile retain existing prose, evidence boundaries and Unicode',()=>{
 const bio='𠮷安守在渡口，等母亲回家。',more='退潮时，他亲自下水寻找落水的旅人。'
 const body='## 两难\n\n他**怕水**，却始终没有离岸。\n\n- 退潮后先拉紧系绳。'
 const good=importCharacterWriting('𠮷安',bio,{personality:body})
 assert.deepEqual(good,{bio,personality:body})
 for(const summary of [bio+more, '## 过往\n\n**𠮷安**守在渡口，等母亲回家。'+more.repeat(6)]){
  const result=importCharacterWriting('𠮷安',summary,{personality:body})
  assert.equal(result.bio,bio)
  assert.ok(result.personality.includes(body)&&result.personality.includes(more))
  assert.deepEqual(importCharacterWriting('𠮷安',result.bio,{personality:result.personality}),result)
 }
 const partial=importCharacterWriting('𠮷安','𠮷'.repeat(81),{occupation:'船工',habits:'每夜点灯'})
 assert.ok([...partial.bio].length<=80&&partial.bio.isWellFormed())
 assert.match(partial.personality,/每夜点灯/);assert.match(partial.personality,/^## /)
 assert.ok(partial.personality.includes('𠮷'.repeat(81)))
 const sparse=importCharacterWriting('𠮷安',bio,{})
 assert.match(sparse.personality,/^## /)
 assert.ok(sparse.personality.includes(bio))
 assert.doesNotMatch(sparse.personality,/未知|暂无|待补/)
})

test('656 validation feedback asks for the same native JSON as the selected role prompt',()=>{
 for(const facts of [{roleType:'SUPPORTING'},{...profile,beliefs:'{"other":123}'}]){
  const result=importAiResponseSchema(request).safeParse(reply(facts))
  assert.equal(result.success,false)
  const message=result.error!.issues.map(issue=>issue.message).join()
  assert.match(message,/原生JSON/)
  assert.doesNotMatch(message,/解码后|必须为JSON字符串/)
 }
})

test('656 selected role invalid scores and partial profiles require all five scores in feedback',()=>{
 for(const v of [{openness:30},{...five,openness:101}]){
  const result=importAiResponseSchema(request).safeParse(reply({...profile,bigFive:JSON.stringify(v)}))
  assert.equal(result.success,false)
  const msg=result.error!.issues.map(issue=>issue.message).join()
  assert.match(msg,/五项0–100整数/)
  assert.doesNotMatch(msg,/null或对象|可选的/)
 }
})

test('656 segment scores may be entirely omitted, otherwise the complete group is required',()=>{
 const schema=importAiResponseSchema({...request,entityTarget:{...request.entityTarget!,depth:'major',segment:{index:1,count:2}}})
 assert.equal(schema.safeParse(reply({roleType:'SUPPORTING'})).success,true)
 assert.equal(schema.safeParse(reply(profile)).success,true)
 for(const v of [null,{openness:30},{...five,openness:101}]){
  const parsed=schema.safeParse(reply({...profile,bigFive:JSON.stringify(v)}))
  assert.equal(parsed.success,false)
  const msg=parsed.error!.issues.map(issue=>issue.message).join()
  assert.match(msg,/分段可省略整项.*五项0–100整数/)
  assert.doesNotMatch(msg,/不能省略/)
 }
})

test('668 long legacy paragraphs use the remaining space, keeping both details and complete Unicode',()=>{
 const long='## 身份与经历\n\n'+'𠮷'.repeat(1200)
 const over=importCharacterWriting('合成甲',long,{})
 assert.ok(over.personality.length>1900&&over.personality.length<=2000)
 assert.ok(over.personality.isWellFormed());assert.match(over.personality,/^## 身份与经历\n\n𠮷/u)
 const other=importCharacterWriting('合成甲','他是信使。'+'曾护送幼童。'.repeat(350),{personality:'谨慎。'})
 assert.match(other.personality,/谨慎。/u)
 assert.ok(other.personality.length>1900&&other.personality.length<=2000)
 assert.ok(other.personality.endsWith('护送幼童。'))
})

test('668 sparse notes use supported relationships and do not duplicate repeated traits or keep empty headings',()=>{
 const facts={personality:'## 人物描述',abilities:'辨认水路',habits:'辨认水路',relationships:JSON.stringify([{target:'合成乙',description:'曾送他渡江。'}])}
 const result=importCharacterWriting('合成甲','角色简介：- 甲与乙是一对搭档。',facts)
 assert.equal(result.bio,'甲与乙是一对搭档。')
 assert.match(result.personality,/合成乙.*曾送他渡江。/u)
 assert.equal(result.personality.split('辨认水路').length,2)
 assert.doesNotMatch(result.personality,/^## 人物描述$/mu)
 assert.deepEqual(importCharacterWriting('合成甲',result.bio,{...facts,personality:result.personality}),result)
})

test('668 explicit profile labels are fields, not extra cast members, and the original remains available',async()=>{
 const {sourceImportArtifacts}=await import('../../desktop/core/novel-import')
 const text='林舟：\n角色简介：夜间摆渡的船夫。\n人物描述：\n## 选择\n\n为了送**伤员**过江，他冒险出航。'
 const cards=sourceImportArtifacts({semanticVersion:1,files:[{id:'f',name:'角色.md',included:true}],selected:['character'],units:[{id:'u',fileId:'f',kind:'character',start:0,end:text.length,text}]} as never)
 assert.equal(cards.length,1)
 assert.equal(cards[0].text,text)
 const profile=importCharacterWriting(cards[0].name,cards[0].text,cards[0].facts)
 assert.equal(profile.bio,'夜间摆渡的船夫。')
 assert.equal(profile.personality,text.slice(text.indexOf('## 选择')))
})

test('668 publishing a short generated sheet never appends new facts after review',()=>{
 const facts={personality:'谨慎。',habits:'独行',dialogueStyle:'简短',catchphrase:'好',desires:'归乡',fears:'危险'}
 const first=importCharacterWriting('甲','信使。',facts)
 const second=importCharacterWriting('甲',first.bio,{...facts,personality:first.personality})
 assert.deepEqual(second,first)
 assert.equal(first.personality.match(/## 人物侧写/gu)?.length,1)
})

test('669 列表缺少强调且无侧写可补时只加粗已有姓名，保留引语和代码',()=>{
 const bio='渡口的船夫。',name='沈砚'
 const tail='\n\n## 选择\n\n- 他拒绝离港。'
 const story='渡口有一个人叫沈砚，他不肯离开。'
 const formatted=(personality:string)=>importCharacterWriting(name,bio,{personality}).personality
 const source=story+tail
 assert.equal(formatted(source),source.replace(name,'**'+name+'**'))
 assert.equal(formatted(formatted(source)),formatted(source))
 for(const line of ['“沈砚不会离开。”','> 沈砚没有离开。','`沈砚`','[沈砚](https://example.org)','```\n沈砚\n```','“有人来过，\n沈砚还在。”']){
  assert.equal(formatted(line+tail),line+tail)
 }
 assert.equal(formatted(source.padEnd(1997,'雪')),source.padEnd(1997,'雪'))
 assert.equal(formatted(source.padEnd(1996,'雪')).length,2000)
 const said='“她说‘他已走了’，沈砚人呢？”'
 assert.equal(formatted(said+tail),said+tail)
 assert.equal(formatted(said+story+tail),said+formatted(source))
 assert.equal(formatted('沈砚秋今天来了，沈砚仍在渡口。'+tail),'沈砚秋今天来了，**沈砚**仍在渡口。'+tail)
 for(const [short,long] of [['Alex','Alexander'],['阿里','阿里·奥尔森']]){
  const personality=long+'在渡口。'+tail
  assert.equal(importCharacterWriting(short,bio,{personality}).personality,personality)
 }
})

test('668 only rendered emphasis counts and time context is used when no other detail is available',()=>{
 const temporalScope='渡口封冻后的第三天。',bio='渡船上最后一位乘客。'
 const body='## 选择\n\n'+'她守在冰面上。'.repeat(26)+'\n\n- '
 for(const snippet of ['**他说过要留下。**他说完就走。','`**誓言**`']){
  const facts={personality:body+snippet,temporalScope}
  const result=importCharacterWriting('合成乙',bio,facts)
  assert.ok(result.personality.startsWith(facts.personality))
  assert.ok(result.personality.includes('- **时间背景**　'+temporalScope))
  assert.deepEqual(importCharacterWriting('合成乙',bio,{...facts,personality:result.personality}),result)
 }
 for(const personality of [body+'他**拒绝**上船。',body+temporalScope,body+'雪'.repeat(1985-body.length)]){
  assert.equal(importCharacterWriting('合成乙',bio,{personality,temporalScope}).personality,personality)
 }
 const relationships=JSON.stringify([{target:'合成甲',description:'曾借他厚衣服。'}])
 const result=importCharacterWriting('合成乙',bio,{personality:body+'等候。',relationships,temporalScope})
 assert.match(result.personality,/曾借他厚衣服/)
 assert.ok(!result.personality.includes(temporalScope))
})

test('690: keep a generated relationship and its evidence when an optional short name is unusable',async()=>{
 const base=structured.relationships[0]
 for(const relation of ['同伴','',null,'未知','对方记录','合成甲','合成乙','过于冗长的关系名']){
  const rows=[{...base,relation}]
  for(const relationships of [rows,JSON.stringify(rows)]){
   const g=generated(reply({...profile,relationships}))
   const a=(await g.run()).artifacts![0]
   assert.equal(g.sends,1)
   assert.deepEqual(a.evidence,actor.evidence)
   assert.deepEqual(JSON.parse(a.facts.relationships),[{...base,relation:relation==='同伴'?'同伴':''}])
  }
 }
})
