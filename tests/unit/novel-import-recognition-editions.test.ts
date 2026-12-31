import assert from 'node:assert/strict'
import {test} from 'node:test'
import {fixture,source} from '../helpers/novel-import-wizard-fixture'
import {collectImportStructureCandidates,importStructureCandidateMetadata,localImportStructureDecision,verifiedImportStructureVolumeCuts} from '../../desktop/core/novel-import-structure'
import {formatImportChapterProse} from '../../desktop/core/novel-import-prose'
import {formatPublishedImportChapters,prepareEdition,resolveEdition,verifiedEdition} from '../../desktop/core/novel-import-editions'
import type {ImportSession} from '../../desktop/shared/novel-import'

const header=['~~~text','远行①','','作者：林青','',''].join('\n')
const end=['注释','','①本篇最初刊载于春日选本。','','②船：木船。','','③远山：另本作青山。','','~~~',''].join('\n')
const prose='　　合成叙事。🌱风吹起船帆，船驶向远山。'
const titles=['一','二','三']
const date='　　二〇一七年九月八日。'
const body=titles.map((title,i)=>'　　'+title+'\n\n'+prose+(['②','③',''][i])+'\n\n').join('')+date+'\n\n\n'
const file=source(header+body+end,'校订本.md','a')

test('E03 在向导中只发送保留区间，模型待定标题和落款可自动确认并重放',async()=>{
 const f=await fixture([file],async r=>r.intent==='structure'?localImportStructureDecision(r.units):{
  classifications:r.units.map(u=>({unitId:u.id,kind:u.text.includes(prose)?'body':'unknown'})),
 })
 try{
  await f.act('choose',{mode:'files'});await f.act('wizard-next');await f.act('choose-target')
  const initial=(await f.act('wizard-next')).view!,before=await f.journal()
  assert.equal(f.requests.length,0)
  assert.ok(before.units.every(u=>u.kind!=='excluded'))
  const grant={mode:'ai',modelKey:initial.recognitionModelKey,consent:true}
  await assert.rejects(f.act('classify',{...grant,consent:false}))
  assert.deepEqual((await f.journal()).units,before.units)
  const start=(await f.act('classify',grant)).view!
  const view=await f.settle(),s=await f.journal()
  const retained=s.units.filter(u=>u.kind!=='excluded')
  assert.equal(s.units.map(u=>u.text).join(''),file.text)
  assert.equal(retained.map(u=>u.text).join(''),body)
  assert.equal(start.recognition?.total,retained.length)
  assert.deepEqual(f.requests.map(r=>r.intent),[undefined])
  assert.equal(f.requests[0].units.map(u=>u.text).join(''),body)
  assert.ok(view.sourceReady&&!view.reviewUnit&&!view.recognition)
  assert.deepEqual(s.chapters.map(c=>c.title),titles)
  assert.equal(s.chapters.map(c=>c.content).join(''),body)
  assert.ok(verifiedImportStructureVolumeCuts(s,s.chapters,body))
  const collected=collectImportStructureCandidates(s)
  assert.ok(collected.complete)
  assert.deepEqual(collected.candidates.map(u=>importStructureCandidateMetadata(u).fileOffset),titles.map(t=>header.length+body.indexOf('　　'+t+'\n')))
  const fresh=()=>structuredClone(before)
  for(const edit of [(s:ImportSession)=>{s.units[0].kind='excluded'},(s:ImportSession)=>{s.files.push(source('其他','乙.txt','b'))},
   (s:ImportSession)=>{s.workingRevision++},(s:ImportSession)=>{s.chapterDetection={mode:'manual'}}]){
   const changed=fresh();edit(changed)
   const copy=structuredClone(changed.units)
   assert.equal(prepareEdition(changed),false);assert.deepEqual(changed.units,copy)
  }
  assert.equal(verifiedEdition(before),undefined)
  const altered=structuredClone(s);altered.files[0].hash='b'.repeat(64)
  assert.equal(verifiedEdition(altered),undefined)
  const test=fresh()
  assert.ok(prepareEdition(test));assert.equal(prepareEdition(test),false)
  const kept=test.units.filter(u=>u.kind!=='excluded')
  const story=kept.filter(u=>u.text.includes(prose)),covered=new Set(kept.map(u=>u.id))
  resolveEdition(test,covered)
  assert.ok(kept.every(u=>u.kind==='unknown'))
  story[0].kind='body'
  resolveEdition(test,new Set(kept.slice(1).map(u=>u.id)))
  assert.equal(kept[0].kind,'unknown')
  story[1].kind='scene'
  resolveEdition(test,covered)
  assert.equal(kept[0].kind,'unknown')
  story[1].kind='unknown'
  resolveEdition(test,covered)
  assert.equal(story[1].kind,'unknown')
  assert.equal(story[2].kind,'unknown')
 }finally{await f.dispose()}
})

