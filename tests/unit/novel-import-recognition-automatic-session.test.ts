import assert from 'node:assert/strict'
import {test} from 'node:test'
import {importStructureCandidateMetadata,localImportStructureDecision,verifiedImportStructureVolumeCuts} from '../../desktop/core/novel-import-structure'
import type {ImportAiRequest,ImportAiResult,ImportSession,ImportUnit} from '../../desktop/shared/novel-import'
import {fixture,source,model} from '../helpers/novel-import-wizard-fixture'

const prefix='书名：合成\n作者：乙\n\n备注：\n这是一部作品的介绍。\n\n内容标签：冒险\n\n搜索关键字：主角：某人\n==========\n\n'
const titles=['☆、1起','☆、2续','☆、3合']
const prose='窗外的雨声停了，他走进大门，轻轻推开窗户。'.repeat(26)
const notice='更多作品请访问 www.example.test'
const aside='作者有话要说：'+'后续写作安排与各位读者分享。'.repeat(90)
const subtitle='雨后的庭院'
const body=[
 titles[0],prose,notice,prose,subtitle,prose+'\n\n',
 notice+'\n'+titles[1],prose,notice,prose,
 titles[2],prose,notice,prose,aside,prose,
].join('\n\n')

// Test oracle: these exact fixture lines, plus their own terminator, are outside the story.
// The next blank line, any title sharing a unit and the paragraph after the note stay.
function expected(text:string){
 const first=text.indexOf(titles[0])
 assert.ok(first>0)
 const ranges=[[0,first]]
 for(const line of [notice,aside]){
  const matches=[...text.matchAll(/^([^\r\n]*)\r?\n/gmu)].filter(m=>m[1]===line)
  assert.equal(matches.length,line===notice?4:1)
  for(const match of matches)ranges.push([match.index,match.index+match[0].length])
 }
 ranges.sort((a,b)=>a[0]-b[0])
 const clean=ranges.map(([,end],i)=>text.slice(end,ranges[i+1]?.[0])).join('')
 return {ranges,clean}
}
const {clean}=expected(prefix+body)
const boundaries=(units:ImportUnit[])=>units.map(({id,start,end})=>({id,start,end}))
function checkSource(s:ImportSession,text:string){
 const oracle=expected(text)
 assert.equal(s.files[0].text,text)
 assert.equal(new Set(s.units.map(u=>u.id)).size,s.units.length)
 let cursor=0
 for(const u of s.units){
  assert.equal(u.start,cursor)
  assert.ok(u.end>u.start&&u.text.isWellFormed())
  assert.equal(u.text,text.slice(u.start,u.end))
  const excluded=oracle.ranges.some(([start,end])=>u.start>=start&&u.end<=end)
  assert.equal(u.kind==='excluded',excluded,'原文位置 '+u.start)
  cursor=u.end
 }
 assert.equal(cursor,text.length)
 const retained=s.units.filter(u=>u.kind!=='excluded')
 assert.equal(retained.map(u=>u.text).join(''),oracle.clean)
 return retained
}
function checkChapters(s:ImportSession,text:string,request:ImportAiRequest){
 const {clean}=expected(text)
 assert.deepEqual(s.chapters.map(c=>[c.title,c.start,c.end]),titles.map((t,i)=>[
  t,clean.indexOf(t),i+1<titles.length?clean.indexOf(titles[i+1]):clean.length,
 ]))
 for(const c of s.chapters)assert.equal(c.content,clean.slice(c.start,c.end))
 const forced=request.units.filter(u=>importStructureCandidateMetadata(u).forced)
 assert.deepEqual(forced.map(u=>[u.text,u.start,importStructureCandidateMetadata(u).fileOffset]),
  titles.map(t=>[t,clean.indexOf(t),text.indexOf(t)]))
 assert.ok(s.chapterDetection?.structureDecision?.ignoredStarts.includes(clean.indexOf(subtitle)))
 assert.ok(verifiedImportStructureVolumeCuts(s,s.chapters,clean))
}

