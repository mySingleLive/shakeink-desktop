import assert from "node:assert/strict"
import test from "node:test"
import { chapterContext } from "../../desktop/service/ai-flavor-context"
import { chapterGroups } from "../../desktop/service/ai-flavor-reading"
import { count, mergeReadings, rate, rewriteItems } from "../../src/lib/ai-flavor/core"

const f = (text:string) => ({field:"content",label:"正文",text})
const para = (start:string) => start + "小巷灯亮了。夜渐深。".repeat(22)
const story = [para("🍃他把折扇推回柜里。"),para("掌柜敲了一下算盘。"),para("他把折扇推回柜里。")].join("\r\n\r\n  ")
const read = (reviews:unknown[]) => chapterContext([f(story)])!.parse({reviews})
const detail = {title:"固定收拍",reason:"每次停顿后都有一个收拾物件的动作。",hint:"保留一次。"}
const keep = (id:number) => ({id,keep:"收扇呼应上文"})
const mark = (id:number, ...targets:number[]) => ({id,targets,...detail})

test("T1 三组起启用整段对照，不混合字段或把一两组短文切成新协议",()=>{
  const two = para("")+"\n"+para("")
  assert.equal(chapterGroups(two).length,2)
  assert.equal(chapterContext([f(two)]),null)
  assert.equal(chapterContext([f(story),{...f(two),field:"notes"}]),null)
  assert.equal(chapterGroups(story).length,3)
  assert.ok(chapterContext([f(story)]))
})

test("T1 自然段保留连续原文、引号和空白，长句、密集短行与表情不会拆坏或重号",()=>{
  for (const text of [story,"🍂风声很轻，门开了。\r\n\r\n  ".repeat(115),"夜。\n".repeat(2400),"🌧".repeat(2900),"石".repeat(7999)]) {
    const {prompt} = chapterContext([f(text)])!
    const groups = JSON.parse(prompt.split("\n").at(-1)!)[0].groups
    const ids = new Set<number>()
    for (const [i,g] of chapterGroups(text).entries()) {
      const units:[number|null,string][] = groups[i].units
      assert.equal(units.map(([,s])=>s).join(""),g.text)
      for(const [id,s] of units){
        assert.ok(s.isWellFormed())
        if(id==null)continue
        assert.equal(Math.floor(id/100),i+1)
        assert.ok(!ids.has(id))
        ids.add(id)
      }
    }
    if(text.includes("门开了"))assert.match(prompt,/🍂风声很轻，门开了。/)
  }
})

test("T2 不扩大到整组，不为参照片段重复计字，按原始偏移还原实际重复段落",()=>{
  const a = read([keep(3),{...mark(1,101),compare:201},keep(2)])
  assert.equal(a.issues.length,1)
  assert.equal(a.issues[0].quote,"🍃他把折扇推回柜里。")
  const scoped = [{...f(story),offset:11}]
  assert.equal(rate(scoped,mergeReadings(scoped,a.issues)).marked,count(a.issues[0].quote))
  const b = read([keep(1),mark(2,201),{...mark(3,301),compare:201}])
  assert.equal(b.issues.length,2)
  assert.equal(b.issues[1].start,story.lastIndexOf("他把折扇"))
  assert.ok(story.startsWith(b.issues[1].quote,b.issues[1].start))
})

test("T2 跨组只读参照必须另有实际内容，不能把参照当目标或伪造命中",()=>{
  for(const bad of [{compare:101},{compare:301},{compare:9999},{compare:102},{targets:[101,101]},{targets:[301]},{ref:101},{keep:"保留"}]){
    assert.throws(()=>read([{...mark(1,101),...bad},keep(2),keep(3)]))
  }
  const context=chapterContext([{...f(story),before:"前文",after:"后文"}])!
  assert.throws(()=>context.parse({reviews:[{...mark(1,101),compare:0},keep(2),keep(3)]}))
})
test("T2 跨组对照不把远处原文附带给改稿模型",()=>{
  const distant = "街口已经响过三遍梆子。"
  // The reference is outside the 300-character context of either selection.
  const text = [para("他把折扇推回柜里。"),para("掌柜敲了一下算盘。"),para("码头边的船已经走了。"),para(distant)].join("\n")
  const scoped = [{...f(text),offset:0}]
  for (const target of [mark(1,101),{id:1,pattern:[101,143],...detail}]) {
    const {issues} = chapterContext([f(text)])!.parse({reviews:[{...target,compare:401},keep(2),keep(3),keep(4)]})
    const items = rewriteItems(scoped,mergeReadings(scoped,issues))
    assert.equal(items.length,1)
    assert.ok(!JSON.stringify(items).includes(distant))
    assert.match(items[0].reason,/第 4 组/)
  }
})
test("T3 记录存疑组数，合法保留和全组存疑分开，拒绝把旧式空对象当检测完成",()=>{
  const unsure=(id:number)=>({id,uncertain:"截取的对白缺少上句"})
  for(const n of [0,1,3]){
    const result=read([1,2,3].map(i=>i<=n?unsure(i):keep(i)))
    assert.deepEqual(result,{issues:[],reading:{groups:3,uncertain:n}})
  }
  assert.throws(()=>read([1,2,3].map(id=>({id}))))
})

test("T2 局部目标与贯穿整组的两处证据分开，不能靠相邻两句、单处或参照扩大范围",()=>{
  const pattern = (pair:number[],extra={})=>read([{id:1,pattern:pair,...detail,...extra},keep(2),keep(3)])
  const whole = pattern([101,143],{compare:201})
  assert.equal(whole.issues.length,1)
  assert.equal(whole.issues[0].quote,chapterGroups(story)[0].text)
  assert.equal(whole.issues[0].start,0)
  assert.match(whole.issues[0].reason,/他把折扇/)
  assert.match(whole.issues[0].reason,/夜渐深/)
  assert.equal(read([mark(1,101,143),keep(2),keep(3)]).issues.length,2)
  for (const pair of [[101],[101,102],[102,142],[143,101],[101,201],[101,143,144]]) {
    assert.throws(()=>pattern(pair))
  }
  assert.throws(()=>pattern([101,143],{targets:[101]}))
})

test("T3 组内没有可选证据时不能把模型的保留计为已排除",()=>{
  const fields=[f("夜。\n".repeat(400))]
  const context=chapterContext(fields)!
  const n=chapterGroups(fields[0].text).length
  const o=context.parse({reviews:Array.from({length:n},(_,i)=>keep(i+1))})
  assert.deepEqual(o.reading,{groups:n,uncertain:n})
  assert.deepEqual(o.issues,[])
})
