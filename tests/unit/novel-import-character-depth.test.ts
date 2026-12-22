import assert from 'node:assert/strict'
import {test} from 'node:test'
import {isMajorCharacter,characterMajorHits,characterSegments,importBigFiveComplete,characterDraft,fitCharacterDrafts,characterSynthesisUnits,clipCodePoints} from '../../desktop/core/novel-import-character-depth'
import type {ImportArtifact,ImportUnit} from '../../desktop/shared/novel-import'

const unit=(i:number,text:string,len=text.length):ImportUnit=>({id:'u'+i,fileId:'f',start:i*10000,end:i*10000+len,text,kind:'body'})
const filler=(name:string,n:number)=>(name+'。').padEnd(n,'合')

test('CD-U01–U05: major thresholds',()=>{
 assert.equal(isMajorCharacter('PROTAGONIST',0,1000),true)
 assert.equal(isMajorCharacter('SUPPORTING',79,1000),false);assert.equal(isMajorCharacter('SUPPORTING',80,1000),true)
 assert.equal(isMajorCharacter('ANTAGONIST',39,1000),false);assert.equal(isMajorCharacter('ANTAGONIST',40,1000),true)
 assert.equal(isMajorCharacter('SUPPORTING',7,50),false);assert.equal(isMajorCharacter('SUPPORTING',8,50),true)
 assert.equal(isMajorCharacter('ANTAGONIST',7,50),false);assert.equal(isMajorCharacter('ANTAGONIST',8,50),true)
 assert.equal(isMajorCharacter(undefined,1000,1000),false)
})

test('CD-U06: major hits ignore single-character names and count cited units once',()=>{
 const units=[unit(0,'甲走了'),unit(1,'甲乙来了'),unit(2,'无关'),unit(3,'甲乙甲乙')]
 assert.equal(characterMajorHits(units,['甲乙','甲'],new Set()),2)
 assert.equal(characterMajorHits(units,['甲乙','甲'],new Set(['u2','u1'])),3)
})

test('CD-U07: hits within one request need no segments',()=>{
 assert.deepEqual(characterSegments([unit(0,filler('甲乙',100)),unit(1,filler('甲乙',100))],['甲乙'],250,300),[])
})

const checkSegments=(segments:ImportUnit[][],hits:ImportUnit[],budget:number,maxUnits:number,k:number)=>{
 assert.equal(segments.length,k)
 let last=-1
 for(const s of segments){
  assert.ok(s.length>0);assert.ok(s.reduce((n,u)=>n+u.text.length,0)<=budget);assert.ok(s.length<=maxUnits)
  for(let i=1;i<s.length;i++)assert.ok(s[i-1].start<s[i].start)
  assert.ok(s[0].start>last,'segments do not overlap and keep time order');last=s.at(-1)!.start
 }
 const ids=new Set(hits.map(u=>u.id));for(const s of segments)for(const u of s)assert.ok(ids.has(u.id))
}

test('CD-U08: hits packed within six segments are all read, in order',()=>{
 const hits=Array.from({length:10},(_,i)=>unit(i,filler('甲乙',100))),segments=characterSegments(hits,['甲乙'],250,300)
 checkSegments(segments,hits,250,300,5)
 assert.deepEqual(segments.flat().map(u=>u.id),hits.map(u=>u.id))
})

test('CD-U09: at most six segments, each keeps its first unit then the densest',()=>{
 const hits=Array.from({length:100},(_,i)=>unit(i,i%3===0?filler('甲乙甲乙甲乙',100):filler('甲乙',100))),segments=characterSegments(hits,['甲乙'],1000,300)
 checkSegments(segments,hits,1000,300,6)
 // Rebuild the same contiguous groups by character share and check each segment's choice.
 const groups:ImportUnit[][]=[];let cur:ImportUnit[]=[],acc=0;const total=10000
 for(const [i,u] of hits.entries()){cur.push(u);acc+=u.text.length;const left=hits.length-i-1,groupsLeft=6-groups.length-1;if(groupsLeft>0&&(acc>=total*(groups.length+1)/6||left===groupsLeft)){groups.push(cur);cur=[]}}
 groups.push(cur)
 for(const [g,s] of segments.entries()){
  assert.equal(s[0].id,groups[g][0].id)
  const dense=groups[g].slice(1).filter(u=>u.text.startsWith('甲乙甲乙')),chosen=new Set(s.map(u=>u.id))
  assert.ok(dense.slice(0,8).every(u=>chosen.has(u.id)),'dense units are chosen before sparse ones')
 }
})

test('CD-U10: too many units also segments, at least two',()=>{
 const hits=Array.from({length:12},(_,i)=>unit(i,'甲乙')),segments=characterSegments(hits,['甲乙'],100000,10)
 checkSegments(segments,hits,100000,10,2)
})

test('CD-U11/U12: big five completeness',()=>{
 assert.equal(importBigFiveComplete('{"openness":0,"conscientiousness":100,"extraversion":50,"agreeableness":1,"neuroticism":99}'),true)
 const full={openness:60,conscientiousness:60,extraversion:60,agreeableness:60,neuroticism:60}
 for(const bad of [undefined,'','null','[]','{}',JSON.stringify({...full,neuroticism:undefined}),JSON.stringify({...full,openness:101}),JSON.stringify({...full,openness:-1}),JSON.stringify({...full,openness:50.5}),JSON.stringify({...full,openness:'50'}),JSON.stringify({...full,extra:1}),'{bad'])assert.equal(importBigFiveComplete(bad),false,String(bad))
})

