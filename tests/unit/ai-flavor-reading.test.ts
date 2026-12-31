import test from "node:test"
import assert from "node:assert/strict"
import { chapterGroups, chapterReadPrompt, parseChapterRead } from "../../desktop/service/ai-flavor-reading"
import { count, mergeReadings, rate, scopeFields } from "../../src/lib/ai-flavor/core"

test("D1 组间只略过空白，长句、缩进、表情和 CRLF 原样还原，编号不跨字段", () => {
  for (const text of ["好".repeat(8000), "🚴".repeat(3400), "\r\n\t" + "石阶。\r\n  👀\n".repeat(600), "风   ".repeat(1200)]) {
    const groups = chapterGroups(text)
    assert.equal(groups.map(g => g.text).join("").replace(/\s/gu, ""), text.replace(/\s/gu, ""))
    let end = 0
    for (const g of groups) {
      assert.equal(text.slice(end, g.start).trim(), "")
      assert.ok(text.startsWith(g.text, g.start))
      assert.ok(g.text.isWellFormed())
      assert.ok(count(g.text) <= 320 && count(g.text) >= 128)
      end = g.start + g.text.length
    }
  }
  const fields = ["first","second"].map(field => ({field, label: "正文", text: "🍀  " + "去街上。".repeat(52) + "小店没人。"}))
  const target = {id: 2, evidence: ["小店没人。"], title:"收尾", reason:"收尾多余",hint:"删除"}
  const notes = parseChapterRead(fields, {reviews:[target,{id:1}]})
  assert.equal(notes[0].field, "second")
  assert.equal(notes[0].start, fields[1].text.indexOf("小店没人。"))
  assert.throws(() => parseChapterRead([{...fields[0],text:fields[0].text.replace("小店没人。","关门。")},fields[1]],
    {reviews:[{...target,id:1},{id:2}]}))
})

test("D1/D3 选区位置只加一次，未命中的组保留本机线索，不将无问题部分标成疑似", () => {
  const prefix = "🌙选区前", text = "人行道上刮风。".repeat(26) + "值得一提的是，月亮出来了。"
  const scoped = scopeFields([{field:"content",label:"正文",text:prefix + text + "结尾"}],"selection",
    {start: prefix.length,end: prefix.length + text.length})
  const findings = mergeReadings(scoped,parseChapterRead(scoped,{reviews:[{id:1}]}))
  assert.equal(findings.length,1)
  assert.equal(findings[0].start,prefix.length + text.indexOf("值得"))
  assert.equal(rate(scoped,findings).marked,count("值得一提的是，"))
})

test("D2 分句的标点可以在引文内，重复的后引允许后面出现的有序匹配", () => {
  const text = "踩在石阶上。小狗摇尾巴。屋檐下来客人。" + "雨".repeat(180) + "来客人。"
  for (const evidence of [["踩在石阶上。","小狗摇尾巴。"],["屋檐下","来客人"]]) {
    const reviews = [{id:1,evidence,title:"句式",reason:"重复",hint:"调整"}]
    assert.equal(parseChapterRead([{field:"x",text,label:"正文"}],{reviews})[0].quote,text)
  }
})

test("D4 分句编号只在所属段组内有效，无需抄写原句，不能与引文混用", () => {
  const text = "门关了。门关了。🍃走廊里还有脚步声。\r\n  他按住了门闩。" + "风吹得更紧。".repeat(26)
  const fields = ["a", "b"].map(field => ({field, text, label: "章节"}))
  const data = (refs: unknown, extra = {}) => ({reviews: [{id: 2, refs, title: "重复", reason: "对称", hint: "简化", ...extra}, {id: 1}]})
  const input = JSON.parse(chapterReadPrompt(fields).split("\n").at(-1)!)
  const second: [number, string][] = input[1].groups[0].clauses
  assert.equal(second.map(x => x[1]).join(""), text)
  const [a, b, c, d] = second.map(x => x[0])
  const result = parseChapterRead(fields, data([a, c]))[0]
  assert.equal(result.field, "b")
  assert.equal(result.quote, text)
  assert.match(result.reason, /🍃走廊/)
  for (const refs of [[a,b], [b,a], [d,a], [a,a], [a,9999], [1,c], [a], [String(a),c], [a,c,d], [a,c-.1]]) {
    assert.throws(() => parseChapterRead(fields, data(refs)))
  }
  assert.throws(() => parseChapterRead(fields, data([a,c], {evidence: ["走廊"]})))
  assert.throws(() => parseChapterRead(fields.map(f => ({...f, text: text.replace("门关了。", "门关了，")})), data([a,b])))
})

