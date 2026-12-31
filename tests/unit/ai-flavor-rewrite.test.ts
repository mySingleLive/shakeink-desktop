import assert from "node:assert/strict"
import test from "node:test"
import { chapterRewritePrompt, parseChapterDrafts } from "../../desktop/service/ai-flavor-rewrite"
import { changedText, prepareChanges, type Finding } from "../../src/lib/ai-flavor/core"
import type { RewriteItem } from "../../src/lib/ai-flavor/llm-contract"

const one = "没到两天，剩下的12把伞就都卖完了。"
const two = "“明儿呢？”她问。"
const long = "老吴把账簿翻了又翻，纸边卷起来。柜台上压着铜钱。".repeat(4)
const row = (n: number, text: string) => ({ n, text })
const item = (id: string, quote: string): RewriteItem => ({
  id, quote, reason: "节奏重复", hint: "减轻次要动作", before: "上文", after: "下文",
})
const source = [item("a", "　　" + one + "  \r\n \t\r\n\t" + long + "\n" + two + "\r"), item("b", "雨停了。")]
const first = { id: "a", lines: [row(1, one), row(2, long), row(3, two)] }
const last = { id: "b", lines: [row(4, "雨停了。")] }

test("733 E1 长短句混批，按编号归位，原样恢复缩进、空行、行尾和不同换行", () => {
  const changed = long.slice(0, long.length / 4)
  const data = { items: [last, { id: "a", lines: [row(3, two), row(2, changed), row(1, one)] }] }
  assert.deepEqual(parseChapterDrafts(source, data), [
    { id: "a", text: source[0].quote.replace(long, changed) }, { id: "b", text: "雨停了。" },
  ])
  const prompt = chapterRewritePrompt(source)
  assert.ok(prompt.includes(JSON.stringify(["没", "两", "12"])))
  assert.ok(prompt.includes(JSON.stringify(["“明儿呢？”"])))
})

test("733 E1 错组、缺组、重号、缺行、跨组、行内换行、额外字段均拒绝整批", () => {
  for (const items of [
    [first], [first, first], [first, { ...last, id: "c" }], [first, last, last],
    [first, { id: "b", lines: [] }], [first, { ...last, lines: [row(1, "雨停了。")] }],
    [{ id: "a", lines: [row(1, one), row(2, long), row(2, long)] }, last],
    [{ ...first, additional: 1 }, last], [first, { ...last, lines: [row(4, "雨\n停")] }],
    ...["\r", "\u2028", "\u2029", "\u0085", "\u000b"].map(c => [first, { ...last, lines: [row(4, "雨" + c + "停")] }]),
  ]) assert.throws(() => parseChapterDrafts(source, { items }))
})

test("733 E1 引语逐行保留，拒绝错换内容、移动、增删或只改引号", () => {
  for (const text of ["“慢点！”", "‘慢点！’", "「慢点！」", "『慢点！』", '"慢点！"', "“说‘慢点！’呀。”"]) {
    const input = [item("x", long + text)]
    const reply = (s: string) => parseChapterDrafts(input, { items: [{ id: "x", lines: [row(1, s)] }] })
    assert.deepEqual(reply("他叫道，" + text), [{ id: "x", text: "他叫道，" + text }])
    for (const change of [text.replace("慢", "快"), text.slice(1), text + text, "慢点！"]) assert.throws(() => reply(change))
  }
  const lines = ["听到她说：“下雨了，", "你的伞", "放哪儿了？”"]
  const input = [item("x", lines.join("\n"))]
  assert.throws(() => parseChapterDrafts(input, { items: [{ id: "x", lines: [row(1, lines[0]), row(2, "他的伞"), row(3, lines[2])] }] }))
})

test("733 E1 逐行保护数字与条件，整稿沿用 Markdown 结构检查", () => {
  for (const line of [one.replace("没", ""), one.replace("12", "13"), one.replace("两天", "三天")]) {
    assert.throws(() => parseChapterDrafts(source, { items: [{ ...first, lines: [row(1, line), ...first.lines.slice(1)] }, last] }))
  }
  const quote = "[柜台](https://example.com)" + long
  const drafts = parseChapterDrafts([item("x", quote)], { items: [{ id: "x", lines: [row(1, quote.replace(".com", ".cn"))] }] })
  const finding: Finding = { ...item("x", quote), title: "正文", field: "content", start: 0, end: quote.length }
  assert.throws(() => prepareChanges([finding], drafts), /已拦截/)
})

