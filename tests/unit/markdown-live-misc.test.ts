import test from "node:test"
import assert from "node:assert/strict"

// docs/630 test cases WU-28, WU-40–WU-43, WU-46. WU-11 (format row fitting) is superseded by docs/641: the selection
// toolbar keeps one width and never folds, so fitFormatRow no longer exists.
import { tablePlacement, FAR_ROWS, CARD_GAP } from "../../src/components/editor/live/table/placement"
import { syncTarget, isEcho } from "../../src/components/editor/live/scroll-sync"
import { kindName, diagramErrorText, DIAGRAM_TEMPLATES } from "../../src/components/editor/live/diagram-text"
import { TEXT_KINDS, textKindInfo } from "../../src/lib/selection-ai"

const view = { top: 100, bottom: 600 }, editor = { left: 0, right: 800 }
const place = (o: Partial<Parameters<typeof tablePlacement>[0]>) => tablePlacement({
  anchorRow: 0, header: { top: 200, bottom: 230 }, cardDefaultTop: 120, cell: { top: 300, bottom: 330, left: 120 },
  view, cardHeight: 70, cardWidth: 430, tableLeft: 50, editor, ...o,
})

test("WU-28: table card placement", () => {
  assert.equal(FAR_ROWS, 3); assert.equal(CARD_GAP, 6)
  for (const row of [0, 3]) assert.deepEqual(place({ anchorRow: row }), { mode: "table", top: 120, left: 50 })
  assert.deepEqual(place({ anchorRow: 4 }), { mode: "above-cell", top: 300 - 70 - 6, left: 120 })
  assert.equal(place({ anchorRow: 1, header: { top: 60, bottom: 90 } }).mode, "above-cell", "header out of view")
  assert.equal(place({ anchorRow: 1, cardDefaultTop: 80 }).mode, "above-cell", "header visible but the card above it is not")
  assert.deepEqual(place({ anchorRow: 5, cell: { top: 150, bottom: 180, left: 120 } }), { mode: "below-cell", top: 180 + 6, left: 120 })
  assert.equal(place({ anchorRow: 5, cell: { top: 300, bottom: 330, left: 600 } }).left, 800 - 3 - 430, "kept inside the editor")
})

/* Synthetic layout: lines 1..n; each line 20px on the left; on the right lines 5-8 are one 40px table block, others 30px. */
const leftSpan = (a: number, b: number): [number, number] => [(a - 1) * 20, b * 20]
const rightTop = (line: number) => { let y = 0; for (let l = 1; l < line; l++) { if (l >= 5 && l <= 8) { if (l === 8) y += 40 } else y += 30 } return y }
const rightBlock = (line: number) => (line >= 5 && line <= 8 ? { from: 5, to: 8 } : { from: line, to: line })
const rightSpan = (a: number, b: number): [number, number] => [rightTop(rightBlock(a).from), rightTop(rightBlock(b).to) + (rightBlock(b).from === 5 ? 40 : 30)]

test("WU-40: split scroll mapping by source blocks", () => {
  const common = { leaderMax: 400, followerMax: 500 }
  // left top at line 3, halfway → right line 3 halfway
  const a = syncTarget({ ...common, leaderTop: 50, leaderBlockAt: h => ({ from: Math.floor(h / 20) + 1, to: Math.floor(h / 20) + 1 }), followerBlockAt: rightBlock, leaderSpan: leftSpan, followerSpan: rightSpan })
  assert.equal(a, rightTop(3) + 15)
  // right top inside the table block → left lands inside the table's source lines 5..8
  const h = rightTop(5) + 20, b = syncTarget({ ...common, leaderTop: h, leaderBlockAt: () => ({ from: 5, to: 8 }), followerBlockAt: l => ({ from: l, to: l }), leaderSpan: rightSpan, followerSpan: leftSpan })
  assert.ok(b >= leftSpan(5, 5)[0] && b <= leftSpan(8, 8)[1]); assert.equal(b, 80 + 0.5 * 80)
  assert.equal(syncTarget({ ...common, leaderTop: 0, leaderBlockAt: () => ({ from: 1, to: 1 }), followerBlockAt: rightBlock, leaderSpan: leftSpan, followerSpan: rightSpan }), 0)
  assert.equal(syncTarget({ ...common, leaderTop: 400, leaderBlockAt: () => ({ from: 20, to: 20 }), followerBlockAt: rightBlock, leaderSpan: leftSpan, followerSpan: rightSpan }), 500)
})

