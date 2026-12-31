import assert from 'node:assert/strict'
import {test} from 'node:test'
import {chineseEdition} from '../../desktop/core/novel-import-chinese-edition'
import {serialContents} from '../../desktop/core/novel-import-serial-contents'
import type {PrintRow} from '../../desktop/core/novel-import-printed-series'

const names=['灯市','雨帘','归帆','新桥','远山']
const titles=names.map((name,i)=>'第 '+(i+1)+' 章 '+name)
const topics=['钟声来自海底','守夜人看错了地图']
const prose=['## 船舱里的书信','作者：钟离','有人敲了三下门，“是否继续创作第 4 章？”',
 '---','⚓ 舟行江上，岸旁人家熄了灯。'.repeat(9),'**【日志存档完毕】**','封套里还夹着一页诗。']
const report=['## 📌 本章剧情总结','| 章节 | 剧情 | 重要度 |','|---|---|---|',
 ...topics.map(t=>'| 第 3 章 | '+t+' | ⭐⭐⭐ |'),'---','## 后续伏笔',
 '1. **灯塔在哪里？** - 第 4 章揭示','2. **未拆的信** - 第 5 章揭晓','---',
 '**小舟，第 3 章已完成！**','**主要剧情**:',...topics.map(t=>'- ✅ '+t),
 '**是否继续创作第 4 章？**','或者想调整剧情走向？','---']
const summary=['**【总字数**: 约 2 万字】','---','## 📊 全书统计','| 卷名 | 章节 | 状态 |','|:---|---:|---|',
 '| 第一卷：雾渡 | 第 1-2 章 | ✅ 完成 |','| 第二卷：破晓 | 第 3-5 章 | ✅ 完成 |',
 '**总章节**: 5 章','**总字数**: 约 2 万字','---','**🎉 《桥下》创作完成！**','---']
function manuscript(n:string,appendix=true){
 const rows=['# 《桥下》','作者：小舟','类型：悬疑','主题：夜航与故乡','创作完成：2024-12-21',
  '总章节：5 章','总字数：约 2 万字','---','## 目录',...titles.map((t,i)=>'- [# '+t+'](#第'+(i+1)+'章)'),'---']
 for(const [i,title] of titles.entries()){
  rows.push('# '+title,...prose,'---')
  if(i===1)rows.push('**【第一卷 完】**')
  if(i===4)rows.push('**【全书完】**')
  rows.push('**【第 '+(i+1)+' 章 完】**','**字数**: 3,146 字')
  if(i===1)rows.push('**【第一卷：雾渡 - 完】**')
  if(i===4)rows.push(...summary)
  else rows.push('---')
  if(i===2&&appendix)rows.push(...report)
 }
 return rows.join(n)+n
}
function parse(text:string){
 const rows:PrintRow[]=[]
 for(const m of text.matchAll(/[^\r\n]+/gu)){
  const value=m[0].trim()
  if(value)rows.push({value,start:m.index,end:m.index+m[0].length,index:rows.length})
 }
 return serialContents(text,rows,x=>Number(x)||'零一二三四五六七八九'.indexOf(x))
}
for(const n of ['\n','\r\n\r\n'])for(const withReport of [true,false]){
 test('F7 互证目录、非等长分卷、逐章统计与原件偏移，保留正文题注 '+n.length+'/'+withReport,()=>{
  const text=manuscript(n,withReport),book=parse(text)
  assert.ok(book)
  assert.deepEqual(book.entries.map(e=>e.volume),['雾渡','雾渡','破晓','破晓','破晓'])
  assert.deepEqual(book.entries.map(e=>e.title),titles)
  const body=book.drops.slice().reverse().reduce((s,[a,b])=>s.slice(0,a)+s.slice(b),text)
  assert.equal(body,titles.map(t=>['# '+t,...prose].join(n)+n).join(''))
  assert.equal(chineseEdition(text)?.body,body)
  for(const [i,entry] of book.entries.entries()){
   assert.equal(entry.lines.length,1)
   const row=entry.lines[0]
   assert.equal(text.slice(row.start,row.end),'# '+titles[i])
  }
 })
}

test('F7 卷表和完成统计允许中文标点与紧排字数，标记样式不得影响原始题头和正文',()=>{
 const text=manuscript('\n',false).replaceAll('《桥下》','《渡口纪事》').replaceAll('雾渡','长夏')
  .replaceAll('破晓','新雪').replaceAll('**【总字数**: 约 2 万字】','**总字数**：约2万字')
  .replaceAll('**总字数**: 约 2 万字','**总字数**：约2万字').replaceAll('**总章节**: 5 章','**总章节**：5章')
  .replace('🎉 《渡口纪事》创作完成！','《渡口纪事》已完结。').replaceAll('✅ 完成','已完成')
  .replaceAll('- [# 第','* [# 第').replaceAll(' 章 归帆',' 章 归航')
 const book=chineseEdition(text)
 assert.ok(book)
 assert.deepEqual(book.cuts.map(c=>c.volume),['长夏','长夏','新雪','新雪','新雪'])
 assert.equal(book.cuts[2].title,'第 3 章 归航')
})

