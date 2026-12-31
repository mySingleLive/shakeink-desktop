import assert from 'node:assert/strict'
import {test} from 'node:test'
import {fixture,source} from '../helpers/novel-import-wizard-fixture'
import {formatPublishedImportChapters,verifiedEdition,prepareEdition,resolveEdition} from '../../desktop/core/novel-import-editions'
import {importSourceUnits} from '../../desktop/core/novel-import'
import type {ImportSession} from '../../desktop/shared/novel-import'
import {collectImportStructureCandidates,verifiedImportStructureVolumeCuts,importStructureCandidateMetadata} from '../../desktop/core/novel-import-structure'
import {formatImportChapterProse} from '../../desktop/core/novel-import-prose'

const n='\r\n',prose='A lantern drifted through the reeds. Morning came before we reached the bridge.'
const open='*** START OF THE PROJECT GUTENBERG EBOOK THE VOYAGE ***'
const close=open.replace('START','END')
const contents=['Book the First--Dawn','CHAPTER I. The Sound','CHAPTER II. Ice','Book the Second--Night','CHAPTER I. Arrival','CHAPTER II. The Sound']
const front=[open,'','THE VOYAGE','','By C. Lark','','CONTENTS','',...contents,'','',''].join(n)
const titles=['CHAPTER I. The Sound','CHAPTER II. Ice','CHAPTER I. Arrival','CHAPTER II. The Sound']
const volumes=[contents[0],contents[0],contents[3],contents[3]]
const rawChapters=titles.map((title,i)=>[
 ...(i%2===0?[volumes[i],'','']:[]),title.replace('. ','.'+n),'',prose,'',...(i===3?['FINIS','','']:[]),'',
].join(n))
const body=rawChapters.join(''),file=source(front+body+close,'novel.txt','n')
const positions=rawChapters.map((_,i)=>rawChapters.slice(0,i).join('').length)

test('MV3 仅提升单独成行的本卷结束语，保留分卷、印刷终标和原始文本',async()=>{
 const end1='The end of the first book.',end2='END OF BOOK II'
 const chapters=rawChapters.slice()
 chapters[1]+=end1+n+n
 chapters[3]=chapters[3].replace('FINIS',end2+n+n+'FINIS')
 const copy=source(front+chapters.join('')+close,'稿件.txt','v')
 const f=await fixture([copy],async r=>({classifications:r.units.map(u=>({unitId:u.id,kind:u.text.includes(prose)?'body':'unknown'}))}))
 try{
  await f.act('choose',{mode:'files'});await f.act('wizard-next');await f.act('choose-target')
  const {view}=await f.act('wizard-next')
  await f.act('classify',{mode:'ai',consent:true,modelKey:view!.recognitionModelKey})
  const ready=await f.settle(),s=await f.journal()
  assert.ok(ready.sourceReady&&!ready.reviewUnit&&!ready.recognition)
  assert.ok(f.requests.every(r=>!r.intent))
  assert.deepEqual(s.chapters.map(c=>c.content),chapters)
  assert.deepEqual(s.chapters.map(c=>c.volume),volumes)
  assert.deepEqual(formatPublishedImportChapters(s).map(p=>p.text),[prose,prose+'\n\n'+end1,prose,prose+'\n\n'+end2+'\n\nFINIS'])
 }finally{await f.dispose()}
})

test('MV3 卷尾与正文有冲突、未完整覆盖、缺少实质叙事或结束语位置不明时不自动决定',()=>{
 const end='End of the first book.'
 const make=(mark:string,index=1)=>{
  const chapters=rawChapters.slice()
  chapters[index]+=mark+n+n
  const f=source(front+chapters.join('')+close,'小说.txt','z')
  const s={files:[f],units:importSourceUnits(f),workingRevision:0} as ImportSession
  assert.ok(prepareEdition(s))
  const retained=s.units.filter(u=>u.kind!=='excluded')
  for(const u of retained)u.kind=u.text.includes(prose)?'body':'unknown'
  const target=retained.find(u=>u.text.includes(mark.split(n)[0]))!
  return {s,target,retained,covered:new Set(retained.map(u=>u.id))}
 }
 for(const [mark,i] of [['End of the second book.',1],['End of the first part.',1],['“'+end+'”',1],[end,0],[end+n+n+'The light went out.',1],['A murmur. '+end,1]] as const){
  const {s,target,covered}=make(mark,i)
  resolveEdition(s,covered)
  assert.equal(target.kind,'unknown')
 }
 for(const condition of ['incomplete','conflict','no prose','mixed']){
  const {s,target,retained,covered}=make(end)
  const confirmed=retained.filter(u=>u.kind==='body')
  if(condition==='incomplete')covered.delete(confirmed[0].id)
  if(condition==='conflict')confirmed[0].kind='scene'
  if(condition==='no prose')for(const u of confirmed)u.kind='unknown'
  if(condition==='mixed'){
   const i=s.units.indexOf(target),previous=s.units[i-1]
   assert.ok(previous.text.trim())
   target.start=previous.start;target.text=previous.text+target.text
   target.id=target.fileId+':'+target.start+':'+target.end
   s.units.splice(i-1,1);covered.add(target.id)
   assert.ok(verifiedEdition(s))
  }
  resolveEdition(s,covered)
  assert.equal(target.kind,'unknown',condition)
 }
})

