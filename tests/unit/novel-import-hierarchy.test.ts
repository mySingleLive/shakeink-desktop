import assert from 'node:assert/strict'
import {test} from 'node:test'
import {importChapters,importSessionChapters,splitImportUnits} from '../../desktop/core/novel-import'
import {collectImportStructureCandidates,commitImportStructure,localImportStructureDecision,verifiedImportStructureVolumeCuts} from '../../desktop/core/novel-import-structure'
import {detectImportChapterCuts,deriveImportVolumeCuts} from '../../desktop/core/novel-import-chapters'
import type {ImportSession} from '../../desktop/shared/novel-import'

function session(text:string):ImportSession{
 const file={id:'f',name:'合成.txt',path:'/tmp/合成.txt',format:'txt' as const,bytes:Buffer.byteLength(text),hash:'source',text,included:true}
 return {version:1,semanticVersion:1,chapterVersion:2,id:'11111111-1111-4111-8111-111111111111',revision:1,epoch:0,phase:'select',title:'合成结构',files:[file],units:splitImportUnits([file]).map(u=>({...u,kind:'body' as const})),selected:['body'],targets:['outline'],infer:false,artifacts:[],conflicts:[],patches:[],originalProse:'',workingProse:'',workingRevision:0,chapters:[],steps:[],coverage:{},notFound:[],decisions:[],createdAt:'2026-10-28T00:00:00.000Z',updatedAt:'2026-10-28T00:00:00.000Z',chapterDetection:{mode:'auto'}}
}
function check(text:string,titles:string[]){
 const s=session(text)
 const initial=importSessionChapters(s,text)
 assert.deepEqual(initial.map(c=>c.title),titles)
 assert.deepEqual(Buffer.from(initial.map(c=>c.content).join('')),Buffer.from(text))
 const {complete,candidates}=collectImportStructureCandidates(s)
 assert.equal(complete,true)
 commitImportStructure(s,localImportStructureDecision(candidates))
 assert.deepEqual(s.chapters,initial)
 assert.deepEqual(importSessionChapters(s,text),initial)
 assert.deepEqual([...verifiedImportStructureVolumeCuts(s,s.chapters,text)!],initial.map(c=>[c.start,c.volume]))
 return initial
}
test('707 单层与未分章文本保持原题名及正文范围',()=>{
 for(const unit of ['章','回'])check('第一'+unit+' 归来\n甲。\n第二'+unit+' 归来\n乙。',['第一'+unit+' 归来','第二'+unit+' 归来'])
 assert.deepEqual(importChapters('春天来了。',undefined,1,2).map(c=>[c.title,c.volume]),[['未分章正文',undefined]])
})
for(const [parent,leaf] of [['卷','章'],['卷','回'],['卷','目'],['章','回'],['章','节']]){
 test('707 '+parent+'下的'+leaf+'才是叶，分组与子项重新编号，原行可追溯',async()=>{
  const a='第一'+parent,b='第二'+parent,one='第一'+leaf+' 春',two='第二'+leaf+' 秋'
  const text=[a,one,'甲。',two,'乙。',b,one,'丙。'].join('\r\n')
  const result=check(text,[one,two,one])
  assert.deepEqual(result.map(r=>r.volume),[a,a,b])
  assert.deepEqual(result.map(r=>r.start),[0,text.indexOf(two),text.indexOf(b)])
  const {detectImportHierarchy}=await import('../../desktop/core/novel-import-hierarchy')
  const h=detectImportHierarchy(text)!
  assert.deepEqual([...h.starts],[0,text.indexOf(one),text.indexOf(two),text.indexOf(b),text.lastIndexOf(one)])
  assert.deepEqual(h.paths.get(b),[{title:b,start:text.indexOf(b)}])
  assert.throws(()=>deriveImportVolumeCuts(text,h.cuts.slice(0,-1)),/卷|边界/u)
 })
}
for(const marker of ['卷','篇'])test('707 两部同名内层'+marker+'按原行区分，Markdown、全角数字与 emoji 不改变偏移',async()=>{
 const inner='第１'+marker+'：起源',rows=['# 第一部 北岸','## '+inner,'### 第一章 风','北😀。','### 第二章 雨','北雨。','## 第２'+marker+' 夜色','### 第一章 风','夜。','# 第二部 南岸','## '+inner,'### 第一章 风','南。'],text=rows.join('\r')
 const chapters=check(text,['第一章 风','第二章 雨','第一章 风','第一章 风'])
 const {detectImportHierarchy}=await import('../../desktop/core/novel-import-hierarchy')
 const h=detectImportHierarchy(text)!
 assert.equal(chapters[0].volume,'起源')
 assert.equal(chapters[1].volume,chapters[0].volume)
 assert.equal(chapters[2].volume,'夜色')
 assert.notEqual(chapters[3].volume,chapters[0].volume)
 assert.deepEqual(chapters.map(c=>c.start),[0,text.indexOf(rows[4]),text.indexOf(rows[6]),text.indexOf(rows[9])])
 assert.deepEqual(h.paths.get(chapters[0].volume!),[{title:'第一部 北岸',start:0},{title:inner,start:text.indexOf(rows[1])}])
 assert.deepEqual(h.paths.get(chapters[3].volume!),[{title:'第二部 南岸',start:text.indexOf(rows[9])},{title:inner,start:text.lastIndexOf(rows[1])}])
 assert.deepEqual([...h.starts],rows.map((row,i)=>row.startsWith('#')?rows.slice(0,i).reduce((n,v)=>n+v.length+1,0):-1).filter(n=>n>=0))
 assert.throws(()=>deriveImportVolumeCuts(text,h.cuts.map((c,i)=>i===3?{...c,volume:chapters[0].volume}:c)),/卷|归属/u)
})
test('707 序章独立，内层序号允许从上一组继续，切分保留原文',()=>{
 const leading='序言\n南风吹来。\n',text=leading+'第一部 北\n第一篇 春\n第一章 到来\n甲。\n第二部 南\n第二篇 秋\n第二章 离去\n乙。'
 const chapters=check(text,['正文序言','第一章 到来','第二章 离去'])
 assert.equal(chapters[0].content,leading)
 assert.deepEqual(chapters.map(c=>c.volume),[undefined,'春','秋'])
})
test('707 不完整的层级、跨级或叙事句不能作自动确认凭据',async()=>{
 const {detectImportHierarchy}=await import('../../desktop/core/novel-import-hierarchy')
 for(const text of [
  '第一章 开端\n这是一段原文。\n第一回 不是紧邻的子项\n甲。',
  '第一章 早春\n第一回 甲\n正文。\n第二章 深秋\n正文。',
  '第一部 甲\n第一篇 乙\n第二篇 丙\n第一章 丁\n正文。',
  '第一部 甲\n第一卷 乙\n第一章 丁\n正文。\n第二部 丙\n第二章 戊\n正文。',
  '第一卷\n第一目 风\n甲。\n第三目 雨\n乙。',
  '第一目 甲\n正文。\n第一卷\n第二目 乙\n正文。',
  '目录\n第一卷\n第一目 风\n第二目 雨\n第一卷\n第一目 风\n甲。\n第二目 雨\n乙。',
  '第一卷\n第一目 风\n甲。\n第二目 是他亲口说的。\n乙。',
 ]){
  assert.equal(detectImportHierarchy(text),undefined,text)
  assert.equal(collectImportStructureCandidates(session(text)).complete,false,text)
  assert.equal(importChapters(text,undefined,1,2).map(c=>c.content).join(''),text)
 }
})
test('707 普通旧规则保持选入前结果，部名重复仍需核对',()=>{
 const text='第一部 起源\n第一章 起\n甲。\n第二章 落\n乙。'
 assert.deepEqual(detectImportChapterCuts(text).cuts.map(c=>c.title),['正文序言','第一章 起','第二章 落'])
 assert.throws(()=>importChapters(text+'\n第二部 起源\n第一章 续\n丙。',undefined,1,2),/重复卷名/u)
})
test('707 无题长段和短首句均不把文件名或原文当作章题',()=>{
 const prose='南风吹来，穿过路边的橘林。'.repeat(250)
 for(const text of [prose,'月亮升起了。\n'+prose,'第一回，他犹豫了。\n'+prose]){
  const rows=check(text,['未分章正文'])
  assert.equal(rows[0].content,text)
  assert.equal(rows[0].volume,undefined)
 }
})
test('707 旧版部卷章的模型凭据按原先卷行候选回放，不改变已确认的起点',()=>{
 const text='# 第一部 总览\n## 第一卷 起源\n### 第一章 开始\n甲。\n### 第二章 继续\n乙。',s=session(text)
 const volume=text.indexOf('## 第一卷'),first=text.indexOf('### 第一章'),second=text.indexOf('### 第二章')
 const chapterCuts=[{start:volume,title:'第一章 开始',volume:'起源',candidateId:'structure:f:'+volume+':heading'},{start:second,title:'第二章 继续',volume:'起源',candidateId:'structure:f:'+second+':heading'}]
 const volumeCuts=[{...chapterCuts[0],start:0},chapterCuts[1]]
 s.chapterDetection={mode:'manual',structureDecision:{chapterCuts,ignoredStarts:[0,first],normalizationVersion:2,volumeCuts}}
 assert.deepEqual([...verifiedImportStructureVolumeCuts(s,volumeCuts,text)!],[[0,'起源'],[second,'起源']])
})
test('707 首页带书名时同一部内的后续卷仍沿用新候选回放',()=>{
 const chapters=check('合成书名\n第一部 初遇\n第一卷 早春\n第一章 初雪\n甲。\n第二卷 盛夏\n第二章 立夏\n乙。',['第一章 初雪','第二章 立夏'])
 assert.deepEqual(chapters.map(c=>[c.start,c.volume]),[[0,'早春'],[chapters[0].end,'盛夏']])
})
test('707 同名内层的目录与原文不能混为真实层级',async()=>{
 const {detectImportHierarchy}=await import('../../desktop/core/novel-import-hierarchy')
 const rows=['第一部 北岸','第一卷 起源','第一章 风','第二部 南岸','第一卷 起源','第一章 水']
 const text=['目录',...rows,...rows.slice(0,3),'北。',...rows.slice(3),'南。'].join('\n')
 assert.equal(detectImportHierarchy(text),undefined)
 assert.equal(collectImportStructureCandidates(session(text)).complete,false)
 assert.equal(importChapters(text,undefined,1,2).map(c=>c.content).join(''),text)
})
test('707 第1回合、第一节目与第一目标都是叙述，不建立额外叶',()=>{
 const prose='第1回合尚未分出胜负。\n第一节目即将开始。\n第一目标还未完成。'
 check(prose,['未分章正文'])
 const text='第一章\n第一回 春\n'+prose+'\n第二回 秋\n南风起。'
 const chapters=check(text,['第一回 春','第二回 秋'])
 assert.equal(chapters[0].content.includes(prose),true)
})
test('707 章题分隔符与连号短题不当作叙事过滤',()=>{
 for(const first of ['第一章 风','第一章、起','第一章：小雨','第一章,风','第一章，春'])for(const second of ['第二章，雨来','第二章、落','第二章:雨停']){
  check(first+'\n甲。\n'+second+'\n乙。',[first,second])
  check('第一卷\n'+first+'\n甲。\n'+second+'\n乙。',[first,second])
 }
 check('第一章、起\n一只鸟飞过。',['第一章、起'])
})
test('707 第一回直接接带标点的叙事句不成为章名，也不阻止真正章题',()=>{
 const line='第一回他回来时，天已经黑了。'
 check(line+'\n故事继续。',['未分章正文'])
 check('第一章 回家\n'+line+'\n第二章、归来\n故事继续。',['第一章 回家','第二章、归来'])
})
test('707 无副题部的旧版多卷凭据回放保留卷行边界，新手动章界仍严格绑定部行',()=>{
 const text='# 第一部\n## 第一卷 起源\n### 第一章 开始\n甲。\n# 第二部\n## 第一卷 守望\n### 第一章 继续\n乙。',s=session(text)
 const a=text.indexOf('## 第一卷'),b=text.lastIndexOf('## 第一卷'),part=text.indexOf('# 第二部')
 const chapterCuts=[{start:a,title:'第一章 开始',volume:'起源',candidateId:'structure:f:'+a+':heading'},{start:b,title:'第一章 继续',volume:'守望',candidateId:'structure:f:'+b+':heading'}]
 const volumeCuts=[{...chapterCuts[0],start:0},chapterCuts[1]]
 s.chapterDetection={mode:'manual',structureDecision:{chapterCuts,ignoredStarts:[0,text.indexOf('### 第一章'),part,text.lastIndexOf('### 第一章')],normalizationVersion:2,volumeCuts}}
 assert.deepEqual([...verifiedImportStructureVolumeCuts(s,volumeCuts,text)!],[[0,'起源'],[b,'守望']])
 assert.deepEqual(importSessionChapters(s,text,volumeCuts).map(c=>c.start),[0,b])
 assert.throws(()=>deriveImportVolumeCuts(text,volumeCuts),/边界/u)
 assert.throws(()=>deriveImportVolumeCuts(text,volumeCuts,new Map([[0,'起源'],[b,'伪造']])),/边界|归属/u)
})
test('707 旧规则已明确拒绝的空卷不应在候选阶段报告完成',()=>{
 for(const text of ['第一卷 风\n第一章 起\n甲。\n第二卷 雨\n第三卷 雪\n第二章 归\n乙。','第一卷 风\n第一章 起\n甲。\n第二卷 雨\n第二章 归\n乙。\n第三卷 空']){
  assert.throws(()=>detectImportChapterCuts(text,{volumes:true}),/卷标题/u)
  assert.equal(collectImportStructureCandidates(session(text)).complete,false)
 }
})
test('707 带分隔符的感叹句短标题在各层都保留',()=>{
 for(const prefix of ['','# ']){
  check(prefix+'第一章、出发！\n甲。\n'+prefix+'第二章、归来！\n乙。',['第一章、出发！','第二章、归来！'])
 }
 check('第一部 冬\n第一卷 甲\n第一章 前\n甲。\n第二章、大雪！\n乙。',['第一章 前','第二章、大雪！'])
})
test('707 常见上中下、上下、卷一卷二仅在完整且明确的相邻子层落组',async()=>{
 const {detectImportHierarchy}=await import('../../desktop/core/novel-import-hierarchy')
 for(const labels of [['上部','下部'],['上卷：春','中卷：夏','下卷：秋'],['卷一 初雪','卷二 归来']]){
  const rows=labels.flatMap((label,i)=>[label,'第一章 行路','第'+(i+1)+'段。'])
  const text=rows.join('\n'),chapters=check(text,labels.map(()=>'第一章 行路')),h=detectImportHierarchy(text)!
  assert.deepEqual(chapters.map(c=>h.paths.get(c.volume!)?.[0].title),labels)
 }
 for(const text of ['上部\n第一章 起\n甲。','上部作品\n第一章 起\n甲。\n下部作品\n第一章 落\n乙。','卷一\n第一章 甲\n正文。\n卷三\n第一章 乙\n正文。','上卷\n序中有叙述。\n第一章 起\n甲。\n下卷\n第一章 落\n乙。']){
  assert.equal(detectImportHierarchy(text),undefined)
 }
})
test('707 标题规范化与父行判断只接受完整独立行',async()=>{
 const {importHeadingTitle,isImportParentHeading}=await import('../../desktop/core/novel-import-hierarchy')
 assert.equal(importHeadingTitle(' ## **第１卷：故乡** ## '),'第１卷：故乡')
 for(const raw of ['# 第一部','上卷 春','卷二','**第二篇、故乡**','__第一部：夏天__','第 １ 卷','第一卷，夏天'])assert.equal(isImportParentHeading(raw),true,raw)
 for(const raw of ['第一部总结','第一部作品','上部电影','第一卷 我看了两遍。','第一卷\n故事。','卷一中有一个场景','第1回合'])assert.equal(isImportParentHeading(raw),false,raw)
})
test('707 未纳入路径的潜在卷行或尾声不能静默继承前卷',()=>{
 for(const title of ['第二卷夏','尾声'])assert.equal(collectImportStructureCandidates(session('第一部 甲\n第一卷 春\n第一章 风\n甲。\n'+title+'\n第二章 雨\n乙。')).complete,false)
})

