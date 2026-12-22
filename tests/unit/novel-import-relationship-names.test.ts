import assert from 'node:assert/strict'
import {test} from 'node:test'
import {importBudgetProfile} from '../../desktop/core/novel-import-budget-policy'
import {generateImportAiJson,runImportAi} from '../../desktop/service/novel-import-ai'
import {completeImportRelationships} from '../../desktop/service/novel-import-relationship-names'
import type {ImportAiRequest} from '../../desktop/shared/novel-import'
import type {ResolvedModel} from '../../src/lib/ai/provider'
import {model} from '../helpers/novel-import-wizard-fixture'

const text='合成甲护送合成乙穿过河谷。合成乙也曾救下合成甲。'
const request:ImportAiRequest={
 semanticVersion:1,phase:'analyze',intent:'entity',kind:'character',operationId:'synthetic',
 workingRevision:0,models:{text:model},executionBudget:{version:2,...importBudgetProfile(model.contextWindow,2)},
 artifacts:[],units:[{id:'u',fileId:'f',start:0,end:text.length,text,kind:'body'}],
 entities:[{id:'a',name:'合成甲',kind:'character'},{id:'b',name:'合成乙',kind:'character'}],
 entityTarget:{id:'a',aliases:['甲船夫'],roleType:'SUPPORTING'}
}
const link={target:'合成乙',characterId:'b',description:'合成甲护送合成乙穿过河谷。'}
const named={...link,relation:'船夫',description:'不该重发的介绍'}
const actor={id:'a',kind:'character',name:'合成甲',text:'前往渡口。',origin:'inferred',sourceUnitIds:['u'],evidence:[{unitId:'u',quote:text}]}
function run(rows:object[],answer:(index:number,prompt:string)=>unknown,opts:{finish?:string;abort?:AbortController;input?:ImportAiRequest;assertModel?:()=>Promise<void>}={}){
 const input=opts.input??request
 const facts={roleType:'SUPPORTING',relationships:JSON.stringify(rows),bigFive:JSON.stringify({openness:20,conscientiousness:50,extraversion:40,agreeableness:80,neuroticism:66})}
 const calls:string[]=[]
 const signal=opts.abort?.signal??new AbortController().signal
 const result=runImportAi(input,signal,{resolve:async()=>input.models.text,assert:opts.assertModel??(async()=>{}),generate:async(r,_m,s,prompt,options)=>
  generateImportAiJson(r,{...options,userId:'synthetic',resolvedModel:{} as ResolvedModel},s,prompt,{generateText:async options=>{
   const i=calls.length
   const body=i===0?{artifacts:[{...actor,facts,evidence:[{unitId:'u',quote:input.units[0].text}]}]}:answer(i,String('prompt' in options?options.prompt:''))
   calls.push(options.action)
   return {text:typeof body==='string'?body:JSON.stringify(body),promptTokens:0,completionTokens:0,cost:0,finishReason:i&&opts.finish?opts.finish:'stop'}
  }})
 })
 return {calls,result:result.then(out=>out.artifacts![0])}
}