// The model never excludes text. Its first item must already be a chapter heading.
function classify(r:ImportAiRequest):ImportAiResult{
 return {classifications:r.units.map(u=>({
  unitId:u.id,kind:[prose,subtitle,titles[0]].includes(u.text.trim())?'body':'unknown',
 }))}
}
type Rig=Awaited<ReturnType<typeof fixture>>
async function prepare(f:Rig){
 const files=(await f.act('choose',{mode:'files'})).view!
 assert.equal(files.files[0].unknownCount,files.files[0].unitCount)
 await f.act('wizard-next')
 await f.act('choose-target')
 const initial=(await f.act('wizard-next')).view!
 assert.equal(initial.wizard?.step,'kinds')
 assert.ok(initial.canUseWholeBody)
 assert.equal(initial.files[0].unknownCount,initial.files[0].unitCount)
 assert.ok(!initial.reviewUnit&&!initial.sourceReady)
 assert.equal(f.requests.length,0)
 return initial
}
async function enter(f:Rig){
 const initial=await prepare(f)
 await f.act('classify',{mode:'ai',modelKey:initial.recognitionModelKey,consent:true})
 return f.settle()
}

for(const nl of ['\r\n','\n'])test('P1 连续编号与紧邻下文的章首插叙、对白不需要二次判章 '+JSON.stringify(nl),async()=>{
 const names=titles.map(t=>t.replace('☆','★'))
 const first=['（那是很久以前，差不多十年前）','窗外起了风，他推开窗子喊道：','“快看，是那只鸟吗？”']
 const text=names.map((t,i)=>[t,'',first[i],prose,'','他又问了一句：“怎么不见了？”',prose,'',''].join(nl)).join('')
 const f=await fixture([source(text,'山间故事.txt','f')],async r=>{
  if(r.intent==='structure')throw Error('不应重判已经确认的章节')
  return {classifications:r.units.map(u=>({unitId:u.id,kind:'body' as const}))}
 })
 try{
  const view=await enter(f),s=await f.journal()
  assert.ok(f.requests.length>0&&f.requests.every(r=>r.phase==='classify'&&!r.intent))
  assert.ok(view.sourceReady&&!view.reviewUnit)
  assert.deepEqual(s.chapters.map(c=>[c.title,c.start]),names.map(t=>[t,text.indexOf(t)]))
  assert.equal(s.chapters.map(c=>c.content).join(''),text)
  assert.ok(verifiedImportStructureVolumeCuts(s,s.chapters,text))
 }finally{await f.dispose()}
})

test('A07 授权与来源检查后才排除书前，发往模型、计入进度和检查点的仅为正文范围',async()=>{
 const f=await fixture([source(prefix+body,'初稿.txt','f')],async r=>{
  if(r.intent==='structure')return localImportStructureDecision(r.units)
  const result=classify(r)
  result.classifications![0].kind='body'
  return result
 })
 try{
  const initial=await prepare(f),original=await f.journal()
  const grant={mode:'ai',modelKey:initial.recognitionModelKey,consent:true}
  await assert.rejects(f.act('classify',{...grant,consent:false}))
  await assert.rejects(f.act('classify',{...grant,modelKey:'0'.repeat(64)}))
  const verify=f.options.verifySources
  f.options.verifySources=async()=>{throw Error('来源发生变化')}
  await assert.rejects(f.act('classify',grant),/来源/u)
  f.options.verifySources=verify
  assert.deepEqual((await f.journal()).units,original.units)
  assert.ok((await f.view()).canUseWholeBody)
  assert.equal(f.requests.length,0)
  assert.equal(original.units.map(u=>u.text).join(''),prefix+body)
  assert.ok(original.units.every(u=>u.kind==='unknown'))
  assert.ok(original.units.some(u=>u.text.includes(notice+'\n'+titles[1])))
  const noteStart=(prefix+body).indexOf(aside)
  assert.equal(original.units.filter(u=>u.start>=noteStart&&u.start<noteStart+aside.length).length,2)
  const start=(await f.act('classify',grant)).view!
  assert.equal(start.recognition?.done,0)
  const end=await f.settle(),stored=await f.journal()
  const candidates=checkSource(stored,prefix+body)
  assert.equal(start.recognition.total,candidates.length)
  assert.deepEqual(boundaries(f.requests[0].units),boundaries(candidates))
  assert.equal(f.requests[0].units.map(u=>u.text).join(''),clean)
  assert.equal(f.requests[0].units[0].text.trim(),titles[0])
  assert.ok(end.sourceReady&&!end.reviewUnit)
  assert.ok(candidates.every(u=>u.kind==='body'))
 }finally{await f.dispose()}
})

