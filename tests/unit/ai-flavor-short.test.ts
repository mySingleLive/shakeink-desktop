import assert from "node:assert/strict"
import test from "node:test"
import { chapterContext } from "../../desktop/service/ai-flavor-context"
import { chapterGroups } from "../../desktop/service/ai-flavor-reading"
import { measureProse, pairDiversity, shortFocus } from "../../desktop/service/ai-flavor-profile"
import { count, mergeReadings, rate } from "../../src/lib/ai-flavor/core"

const chars = Array.from({length:400},(_,i)=>String.fromCodePoint(0x20000+i)).join("")
const line = "🍃船刚离开码头，雨就停了。我以为天要放晴，然而云还压在远山上。屋后有棵树，外婆说那树的年纪比她大。"
const repeated = "  "+(line+"\r\n\r\n  ").repeat(8)
const varied = chars.match(/.{10}/gu)!.join("。")
const field = (text:string)=>({field:"content",label:"正文",text})
type Group={id:number;refs:number[];units:[number|null,string][]}
const groups = (prompt:string):Group[]=>JSON.parse(prompt.split("\n").at(-1)!)[0].groups

test("S1 双字滑窗按码点且不跨标点、行界和外文，分组不产生字界",()=>{
  const pairs = (n:number)=>Array.from(chars).slice(0,n+1).join("")
  for(const sep of ["\r\n","。","2","a"," "]){
    assert.equal(pairDiversity(pairs(127)+sep+"甲"),null)
  }
  assert.equal(pairDiversity(pairs(128)),1)
  assert.equal(pairDiversity(pairs(127)+"。甲甲甲"),(1+127/128)/2)
  for(const text of [repeated, varied, chars, line.repeat(12)]){
    const all = Array.from(text.matchAll(/(?=(\p{Script=Han}{2}))/gu),m=>m[1])
    const windows = all.slice(127).map((_,i)=>new Set(all.slice(i,i+128)).size)
    assert.equal(pairDiversity(text),windows.reduce((a,b)=>a+b,0)/windows.length/128)
  }
  const cut = chapterGroups(chars)[1].start
  const around = chars.slice(cut-128,cut+130)
  assert.equal(pairDiversity(around),1)
  assert.equal(pairDiversity(around.slice(0,128)+"\n"+around.slice(128)),null)
})

test("S2 两项提示等权，界限取到，待测值不预先舍入",()=>{
  const result = (v:number)=>(["语境","平衡","复现"] as const).map(f=>shortFocus(f,v))
  assert.deepEqual(result(0.937719),["语境","语境","平衡"])
  assert.deepEqual(result(0.961201),["平衡","复现","复现"])
  for (const n of [0.9377191,0.95,0.9612009]) assert.deepEqual(result(n),["语境","平衡","复现"])
})

test("S3 两三组可定位中文短稿逐项核查，完整保存非编号单元，不受只读邻文影响",()=>{
  for (const text of [repeated, varied,"呀。\n"+line.repeat(12)]){
    const ranges=chapterGroups(text)
    assert.ok([2,3].includes(ranges.length))
    const {prompt}=chapterContext([field(text)])!
    const extra=chapterContext([{...field(text),before:chars,after:repeated}])!
    assert.deepEqual(groups(prompt),groups(extra.prompt))
    assert.deepEqual(prompt.split("\n").slice(0,-1),extra.prompt.split("\n").slice(0,-1))
    assert.match(prompt,/短稿/)
    assert.doesNotMatch(prompt,/checkLinks|checkUnity|保留必须|找出每段|只有单纯指代|0\.961201|0\.937719|%|朱雀/)
    assert.match(prompt,/decisions/)
    for(const [i,g] of groups(prompt).entries()){
      assert.ok(g.refs.length>0 && g.refs.length<=80)
      assert.ok(g.units.every(u=>u.length===2))
      assert.equal(g.units.map(([,s])=>s).join(""),ranges[i].text)
    }
    if(text.startsWith("呀"))assert.equal(groups(prompt)[0].units[0][0],null)
  }
})

test("S3 一组或两组不适用时留给旧协议，三组回退和四组以上保留原核查",()=>{
  const noPairs=Array.from(chars).slice(0,210).join("。")
  const emptyGroup=line.repeat(5)+"\n"+"！".repeat(200)
  for (const text of [noPairs,emptyGroup]){
    assert.ok(measureProse(text).eligible)
    assert.equal(chapterGroups(text).length,2)
    assert.equal(chapterContext([field(text)]),null)
  }
  assert.equal(chapterContext([field(line.repeat(5))]),null)
  assert.equal(chapterContext([field(repeated),{...field(varied),field:"name"}]),null)
  for (const [size,text] of [[3,"门前有灯。".repeat(130)],[4,line.repeat(20)]] as const){
    assert.equal(chapterGroups(text).length,size)
    assert.doesNotMatch(chapterContext([field(text)])!.prompt,/短稿/)
  }
})

test("S4 保留、命中均可反驳提示，原文偏移和存疑准确，拒绝漏项、越界和扩标",()=>{
  for (const [text,focus] of [[repeated,"语境"],[varied,"复现"]] as const){
    const ctx=chapterContext([field(text)])!
    const input=groups(ctx.prompt)
    assert.match(ctx.prompt,new RegExp("短稿.*"+focus))
    const decide=(mark:(r:number)=>boolean)=>input.map(g=>({
      id:g.id,decisions:g.refs.map(r=>[r,mark(r)?"节拍":"保留","本处与前后动作比较"]),
    }))
    const all=decide(()=>true)
    const none=decide(()=>false)
    assert.equal(ctx.parse({reviews:none}).issues.length,0)
    assert.equal(ctx.parse({reviews:all}).issues.length,input.flatMap(g=>g.refs).length)
    const mixed=ctx.parse({reviews:decide(r=>r===201)})
    const quote=input[1].units[0][1].trim()
    assert.deepEqual(mixed.issues.map(i=>[i.start,i.quote]),[[chapterGroups(text)[1].start,quote]])
    const scoped=[{...field(text),offset:0}]
    assert.equal(rate(scoped,mergeReadings(scoped,mixed.issues)).marked,count(quote))
    assert.equal(ctx.parse({reviews:[{id:1,uncertain:"缺上句"},none[1]]}).reading.uncertain,1)
    for (const decisions of [all[0].decisions.slice(1),all[0].decisions.toReversed(),all[1].decisions]){
      assert.throws(()=>ctx.parse({reviews:[{id:1,decisions},none[1]]}))
    }
    const group={id:1,pattern:[101,104],title:"对照",reason:"两处动作",hint:"可略"}
    assert.throws(()=>ctx.parse({reviews:[group,none[1]]}))
  }
})

test("S8 语境核查独立审查反证，其他两档保留跨段编排提示",()=>{
  const mixed=[Array.from(varied).slice(0,231).join(""),line.repeat(2)].join("\n")
  const context=chapterContext([field(repeated)])!.prompt
  assert.match(context,/短稿语境/)
  assert.match(context,/独立.*结构/)
  assert.match(context,/额外/)
  assert.doesNotMatch(context,/在场感|观察接推断|行为立即兑现|检查哪些单元/)
  assert.match(chapterContext([field(varied)])!.prompt,/短稿复现/)
  assert.match(chapterContext([field(mixed)])!.prompt,/短稿平衡/)
})
