import assert from 'node:assert/strict'
import {test} from 'node:test'
import {importAiPrompt} from '../../desktop/core/novel-import-ai-payload'
import {importCharacterWriting} from '../../desktop/core/novel-import-biography'
import {generateImportAiJson} from '../../desktop/service/novel-import-ai'
import {importBudgetProfile} from '../../desktop/core/novel-import-budget-policy'
import type {ImportAiRequest} from '../../desktop/shared/novel-import'
import type {ResolvedModel} from '../../src/lib/ai/provider'
import {model} from '../helpers/novel-import-wizard-fixture'

const source='合成渡客回到渡口。他想到旧日的同伴，不再害怕河水。'
const turns=['失约','离开','遇险','回头','救人','重逢']
const stages=turns.map((name,i)=>({id:String(i),name,description:name+'后他重新审视了自己的承诺，开始寻找失散的旅伴。'}))
const psychology={desires:'渴望回到渡口，修补曾经失去的友谊。',fears:'害怕故人将自己的失约视作背叛。',beliefs:{values:'承诺需要行动。'},motivations:[{items:[{text:'挽回友谊',importance:5}]}]}
const drafts=turns.map((name,segment)=>({segment,text:name,facts:{personality:'他的矛盾在于想接近同伴，但又害怕受到责难。',growthArc:name,arcStages:JSON.stringify([stages[segment]]),desires:psychology.desires,fears:psychology.fears,beliefs:JSON.stringify(psychology.beliefs),motivations:JSON.stringify(psychology.motivations)}}))
const request:ImportAiRequest={
 semanticVersion:1,operationId:'quality',workingRevision:0,phase:'analyze',intent:'entity',kind:'character',
 units:[{id:'u',fileId:'f',start:0,end:source.length,text:source,kind:'body'}],artifacts:[],models:{text:model},
 executionBudget:{version:2,...importBudgetProfile(model.contextWindow,2)},
 entities:[{id:'a',name:'合成渡客',kind:'character'}],
 entityTarget:{id:'a',aliases:[],depth:'major',roleType:'PROTAGONIST',drafts},
}
const personality=turns.map((name,i)=>'## '+name+'\n\n**'+name+'**的决定改变了他与同伴的关系。'+
  ['失约让他第一次体会到恐惧。','离开渡口是为了逃避责难。','落水让他体会到同伴的无助。','折返需要克服他对急流的恐惧。','救人的代价是弄丢自己的行李。','当面致歉比辩白来得更难。'][i]+
  '\n\n- 在第'+(i+1)+'次面对旧事时，他的迟疑源于内疚与自尊之间的冲突，对他人看法的担忧也影响了他做出决定的方式。他不愿承认自己在意这段友谊，却反复打听同伴的下落。').join('\n\n')
const profile={roleType:'PROTAGONIST',personality,...psychology,arcStages:stages,growthArc:'他由逃避失约到决定正视过错，最终回到渡口并向同伴坦言。',bigFive:{openness:70,conscientiousness:60,extraversion:20,agreeableness:80,neuroticism:60}}
const response=(facts:object)=>JSON.stringify({artifacts:[{id:'a',name:'合成渡客',kind:'character',origin:'inferred',text:'合成渡客为了弥补旧日失约重返渡口。',facts,evidence:[{unitId:'u',quote:source}]}]})
async function generate(text:string,r=request){
 let calls=0
 try{return await generateImportAiJson(r,{userId:'synthetic',resolvedModel:{} as ResolvedModel},new AbortController().signal,importAiPrompt(r),{generateText:async()=>{
  calls++
  return {text,promptTokens:0,completionTokens:0,cost:0,finishReason:'stop'}
 }})}finally{assert.equal(calls,1)}
}

