import assert from "node:assert/strict"
import test from "node:test"
import { chapterGroups } from "../../desktop/service/ai-flavor-reading"
import { chapterContext } from "../../desktop/service/ai-flavor-context"
import { measureProse, classifyProse, proseFocus, profileBasis } from "../../desktop/service/ai-flavor-profile"
import { count, mergeReadings, rate } from "../../src/lib/ai-flavor/core"

test("C1 七维按码点计量，复合连接词不重复计算，也不跨边界拼接",()=>{
  const {values,eligible} = measureProse("𠀀了把上，的但是。因\n为？")
  const lengths=[4,3,1,1]
  const mean=9/4
  const cv=Math.sqrt(lengths.reduce((s,n)=>s+(n-mean)**2,0)/4)/mean
  assert.equal(eligible,false)
  assert.equal(values.length,7)
  for (const [i,expected] of [cv,3,100/9,100/9,100/9,100/9,100/9].entries()) {
    assert.ok(Math.abs(values[i]-expected)<1e-9)
  }
  assert.deepEqual(measureProse("?!").values,Array(7).fill(0))
  assert.equal(measureProse("然而，但是，不过。").values[6],300/6)
  assert.equal(profileBasis.length,7)
})

test("C1 等权合议，两侧等号、三与四维、极值截断、反向指标和无效尺度",()=>{
  const basis=Array.from({length:7},()=>[1,-1,1] as const)
  for(const s of [-1,1]){
    const decide=(v:number[])=>classifyProse(v.map(x=>s*x),basis)
    const direction=s===1?"复现":"语境"
    assert.equal(decide([1,0.25,0.25,0.25,0,0,0]),direction)
    assert.equal(decide([1,0.25,0.25,0.249,0,0,0]),"平衡")
    assert.equal(decide([1,1,1,0,0,0,0]),"平衡")
    assert.equal(decide([99,0.25,0.25,0.25,-1,-1,-1]),"平衡")
    assert.equal(classifyProse([s,s,s,-s,0,0,0],[...basis.slice(0,3),[-1,1,1],...basis.slice(4)]),direction)
  }
  assert.equal(classifyProse(Array(7).fill(1),[...basis.slice(0,3),[1,1,1],[1,-1,0],[0,0,0],[1,1,1]]),"平衡")
})

test("C2 汉字数、占比、多样性、分句、句数不足皆中性",()=>{
  const make=(han=200,unique=32,runs=20,sentences=5)=>{
    const chars=Array.from({length:han},(_,i)=>String.fromCodePoint(0x4e00+i%unique))
    return Array.from({length:runs},(_,i)=>chars.splice(0,Math.ceil(chars.length/(runs-i))).join("")+(i<sentences-1?"。":"，")).join("")
  }
  const valid=make()
  assert.equal(measureProse(valid+"x".repeat(199)).eligible,true)
  for(const text of [make(199),make(200,31),make(200,32,19),make(200,32,20,4),valid+"x".repeat(200),"空。".repeat(500),"空", "No signal. ".repeat(160)]){
    assert.equal(measureProse(text).eligible,false)
    assert.equal(proseFocus(text),"平衡")
  }
})

const voice = "倘若有人问起那天黄昏究竟为什么折回村口等一趟早已停运的班车，我大概也讲不清。然而，雨呀，风呀，消息呢？虽然表兄曾经写信，但谁敢说他当时就知道实情呢？"
const pattern = "她把杯放下了。窗外亮着灯。桌上搁着笔。他把纸折好了。门边落着灰。她把书递给他。河里泛着光。他把船拴上了。墙上挂着伞。鞋底沾着泥。"
const sample = "屋檐的水滴在盆里，猫跳上窗台。"
const field=(text:string)=>({field:"content",label:"正文",text})
type Group={id:number;refs:number[];focus:string;units:[number|null,string][]}
const groups=(prompt:string):Group[]=>JSON.parse(prompt.split("\n").at(-1)!)[0].groups

test("C2 中性名词替换、空行、读前读后区域不改变核查方向",()=>{
  const text=(voice+"\n").repeat(20)
  const changed=text.replaceAll("村口","城南").replaceAll("\n","\r\n\r\n")
  assert.deepEqual(measureProse(changed),measureProse(text))
  const plain=chapterContext([field(text)])!
  const extra=chapterContext([{...field(text),before:pattern.repeat(8),after:pattern.repeat(8)}])!
  assert.deepEqual(groups(plain.prompt),groups(extra.prompt))
})

