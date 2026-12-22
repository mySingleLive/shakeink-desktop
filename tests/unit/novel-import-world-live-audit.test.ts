import {test} from 'node:test'
import assert from 'node:assert/strict'
const {worldOperation,runTargets,worldResults}=require('../../scripts/observe-import-volume.cjs')
test('660 world mode cannot request unrelated analyses or append a replay',()=>{
 const all=['character','world']
 assert.deepEqual(runTargets('--world-ai',undefined,all),['world'])
 assert.deepEqual(runTargets('--full-ai',undefined,all),all)
 assert.throws(()=>runTargets('--world-ai','checkpoint',all))
 assert.throws(()=>runTargets('--typo',undefined,all))
})
test('660 only anonymous catalogue positions and whitelisted types are exposed',()=>{
 const entities=[{id:'w',entityType:'WORLD',name:'主世界'},{id:'p',entityType:'SETTING',settingType:'private-name'}]
 assert.deepEqual(worldOperation({entities,entityTarget:{id:'w'}}),{position:0,section:'main'})
 assert.deepEqual(worldOperation({entities,entityTarget:{id:'p'}}),{position:1,section:'unknown'})
 assert.deepEqual(worldOperation({entities,entityTarget:{id:'bad'}}),{position:-1,section:'unknown'})
})
test('660 retries, additional gateway requests, missing records and local salvage never inflate first pass',()=>{
 const events=[
  {event:'operation',op:1,position:0,section:'main'},{event:'http',op:1},{event:'http',op:1},
  {event:'operation',op:2,position:1,section:'MAP'},{event:'settled',op:2,error:null},
  {event:'settled',op:1,error:'format'},{event:'operation',op:3,position:0,section:'main'},{event:'http',op:3},{event:'settled',op:3,error:null},
  {event:'operation',op:4,position:2,section:'other'},{event:'settled',op:4,error:'format'},
  {event:'operation',op:5,position:3,section:'FACTION'},
 ]
 const rows=worldResults(events)
 assert.equal(rows.length,4)
 assert.deepEqual(rows[0],{position:0,section:'main',first:'format',final:'ok',calls:2,extra:1})
 assert.equal(rows[1].first,'ok')
 assert.equal(rows[2].final,'format')
 assert.equal(rows[3].first,'unknown')
})
test('660 a roster-only diagnostic never advances to an unrelated kind and emits anonymous shape tags',()=>{
 const {worldRosterShape}=require('../../scripts/observe-import-volume.cjs')
 assert.deepEqual(runTargets('--world-roster',undefined,['item']),['world'])
 assert.throws(()=>runTargets('--world-roster','input',[]))
 const secret='private-data'
 const good={name:secret,settings:[{name:secret,settingType:'MAP'}]}
 const result=worldRosterShape(JSON.stringify({roster:[good,{...good,settings:[...good.settings,{name:secret,settingType:secret}]}]}))
 assert.equal(result.length,2)
 assert.deepEqual(result[0],{count:1,valid:1,tags:[]})
 assert.deepEqual(result[1],{count:2,valid:1,tags:['type']})
 assert.deepEqual(worldRosterShape(secret),[])
})
test('661 concept diagnostics report only known categories and never the offending fields',()=>{
 const {settingShape}=require('../../scripts/observe-import-volume.cjs')
 const req={entities:[{id:'k',settingType:'CONCEPT',entityType:'SETTING'}],entityTarget:{id:'k'}}
 const probe=(content:unknown)=>settingShape(JSON.stringify({artifacts:[{facts:{content}}]}),req)
 assert.deepEqual(probe({concepts:[{term:'x',explanation:'y'}]}),['object','no-evidence'])
 assert.deepEqual(settingShape(JSON.stringify({artifacts:[{concepts:[{term:'a',explanation:'b'}]}]}),req),['direct-list','no-evidence'])
 const tags=probe({concepts:[{term:'x',privateKey:'unknown',explanation:[]}]})
 assert.ok(tags.includes('concept-fields')&&tags.includes('concept-values'))
 assert.doesNotMatch(JSON.stringify(tags),/privateKey|unknown/)
})
test('662 transport diagnostics emit fixed categories only',()=>{
 const {worldSyntax}=require('../../scripts/observe-import-volume.cjs')
 assert.equal(worldSyntax('{"x":"unlogged"}'),'parsed')
 assert.equal(worldSyntax('{"x":"unlogged\nline"}'),'control')
 assert.equal(worldSyntax(''),'empty')
 assert.doesNotMatch(worldSyntax('{"x":unlogged}'),/unlogged/)
})
test('662 distinguish native lines and invalid embedded line breaks without recording content',()=>{
 const {settingShape}=require('../../scripts/observe-import-volume.cjs')
 const req={entities:[{id:'a',settingType:'MAP',entityType:'SETTING'}],entityTarget:{id:'a'}}
 const shape=(lines:string[])=>settingShape(JSON.stringify({artifacts:[{lines}]}),req)
 assert.deepEqual(shape(['a','','b']),['lines','no-evidence'])
 assert.ok(shape(['not logged\n']).includes('embedded-break'))
})
test('662 private review audit records classified fields only',()=>{
 const {reviewShape}=require('../../scripts/observe-import-volume.cjs')
 assert.deepEqual(reviewShape('{"conflicts":[]}'),[])
 assert.deepEqual(reviewShape('{"conflicts":[{"field":"private","reason":"secret"}]}'),['other'])
 assert.deepEqual(reviewShape('foo'),['syntax'])
 assert.deepEqual(reviewShape('{"attribution":"uncertain","cause":"scope"}'),['scope'])
 assert.deepEqual(reviewShape('{"attribution":"uncertain","cause":"private"}'),['other'])
 assert.deepEqual(reviewShape('{"attribution":"supported"}'),['supported'])
})
test('662 distinguish repeated punctuation and Markdown inside an outer response',()=>{
 const {worldSyntax}=require('../../scripts/observe-import-volume.cjs')
 assert.equal(worldSyntax('```json\n{"ok":false}\n```'),'fenced')
 assert.equal(worldSyntax('{"lines":["a",]}'),'trailing-comma')
 assert.equal(worldSyntax('{"lines":["A["label"]"]}'),'node-label')
})

