import {test} from 'node:test'
import assert from 'node:assert/strict'
import {reviewMismatch,reviewDisplayValue} from '../../desktop/core/novel-import-conflict-choices'
import type {ImportArtifact,ImportConflict,ImportSession,ImportUnit} from '../../desktop/shared/novel-import'
const chapters=[{start:0,end:4},{start:4,end:8}] as ImportSession['chapters']
const u={id:'u',start:0,text:'渡口点灯客船离岸'} as ImportUnit
const units=new Map([['u',u]])
const a={id:'x',name:'合成标题',kind:'outline',origin:'inferred',text:'保留全文',facts:{chapterIndex:'0'},evidence:[{unitId:'u',quote:'点灯'}],sourceUnitIds:['u']} as ImportArtifact
const correct=(quote:string,value='1',peer?:string,field='chapterIndex')=>({type:'setting-body',field,evidence:[{unitId:'u',quote}],source:{artifactId:'x'},candidate:{value,artifactId:peer}} as ImportConflict)
test('654 review de-duplicates identical structural suggestions and protects supported chapters',()=>{
 assert.equal(reviewMismatch(a,correct('点灯','0'),chapters,units),'unchanged')
 assert.equal(reviewMismatch(a,correct('点灯'),chapters,units),'unsupported-move')
 assert.equal(reviewMismatch(a,correct('点灯','1','x'),chapters,units),'unsupported-move')
 assert.equal(reviewMismatch(a,correct('点灯','1','y'),chapters,units),undefined)
 assert.equal(reviewMismatch(a,correct('离岸'),chapters,units),undefined)
 assert.equal(reviewMismatch({...a,evidence:[]},correct('点灯'),chapters,units),undefined)
 assert.equal(reviewMismatch(a,correct('点灯','保留全文',undefined,'text'),chapters,units),undefined)
 assert.equal(reviewMismatch({...a,kind:'world',facts:{content:'{}'}},correct('点灯','{}',undefined,'content'),chapters,units),'unchanged')
 assert.equal(reviewDisplayValue(a,'name'),a.name)
})

test('655 only complete, cited, single-target identical prose and facts are redundant',()=>{
 const item:ImportArtifact={...a,kind:'character',schema:2,facts:{habits:'听戏'}}
 for(const [field,value] of [['text',item.text],['habits','听戏']]){
  const base=correct('点灯',value,undefined,field)
  const c:ImportConflict={...base,kind:item.kind,status:'pending',source:{...base.source,text:value,value}}
  const check=(change:Partial<ImportConflict>)=>reviewMismatch(item,{...c,...change},chapters,units)
  assert.equal(check({}),'unchanged')
  assert.equal(check({evidence:[]}),undefined)
  assert.equal(check({candidate:{...c.candidate,artifactId:'peer'}}),undefined)
  assert.equal(check({candidate:{...c.candidate,value:value+' '}}),undefined)
  assert.equal(check({source:{...c.source,value:'片段'}}),undefined)
  assert.equal(check({status:'resolved'}),undefined)
  assert.equal(reviewMismatch({...item,origin:'source'},c,chapters,units),undefined)
 }
})

test('655 review maps only existing protected fact paths, with no inherited values or editable aliases',async()=>{
 const {packetReviewField,fieldValue}=await import('../../desktop/core/novel-import-conflict-choices')
 const {importFieldLabel}=await import('../../desktop/shared/novel-import-field-labels')
 const world:ImportArtifact={...a,kind:'world',facts:{content:'{}',attribution:'证人'}}
 for(const f of ['content','attribution']){
  assert.equal(packetReviewField(world,'facts.'+f),f)
  assert.equal(reviewDisplayValue(world,'facts.'+f),world.facts[f])
  assert.equal(packetReviewField({...world,facts:{}},'facts.'+f),'facts.'+f)
 }
 for(const f of ['name','text','__proto__','toString','constructor','content.text','unknown',' content','content ']){
  assert.equal(packetReviewField(world,'facts.'+f),'facts.'+f)
  assert.equal(typeof importFieldLabel(f),'string')
  if(!['name','text'].includes(f))assert.equal(fieldValue(world,f),'')
 }
 assert.equal(packetReviewField({...a,kind:'character',schema:2,facts:{habits:'听戏'}},'facts.habits'),'facts.habits')
})

test('660 review of the very same world Markdown cannot create an unchanged self-conflict',()=>{
 const item:ImportArtifact={...a,kind:'world',schema:2,facts:{entityType:'WORLD'}}
 const body={value:item.text,text:item.text,artifactId:item.id}
 const c:ImportConflict={...correct('点灯',item.text,'x','text'),kind:'world',status:'pending',source:body,candidate:body}
 const check=(change:Partial<ImportConflict>)=>reviewMismatch(item,{...c,...change},chapters,units)
 assert.equal(check({}),'unchanged')
 for(const change of [{candidate:{...body,artifactId:'peer'}},{candidate:{...body,value:item.text+' '}},{source:{...body,value:'部分'}},{evidence:[]},{evidence:[{unitId:'u',quote:'编造'}]},{field:'temporalScope'},{reason:'归属不同'}])assert.equal(check(change),undefined)
 assert.equal(reviewMismatch({...item,origin:'source'},c,chapters,units),undefined)
})