test("C3 同一段可按语境或复现核查，模型可以推翻两档，混合文不扩标",()=>{
  const block=(s:string)=>[(s+"\n").repeat(10),sample,(s+"\n").repeat(10)].join("\n")
  const text=block(voice)+"\n"+block(pattern)
  const ctx=chapterContext([field(text)])!
  const input=groups(ctx.prompt)
  const peers=input.flatMap(g=>g.units.filter(([,s])=>s.trim()===sample).map(([ref])=>[ref,g.focus]))
  assert.deepEqual(peers.map(p=>p[1]),["语境","复现"])
  const reviews=input.map(g=>({id:g.id,decisions:g.refs.map(ref=>
    [ref,ref===peers[0][0]?"节拍":"保留","局部动作与前文对照"])}))
  const {issues}=ctx.parse({reviews})
  assert.deepEqual(issues.map(i=>[i.start,i.quote]),[[text.indexOf(sample),sample]])
  const scoped=[{...field(text),offset:0}]
  assert.equal(rate(scoped,mergeReadings(scoped,issues)).marked,count(sample))
})

test("C2 窗口按原文切片，首尾不回补，长句跨组不引入新句界",()=>{
  for (const sep of ["","\r\n"]) {
    const text = [voice.repeat(12),pattern.repeat(12),voice.repeat(12)].join(sep)
    const ranges = chapterGroups(text)
    const input = groups(chapterContext([field(text)])!.prompt)
    assert.ok(ranges.length>5)
    assert.equal(input.length,ranges.length)
    for (const [i,g] of input.entries()) {
      const start = ranges[Math.max(0,i-2)].start
      const end = ranges[Math.min(i+2,ranges.length-1)]
      assert.equal(g.focus,proseFocus(text.slice(start,end.start+end.text.length)))
    }
  }
})

test("C4 语境优先核实额外证据，完整与密集两种提示都防止强制搭配",()=>{
  for(const text of [(voice+"\n").repeat(16),"窗外的灯还亮着。\n".repeat(270)]){
    const {prompt}=chapterContext([field(text)])!
    assert.doesNotMatch(prompt,/请从每段发掘最有力|保留必须指出|单段内部已形成完整套路即可命中/)
    assert.match(prompt,/必要因果/)
    assert.match(prompt,/可替换/)
    assert.doesNotMatch(prompt,/概率值|%|朱雀|ContentAny/)
  }
})

test("C4 不为单一方向的批次引入相反的核查标准，混合稿才并列指导",()=>{
  const rules=(body:string)=>chapterContext([field(body)])!.prompt.split("\n").slice(0,-1).join("\n")
  const varied=(voice+"\n").repeat(16)
  const regular=(pattern+"\n").repeat(16)
  assert.ok(groups(chapterContext([field(varied)])!.prompt).every(g=>g.focus==="语境"))
  assert.ok(groups(chapterContext([field(regular)])!.prompt).every(g=>g.focus==="复现"))
  assert.doesNotMatch(rules(varied),/复现：|checkLinks/)
  assert.doesNotMatch(rules(regular),/语境：|能用这些解释就保留/)
  assert.match(rules(regular),/checkLinks/)
  assert.match(rules(varied+regular),/语境：/)
  assert.match(rules(varied+regular),/复现：/)
})

test("C4 跨批只读邻文不改变提示，平衡单档和三档混合各用自己的标准",()=>{
  const neutral="晚饭后他沿着街道回家。\n".repeat(120)
  const regular=(pattern+"\n").repeat(16)
  const varied=(voice+"\n").repeat(16)
  const directions=(text:string,before:string,after:string)=>{
    const {prompt}=chapterContext([{...field(text),before,after}])!
    const instructions=prompt.split("\n").slice(0,-1).join("\n")
    return ["语境","平衡","复现"].filter(name=>instructions.includes(name+"："))
  }
  assert.deepEqual(directions(neutral,varied,regular),["平衡"])
  assert.deepEqual(directions(regular,neutral,varied),["复现"])
  assert.deepEqual(directions(varied,regular,neutral),["语境"])
  assert.deepEqual(directions(varied+neutral+regular,"",""),["语境","平衡","复现"])
})

test("C4 混合稿的语境组只发编号和原文，平衡组忽略清单，密集组禁用清单",()=>{
  const neutral="晚饭后他沿着街道回家。\n".repeat(120)
  const mixed=(voice+"\n").repeat(16)+neutral+(pattern+"\n").repeat(16)
  const {prompt}=chapterContext([field(mixed)])!
  assert.match(prompt,/平衡：忽略单元方向和清单/)
  const input=groups(prompt)
  const low=input.filter(g=>g.focus==="语境")
  assert.ok(low.length)
  for (const g of low) {
    assert.ok(!("checkLinks" in g) && !("checkUnity" in g))
    assert.ok(g.units.every(unit=>unit.length===2))
  }
  const dense=chapterContext([field((pattern.replaceAll("。","。\n")).repeat(36))])!
  assert.ok(groups(dense.prompt).some(g=>g.focus==="复现"))
  assert.match(dense.prompt,/signals/)
  assert.doesNotMatch(dense.prompt,/checkLinks|checkUnity/)
})
