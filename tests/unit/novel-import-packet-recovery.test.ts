import {test} from 'node:test'
import assert from 'node:assert/strict'
import {importAiResponseSchema,normalizeLinesReply,repairSettingsReply,runImportAi} from '../../desktop/service/novel-import-ai'
import type {ImportSemanticAiRequest,ImportSemanticEntity} from '../../desktop/core/novel-import-semantics'
import type {ImportUnit} from '../../desktop/shared/novel-import'
import {importBudgetProfile} from '../../desktop/core/novel-import-budget-policy'
import {model} from '../helpers/novel-import-wizard-fixture'

const raw='站长说：“末班列车将在西站停车。”'
const first='旅客早已走上站台。'
const unit=(id:string,text:string,start=0):ImportUnit=>({id,fileId:'f',kind:'body',text,start,end:start+text.length})
const request=(kind:'theme'|'narrative'|'world',units=[unit('a',first),unit('b',raw,first.length)]):ImportSemanticAiRequest=>({
 operationId:'synthetic',semanticVersion:1,phase:'analyze',kind,models:{text:model},workingRevision:0,units,artifacts:[],
 ...(kind==='world'?{intent:'roster',executionBudget:{version:2,...importBudgetProfile(model.contextWindow,2)}}:{executionLane:kind==='theme'?'wizard-settings-v1':'wizard-lines-v1'}),
 chapters:[{id:'chapter',start:0,end:units.at(-1)!.end,title:'测试'}],
})
const parse=<T>(s:string)=>JSON.parse(s) as T
function packet(kind:'theme'|'narrative',facts:Record<string,unknown>,quote:string,unitId='a'){
 return JSON.stringify({artifacts:[{id:'test',kind,name:'车站',text:'合成资料',origin:'inferred',facts,evidence:[{unitId,quote:first},{unitId,quote}],sourceUnitIds:['a']}]})
}
test('696 Q4 world rows accept only typed spelling variants without losing valid siblings or changing identity',async()=>{
 const settings=[{type:'faction',name:'旅客'},{settingType:' map ',name:'西站'},{type:'MAP',settingType:'FACTION',name:'站长'},{type:'NOT_MAP',name:'站台'},{type:'MAP',name:'西站',worldId:'alien'}]
 const root={name:'主世界',aliases:[],parallel:null,parent:null,settings}
 const out=await runImportAi(request('world'),new AbortController().signal,{resolve:async()=>model,assert:async()=>{},generate:async()=>({roster:[root,{...root,parallel:'yes'}]})})
 assert.deepEqual(out.roster,[{name:'主世界',aliases:[],settings:[{name:'旅客',settingType:'FACTION'},{name:'西站',settingType:'MAP'}],evidence:{unitId:'a',quote:'旅客'}}])
 assert.deepEqual(out.rosterRepairs,{droppedInvalid:4,droppedUnlocatable:0})
 assert.equal(root.settings[0].type,'faction')
})
const variant='站长说:"末班列车将在西站停车。"'
const nf={chapterIndex:'0',order:'0',refs:'[]',reliability:'客观事实'}
for(const kind of ['theme','narrative'] as const)test('696 Q4 '+kind+' recovers a single same-packet typographic quote verbatim without tolerating edits or ambiguity',()=>{
 const recover=(quote:string,r=request(kind))=>{
  const text=packet(kind,kind==='narrative'?nf:{},quote)
  const out=(kind==='theme'?repairSettingsReply:normalizeLinesReply)(r,text,parse)
  const value=JSON.parse(out?.text??text)
  assert.ok(importAiResponseSchema(r).safeParse(value).success)
  return {item:value.artifacts[0],lost:out?.counts?.droppedEvidence??0}
 }
 const {item,lost}=recover(variant)
 assert.deepEqual(item.evidence,[{unitId:'a',quote:first},{unitId:'b',quote:raw}])
 assert.deepEqual(item.sourceUnitIds,['a','b']);assert.equal(lost,0)
 assert.equal(recover(variant.replace('西站','南站')).lost,1)
 assert.equal(recover(variant,request(kind,[unit('a',first),unit('b',raw+raw,first.length)])).lost,1)
 assert.equal(recover(variant,request(kind,[unit('a',first),unit('b',raw.slice(0,6),first.length),unit('c',raw.slice(6),first.length+6)])).lost,1)
 const split={...request(kind),chapters:[{id:'1',title:'甲',start:0,end:first.length+7},{id:'2',title:'乙',start:first.length+7,end:first.length+raw.length}]}
 assert.equal(recover(variant,split).lost,1)
 const adjacent={...request(kind),chapters:[{id:'1',title:'甲',start:0,end:first.length},{id:'2',title:'乙',start:first.length,end:first.length+raw.length}]}
 assert.equal(recover(variant,adjacent).lost,1)
 assert.equal(recover(raw,adjacent).lost,1)
})
test('696 Q4 preserve ordered named links, reject ambiguous names and collisions with IDs of a different kind',()=>{
 const entities:ImportSemanticEntity[]=[
  {kind:'character',id:'staff',name:'站长'},{kind:'worldline',name:'停车',id:'stop'},{kind:'worldline',name:'到站',id:'arrive'},
  {kind:'worldline',name:'告别',id:'leave1'},{kind:'worldline',name:'告别',id:'leave2'},
  {kind:'worldline',name:'staff',id:'collision'},{kind:'character',name:'stop',id:'wrong'},
  {kind:'scene',id:'place',name:'西站',entityType:'PLACE'},{kind:'item',id:'thing',name:'列车票'},
 ]
 const r={...request('narrative'),entities}
 for(const array of [true,false]){
  const refs=['停车','到站','告别','staff','unknown'].map(eventId=>({eventId,kind:'mention',character:'站长',reliability:'客观事实'}))
  const text=packet('narrative',{...nf,narrator:'stop',sceneId:'西站',itemId:'列车票',refs:array?refs:JSON.stringify(refs)},first)
  const out=normalizeLinesReply(r,text,parse)!,value=JSON.parse(out.text),facts=value.artifacts[0].facts
  assert.deepEqual(JSON.parse(facts.refs),['stop','arrive'].map(eventId=>({...refs[0],eventId,character:'staff'})))
  assert.equal(facts.sceneId,'place');assert.equal(facts.itemId,'thing');assert.equal(facts.narrator,undefined)
  assert.equal(out.counts?.droppedLinks,4);assert.ok(importAiResponseSchema(r).safeParse(value).success)
 }
})
test('696 Q4 omit inaccessible event names and preserve explicit earlier-event references for a recall',()=>{
 const entities:ImportSemanticEntity[]=[
  {kind:'worldline',name:'旅客',id:'foreign',unitIds:['other']},
  {kind:'worldline',name:'前一站',id:'earlier',unitIds:['other']},
  {kind:'worldline',name:'站台出发',id:'shown',unitIds:['a']},
 ]
 const r={...request('narrative'),entities}
 const refs=['旅客','earlier','站台出发'].map(eventId=>({eventId,kind:'recall',reliability:'客观事实'}))
 const out=normalizeLinesReply(r,packet('narrative',{...nf,narrator:'旁白',refs},first),parse)!
 const value=JSON.parse(out.text),facts=value.artifacts[0].facts
 assert.deepEqual(JSON.parse(facts.refs).map((r:{eventId:string})=>r.eventId),['earlier','shown'])
 assert.equal(facts.narrator,undefined);assert.equal(out.counts?.droppedLinks,2)
 assert.ok(importAiResponseSchema(r).safeParse(value).success)
})