test('687 P2 protagonist instructions separate detailed final writing from source-bound segment notes',()=>{
 const fixed=(r:ImportAiRequest)=>importAiPrompt(r).split('<novel-import-data>')[0]
 const final=fixed(request),segment=fixed({...request,entityTarget:{...request.entityTarget!,drafts:undefined,segment:{index:0,count:6}}})
 for(const p of [segment,final]){
  assert.match(p,/心理/);assert.match(p,/代价/);assert.match(p,/由应用填写/)
  assert.doesNotMatch(p,/facts.roleType必填|id、name、kind必须逐字|id和name|每项id\/name/)
 }
 assert.match(segment,/第1\/6段/);assert.doesNotMatch(segment,/bigFive必填/)
 assert.match(final,/1300–1700/);assert.doesNotMatch(final,/600–1200/)
 assert.match(final,/dimension,before,after/);assert.match(final,/最后一次/);assert.match(final,/bigFive必填/)
})

test('687 P2 require substantive description, psychology and arc when merging rich drafts',async()=>{
 const item=(await generate(response(profile))).artifacts![0]
 assert.equal(importCharacterWriting(item.name,item.text,item.facts).personality,personality)
 for(const [change,reason] of [
  [{personality:'## 他的性格\n很勇敢。'},/性格/],
  [{personality:('## 反复\n谨慎。\n').repeat(100)},/性格/],
  [{personality:'甲'.repeat(920)+'。'},/性格/],
  [{personality:'谈到故乡，他总会摸一摸那把伞，唯恐他人察觉自己正想念着失散的家人。'.repeat(27)},/性格/],
  [{motivations:[],beliefs:{},desires:'',fears:''},/动机|信念|渴望|恐惧/],
  [{growthArc:''},/成长轨迹/],
  [{arcStages:[]},/成长阶段/],
  [{arcStages:stages.slice(0,1)},/成长阶段/],
  [{arcStages:stages.map(s=>({...s,description:' '}))},/成长阶段/],
 ] as const)await assert.rejects(generate(response({...profile,...change})),reason)
 const sparse={...request,entityTarget:{...request.entityTarget!,drafts:undefined}}
 await generate(response({roleType:'PROTAGONIST',bigFive:profile.bigFive,personality:'他担心失约。'}),sparse)
})
test('687 P1 reject duplicate JSON keys before they can overwrite explicit identity',async()=>{
 await assert.rejects(generate(response(profile).replace('"id":"a"','"id":"other","id":"a"')),/JSON|结构/)
})

test('687 P2 opt into JSON output only on supported scheduled protagonist requests with room',async()=>{
 const deepseek={...model,provider:'deepseek',protocol:'openai',endpoint:'https://api.deepseek.com',modelId:'deepseek-flash'} as const
 for(const [selected,want] of [[deepseek,true],[model,false],[{...deepseek,contextWindow:40000},false]] as const){
  const r={...request,models:{text:selected}}
  let mode=false
  await generateImportAiJson(r,{userId:'synthetic',resolvedModel:{} as ResolvedModel},new AbortController().signal,importAiPrompt(r),{generateText:async options=>{
   mode=!!options.jsonOutputSchema
   return {text:response(profile),promptTokens:0,completionTokens:0,cost:0,finishReason:'stop'}
  }})
  assert.equal(mode,want)
 }
})

test('687 P2 abundant source cannot lose all depth even if segment notes are sparse',async()=>{
 const units=Array.from({length:16},(_,i)=>({...request.units[0],id:i?'u'+i:'u',text:source.repeat(40)+i}))
 const r={...request,units}
 const shell=response({roleType:'PROTAGONIST',bigFive:profile.bigFive,personality})
 for(const extra of [{drafts:undefined},{drafts:drafts.map(d=>({...d,facts:{personality:'谨慎'}}))}]){
  await assert.rejects(generate(shell,{...r,entityTarget:{...r.entityTarget!,...extra}}),/动机|成长/)
 }
 const duplicate=stages.map(s=>({...s,description:stages[0].description}))
 await assert.rejects(generate(response({...profile,arcStages:duplicate})),/成长阶段/)
 const repeated=drafts.map(d=>({...d,facts:{...d.facts,arcStages:JSON.stringify([stages[0]])}}))
 await generate(response({...profile,arcStages:[stages[0]]}),{...request,entityTarget:{...request.entityTarget!,drafts:repeated}})
})

