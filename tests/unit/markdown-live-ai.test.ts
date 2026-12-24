import test from "node:test"
import assert from "node:assert/strict"

// docs/630 phase 7 (front end) pure helpers: test cases §1.6 WU-90–WU-96 (added in phase 7).
import { LOCAL_CONTEXT, replacementUndo, reverseUndo, selectionContext, undoTakeover, withSourceEol } from "../../src/lib/selection-ai"
import { textSelectionRequestSchema } from "../../src/lib/selection-ai-request"
import { cellFormat, cellFormatState, cellMap, cellsReplacement, normRange, renderedIndex } from "../../src/components/editor/live/table/model"
import { textRequestBody } from "../../src/components/content/selection-ai/use-selection-ai"

test("WU-90: 文本选区前后文各不超过 1500 字，在段落边界截断；CRLF 保留", () => {
  const para = (n: number) => `第${n}段` + "字".repeat(98) + "。"
  const text = Array.from({ length: 40 }, (_, i) => para(i)).join("\n")
  const start = text.indexOf("第20段"), end = start + para(20).length
  const { before, after } = selectionContext(text, start, end)
  assert.ok(Array.from(before).length <= LOCAL_CONTEXT && Array.from(after).length <= LOCAL_CONTEXT)
  assert.ok(before.startsWith("第"), "before starts at a paragraph start")
  assert.ok(text.slice(0, start).endsWith(before))
  assert.ok(after.endsWith("。"), "after ends at a paragraph end")
  assert.ok(text.slice(end).startsWith(after))
  const short = selectionContext("前文\n\n选中\n\n后文", 4, 6)
  assert.deepEqual(short, { before: "前文\n\n", after: "\n\n后文" })
  const crlf = text.replace(/\n/g, "\r\n"), s2 = crlf.indexOf("第20段")
  const c = selectionContext(crlf, s2, s2 + para(20).length)
  assert.ok(crlf.slice(0, s2).endsWith(c.before) && crlf.slice(s2 + para(20).length).startsWith(c.after), "source substrings")
  assert.ok(!c.after.endsWith("\r"), "no dangling \\r")
  assert.ok(c.before.includes("\r\n"))
})

test("WU-91: 写入文本按文档换行符", () => {
  assert.equal(withSourceEol("甲\n乙", "a\r\nb"), "甲\r\n乙")
  assert.equal(withSourceEol("甲\r\n乙", "a\nb"), "甲\n乙")
  assert.equal(withSourceEol("甲\n乙", "ab"), "甲\n乙")
  assert.equal(withSourceEol("甲\n乙", "a\r\nb\nc"), "甲\n乙", "mixed documents get LF (plan §4.2)")
})

test("WU-92: 撤销判定（方案 §4.6 唯一判定）：替换所在编辑器仍挂载且为栈顶 → 原生撤销（分屏只读也是）；否则源码级反向替换；接管与否", () => {
  const live = { editor: "live" as const, depth: 3 }, monaco = { editor: "monaco" as const, version: 7 }
  // The live preview is always mounted: its native undo applies whenever the replacement is still its top entry,
  // also in the split view where it is read-only (code review phase 7 must-fix 1).
  for (const mode of ["preview", "split", "edit"] as const) assert.deepEqual(replacementUndo({ record: live, liveDepth: 3, monaco: null, mode }), { kind: "native-live" }, mode)
  assert.deepEqual(replacementUndo({ record: live, liveDepth: 4, monaco: null, mode: "preview" }), { kind: "reverse" }, "a later edit is on top")
  assert.deepEqual(replacementUndo({ record: monaco, liveDepth: 0, monaco: { same: true, version: 7 }, mode: "edit" }), { kind: "native-monaco" })
  assert.deepEqual(replacementUndo({ record: monaco, liveDepth: 0, monaco: { same: true, version: 8 }, mode: "edit" }), { kind: "reverse" }, "Monaco has a later edit")
  assert.deepEqual(replacementUndo({ record: monaco, liveDepth: 0, monaco: { same: false, version: 7 }, mode: "split" }), { kind: "reverse" }, "another Monaco instance")
  assert.deepEqual(replacementUndo({ record: monaco, liveDepth: 0, monaco: null, mode: "preview" }), { kind: "reverse" }, "Monaco unmounted")
  // Takeover: the receiving editor's own undo is left alone only when it is exactly the replacement's native undo.
  const take = (record: typeof live | typeof monaco, receiver: "live" | "monaco", mode: "preview" | "split" | "edit", liveDepth = 3, m: { same: boolean; version: number } | null = { same: true, version: 7 }) =>
    undoTakeover({ record, liveDepth, monaco: m, mode }, receiver)
  assert.equal(take(live, "live", "preview"), false, "CodeMirror's own ⌘Z undoes it")
  assert.equal(take(live, "live", "split"), true, "read-only in split: taken over")
  assert.equal(take(live, "monaco", "split"), true)
  assert.equal(take(live, "monaco", "edit"), true)
  assert.equal(take(monaco, "monaco", "edit"), false, "Monaco's own ⌘Z undoes it")
  assert.equal(take(monaco, "live", "preview", 3, null), true)
  assert.equal(take(monaco, "monaco", "edit", 3, { same: true, version: 9 }), true)
  assert.equal(undoTakeover({ record: null, liveDepth: 0, monaco: null, mode: "preview" }, "live"), false, "nothing to undo")
})