for(const altered of [prefix.replace('内容标签：冒险',''),prefix.replace('这是一部作品的介绍。','【角色卡】\n姓名：甲')]){
 test('A07 书前'+(altered.includes('角色卡')?'含独立资料':'缺少字段')+'时禁止预排除',async()=>{
  const f=await fixture([source(altered+body,'初稿.txt','f')],async r=>classify(r))
  try{
   const view=await enter(f)
   assert.equal(f.requests[0].units[0].start,0)
   assert.equal(f.requests[0].units.map(u=>u.text).join(''),altered+body)
   assert.equal(view.reviewUnit?.start,0)
   assert.ok(!(await f.journal()).units.some(u=>u.kind==='excluded'))
  }finally{await f.dispose()}
 })
}

for(const retry of [false,true]){
 test('A01/C01 仅发送清理后正文，完整回执后归类章内待定片段，'+(retry?'结构失败仅补发卷章':'直接完成卷章识别'),async()=>{
  let fail=retry
  const f=await fixture([source(prefix+body,'初稿.txt','f')],async r=>{
   if(r.intent!=='structure')return classify(r)
   if(fail){fail=false;throw Error('模型请求失败')}
   return localImportStructureDecision(r.units)
  })
  try{
   let view=await enter(f)
   const batch=f.requests[0].units
   assert.equal(batch[0].start,prefix.length)
   assert.equal(batch.map(u=>u.text).join(''),clean)
   assert.ok(batch.some(u=>!u.text.trim()))
   assert.ok(batch.some(u=>u.text.trim()===titles[1]))
   assert.deepEqual(f.requests.map(r=>r.intent),[undefined,'structure'])
   assert.ok(f.requests[1].units.some(u=>u.text===subtitle))
   if(retry){
    assert.equal(view.recognition?.stage,'structure')
    assert.equal(view.recognition.state,'failed')
    assert.equal(view.recognition.total,batch.length)
    assert.equal(view.recognition.done,batch.length)
    assert.equal(view.files[0].unknownCount,0)
    const checkpoint=await f.journal()
    assert.deepEqual(boundaries(checkSource(checkpoint,prefix+body)),boundaries(batch))
    assert.deepEqual(checkpoint.coverage.classify,batch.map(u=>u.id))
    await f.act('resume',{consent:true,modelKey:view.recognitionModelKey})
    view=await f.settle()
    assert.deepEqual(f.requests.map(r=>r.intent),[undefined,'structure','structure'])
    assert.deepEqual(f.requests[2].units,f.requests[1].units)
    assert.deepEqual((await f.journal()).units,checkpoint.units)
   }
   assert.ok(view.sourceReady&&!view.recognition&&!view.reviewUnit&&!view.recognitionIncomplete&&!view.recognitionNeedsStructure)
   assert.equal(view.files[0].unknownCount,0)
   assert.ok(view.selected.includes('body'))
   const stored=await f.journal()
   assert.deepEqual(checkSource(stored,prefix+body),batch.map(u=>({...u,kind:'body'})))
   checkChapters(stored,prefix+body,f.requests[1])
   await f.act('select',{selected:['body'],targets:[],infer:false})
   await f.act('wizard-next')
   const tree=await f.settle()
   assert.equal(tree.wizard?.step,'tree')
   assert.deepEqual(tree.wizard.structure?.map(c=>c.title),titles)
   assert.equal(f.requests.length,retry?3:2)
  }finally{await f.dispose()}
 })
}

