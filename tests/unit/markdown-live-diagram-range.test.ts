import test from "node:test"
import assert from "node:assert/strict"
import { Text } from "@codemirror/state"
import { diagramBlock } from "../../src/components/editor/live/diagram-range"

// docs/701 test cases §1.1 (DR-U01–DR-U08): the geometry of a top-level ```mermaid block, shared by the live preview
// (decorations.ts) and the diagram selection. Pure: no Mermaid, no DOM.
const FLOW = "flowchart LR\n  A[甲] --> B[乙]"
const SEQ = "sequenceDiagram\n  甲->>乙: 问"
const block = (s: string, fence = "```") => fence + "mermaid\n" + s + "\n" + fence
const DOC = "前文一段。\n\n" + block(FLOW) + "\n\n后文一段。"
const DOC2 = "前文一段。\n\n" + block(FLOW) + "\n\n中间一段。\n\n" + block(SEQ) + "\n\n结尾一段。"
/** The fenced range of the block whose source is `body` (the first one). */
const range = (text: string, body: string, fence = "```") => {
  const at = text.indexOf(body), from = text.lastIndexOf(fence, at), close = text.indexOf("\n" + fence, at + body.length)
  return { from, to: close < 0 ? text.length : close + 1 + fence.length }
}
const doc = (text: string) => Text.of(text.split("\n"))

test("DR-U01: 闭合块：整块区间、正文区间与正文（与 decorations 的 body 逐字相同）", () => {
  const d = doc(DOC), { from, to } = range(DOC, FLOW), b = diagramBlock(d, from, to)
  const first = d.lineAt(from), last = d.lineAt(to)
  assert.equal(first.text, "```mermaid"); assert.equal(last.text, "```")
  assert.deepEqual({ from: b.from, to: b.to, closed: b.closed, body: b.body, bodyFrom: b.bodyFrom, bodyTo: b.bodyTo },
    { from, to, closed: true, body: FLOW, bodyFrom: first.to + 1, bodyTo: last.from - 1 })
  assert.equal(d.sliceString(b.bodyFrom, b.bodyTo), FLOW)
  assert.equal(b.first.number, first.number); assert.equal(b.last.number, last.number)
})

test("DR-U02: 块在文档开头 / 文档结尾", () => {
  const head = block(FLOW) + "\n\n后文一段。", tail = "前文一段。\n\n" + block(FLOW)
  const h = range(head, FLOW), t = range(tail, FLOW)
  assert.equal(h.from, 0); assert.equal(t.to, tail.length)
  assert.equal(diagramBlock(doc(head), h.from, h.to).body, FLOW)
  assert.equal(diagramBlock(doc(tail), t.from, t.to).body, FLOW)
})

test("DR-U03: 未闭合围栏：正文一直到块末", () => {
  const text = "前文一段。\n\n```mermaid\n" + FLOW + "\n\n后文一段。", from = text.indexOf("```")
  const d = doc(text), b = diagramBlock(d, from, text.length)
  assert.equal(b.closed, false); assert.equal(b.to, text.length)
  assert.equal(b.body, FLOW + "\n\n后文一段。")
  assert.equal(b.bodyFrom, d.lineAt(from).to + 1); assert.equal(b.bodyTo, text.length)
})

test("DR-U04: 单行块没有正文", () => {
  const text = "```mermaid```", b = diagramBlock(doc(text), 0, text.length)
  assert.equal(b.body, ""); assert.equal(b.bodyFrom, b.bodyTo)
})

test("DR-U05: ~~~ 围栏；闭合围栏比开围栏长", () => {
  const tilde = "前文\n\n" + block(FLOW, "~~~") + "\n\n后文", { from, to } = range(tilde, FLOW, "~~~")
  const a = diagramBlock(doc(tilde), from, to)
  assert.equal(a.closed, true); assert.equal(a.body, FLOW)
  const long = "```mermaid\n" + FLOW + "\n````", lf = long.indexOf("```")
  const b = diagramBlock(doc(long), lf, long.length)
  assert.equal(b.closed, true); assert.equal(b.body, FLOW)
})

