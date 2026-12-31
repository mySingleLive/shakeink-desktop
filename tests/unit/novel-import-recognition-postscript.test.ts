import {test} from 'node:test'
import assert from 'node:assert/strict'
import {importExcludedRanges,importSourceUnits,sourceBody,validateImportCoverage} from '../../desktop/core/novel-import'
import {collectImportStructureCandidates,commitImportStructure,localImportStructureDecision} from '../../desktop/core/novel-import-structure'
import type {ImportFile,ImportSession} from '../../desktop/shared/novel-import'

const story='　　🌧️山谷里开始下雨，松鼠抱着果子跑进树洞。'.repeat(22)
const opening='第一章 山谷'
const next='第二章 树洞'
const file=(text:string,extra:Partial<ImportFile>={}):ImportFile=>({
 id:'f',name:'街灯.txt',path:'/tmp/synthetic.txt',bytes:Buffer.byteLength(text),text,format:'txt',hash:'x',included:true,...extra,
})
function kept(text:string,extra:Partial<ImportFile>={}){
 const f=file(text,extra),units=importSourceUnits(f)
 const s={files:[f],units} as ImportSession
 validateImportCoverage(s)
 assert.equal(units.map(u=>u.text).join(''),text)
 assert.ok(units.every(u=>u.text===text.slice(u.start,u.end)&&u.text.isWellFormed()))
 return units.filter(u=>u.kind!=='excluded').map(u=>u.text).join('')
}

test('MV1 中间章独立的编辑解释，只排除该行及终止符，卷章之间的空行保持原样',()=>{
 for(const nl of ['\r\n','\n','\r']){
  const a=[opening,story,''].join(nl),b=['','',next,story].join(nl)
  for(const note of ['　　PS：本章有两处译名，前者来自法语，后者来自德语。','p.s. 3: 修正了上一章的错别字。']){
   const text=a+note+nl+b
   assert.deepEqual(importExcludedRanges(file(text)),[[a.length,a.length+note.length+nl.length]])
   assert.equal(kept(text),a+b)
  }
 }
})

test('MV1 结尾成组的编号消息后仍有独立故事，整段续写及对白原样保留',()=>{
 const a=[opening,story,'番外','','旅途（一）',story,'（旅途完）',''].join('\n')
 const b='雨渐渐停了，树洞外有了脚步声。\n她抬头说：\n“回家吗？”'
 const notes=['  PS1：彩蛋来自旅途中偶遇的一件趣事。','　　PS2: 如果再写一位人物的故事，我会这样写：',''].join('\n')
 assert.equal(kept(a+notes+b),a+b)
 assert.equal(kept(a+notes+story.repeat(5)+b),a+story.repeat(5)+b)
 const msg='PS：感谢各位读者的支持！'
 assert.equal(kept(a+msg),a)
 assert.equal(kept(a+msg+'\n番外 二\n'+b),a+'番外 二\n'+b)
})

test('MV1 不把叙事、书信、引语、标题、未核实的附记或落款当成作者附言',()=>{
 const a=[opening,story,''].join('\n')
 for(const lines of [
  ['PS：中段说明。','夜色降临。'],['PS：他明天就回来了。'],['PS：下一章的名字'],
  ['“PS：谢谢读者的支持。”'],['他说：','“这封信还没写完，','PS：感谢读者支持。','愿你安好。”'],
  ['她打开了一封信。','亲爱的姐姐：','请保重。','','PS：感谢各位读者的支持！'],
  ['她在笔记里写道：','PS：明天继续更新。'],['PS：感谢各位读者的支持！他合上信。'],
  ['PS：第三章 倒下的松树'],['PS：尾声'],['PS：感谢各位读者的支持，随后他转过身去。'],
  ['PS：感谢各位读者的支持，他合上了信封。'],['PS：故事并没有结束。'],
  ['PS：前者点头，后者摇头。'],['PS：明天更新系统时，他们再见面。'],
  ['PS：明天我将独自完成系统更新。'],['PS：明天系统更新。'],
  ['PS：感谢你对我工作的支持。'],['PS：谢谢你订阅。'],
  ['PS：有两种药，前者用于镇痛，后者用于消毒。'],
  ['PS：城里的两种药可分为红、蓝，前者用于镇痛，后者用于消毒。'],
  ['PS：有两道黑影，前者来自北边，后者来自南边。'],
  ['PS：有两种黑影，前者来自北边，后者来自南边。'],
  ['PS：感谢第三章 雨夜的支持！'],['PS：番外第三章 海滨结束。'],
  ['PS：感谢读者支持，第三章 雨夜'],['风吹过。','"她轻声念出：','PS：感谢各位读者的支持！','明天就会开船。"'],
  ['PS：正文从这里继续。','天亮了。'],['　　PS：','一九八六年五月五日。'],
  ['PS1：他将木栓插进门里。','PS2：她的手停在半空。'],
  ['PS：这个说法有两种，前者可疑，后者可信。','法官敲了敲桌子。'],
 ]){
  const text=a+lines.join('\n')
  assert.equal(kept(text),text,lines[0])
 }
 const short=opening+'\n她走了。\nPS：感谢各位读者的支持！'
 assert.equal(kept(short),short)
 const prefix=a+'（旅途完）\nPS1：他将木栓插进门里。\n'
 const thought='PS2：如果另写一位人物的故事，我会这样写：'
 assert.ok(kept(prefix+thought).startsWith(prefix))
 assert.equal(kept(a+'PS：明天照常更新。'),a)
 const prev=a+'他们走过石湾，门楣上刻着五色星辰印。\n'
 const reference='PS：五色星辰印有两种形态，前者代表夏季，后者代表冬季。'
 assert.equal(kept(prev+reference),prev)
 assert.equal(kept(a+reference),a+reference)
 for(const extra of [{name:'角色.txt'},{format:'docx' as const},{format:'md' as const},{parts:[{name:'卷一',kind:'body' as const,start:0,end:a.length+5}]}]){
  assert.deepEqual(importExcludedRanges(file(a+'PS：感谢各位读者的支持！',extra)),[])
 }
})

test('MV1 章末说明不干扰卷中总结留给下一卷的命名依据',()=>{
 const first=['第一部 航行','',opening,story,next,story,''].join('\n')
 const note='PS：本章有两处译名，前者来自法语，后者来自德语。\n\n'
 const summary='第一部总结\n　　第二部的名字是“夜雨”。\n\n'
 const after=['第一章 雨夜',story,'第二章 山路',story].join('\n')
 const f=file(first+note+summary+after),s={files:[f],units:importSourceUnits(f),selected:['body'],chapters:[],workingRevision:0,semanticVersion:1,chapterVersion:2,chapterDetection:{mode:'auto'}} as unknown as ImportSession
 assert.equal(sourceBody(s),first+'\n'+after)
 const collected=collectImportStructureCandidates(s)
 assert.ok(collected.complete)
 commitImportStructure(s,localImportStructureDecision(collected.candidates))
 assert.deepEqual(s.chapters.map(c=>c.volume),['航行','航行','夜雨','夜雨'])
})