test('687 P2 segment notes keep psychology, chronological consequences and evidence without a second full card',async()=>{
 const r={...request,entityTarget:{...request.entityTarget!,drafts:undefined,segment:{index:1,count:6}}}
 const prompt=importAiPrompt(r).split('<novel-import-data>')[0]
 assert.doesNotMatch(prompt,/arcStages|bigFive|characterId|changes|角色简介/)
 const note={evidence:[{unitId:'u',quote:source}],text:'同行者与故友',personality:'他对当年失约仍耿耿于怀。',growthArc:'渡河救人，消除误解。',desires:'弥补失约',fears:'害怕失去信任'}
 const item=(await generate(JSON.stringify(note),r)).artifacts![0]
 assert.equal(item.facts.growthArc,note.growthArc)
 assert.equal(item.facts.personality,note.personality)
 assert.equal(item.facts.desires,note.desires)
 assert.equal(item.facts.fears,note.fears)
 assert.deepEqual(item.evidence,note.evidence)
 await assert.rejects(generate(JSON.stringify({...note,changes:[]}),r))
 await assert.rejects(generate(JSON.stringify({...note,artifacts:[]}),r))
 await assert.rejects(generate(JSON.stringify({...note,evidence:[{optionIndex:1234}]}),r))
})
test('687 P1 direct final card has no ambiguous wrapper or competing identities',async()=>{
 const row=JSON.parse(response(profile)).artifacts[0]
 const card={text:row.text,facts:row.facts,evidence:row.evidence}
 for(const raw of [JSON.stringify(card),JSON.stringify(card)+'}',response(profile)+'}']){
  const a=(await generate(raw)).artifacts![0]
  assert.equal(a.id,'a')
  assert.deepEqual(JSON.parse(a.facts.arcStages),profile.arcStages)
 }
 for(const raw of [JSON.stringify(card)+'{}',JSON.stringify({...card,changes:[]}),JSON.stringify({...card,id:'other'}),JSON.stringify(card).slice(0,-1)])await assert.rejects(generate(raw))
})

test('687 final prompt supplies one ordered, complete JSON skeleton',()=>{
 const p=importAiPrompt(request).split('<novel-import-data>')[0]
 const data=JSON.parse(p.split('<profile-shape>')[1].split('</profile-shape>')[0])
 assert.deepEqual(Object.keys(data),['evidence','text','facts'])
 const keys=Object.keys(data.facts)
 assert.equal(keys[0],'personality')
 assert.equal(keys.at(-1),'arcStages')
 for(const key of ['desires','fears','beliefs','motivations','bigFive','growthArc','relationships','backstory','abilities'])assert.ok(keys.includes(key))
 assert.equal('changes' in data.facts,false)
 assert.ok(data.facts.arcStages[0].changes)
})

