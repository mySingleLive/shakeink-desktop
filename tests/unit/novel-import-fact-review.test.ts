import assert from 'node:assert/strict'
import {test} from 'node:test'
import {bodyF,source,filesF,fullAi,legacySceneFixture,rosterAi,toVerify} from '../helpers/novel-import-wizard-fixture'
import type {ImportAiRequest,ImportAiResult,ImportArtifact,ImportConflict,ImportUnit} from '../../desktop/shared/novel-import'
import {eligibleFact,numberVariants,selectFactSources,supportsFact,targetsFact,visibleFact} from '../../desktop/core/novel-import-fact-review'
import {factReviewResponse,REVIEW_FACT} from '../../desktop/core/novel-import-fact-protocol'
import type {ImportSession} from '../../desktop/shared/novel-import'

const line='沈砚在北城南巷拾起青铜钥匙。'
const original='## 身份\n\n沈砚是**木匠**，独自来城。\n\n## 行动\n\n- 他拾起木制钥匙，独自返回。\n- 他拒绝出卖同乡。'
const makeIssue=(a:ImportArtifact,field:string,quote:string,unitId:string,value:string):ImportConflict=>{
 const current=field==='text'?a.text:a.facts[field]
 return {id:'test',status:'pending',hash:'test',type:'setting-body',kind:a.kind,field,entity:a.name,
  source:{artifactId:a.id,value:current,text:current},candidate:{value,text:value},evidence:[{unitId,quote}],reason:'钥匙材质应以原文为准。'}
}

test('669 身份词按完整称谓核实，继承制度与家庭排行分开，同名、锁、旧版本不可改',()=>{
 const quote='沈砚是家里的长子。',evidence=[{quote,unitId:'u'}]
 const a:ImportArtifact={id:'a',name:'沈砚',kind:'character',origin:'inferred',facts:{},text:'长子继承制下，他是家里的长子。',sourceUnitIds:['u'],evidence}
 const c=makeIssue(a,'text',quote,'u','长子继承制下，他是家里的次子。')
 assert.equal(targetsFact(c,'长子','次子'),true)
 assert.equal(supportsFact(a,c,evidence),true)
 assert.equal(supportsFact(a,c,[{unitId:'u',quote:'沈砚是家里的次子。'}]),false)
 assert.equal(visibleFact(a,a,{...c,type:'source-source'}),false)
 const session={conflicts:[c],artifacts:[a]} as ImportSession
 assert.equal(eligibleFact(session,a,c),true)
 assert.equal(eligibleFact({...session,artifacts:[a,{...a,id:'b'}]},a,c),false)
 assert.equal(eligibleFact({...session,semanticState:{locks:[{artifactId:'a',field:'backstory',value:'已确认'}]} as ImportSession['semanticState']},a,c),false)
 assert.equal(eligibleFact(session,{...a,origin:'confirmed'},c),false)
 const corrected='沈砚是家里的次子。',proof=[{quote:corrected,unitId:'u'}]
 const schema=factReviewResponse({phase:'review',executionLane:'wizard-review-v1',semanticVersion:1,
  units:[{id:'u',fileId:'f',kind:'body',text:corrected,start:0,end:corrected.length}],artifacts:[a],
  instruction:REVIEW_FACT+JSON.stringify({field:'text',check:false,evidence:proof})+'\n'})
 assert.equal(schema!.safeParse({factReview:{verdict:'correct',reason:'正文明确排行。',evidence:proof,edits:[{field:'text',before:'长子',after:'次子'}]}}).success,true)
 const alias=makeIssue({...a,facts:{aliases:'["阿沈","林夫人"]'}},'aliases',quote,'u','["阿沈"]')
 assert.equal(targetsFact(alias,'阿沈',''),false)
 assert.equal(targetsFact(alias,'林夫人',''),true)
})