test('708 验证集、卷、回三个层级，每集从卷一开始，卷名和集标分别归属',async()=>{
 const {detectImportHierarchy}=await import('../../desktop/core/novel-import-hierarchy')
 const {formatPublishedImportChapters}=await import('../../desktop/core/novel-import-editions')
 const {formatImportChapterProse}=await import('../../desktop/core/novel-import-prose')
 const {wizardChapterTree}=await import('../../src/lib/desktop/novel-import-wizard')
 const text='第一集\n卷一\n第一回 甲\n来了。\n卷二\n第二回 乙\n到家了。\n第二集\n卷一\n第三回 丙\n出发了。'
 const chapters=check(text,['第一回 甲','第二回 乙','第三回 丙'])
 const h=detectImportHierarchy(text)!
 const rows=chapters.map(c=>({...c,parents:h.paths.get(c.volume!)!}))
 assert.deepEqual(rows.map(c=>c.parents.map(p=>p.title)),[['第一集','卷一'],['第一集','卷二'],['第二集','卷一']])
 assert.deepEqual(wizardChapterTree(rows).totals,['2 集','3 卷','3 回'])
 assert.deepEqual(formatPublishedImportChapters({...session(text),chapters}).map(b=>b.text),['来了。','到家了。','出发了。'])
 const spaced='\r\n\r\n'+text,rowsWithBlank=check(spaced,['第一回 甲','第二回 乙','第三回 丙'])
 assert.equal(formatPublishedImportChapters({...session(spaced),chapters:rowsWithBlank})[0].text,'来了。')
 assert.equal(formatImportChapterProse('第一集\n叙事完整。',{title:'别的标题'}).text,'第一集\n\n叙事完整。')
 for(const bad of [text.replace('第一集','第三集'),text.replace('第二集\n卷一','第二集\n卷二'),text.replace('第一集\n',''),text.replace('第一集','第一集 电视剧'),text.replace('卷二','第二卷'),text.replace('第一集','第一集\n夹有叙事。'),text.replace('第二集\n卷一','第二集')]){
  assert.equal(detectImportHierarchy(bad),undefined,bad)
 }
})
