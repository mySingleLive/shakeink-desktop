import assert from 'node:assert/strict'
import {test} from 'node:test'
import {fixture,source} from '../helpers/novel-import-wizard-fixture'
import {importSourceUnits,sourceBody} from '../../desktop/core/novel-import'
import {prepareEdition,resolveEdition,formatPublishedImportChapters,verifiedEdition} from '../../desktop/core/novel-import-editions'
import {collectImportStructureCandidates,verifiedImportStructureVolumeCuts} from '../../desktop/core/novel-import-structure'
import type {ImportSession} from '../../desktop/shared/novel-import'

const n='\r\n\r\n'
const story='他提着灯穿过两道门，窗前的影子一动不动。🌱船上的人等到天明，才解开了缆绳。'.repeat(6)
const head=['# 浮槎初集','浮槎','浮槎初集'].join(n)+n
const titles=['第 一 回  风声','第 二 回  鼓声','第 三 回  海潮','第 四 回  登岸','第 五 回  尾声']
const content=[titles[0]+n+story,story,story,story,story+n+'门前一夜雨，舟上万家灯。']
const vols=['卷之一','卷之二']
const chapters=titles.map((t,i)=>(i===0||i===2?vols[Number(i===2)]+n:'')+t+n+content[i]+n)
const book=chapters.join('')
function session(text:string){
 const file=source(text,'校订本.md','synthetic')
 return {files:[file],units:importSourceUnits(file),workingRevision:0} as ImportSession
}
const clean=(t:string)=>t.replace(/\s/gu,'')
async function run(text:string){
 const f=await fixture([source(text,'航记.md','test')],async r=>{
  assert.notEqual(r.intent,'structure')
  return {classifications:r.units.map(u=>({unitId:u.id,kind:u.text.includes('提着灯')?'body':'unknown'}))}
 })
 try{
  await f.act('choose',{mode:'files'});await f.act('wizard-next');await f.act('choose-target')
  const v=(await f.act('wizard-next')).view!,grant={mode:'ai',modelKey:v.recognitionModelKey,consent:true}
  const initial=await f.journal()
  await assert.rejects(f.act('classify',{...grant,consent:false}))
  assert.deepEqual((await f.journal()).units,initial.units)
  await f.act('classify',grant)
  const ready=await f.settle(),s=await f.journal()
  assert.ok(ready.sourceReady&&!ready.reviewUnit&&!ready.recognition&&!ready.wholeBody)
  assert.ok(f.requests.length>0&&f.requests.every(r=>r.phase==='classify'&&!r.intent))
  assert.equal(s.units.map(u=>u.text).join(''),text)
  assert.ok(verifiedImportStructureVolumeCuts(s,s.chapters,sourceBody(s)))
  assert.equal(s.chapters.map(c=>c.content).join(''),sourceBody(s))
  return {s,output:formatPublishedImportChapters(s).map(x=>clean(x.text)),sent:f.requests.flatMap(r=>r.units).map(u=>u.text).join('')}
 }finally{await f.dispose()}
}
test('C1 无目录、卷长不一，校核同名正文首行和卷末诗，不挪动原文坐标',async()=>{
 const {s,output,sent}=await run(head+book)
 assert.equal(sent,book)
 assert.deepEqual(s.chapters.map(c=>c.content),chapters)
 assert.deepEqual(s.chapters.map(c=>c.title),titles)
 assert.deepEqual(s.chapters.map(c=>c.volume),[vols[0],vols[0],vols[1],vols[1],vols[1]])
 assert.deepEqual(output,content.map(clean))
 const rows=collectImportStructureCandidates(s).candidates
 assert.ok(rows.every((u,i)=>JSON.parse(u.part!).fileOffset===head.length+s.chapters[i].start))
})
test('C1 前后分部署名与题名合排，重启回号，正文中同字样不能切章',async()=>{
 const sections=['前江海纪行演义林岸撰','后江海探奇演义王桥辑']
 const part=sections.map(v=>v+n+titles.slice(0,2).map(t=>t+n+story+n+'“卷之三”是他说的话。'+n).join('')).join('')
 const {s,output}=await run('# 前后江海记'+n+'前后江海记'+n+part)
 assert.equal(sourceBody(s),part)
 assert.deepEqual(s.chapters.map(c=>c.volume),sections.flatMap(t=>[t.slice(0,-3),t.slice(0,-3)]))
 assert.ok(output.every(p=>p===story+'“卷之三”是他说的话。'))
})
const toc=['第一卷',...titles.slice(0,2),'第二卷',...titles.slice(2,4),titles[4]].join(n)+n
const intro='潮至，云散。灯从远方来。'
const pre='序'+n+'并非故事的结局。'+n
const site=['本书由star、book联合制作','更多好书请访问读书网（www.books.example）!'].join(n)+n
const credit='[明]林岸著'+n
const dialogue='“更多好书请访问读书网（www.books.example）!”他在信中读到。'
const front='# 夜渡'+n+'夜渡 林岸'+n+'目录'+n
test('C2/C3 交叉恢复缺卷标，保留原序、引文、空回、重复末回和地址对白，精确去除独立站点行',async()=>{
 const lead=pre+'第一卷'+n+intro+n
 const parts=titles.map((t,i)=>t+n+(i===1?'':story+n+dialogue+n))
 parts.push(parts.at(-1)!)
 const text=front+toc+pre+credit+'第一卷'+n+intro+n+parts.map((p,i)=>([0,2,3,4].includes(i)?site+credit:'')+p).join('')
 const {s,output}=await run(text)
 assert.equal(sourceBody(s),lead+parts.join(''))
 assert.deepEqual(s.chapters.map(c=>c.volume),['第一卷','第一卷','第二卷','第二卷','第二卷','第二卷'])
 assert.deepEqual(output,parts.map((_,i)=>clean((i===0?pre+intro:'')+(i===1?'':story+dialogue))))
 const first=formatPublishedImportChapters(s)[0]
 assert.equal(first.start(lead.indexOf(intro)),first.text.indexOf(intro))
 assert.equal(first.start(lead.length+titles[0].length+n.length),first.text.indexOf(story))
})
test('C2 实文补目录缺卷、校勘记号与选择后坐标',async()=>{
 const t=titles.slice()
 t[2]='第 四〖三〗回  海潮'
 const rows=t.map((title,i)=>(i===0?'第一卷'+n:i===2?'第二卷'+n+intro+n:'')+title+n+story+n)
 const {s}=await run(front+toc.replace('第二卷'+n,'')+rows.join(''))
 assert.deepEqual(s.chapters.map(x=>x.title),t)
 assert.deepEqual(s.chapters.map(x=>x.volume),['第一卷','第一卷','第二卷','第二卷','第二卷'])
 const c=s.chapters[2];s.wizard!.structure=structuredClone(s.chapters);s.wizard!.chapterSelection=[2]
 s.chapters=[{...c,start:0,end:c.content.length}]
 assert.equal(clean(formatPublishedImportChapters(s)[0].text),intro+story)
})
test('C3 证据不足、用户改判或来源变化时不能自动确认',()=>{
 for(const raw of [head+book.replace('卷之二','卷之三'),head+book.replace('卷之二','“卷之二”'),head+book.replace(titles[4],'第四十回 误植'),front+toc.replace('第二卷','第三卷')+book,story+n+head+book]){
  const s=session(raw);assert.equal(prepareEdition(s),false)
 }
 for(const edit of [(s:ImportSession)=>s.units[0].kind='excluded',(s:ImportSession)=>s.chapterDetection={mode:'manual'},(s:ImportSession)=>s.workingRevision++,(s:ImportSession)=>s.files.push(s.files[0])]){
  const s=session(head+book);edit(s);assert.equal(prepareEdition(s),false)
 }
 const s=session(head+book);assert.ok(prepareEdition(s))
 const kept=s.units.filter(u=>u.kind!=='excluded'),ids=new Set(kept.map(u=>u.id))
 for(const u of kept)u.kind='unknown'
 resolveEdition(s,ids);assert.ok(kept.every(u=>u.kind==='unknown'))
 for(const u of kept)if(u.text.includes(story))u.kind='body'
 resolveEdition(s,new Set(kept.slice(1).map(u=>u.id)));assert.equal(kept[0].kind,'unknown')
 kept[1].kind='scene';resolveEdition(s,ids);assert.equal(kept[0].kind,'unknown')
 s.files[0].hash='a'.repeat(64);assert.equal(verifiedEdition(s),undefined)
})