test('687 labeled segment notes allow multiple observations without repeating JSON keys',async()=>{
 const r={...request,entityTarget:{...request.entityTarget!,drafts:undefined,segment:{index:1,count:6}}}
 const notes=[{label:'text',text:'乘船渡河。'},{label:'personality',text:'他从来不肯认错。'},{label:'growthArc',text:'承认过失。'},{label:'personality',text:'最后学会了倾听。'}]
 const row={evidence:[{unitId:'u',quote:source}],notes}
 const a=(await generate(JSON.stringify(row),r)).artifacts![0]
 assert.deepEqual((await generate(JSON.stringify(row)+'}',r)).artifacts![0],a)
 await assert.rejects(generate(JSON.stringify(row)+'{}',r))
 const identified={...row,roleType:'PROTAGONIST',name:'合成渡客',kind:'character',id:'a',origin:'inferred'}
 for(const form of [identified,{artifacts:[row]},{artifacts:[identified]}]){
  assert.deepEqual((await generate(JSON.stringify(form),r)).artifacts![0],a)
 }
 for(const conflict of [{id:'b'},{name:'合成旅伴'},{roleType:'SUPPORTING'},{origin:'source'},{kind:'scene'},{text:'另一份笔记'}]){
  await assert.rejects(generate(JSON.stringify({...identified,...conflict}),r))
 }
 assert.equal(a.text,notes[0].text)
 assert.equal(a.facts.personality,'他从来不肯认错。\n最后学会了倾听。')
 assert.equal(a.facts.growthArc,notes[2].text)
 for(const bad of [{facts:{}},{personality:'冲突'},{notes:[]},{notes:notes.slice(0,1)},{notes:[...notes,{label:'extra',text:'额外'}]},{notes:[...notes,{label:'personality',text:' '} ]},{notes:[...notes,{...notes[0],unknown:1}]},{notes:[...notes,{...notes[1],text:'长'.repeat(2000)}]}]){
  await assert.rejects(generate(JSON.stringify({...row,...bad}),r))
 }
 await assert.rejects(generate(JSON.stringify(row)))
})

test('687/691 long profiles use unambiguous catalog names and preserve all non-self descriptions',async()=>{
 const peer={kind:'character',id:'b',name:'合成旧友'} as const
 const r={...request,entities:[...request.entities!,peer]}
 const links=['合成旧友','未登录的同行者','合成渡客'].map(target=>({target,description:'旅途相遇',relation:'同行者'}))
 const raw=response({...profile,relationships:links})
 const a=(await generate(raw,r)).artifacts![0]
 assert.deepEqual(JSON.parse(a.facts.relationships),[{...links[0],characterId:'b'},links[1]])
 const ambiguous={...r,entities:[...r.entities,{...peer,id:'c'}]}
 assert.deepEqual(JSON.parse((await generate(raw,ambiguous)).artifacts![0].facts.relationships),links.slice(0,2))
 assert.doesNotMatch(importAiPrompt(r).split('<novel-import-data>')[0],/characterId/)
})

test('687 consecutive long inputs end in the correct fixed contract without duplicating source data',async()=>{
 const {serializeImportAiPayload,assertImportFixedPromptReserve}=await import('../../desktop/core/novel-import-ai-payload')
 const segment={...request,entityTarget:{...request.entityTarget!,drafts:undefined,segment:{index:2,count:6}}}
 for(const r of [request,segment]){
  const input={...r,instruction:'synthetic-private'}
  const p=importAiPrompt(input),payload=serializeImportAiPayload(input)
  const tail=p.split('</novel-import-data>').at(-1)!
  assert.ok(p.includes(payload))
  assert.equal(p.split(source).length,2)
  assert.doesNotMatch(tail,/synthetic-private|合成渡客/)
  assertImportFixedPromptReserve(p,payload)
  if(r===segment){
   assert.match(tail,/evidence.*notes.*人物：.*心理：.*转折：/su)
   assert.doesNotMatch(tail,/facts|arcStages|bigFive/)
  }else{
   assert.match(tail,/evidence.*text.*facts.*personality.*心理.*arcStages.*最后/su)
   assert.doesNotMatch(tail,/characterId|notes/)
  }
  for(const other of [{...input,executionBudget:undefined},{...input,entityTarget:{...input.entityTarget!,roleType:'SUPPORTING' as const}}]){
   assert.ok(importAiPrompt(other).endsWith('</novel-import-data>'))
  }
 }
})