test('669 远处的年龄和带前导零的两种编号不能被人名淹没，编号须完整匹配',()=>{
 const texts=Array.from({length:160},()=> '沈砚在看书。')
 texts[4]='沈砚拿走了物件“2-0079”。'
 texts[8]='沈砚拿起的是 12-0097 和 2-00970。'
 texts[150]='沈砚手中的物件是“2-0097”。'
 texts[159]='沈砚，今年才25岁。'
 const units:ImportUnit[]=texts.map((text,i)=>({id:'u'+i,start:i*80,end:i*80+text.length,fileId:'f',kind:'body',text}))
 const a:ImportArtifact={id:'a',name:'沈砚',kind:'character',origin:'inferred',facts:{age:'25岁'},text:'使用了2-0079。',sourceUnitIds:['u0'],evidence:[{unitId:'u0',quote:texts[0]}]}
 const c=makeIssue(a,'text',texts[0],'u0','使用了2-0097。')
 const age=makeIssue(a,'age',texts[0],'u0','未提及')
 const limited=(issue:ImportConflict,n:number)=>selectFactSources(a,issue,units,batch=>batch.length<=n)?.map(u=>u.id)
 assert.deepEqual(limited(age,2),['u0','u159'])
 assert.deepEqual(limited(c,3),['u0','u4','u150'])
 assert.equal(limited(c,2),undefined)
 assert.deepEqual(numberVariants(c,units).map(e=>e.unitId),['u4','u150'])
 const pair=makeIssue({...a,text:'取回2-0079，递出2-0097。'},'text',texts[0],'u0','取回2-0079，递出2-0079。')
 assert.equal(numberVariants(pair,units).length,2)
 assert.equal(numberVariants(c,units.slice(0,149)).length,0)
 assert.equal(numberVariants(age,units).length,0)
 assert.equal(numberVariants(c,units.map(u=>({...u,text:'A2-0079B 与 B2-0097C'}))).length,0)
 assert.deepEqual(limited({...age,source:{...age.source,value:'25'}},2),['u0','u159'])
})

test('669 两种编号都有原文依据，仅本地提示，不发修复请求、不修改',async()=>{
 const files=filesF()
 files[0]=source(bodyF().replace('终之夜。','终之夜。沈砚使用了2-0079。沈砚拿到2-0097。'),'正文.txt','f-body')
 const f=await legacySceneFixture(files,rosterAi()),base=fullAi(f)
 let asks=0,sent=false
 f.setAi(async r=>{
  if(r.phase!=='review'){
   const result=await base(r)
   for(const a of result.artifacts??[])if(a.name==='沈砚')a.text='沈砚使用了2-0079。'
   return result
  }
  if(r.instruction?.startsWith('[fact-review-v1]'))asks++
  const a=r.artifacts.find(a=>a.name==='沈砚'),u=r.units.find(x=>x.text.includes(line))
  if(sent||!u||!a)return {conflicts:[]}
  sent=true
  return {conflicts:[makeIssue(a,'text',line,u.id,'沈砚使用了2-0097。')]}
 })
 try{
  const v=await toVerify(f),s=await f.journal()
  assert.equal(asks,0)
  assert.equal(s.conflicts[0].status,'pending')
  assert.equal(s.conflicts[0].factOpinion?.verdict,'uncertain')
  assert.match(v.conflictDetail!.reason!,/编号/)
  assert.equal(s.artifacts.find(a=>a.name==='沈砚')!.text,'沈砚使用了2-0079。')
 }finally{await f.dispose()}
})