test('664 map and concept wire counts match the actual direct formats without exporting values',()=>{
 const {settingShape}=require('../../scripts/observe-import-volume.cjs')
 const target={id:'k',entityType:'SETTING',settingType:'MAP'}
 const req={entities:[target],entityTarget:{id:'k',evidenceOptions:[{}]},instruction:''}
 const map={lines:['合成地点'],evidence:[{optionIndex:0}]}
 assert.deepEqual(settingShape(JSON.stringify(map),req),['single-map','lines','indexed'])
 assert.deepEqual(settingShape(JSON.stringify({...map,artifacts:[map]}),req),['duplicate'])
 target.settingType='CONCEPT'
 req.instruction='合成\n[world-concept-retry-v1]'
 assert.deepEqual(settingShape(JSON.stringify({artifacts:[{text:'概述',explanation:'解释',evidence:[{optionIndex:0}]}]}),req),['single-concept','indexed'])
})
test('665 raw directory gaps are separate from the finally filtered counts, no private names',()=>{
 const {rosterGaps,settingShape}=require('../../scripts/observe-import-volume.cjs')
 const rows=JSON.stringify({roster:[{name:'不输出的名字',settings:['港口','渡船制度','“港口”'].map(name=>({name,settingType:'SOCIETY'}))}]})
 const request={units:[{id:'u',text:'港口是渡船的停靠点。'}]}
 assert.deepEqual(rosterGaps(rows,request),{children:3,missing:2,byType:{SOCIETY:2},decoration:1,hasStem:1})
 assert.equal(rosterGaps('not json',request),undefined)
 const hint=JSON.stringify({roster:[{settings:[{snippet:'港口是渡船的停靠点',name:'港口',settingType:'MAP'},{snippet:'孤城在远方',name:'孤城',settingType:'MAP'}]}]})
 assert.equal(rosterGaps(hint,request).children,0)
 assert.equal(rosterGaps(rows.replace('"港口"','"'+('甲'.repeat(301))+'"'),request).children,2)
 const target={entityType:'SETTING',settingType:'CONCEPT',id:'a'}
 const req={entities:[target],entityTarget:{id:'a',evidenceOptions:[{}]}}
 assert.deepEqual(settingShape(JSON.stringify({artifacts:[{concepts:[['甲','内容']],evidence:[{optionIndex:0}]}]}),req),['direct-list','pairs','indexed'])
 assert.deepEqual(settingShape(JSON.stringify({concepts:[['甲','内容']],evidence:[{optionIndex:0}]}),req),['single-pairs','direct-list','pairs','indexed'])
 target.settingType='SOCIETY'
 assert.deepEqual(settingShape(JSON.stringify({text:'文字',evidence:[{optionIndex:0}]}),req),['single-society','society-text','indexed'])
 assert.deepEqual(settingShape(JSON.stringify({lines:['文字'],evidence:[{optionIndex:0}]}),req),['single-society','lines','indexed'])
})

test('668 isolate the entire volume role run and disallow checkpoint replay',()=>{
 assert.deepEqual(runTargets('--character-ai',undefined,['character','scene']),['character'])
 assert.throws(()=>runTargets('--character-ai','checkpoint',[]))
})