test('687 condensed notes keep text after the first separator, map every category and reject ambiguous inputs',async()=>{
 const r={...request,entityTarget:{...request.entityTarget!,drafts:undefined,segment:{index:0,count:6}}}
 const evidence=[{unitId:'u',quote:source}]
 const notes=['人物：渡客说：“说好了：一起走。”','心理:有些怕水。\n但没有退缩。','动机：不想失约','恐惧：急流','转折：弃舟救人。','心理：终于心安。🛶']
 const names=['text','personality','desires','fears','growthArc','personality']
 const english=notes.map((line,i)=>names[i]+':'+line.slice(3))
 const read=async (list:unknown)=> (await generate(JSON.stringify({notes:list,evidence}),r)).artifacts![0]
 const a=await read(notes)
 assert.deepEqual(a,await read(english))
 assert.equal(a.text,notes[0].slice(3))
 assert.equal(a.facts.personality,notes[1].slice(3)+'\n'+notes[5].slice(3))
 for(const i of [2,3,4])assert.equal(a.facts[names[i]],notes[i].slice(3))
 for(const bad of [[],notes.slice(1),notes.slice(0,1),JSON.stringify(notes),...[{},0,'无前缀','：正文','人物外貌：灰衣','心理：  ','__proto__:x','转折：'+'长'.repeat(5000),{label:'text',text:'有冲突'}].map(x=>[...notes,x])]){
  await assert.rejects(read(bad))
 }
 await assert.rejects(generate(JSON.stringify({notes,evidence:[{unitId:'u',quote:'错误的引文'}]}),r))
 await assert.rejects(generate(JSON.stringify({notes,evidence,extra:null}),r))
 await assert.rejects(generate(JSON.stringify({notes,evidence}).replace('{"notes"','{"notes":[],"notes"'),r))
 const p=importAiPrompt(r)
 for(const side of [p.split('<novel-import-data>')[0],p.split('</novel-import-data>')[1]]){
  assert.match(side,/字符串数组.*人物：.*心理：.*动机：.*恐惧：.*转折：/s)
  assert.doesNotMatch(side,/"label"|只含label|只写label/)
 }
})

test('687 preserve 2114-character growth notes and enforce their own combined limit',async()=>{
 const r={...request,entityTarget:{...request.entityTarget!,drafts:undefined,segment:{index:0,count:6}}}
 const body=['人物：沿河谋生。','心理：他想要挽救自己的朋友，仍然害怕河水。']
 const read=async (notes:unknown[])=> (await generate(JSON.stringify({notes,evidence:[{unitId:'u',quote:source}]}),r)).artifacts![0]
 for(const length of [2114,4000,4001,5000,5001]){
  const first='出行🛶',last='途'.repeat(length-first.length-3)+'归家'
  const item=read(['转折：'+first,...body,'转折：'+last])
  if(length>5000)await assert.rejects(item)
  else assert.equal((await item).facts.growthArc,first+'\n'+last)
 }
 await assert.rejects(read([...body,'心理：'+'甲'.repeat(2000)]))
})

test('687 read repeated top-level note arrays only as a complete ordered segment',async()=>{
 const r={...request,entityTarget:{...request.entityTarget!,drafts:undefined,segment:{index:0,count:6}}}
 const first='她说：“好。” 内容里还有 ],"notes":[ 和反斜线\\。'
 const part=(t:string)=>'"notes":'+JSON.stringify([t])
 const evidence='"evidence":'+JSON.stringify([{unitId:'u',quote:source}])
 const one=part('人物：'+first),two=part('心理：她决定留下。'),three=part('心理：她最终离开。')
 const raw='{'+[one,two,evidence,three,two].join(',')+'}'
 for(const input of [raw,raw.replace('"notes"','"no\\u0074es"'),'{'+[one,two,three,two,evidence].join(',')+'}']){
  const a=(await generate(input,r)).artifacts![0]
  assert.equal(a.text,first)
  assert.equal(a.facts.personality,'她决定留下。\n她最终离开。\n她决定留下。')
  assert.deepEqual(a.evidence,[{unitId:'u',quote:source}])
 }
 for(const extra of [evidence,'"evid\\u0065nce":null','"id":"a"','"unknown":true','"notes":[]','"notes":null','"notes":[1]',
  '"notes":[{"label":"personality","text":"额外"}]',part('来源：空'),part('心理：'+'甲'.repeat(2001)),part('心理： ')]){
  await assert.rejects(generate('{'+extra+','+raw.slice(1),r))
 }
 for(const bad of [raw+'}',raw+'{}',raw.slice(0,-1),raw.replace('"unitId":','"unitId":"b","unitId":'),
  raw.replace(source,'伪造的引文'),raw.replace(evidence+',','')])await assert.rejects(generate(bad,r))
 await assert.rejects(generate(raw))
})