test("DR-U06: 闭合行是另一种字符或更短：不算闭合", () => {
  const other = "```mermaid\n" + FLOW + "\n~~~", o = other.indexOf("```")
  const a = diagramBlock(doc(other), o, other.length)
  assert.equal(a.closed, false); assert.equal(a.body, FLOW + "\n~~~")
  const shorter = "````mermaid\n" + FLOW + "\n```", s = shorter.indexOf("````")
  const b = diagramBlock(doc(shorter), s, shorter.length)
  assert.equal(b.closed, false); assert.equal(b.body, FLOW + "\n```")
})

test("DR-U07: 围栏前有缩进空格：正文不含首行", () => {
  const text = "前文\n\n  ```mermaid\n" + FLOW + "\n  ```\n\n后文", from = text.indexOf("```"), close = text.indexOf("\n  ```", from) + 1
  const b = diagramBlock(doc(text), from, close + 5)
  assert.equal(b.closed, true); assert.equal(b.body, FLOW)
})

test("DR-U08: 文档里两张图：各自的正文不串", () => {
  const d = doc(DOC2), a = range(DOC2, FLOW), b = range(DOC2, SEQ)
  assert.equal(diagramBlock(d, a.from, a.to).body, FLOW)
  assert.equal(diagramBlock(d, b.from, b.to).body, SEQ)
})

/* The caret a press on a card moves to (docs/701 §3.3), on a real Markdown parse. */
import { EditorState } from "@codemirror/state"
import { ensureSyntaxTree } from "@codemirror/language"
import { commonmarkLanguage, markdown } from "@codemirror/lang-markdown"
import { markdownExtensions } from "../../src/components/editor/live/markdown-syntax"
import { caretOutside, caretUnfolds } from "../../src/components/editor/live/diagram-range"
const TABLE = "| 名称 | 所在 |\n| --- | --- |\n| 天衡宗 | 北境 |"
/** The live preview's own language (live/extensions.ts): GFM tables and the rest of its syntax. */
const state = (text: string) => {
  const s = EditorState.create({ doc: text, extensions: [markdown({ base: commonmarkLanguage, extensions: markdownExtensions, addKeymap: false })] })
  ensureSyntaxTree(s, s.doc.length, 5000)
  return s
}
const at = (text: string, body: string) => { const r = range(text, body); return caretOutside(state(text), r) }

test("DR-U09: 光标落点：优先空行，其次是不会展开别的块的一侧，最后是块前", () => {
  const both = "前文。\n\n" + block(FLOW) + "\n\n后文。"
  assert.equal(at(both, FLOW), range(both, FLOW).from - 1, "空行在块前")
  const after = "前文。\n" + block(FLOW) + "\n\n后文。"
  assert.equal(at(after, FLOW), range(after, FLOW).to + 1, "块前不是空行、块后是")
  const tight = "前文。\n" + block(FLOW) + "\n后文。"
  assert.equal(at(tight, FLOW), range(tight, FLOW).from - 1, "两侧都是段落：块前")
  const above = block(SEQ) + "\n" + block(FLOW) + "\n\n后文。"
  assert.equal(at(above, FLOW), range(above, FLOW).to + 1, "上一行是另一张图：块后")
  const table = TABLE + "\n" + block(FLOW) + "\n后文。"
  assert.equal(at(table, FLOW), range(table, FLOW).to + 1, "上一行是表格末行：块后")
  const below = "前文。\n" + block(FLOW) + "\n" + block(SEQ)
  assert.equal(at(below, FLOW), range(below, FLOW).from - 1, "下一行是另一张图：块前")
  assert.equal(caretOutside(state(block(FLOW)), { from: 0, to: block(FLOW).length }), null, "整篇就是这一个块")
})

test("DR-U10: 光标是否会让已渲染的块展开（行尾看在此结束的节点，行首看在此开始的节点）", () => {
  const text = block(FLOW) + "\n" + TABLE + "\n\n后文。", s = state(text), r = range(text, FLOW)
  assert.equal(caretUnfolds(s, 0), true, "块首")
  assert.equal(caretUnfolds(s, r.to), true, "围栏行末")
  assert.equal(caretUnfolds(s, r.to + 1), true, "表格首行行首")
  assert.equal(caretUnfolds(s, text.indexOf("天衡宗") + 2), true, "表格正文行")
  assert.equal(caretUnfolds(s, text.length), false, "段落末")
  assert.equal(caretUnfolds(s, text.indexOf("后文")), false, "段落行首")
})