test("WU-92b: 源码级反向替换：跟踪范围仍是替换结果时换回原文；文字已变为防御分支", () => {
  assert.deepEqual(reverseUndo("前文新文字后文", 2, "新文字", "旧"), { kind: "reverse", start: 2, end: 5, text: "旧" })
  assert.deepEqual(reverseUndo("前文新文X后文", 2, "新文字", "旧"), { kind: "changed" })
  assert.deepEqual(reverseUndo("短", 2, "新文字", "旧"), { kind: "changed" })
})

const TABLE = "| 名称 | 所在 | 备注 |\n| :--- | ---: | --- |\n| 天衡宗 | 北境 | **守序** |\n| 玄水阁 |  中州  | 中立 |"
test("WU-93: 单元格结果行列一致才逐格写回，其余源码原样（含 CRLF）", () => {
  const range = normRange({ ar: 0, ac: 1, fr: 1, fc: 2 })
  const out = cellsReplacement(TABLE, range, "| 北境雪原 | **守序\\|** |\n| 中州腹地 | 中立 |")
  assert.equal(out, "| 名称 | 所在 | 备注 |\n| :--- | ---: | --- |\n| 天衡宗 | 北境雪原 | **守序\\|** |\n| 玄水阁 |  中州腹地  | 中立 |")
  assert.equal(cellsReplacement(TABLE, range, "| 北境雪原 |\n| 中州腹地 |"), null, "columns differ")
  assert.equal(cellsReplacement(TABLE, range, "| 北境雪原 | 守序 |"), null, "rows differ")
  assert.equal(cellsReplacement(TABLE, range, "| 北境雪原 | 守序 |\n| --- | --- |\n| 中州腹地 | 中立 |")?.includes("中州腹地"), true, "a delimiter row is ignored")
  // A short row (fewer cells than the header) gets the missing cell written (code review phase 7 suggestion 2).
  const SHORT = "| 名称 | 所在 |\n| --- | --- |\n| 天衡宗 |\n玄水阁 | 中州"
  assert.equal(cellsReplacement(SHORT, normRange({ ar: 0, ac: 0, fr: 1, fc: 1 }), "| 天衡 | 北境 |\n| 玄水 | 中州腹地 |"), "| 名称 | 所在 |\n| --- | --- |\n| 天衡 | 北境 |\n玄水 | 中州腹地")
  const crlf = TABLE.replace(/\n/g, "\r\n")
  assert.equal(cellsReplacement(crlf, range, "| 北境雪原 | 守序 |\n| 中州腹地 | 中立 |"), "| 名称 | 所在 | 备注 |\r\n| :--- | ---: | --- |\r\n| 天衡宗 | 北境雪原 | 守序 |\r\n| 玄水阁 |  中州腹地  | 中立 |")
})