test('669 全卷查找覆盖未在首包出现的称呼、引文后段及远章，不截断必要证据',()=>{
 const units:ImportUnit[]=Array.from({length:120},(_,i)=>({
  id:'u'+i,fileId:'f',kind:'body',start:100*i,end:100*i+100,text:({0:line,10:'这是另一段证据。',50:'秋生指着河滩。',111:'他拒绝出卖同乡。',119:'沈砚回来了。'} as Record<number,string>)[i]??'此处没有其他线索。'
 }))
 const a:ImportArtifact={kind:'character',id:'a',name:'沈砚',origin:'inferred',text:'木匠。',facts:{aliases:'["秋生"]',personality:original},evidence:[{unitId:'u10',quote:'另一段证据'}],sourceUnitIds:['u10']}
 const c=makeIssue(a,'personality',line,'u0','钥匙材质应为青铜')
 const select=(limit:number)=>selectFactSources(a,c,units,batch=>batch.length<=limit)
 const picked=select(15)!.map(u=>u.start/100)
 for(const n of [0,10,50,111,119])assert.ok(picked.includes(n),String(n))
 assert.deepEqual(picked,[...new Set(picked)].sort((a,b)=>a-b))
 assert.equal(select(1),undefined)
 assert.equal(visibleFact(a,a,c),true)
 assert.equal(visibleFact(a,{...a,facts:{}},c),false)
 assert.equal(visibleFact(a,a,{...c,source:{...c.source,value:'旧版'}}),false)
 assert.equal(visibleFact(a,a,{...c,entity:'另一个人'}),false)
 assert.equal(visibleFact(a,{...a,text:'木'},makeIssue(a,'text',line,'u0','替代')),false)
 c.evidence[0].quote='别处才有的引文'
 assert.equal(select(15),undefined)
})

for(const mode of ['false-support','unrelated-dialogue','apply','supported','uncertain','truncated','wrong-quote','unchecked','omit-bio','other-issue','unbound','missing-packet','reliability','dialogue','extra-result','reject-after'] as const){
 test('669 向导逐项复核、联动及失败保护 '+mode,async()=>{
  const files=filesF()
  const support=mode==='dialogue'?'沈砚说：“请进。”“留在此处。”':'沈砚拾起木制钥匙，独自返回。'
  if(mode==='supported'||mode==='dialogue')files[0]=source(bodyF().replace('终之夜。','终之夜。'+support),'正文.txt','f-body')
  if(mode==='missing-packet')files[0]=source(bodyF().replaceAll('之夜。','之夜。'+'天亮了。'.repeat(400)),'正文.txt','f-body')
  const f=await legacySceneFixture(files,rosterAi()),base=fullAi(f)
  const asks:ImportAiRequest[]=[]
  let sent=false
  const before='沈砚拾起木制钥匙，独自返回。'
  const field=mode.endsWith('dialogue')?'sampleDialogue':mode==='reliability'?'reliability':'backstory'
  const revised=mode==='apply',accepted=mode==='supported'||mode==='dialogue'
  const edits=['backstory','text','personality'].map(field=>({field,before:'木制',after:'青铜'}))
  f.setAi(async r=>{
   if(r.phase!=='review'){
    const result=await base(r)
    for(const a of result.artifacts??[])if(a.kind==='character'&&a.name==='沈砚'){
     a.text=before
     Object.assign(a.facts,{personality:original,backstory:before,sampleDialogue:'“请进。”\n“留在此处。”',reliability:'客观事实'})
    }
    return result
   }
   const a=r.artifacts.find(a=>a.kind==='character'&&a.name==='沈砚'),u=r.units.find(x=>x.text.includes(line))
   if(r.instruction?.startsWith('[fact-review-v1]')){
    asks.push(r)
    if(mode==='truncated')return {conflicts:[]}
    if(!u||!a)throw Error('missing original')
    const check=JSON.parse(r.instruction.slice('[fact-review-v1]'.length).split('\n')[0]).check
    const verdict=accepted||mode==='false-support'||mode==='unrelated-dialogue'?'supported':mode==='uncertain'||(check&&mode==='reject-after')?'uncertain':check&&mode!=='unchecked'?'confirmed':'correct'
    const quote=mode==='wrong-quote'?'不存在的青铜钥匙':accepted?support:line
    return {factReview:{verdict,reason:'核查完整记录及相关材料。',evidence:[{unitId:r.units.find(x=>x.text.includes(quote))?.id??u.id,quote}],
     ...(verdict==='correct'?{edits:mode==='omit-bio'?edits.filter(t=>t.field!=='text'):edits}:{})},...(mode==='extra-result'?{conflicts:[]}:{})} as ImportAiResult
   }
   if(mode==='missing-packet'&&!a)throw Error('Server Error')
   if(!a||!u||sent)return {conflicts:[]}
   sent=true
   const c=makeIssue(a,field,line,u.id,mode==='dialogue'?'“请进。”':mode==='reliability'?'角色有限事实':before.replace('木制','青铜'))
   if(mode==='unbound')c.source.value='其它版本'
   return {conflicts:mode==='other-issue'?[c,{...c,id:'two',hash:'two',candidate:{value:'另一种说法',text:'另一种说法'}}]:[c]}
  })
  try{
   const view=await toVerify(f),s=await f.journal(),a=s.artifacts.find(a=>a.name==='沈砚'&&a.kind==='character')!
   assert.ok(sent)
   assert.equal(a.text,revised?before.replace('木制','青铜'):before)
   assert.equal(a.facts.backstory,a.text)
   assert.equal(a.facts.personality,revised?original.replace('木制','青铜'):original)
   assert.equal(a.facts.sampleDialogue,'“请进。”\n“留在此处。”')
   assert.equal(a.facts.reliability,'客观事实')
   assert.equal(s.conflicts[0].status,revised||accepted?'resolved':'pending')
   assert.equal(s.decisions.length,Number(revised||accepted))
   if(accepted)assert.equal(s.conflicts[0].resolution,'auto-verified')
   if(mode==='missing-packet')assert.equal(asks.length,0)
   if(mode==='unbound'||mode==='other-issue'){
    assert.ok(asks.length)
    assert.ok(asks.every(r=>r.instruction?.includes('"readOnly":true')))
    assert.ok(s.conflicts.every(c=>!c.factOpinion&&c.status==='pending'))
   }
   if(mode==='missing-packet')assert.ok(view.wizard!.verify!.failedPackets.length)
   if(revised){
    assert.equal(asks.length,2)
    assert.equal(asks[1].artifacts[0].facts.personality,a.facts.personality)
    assert.equal(s.conflicts[0].resolution,'auto-body')
    assert.ok(a.evidence.some(e=>e.quote===line))
    assert.equal(view.wizard!.checks!.every(c=>c.ok),true)
    await f.act('wizard-next')
    assert.equal((await f.settle()).phase,'completed')
    assert.deepEqual(f.published!.artifacts.find(x=>x.id===a.id),a)
   }
  }finally{await f.dispose()}
 })
}