test('C3 版本说明和目录注内夹有孤立叙事，非书名副行及叙事性卷名不能自动移除',()=>{
 const rows=book.replace('卷之一','第一卷').replace('卷之二','第二卷')
 for(const text of [
  ['# 浮槎','浮槎 二卷 五回','校本说明','该留的叙事，船客出门前说了一句永别。','目录',toc+rows].join(n),
  front+toc+['目录终','注：','此为原书校记','他走回原处，留下该留的诗。',rows].join(n),
  head+'浮槎初集 该留在我的心里'+n+book,
  head+book.replace('卷之二','他手中握着画卷之二')
 ]){
  const s=session(text)
  assert.equal(prepareEdition(s),false)
  assert.equal(s.units.filter(u=>u.kind!=='excluded').map(u=>u.text).join(''),text)
 }
})
test('C3 人物资料后的无标题诗句不能并入人物表',()=>{
 const roster=['甲，掌柜。','乙，舟子。','丙，猎户。','丁，樵夫。','该留的诗章。'].join(n)
 const raw=front+'人物表'+n+toc+'人物表'+n+roster+n+book
 const s=session(raw)
 if(prepareEdition(s)){
  const active=s.units.filter(u=>u.kind!=='excluded')
  for(const u of active)u.kind=u.text.includes('甲，')?'character':u.text.includes(story)?'body':'unknown'
  resolveEdition(s,new Set(active.map(u=>u.id)))
  assert.notEqual(s.units.find(u=>u.text.includes('该留的诗章'))?.kind,'character')
 }
 assert.ok(s.units.some(u=>u.text.includes('该留的诗章')&&u.kind!=='excluded'))
})
test('C3 校订正文尾部或改章名后同名首行仍然保留',async()=>{
 const {s}=await run(head+book)
 s.chapters[0].title='航行'
 assert.ok(formatPublishedImportChapters(s)[0].text.includes(titles[0]))
 s.workingRevision++
 s.chapters[0].content+='校订。'
 assert.ok(formatPublishedImportChapters(s)[0].text.includes(titles[0]))
})