test('691: repair only missing names by their original one-based slots, keeping duplicate targets and direction',async()=>{
 const rows=[named,link,{...link,relation:'未知',description:'合成乙救下合成甲。'},{target:'合成甲',description:'自身说明',relation:'同事'}, {...link,relation:'',description:'二人是同事。'}]
 const {result,calls}=run(rows,(_i,prompt)=>{
  assert.match(prompt,/记录方/);assert.match(prompt,/护送/);assert.doesNotMatch(prompt,/不该重发|自身说明|二人是同事/)
  return {labels:[{id:3,relation:'获救者'},{id:2,relation:'护送者'}]}
 })
 const card=await result
 assert.deepEqual(calls,['novel.import.analyze','novel.import.relationships'])
 assert.deepEqual(JSON.parse(card.facts.relationships),[named,{...link,relation:'护送者'},{...rows[2],relation:'获救者'},{...rows[4],relation:'同事'}])
 assert.deepEqual(card.evidence,actor.evidence)
 assert.equal(card.text,actor.text)
})
test('691: do not call the model again for complete names, certain reciprocal labels or character segments',async()=>{
 for(const input of [request,{...request,entityTarget:{...request.entityTarget!,depth:'major' as const,segment:{index:0,count:2}}}]){
  const raw=[named,{...link,description:'同伴'}]
  const {result,calls}=run(raw,()=>assert.fail('unexpected second generation'),{input})
  const rows=JSON.parse((await result).facts.relationships)
  assert.deepEqual(rows[0],named);assert.equal(rows[1].relation,input.entityTarget?.segment?undefined:'同伴')
  assert.equal(calls.length,1)
 }
})
test('691: a missing description requires supplied evidence, not a manufactured label',async()=>{
 const {result}=run([{...link,description:''}],(_i,prompt)=>{
  assert.match(prompt,/护送合成乙/);return {labels:[{id:1,relation:'护送者'}]}
 })
 assert.deepEqual(JSON.parse((await result).facts.relationships),[{...link,description:'',relation:'护送者'}])
 const absent=run([{target:'路人丙',description:''}],()=>assert.fail('no source for this target'))
 await assert.rejects(absent.result,/人物关系/);assert.equal(absent.calls.length,1)
})
test('691: fail the role atomically on a malformed or partial label reply',async()=>{
 const first={id:1,relation:'护送者'},second={id:2,relation:'同伴'}
 for(const labels of [[first],[first,first],[first,{...second,id:3}],[first,{...second,target:'其他人'}],
  ...['相关者','关系人','相关人物','未知','当事人','有关系','合成甲','合成乙','', '七个字的关系名词'].map(relation=>[first,{id:2,relation}])]){
  const {result,calls}=run([link,link],()=>({labels}))
  await assert.rejects(result,/人物关系/);assert.equal(calls.length,3)
 }
 await assert.rejects(run([link],()=>'{"labels":[{"id":1,"relation":"好友","relation":"同伴"}]}').result,/人物关系/)
 await assert.rejects(run([link],()=>({labels:[first]}),{finish:'length'}).result,/人物关系/)
})
test('691: later-batch failure and cancellation never yield partial names',async()=>{
 const rows=Array.from({length:9},()=>link)
 const {result,calls}=run(rows,i=>({labels:i===1?rows.slice(0,8).map((_,index)=>({id:index+1,relation:'护送者'})):[]}))
 await assert.rejects(result,/人物关系/);assert.equal(calls.length,4)
 const abort=new AbortController()
 const cancelled=run(rows,()=>{abort.abort();return {labels:[]}},{abort})
 await assert.rejects(cancelled.result,{name:'AbortError'})
 assert.equal(cancelled.calls.length,2)
})

test('691: recheck model authorization before sending any supplemental material',async()=>{
 let checks=0
 const {result,calls}=run([link],()=>assert.fail('authorization expired'),{assertModel:async()=>{
  if(++checks===2)throw Error('授权已变化')
 }})
 await assert.rejects(result,/授权已变化/)
 assert.equal(calls.length,1)
})

test('691: resolve a wrong self ID against confirmed aliases and do not pay to name the owner',async()=>{
 const input={...request,relationshipAliases:[{id:'b',aliases:['乙先生']}]}
 const {result,calls}=run([{...link,target:'乙先生',characterId:'a'}, {target:'甲船夫',description:''}],(_i,prompt)=>{
  assert.doesNotMatch(prompt,/甲船夫/)
  return {labels:[{id:1,relation:'护送者'}]}
 },{input})
 assert.deepEqual(JSON.parse((await result).facts.relationships),[{...link,target:'乙先生',relation:'护送者'}])
 assert.equal(calls.length,2)
})
test('691: a small context can retry only the incomplete name batch without regenerating the card',async()=>{
 const small={...model,contextWindow:8000}
 const input={...request,models:{text:small},executionBudget:{version:1 as const,...importBudgetProfile(8000,1)}}
 const {result,calls}=run([named,link],i=>({labels:i===1?[]:[{id:2,relation:'护送者'}]}),{input})
 assert.deepEqual(JSON.parse((await result).facts.relationships),[named,{...link,relation:'护送者'}])
 assert.deepEqual(calls,['novel.import.analyze','novel.import.relationships','novel.import.relationships'])
})

