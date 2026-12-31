import assert from 'node:assert/strict'
import {test} from 'node:test'
import {fixture,source} from '../helpers/novel-import-wizard-fixture'
import {importSourceUnits} from '../../desktop/core/novel-import'
import {canReviewOriginal,proseReviewSamples} from '../../desktop/core/novel-import-prose-review'
import type {ImportAiRequest,ImportSession} from '../../desktop/shared/novel-import'
import {localImportStructureDecision} from '../../desktop/core/novel-import-structure'

const paragraph='火车越过山头，桥下的溪水还没有结冰。她从口袋里掏出信纸，认真地读了一遍。'.repeat(7)
const story=(heading:(i:number)=>string=i=>'☆、'+i+' 旅途',sections=12)=>
 Array.from({length:sections},(_,i)=>[heading(i+1),...Array.from({length:10},()=>paragraph)].join('\n\n')).join('\n\n')
const text=story()
function raw(body:string){
 const f=source(body,'旅途.txt','f')
 return {files:[f],units:importSourceUnits(f),workingRevision:0} as ImportSession
}
const permit=async(f:Awaited<ReturnType<typeof fixture>>)=>{
 await f.act('choose',{mode:'files'});await f.act('wizard-next');await f.act('choose-target')
 const v=(await f.act('wizard-next')).view!
 assert.equal(f.requests.length,0)
 return (await f.act('classify',{mode:'ai',modelKey:v.recognitionModelKey,consent:true})).view!
}
const answer=(r:ImportAiRequest)=>r.intent==='structure'?localImportStructureDecision(r.units):
 {classifications:r.units.map(unit=>({unitId:unit.id,kind:'body' as const}))}

test('708 原始识别范围只对未改动的来源开放，人工选段和修改不能被覆盖',()=>{
 const s=raw(text)
 assert.equal(canReviewOriginal(s),true)
 for(const kind of ['excluded','body','outline'] as const){
  const changed=raw(text)
  changed.units[5].kind=kind
  assert.equal(canReviewOriginal(changed),false)
 }
 assert.equal(canReviewOriginal({...s,workingRevision:1}),false)
 assert.equal(canReviewOriginal({...s,files:[{...s.files[0],requiresEncodingConfirmation:true}]}),false)
})

test('708 用户暂停后迟到的正文答复不生效，再次授权后重新核验',async()=>{
 let signal!:()=>void,release!:()=>void
 const started=new Promise<void>(ok=>{signal=ok}),gate=new Promise<void>(ok=>{release=ok})
 const f=await fixture([source(text,'旅途.txt','f')],async r=>{signal();await gate;return answer(r)})
 try{
  f.options.cancelAi=async()=>release()
  const v=await permit(f)
  await started
  await f.act('pause',{recognitionRunId:v.recognition!.runId})
  const paused=await f.settle(),s=await f.journal()
  assert.equal(paused.recognition?.state,'paused')
  assert.ok(!s.coverage.classify?.length&&s.units.every(u=>u.kind==='unknown'))
  await assert.rejects(f.act('resume',{consent:false}))
  assert.equal(f.requests.length,1)
  await f.act('resume',{consent:true,modelKey:paused.recognitionModelKey})
  assert.equal((await f.settle()).sourceReady,true)
  assert.deepEqual(f.requests.map(r=>r.units.length),[3,3])
 }finally{release();await f.dispose()}
})