test('687 low sampling temperature is scoped to supported Flash protagonist segments',async()=>{
 const flash={...model,provider:'deepseek',protocol:'openai',endpoint:'https://api.deepseek.com',modelId:'deepseek-flash'} as const
 const segment={...request.entityTarget!,drafts:undefined,segment:{index:0,count:6}}
 const ordinary={...segment,roleType:'SUPPORTING' as const}
 for(const [target,selected,expected] of [[segment,flash,0.2],[segment,model,undefined],[segment,{...flash,modelId:'deepseek-v4-pro'},undefined],[ordinary,flash,undefined],[request.entityTarget!,flash,undefined]] as const){
  const r={...request,entityTarget:target,models:{text:selected}}
  const json=response({...profile,roleType:target.roleType})
  let calls=0
  await generateImportAiJson(r,{userId:'synthetic',resolvedModel:{} as ResolvedModel},new AbortController().signal,importAiPrompt(r),{generateText:async opts=>{
   calls++
   assert.equal(opts.temperature,expected)
   return {text:json,promptTokens:0,completionTokens:0,cost:0,finishReason:'stop'}
  }})
  assert.equal(calls,1)
 }
})

test('687 multiple long note arrays budget each turn without losing the middle or silently clipping malformed content',async()=>{
 const r={...request,entityTarget:{...request.entityTarget!,drafts:undefined,segment:{index:2,count:6}}}
 const groups=(lines:string[][])=>'{"evidence":'+JSON.stringify([{unitId:'u',quote:source}])+','+lines.map(list=>'"notes":'+JSON.stringify(list)).join(',')+'}'
 const core=['人物：重返码头','心理：仍有不安。']
 const line=(key:string,n:number)=>'转折：'+key+'开'+('🛶'.repeat(n))+key+'终'
 const mixed=[core.concat(line('甲',1500)),[line('乙',20),'动机：回家'],[line('丙',1400)]]
 const f=(await generate(groups(mixed),r)).artifacts![0].facts
 assert.equal(f.desires,'回家')
 assert.ok(f.growthArc.isWellFormed()&&f.growthArc.length<=4000)
 const rows=f.growthArc.split('\n')
 assert.equal(rows.length,3)
 assert.equal(rows[1],line('乙',20).slice(3))
 for(const [i,k] of [[0,'甲'],[2,'丙']] as const){
  assert.ok(rows[i].startsWith(k+'开')&&rows[i].endsWith(k+'终')&&rows[i].includes('…'))
 }
 const short='心'.repeat(998)
 const full=(await generate(groups([['人物：出发','心理：'+short],['心理：'+'愿'.repeat(1001)]]),r)).artifacts![0]
 assert.equal(full.facts.personality,short+'\n'+'愿'.repeat(1001))
 for(const bad of [[line('甲',2500)],['心理：'+'心'.repeat(2001)],['心理：疲惫\ud83d'],['心理：  '],['假：无效'],['心理：'+'想'.repeat(1200),'心理：'+'选'.repeat(1100)]]){
  await assert.rejects(generate(groups([bad,...mixed]),r))
 }
 await assert.rejects(generate(groups([core,...Array.from({length:800},()=>['心理：不安。'])]),r))
})