test('F7 目录错位、章号冲突、卷末缺证、额外标题和数据断层都不推断',()=>{
 const original=manuscript('\n')
 const mutations=[
  ['#第2章)','#第1章)'],['- [# 第 3 章 归帆]','- [# 第 3 章 返航]'],
  ['\n# 第 4 章','\n# 第 6 章'],['**【第 4 章 完】**','**【第 5 章 完】**'],
  ['第一卷：雾渡 - 完','第二卷：雾渡 - 完'],['**【第一卷：雾渡 - 完】**',''],
  ['| 第一卷：雾渡 |','| 第一卷：雾都 |'],['第 3-5 章 |','第 2-5 章 |'],
  ['第 3-5 章 |','第 4-5 章 |'],['第 3-5 章 |','第 3-4 章 |'],
  ['第二卷：破晓','第二卷：雾渡'],['总章节：5','总章节：6'],
  ['**总章节**: 5','**总章节**: 4'],['**【全书完】**',''],
  ['作者：钟离','## 第六章 夹页'],['作者：钟离','第六章 夹页'],
  ['**字数**: 3,146 字',''],['**【第一卷 完】**','**【第二卷 完】**'],
  ['创作完成：2024-12-21','创作完成：他熄灭蜡烛走向窗边'],
  ['**总字数**: 约 2 万字','**总字数**: 约 3 万字'],
 ]
 for(const [find,repl] of mutations){
  const changed=original.replace(find,repl)
  assert.notEqual(changed,original)
  assert.equal(parse(changed),undefined,find)
  assert.equal(chineseEdition(changed),undefined,find)
 }
})

test('F8 报告要逐行核实，不能从章完跳到下一章，一并删去对白、诗行、题注或遗漏的回目',()=>{
 const text=manuscript('\n')
 const intro='# 第 1 章 灯市\n',markers=['## 目录','- [# 第 3 章',intro,'**【第 2 章 完】**','**字数**:','## 📌','| 第 3 章 |',
  '## 后续伏笔','**小舟，','- ✅','**是否继续','或者想调整','\n# 第 4 章','## 📊','| 第二卷：','**总字数**:']
 for(const mark of markers){
  const at=text.indexOf(mark)
  assert.ok(at>=0,mark)
  for(const insert of ['“我还没有讲完。”','清风送远舟','作者：梁小二','## 第六章 补遗']){
   const changed=text.slice(0,at)+insert+'\n'+text.slice(at)
   assert.equal(parse(changed),undefined,mark)
   assert.equal(chineseEdition(changed),undefined,mark)
  }
 }
 assert.equal(parse(text+'另有一段尾声。\n'),undefined)
 for(const [a,b] of [['**小舟，第 3 章已完成！**',''],['## 📌 本章剧情总结',''],['| 章节 | 剧情 | 重要度 |',''],
  ['**是否继续创作第 4 章？**','**是否继续创作第 5 章？**'],['- ✅ 钟声来自海底','- ✅ 另有不相干的一段故事'],
  ['| 第 3 章 | 钟声来自海底','| 第 3 章 | “门外有人！”'],['1. **灯塔在哪里？** - 第 4 章揭示','1. 她决定离去。']]){
  assert.equal(parse(text.replace(a,b)),undefined,a)
 }
})

import {source} from '../helpers/novel-import-wizard-fixture'
import {importSourceUnits} from '../../desktop/core/novel-import'
import {prepareEdition,verifiedEdition} from '../../desktop/core/novel-import-editions'
import type {ImportSession} from '../../desktop/shared/novel-import'

test('F10 已互证的卷首目录字段不应把后面整书预标为主题，人工分类保留',()=>{
 const raw=manuscript('\n\n'),file=source(raw,'测试.txt','serial')
 const s={files:[file],units:importSourceUnits(file),workingRevision:0} as ImportSession
 const manual=structuredClone(s)
 manual.units.at(-1)!.kind='character'
 assert.equal(prepareEdition(manual),false)
 assert.equal(manual.units.at(-1)!.kind,'character')
 assert.equal(s.units.at(-1)!.kind,'theme')
 assert.ok(prepareEdition(s))
 assert.deepEqual([...new Set(s.units.filter(u=>u.kind!=='excluded').map(u=>u.kind))],['unknown'])
 assert.equal(verifiedEdition(s)?.body,chineseEdition(raw)?.body)
})

test('F10 不吞未编入目录的卷章，不覆盖章内重复出现的分类标题',()=>{
 for(const label of ['**第八十一章 补充章**','●第八十一章 补充章','## 卷九 续编','主题：夜行','## 主题设定','【主题】','人物：乘客']){
  const raw=manuscript('\n\n').replace(prose[0],label+'\n\n'+prose[0])
  const file=source(raw,'测试.txt','serial')
  const s={files:[file],units:importSourceUnits(file),workingRevision:0} as ImportSession
  assert.equal(prepareEdition(s),false,label)
  assert.equal(s.units.filter(u=>u.kind!=='excluded').map(u=>u.text).join(''),raw)
 }
})
