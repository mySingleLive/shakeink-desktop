import {test} from 'node:test'
import assert from 'node:assert/strict'
import {worldEventSpans,worldEventBudget,contiguousWorldPackets} from '../../desktop/core/novel-import-world-spans'
import {serializeImportAiPayload,importAiPrompt,type ImportPayloadRequest} from '../../desktop/core/novel-import-ai-payload'
import {importBudgetProfile} from '../../desktop/core/novel-import-budget-policy'
import {wizardLinePlan} from '../../desktop/main/novel-import'

const budget={version:2 as const,...importBudgetProfile(1048576,2)}
function request():ImportPayloadRequest{
 const a='序幕  \n\n'+'💡漫长的黎明'.repeat(32)+'。\r\n  ',b='新的故事\n风在此处转向，士兵回到渡口。\n',c='  相同的回声。相同的回声。\n'
 const text=a+b
 return {phase:'analyze',kind:'worldline',semanticVersion:1,executionBudget:budget,executionLane:'wizard-lines-v1',selectedTargets:['worldline'],
  units:[{id:'a',fileId:'f',kind:'body',start:0,end:text.length,text},{id:'b',fileId:'f',kind:'body',start:text.length,end:text.length+c.length,text:c}],
  chapters:[{id:'x',title:'序',start:0,end:a.length},{id:'y',title:'风',start:a.length,end:text.length+c.length}],
  artifacts:[{id:'s',origin:'source',kind:'item',text:'原始说明',name:'灯',facts:{appearance:'黄色'},sourceUnitIds:[],evidence:[]},
  {id:'m',origin:'inferred',kind:'character',text:'人物资料',name:'士兵',facts:{appearance:'衣着'.repeat(5000),backstory:'锁定',roleType:'SUPPORTING',aliases:'["船员"]',relationships:'[{"characterId":"h"}]'},sourceUnitIds:[],evidence:[]}],
  semanticLocks:[{artifactId:'m',field:'backstory',value:'锁定'}],
  entities:[{id:'s',kind:'item',name:'灯'},{id:'m',kind:'character',name:'士兵'},{id:'h',kind:'character',name:'同伴'}]}
}
test('714 原句索引按章及单元切分，空白、长句、代理对与原文逐字可逆',()=>{
 const r=request(),orig=structuredClone(r),spans=worldEventSpans(r)!
 const payload=JSON.parse(serializeImportAiPayload(r))
 assert.deepEqual(spans.map(s=>s.index),spans.map((_,i)=>i+1))
 for(const u of r.units){
  const parts=spans.filter(s=>s.unitId===u.id)
  assert.equal(parts.map(s=>s.quote).join(''),u.text)
  const slices=payload.units.filter((e:{id:string})=>e.id===u.id)
  assert.equal(slices.length,new Set(parts.map(s=>s.chapter)).size)
  assert.deepEqual(slices.flatMap((e:{passages:unknown[]})=>e.passages),parts.map(s=>[s.ref,s.chapter,s.quote]))
  let start=u.start
  for(const row of slices){
   assert.ok(row.passages.every((v:[number,number,string])=>v[1]===row.chapterIndex))
   assert.equal(row.start,start)
   const original=row.passages.map((v:[number,number,string])=>v[2]).join('')
   start+=original.length
   assert.equal(row.end,start)
  }
  let pos=u.start
  for(const s of parts){
   assert.ok(s.quote.isWellFormed()&&s.quote.length<=160)
   const c=r.chapters![s.chapter];assert.ok(pos>=c.start&&pos+s.quote.length<=c.end);pos+=s.quote.length
  }
 }
 assert.deepEqual(payload.artifacts[0],orig.artifacts[0])
 assert.deepEqual(payload.entities,orig.entities)
 assert.deepEqual(payload.semanticLocks,orig.semanticLocks)
 const {appearance,...facts}=orig.artifacts[1].facts
 assert.deepEqual(payload.artifacts[1].facts,facts)
 assert.ok(appearance)
 assert.match(importAiPrompt(r),/events.*evidence/u)
 assert.doesNotMatch(importAiPrompt(r),/lineName一律写|facts.time|timeKind一律/u)
 assert.deepEqual(r,orig)
})
test('714 非目标阶段、旧窗口、无原文、无分批授权不改变协议',()=>{
 const r=request()
 for(const other of [{...r,kind:'narrative' as const},{...r,executionLane:undefined},{...r,executionBudget:undefined},
  {...r,selectedTargets:[]},{...r,units:[]},{...r,executionBudget:{...budget,version:1 as const}},{...r,intent:'timeline' as const}]){
  assert.equal(worldEventSpans(other),undefined)
  assert.deepEqual(JSON.parse(serializeImportAiPayload(other)).units,other.units)
 }
})
test('714 长书约束单包输出规模，覆盖全部单元且章内正常篇幅不拆分',()=>{
 const units=Array.from({length:610},(_,i)=>({id:'u'+i,kind:'body' as const,fileId:'f',start:i*1000,end:(i+1)*1000,text:'文'.repeat(1000)}))
 const chapters=Array.from({length:122},(_,i)=>({start:i*5000,end:(i+1)*5000}))
 const jobs=wizardLinePlan(units,chapters,worldEventBudget(budget),31)
 assert.ok(jobs.length>31&&jobs.every(b=>b.length<=12&&b.length%5===0))
 assert.deepEqual(jobs.flat().map(u=>u.id).sort(),units.map(u=>u.id).sort())
 const large={...units[0],text:'定'.repeat(12001),end:12001}
 assert.deepEqual(wizardLinePlan([large],[],worldEventBudget(budget,[large]),31),[[large]])
 assert.equal(worldEventBudget({...budget,characters:6000}).characters,6000)
})

test('714 补发不合并中间已完成或受限的范围，跨章片段有明确可引用集合',()=>{
 const r=request()
 const {chapterEvidence}=JSON.parse(serializeImportAiPayload(r))
 assert.deepEqual(chapterEvidence,[0,1].map(c=>[c,worldEventSpans(r)!.filter(s=>s.chapter===c&&s.citable).map(s=>s.ref)]))
 const left=r.units[0],right={...r.units[1],start:left.end+100,end:r.units[1].end+100}
 assert.deepEqual(contiguousWorldPackets([[left,right]]),[[left],[right]])
 assert.deepEqual(contiguousWorldPackets([r.units]),[r.units])
})

test('717 叙事首轮输出余量只约束大窗口，超长单元不放宽其他批，不割裂普通章',async()=>{
 const {initialNarrativePlan}=await import('../../desktop/main/novel-import')
 let start=0
 const units=[12001,...Array(100).fill(2500)].map((size,i)=>{
  const u={id:'n'+i,kind:'body' as const,fileId:'f',start,end:start+size,text:'字'.repeat(size)}
  start+=size
  return u
 })
 const chapters=[units[0],...units.slice(1).flatMap((u,i)=>i%2?[]:[{start:u.start,end:u.start+5000}])]
 const plan=initialNarrativePlan(units,chapters,budget,3)
 assert.deepEqual(plan[0],[units[0]])
 assert.ok(plan.slice(1).every(b=>b.length===2&&b[0].end===b[1].start))
 assert.deepEqual(plan.flat().sort((a,b)=>a.start-b.start),units)
 assert.deepEqual(initialNarrativePlan(units,chapters,{...budget,version:1},3),wizardLinePlan(units,chapters,budget,3))
})