const wizard={...request,relationshipAliases:[]}
test('692: only an explicit owner statement corrects an inverse family or teacher role locally',async()=>{
 const inverse=[
  ['父亲','女儿'],['儿子','母亲'],['弟弟','姐姐'],['哥哥','妹妹'],['师父','徒弟'],['弟子','师傅'],['老师','学生'],
 ]
 const keep=[
  {...link,relation:'同事',description:'合成甲是合成乙的师父。'},
  {...link,relation:'徒弟',description:'二人是同事。'},
  {...link,relation:'导师',description:'合成甲是合成乙的师父。'},
  {...link,relation:'女儿',description:'合成甲不是合成乙的母亲。'},
  {...link,relation:'女儿',description:'合成甲是合成乙的母亲？'},
  {...link,relation:'徒弟',description:'合成丙是合成乙的师父。'},
  {...link,relation:'下属',description:'合成甲是合成乙的上司。'},
 ]
 const rows=inverse.map(([role,relation])=>({...link,relation,description:'合成甲是合成乙的'+role+'。'}))
 const {result,calls}=run([...rows,...keep],()=>assert.fail('unexpected name generation'),{input:wizard})
 assert.deepEqual(JSON.parse((await result).facts.relationships),[...rows.map((r,i)=>({...r,relation:inverse[i][0]})),...keep])
 assert.deepEqual(calls,['novel.import.analyze'])
})

test('692: ambiguous action labels and explicit direction conflicts share a targeted name call',async()=>{
 const rows=[
  named,
  {...link,description:'合成甲用机关袭击合成乙，合成乙最终死于她手中。',relation:'杀害对象'},
  {...link,description:'合成乙追杀合成甲。',relation:'追杀对象'},
  {...link,description:'合成乙追查合成甲。',relation:'追查者'},
  {...link,description:'合成甲追查合成乙。',relation:'追查者'},
  {...link,description:'合成乙并未追查合成甲。',relation:'追查者'},
  {...link,description:'合成乙追查合成甲，合成甲也在追查合成乙。',relation:'追查者'},
  {...link,description:'两人交往。',relation:'恋爱对象'},
 ]
 const {result,calls}=run(rows,(_i,prompt)=>{
  const data=JSON.parse(prompt.split('<novel-import-data>')[1].split('</novel-import-data>')[0])
  assert.equal(data.owner,actor.name)
  assert.deepEqual(data.rows,[2,3,4].map(id=>({id,target:link.target,description:rows[id-1].description})))
  assert.match(prompt,/施动|施事|实施者/)
  assert.match(prompt,/受动|受事|承受者/)
  return {labels:[{id:4,relation:'被追查者'},{id:2,relation:'加害者'},{id:3,relation:'被追杀者'}]}
 },{input:wizard})
 const card=await result
 assert.deepEqual(JSON.parse(card.facts.relationships),[named,{...rows[1],relation:'加害者'},{...rows[2],relation:'被追杀者'},{...rows[3],relation:'被追查者'},...rows.slice(4)])
 assert.deepEqual(card.evidence,actor.evidence)
 assert.deepEqual(calls,['novel.import.analyze','novel.import.relationships'])
})

test('692: reject repeated ambiguity or the same explicit reversal within the two name attempts',async()=>{
 for(const [relation,description] of [['追杀对象','合成甲追杀合成乙。'],['追查者','合成甲被合成乙追查。']]){
  const {result,calls}=run([{...link,relation,description}],()=>({labels:[{id:1,relation}]}),{input:wizard})
  await assert.rejects(result,/人物关系/)
  assert.deepEqual(calls,['novel.import.analyze','novel.import.relationships','novel.import.relationships'])
 }
})

test('692: older requests and character segments keep their existing named rows',async()=>{
 for(const input of [request,{...request,entityTarget:{...request.entityTarget!,depth:'major' as const,segment:{index:0,count:2}}}]){
  const rows=[{...link,relation:'父亲',description:'合成甲是合成乙的儿子。'},{...link,relation:'杀害对象'}]
  const {result,calls}=run(rows,()=>assert.fail('unexpected supplemental call'),{input})
  assert.deepEqual(JSON.parse((await result).facts.relationships),rows)
  assert.deepEqual(calls,['novel.import.analyze'])
 }
})

test('692: source and confirmed records stay byte-for-byte unchanged',async()=>{
 const relationships=JSON.stringify([{...link,relation:'父亲',description:'合成甲是合成乙的儿子。'},{...link,relation:'杀害对象'}],null,2)
 for(const origin of ['source','confirmed'] as const){
  const card={...actor,kind:'character' as const,origin,facts:{relationships}}
  await completeImportRelationships(wizard,card,{userId:'synthetic',resolvedModel:{} as ResolvedModel},new AbortController().signal,
   async()=>assert.fail('unexpected generation for supplied material'))
  assert.equal(card.facts.relationships,relationships)
 }
})