const actor=(facts:Record<string,string>,text='简介'):ImportArtifact=>({id:'c-a',kind:'character',name:'合成人物甲',text,origin:'inferred',facts,sourceUnitIds:[],evidence:[]})

test('CD-U13/U14: draft drops metadata and clips by code point',()=>{
 const long='😀a'.repeat(1250),d=characterDraft(1,actor({roleType:'SUPPORTING',reliability:'客观事实',attribution:'x',temporalScope:'y',personality:long,abilities:'能力'},long))
 assert.equal(d.segment,1);for(const k of ['roleType','reliability','attribution','temporalScope'])assert.ok(!(k in d.facts),k)
 assert.equal(d.facts.abilities,'能力')
 for(const v of [d.text,d.facts.personality]){assert.ok(v.length<=2000);assert.ok(v.isWellFormed());assert.ok(v.length>=1998)}
 assert.equal(clipCodePoints('😀😀',3),'😀')
})

test('CD-U15: oversized arrays drop items from the tail and stay valid JSON',()=>{
 const rel=Array.from({length:60},(_,i)=>({target:'人物'+i,relation:i%2?'徒弟':'师父',description:'关系'.repeat(60)})),d=characterDraft(0,actor({relationships:JSON.stringify(rel)}))
 const out=JSON.parse(d.facts.relationships);assert.ok(d.facts.relationships.length<=4000);assert.ok(out.length>=1&&out.length<60);assert.equal(out[0].target,'人物0')
 assert.deepEqual(out.map((r:typeof rel[number])=>r.relation),rel.slice(0,out.length).map(r=>r.relation))
})

test('CD-U15b: one huge arc stage is shortened inside, not dropped',()=>{
 const stage={id:'a1',name:'阶段',chapterIndex:3,description:'述'.repeat(2000),changes:Array.from({length:12},()=>({dimension:'维度',before:'前'.repeat(500),after:'后'.repeat(500)}))},d=characterDraft(0,actor({arcStages:JSON.stringify([stage])}))
 const out=JSON.parse(d.facts.arcStages);assert.equal(out.length,1);assert.equal(out[0].id,'a1');assert.equal(out[0].chapterIndex,3);assert.ok(d.facts.arcStages.length<=4000)
})

test('CD-U15c/U16: fitted drafts stay within the limit and are well formed',()=>{
 let seed=7;const rnd=()=>(seed=(seed*1103515245+12345)%2147483648)/2147483648
 for(let n=0;n<200;n++){
  const big=(c:number)=>Array.from({length:c},()=>rnd()<0.3?'😀':'字').join('')
  const drafts=Array.from({length:1+Math.floor(rnd()*6)},(_,i)=>characterDraft(i,actor({personality:big(3000),backstory:big(6000),relationships:JSON.stringify(Array.from({length:Math.floor(rnd()*80)},(_,j)=>({target:'人'+j,description:big(400)}))),arcStages:JSON.stringify(Array.from({length:Math.floor(rnd()*50)},(_,j)=>({id:'s'+j,name:'阶段'+j,chapterIndex:j,description:big(1500)})))},big(3000))))
  const max=5000+Math.floor(rnd()*40000),fit=fitCharacterDrafts(drafts,max)
  assert.ok(JSON.stringify(fit).length<=max,`run ${n}`);assert.equal(fit.length,drafts.length)
  for(const d of fit){assert.ok(d.text.length<=2000&&d.text.isWellFormed());for(const [k,v] of Object.entries(d.facts)){assert.ok(v.length<=4000&&v.isWellFormed(),k);if(['relationships','arcStages'].includes(k))assert.ok(Array.isArray(JSON.parse(v)))}}
 }
})

test('CD-U17/U18: synthesis units put cited and source units first',()=>{
 const hits=Array.from({length:20},(_,i)=>unit(i,filler(i%2?'甲乙甲乙':'甲乙',100))),source=[unit(50,filler('资料',100)),unit(51,filler('资料',100))]
 const out=characterSynthesisUnits(hits,['u3','u7','u3','u11'],source,['甲乙'],800,300),ids=out.map(u=>u.id)
 for(const id of ['u3','u7','u11','u50','u51'])assert.ok(ids.includes(id),id)
 assert.equal(new Set(ids).size,ids.length);assert.ok(out.reduce((n,u)=>n+u.text.length,0)<=800);for(let i=1;i<out.length;i++)assert.ok(out[i-1].start<out[i].start)
 assert.ok(out.filter(u=>!['u3','u7','u11','u50','u51'].includes(u.id)).every(u=>Number(u.id.slice(1))%2===1),'fill prefers the densest units')
 const small=characterSynthesisUnits(hits,['u3','u7','u11'],[],['甲乙'],250,300);assert.deepEqual(small.map(u=>u.id),['u3','u7'])
})