test("WU-94: 格内文字格式按源码切换（可叠加、再点取消、清除格式、链接），选区跟随", () => {
  // 「乙丙」 of 甲乙丙丁 (cell-source offsets 1..3)
  let r = cellFormat("甲乙丙丁", 1, 3, "bold")!
  assert.deepEqual(r, { md: "甲**乙丙**丁", from: 3, to: 5 })
  assert.equal(cellFormatState(r.md, r.from, r.to).bold, true)
  r = cellFormat(r.md, r.from, r.to, "highlight")!
  // Next to CJK text the new marks go around the bold ones (甲**==乙丙==**丁 would not stay bold, formats.ts).
  assert.equal(r.md, "甲==**乙丙**==丁")
  const s = cellFormatState(r.md, r.from, r.to)
  assert.equal(s.bold && s.highlight, true); assert.equal(s.italic, false)
  r = cellFormat(r.md, r.from, r.to, "bold")!
  assert.equal(r.md, "甲==乙丙==丁", "bold off, highlight kept")
  r = cellFormat(r.md, r.from, r.to, "clear")!
  assert.equal(r.md, "甲乙丙丁")
  r = cellFormat("甲乙丙丁", 1, 3, { link: "https://example.com" })!
  assert.equal(r.md, "甲[乙丙](https://example.com)丁")
  assert.equal(cellFormatState(r.md, r.from, r.to).href, "https://example.com")
  r = cellFormat(r.md, r.from, r.to, { link: "https://b.example" })!
  assert.equal(r.md, "甲[乙丙](https://b.example)丁")
  r = cellFormat(r.md, r.from, r.to, "unlink")!
  assert.equal(r.md, "甲乙丙丁")
  assert.equal(r.md.slice(r.from, r.to), "乙丙")
  assert.equal(cellFormat("a|b", 0, 1, "bold"), null, "text that cannot be one cell is left alone")
})

test("WU-95: 单元格源码偏移 ↔ 渲染文字位置", () => {
  const map = cellMap("甲**乙丙**丁")
  assert.equal(renderedIndex(map, 3), 1)
  assert.equal(renderedIndex(map, 5), 3)
  assert.equal(renderedIndex(map, 0), 0)
  assert.equal(renderedIndex(map, 8), 4)
  assert.equal(renderedIndex(cellMap("a\\|b"), 3), 2, "an escape is one rendered character")
})

test("WU-96: 文本宿主请求体（端点、shape、前后文、续写），通过路由的 zod schema", () => {
  const body = textRequestBody({ kind: "world", shape: "cells", action: "polish", quote: "| 甲 |", before: "前", after: "后", requirement: "", modelId: "m1", effort: null }, "")
  assert.deepEqual(body, { kind: "world", shape: "cells", action: "polish", quote: "| 甲 |", before: "前", after: "后", modelId: "m1", thinkingEffort: null })
  const more = textRequestBody({ kind: "prose", shape: "text", action: "continue", quote: "原文", before: "", after: "", requirement: "更紧凑", modelId: "m1", effort: "high" }, "已生成")
  assert.deepEqual(more, { kind: "prose", shape: "text", action: "continue", quote: "原文", before: "", after: "", requirement: "更紧凑", modelId: "m1", thinkingEffort: "high", continuation: "已生成" })
  for (const b of [body, more]) { const r = textSelectionRequestSchema.safeParse(b); assert.equal(r.success, true, JSON.stringify(r.error?.issues)); assert.deepEqual(r.data, b, "no field dropped or renamed") }
  assert.equal(textSelectionRequestSchema.safeParse({ ...body, action: "nope" }).success, false)
  assert.equal(textSelectionRequestSchema.safeParse({ ...body, modelId: "" }).success, false)
})

/* Code review phase 7 must-fix 3: stacking any two inline formats next to CJK text keeps both, in the body and in a
   cell, or changes nothing (null) — a format is never dropped silently. Code and math cannot hold other formats,
   so a pair of them may be refused. */