test('E03 合并章名只消除匹配的章首，保留同名叙事、序文首行和锚点',()=>{
 const raw=' IV\r\n\r\n Lanterns\r\n\r\nLanterns\r\n\r\nI\r\n\r\nThe door opened.'
 const format=(title:string,editionHeading:'source'|'generated')=>formatImportChapterProse(raw,{title,editionHeading})
 const result=format('IV Lanterns','source')
 assert.equal(result.text,'Lanterns\n\nI\n\nThe door opened.')
 assert.equal(result.end(raw.indexOf('Lanterns')+8),0)
 assert.equal(result.start(raw.lastIndexOf('Lanterns')),0)
 assert.equal(result.start(raw.indexOf('door')),result.text.indexOf('door'))
 assert.ok(format('IV Lantern','source').text.startsWith('IV\n\nLanterns'))
 assert.ok(format('IV','generated').text.startsWith('IV\n\nLanterns'))
})

test('E03 只保存选中的第二章，起点重排后仍只消除原始分行章名',async()=>{
 const mark='*** START OF THE PROJECT GUTENBERG EBOOK Cold Seas ***'
 const head=[mark,'Cold Seas','by A. Park','Contents','I North','II South',''].join('\n')
 const story='The snow melted and exposed the frozen ground.'
 const first='I\nNorth\n\n'+story+'\n\n',second='II\n\nSouth\n\nSouth\n\n'+story+'\n'
 const input=source(head+first+second+mark.replace('START','END'),'test.txt','c')
 const f=await fixture([input],async r=>({classifications:r.units.map(u=>({unitId:u.id,kind:'body'}))}))
 try{
  await f.act('choose',{mode:'files'});await f.act('wizard-next');await f.act('choose-target')
  const initial=(await f.act('wizard-next')).view!
  await f.act('classify',{mode:'ai',modelKey:initial.recognitionModelKey,consent:true})
  assert.ok((await f.settle()).sourceReady)
  const s=await f.journal()
  assert.deepEqual(s.chapters.map(c=>c.title),['I North','II South'])
  const w=s.wizard!
  w.structure=s.chapters.map(({start,end,title})=>({start,end,title}))
  w.grantedChapters=w.chapterSelection=[1]
  s.chapters=[{...s.chapters[1],start:0,end:second.length}]
  assert.equal(formatPublishedImportChapters(s)[0].text,'South\n\n'+story)
 }finally{await f.dispose()}
})

test('E03 署名与标准中文章名不能让旧版书前规则跳过末尾清洗',async()=>{
 const chapters=body.replace('　　一\n','　　第一章 北\n').replace('　　二\n','　　第二章 南\n').replace('　　三\n','　　第三章 西\n')
 const input=source(header+chapters+end,'校注本.md','z')
 const f=await fixture([input],async r=>({classifications:r.units.map(u=>({unitId:u.id,kind:'body'}))}))
 try{
  await f.act('choose',{mode:'files'});await f.act('wizard-next');await f.act('choose-target')
  const v=(await f.act('wizard-next')).view!
  assert.ok(!v.sourceReady)
  assert.ok((await f.journal()).units.every(u=>u.kind!=='excluded'))
  await f.act('classify',{mode:'ai',modelKey:v.recognitionModelKey,consent:true})
  assert.ok((await f.settle()).sourceReady)
  const s=await f.journal()
  assert.equal(s.chapters.map(c=>c.content).join(''),chapters)
  assert.equal(s.chapters.length,3)
 }finally{await f.dispose()}
})
