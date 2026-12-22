import assert from 'node:assert/strict'
import {test} from 'node:test'
import type {RelationPerson,RelationRow} from '../../src/lib/relationship-rules'
import type {ImportArtifact} from '../../desktop/shared/novel-import'
import {correctReciprocalRole} from '../../desktop/core/novel-import-relationship-roles'

const person=(name:string,aliases:string[]=[]):RelationPerson=>({id:name,name,aliases,rows:[]})
const edge=(name:string,p:RelationPerson,description:string):RelationRow=>({name,item:{target:p.name,characterId:p.id,description}})
const card=(p:RelationPerson,occupation='',gender='',text=occupation):ImportArtifact=>({
 kind:'character',origin:'inferred',schema:2,id:p.id,name:p.name,text,facts:{occupation,gender},sourceUnitIds:[],evidence:[]
})
function check(a:RelationPerson,b:RelationPerson,row:RelationRow,rev:RelationRow[],x:ImportArtifact,y:ImportArtifact,source:string,expected:string){
 const run=(r:RelationRow)=>correctReciprocalRole(a,b,r,rev,x,y,[source])
 const original=structuredClone(row),corrected=run(row)
 assert.deepEqual(row,original)
 assert.deepEqual(corrected,{...original,name:expected})
 assert.equal(run(corrected),corrected)
 if(expected===original.name)assert.equal(corrected,row)
}
test('695 a family cannot be the descendant of its own documented descendant',()=>{
 const a=person('北原',['北原家族']),b=person('云茵')
 const row=edge('后裔',b,'云茵是北原家族后裔。'),rev=[edge('后裔',a,'云茵是北原家族的后裔。')]
 const source='众人确认，云茵是北原家族的后裔。'
 for(const line of [source,'假如云茵是北原家族的后裔。','云茵是北原家族的后裔？','小云茵是北原家族的后裔。']){
  check(a,b,row,rev,card(a,'','','北方的古老家族'),card(b),line,line===source?'先祖':'后裔')
 }
 check(a,b,row,[],card(a,'','','北方的古老家族'),card(b),source,'后裔')
 check(b,a,rev[0],[row],card(b),card(a),source,'后裔')
})
test('695 reciprocal father labels need an explicit family statement and the correct child identity',()=>{
 const a=person('玉枝'),b=person('青林'),x=card(a,'','女'),y=card(b)
 const row=edge('父亲',b,'作为玉枝的父亲出席。'),rev=[edge('父亲',a,'玉枝的父亲。')]
 const source='玉枝的父亲青林来了。'
 for(const line of [source,'不是玉枝的父亲青林。','玉枝的父亲青林北去了。','听说玉枝的父亲青林来了。','玉枝的父亲叫其他人。']){
  check(a,b,row,rev,x,y,line,line===source?'女儿':'父亲')
 }
 check(a,b,row,rev,card(a),y,source,'父亲')
 check(a,b,row,[],x,y,source,'父亲')
})
test('695 use a direct command roster, never shared workplace or parallel squad titles',()=>{
 const a=person('夏茗·空山',['夏茗']),b=person('谷泉·清水',['谷泉'])
 const row=edge('上司',b,'队长曾安排夏茗协作。'),rev=[edge('队长',a,'直属队员。')]
 const source='队长谷泉，队员琴心、夏茗和星璇全部到齐。'
 for(const line of [source,'队长谷泉，队员琴心。夏茗来自别队。','队长谷泉，队员琴心、夏茗之父和星璇全部到齐。','听说队长谷泉，队员夏茗全部到齐。']){
  check(a,b,row,rev,card(a),card(b,'探险队队长'),line,line===source?'队员':'上司')
 }
 check(a,b,row,rev,card(a),card(b,'前队长'),source,'上司')
})
test('695 distinguish a fiancé from the future father-in-law with a complete three-person chain',()=>{
 const a=person('晓原'),b=person('青林'),p=person('玉枝')
 a.rows.push(edge('未婚夫',p,'晓原是玉枝的未婚夫。'))
 b.rows.push(edge('父亲',p,'玉枝的父亲。'))
 const row=edge('岳父',b,'在玉枝家相见。'),rev=[edge('未来岳父',a,'晓原是玉枝的未婚夫。青林问：“还好吗？”')]
 const source='玉枝的父亲青林来了。晓原看了眼未婚妻，重新坐下。'
 for(const line of [source,'玉枝的父亲青林来了。晓原看了眼兄长的未婚妻。','玉枝的父亲青林来了。晓原没见过未婚妻。']){
  check(a,b,row,rev,card(a),card(b),line,line===source?'准女婿':'岳父')
 }
 b.rows=[]
 check(a,b,row,rev,card(a),card(b),source,'岳父')
})
test('695 a business owner describing a frequent visitor is not the regular customer',()=>{
 const a=person('青林'),b=person('南安·灵光',['灵光先生']),row=edge('熟客',b,'灵光经常到青林的店里。')
 const source='茶楼的老板青林开口道：“你好吗？”\n“灵光是位商人，经常到我这里来。”青林回忆道。'
 for(const line of [source,source.replace('青林回忆','玉枝回忆'),source.replace('经常','不经常'),source.replace('老板','朋友')]){
  check(a,b,row,[],card(a,'茶楼老板；据说曾是职员'),card(b),line,line===source?'店主':'熟客')
 }
 check(a,b,row,[],card(a,'据说是茶楼老板'),card(b),source,'熟客')
})
test('695 identify hosts and multiple clients from the act of receiving them, not mere co-occurrence',()=>{
 const a=person('青林'),x=card(a,'书行接待及带看职员')
 for(const name of ['晓原','夏茗','玉枝']){
  const b=person(name),row=edge('客户',b,'青林接待'+name+'。')
  const source='青林打开了大门，让晓原、夏茗和玉枝能仔细打量。'
  for(const line of [source,'青林接待了'+name+'。','青林看见了'+name+'。','书行的同事接待了'+name+'。青林在场。','青林没有接待'+name+'。']){
   check(a,b,row,[],x,card(b),line,line===source||line==='青林接待了'+name+'。'?'接待':'客户')
  }
  check(a,b,row,[],card(a,'据说曾是接待员'),card(b),source,'客户')
  check(a,b,row,[],card(a,'书行接待职员'),card(b),'青林打开了门，让'+name+'能打量院子。','客户')
 }
})
