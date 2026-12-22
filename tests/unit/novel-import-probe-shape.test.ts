import assert from 'node:assert/strict'
import {test} from 'node:test'
const {feed,characterShape}=require('../../scripts/observe-import-volume.cjs')
test('654 probe reports fixed shape labels only, never any source data',()=>{
 const sensitive='synthetic-secret'
 const facts={bigFive:{extroversion:90},age:10,[sensitive]:sensitive,arcStages:[{name:sensitive}]}
 const data=JSON.stringify({artifacts:[{facts,text:sensitive}]})
 const t={decoder:new TextDecoder(),line:'',probe:''}
 const frame='data: '+JSON.stringify({type:'response.output_text.delta',delta:data})+'\n'
 const bytes=new TextEncoder().encode(frame)
 feed(t,bytes.slice(0,60));feed(t,bytes.slice(60))
 const tags=characterShape(t.probe)
 assert.deepEqual(tags,['other-field','age-number','extroversion','partial-five','stage-id'])
 assert.deepEqual(characterShape('~~~json\n'+data+'\n~~~'),tags)
 assert.deepEqual(characterShape(sensitive),['syntax'])
 const off={decoder:new TextDecoder(),line:''}
 feed(off,bytes);assert.equal('probe'in off,false)
})
test('654 a level-system probe never emits source keys, names, quotes or ids',()=>{
 const {levelShape}=require('../../scripts/observe-import-volume.cjs')
 const secret='synthetic-secret'
 const diagnose=(content:unknown)=>levelShape(JSON.stringify({artifacts:[{
  id:secret,name:secret,text:secret,facts:{content,settingType:'LEVEL_SYSTEM',worldId:'w',entityType:'SETTING'},
  evidence:[{unitId:secret,quote:secret}],sourceUnitIds:[secret]
 }]}),{entityTarget:{id:secret},entities:[{id:secret,name:secret,worldId:'w'}],units:[{id:secret,text:secret}]})
 const good={scope:'GENERAL',form:'SINGLE',levels:[{name:secret}]}
 assert.deepEqual(diagnose(good),['single'])
 assert.deepEqual(diagnose({...good,levels:[{name:secret,[secret]:secret}]}),['single','node-key'])
 assert.deepEqual(levelShape(secret,{}),['syntax'])
})

test('655 setting diagnostics expose only fixed structural categories',()=>{
 const {settingShape}=require('../../scripts/observe-import-volume.cjs')
 const secret='private-target',entry={id:secret,name:secret,worldId:'w',settingType:'MAP'}
 const req={entities:[entry],entityTarget:{id:secret,evidenceOptions:[{unitId:'u',quote:secret}]},units:[{id:'u',text:secret}]}
 const check=(extra:object)=>settingShape(JSON.stringify({artifacts:[{id:secret,name:secret,text:secret,evidence:[{optionIndex:0}],facts:{entityType:'SETTING',settingType:'MAP',worldId:'w',content:{text:secret},...extra}}]}),req)
 assert.deepEqual(check({}),['object','indexed'])
 const markers=check({[secret]:secret,content:{[secret]:secret}})
 assert.ok(markers.includes('extra-facts')&&markers.includes('text-shape'))
 assert.ok(!JSON.stringify(markers).includes(secret))
 assert.deepEqual(settingShape(secret,req),['syntax'])
})
test('660 world probes distinguish omitted catalogue fields from malformed metadata without recording values',()=>{
 const {settingShape}=require('../../scripts/observe-import-volume.cjs')
 const secret='private-value',entry={id:secret,name:secret,entityType:'WORLD'}
 const req={entities:[entry],entityTarget:{id:secret,evidenceOptions:[{unitId:'u',quote:secret}]},units:[{id:'u',text:secret}]}
 const row={text:secret,evidence:[{optionIndex:0}]}
 const check=(a:object)=>settingShape(JSON.stringify({artifacts:[a]}),req)
 assert.deepEqual(check(row),['indexed'])
 const markers=check({...row,facts:{reliability:secret,attribution:[secret],[secret]:secret}})
 assert.ok(markers.includes('extra-facts')&&markers.includes('category')&&markers.includes('scalar'))
 assert.ok(!JSON.stringify(markers).includes(secret))
})

test('687 protagonist probe groups notes with fixed categories only',()=>{
 const {protagonistShape}=require('../../scripts/observe-import-volume.cjs')
 const secret='synthetic-never-record'
 const out={evidence:[{quote:secret}],notes:[{label:'text',text:secret},{label:'text',text:'甲'},{label:secret,text:secret,[secret]:1}],[secret]:secret}
 const tags=protagonistShape(JSON.stringify(out))
 assert.ok(tags.includes('note:text:2:'+String(secret.length+1)))
 assert.ok(tags.includes('invalid-note'))
 assert.ok(!JSON.stringify([...tags,...protagonistShape(secret)]).includes(secret))
})

test('687 condensed note diagnostics do not expose text or unknown prefixes',()=>{
 const {protagonistShape}=require('../../scripts/observe-import-volume.cjs')
 const sentinel='synthetic-private-probe'
 const tags=protagonistShape(JSON.stringify({notes:['人物：'+sentinel,'心理:犹豫','personality：无法抉择',sentinel+':x']}))
 assert.ok(tags.includes('note:personality:2:6'))
 assert.ok(tags.includes('invalid-note'))
 assert.ok(!JSON.stringify(tags).includes(sentinel))
})
