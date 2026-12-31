import {test} from "node:test"
import assert from "node:assert/strict"
import {scopeFields, localFindings, mergeReadings, rate, level, zhuqueFindings, prepareChanges, changedText, rewriteItems, type Field} from "../../src/lib/ai-flavor/core"

const source="雨落在河面上。\n\n那不是风声，而是桨声。那不是一条船，而是三条。\n沈砚心中涌起一股难以言喻的恐惧。他把门闩推了两遍，第三遍手还在抖。\n这一刻，他终于明白了什么叫作真正的告别。"
const fields:Field[]=[{field:"body",label:"正文",text:source}]
const all=()=>scopeFields(fields,"all")
test("F02 本机能定位冗余解释、连续句式和点题，保留纠错对白",()=>{
 const hits=localFindings(all())
 assert.equal(hits.length,3)
 assert.equal(hits[1].quote,"心中涌起一股难以言喻的恐惧。")
 for(const h of hits)assert.equal(source.slice(h.start,h.end),h.quote)
 assert.equal(localFindings(scopeFields([{...fields[0], text:"“不是十七，是七十。你拿倒了。”"}],"all")).length,0)
 assert.deepEqual([0,19.9,20,49,50,79,80,100].map(level),["低","低","中","中","高","高","极高","极高"])
})
test("F02 选区使用全文偏移，空白不入分母，计入标点",()=>{
 const start=source.indexOf("沈砚")
 const scoped=scopeFields(fields,"selection",{start,end:source.length})
 const hits=localFindings(scoped)
 assert.equal(hits.length,2)
 assert.equal(hits[0].start,start+2)
 const totals=rate(scoped,hits)
 assert.equal(totals.total,Array.from(source.slice(start).replace(/\s/g,"")).length)
 assert.equal(totals.marked,Array.from(hits.map(h=>h.quote).join("")).length)
 assert.throws(()=>scopeFields(fields,"selection",{start:2,end:1}))
})
test("F03 精读去重、过滤模型幻觉与歧义引文",()=>{
 const note={field:"body",title:"旁白",reason:"重复",hint:"删除",quote:"心中涌起一股难以言喻的恐惧。"}
 const hits=mergeReadings(all(),[note,{...note,quote:"雨落在河面上。"}])
 assert.equal(hits.length,4)
 assert.equal(hits[2].reason,"重复")
 assert.throws(()=>mergeReadings(all(),[{...note,quote:"编造的原文"}]))
 assert.throws(()=>mergeReadings(all(),[{...note,quote:"那不是"}]))
})
test("F04 三类结果、emoji、选区，缺段或重复不得涂成人工",()=>{
 const s=scopeFields([{...fields[0],text:"前言🌊甲乙丙"}],"selection",{start:2,end:7})[0]
 const rows=zhuqueFindings(s,[{start:0,end:2,label:0,confidence:2},{start:2,end:3,label:2,confidence:67},{start:3,end:5,label:1,confidence:90}])
 assert.equal(rows.length,3)
 assert.equal(rate([s],rows).percent,75)
 assert.equal(rows[1].start,4)
 assert.throws(()=>zhuqueFindings(s,[{start:0,end:3,label:2,confidence:70}]))
 assert.throws(()=>zhuqueFindings(s,[{start:0,end:4,label:0,confidence:7},{start:3,end:5,label:1,confidence:91}]))
})
test("F06 只改勾选项，保留格式并拒绝过期、越界和结构冲突",()=>{
 const hits=localFindings(all())
 const items=rewriteItems(all(),[hits[1]])
 assert.equal(items.length,1)
 assert.equal(items[0].quote,hits[1].quote)
 const change=prepareChanges([hits[1]],[{id:hits[1].id,text:"背上一凉。"}])
 assert.equal(changedText(fields,change).body,source.replace(hits[1].quote,"背上一凉。"))
 assert.throws(()=>changedText([{...fields[0],text:"改"+source}],change))
 assert.throws(()=>prepareChanges([hits[1]],[]))
 assert.throws(()=>prepareChanges([hits[1]],[{id:"0",text:"乱写"}]))
 assert.throws(()=>prepareChanges([hits[1]],[{id:hits[1].id,text:"\n# 越界"}]))
 const quote="只有退潮时才能过河，限三人。"
 const h={...hits[0],quote}
 for(const text of ["涨潮时也能过河，限三人。","只有退潮时才能过河，限五人。"])assert.throws(()=>prepareChanges([h],[{id:h.id,text}]))
})
test("F07 同段多处合并，子集可独立采用，优化带上当前版本不带其他改稿",()=>{
 const hits=localFindings(all())
 const next=prepareChanges(hits.slice(1),hits.slice(1).map((h,i)=>({id:h.id,text:i?"他搁下笔。":"指节发白。"})))
 assert.equal(changedText(fields,next).body,source.replace(hits[1].quote,"指节发白。").replace(hits[2].quote,"他搁下笔。"))
 assert.equal(changedText(fields,next.slice(1)).body,source.replace(hits[2].quote,"他搁下笔。"))
 const req=rewriteItems(all(),[hits[1]],{current:next[0].text,instruction:"收紧"})
 assert.equal(req[0].current,"指节发白。")
 assert.ok(!JSON.stringify(req).includes("搁下笔"))
})
test("F06 明确删句可预览，拒绝纯空白、改链接和肯否颠倒",()=>{
 const h=localFindings(all())[1]
 const change=(quote:string,text:string)=>prepareChanges([{...h,quote}],[{id:h.id,text}])
 assert.equal(change(h.quote,"")[0].text,"")
 for (const [a,b] of [["他没有回家。","他回家了。"],["他不会回去。","他会回去。"],["他未走。","他走。"],["[甲](a)","甲](a)"],["甲"," "]]) assert.throws(()=>change(a,b))
})

