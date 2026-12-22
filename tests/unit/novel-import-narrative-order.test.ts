import assert from 'node:assert/strict'
import {test} from 'node:test'
import type {ImportArtifact} from '../../desktop/shared/novel-import'
import {wizardLineIds} from '../../desktop/main/novel-import'
import {alignNarrativeOrder} from '../../desktop/core/novel-import-narrative'

const left='🌙潮起。灯亮。钟响。灯亮。忆起旧约。重读契书。',right='潮起。靠岸。'
const units=[{id:'a',start:50,text:left},{id:'b',start:50+left.length,text:right}]
const chapters=units.map(u=>({start:u.start,end:u.start+u.text.length}))
function card(id:string,order:number,quotes:string[],chapter=0):ImportArtifact{
 const unitId=units[chapter].id
 return {kind:'narrative',name:id,text:id,id,origin:'inferred',sourceUnitIds:[unitId],evidence:quotes.map(quote=>({unitId,quote})),
  facts:{order:String(order),chapterIndex:String(chapter),reliability:'客观事实',refs:'[]'}}
}
const early=card('现在',1,['潮起。']),middle=card('敲钟',2,['钟响。'])
const recalled=card('回忆',0,['灯亮。','潮起。','忆起旧约。','重读契书。'])
recalled.facts.refs=JSON.stringify([{eventId:'旧约',kind:'recall',reliability:'客观事实'}])
const event:ImportArtifact={...early,kind:'worldline',id:'旧约',facts:{timeKind:'exact',timeValue:'-50'}}
test('697 R2 chapter-local batch collisions append and a model card id never renames an event reference',()=>{
 const [next]=wizardLineIds('narrative',[{...recalled,id:event.id,facts:{...recalled.facts,order:'1'}}],'b',[early,middle,event])
 assert.equal(next.facts.order,'3')
 assert.equal(next.facts.refs,recalled.facts.refs)
})
test('697 R2 unique reversed orders, mixed quotes, flashbacks and interleaved chapters follow telling order',()=>{
 const next=card('靠岸',1,['靠岸。'],1),rows=[event,recalled,next,middle,early],before=structuredClone(rows)
 const result=alignNarrativeOrder(rows,chapters,units,new Set())
 assert.deepEqual(result.map(a=>a.facts.order),[undefined,'3','1','2','1'])
 assert.deepEqual(rows,before)
 assert.deepEqual(result[1],{...recalled,facts:{...recalled.facts,order:'3'}})
 assert.equal(result[0],event);assert.equal(result[2],next)
 assert.deepEqual(alignNarrativeOrder(result,chapters,units,new Set()),result)
})
test('697 R2 reverse completion with tied batch numbers and repeated-only evidence',()=>{
 const late=card('末段',1,['重读契书。']),ambiguous=card('反复',2,['灯亮。'])
 const incoming=wizardLineIds('narrative',[early],'a',[late,ambiguous])
 const result=alignNarrativeOrder([late,ambiguous,...incoming],chapters,units,new Set())
 assert.deepEqual(result.map(a=>a.facts.order),['3','2','1'])
})
test('697 R2 preserve already ordered rows, source, manual edits and semantic locks',()=>{
 const align=(a:ImportArtifact[],locked:string[]=[])=>alignNarrativeOrder(a,chapters,units,new Set(locked))
 const valid=[card('钟声',9,['钟响。']),early]
 assert.deepEqual(align(valid),valid)
 for(const origin of ['confirmed','source','inferred'] as const){
  const rows=[early,{...recalled,origin}]
  assert.deepEqual(align(rows,origin==='inferred'?[recalled.id]:[]),rows)
 }
})
test('697 R2 positive reversed orders and targeted gap repair keep unaffected chapters intact',()=>{
 const first=card('一',8,['潮起。']),second=card('二',3,['钟响。'])
 const rows=[first,second,card('三',7,['潮起。'],1),card('四',5,['靠岸。'],1)]
 const result=alignNarrativeOrder(rows,chapters,units,new Set(),{targets:new Set([1])})
 assert.deepEqual(result.map(a=>a.facts.order),['8','3','5','7'])
 assert.equal(result[0],first);assert.equal(result[1],second)
 assert.deepEqual(alignNarrativeOrder(rows,chapters,units,new Set()).map(a=>a.facts.order),['3','8','5','7'])
})
test('697 R2 shared-unit chapter boundaries, ambiguous ranges and valid zero-based positions',()=>{
 const one=[{id:'a',start:50,text:left+right}]
 const span=card('跨度',4,['潮起。','重读契书。','潮起。'])
 assert.deepEqual(alignNarrativeOrder([middle,span],chapters,one,new Set()),[middle,span])
 const start=card('零',0,['潮起。'])
 const rows=[start,middle]
 assert.deepEqual(alignNarrativeOrder(rows,chapters,one,new Set()),rows)
 assert.deepEqual(alignNarrativeOrder(rows,chapters,one,new Set(),{outline:true}).map(a=>a.facts.order),['1','2'])
})