/* Blank-line collapse: line 3 is blank; on the right it has no height of its own and belongs to line 4's 30px block. */
const cTop = (line: number) => (line <= 2 ? (line - 1) * 30 : line <= 4 ? 60 : 90 + (line - 5) * 30)
const cBlock = (line: number) => (line === 3 || line === 4 ? { from: 3, to: 4 } : { from: line, to: line })
const cSpan = (a: number, b: number): [number, number] => [cTop(cBlock(a).from), cTop(cBlock(b).to) + 30]

test("WU-40: split scroll mapping over collapsed blank lines", () => {
  const common = { leaderMax: 400, followerMax: 500 }
  // Left top inside the blank line 3 → the unit is lines 3–4 on both sides.
  const a = syncTarget({ ...common, leaderTop: 45, leaderBlockAt: () => ({ from: 3, to: 3 }), followerBlockAt: cBlock, leaderSpan: leftSpan, followerSpan: cSpan })
  assert.equal(a, 60 + ((45 - 40) / 40) * 30)
  // Right top inside the merged block → left lands inside lines 3–4.
  const b = syncTarget({ ...common, leaderTop: 70, leaderBlockAt: () => ({ from: 3, to: 4 }), followerBlockAt: l => ({ from: l, to: l }), leaderSpan: cSpan, followerSpan: leftSpan })
  assert.equal(b, 40 + ((70 - 60) / 30) * 40)
  // Either way, the line after the blank keeps lining up.
  assert.equal(syncTarget({ ...common, leaderTop: 80, leaderBlockAt: () => ({ from: 5, to: 5 }), followerBlockAt: cBlock, leaderSpan: leftSpan, followerSpan: cSpan }), 90)
})

test("WU-41: echo suppression", () => {
  assert.equal(isEcho(101, 100), true); assert.equal(isEcho(103, 100), false); assert.equal(isEcho(100, undefined), false)
})

test("WU-42: diagram kind names", () => {
  for (const [src, name] of [["flowchart LR\n A-->B", "流程图"], ["graph TD\nA-->B", "流程图"], ["sequenceDiagram\n a->>b: x", "时序图"], ["block\n columns 3", "线框图"],
    ["mindmap\n root", "思维导图"], ["timeline\n title t", "时间线"], ["stateDiagram-v2\n [*] --> A", "状态图"], ["%% 注释\nflowchart LR\n A", "流程图"], ["unknown\n x", "图表"],
    ["---\nconfig:\n  theme: dark\n---\nflowchart LR\n A-->B", "流程图"], ["---\ntitle: 标题\n---\n%% 注释\nsequenceDiagram\n a->>b: x", "时序图"],
    ["\n---\ntitle: t\n---\nmindmap\n root", "思维导图"], ["---\n", "图表"]] as const) assert.equal(kindName(src), name, src)
  assert.deepEqual(DIAGRAM_TEMPLATES.map(t => t.name), ["流程图", "时序图", "线框图", "思维导图", "时间线"])
  for (const t of DIAGRAM_TEMPLATES) assert.equal(kindName(t.source), t.name)
})

test("WU-43: diagram error text", () => {
  assert.equal(diagramErrorText(new Error("Parse error on line 4:\n...x\n---^\nExpecting 'NODE_ID'")), "图表源码第 4 行有语法错误")
  assert.equal(diagramErrorText(new Error("No diagram type detected")), "图表语法有误：No diagram type detected")
  assert.equal(diagramErrorText("boom"), "图表语法有误：boom")
})

test("WU-46: content kinds for the text selection AI", () => {
  const keys = TEXT_KINDS.map(k => k.key)
  assert.deepEqual(keys, ["world", "setting", "concept", "foreshadow-content", "foreshadow-note", "planning-intent", "prose"])
  assert.equal(new Set(TEXT_KINDS.map(k => k.label)).size, 7); assert.equal(new Set(TEXT_KINDS.map(k => k.guide)).size, 7)
  for (const k of TEXT_KINDS) { assert.ok(k.label && k.guide.length > 10); assert.equal(textKindInfo(k.key), k) }
  assert.throws(() => textKindInfo("chapter" as never))
})