test('MV3 只在授权后清理，卷内重启按原始位置定位，目录重放与部分选章排版保持一致',async()=>{
 const f=await fixture([file],async r=>{
  if(r.intent==='structure')throw Error('完整目录不应再次发送段落和卷章')
  return {classifications:r.units.map(u=>({unitId:u.id,kind:u.text.includes(prose)?'body':'unknown'}))}
 })
 try{
  await f.act('choose',{mode:'files'});await f.act('wizard-next');await f.act('choose-target')
  const initial=(await f.act('wizard-next')).view!,original=await f.journal()
  assert.equal(f.requests.length,0)
  assert.equal(original.units.map(u=>u.text).join(''),file.text)
  assert.ok(original.units.every(u=>u.kind!=='excluded'))
  const grant={mode:'ai',consent:true,modelKey:initial.recognitionModelKey}
  await assert.rejects(f.act('classify',{...grant,consent:false}))
  assert.deepEqual((await f.journal()).units,original.units)
  await f.act('classify',grant)
  const end=await f.settle(),s=await f.journal()
  assert.ok(f.requests.length>0&&f.requests.every(r=>r.phase==='classify'&&!r.intent))
  assert.equal(f.requests.flatMap(r=>r.units).map(u=>u.text).join(''),body)
  assert.ok(end.sourceReady&&!end.recognition&&!end.reviewUnit&&!end.wholeBody)
  assert.ok(verifiedEdition(s))
  assert.deepEqual(s.chapters.map(c=>c.content),rawChapters)
  assert.deepEqual(s.chapters.map(c=>c.title),titles)
  assert.deepEqual(s.chapters.map(c=>c.volume),volumes)
  const all=collectImportStructureCandidates(s)
  assert.ok(all.complete)
  assert.deepEqual(all.candidates.map(c=>c.start),positions)
  assert.deepEqual(all.candidates.map(c=>importStructureCandidateMetadata(c).fileOffset),positions.map(p=>front.length+p))
  assert.deepEqual(all.candidates.map(c=>importStructureCandidateMetadata(c).volume),volumes)
  assert.ok(verifiedImportStructureVolumeCuts(structuredClone(s),s.chapters,body))
  assert.deepEqual(formatPublishedImportChapters(s).map(p=>p.text),[prose,prose,prose,prose+'\n\nFINIS'])
  const w=s.wizard!
  w.structure=s.chapters.map(({title,start,end,volume})=>({title,start,end,volume}))
  w.chapterSelection=w.grantedChapters=[2]
  s.chapters=[{...s.chapters[2],start:0,end:rawChapters[2].length}]
  const formatted=formatPublishedImportChapters(s)[0]
  assert.equal(formatted.text,prose)
  assert.equal(formatted.start(rawChapters[2].indexOf(prose)),0)
 }finally{await f.dispose()}
})

test('MV3 卷标题和分行副标题必须逐字匹配，保留重复句、同名段落和锚点',()=>{
 const numbered=formatImportChapterProse('Book One\nChapter One.\nThe Stream\n'+prose,{volume:'Book One',title:'Chapter One. The Stream',editionHeading:'source'})
 assert.equal(numbered.text,prose)
 const raw='VOLUME II\n\nCHAPTER I.\nA New Beginning\n\nA New Beginning\n\n'+prose
 const format=(volume:string,title:string)=>formatImportChapterProse(raw,{volume,title,editionHeading:'source'})
 const ok=format('VOLUME II','CHAPTER I. A New Beginning')
 assert.equal(ok.text,'A New Beginning\n\n'+prose)
 assert.equal(ok.start(raw.indexOf(prose)),ok.text.indexOf(prose))
 assert.equal(ok.end(raw.lastIndexOf('A New Beginning')),0)
 for(const kept of [format('VOLUME I','CHAPTER I. A New Beginning'),format('VOLUME II','CHAPTER I. A Different Heading')]){
  assert.ok(kept.text.startsWith('VOLUME II'))
 }
})