test("733 E2 继续优化只传选中版本，保留短句可显式删除的能力", () => {
  const prompt = chapterRewritePrompt([{ ...source[0], current: "选中版本", instruction: "少写形容词" }])
  assert.match(prompt, /选中版本/)
  assert.match(prompt, /少写形容词/)
  assert.doesNotMatch(prompt, /雨停了/)
  const drafts = parseChapterDrafts(source, { items: [first, { ...last, lines: [row(4, "")] }] })
  assert.deepEqual(drafts[1], { id: "b", text: "" })
  assert.throws(() => parseChapterDrafts(source, { items: [{ ...first, lines: [row(1, one), row(2, ""), row(3, two)] }, last] }))
})

test("733 E2 选区或分组截断一段长对白时，最终采用仍须核对整章的引语", () => {
  const quote = "风声停了。"
  const body = "他说：“" + long + "\n" + quote + "\n" + long + "”"
  const start = body.indexOf(quote)
  const change = { ...item("c",quote), title:"对白", field:"x", start, end:start + quote.length, text:"风歇了。" }
  const fields = [{field:"x", label:"章节", text:body}]
  assert.throws(() => changedText(fields, [change], "chapter"), /引语/)
  assert.equal(changedText(fields, [change], "character").x, body.replace(quote,change.text))
})

test("733 E2 段组边界分开中文数量、单位时，整章复核仍可发现改动", () => {
  const change = { ...item("c","三"), title:"语序", field:"x", start:0, end:1, text:"五" }
  assert.throws(() => changedText([{field:"x",label:"正文",text:"三天以后。"}],[change],"chapter"), /数字/)
})

test("733 E3 只在有其他安全改动时保留冲突原行，数字和原有空白不变，继续优化失败不覆盖", () => {
  const valid = long.slice(0, long.length / 2)
  const lines = [row(2,valid), row(1,one.replace("12","15")), row(3,"“改口。”她问。")]
  const data = { items: [{id:"a",lines}, last] }
  const drafts = parseChapterDrafts(source,data)
  assert.deepEqual(drafts[0], {id:"a", text:source[0].quote.replace(long,valid), retainedLines:2})
  assert.deepEqual(drafts[1], {id:"b", text:source[1].quote})
  assert.throws(() => parseChapterDrafts([{...source[0], current:long}],{items:[data.items[0]]}))
  assert.throws(() => parseChapterDrafts(source,{items:[{id:"a",lines,retainedLines:2},last]}))
  assert.throws(() => parseChapterDrafts(source,{items:[{id:"a",lines:[row(2,long), ...lines.slice(1)]},last]}))
  const hit = { ...source[0], field:"c",start:0,end:source[0].quote.length,title:"语气" }
  // The tab-indented source is a Markdown code block, still protected even after recovery.
  assert.throws(() => prepareChanges([hit],[drafts[0]]), /排版/)
  hit.quote = hit.quote.replace(/\t/g,"　")
  drafts[0].text = drafts[0].text.replace(/\t/g,"　")
  assert.equal(prepareChanges([hit],[drafts[0]])[0].retainedLines,2)
  assert.equal(prepareChanges([{...hit,retainedLines:2} as Finding],[{id:"a",text:hit.quote}])[0].retainedLines,undefined)
})

test("733 E3 冲突行引号未闭合也不会污染下一行判断", () => {
  const input = [item("a",long+"\n"+long)]
  const lines = [row(1,"他说：“"),row(2,"柜台上的账簿旧了。")]
  assert.deepEqual(parseChapterDrafts(input,{items:[{id:"a",lines}]}),[{id:"a",text:long+"\n"+lines[1].text,retainedLines:1}])
})

test("733 E2 合法的纠正句修改不受同章其他否定句干扰", () => {
  const quote = "不是书，而是门。"
  const change = { ...item("c",quote), title:"语序", field:"x",start:0,end:quote.length,text:"门。" }
  assert.equal(changedText([{field:"x",label:"正文",text:quote+"那不是我。"}],[change],"chapter").x,"门。那不是我。")
})
