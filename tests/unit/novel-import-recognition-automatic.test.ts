import assert from 'node:assert/strict'
import {test} from 'node:test'
import {splitImportUnits} from '../../desktop/core/novel-import'
import {excludeVerifiedCatalogue,resolveNumberedTextUnits} from '../../desktop/core/novel-import-numbered-text'
import {preserveBodySpacing} from '../../desktop/main/novel-import-recognition'
import {source} from '../helpers/novel-import-wizard-fixture'
import type {ImportUnit} from '../../desktop/shared/novel-import'

const front='书名：纸船\r\n作者：虚构\r\n\r\n简介：\r\n出海的故事。\r\n\r\n内容标签：旅行\r\n\r\n搜索关键字：船\r\n==========\r\n\r\n'
const repeated='更多内容请访问 www.example.test'
const prose='小船穿过港湾🌊。'.repeat(65)+'\r\n\r\n'
const note='作者有话要说：\r\n'+'这是本节的补充说明。'.repeat(150)+'\r\n\r\n'
const header=(n:number)=>'☆、'+n+'出海\r\n\r\n'
const body=header(1)+prose+'\r\n\r\n'+repeated+'\r\n'+header(2)+prose+repeated+'\r\n\r\n'+prose+header(3)+prose+note+repeated+'\r\n\r\n'+prose
function sample(text=front+body){
 const file=source(text,'合成.txt','f')
 const units=splitImportUnits([file])
 excludeVerifiedCatalogue({files:[file],units,workingRevision:0})
 for(const u of units)if(u.text.startsWith('小船'))u.kind='body'
 return {files:[file],units,workingRevision:0}
}
type Sample=ReturnType<typeof sample>
function resolve(s:Sample,covered=new Set(s.units.filter(u=>u.kind!=='excluded').map(u=>u.id))){
 resolveNumberedTextUnits(s,covered)
 preserveBodySpacing(s.units,covered)
}
function unchanged(s:Sample,covered?:Set<string>){
 const before=structuredClone(s)
 resolve(s,covered)
 assert.deepEqual(s,before)
}
function copyUnit(u:ImportUnit,offset:number){
 return {...u,id:u.id+'-new',start:u.start+offset,text:u.text.slice(offset)}
}