test('C01 混排正文、站点与章标题时保持 UTF-16 原坐标、CRLF 和清理后章界',async()=>{
 const text=(prefix+body).replace(prose+'\n\n'+notice+'\n\n'+prose,
  prose+'🌊\n'+notice+'\n'+prose).replaceAll('\n','\r\n')
 const f=await fixture([source(text,'初稿.txt','f')],async r=>r.intent==='structure'?
  localImportStructureDecision(r.units):{classifications:r.units.map(u=>({unitId:u.id,kind:'body'}))})
 try{
  const initial=await prepare(f),raw=await f.journal()
  assert.ok(raw.units.some(u=>u.text.includes('🌊\r\n'+notice+'\r\n'+prose.slice(0,20))))
  assert.ok(raw.units.some(u=>u.text.includes(notice+'\r\n'+titles[1])))
  assert.equal(raw.units.map(u=>u.text).join(''),text)
  const start=(await f.act('classify',{mode:'ai',consent:true,modelKey:initial.recognitionModelKey})).view!
  const view=await f.settle(),stored=await f.journal()
  assert.ok(view.sourceReady&&!view.reviewUnit)
  const retained=checkSource(stored,text)
  assert.equal(start.recognition?.total,retained.length)
  assert.deepEqual(f.requests.map(r=>r.intent),[undefined,'structure'])
  assert.deepEqual(boundaries(f.requests[0].units),boundaries(retained))
  assert.equal(f.requests[0].units.map(u=>u.text).join(''),expected(text).clean)
  checkChapters(stored,text,f.requests[1])
 }finally{await f.dispose()}
})

test('C01 人工排除一处提示不授权自动删除其余内容或跨缺口推断',async()=>{
 const text=prefix+body,start=text.indexOf(notice),end=start+notice.length+1
 const f=await fixture([source(text,'初稿.txt','f')],async r=>classify(r))
 try{
  const initial=await prepare(f)
  await f.act('set-range',{fileId:'f',start,end,kind:'excluded'})
  const manual=await f.journal()
  await f.act('classify',{mode:'ai',consent:true,modelKey:initial.recognitionModelKey})
  const view=await f.settle(),after=await f.journal()
  assert.ok(view.reviewUnit&&!view.sourceReady)
  assert.deepEqual(boundaries(after.units),boundaries(manual.units))
  assert.deepEqual(after.units.filter(u=>u.kind==='excluded'),manual.units.filter(u=>u.kind==='excluded'))
  assert.equal(f.requests.length,1)
  assert.equal(f.requests[0].units.map(u=>u.text).join(''),text.slice(0,start)+text.slice(end))
 }finally{await f.dispose()}
})