test('C2 与目录冲突的非标准实文卷标不能把引文划到上一卷',()=>{
 const rows=book.replace('卷之一','第一卷').replace('卷之二',['第一卷终','第二卷 序言',intro].join(n))
 assert.equal(prepareEdition(session(front+toc+rows)),false)
})
test('C1 无前置目录或题名的纯文本按不等长卷核验，拒绝把旧草稿直接升级',()=>{
 const raw=book.replace('卷之一','第1卷').replace('卷之二','第2卷')
 const file=source(raw,'合卷.txt','txt')
 const s={files:[file],units:importSourceUnits(file),workingRevision:0} as ImportSession
 assert.equal(verifiedEdition(s),undefined)
 assert.ok(prepareEdition(s))
 const v=verifiedEdition(s)!
 assert.equal(v.body,raw)
 assert.deepEqual(v.headings.map(h=>h.volume),['第1卷','第1卷','第2卷','第2卷','第2卷'])
 assert.equal(prepareEdition(s),false)
 s.units[0].kind='excluded'
 assert.equal(verifiedEdition(s),undefined)
})
test('C3 题名后的卷数叙述和目录校记后的对白不能剔除',()=>{
 for(const text of [
  ['# 浮槎','浮槎 二卷 五回','他读到二卷五回，忽然记起一件事。','目录',toc+book].join(n),
  front+toc+['目录终','注：','原本：原书有校记','老翁：他走回原处，留下该留的诗。',book].join(n)
 ]){
  const s=session(text)
  assert.equal(prepareEdition(s),false)
  assert.equal(s.units.filter(u=>u.kind!=='excluded').map(u=>u.text).join(''),text)
 }
})
test('C3 人物中夹有未知诗句时不以其他人物的分类覆盖',()=>{
 const verse='秋风入户夜初凉，明月该留照故乡。'
 const list=[...'甲乙丙丁戊己庚辛壬癸'].map(a=>a+'，船夫。')
 for(const pos of [6,10]){
  const rows=list.slice();rows.splice(pos,0,verse)
  const s=session(front+'人物表'+n+toc+'人物表'+n+rows.join(n)+n+book)
  if(prepareEdition(s)){
   const active=s.units.filter(u=>u.kind!=='excluded')
   for(const u of active)u.kind=u.text.includes(verse)?'unknown':u.text.includes('船夫')?'character':u.text.includes(story)?'body':'unknown'
   resolveEdition(s,new Set(active.map(u=>u.id)))
  }
  assert.ok(s.units.some(u=>u.text.includes(verse)&&u.kind!=='character'&&u.kind!=='excluded'))
 }
})