test("D5 无分句、超长句和过密的分句仍能用两处原文证明，禁止未提供的编号", () => {
  for (const inner of ["树".repeat(185), "枝头，".repeat(65), "风".repeat(88) + "。又" + "雨".repeat(90)]) {
    const text = "一座小楼" + inner + "栏杆上落着鸟"
    const fields = [{field:"content", text, label:"正文"}]
    const group = JSON.parse(chapterReadPrompt(fields).split("\n").at(-1)!)[0].groups[0]
    assert.equal(group.text, text)
    assert.equal(group.clauses, undefined)
    const note = {id: 1, title: "重复", reason: "对称", hint: "调整"}
    assert.throws(() => parseChapterRead(fields,{reviews:[{...note, refs: [1,2]}]}))
    const reviews = [{...note, evidence: ["一座小楼","栏杆上落着鸟"]}]
    assert.equal(parseChapterRead(fields, {reviews})[0].quote, text)
  }
})

test("D6 同文不同标点、纯符号和单个字不能作为两处独立证据", () => {
  const text = "门关了，……人走了。门关了。……！风！" + "落叶纷纷。".repeat(38)
  const fields = [{field:"content", text, label:"正文"}]
  for (const evidence of [["门关了，","门关了。"],["……","……！"],["门关了","风！"]]) {
    const reviews = [{id: 1, evidence, title:"句式", reason:"重复", hint:"调整"}]
    assert.throws(() => parseChapterRead(fields, {reviews}))
  }
})

const detail = { title: "收束雷同", reason: "两次收束相同", hint: "保留必要停顿" }
type Clause = [number | null, string]
const promptGroups = (text: string): {id:number; clauses?:Clause[]; text?:string}[] =>
  JSON.parse(chapterReadPrompt([{field:"content",label:"正文",text}]).split("\n").at(-1)!)[0].groups

test("K1 5420 字全章只为有效分句编号，单处定位保留重复句的 UTF-16 位置", () => {
  const paragraph = (length: number) => {
    const prefix = "12\r\n\r\n风！……\r\n  🍃门开了。\r\n  门开了。\r\n  门开了。"
    const rest = length - count(prefix)
    return prefix + "他从楼下跑上来。".repeat(Math.floor(rest / 8)) + "脚".repeat(rest % 8)
  }
  const text = [...Array(22).fill(paragraph(240)), paragraph(140)].join("\r\n\r\n")
  const fields = [{field:"content",label:"正文",text}]
  assert.equal(count(text),5420)
  assert.ok(text.length <= 8000)
  const groups = promptGroups(text)
  assert.equal(groups.length,23)
  const ids = new Set<number>()
  for (const [i,g] of chapterGroups(text).entries()) {
    const clauses = groups[i].clauses!
    let local = 0
    assert.equal(clauses.map(([,t]) => t).join(""),g.text)
    for (const [ref,t] of clauses) {
      const key = t.replace(/[^\p{L}\p{N}]/gu,"")
      if (count(key)<2 || key === "12") assert.equal(ref,null)
      if (ref === null) continue
      assert.ok(ref > 0 && !ids.has(ref))
      assert.equal(ref,(i+1)*100 + ++local)
      ids.add(ref)
    }
  }
  const [ref] = groups.at(-1)!.clauses!.filter(([,s]) => s.trim() === "门开了。").at(-1)!
  assert.ok(ref)
  const reviews = groups.map(({id}) => id===23 ? {id, ref, ...detail} : {id}).reverse()
  const [issue] = parseChapterRead(fields,{reviews})
  assert.equal(issue.start,text.lastIndexOf("门开了。"))
  assert.equal(issue.quote,"门开了。")
  assert.equal(text.slice(issue.start!,issue.start!+issue.quote.length),issue.quote)
})