test('A02 章中无法确认的独立资料仍须核对，允许逐项处理且不自动请求结构',async()=>{
 const pending='单独的材料，需要核对。'
 const text=prefix+body.replace(subtitle,subtitle+'\n\n'+pending)
 const f=await fixture([source(text,'初稿.txt','f')],async r=>classify(r))
 try{
  let view=await enter(f)
  assert.ok(view.recognitionIncomplete&&!view.sourceReady)
  assert.equal(view.files[0].unknownCount,1)
  const start=text.indexOf(pending)
  assert.deepEqual(view.reviewUnit,{fileId:'f',start,end:start+pending.length+2})
  await assert.rejects(f.act('wizard-next'))
  const first=f.requests[0].units
  assert.equal(first[0].start,prefix.length)
  const firstProjection=boundaries((await f.journal()).units)
  assert.equal(first.map(u=>u.text).join(''),expected(text).clean)
  const again=(await f.act('classify',{mode:'ai',consent:true,modelKey:view.recognitionModelKey})).view!
  assert.equal(again.recognition?.total,first.length)
  view=await f.settle()
  assert.deepEqual(f.requests[1].units.map(u=>u.start),[start])
  assert.deepEqual(boundaries((await f.journal()).units),firstProjection)
  assert.deepEqual((await f.journal()).coverage.classify?.slice().sort(),first.map(u=>u.id).sort())
  assert.equal(view.reviewUnit?.start,start)
  const resolved=(await f.act('wizard-resolve-unit',{...view.reviewUnit,kind:'body'})).view!
  assert.ok(!resolved.reviewUnit&&resolved.recognitionNeedsStructure)
  assert.equal(f.requests.length,2)
 }finally{await f.dispose()}
})

test('A02/A07 书前已有人工明确正文，模型同样返回正文时，不能自动排除该范围',async()=>{
 const f=await fixture([source(prefix+body,'初稿.txt','f')],async r=>{
  const result=classify(r)
  result.classifications![0].kind='body'
  return result
 })
 try{
  await prepare(f)
  const first=(await f.journal()).units[0]
  const selected=(await f.act('set-range',{fileId:first.fileId,start:first.start,end:first.end,kind:'body'})).view!
  await f.act('classify',{mode:'ai',consent:true,modelKey:selected.recognitionModelKey})
  const view=await f.settle()
  assert.equal(f.requests[0].units[0].start,0)
  assert.ok(view.reviewUnit&&!view.sourceReady)
  const before=(await f.journal()).units.filter(u=>u.start<prefix.length)
  assert.deepEqual(before.map(u=>u.kind),['body','unknown','unknown','unknown'])
  assert.equal(view.reviewUnit.start,before[1].start)
  assert.equal(f.requests.length,1)
 }finally{await f.dispose()}
})

test('A02/A07 第二批分类中断时保留书前排除与首批待定结果，继续不重发已处理项',async()=>{
 const text=prefix+body+('\n\n'+prose).repeat(48)
 const f=await fixture([source(text,'初稿.txt','f')],async r=>{
  if(r.intent==='structure')return localImportStructureDecision(r.units)
  if(f.requests.length===2)throw Error('模型请求失败')
  return classify(r)
 },{models:{text:{...model,contextWindow:16000}}})
 try{
  const view=await enter(f)
  assert.equal(view.recognition?.state,'failed')
  assert.equal(view.recognition.stage,'classify')
  assert.deepEqual(f.requests.map(r=>r.intent),[undefined,undefined])
  const checkpoint=await f.journal(),batch=f.requests[0].units
  const candidates=checkSource(checkpoint,text)
  assert.equal(batch[0].start,prefix.length)
  assert.ok(batch.length<candidates.length)
  assert.equal(view.recognition.total,candidates.length)
  assert.equal(view.recognition.done,batch.length)
  assert.deepEqual(checkpoint.coverage.classify,batch.map(u=>u.id))
  assert.deepEqual(candidates.slice(0,batch.length).map(u=>u.kind),classify(f.requests[0]).classifications!.map(c=>c.kind))
  assert.ok(!view.reviewUnit&&!view.sourceReady)
  await f.act('resume',{consent:true,modelKey:view.recognitionModelKey})
  const end=await f.settle()
  assert.ok(end.sourceReady&&!end.reviewUnit)
  const stored=await f.journal()
  assert.deepEqual(boundaries(stored.units),boundaries(checkpoint.units))
  assert.ok(checkSource(stored,text).every(u=>u.kind==='body'))
  const resumed=f.requests.slice(2).filter(r=>!r.intent).flatMap(r=>r.units.map(u=>u.id))
  assert.deepEqual(resumed,candidates.slice(batch.length).map(u=>u.id))
 }finally{await f.dispose()}
})