test('692: explicit named harm in active and passive clauses rejects a victim/perpetrator reversal',async()=>{
 const rows=[
  {...link,description:'合成甲杀害合成乙。',relation:'受害者'},
  {...link,description:'合成甲被合成乙杀害。',relation:'加害者'},
  {...link,description:'合成乙杀害了合成甲。',relation:'加害者'},
  {...link,description:'合成乙被合成甲杀害。',relation:'受害者'},
  {...link,description:'合成甲未曾杀害合成乙。',relation:'受害者'},
  {...link,description:'合成乙被合成甲杀害。',relation:'加害者'},
  {...link,description:'合成甲杀害合成乙。',relation:'仇人'},
 ]
 const {result,calls}=run(rows,(_i,prompt)=>{
  const data=JSON.parse(prompt.split('<novel-import-data>')[1].split('</novel-import-data>')[0])
  assert.deepEqual(data.rows.map((r:{id:number})=>r.id),[1,2,3,4])
  return {labels:[{id:1,relation:'加害者'},{id:2,relation:'受害者'},{id:3,relation:'受害者'},{id:4,relation:'加害者'}]}
 },{input:wizard})
 const corrected=JSON.parse((await result).facts.relationships)
 assert.deepEqual(corrected.slice(0,4).map((r:{relation:string})=>r.relation),['加害者','受害者','受害者','加害者'])
 assert.deepEqual(corrected.slice(4),rows.slice(4))
 assert.deepEqual(calls,['novel.import.analyze','novel.import.relationships'])
})

test('692: a label replacing an ambiguous role cannot contradict a direct harm statement',async()=>{
 const row={...link,description:'合成甲杀害合成乙。',relation:'杀害对象'}
 const {result,calls}=run([row],i=>({labels:[{id:1,relation:i===1?'受害者':'加害者'}]}),{input:wizard})
 assert.deepEqual(JSON.parse((await result).facts.relationships),[{...row,relation:'加害者'}])
 assert.deepEqual(calls,['novel.import.analyze','novel.import.relationships','novel.import.relationships'])
})

const aliasLine='合成甲杀害乙先生。'
const aliasRequest:ImportAiRequest={...wizard,
 units:[{...request.units[0],text:aliasLine,end:aliasLine.length}],
 entities:[...request.entities!,{id:'c',name:'合成丙',kind:'character'}],
 relationshipAliases:[{id:'b',aliases:['乙先生','未出现的其他别名']}],
}
const aliasRow={...link,description:'',relation:'杀害对象'}
test('692: use only the confirmed unique alias in the source excerpt for the existing target ID',async()=>{
 const {result,calls}=run([aliasRow],(i,prompt)=>{
  assert.match(prompt,/合成甲杀害乙先生。/)
  assert.match(prompt,/合成乙/)
  assert.doesNotMatch(prompt,/未出现的其他别名|合成丙/)
  return {labels:[{id:1,relation:i===1?'受害者':'加害者'}]}
 },{input:aliasRequest})
 assert.deepEqual(JSON.parse((await result).facts.relationships),[{...aliasRow,relation:'加害者'}])
 assert.deepEqual(calls,['novel.import.analyze','novel.import.relationships','novel.import.relationships'])
})

test('692: do not use a shared alias, mismatched target or unbound ID for a name request',async()=>{
 const shared={...aliasRequest,relationshipAliases:[...aliasRequest.relationshipAliases!,{id:'c',aliases:['乙先生']}]}
 const collisions={...aliasRequest,entities:aliasRequest.entities!.map(e=>e.id==='c'?{...e,name:'乙先生'}:e)}
 const pairs:[object,ImportAiRequest][]=[
  [aliasRow,shared],[aliasRow,collisions],[{...aliasRow,target:'乙先生'},shared],
  [{...aliasRow,target:'合成丙'},aliasRequest],[{...aliasRow,characterId:'c'},aliasRequest],
  [{...aliasRow,characterId:undefined},aliasRequest],
 ]
 for(const [row,input] of pairs){
  const {result,calls}=run([row],()=>assert.fail('unexpected request using an unconfirmed alias'),{input})
  await assert.rejects(result,/人物关系/)
  assert.deepEqual(calls,['novel.import.analyze'])
 }
})
