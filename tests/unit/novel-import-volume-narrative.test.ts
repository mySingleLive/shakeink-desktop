import assert from 'node:assert/strict'
import {test} from 'node:test'
import {auditNarratives} from '../../scripts/audit-volume-narrative'
import type {ImportArtifact} from '../../desktop/shared/novel-import'
test('654 verify a saved narrative across continuation rows, chapter spans and counters',()=>{
 const text='🌊河岸。上船。'
 const unit={id:'x',start:0,text}
 const chapters=[{start:0,end:5},{start:5,end:text.length}]
 const a:ImportArtifact={id:'a',name:'合成片段',sourceUnitIds:['x'],kind:'narrative',origin:'inferred',text:'第一句。第二句。',facts:{chapterIndex:'1'},evidence:[{unitId:'x',quote:'上船。'}]}
 const row=(i:number,intent:string,chapter='cb')=>({id:'import-narrative-a-'+i,tellings:[{intent}],chapter})
 const run=(artifact:ImportArtifact,cards:ReturnType<typeof row>[])=>auditNarratives([artifact],chapters,[unit],['ca','cb'],cards)
 const result=run(a,[row(1,'第二句。'),row(0,'第一句。')])
 assert.equal(result.savedChapters,1);assert.equal(result.exact,1);assert.equal(result.withLocal,1);assert.equal(result.withOnlyLocal,1);assert.equal(result.empty,0)
 const wrong=run({...a,evidence:[...a.evidence,{unitId:'x',quote:'河岸。'}]},[row(0,'','ca')])
 assert.equal(wrong.savedChapters,0);assert.equal(wrong.exact,0);assert.equal(wrong.withLocal,1);assert.equal(wrong.withOnlyLocal,0)
 assert.equal(wrong.wrongChapter,1);assert.equal(wrong.empty,1);assert.equal(wrong.foreignQuotes,1)
 assert.equal(run(a,[]).missing,1);assert.equal(run(a,[]).savedChapters,0)
 assert.equal(run({...a,facts:{chapterIndex:''},evidence:[{unitId:'x',quote:'河岸。'}]},[row(0,a.text,'ca')]).withLocal,0)
 assert.equal(run({...a,evidence:[]},[row(0,a.text)]).withOnlyLocal,0)
 assert.equal(run({...a,evidence:[{unitId:'x',quote:'。上船'}]},[row(0,a.text)]).withLocal,0)
})
