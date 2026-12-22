import assert from 'node:assert/strict'
import {test} from 'node:test'
import {characterDraft,characterSegments,characterSynthesisUnits,fitCharacterDrafts} from '../../desktop/core/novel-import-character-depth'
import {validateImportSemanticArtifact,type ImportArcStage} from '../../desktop/core/novel-import-semantics'
import type {ImportArtifact,ImportUnit} from '../../desktop/shared/novel-import'

const names=['合成甲']
const hits:ImportUnit[]=Array.from({length:60},(_,i)=>({
 id:'u'+i,fileId:'f',kind:'body',start:i*100,end:i*100+100,
 text:names[0].repeat(i%10===0||i%10===9?1:3).padEnd(100,'。'),
}))

test('687 P3: scarce segment slots retain first and last appearances, including the final quiet scene',()=>{
 const ordinary=characterSegments(hits,names,300,3)
 assert.deepEqual(ordinary.at(-1)!.map(u=>u.id),['u50','u51','u52'])
 const segments=characterSegments(hits,names,300,3,6,true)
 assert.equal(segments.length,6)
 for(const [i,units] of segments.entries())assert.deepEqual(units,[hits[i*10],hits[i*10+1],hits[i*10+9]])
 const tiny=characterSegments(hits,names,100,1,6,true)
 assert.equal(tiny[0][0].id,'u0')
 assert.deepEqual(tiny.at(-1),[hits[59]])
 assert.deepEqual(characterSegments(hits.slice(0,5),names,500,5,6,true),[])
 assert.deepEqual(characterSegments(hits.slice(0,5),names,200,2,6,true).flat(),hits.slice(0,5))
})

test('687 P3: merge reads one citation per segment before extras and retains both ends under pressure',()=>{
 const first=['u2','u13','u21','u31','u44','u55']
 // The controller puts the last segment second in each round.
 const cites=['u2','u55',...first.slice(1,-1),'u3','u15','u55']
 const pick=(n:number)=>characterSynthesisUnits(hits,cites,[],names,100*n,n,true).map(u=>u.id)
 assert.deepEqual(pick(6),first)
 assert.deepEqual(pick(2),['u2','u55'])
 assert.deepEqual(pick(10),['u0','u2','u3','u13','u15','u21','u31','u44','u55','u59'])
 assert.deepEqual(characterSynthesisUnits(hits,first,[],names,200,2).map(u=>u.id),first.slice(0,2))
})

const detail='🦊于是他失去了一切。'.repeat(125)+'终局'
function actor(segment:number):ImportArtifact{
 const stages=Array.from({length:16},(_,j)=>({
  id:'stage-'+segment+'-'+j,name:'阶段'+j,chapterIndex:segment*16+j,description:'起因'+detail,
  changes:[{dimension:'信念',before:'犹疑'.repeat(150),after:'笃定'.repeat(150)}],
 }))
 return {schema:2,id:'a',kind:'character',name:names[0],text:'早年'+detail,origin:'inferred',evidence:[],sourceUnitIds:[],facts:{
  roleType:'PROTAGONIST',arcStages:JSON.stringify(stages),growthArc:'启程'+detail.repeat(3),
  personality:'内心'+detail,motivations:JSON.stringify([{items:[{text:'守护'+segment,importance:5}]}]),
  beliefs:JSON.stringify({values:'不违誓言'}),fears:'无法兑现承诺',desires:'归家',
  backstory:detail.repeat(3),appearance:detail,clothing:detail,abilities:detail,
  relationships:JSON.stringify([{target:'合成乙',description:detail.slice(0,450),characterId:'c-'+'1'.repeat(16)}]),
 }}
}