test('708 连续长篇只请求原始首中尾三段，经完整确认后才覆盖其余正文',async()=>{
 let release!:()=>void
 const gate=new Promise<void>(ok=>{release=ok})
 const f=await fixture([source(text,'旅途.txt','f')],async r=>{await gate;return answer(r)})
 try{
  const v=await permit(f)
  assert.deepEqual(v.recognition?.proseCheck,{done:0,total:3})
  const before=await f.journal()
  assert.ok(!before.coverage.classify?.length)
  assert.ok(before.units.every(x=>x.kind==='unknown'))
  release()
  const end=await f.settle(),s=await f.journal()
  assert.ok(end.sourceReady&&!end.wholeBody&&!end.reviewUnit)
  assert.equal(f.requests.length,1)
  const batch=f.requests[0].units
  assert.equal(batch.length,3)
  assert.deepEqual(batch.map(u=>Math.floor(u.start*3/text.length)),[0,1,2])
  for(const u of batch)assert.ok(before.units.some(v=>u.id===v.id&&u.start===v.start&&u.end===v.end&&u.text===v.text&&u.text.trim()===paragraph))
  assert.equal(s.coverage.classify.length,s.units.length)
  assert.equal(s.chapters.length,12)
  assert.equal(s.chapters.map(c=>c.content).join(''),text)
 }finally{release();await f.dispose()}
})
test('708 普通章、章回、三层标题同样按完整顺序验证，不依赖书名',()=>{
 for(const body of [story(i=>'第'+i+'章 春天'),story(i=>(i%3===1?'第'+Math.ceil(i/3)+'章 出发\n':'')+'第'+i+'回 归来'),story(i=>(i%6===1?'第'+Math.ceil(i/6)+'部 北岸\n':'')+(i%3===1?'第'+Math.ceil(i/3)+'篇 冬天\n':'')+'第'+i+'章 初雪')]){
  assert.equal(proseReviewSamples(raw(body))?.length,3)
 }
})
test('708 全篇扫描排除未取样处的资料、错序、短章与不完整的原文范围',()=>{
 const split=text.indexOf('☆、7')
 const altered=raw(text);altered.units[8].text+='外'
 const multi=raw(text);multi.files.push(source('其他','其他.txt','g'))
 for(const s of [altered,multi,{...raw(text),workingRevision:1},raw(story(undefined,2)),raw(text.replace('☆、8','☆、9')),
  raw(text.slice(0,split)+'☆、7 短章\n风起了。\n'+text.slice(text.indexOf('☆、8'))),
  raw(text+'\n## 附录\n完'),raw(text+'\n第二卷 待续'),raw(text+'\n[角色档案]\n名字：甲'),
  raw(text.slice(0,split)+'\n'+'长'.repeat(992)+'。\n**世界观设定**\n四个阵营\n'+text.slice(split)),
  raw(text+'\n姓名：配角\n年龄：四十'),raw('资料\n'+text),raw(text+'\n# Additional notes\nOther content')]){
  assert.equal(proseReviewSamples(s),undefined)
 }
})
for(const outcome of ['unknown','character'] as const)test('708 核验返回 '+outcome+' 保留原判定并核对其余范围，不重复提交',async()=>{
 const f=await fixture([source(text,'旅途.txt','f')],async r=>r.intent==='structure'?answer(r):{classifications:r.units.map((u,i)=>({unitId:u.id,kind:f.requests.length===1&&i===1?outcome:'body'}))})
 try{
  await permit(f);await f.settle()
  const s=await f.journal(),ids=f.requests.filter(r=>!r.intent).flatMap(r=>r.units.map(u=>u.id))
  assert.equal(f.requests[0].units.length,3)
  assert.equal(ids.length,s.units.length)
  assert.equal(new Set(ids).size,ids.length)
  assert.equal(s.units.find(u=>u.id===ids[1])?.kind,outcome)
 }finally{await f.dispose()}
})
test('708 核验中断保留待确认状态，重试不把未核实内容当作正文',async()=>{
 let first=true
 const f=await fixture([source(text,'旅途.txt','f')],async r=>{if(first){first=false;throw Error('模型请求失败')}return answer(r)})
 try{
  await permit(f)
  const paused=await f.settle()
  assert.equal(paused.phase,'failed')
  assert.equal(paused.recognition?.done,0)
  assert.ok(!(await f.journal()).coverage.classify?.length)
  await f.act('resume',{consent:true,modelKey:paused.recognitionModelKey})
  assert.equal((await f.settle()).sourceReady,true)
  assert.deepEqual(f.requests.map(r=>r.units.length),[3,3])
  assert.equal((await f.journal()).chapters.length,12)
 }finally{await f.dispose()}
})
test('708 非抽检行中的资料或多余卷头也必须逐段识别',()=>{
 for(const extra of ['人物介绍','人物简介','附錄','設定集','【作者注】','1. 角色卡','卷之九','世界觀','角色小传','作者按','- **剧情大纲**','【人物設定】','> ### 资料说明']){
  assert.equal(proseReviewSamples(raw(text+'\n'+extra+'\n甲：测试。')),undefined,extra)
 }
 assert.equal(proseReviewSamples(raw(story(i=>'第'+i+'章 '+(i===8?'人物档案':'春天')))),undefined)
})
test('708 非抽检处的列表、传统字形标记、额外章节不能漏过，完整叙事句仍允许快速核对',()=>{
 for(const extra of ['【開篇設定】','〔角色卡〕','☆ 角色表','—— 附录 ——','主角资料','章纲','作品簡介','【尾声】','第十一章 大綱']){
  assert.equal(proseReviewSamples(raw(text+'\n'+extra+'\n甲：测试。')),undefined,extra)
 }
 assert.equal(proseReviewSamples(raw(text+'\n第一集播到了这里。\n第一回合，双方速度都很快。\n作者注视着窗外的群山。\n剧情线索迟迟没有进展。'))?.length,3)
})
