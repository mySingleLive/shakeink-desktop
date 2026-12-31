import test from 'node:test'
import assert from 'node:assert/strict'
import {importSourceUnits,importStructureAvailable} from '../../desktop/core/novel-import'
import {formatImportChapterProse} from '../../desktop/core/novel-import-prose'
import type {ImportFile} from '../../desktop/shared/novel-import'

test('707 附言的排除范围遇到原书父标题或目标题立即停止',()=>{
 for(const next of ['第二篇 故乡','第二目 归来','第二卷','第２目 终章','## 第二篇 故乡','# **第二部 北岸**','第二篇、归来','第二部，抵达']){
  const text='第一章 清晨\n小雨淅沥。\n第一部总结\n感谢读者！\n'+next+'\n第二章 晚霞\n月亮升起。'
  const file:ImportFile={id:'f',name:'行旅.txt',path:'行旅.txt',format:'txt',bytes:Buffer.byteLength(text),hash:'0'.repeat(64),text,included:true}
  const units=importSourceUnits(file)
  assert.equal(units.filter(u=>u.kind==='excluded').map(u=>u.text).join(''),'第一部总结\n感谢读者！\n',next)
  assert.equal(importStructureAvailable({files:[file],units:[{...units[0],text:next,kind:'body'}]}),true,next)
 }
})
test('707 归档时避免重复全角或带空格的层级标题，保留开头与回目相似的正文',()=>{
 const prose=(content:string,title:string)=>formatImportChapterProse(content,{title}).text
 assert.equal(prose('第１部 北方\n第 1 篇 冬\n第一章 雪\n凛冬将至。','第一章 雪'),'凛冬将至。')
 assert.equal(prose('第一部 北岸\n第一卷、旧城\n第一章 秋\n正文甲。','第一章 秋'),'正文甲。')
 assert.equal(prose('第一章 开始\n第一回合\n鼓声响起。','第一章 开始'),'第一回合\n\n鼓声响起。')
 assert.equal(prose('第一节课\n窗外下雨。','未分章正文'),'第一节课\n\n窗外下雨。')
})
