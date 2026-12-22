import {test} from 'node:test'
import assert from 'node:assert/strict'
import {auditVolumeEntities,type NativeEntities} from '../../scripts/audit-volume-entities'
import type {ImportArtifact} from '../../desktop/shared/novel-import'
import type {WizardCandidate,WizardTask} from '../../desktop/shared/novel-import-wizard'

const note='（可靠性：人物推测；信息来源：合成叙述者；适用时间范围：早期）'
function book(){
 const materials:ImportArtifact[]=[]
 const candidates:WizardCandidate[]=[],tasks:WizardTask[]=[]
 function add(id:string,kind:WizardCandidate['kind'],name:string,text:string,facts:Record<string,string>={}){
  materials.push({id,kind:kind==='world-setting'?'world':kind,name,text:text+note,facts,origin:'confirmed',sourceUnitIds:[],evidence:[]})
  candidates.push({id,kind,name,selected:true,parentId:facts.worldId??facts.parentId,chapterCount:1,aliases:[],sourceArtifactIds:[],sources:['body']})
  tasks.push({id:'task-'+id,kind:'entity',candidateId:id,state:'done',attempts:0})
 }
 add('c','character','合成姓名','介绍',{roleType:'PROTAGONIST'})
 add('i','item','合成手札','物品摘要')
 add('s','scene','同名','位置一',{entityType:'PLACE'})
 add('t','scene','同名','位置二',{entityType:'PLACE'})
 add('u','scene','入口','门',{entityType:'PLACE',parentId:'s'})
 add('w','world','上界','上',{entityType:'WORLD'})
 add('v','world','下界','下',{entityType:'WORLD',parentId:'w'})
 add('hidden-token','world-setting','制度','内容',{entityType:'SETTING',worldId:'v',settingType:'SOCIETY',content:JSON.stringify({text:'合成专用标记'+note})})
 const native:NativeEntities={
  actors:[{id:'new1',name:'合成姓名',bio:'介绍',roleType:'PROTAGONIST'}],
  items:[{id:'new2',name:'合成手札',description:'物品摘要'}],
  places:[{id:'new3',name:'同名',description:'位置二',parentId:null,coordinates:''},{id:'new4',name:'同名',description:'位置一',parentId:null,coordinates:''},{id:'new5',name:'入口',description:'门',parentId:'new4',coordinates:''}],
  worlds:[{id:'new6',name:'上界',description:'上',parentId:null},{id:'new7',name:'下界',description:'下',parentId:'new6'}],
  settings:[{id:'new8',name:'制度',worldId:'new7',type:'SOCIETY',content:{text:'合成专用标记'},parentId:null}]
 }
 const version=structuredClone(materials)
 const audit=()=>auditVolumeEntities({candidates,tasks,materials,version,native})
 return {materials,candidates,tasks,native,version,audit}
}
test('653 publication joins cleaned names, text and references without exposing identifiers or text',()=>{
 const {audit}=book(),r=audit()
 assert.equal(r.nativeExact,true)
 assert.equal(r.funnelExact,true)
 assert.equal(r.groups.scene.matched,3)
 assert.equal(r.groups.world.matched,2)
 assert.equal(r.groups.setting.matched,1)
 assert.doesNotMatch(JSON.stringify(r),/合成|hidden-token|new[1-8]/u)
})
test('653 equal counts cannot hide replacements, duplicate descriptions or a changed field',()=>{
 const b=book()
 b.native.places[1].description='位置二'
 b.native.actors[0].roleType='SUPPORTING'
 b.native.items[0].name='替换'
 b.native.settings[0].content={text:'同名异文'}
 const r=b.audit()
 assert.equal(r.nativeExact,false)
 for(const kind of ['scene','character','item','setting'] as const)assert.equal(r.groups[kind].fieldMissing,1)
})
test('653 wrong same-name parent, world owner and cyclic world parent are detected',()=>{
 const b=book()
 b.native.places[2].parentId='new3'
 b.native.settings[0].worldId='new6'
 b.native.worlds[0].parentId='new7'
 const r=b.audit()
 assert.equal(r.nativeExact,false)
 assert.equal(r.groups.scene.ownershipMismatch,1)
 assert.equal(r.groups.setting.ownershipMismatch,1)
 assert.ok(r.groups.world.ownershipMismatch>0)
})
test('653 missing record, duplicate IDs, deselections and omitted successful tasks stay distinct',()=>{
 const b=book()
 b.version[0].id='substitution'
 b.candidates[1].selected=false
 b.tasks.push({...b.tasks[2],id:'another',state:'skipped'})
 b.tasks.push({id:'orphan',kind:'entity',state:'failed',attempts:4})
 b.materials.splice(3,1)
 b.version.pop()
 const r=b.audit()
 assert.equal(r.funnelExact,false)
 assert.equal(r.orphanTasks,1)
 assert.equal(r.groups.item.notSelected,1)
 assert.equal(r.groups.character.preToVersion.missing,1)
 assert.equal(r.groups.character.preToVersion.extra,1)
 assert.equal(r.groups.scene.skipped,1)
 assert.equal(r.groups.scene.duplicateTasks,1)
 assert.equal(r.groups.scene.doneToPre.missing,1)
 assert.equal(r.groups.setting.preToVersion.missing,1)
})
test('653 scene and item profile prose is cleaned while raw copies retain exact markup',()=>{
 const b=book()
 const set=(id:string,field:string,value:string)=>{
  for(const list of [b.materials,b.version]){
   const a=list.find(x=>x.id===id)!
   a.schema=2;a.facts[field]=value+note
  }
 }
 set('s','entryMethod','开门')
 set('i','acquisition','拾取')
 set('c','backstory','背景')
 assert.equal(b.audit().nativeExact,false)
 Object.assign(b.native.places[1],{entryMethod:'开门'})
 Object.assign(b.native.items[0],{acquisition:'拾取'})
 Object.assign(b.native.actors[0],{backstory:'背景'})
 assert.equal(b.audit().nativeExact,true)
 b.version[1].text='<import-markdown>物品摘要</import-markdown>'
 assert.equal(b.audit().nativeExact,true)
 assert.equal(b.audit().groups.item.changedAtSave,1)
 b.version[1].origin='source'
 assert.equal(b.audit().nativeExact,false)
})
test('653 a setting attached to a valid but different world is not considered matched',()=>{
 const b=book()
 b.native.settings[0].worldId=b.native.worlds[0].id
 const r=b.audit()
 assert.equal(r.groups.setting.ownershipMismatch,1)
 assert.equal(r.groups.world.matched,2)
 assert.equal(r.nativeExact,false)
})
