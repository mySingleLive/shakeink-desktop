import assert from 'node:assert/strict'
import {test} from 'node:test'
import {mergeImportArtifacts} from '../../desktop/core/novel-import'
import {placeNarrativeEvidence} from '../../desktop/core/novel-import-narrative'
import {wizardLineIds} from '../../desktop/main/novel-import'
import {normalizeLinesReply,importAiResponseSchema} from '../../desktop/service/novel-import-ai'
import type {ImportArtifact} from '../../desktop/shared/novel-import'
import type {ImportSemanticAiRequest} from '../../desktop/core/novel-import-semantics'
const left='前段🌊灯下，旅人点火。两人离开。',right='后段村民乘船，离开渡口。两人离开。'
const unit={id:'u',kind:'body' as const,fileId:'f',text:left+right,start:40,end:40+left.length+right.length}
const req={phase:'analyze',kind:'narrative',semanticVersion:1,executionLane:'wizard-lines-v1',artifacts:[],entities:[],units:[unit],selectedTargets:['narrative'],chapters:[
 {id:'ca',title:'前',start:0,end:unit.start+left.length},{id:'cb',title:'后',start:unit.start+left.length,end:unit.end}
]} as unknown as ImportSemanticAiRequest
const first='灯下，旅人点火。',last='村民乘船，离开渡口。'
const card=(id:string,quotes:string[],chapterIndex='0',text='旅人将灯点亮。'):ImportArtifact=>({id,kind:'narrative',origin:'inferred',name:'离开',text,sourceUnitIds:['u'],evidence:quotes.map(quote=>({quote,unitId:'u'})),facts:{chapterIndex,order:'0',refs:'[]',reliability:'客观事实'}})
function reply(artifacts:ImportArtifact[],request=req){
 const raw=JSON.stringify({artifacts})
 const adapted=normalizeLinesReply(request,raw,text=>JSON.parse(text))
 const data=JSON.parse(adapted?.text??raw)
 return {rows:data.artifacts as ImportArtifact[],counts:adapted?.counts,valid:importAiResponseSchema(request).safeParse(data).success}
}
test('654 rebind a whole narrative to its only supported chapter, and prevent ambiguous moves',()=>{
 const result=reply([card('a',[last]),{...card('b',[last],'1','另一人出发。'),name:'另一人出发'}])
 assert.ok(result.valid)
 assert.deepEqual(result.rows.map(r=>r.facts.chapterIndex),['1','1'])
 const pending=wizardLineIds('narrative',result.rows,'u',[])
 assert.equal(new Set(pending.map(r=>r.facts.order)).size,2)
 assert.equal(reply([card('c',['两人离开。'],'2')]).valid,false)
 assert.equal(reply([card('d',[last,'无从查证的佚文。'])]).valid,false)
 assert.equal(reply([card('e',['离开。后段村民'])]).valid,false)
 assert.equal(reply([card('f',[last])],{...req,instruction:'本批目标章：[{"index":0}]'}).valid,false)
})
test('654 empty, markup-only and metadata-only narrative text must retry',()=>{
 for(const text of ['',' \n','（可靠性：客观事实）','\u200b'])assert.equal(reply([card('a',[first],'0',text)]).valid,false)
})
test('654 count a foreign secondary quote, never leave it attached to a supported chapter',()=>{
 const result=reply([card('a',[first,last])])
 assert.ok(result.valid);assert.deepEqual(result.rows[0].evidence,[{unitId:'u',quote:first}])
 assert.equal(result.counts?.droppedEvidence,1)
})
test('654 inferred same-title points with different evidence and text retain both links and ids',()=>{
 const old=card('old',[first]),next=card('new',['前段🌊灯下，'],'0','另一条线索。')
 old.facts.characterId='person1';next.facts.characterId='person2'
 const incoming=wizardLineIds('narrative',[next],'u',[old])
 const stored=mergeImportArtifacts([old],incoming,1)
 assert.equal(stored.conflicts.length,0);assert.equal(stored.artifacts.length,2)
 assert.equal(stored.artifacts[1].facts.order,'1')
 assert.notEqual(stored.artifacts[0].id,stored.artifacts[1].id)
 const other=wizardLineIds('narrative',[card('b',[last],'1')],'u',[old]);assert.notEqual(other[0].id,old.id)
 const duplicate=wizardLineIds('narrative',[{...old,id:'b'}],'u',[old]);assert.equal(duplicate[0].id,old.id)
})

test('654 a repeated phrase cannot outweigh evidence unique to the adjacent chapter',()=>{
 const quotes=card('a',['两人离开。',last]).evidence
 const args=[quotes,req.chapters!,new Map([['u',unit]])] as const
 assert.deepEqual(placeNarrativeEvidence('0',...args,true),{chapter:'1',local:quotes})
 assert.equal(placeNarrativeEvidence('0',...args,false),undefined)
 assert.equal(placeNarrativeEvidence('0',card('b',['两人离开。',last,first]).evidence,req.chapters!,args[2],true)?.local.length,2)
})
test('654 order reservations distinguish duplicate cards within a single batch',()=>{
 const batch=wizardLineIds('narrative',[card('a',[first]),card('b',[first])],'u',[])
 assert.deepEqual(batch.map(a=>a.facts.order),['0','0'])
 const old={...card('old',[first]),name:'别的卡'}
 const reassigned=wizardLineIds('narrative',[card('c',[first]),card('d',[first])],'u',[old])
 assert.deepEqual(reassigned.map(a=>a.facts.order),['1','1'])
 assert.equal(mergeImportArtifacts([old],reassigned,1).conflicts.length,0)
 const merged=mergeImportArtifacts([],batch,1)
 assert.equal(merged.artifacts.length,1);assert.equal(merged.conflicts.length,0)
})