test("K1 第 19 组使用本组最后一个可选编号，不能超过范围或指向第 20 组", () => {
  const text = "小巷灯亮了。夜渐深。".repeat(24)
  const fields = [{field:"content",label:"正文",text:Array(20).fill(text).join("\n")}]
  const groups = JSON.parse(chapterReadPrompt(fields).split("\n").at(-1)!)[0].groups
  assert.deepEqual(groups[18].refRange,[1901,1948])
  const read = (second:number) => parseChapterRead(fields, {reviews:groups.map(({id}:{id:number}) =>
    id===19 ? {id,refs:[1901,second],...detail} : {id})})
  assert.equal(read(1948)[0].start,18*(text.length+1))
  assert.throws(()=>read(1949))
  assert.throws(()=>read(2001))
})

test("K2 一个超长分句只让其所属组使用短引文，不影响前后组定位", () => {
  const ordinary = "钟声停了。脚步响了。".repeat(24)
  const plain = "窗边落雪" + "风".repeat(230) + "屋里亮起了灯"
  const text = [ordinary,plain,ordinary].join("\n\n")
  const fields = [{field:"content",label:"正文",text}]
  const [first,middle,last] = promptGroups(text)
  assert.equal(middle.text,plain)
  assert.equal(middle.clauses,undefined)
  assert.ok(first.clauses && last.clauses)
  const a = first.clauses[0][0], b = first.clauses[1][0], c = last.clauses[1][0]
  const reviews = [{id:1,refs:[a,b],...detail},{id:2,evidence:["窗边落雪","屋里亮起了灯"],...detail},{id:3,ref:c,...detail}]
  const notes = parseChapterRead(fields,{reviews})
  assert.deepEqual(notes.map(n=>n.quote),[ordinary,plain,"脚步响了。"])
  assert.equal(notes[2].start,text.lastIndexOf(ordinary)+5)
  for (const bad of [
    {id:2,ref:a}, {id:2,refs:[a,b]}, {id:3,ref:a}, {id:3,ref:null}, {id:3,ref:String(c)},
    {id:1,ref:a,refs:[a,b]}, {id:1,ref:a,evidence:["钟声停了。"]},
  ]) {
    assert.throws(()=>parseChapterRead(fields,{reviews:reviews.map(r=>r.id===bad.id?{...bad,...detail}:r)}))
  }
})

test("K2 引文不能绕过仅作上下文的分句或截断表情，局部引文仍可达 80 字", () => {
  const passage = "12\n风！……\r\n  🌧门开了。\r\n" + "小巷灯亮了。夜渐深。".repeat(22)
  const read = (text:string,evidence:string[]) => parseChapterRead([{field:"x",label:"正文",text}],
    {reviews:[{id:1,evidence,...detail}]})
  for (const evidence of [["12"],["风！"],["……"],["\ud83c"],["\udf27门开了"],["12\n风！","夜渐深"]]) {
    assert.throws(()=>read(passage,evidence))
  }
  const start = passage.indexOf("🌧")
  const quote = Array.from(passage.slice(start)).slice(0,82).join("") // CRLF does not count
  assert.equal(count(quote),80)
  assert.throws(()=>read(passage,[passage.slice(start,start+quote.length+1)]))
  assert.equal(read(passage,[quote])[0].quote,quote)
  assert.equal(read("树".repeat(180)+quote,[quote])[0].start,180)
})