test('687 P3: compact merge drafts retain psychological evidence and stage endpoints without corrupting IDs or Unicode',()=>{
 const original=Array.from({length:6},(_,i)=>actor(i)),snapshot=structuredClone(original)
 const drafts=original.map((a,i)=>characterDraft(i,a,true))
 const before=structuredClone(drafts)
 for(const limit of [100000,8192,4096]){
  const fitted=fitCharacterDrafts(drafts,limit,true)
  assert.ok(JSON.stringify(fitted).length<=limit)
  assert.equal(fitted.length,6)
  for(const [i,d] of fitted.entries()){
   assert.equal(d.segment,i)
   assert.ok(d.text.isWellFormed()&&d.text.length<=2000)
   for(const v of Object.values(d.facts))assert.ok(v.isWellFormed()&&v.length<=4000)
   validateImportSemanticArtifact({...original[i],facts:{roleType:'PROTAGONIST',...d.facts}})
   assert.ok(d.facts.personality?.includes('内心'))
   assert.ok(d.facts.growthArc?.endsWith('终局'))
   assert.equal(JSON.parse(d.facts.motivations)[0].items[0].text,'守护'+i)
   assert.equal(JSON.parse(d.facts.beliefs).values,'不违誓言')
   const arc:ImportArcStage[]=JSON.parse(d.facts.arcStages)
   assert.equal(arc[0].id,'stage-'+i+'-0')
   assert.equal(arc.at(-1)!.id,'stage-'+i+'-15')
   assert.ok(arc.at(-1)!.description.endsWith('终局'))
   for(const [j,s] of arc.entries()){
    assert.ok(s.description.isWellFormed())
    assert.ok(!j||s.chapterIndex!>arc[j-1].chapterIndex!)
   }
  }
 }
 assert.deepEqual(drafts,before)
 assert.deepEqual(original,snapshot)
 const standard=characterDraft(0,original[0])
 assert.notEqual(JSON.parse(standard.facts.arcStages).at(-1).id,'stage-0-15')
 assert.deepEqual(fitCharacterDrafts([standard],50000),[standard])
})

test('687 P3: complex psychology, change-only stages and long relationship references survive a constrained merge',()=>{
 const a=actor(0)
 const characterId='c-'+'a'.repeat(40)
 const changes=[{dimension:'顾虑',before:'前因'.repeat(200),after:'新选择'.repeat(140)}]
 const repeated='最初'+'🦊'.repeat(300)+'最终'
 Object.assign(a.facts,{
  arcStages:JSON.stringify(Array.from({length:50},(_,i)=>({id:'s'+i,name:'阶段'+i,chapterIndex:i,changes}))),
  beliefs:JSON.stringify({values:repeated,worldview:repeated,outlook:repeated,other:repeated}),
  motivations:JSON.stringify([{items:Array.from({length:8},(_,i)=>({text:'目标'+i+'甲'.repeat(100),importance:i===7?5:1}))}]),
  relationships:JSON.stringify([{target:'合成乙',description:'同伴'.repeat(120),characterId}]),
 })
 const drafts=Array.from({length:6},(_,i)=>characterDraft(i,a,true))
 for(const limit of [250,1000,4096,8192]){
  const fitted=fitCharacterDrafts(drafts,limit,true)
  assert.ok(JSON.stringify(fitted).length<=limit)
  for(const {text,facts} of fitted){
   assert.ok(text.length>0&&text.isWellFormed())
   if(limit<8192)continue
   assert.equal(JSON.parse(facts.relationships)[0].characterId,characterId)
   assert.ok(JSON.parse(facts.motivations)[0].items.some((item:{importance:number})=>item.importance===5))
   assert.ok(JSON.parse(facts.beliefs).values.endsWith('最终'))
   const arc:ImportArcStage[]=JSON.parse(facts.arcStages)
   assert.equal(arc[0].id,'s0')
   assert.equal(arc.at(-1)!.id,'s49')
   assert.ok(arc.at(-1)!.changes[0].after.includes('新选择'))
  }
 }
})

test('687 long growth notes use the full fact allowance only for the lead',()=>{
 for(const n of [2114,4000,4001,5000]){
  const a=actor(1),raw='初'.padEnd(1999,'甲')+'🛶'+'乙'.repeat(n-2003)+'终章'
  a.facts.growthArc=raw
  const fact=characterDraft(1,a,true).facts.growthArc
  if(n<=4000)assert.equal(fact,raw)
  else assert.ok(fact.length<=4000&&fact.isWellFormed()&&fact.startsWith('初')&&fact.includes('…')&&fact.endsWith('终章'))
  assert.ok(characterDraft(1,a).facts.growthArc.length<=2000)
 }
})
