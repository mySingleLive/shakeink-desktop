import assert from 'node:assert/strict'
import {test} from 'node:test'
import {importSourceUnits,splitImportUnits,sourceBody,validateImportCoverage} from '../../desktop/core/novel-import'
import {prepareNumberedText,resolveNumberedTextUnits} from '../../desktop/core/novel-import-numbered-text'
import {collectImportStructureCandidates,importStructureCandidateMetadata} from '../../desktop/core/novel-import-structure'
import type {ImportSession} from '../../desktop/shared/novel-import'
import {source} from '../helpers/novel-import-wizard-fixture'

const ad='更多免费小说，请访问 https://read.example.org'
const h=(n:number)=>'☆、'+n+'海上航行\r\n\r\n'
const line='　　海风吹动帆布，远处传来了汽笛声。🌊'.repeat(25)+'\r\n'
const badge='作者有话要说：'
function run(text:string){
 const file=source(text,'独立书稿.txt','f')
 const s={files:[file],units:splitImportUnits([file]),workingRevision:0,selected:['body'],coverage:{},chapters:[]} as unknown as ImportSession
 prepareNumberedText(s)
 const ids=new Set(s.units.filter(u=>u.kind!=='excluded').map(u=>u.id))
 for(const u of s.units)if(ids.has(u.id)&&u.text.trim()&&!u.text.trim().startsWith('☆、'))u.kind='body'
 resolveNumberedTextUnits(s,ids)
 validateImportCoverage(s)
 assert.equal(s.units.map(u=>u.text).join(''),text)
 assert.equal(s.files[0].text,text)
 assert.equal(new Set(s.units.map(u=>u.id)).size,s.units.length)
 assert.ok(s.units.every(u=>u.text.isWellFormed()&&u.text.length<=1000))
 return s
}
const end=h(2)+line+h(3)+line
test('P2 清理附言后引语和后文不再相邻，保留章界核对',()=>{
 const quote='“怎么了？”\r\n'
 const s=run(h(1)+quote+badge+'新章100字\r\n\r\n'+line+end)
 assert.equal(sourceBody(s),h(1)+quote+'\r\n'+line+end)
 const collected=collectImportStructureCandidates(s)
 assert.equal(collected.candidateVersion,2)
 assert.equal(collected.complete,false)
})
test('C02 重复整行推广含域名可删除，保留标题、普通网址、引语和含网址情节',()=>{
 const passage=line+'“'+ad+'”\r\n'+ad+' 这句话写在纸条上。\r\n'+'请访问 mail.example.org\r\n'+line
 const before=h(1)+passage+ad+'\r\n'+h(2)+ad+'\r\n'+passage+h(3)+passage+ad+'\r\n'
 const s=run(before)
 const body=h(1)+passage+h(2)+passage+h(3)+passage
 assert.equal(sourceBody(s),body)
 const forced=(state:ImportSession)=>collectImportStructureCandidates(state).candidates.filter(u=>importStructureCandidateMetadata(u).forced)
 assert.deepEqual(forced(s).map(u=>u.start),[0,body.indexOf(h(2)),body.indexOf(h(3))])
 const hand=structuredClone(s)
 for(const u of hand.units)if(u.kind==='excluded')u.id=[u.fileId,u.start,u.end].join(':')
 assert.notDeepEqual(forced(hand).map(u=>u.start),forced(s).map(u=>u.start))
})
test('C02 单次推广、标题中的提示、与站点无关的首尾内容都必须保留',()=>{
 const text=h(1)+ad+'\r\n'+line+h(2).replace('海上航行',ad)+line+h(3)+line+'原本的结尾。\r\n'
 assert.equal(sourceBody(run(text)),text)
})
test('C03 章末附言内的小剧场跨空行和切片，正文续写及独立番外保留',()=>{
 const extra='番外 小船的来历\r\n'+line
 const main=h(1)+line+'　　他问：“'+badge+'这几个字是你写的吗？”\r\n'
 const note=badge+'　小剧场（一）\r\n'+line.repeat(3)+'\r\n'+line
 assert.equal(sourceBody(run(main+note+'\r\n\r\n'+end)),main+'\r\n\r\n'+end)
 assert.equal(sourceBody(run(main+badge+'谢谢大家。\r\n'+extra+end)),main+extra+end)
})
test('C03 作者栏中的正文续写同一行起笔、下一行起笔、单独标签和分隔线均按原始位置保护',()=>{
 const s=run(h(1)+line+'（另一半在作者有话要说）\r\n'+badge+line+
 h(2)+line+badge+'（新章3000字。）\r\n'+line+
 h(3)+line+badge+'\r\n'+line.repeat(4)+h(4)+badge+'更新说明\r\n说明内容。\r\n———正文———\r\n'+line)
 assert.equal(sourceBody(s),h(1)+line.repeat(2)+h(2)+line.repeat(2)+h(3)+line.repeat(5)+h(4)+line)
})
test('C03 普通附言在空行处停止；单独的正文及后续标题不丢',()=>{
 const main=h(1)+line
 assert.equal(sourceBody(run(main+badge+'谢谢各位读者！\r\n\r\n'+line+end)),main+'\r\n'+line+end)
})
test('C02 中文章节中的同类提示和镜像站点尾标可以排除，资料文件及普通题记不处理',()=>{
 const seal='【全网在线阅读】\r\n每日更新，欢迎去看看。'
 const plain=(n:number)=>'第'+n+'章 海上航行\r\n'+line
 const text=seal+'\r\n'+[1,2,3].map(n=>plain(n)+ad+'\r\n').join('')+badge+'感谢读者。\r\n'+seal
 const f=source(text,'独立书稿.txt','f')
 assert.equal(importSourceUnits(f).filter(u=>u.kind==='body').map(u=>u.text).join(''),[1,2,3].map(plain).join(''))
 assert.ok(!importSourceUnits({...f,name:'角色.txt'}).some(u=>u.kind==='excluded'))
 const motto='春风吹过\r\n再见故乡。'
 const g={...f,text:motto+'\r\n'+plain(1)+plain(2)+motto}
 assert.ok(!importSourceUnits(g).some(u=>u.kind==='excluded'))
})
test('C03 故事中的小剧场一词和无空行的正文续叙均不属于附言',()=>{
 const main=h(1)+line
 for(const prose of ['\r\n他们走进小剧场看戏。\r\n\r\n'+line,'他推开窗户，深吸了一口气。\r\n'+line]){
  assert.equal(sourceBody(run(main+badge+'感谢各位读者。\r\n'+prose+end)),main+prose+end)
 }
})
test('C03 附言里提到番外不能提前终止带有明确正文分隔的章首说明',()=>{
 const intro=badge+'更新说明\r\n番外的安排我会另外说明。\r\n———正文———\r\n'
 assert.equal(sourceBody(run(h(1)+intro+line+end)),h(1)+line+end)
})
test('C03 附言不能吞掉括号标题或番外篇，重现的小说意象不算站点署名',()=>{
 const main=h(1)+line
 for(const title of ['【番外】','番外篇 第二封信','【第十章】','（尾声）']){
  const continuation='\r\n'+title+'\r\n'+line+end
  assert.equal(sourceBody(run(main+badge+'小剧场（一）\r\n\r\n几段附言。\r\n'+continuation)),main+continuation)
 }
 const motto='【断网之夜】\r\n更新，看看。'
 const f=source(motto+'\r\n第一章 初见\r\n'+line+motto,'独立书稿.txt','x')
 assert.ok(!importSourceUnits(f).some(u=>u.kind==='excluded'))
})
test('C03 尾部清洗产生的已覆盖空白随正文保留，不需要人工确认',()=>{
 const main=(n:number)=>h(n)+line
 const s=run([1,2,3].map(n=>main(n)+ad+'\r\n\r\n').join(''))
 assert.equal(sourceBody(s),[1,2,3].map(n=>main(n)+'\r\n').join(''))
})