test('697 wizard packets keep numeric position and omit absent optional people without inventing or dropping event links',()=>{
 const r={...request('narrative'),entities:[{id:'arrive',kind:'worldline' as const,name:'到港'}]}
 const ref={eventId:'arrive',kind:'happen',reliability:'客观事实'}
 const raw=packet('narrative',{...nf,chapterIndex:0,order:7,narrator:null,refs:[{...ref,character:null}]},first)
 const out=normalizeLinesReply(r,raw,parse)!
 const data=JSON.parse(out.text)
 assert.equal(data.artifacts[0].facts.order,'7')
 assert.equal(data.artifacts[0].facts.chapterIndex,'0')
 assert.equal(out.counts?.droppedLinks??0,0)
 assert.deepEqual(JSON.parse(data.artifacts[0].facts.refs),[ref])
 assert.ok(importAiResponseSchema(r).safeParse(data).success)
 for(const order of [-2,1.5,'-3']){
  const raw=packet('narrative',{...nf,order},first)
  const invalid=normalizeLinesReply(r,raw,parse)
  assert.equal(importAiResponseSchema(r).safeParse(JSON.parse(invalid?.text??raw)).success,false)
 }
 const wrong=normalizeLinesReply(r,packet('narrative',{...nf,refs:[{...ref,kind:'invalid'}]},first),parse)!
 assert.equal(importAiResponseSchema(r).safeParse(JSON.parse(wrong.text)).success,false)
})