for (const verdict of ['supported','contradicted','uncertain'] as const) {
 test('669 未完整回传原值只作独立提示，不关闭或改写 '+verdict,async()=>{
  const f=await legacySceneFixture(filesF(),rosterAi()),base=fullAi(f)
  let original:ImportArtifact|undefined,count=0
  f.setAi(async r=>{
   if(r.phase!=='review')return base(r)
   const a=r.artifacts.find(a=>a.kind==='character'&&a.name==='沈砚'),u=r.units.find(x=>x.text.includes(line))
   if(!u||!a)return {conflicts:[]}
   if(r.instruction?.startsWith('[fact-review-v1]')){
    assert.ok(r.instruction.includes('"readOnly":true'));count++
    return {factReview:{verdict,evidence:[{unitId:u.id,quote:line}],reason:'核对持有的物品。'}}
   }
   if(original)return {conflicts:[]}
   original=structuredClone(a)
   const c=makeIssue(a,'text','沈砚',u.id,'另一意见')
   c.source.value=c.source.text=''
   return {conflicts:[c]}
  })
  try{
   const v=await toVerify(f),s=await f.journal(),c=s.conflicts[0]
   assert.equal(count,1)
   assert.equal(c.factOpinion?.verdict,verdict)
   assert.equal(c.status,'pending')
   assert.equal(c.evidence.length,1)
   assert.equal(s.decisions.length,0)
   assert.equal(s.artifacts.find(a=>a.id===original!.id)!.text,original!.text)
   assert.match(v.conflictDetail!.reason!,/核对持有的物品/)
   assert.equal(v.conflictDetail!.evidence.length,2)
   assert.equal(v.wizard!.checks!.every(c=>c.ok),false)
   assert.equal(v.wizard!.verify!.fixed.length,0)
   await f.act('wizard-verify-repair');await f.settle()
   assert.equal(count,1)
  }finally{await f.dispose()}
 })
}