test("F03 按输入字段和原文顺序合并，精读优先，重复引文仅在正确位置覆盖规则", () => {
  const quote = "众所周知，"
  const scoped = scopeFields([
    { field: "z", label: "人物", text: quote + "雨停了。" + quote + "他走了。" },
    { field: "a", label: "场景", text: "门外无人。" },
  ], "all")
  const note = { field: "z", quote, start: 9, title: "第二处", reason: "解释", hint: "删" }
  const a = { ...note, field: "a", quote: "门外无人。", start: 0, title: "末处" }
  const hits = mergeReadings(scoped, [a, note, note])
  assert.deepEqual(hits.map(h => h.title), ["惯用引导语", "第二处", "末处"])
  assert.throws(() => mergeReadings(scoped, [note, { ...note, quote: "周知", start: 11 }]))
  const extended = { ...hits[0], end: 8 }
  assert.equal(rate(scoped, [extended, ...hits]).marked, 8 + quote.length + a.quote.length)
})

test("F06 保留独立否定与条件，只允许改写保留事实的纠正句，避免误拦纯套话", () => {
  const h = localFindings(all())[1]
  const check = (quote: string, text: string) => prepareChanges([{ ...h, quote }], [{ id: h.id, text }])
  for (const [a, b] of [
    ["他不是凶手。", "他是凶手。"], ["他并非证人。", "他是证人。"], ["切勿回头。", "回头。"],
    ["只要天亮，就出门。", "天亮了，出门。"], ["一连推了三遍。", "一连推了两遍。"],
    ["他不是凶手，而是证人。", "他是凶手。"],
  ]) assert.throws(() => check(a, b))
  assert.doesNotThrow(() => check("这不是雨声，而是桨声。", "细听，是桨声。"))
  assert.doesNotThrow(() => check("不可否认的是，", ""))
  assert.doesNotThrow(() => check("不得不说的是，", ""))
})

test("F06 保护引用、代码、列表、分隔线及片段外的 Markdown 链接", () => {
  const h = localFindings(all())[1]
  for (const [quote, text] of [
    ["[雨][ref]", "[雨][other]"], ["[^note]", "[^new]"], ["`name`", "`renamed`"],
    [">旧闻", "旧闻"], ["---", "旧闻"], ["[雨](https://host/(a)x)", "[雨](https://host/(a)y)"],
    ["|甲|乙|\n|---|---|\n|甲|乙|", "|甲|乙|\n|---|---|\n|甲乙|"],
  ]) assert.throws(() => prepareChanges([{ ...h, quote }], [{ id: h.id, text }]))
  const text = "[查看资料](scene:ref)"
  const start = text.indexOf("ref")
  assert.throws(() => changedText([{ ...fields[0], text }], [{ ...h, quote: "ref", text: "other", start, end: start + 3 }]))
  assert.doesNotThrow(() => prepareChanges([{ ...h, quote: "**下雨**了。" }], [{ id: h.id, text: "**落雨**了。" }]))
})

test("F06 乱序多处按原始偏移一次拼接，拒绝相同对象重复、越界、陈旧及空白", () => {
  const text = "众所周知，雨停了。\n".repeat(2000)
  const input = [{ ...fields[0], text }]
  const scoped = scopeFields(input, "all")
  const hits = mergeReadings(scoped, [])
  assert.equal(hits.length, 2000)
  const changes = prepareChanges(hits, hits.map(h => ({ id: h.id, text: "" })).reverse())
  assert.equal(changedText(input, changes.reverse()).body, "雨停了。\n".repeat(2000))
  assert.throws(() => changedText(input, [changes[0], changes[0]]))
  assert.throws(() => rewriteItems([{ ...scoped[0], offset: 10 }], [hits[0]]))
})