test('F1 独立花符、字号卷标、逐位回号，保留文字、同名正文和原始偏移',async()=>{
 const series=['◇寒字卷之一','◇暑字卷二','◇春字卷三']
 const labels=Array.from({length:12},(_,i)=>'○第'+['一','二','三','四','五','六','七','八','九','一〇','一一','一二'][i]+'回  远山重影　春水又生')
 const raw=labels.map((x,i)=>([0,4,7].includes(i)?series[[0,4,7].indexOf(i)]+n:'')+x+n+(i===0?x+n:'')+story+n)
 const header='# 岩间'+n+'岩间    清 松岚撰'+n
 const {s,output}=await run(header+raw.join(''))
 assert.equal(sourceBody(s),raw.join(''))
 assert.deepEqual(s.chapters.map(c=>c.title),labels)
 assert.deepEqual(s.chapters.map(c=>c.volume),labels.map((_,i)=>series[i<4?0:i<7?1:2]))
 assert.deepEqual(output,labels.map((x,i)=>clean((i===0?x:'')+story)))
 assert.ok(collectImportStructureCandidates(s).candidates.every((u,i)=>JSON.parse(u.part!).fileOffset===header.length+s.chapters[i].start))
 const edited=structuredClone(s);edited.units[0].id=edited.units[0].id.replace(/^edition-[^:]+:/,'edition-zh-v1:')
 assert.equal(verifiedEdition(edited),undefined)
})
test('F2 具名分集、单列回号与题文、卷首漏号，保留卷首诗及原序，不生成缺号',async()=>{
 const names=['云集','雨集','晴集']
 const h=['第一回','第二回','','第四回','第五回','第六回','第七回']
 const poems='长路行人归来晚，短桥流水送孤舟。'
 const leads=['风急雪深行人归  夜半家书送客来','山深松影花落去  云散旧时客又归']
 const chunks=h.map((t,i)=>([0,2,5].includes(i)?names[[0,2,5].indexOf(i)]+n+intro+n+'栖霞居士题'+n:'')+(t?t+n:'')+leads[i%2]+n+'诗：'+n+poems+n+story+n)
 const text='# 晴岚'+n+pre+chunks.map((v,i)=>([0,2,5].includes(i)?'晴岚'+n:'')+v).join('')
 const {s,output,sent}=await run(text)
 assert.equal(sent,pre+chunks.join(''))
 assert.deepEqual(s.chapters.map(c=>c.title),h.map((t,i)=>(t?t+' ':'')+leads[i%2]))
 assert.deepEqual(s.chapters.map(c=>c.volume),h.map((_,i)=>names[i<2?0:i<5?1:2]))
 assert.deepEqual(output,h.map((_,i)=>clean((i===0?pre:'')+([0,2,5].includes(i)?intro+'栖霞居士题':'')+'诗：'+poems+story)))
 for(const altered of [text.replace('第四回','第九回'),text.replace(leads[0],'“这是该留的对白。”'),text.replace(h[4]+n,''),text.replace(leads[0],poems),text.replace('晴岚'+n+'雨集','航行'+n+'雨集')]){
  assert.equal(prepareEdition(session(altered)),false)
 }
})
test('F3 相邻多次复印、横线卷号及卷首诗，只保留一份，不基于固定卷数和卷长',async()=>{
 const vols=['卷—','卷二','卷三'],labels=['第一回山水初逢','第二回春雨三更','第三回春路微霜','第四回桃花旧渡','第五回秋水涟漪','第六回故人归来','第七回船入夜色']
 function rows(duplicate:boolean){
  return labels.map((t,i)=>{
   const k=[0,3,5].indexOf(i)
   return (k<0?'':(vols[k]+n).repeat(duplicate&&k>0?2:1)+intro+n)+(t+n).repeat(duplicate&&i>0?2:1)+story+n
  })
 }
 const text='霜降 宋 江海舟'+n+rows(true).join('')
 const {s,sent,output}=await run(text)
 assert.equal(sent,rows(false).join(''))
 assert.deepEqual(s.chapters.map(c=>c.content),rows(false))
 assert.deepEqual(s.chapters.map(c=>c.title),labels)
 assert.deepEqual(s.chapters.map(c=>c.volume),labels.map((_,i)=>vols[i<3?0:i<5?1:2]))
 assert.deepEqual(output,labels.map((_,i)=>([0,3,5].includes(i)?intro:'')+story))
 assert.ok(collectImportStructureCandidates(s).candidates.every((u,i)=>JSON.parse(u.part!).fileOffset===text.lastIndexOf(([0,3,5].includes(i)?s.chapters[i].volume:labels[i])+n)))
 const selected=s.chapters[3]
 s.wizard!.structure=structuredClone(s.chapters)
 s.wizard!.chapterSelection=[3]
 s.chapters=[{...selected,start:0,end:selected.content.length}]
 assert.equal(clean(formatPublishedImportChapters(s)[0].text),intro+story)
 for(const altered of [text.replace(labels[2]+n,labels[2]+n+story+n),text.replace(labels[2]+n,(labels[2]+n).repeat(2)),text.replace('卷二'+n,'卷二'+n+intro+n),text.replace('霜降 宋 江海舟','他读着书，忽然一叹。')]){
  const b=session(altered)
  assert.equal(prepareEdition(b),false)
  assert.equal(b.units.map(u=>u.text).join(''),altered)
 }
})
test('F7 连载的章末统计与正文分隔线、场景、叙事署名须区分',async()=>{
 const labels=['第 1 章 旧路','第 2 章 新雨','第 3 章 天明']
 const scene='## 桥上'+n+'---'+n+'**作者：山客**'+n+story+n
 const chunks=labels.map(t=>'# '+t+n+scene)
 const tails=['*第 1 章完 · 字数：约 1600 字*','*第 2 章完 · 字数：约 1000 字 · 省略号：3 个*','*《渡口》全书完 · 总字数：约 1 万字*'+n+'*感谢阅读！*']
 const text=chunks.map((x,i)=>x+'---'+n+tails[i]+n).join('')
 const {s,sent,output}=await run(text)
 assert.equal(sent,chunks.join(''))
 assert.deepEqual(s.chapters.map(c=>c.title),labels)
 assert.deepEqual(output,labels.map(()=>clean(scene).replaceAll('##','\\##').replaceAll('---','\\---')))
 for(const altered of [text.replace('1 章完','2 章完'),text.replace(tails[0],tails[0]+n+'他又回头看了一眼。'),text.replace('第 3 章','第 4 章'),text+story,text.replace(tails[2],'第4章 山雨'+n+story+n+tails[2]),text.replace(scene,scene+tails[0]+n),text.replace(scene,scene+'## 第四回 雨后'+n+story+n)]){
  assert.equal(prepareEdition(session(altered)),false)
 }
})
test('F8 连载前言、标题层级变化、署名后重复题文的作者注释，末章含尾声',async()=>{
 const titles=['石榴','落雨','花开']
 const preface='# 作者序：小记'+n+intro+n
 const labels=titles.map((x,i)=>'第0'+(i+1)+'章 · '+x)
 const scenes=titles.map((_,i)=>'## 一'+n+story+n+(i===2?'## 尾声 · 春风'+n+story+n:''))
 const raw=labels.map((x,i)=>(i?'# ':'## ')+x+n+scenes[i])
 const notes='# 作者注释：缘起'+n+titles.map((x,i)=>'## 第'+(i+1)+'章 · '+x+n+intro+n).join('')+'—— 某人'+n+'*2020年1月3日*'+n
 const text=preface+'# 出门'+n+raw.map((x,i)=>x+(i===2?'**—— 全文完 ——**'+n+'*《出门》· 某人 · 2020年*'+n+notes:'*（第'+'一二'[i]+'章完）*'+n)).join('')
 const {s,sent,output}=await run(text)
 assert.equal(sent,preface+raw.join(''))
 assert.deepEqual(s.chapters.map(c=>c.title),labels)
 assert.deepEqual(output,scenes.map((x,i)=>clean((i?'':preface)+x).replace(/#+/gu,'\\$&')))
 for(const altered of [text+'## 番外：第二天'+n+story,text+'第四章 新雨'+n+story,text.replace('—— 某人','## 第二部 之后'+n+'—— 某人'),text.replace('—— 某人','“快回来。”'+n+'—— 某人'),text.replace('《出门》','《回家》'),text.replace('## 第2章','## 第3章'),text.replace('作者注释','下一部'),text.replace('第一章完','第三章完')]){
  assert.equal(prepareEdition(session(altered)),false)
 }
})

test('F1 不能忽略未覆盖的异体章号、卷标题或篇章题头',()=>{
 const head=['# 登临','登临 清 江石撰','◆水字卷之一','●第一回 渡口',story,'●第二回 林下',story,'◆土字卷之二','●第三回 岸上',story].join(n)+n
 for(const tail of ['第肆回 夜雨','卷叁 雨季','## 第四回 山雨','## 第三卷 续章','●第四回：山雨','●第 四 回  夜行','◆石字卷之三 增订'+n+'●第四回 部次','◆石字卷之三（增订）'+n+'●第四回 重逢']){
  assert.equal(prepareEdition(session(head+tail+n+story)),false)
 }
})

test('F10 经核实的连载合并同章短段，不跨章节或排除区间，新旧定位一致',async()=>{
 const labels=['第 1 章 山中','第 2 章 海上','第 3 章 城内']
 const chunks=labels.map((t,i)=>'# '+t+n+('远处有船。'+n).repeat(255+i)+story+n)
 const tails=['*第 1 章完 · 字数：约 1600 字*','*第 2 章完 · 字数：约 1000 字*','*《远游》全书完 · 总字数：约 1 万字*']
 const raw=chunks.map((x,i)=>x+'---'+n+tails[i]+n).join('')
 const f=session(raw)
 assert.ok(prepareEdition(f))
 const units=f.units.filter(u=>u.kind!=='excluded')
 assert.ok(units.length<=12)
 assert.equal(units.map(u=>u.text).join(''),chunks.join(''))
 for(const chunk of chunks)assert.ok(units.some(u=>u.start===raw.indexOf(chunk)))
 for(const u of units){
  assert.equal(raw.slice(u.start,u.end),u.text)
  assert.ok(u.text.length<=1000)
 }
 const replay=structuredClone(f)
 assert.equal(verifiedEdition(replay)?.body,chunks.join(''))
 replay.units[1].start++
 assert.equal(verifiedEdition(replay),undefined)
 const {sent,s}=await run(raw)
 assert.equal(sent,chunks.join(''))
 assert.deepEqual(s.chapters.map(c=>c.content),chunks)
})

test('F10 单元临界位置的换行、非 BMP 字符和短段在卷章回放后无损',()=>{
 for(const nl of ['\n','\r\n'])for(const length of [985,998,999,1000,1001]){
  const prefix='# 松间'+nl+'松间 宋 白云撰'+nl
  const lead='潮'.repeat(length)+'🍃'+nl+'月落。'+nl
  const frames=['◆春字卷之一'+nl+'●第一回 风','●第二回 雪','◆秋字卷之二'+nl+'●第三回 月'].map(x=>x+nl+lead+story+nl+nl)
  const raw=prefix+frames.join(''),s=session(raw)
  assert.ok(prepareEdition(s))
  const e=verifiedEdition(s)!
  assert.equal(e.body,frames.join(''))
  assert.equal(s.units.map(u=>u.text).join(''),raw)
  for(const u of s.units){
   assert.ok(u.text.isWellFormed()&&u.text.length<=1000)
   assert.ok(!e.headings.some(h=>h.fileOffset!>u.start&&h.fileOffset!<u.end))
   if(u.kind!=='excluded')u.kind='body'
  }
  s.chapters=e.headings.map((h,i)=>({id:'test-'+i,start:h.start,title:h.title,end:h.start+frames[i].length,volume:h.volume,content:frames[i]}))
  assert.deepEqual(formatPublishedImportChapters(s).map(x=>clean(x.text)),frames.map(()=>clean(lead+story)))
 }
})