test('A01 书前结构与章节证据同时成立，站点提示、混合标题、作者附言和续片随正文逐字保留',()=>{
 const s=sample(),original=structuredClone(s.units)
 assert.equal(s.units.filter(u=>u.kind==='excluded').map(u=>u.text).join(''),front)
 resolve(s)
 assert.deepEqual(s.units,original.map(u=>({...u,kind:u.end<=front.length?'excluded':'body'})))
 assert.equal(s.units.filter(u=>u.kind==='body').map(u=>u.text).join(''),body)
 assert.equal(s.files[0].text,front+body)
})
test('A02 不能自动排除不完整书前、混入的独立资料、已分类文案或与标题共片的介绍',()=>{
 for(const intro of [front.replace('作者：','撰稿人：'),front.replace('简介：','序章'),front.replace('内容标签：','角色卡：'),front.replace('搜索关键字：','第一章 '),front.replace('出海的故事。','世界观设定：海洋'),front.trimEnd()+'\r\n',front+'序言\n\n']){
  const s=sample(intro+body)
  resolve(s)
  assert.ok(!s.units.some(u=>u.kind==='excluded'))
 }
 const conflict=sample()
 conflict.units[1].kind='body'
 unchanged(conflict)
})
test('A02 证据缺失、来源或阶段不合规时不自动分类',()=>{
 for(const edit of [
  (s:Sample)=>{s.units.forEach(u=>u.kind='unknown')},
  (s:Sample)=>{s.files.push(source('第二份','另一本.txt','g'))},
  (s:Sample)=>{s.files[0].format='md'},
  (s:Sample)=>{s.units.at(-1)!.part='附录'},
  (s:Sample)=>{s.files[0].parts=[{kind:'attachment',name:'附件',start:0,end:s.files[0].text.length}]},
  (s:Sample)=>{s.files[0].requiresEncodingConfirmation=true},
  (s:Sample)=>{s.units.at(-1)!.kind='excluded'},
  (s:Sample)=>{s.units.at(-1)!.kind='character'},
  (s:Sample)=>{s.workingRevision=1},
  (s:Sample)=>{s.units.at(-1)!.end--},
  (s:Sample)=>{s.units[3].text+='篡改'},
  (s:Sample)=>{Object.assign(s,{chapterDetection:{mode:'manual'}})},
 ]){
  const s=sample();edit(s);unchanged(s)
 }
 const partial=sample()
 unchanged(partial,new Set([...partial.units.slice(0,-1),partial.units[0]].map(u=>u.id)))
 unchanged(sample(front+body.replace('☆、2','☆、4')))
})
test('A03 相邻待定正文不能靠新判定扩散，单次引用、非独立网址和软分段的附言续文仍需核对',()=>{
 for(const extra of ['另一份说明。','请访问 www.single.example','曾有人说'+repeated,'无标题的下一段。','角色卡：船长']){
  const s=sample(front+body.replace(note,note+extra+'\r\n\r\n'))
  resolve(s)
  assert.equal(s.units.find(u=>u.text.startsWith(extra))!.kind,'unknown')
 }
 const cut=sample()
 const index=cut.units.findIndex(u=>u.text.startsWith('作者有话'))
 const original=cut.units[index]
 cut.units.splice(index,1,{...original,end:original.start+40,text:original.text.slice(0,40)},copyUnit(original,40))
 resolve(cut)
 assert.equal(cut.units[index+1].kind,'unknown')
})
test('A03 仅在有足量模型正文的章节内补足，不用空白或已补足标题推断另一章',()=>{
 const s=sample()
 for(const unit of s.units)if(unit.start>=s.files[0].text.indexOf(header(3)))unit.kind='unknown'
 resolve(s)
 assert.ok(s.units.filter(u=>u.start>=s.files[0].text.indexOf(header(3))).every(u=>u.kind==='unknown'))
})

test('A02 书前 Markdown、括号标题和独立资料不能被简介覆盖',()=>{
 for(const tag of ['# 序章','【正文】','角色：甲','附件','文风：清新','主题：相遇','[物品]','人物设定：航海家']){
  const s=sample(front.replace('出海的故事。',tag)+body)
  resolve(s)
  assert.equal(s.units[0].kind,'unknown',tag)
 }
})
test('A03 提示或附言自身不能证明章节内有正文',()=>{
 for(const ancillary of [((repeated+'\n').repeat(12)+'\n'),note]){
  const s=sample(front+header(1)+ancillary+header(2)+ancillary+header(3)+ancillary)
  for(const u of s.units)if(!u.text.includes('☆')&&u.start>=front.length)u.kind='body'
  resolve(s)
  assert.equal(s.units[0].kind,'unknown')
 }
})
test('A03 重复对白和夹在作者附言前的独立文字不自动归类',()=>{
 for(const extra of ['他说，请访问 www.example.test。','另有附表。\n作者有话要说：写在结尾。']){
  const s=sample(front+body.replaceAll(repeated,extra))
  resolve(s)
  assert.ok(s.units.filter(u=>u.text.trim()===extra).every(u=>u.kind==='unknown'))
 }
})
test('A03 达到切片上限时不能越过被切开的段落分隔符',()=>{
 for(const [a,b] of [['\n','\n'],['\r','\n  \r\n'],['\r\n ',' \r\n'],['\r\n\r','\n']]){
  const text='作者有话要说：'.padEnd(1000-a.length,'甲')+a+b+'独立资料。\n\n'
  const s=sample(front+body.replace(note,text))
  resolve(s)
  assert.equal(s.units.find(u=>u.text.includes('独立资料。'))!.kind,'unknown')
 }
})