import { parseMarkdown } from "../../src/components/editor/live/markdown-syntax"
import { applyChanges, formatState, toggleInline, type InlineKey } from "../../src/components/editor/live/formats"
const KEYS: InlineKey[] = ["bold", "italic", "underline", "strike", "code", "highlight", "math"]
const ATOM = (k: InlineKey) => k === "code" || k === "math"
const pairs = KEYS.flatMap(a => KEYS.filter(b => b !== a).map(b => [a, b] as const))

test("WU-06c: 正文中所有格式两两叠加（42 种顺序）：两种都按下，或第二步不改动", () => {
  const text0 = "前文甲乙丙后文", f0 = 2, t0 = 5
  const refused: string[] = []
  for (const [a, b] of pairs) {
    const r1 = toggleInline(parseMarkdown(text0), text0, f0, t0, a)!
    const text1 = applyChanges(text0, r1.changes)
    assert.equal(formatState(parseMarkdown(text1), text1, r1.selection.from, r1.selection.to)[a], true, `${a} alone: ${text1}`)
    const r2 = toggleInline(parseMarkdown(text1), text1, r1.selection.from, r1.selection.to, b)
    if (!r2) { assert.ok(ATOM(a) && ATOM(b) || ATOM(a), `${a}+${b} refused (${text1})`); refused.push(`${a}+${b}`); continue }
    const text2 = applyChanges(text1, r2.changes), s = formatState(parseMarkdown(text2), text2, r2.selection.from, r2.selection.to)
    assert.equal(s[a] && s[b], true, `${a}+${b}: ${text2} (${JSON.stringify(s)})`)
    assert.equal(text2.replace(/<\/?\w+>|[*~`=$]/g, ""), text0, `${a}+${b}: text kept (${text2})`)
  }
  assert.ok(refused.every(p => p.split("+").some(k => ATOM(k as InlineKey))), refused.join(","))
})

test("WU-06d: 格内所有格式两两叠加（cellFormat，42 种顺序）：两种都按下，或第二步不改动", () => {
  for (const [a, b] of pairs) {
    const r1 = cellFormat("前文甲乙丙后文", 2, 5, a)!
    assert.equal(cellFormatState(r1.md, r1.from, r1.to)[a], true, `${a} alone: ${r1.md}`)
    const r2 = cellFormat(r1.md, r1.from, r1.to, b)
    if (!r2) { assert.ok(ATOM(a), `${a}+${b} refused (${r1.md})`); continue }
    const s = cellFormatState(r2.md, r2.from, r2.to)
    assert.equal(s[a] && s[b], true, `${a}+${b}: ${r2.md} (${JSON.stringify(s)})`)
  }
})

test("WU-06e: 部分选中已有格式的文字再加格式：原格式整段保留", () => {
  for (const [text, from, to, key, keep] of [
    ["甲**乙丙**丁", 3, 4, "highlight", "bold"], ["甲~~乙丙~~丁", 3, 4, "bold", "strike"], ["甲*乙丙*丁", 2, 3, "strike", "italic"], ["甲==乙丙==丁", 4, 5, "bold", "highlight"],
  ] as const) {
    const r = toggleInline(parseMarkdown(text), text, from, to, key)
    assert.ok(r, `${text} + ${key}`)
    const next = applyChanges(text, r!.changes), tree = parseMarkdown(next)
    const s = formatState(tree, next, r!.selection.from, r!.selection.to)
    assert.equal(s[key] && s[keep], true, `${next}: selected part`)
    // The rest of the old span still carries its format: the last content character before 丁.
    const end = next.lastIndexOf("丙")
    assert.equal(formatState(tree, next, end, end + 1)[keep], true, `${next}: the unselected part keeps ${keep}`)
  }
})

/* Code review phase 7 re-review N1: removing one of two stacked formats at a line start keeps the other and writes no
   backslash (the first character is the inner format's own mark, not text that would start a block). */
test("WU-06f: 段首、列表项、引用中两两叠加后分别取消：另一种格式仍按下，源码无反斜杠（正文与 cellFormat）", () => {
  const fails: string[] = []
  for (const [prefix, label] of [["", "段首"], ["- ", "列表项"], ["> ", "引用"], ["1. ", "有序列表"]] as const) {
    const text0 = prefix + "甲乙丙后文", f0 = prefix.length, t0 = f0 + 3
    for (const [a, b] of pairs) {
      const r1 = toggleInline(parseMarkdown(text0), text0, f0, t0, a)!
      const text1 = applyChanges(text0, r1.changes)
      const r2 = toggleInline(parseMarkdown(text1), text1, r1.selection.from, r1.selection.to, b)
      if (!r2) continue
      const text2 = applyChanges(text1, r2.changes)
      for (const [off, keep] of [[a, b], [b, a]] as const) {
        const r3 = toggleInline(parseMarkdown(text2), text2, r2.selection.from, r2.selection.to, off)
        if (!r3) { fails.push(`${label} ${a}+${b} −${off}: null (${text2})`); continue }
        const text3 = applyChanges(text2, r3.changes), s = formatState(parseMarkdown(text3), text3, r3.selection.from, r3.selection.to)
        if (!s[keep] || s[off] || text3.includes("\\") || !text3.startsWith(prefix)) fails.push(`${label} ${a}+${b} −${off}: ${text3} ${JSON.stringify({ [keep]: s[keep], [off]: s[off] })}`)
      }
    }
  }
  for (const [a, b] of pairs) {
    const r1 = cellFormat("甲乙丙后文", 0, 3, a)!, r2 = cellFormat(r1.md, r1.from, r1.to, b)
    if (!r2) continue
    for (const [off, keep] of [[a, b], [b, a]] as const) {
      const r3 = cellFormat(r2.md, r2.from, r2.to, off)
      if (!r3) { fails.push(`cell ${a}+${b} −${off}: null (${r2.md})`); continue }
      const s = cellFormatState(r3.md, r3.from, r3.to)
      if (!s[keep] || s[off] || r3.md.includes("\\")) fails.push(`cell ${a}+${b} −${off}: ${r3.md}`)
    }
  }
  assert.deepEqual(fails, [])
  // The escape stays where removing a format would really start a block (review 1: `# x` / `- a` / `1. a`).
  for (const [text, key, want] of [["**# 标题**后文", "bold", "\\# 标题后文"], ["*- 项*后文", "italic", "\\- 项后文"], ["`1. 甲`后文", "code", "1\\. 甲后文"]] as const) {
    const r = toggleInline(parseMarkdown(text), text, 2, text.indexOf(key === "code" ? "`后" : key === "bold" ? "**后" : "*后"), key)
    assert.equal(r && applyChanges(text, r.changes), want, text)
  }
})

import { textReplacement } from "../../src/components/content/selection-ai/text-replacement"
test("WU-97: 整表结果须是一张表、表头列数不变；续写时行数不少于原表，否则不能替换（复审建议 1）", () => {
  const TABLE = "| 名称 | 所在 |\n| --- | --- |\n| 天衡宗 | 北境 |\n| 玄水阁 | 中州 |"
  const task = (action: "polish" | "continue") => ({ action, quote: TABLE, target: { type: "table" as const, from: 0, to: TABLE.length } })
  assert.equal(textReplacement(task("polish"), TABLE.replace("北境", "北境雪原"), TABLE), TABLE.replace("北境", "北境雪原"))
  assert.equal(textReplacement(task("continue"), TABLE + "\n| 青云观 | 东海 |\n", TABLE), TABLE + "\n| 青云观 | 东海 |")
  assert.equal(textReplacement(task("continue"), "| 青云观 | 东海 |", TABLE), null, "only the new rows")
  assert.equal(textReplacement(task("polish"), "| 名称 | 所在 | 备注 |\n| --- | --- | --- |\n| 天衡宗 | 北境 | 甲 |", TABLE), null, "column count changed")
  assert.equal(textReplacement(task("polish"), TABLE + "\n\n" + TABLE, TABLE), null, "two tables")
  assert.equal(textReplacement(task("polish"), "改写后的说明文字。", TABLE), null, "not a table")
  assert.equal(textReplacement(task("polish"), "| 名称 | 所在 |\n| --- | --- |\n| 天衡宗 | 北境 |", TABLE), "| 名称 | 所在 |\n| --- | --- |\n| 天衡宗 | 北境 |", "polish may drop rows")
  const crlf = TABLE.replace(/\n/g, "\r\n")
  assert.equal(textReplacement({ ...task("polish"), quote: crlf }, TABLE, "前\r\n\r\n" + crlf), crlf, "CRLF document")
})


/* docs/701: a selected diagram is replaced by its Mermaid source (test cases §1.2, WU-98–WU-101). */
import { diagramSource } from "../../src/components/content/selection-ai/text-replacement"
const FLOW = "flowchart LR\n  A[甲] --> B[乙]"
const FLOW2 = "flowchart LR\n  A[甲] --> B[乙]\n  B --> C[丙]"
const block = (s: string) => "```mermaid\n" + s + "\n```"
const DOC = "前文一段。\n\n" + block(FLOW) + "\n\n后文一段。"

test("WU-98: 图表结果须是一段 Mermaid 源码；整段一个围栏包裹时取内部，其余含围栏或为空则不能替换", () => {
  const cases: [string, string | null][] = [
    [FLOW, FLOW],
    ["\n" + FLOW + "\n\n", FLOW],
    ["   ", null],
    [" ```mermaid\n" + FLOW + "\n``` ", FLOW],
    [" ```\n" + FLOW + "\n``` ", FLOW],
    ["~~~mermaid\n" + FLOW + "\n~~~", FLOW],
    [" ```mermaid\n" + FLOW + "\n```\n``` ", null],
    [block(FLOW) + "\n\n" + block("flowchart LR\n  C[丙] --> D[丁]"), null],
    ["这是改好的图：\n" + block(FLOW), null],
    [" ```mermaid\n``` ", null],
  ]
  for (const [input, want] of cases) assert.equal(diagramSource(input), want, JSON.stringify(input))
})

test("WU-99: 图表替换：润色与续写都写回完整源码（续写不追加）；按文档换行符；结构不合格不能替换", () => {
  const task = (action: "polish" | "continue") => ({ action, quote: FLOW, target: { type: "diagram" as const, from: 0, to: FLOW.length } })
  assert.equal(textReplacement(task("polish"), FLOW2, DOC), FLOW2)
  assert.equal(textReplacement(task("continue"), FLOW2, DOC), FLOW2, "the complete source, not appended")
  assert.equal(textReplacement(task("polish"), FLOW2, DOC.replace(/\n/g, "\r\n")), FLOW2.replace(/\n/g, "\r\n"), "CRLF document")
  assert.equal(textReplacement(task("polish"), block(FLOW) + "\n\n" + block(FLOW2), DOC), null, "two blocks")
  assert.equal(textReplacement(task("polish"), "   ", DOC), null, "empty")
})

test("WU-100: 文本宿主请求体 shape: diagram 通过路由的 zod schema（判别方式：npm run typecheck）", () => {
  const body = textRequestBody({ kind: "world", shape: "diagram", action: "polish", quote: FLOW, before: "前", after: "后", requirement: "", modelId: "m1", effort: null }, "")
  const r = textSelectionRequestSchema.safeParse(body)
  assert.equal(r.success, true, JSON.stringify(r.error?.issues)); assert.deepEqual(r.data, body)
})

test("WU-101: 回归：图表分支不改变文本、格内文字与整表的替换", () => {
  assert.equal(textReplacement({ action: "polish", quote: "原文" }, "改好的文字", "原文"), "改好的文字")
  assert.equal(textReplacement({ action: "continue", quote: "原文" }, "接着写", "原文"), "原文\n\n接着写")
  assert.equal(textReplacement({ action: "polish", quote: "格内", target: { type: "text", cell: true } }, "两行\n文字", "格内"), "两行 文字")
  const TABLE = "| 名称 | 所在 |\n| --- | --- |\n| 天衡宗 | 北境 |"
  assert.equal(textReplacement({ action: "polish", quote: TABLE, target: { type: "table", from: 0, to: TABLE.length } }, TABLE.replace("北境", "北境雪原"), TABLE), TABLE.replace("北境", "北境雪原"))
  assert.equal(textReplacement({ action: "polish", quote: TABLE, target: { type: "table", from: 0, to: TABLE.length } }, "改写后的说明文字。", TABLE), null)
})
