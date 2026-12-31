import assert from 'node:assert/strict'
import {test} from 'node:test'
import {preserveBodySpacing} from '../../desktop/main/novel-import-recognition'
import type {ImportUnit} from '../../desktop/shared/novel-import'

const parts=():ImportUnit[]=>['甲','\r\n','\n','乙'].map((text,index)=>{
 const start=[0,1,3,4][index]
 return {id:String(index),fileId:'f',part:'正文',text,start,end:start+text.length,kind:index===0||index===3?'body':'unknown'}
})
test('L01 仅完整回执中前后同文件的正文连续空白保留，位置和字符不变',()=>{
 const units=parts()
 preserveBodySpacing(units,new Set(units.map(u=>u.id)))
 assert.ok(units.every(u=>u.kind==='body'))
 assert.deepEqual(units,parts().map(u=>({...u,kind:'body'})))
})
test('L01 空白不能跨越未知、排除、附件、其他类别、来源及缺口，不覆盖文字或未处理项',()=>{
 for(const change of [{kind:'unknown'},{kind:'excluded'},{kind:'scene'},{part:'附录'},{fileId:'x'},{start:5}]){
  const units=parts();Object.assign(units[3],change)
  preserveBodySpacing(units,new Set(units.map(u=>u.id)))
  assert.ok(units.slice(1,3).every(u=>u.kind==='unknown'))
 }
 for(const index of [0,1,2,3]){
  const units=parts()
  preserveBodySpacing(units,new Set(units.filter((_,i)=>i!==index).map(u=>u.id)))
  assert.deepEqual(units,parts())
 }
 const text=parts()
 text[1].text='内容'
 preserveBodySpacing(text,new Set(text.map(u=>u.id)))
 assert.equal(text[1].kind,'unknown');assert.equal(text[2].kind,'unknown')
})