const tale='浪花散去后，小船又启程了。'
function mixed(position:'opening'|'middle',opening=header(2),mark=repeated,continuation=tale.repeat(135)){
 const left=position==='middle'?tale.repeat(101)+'\r\n':''
 const s=sample(front+header(1)+prose+repeated+'\r\n\r\n'+opening+left+mark+'\r\n'+continuation+'\r\n\r\n'+prose+header(3)+prose+repeated+'\r\n\r\n'+prose)
 const n=s.units.findIndex(u=>u.text.includes(mark)&&u.text.length>100)
 for(const [i,u] of s.units.entries())if(i!==n&&u.text.trim()&&u.start>=front.length&&u.text.trim()!==repeated)u.kind='body'
 return {s,n}
}
test('A05 章首重复提示与叙事同片，标题只限定范围，右侧硬切有已判定的同段正文',()=>{
 for(const position of ['opening','middle'] as const){
  const {s,n}=mixed(position)
  const original=s.files[0].text
  assert.equal(s.units[n].text.length,1000)
  resolve(s)
  assert.equal(s.units[n].kind,'body')
  assert.equal(s.units.filter(u=>u.kind==='body').map(u=>u.text).join(''),original.slice(front.length))
 }
 const first=(repeated+'\r\n').length
 const {s,n}=mixed('opening','\r\n'+header(2),repeated,tale.repeat(60).padEnd(999-first,'甲')+'🌊'+tale.repeat(55))
 assert.equal(s.units[n].text.length,999)
 resolve(s)
 assert.equal(s.units[n].kind,'body')
})
test('A06 相邻项不能由本轮推断，缺少强切、相邻正文或叙事证据的混合片仍需核对',()=>{
 for(const position of ['opening','middle'] as const){
  for(const delta of [-1,1]){
   const {s,n}=mixed(position)
   s.units[n+delta].kind='unknown'
   resolve(s)
   assert.equal(s.units[n].kind,'unknown')
  }
 }
 for(const {s,n} of [
  mixed('opening',header(2),'更多内容请访问 www.single.example'),
  mixed('opening',header(2),repeated,tale.repeat(38)),
  mixed('opening',header(2),repeated,'资料'.repeat(666)),
  mixed('opening',header(2),repeated,tale.repeat(40)+'\r\n角色卡：乙\r\n'+tale.repeat(85)),
  mixed('opening',header(2),repeated,tale.repeat(45).padEnd(999-repeated.length-2,'乙')+'\n\n'+tale.repeat(65)),
  mixed('opening',header(2)+'无关说明\r\n\r\n'),
 ]){
  assert.ok(n>0)
  resolve(s)
  assert.equal(s.units[n].kind,'unknown')
 }
})

test('A06 左片跨越章节时不借用前章叙事判断混合片',()=>{
 const prior=tale.repeat(60).padEnd(970,'甲')
 const story=header(1)+prose+repeated+'\r\n\r\n'+prior+'\r\n☆、2出海\r\n'+tale.repeat(4)+'\r\n'+repeated+'\r\n'+tale.repeat(170)+'\r\n\r\n'+prose+header(3)+prose+repeated+'\r\n\r\n'+prose
 const s=sample(front+story)
 const n=s.units.findIndex(u=>u.text.includes(repeated)&&u.text.length===1000)
 assert.ok(n>0&&s.units[n-1].text.includes('☆、2'))
 for(const [i,u] of s.units.entries())if(i!==n&&u.start>=front.length&&u.text.trim()!==repeated)u.kind='body'
 resolve(s)
 assert.equal(s.units[n].kind,'unknown')
})

test('A07 仅预排除完整书前结构，不改动已有明确分类或独立材料',()=>{
 for(const manual of ['body','excluded','character'] as const){
  const file=source(front+body,'新稿.txt','f'),units=splitImportUnits([file])
  units[1].kind=manual
  const before=structuredClone(units)
  excludeVerifiedCatalogue({files:[file],units,workingRevision:0})
  assert.deepEqual(units,before)
 }
})
