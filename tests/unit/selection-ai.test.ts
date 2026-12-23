import test from "node:test"
import assert from "node:assert/strict"

// docs/612 §1 (SAU). Pure helpers for the selection AI toolbar.
import {
  SELECTION_AI_ACTIONS, TOOLBAR_ACTIONS, DEFAULT_PICK, SELECTION_LIMIT, CONTEXT_LIMITS,
  stepPick, resultText, applyReplacement, selectionStillMatches,
  historyReason, isSelectionAiReason, overLimit, toolbarPlacement, clampSection,
  type SelectionAiAction,
} from "../../src/lib/selection-ai"

test("SAU-01: action table, toolbar subset and default pick", () => {
  assert.deepEqual(SELECTION_AI_ACTIONS.map(a => a.key), ["polish", "expand", "shrink", "continue", "rewrite", "summary"])
  assert.deepEqual(SELECTION_AI_ACTIONS.map(a => a.name), ["润色", "扩写", "缩写", "续写", "重写", "总结"])
  assert.deepEqual(SELECTION_AI_ACTIONS.map(a => a.desc), [
    "优化措辞与节奏，不改情节", "补充细节，篇幅约增加一半", "精简冗余，保留关键情节",
    "接着选中内容往下写", "换一种写法重新表达", "概括为一段简述",
  ])
  for (const action of SELECTION_AI_ACTIONS) {
    assert.ok(action.instruction.length > 10, action.key)
    assert.equal(action.usage, `selection.${action.key}`)
  }
  assert.deepEqual(TOOLBAR_ACTIONS, ["polish", "expand", "continue"])
  assert.equal(DEFAULT_PICK, "polish")
})

test("SAU-02: stepPick wraps at both ends", () => {
  assert.equal(stepPick("polish", -1), "summary")
  assert.equal(stepPick("summary", 1), "polish")
  assert.equal(stepPick("expand", 1), "shrink")
  assert.equal(stepPick("rewrite", -1), "continue")
  assert.equal(stepPick("unknown" as SelectionAiAction, 1), "polish")
})

test("SAU-03: resultText appends continuation after the original", () => {
  assert.equal(resultText("continue", "甲。", "乙。"), "甲。\n\n乙。")
  assert.equal(resultText("continue", "甲。\n", "乙。"), "甲。\n\n乙。")
  assert.equal(resultText("continue", "甲。\n\n", "乙。"), "甲。\n\n乙。")
  assert.equal(resultText("continue", "甲。\r\n", "乙。"), "甲。\r\n\r\n乙。")
  for (const key of ["polish", "expand", "shrink", "rewrite", "summary"] as const) assert.equal(resultText(key, "甲。", "乙。"), "乙。")
})

test("SAU-04: applyReplacement and selectionStillMatches use UTF-16 offsets", () => {
  const source = "前文🖋️中间\r\n后文"
  const start = source.indexOf("中间"), end = start + "中间".length
  assert.equal(applyReplacement(source, start, end, "替换"), "前文🖋️替换\r\n后文")
  assert.equal(selectionStillMatches(source, start, end, "中间"), true)
  assert.equal(selectionStillMatches(source, start, end, "中"), false)
  assert.equal(selectionStillMatches(source, -1, end, "中间"), false)
  assert.equal(selectionStillMatches(source, start, source.length + 1, "中间"), false)
  assert.equal(selectionStillMatches(source, end, start, ""), false)
  assert.throws(() => applyReplacement(source, end, start, "x"))
})

test("SAU-05: history reasons", () => {
  const names = ["润色", "扩写", "缩写", "续写", "重写", "总结"]
  SELECTION_AI_ACTIONS.forEach((action, i) => {
    assert.equal(historyReason(action.key, "before"), `AI ${names[i]}前`)
    assert.equal(historyReason(action.key, "after"), `AI ${names[i]}`)
    assert.equal(historyReason(action.key, "undo"), `撤销 AI ${names[i]}`)
    for (const phase of ["before", "after", "undo"] as const) assert.equal(isSelectionAiReason(historyReason(action.key, phase)), true)
  })
  for (const other of ["正文更新", "AI 生成正文", "恢复正文版本 3（x）", "修改前稿件", "AI 润色前稿", "", null, undefined]) assert.equal(isSelectionAiReason(other), false, String(other))
})

test("SAU-06: overLimit counts non-blank characters", () => {
  assert.equal(SELECTION_LIMIT, 10000)
  assert.equal(overLimit("字".repeat(10000)), false)
  assert.equal(overLimit("字".repeat(10001)), true)
  assert.equal(overLimit("字".repeat(10000) + " \n\t"), false)
})

const view = { top: 100, bottom: 700, left: 0, right: 1000 }
const rect = (left: number, top: number, width: number, height = 20) => ({ left, top, right: left + width, bottom: top + height, width, height })

test("SAU-07: placement below the last line, centred on it", () => {
  const p = toolbarPlacement([rect(100, 200, 600), rect(100, 230, 300)], view, { width: 200, height: 34 })
  assert.equal(p.hidden, false)
  assert.equal(p.top, 230 + 20 + 8)
  assert.equal(p.left, 100 + 150 - 100)
  assert.equal(p.scrollBy, 0)
})

test("SAU-08: flips above, clamps to edges, scrolls once for tall boxes", () => {
  const flipped = toolbarPlacement([rect(100, 400, 300), rect(100, 650, 300)], view, { width: 200, height: 34 })
  assert.equal(flipped.top, 400 - 8 - 34)
  const left = toolbarPlacement([rect(0, 200, 40)], view, { width: 200, height: 34 })
  assert.equal(left.left, view.left + 8)
  const right = toolbarPlacement([rect(960, 200, 40)], view, { width: 200, height: 34 })
  assert.equal(right.left, view.right - 8 - 200)
  // A 400px box cannot fit below (650+20+8+400 > 692) nor above (500-8-400 < 100): scroll so it fits below,
  // as long as the first line stays in view (need 386 <= room 500-100-8).
  const tall = toolbarPlacement([rect(100, 500, 300), rect(100, 650, 300)], view, { width: 560, height: 400 }, { allowScroll: true })
  assert.equal(tall.scrollBy, 650 + 20 + 8 + 400 - (700 - 8))
  assert.ok(tall.scrollBy <= 500 - 100 - 8)
  assert.equal(tall.top, 650 + 20 + 8 - tall.scrollBy)
  // A selection taller than the room: no scroll, pinned to the bottom of the view.
  const huge = toolbarPlacement([rect(100, 110, 300), rect(100, 650, 300)], view, { width: 560, height: 400 }, { allowScroll: true })
  assert.equal(huge.scrollBy, 0)
  assert.equal(huge.top, 700 - 8 - 400)
})

test("SAU-09: hidden when the selection is out of view", () => {
  assert.equal(toolbarPlacement([rect(100, 20, 300)], view, { width: 200, height: 34 }).hidden, true)
  assert.equal(toolbarPlacement([rect(100, 720, 300)], view, { width: 200, height: 34 }).hidden, true)
  assert.equal(toolbarPlacement([], view, { width: 200, height: 34 }).hidden, true)
})

test("SAU-10: context sections are clamped with a marker", () => {
  assert.equal(clampSection("短", 10), "短")
  const long = "字".repeat(25)
  const clamped = clampSection(long, 10)
  assert.ok(clamped.endsWith("（已截断）"))
  assert.equal(Array.from(clamped.replace("（已截断）", "")).length, 10)
  assert.deepEqual(Object.keys(CONTEXT_LIMITS).sort(), ["characters", "narrative", "other", "settings"])
  assert.equal(CONTEXT_LIMITS.settings, 12000)
})

// ---- shortcuts (SAU-11..15) ----
import { platformCommands } from "../../desktop/shared/command-registry"
import { bindingConflicts, editBinding } from "../../desktop/core/shortcuts"
import { commandContextsOverlap } from "../../desktop/core/shortcut-context"
import { registerSelectionAiEscape, selectionAiEscapeOwner } from "../../src/lib/desktop/selection-ai-escape"
import { execFileSync } from "node:child_process"

test("SAU-11: catalog commands for both platforms", () => {
  const find = (p: "darwin" | "win32", id: string) => platformCommands(p).find(c => c.id === id)!
  const expect = { "selectionAi.run": ["Enter", "Enter"], "selectionAi.newline": ["Shift+Enter", "Shift+Enter"], "selectionAi.pickPrev": ["Cmd+ArrowUp", "Alt+ArrowUp"], "selectionAi.pickNext": ["Cmd+ArrowDown", "Alt+ArrowDown"], "selectionAi.escape": ["Escape", "Escape"] } as const
  for (const [id, [mac, win]] of Object.entries(expect)) {
    assert.deepEqual(find("darwin", id).defaults, [mac], id); assert.deepEqual(find("win32", id).defaults, [win], id)
    assert.equal(find("darwin", id).group, "AI 修改要求")
  }
  assert.equal(find("darwin", "selectionAi.escape").scope, "global")
  assert.equal(find("darwin", "selectionAi.pickNext").scope, "composer")
})

test("SAU-12: default bindings do not conflict across the two composer surfaces", () => {
  for (const platform of ["darwin", "win32"] as const) {
    const commands = platformCommands(platform)
    const c = (id: string) => commands.find(x => x.id === id)!
    assert.equal(commandContextsOverlap(c("selectionAi.run"), c("ai.send")), false)
    assert.equal(commandContextsOverlap(c("selectionAi.newline"), c("ai.newline")), false)
    assert.equal(commandContextsOverlap(c("selectionAi.pickPrev"), c("ai.historyPrev")), false)
    assert.equal(commandContextsOverlap(c("selectionAi.escape"), c("ai.stop")), false)
    assert.equal(commandContextsOverlap(c("selectionAi.escape"), c("worldline.escape")), false)
    for (const id of ["selectionAi.run", "selectionAi.newline", "selectionAi.pickPrev", "selectionAi.pickNext"]) {
      for (const binding of c(id).defaults) assert.deepEqual(bindingConflicts(commands, {}, id, binding, 0).map(x => x.command.id), [], `${platform} ${id} ${binding}`)
    }
    // Escape keeps ai.stop's existing global-vs-local overlaps; the one addition is ai.mentionClose (plan §4.7, review N2:
    // the request box registers it too, and the mention state makes the two mutually exclusive at run time).
    const stop = bindingConflicts(commands, {}, "ai.stop", "Escape", 0).map(x => x.command.id).sort()
    assert.deepEqual(bindingConflicts(commands, {}, "selectionAi.escape", "Escape", 0).map(x => x.command.id).sort(), [...stop, "ai.mentionClose"].sort())
  }
})

test("SAU-13: rebinding transfers conflicts atomically", () => {
  const commands = platformCommands("darwin")
  const taken = commands.find(c => c.scope === "global" && c.defaults.includes("Cmd+L"))!
  assert.throws(() => editBinding(commands, {}, "selectionAi.pickNext", "Cmd+L"), /冲突/)
  const next = editBinding(commands, {}, "selectionAi.pickNext", "Cmd+L", undefined, true)
  assert.deepEqual(next["selectionAi.pickNext"], ["Cmd+ArrowDown", "Cmd+L"])
  assert.equal(next[taken.id].includes("Cmd+L"), false)
})

test("SAU-14: Escape owner registry", () => {
  const root = { contains: (t: unknown) => t === "inside" } as unknown as HTMLElement
  assert.equal(selectionAiEscapeOwner("inside" as unknown as HTMLElement), null)
  let ran = 0
  const off = registerSelectionAiEscape({ root: () => root, wants: () => true, run: () => { ran++ } })
  const hit = selectionAiEscapeOwner("inside" as unknown as HTMLElement)
  assert.ok(hit); hit!.owner.run(hit!.target); assert.equal(ran, 1)
  assert.equal(selectionAiEscapeOwner("outside" as unknown as HTMLElement), null, "focus elsewhere does not own Escape")
  const off2 = registerSelectionAiEscape({ root: () => root, wants: () => false, run: () => {} })
  assert.ok(selectionAiEscapeOwner("inside" as unknown as HTMLElement), "an owner that does not want Escape is ignored")
  off(); off2()
  assert.equal(selectionAiEscapeOwner("inside" as unknown as HTMLElement), null)
})

test("SAU-15: generated command catalog is current", () => {
  execFileSync(process.execPath, ["scripts/verify-command-catalogs.mjs"], { stdio: "pipe" })
})

// ---- docs/641 (STW): the selection toolbar keeps its width and may leave the editor ----
import { registerFloatingLayer } from "../../src/lib/desktop/floating-layers"

const box = (left: number, right: number, top = 100, bottom = 700) => ({ left, right, top, bottom })
const card = { width: 460, height: 69 }

test("STW-U01: 放得下时只夹窗格，bounds 不改变结果", () => {
  const v = box(0, 800), rects = [rect(100, 200, 600)]
  assert.equal(toolbarPlacement(rects, v, { width: 200, height: 34 }).left, 300)
  assert.equal(toolbarPlacement(rects, v, { width: 200, height: 34 }, { bounds: box(0, 1280) }).left, 300)
})

test("STW-U02: 放不下时只夹 App 边界，允许超出窗格", () => {
  const v = box(100, 400), rects = [rect(150, 200, 200)]
  const wide = toolbarPlacement(rects, v, card, { bounds: box(0, 1280) })
  assert.equal(wide.left, 20, "以选区中心为基准")
  assert.ok(wide.left < v.left, "超出窗格左侧")
  assert.equal(toolbarPlacement(rects, v, card).left, v.left + 8, "没有 bounds 时退回窗格")
})

test("STW-U03: 一侧出 App 时向另一侧突出，宽度不变", () => {
  const b = box(0, 1280)
  const left = toolbarPlacement([rect(0, 200, 200)], box(100, 400), card, { bounds: b })
  assert.equal(left.left, 8)
  const right = toolbarPlacement([rect(1100, 200, 200)], box(900, 1200), card, { bounds: b })
  assert.equal(right.left, 1280 - 8 - 460)
  assert.ok(!("width" in left) && !("width" in right), "定位不返回也不改变宽度")
})

test("STW-U04: 比 App 还宽时贴左溢出，不缩小", () => {
  const p = toolbarPlacement([rect(100, 200, 200)], box(0, 380), card, { bounds: box(0, 380) })
  assert.equal(p.left, 8)
})

test("STW-U05: align（单元格卡片）同样按 fits / bounds 夹取", () => {
  const size = { width: 300, height: 69 }, rects = [rect(150, 200, 200)]
  assert.equal(toolbarPlacement(rects, box(100, 400), size, { bounds: box(0, 1280), align: 120 }).left, 120, "放不下：不被窗格夹回")
  assert.equal(toolbarPlacement(rects, box(100, 600), size, { align: 120 }).left, 120, "放得下：夹窗格")
  assert.equal(toolbarPlacement(rects, box(100, 400), size, { bounds: box(0, 1280), align: -50 }).left, 8, "align 出 App 左界")
  assert.equal(toolbarPlacement(rects, box(100, 400), size, { bounds: box(0, 1280), align: 1200 }).left, 1280 - 8 - 300, "align 出 App 右界")
})

test("STW-U08: 浮层归属的 Escape owner", () => {
  const root = { contains: () => false } as unknown as HTMLElement, other = { contains: () => false } as unknown as HTMLElement
  const container = {} as unknown as Element, container2 = {} as unknown as Element
  const inside = (c: Element) => ({ closest: (s: string) => (s === "[data-floating-owner]" ? c : null) }) as unknown as HTMLElement
  const offLayer = registerFloatingLayer(container, () => root)
  const off = registerSelectionAiEscape({ root: () => root, wants: () => true, run: () => {} })
  try {
    assert.ok(selectionAiEscapeOwner(inside(container)), "焦点在浮层内且归属本根")
    assert.equal(selectionAiEscapeOwner(inside(container2)), null, "未登记的浮层不归属")
  } finally { off(); offLayer() }
  const offLayer2 = registerFloatingLayer(container2, () => other)
  const off2 = registerSelectionAiEscape({ root: () => root, wants: () => true, run: () => {} })
  try { assert.equal(selectionAiEscapeOwner(inside(container2)), null, "浮层属于另一个根") } finally { off2(); offLayer2() }
})

// ---- docs/698 (STB): the floating toolbar's vertical placement follows the app window, not the editor pane ----

const app = { left: 0, right: 1280, top: 0, bottom: 900 }
const short = { left: 100, right: 900, top: 100, bottom: 260 }
const pane = (top: number, bottom: number) => ({ left: 100, right: 900, top, bottom })
const tall = { width: 460, height: 400 }
const twoLines = [rect(150, 150, 200), rect(150, 180, 120)]

test("STB-U01: 矮编辑器下方放不下（按窗格）时仍在选区下方，并超出编辑器下边框", () => {
  const p = toolbarPlacement(twoLines, short, card, { bounds: app })
  assert.equal(p.hidden, false)
  assert.equal(p.top, 200 + 8, "选区末行下方 8px")
  assert.ok(p.top + card.height > short.bottom, "超出编辑器下边框")
  assert.equal(p.left, short.left + 8, "水平仍夹在窗格内")
  assert.equal(toolbarPlacement(twoLines, short, card).top, short.bottom - 8 - card.height, "没有 bounds 时退回窗格（旧行为，压住选区）")
})

test("STB-U02: 下方在 App 窗口放不下、上方放得下时翻到首行上方，不遮选区", () => {
  const rects = [rect(150, 820, 300)], view = pane(800, 900)
  const p = toolbarPlacement(rects, view, card, { bounds: app })
  assert.equal(p.top, 820 - 8 - card.height)
  assert.ok(p.top + card.height < 820, "不遮选区")
  assert.equal(toolbarPlacement(rects, view, card).top, 823, "没有 bounds 时贴窗格底（旧行为，压住选区）")
})

test("STB-U03: 上下在 App 窗口都放不下时贴窗口边界，不越界", () => {
  const rects = [rect(150, 100, 300), rect(150, 800, 300)], view = pane(200, 700)
  const p = toolbarPlacement(rects, view, tall, { bounds: app })
  assert.equal(p.top, app.bottom - 8 - tall.height)
  assert.ok(p.top >= app.top + 8 && p.top + tall.height <= app.bottom - 8, "不越窗口")
  assert.equal(p.scrollBy, 0)
  assert.equal(toolbarPlacement(rects, view, tall).top, view.bottom - 8 - tall.height, "没有 bounds 时贴窗格（旧行为）")
})

test("STB-U04: 卡片比 App 窗口高时贴顶溢出，不缩小", () => {
  const bounds = { left: 0, right: 1280, top: 0, bottom: 200 }, view = { left: 0, right: 1280, top: 100, bottom: 200 }
  const p = toolbarPlacement([rect(150, 120, 300)], view, tall, { bounds })
  assert.equal(p.top, 8)
  assert.equal(toolbarPlacement([rect(150, 120, 300)], view, tall).top, 108, "没有 bounds 时贴窗格顶（旧行为）")
})

test("STB-U05: 不传 bounds（修改要求输入框）时与旧公式逐字等价", () => {
  const p = toolbarPlacement(twoLines, short, card)
  assert.equal(p.top, short.bottom - 8 - card.height)
  assert.equal(p.scrollBy, 0)
})

test("STB-U06: hidden 仍按编辑器窗格判定，不因 bounds 改变", () => {
  assert.equal(toolbarPlacement([rect(150, 20, 300)], short, card, { bounds: app }).hidden, true, "选区在窗格上方")
  assert.equal(toolbarPlacement([rect(150, 300, 300)], short, card, { bounds: app }).hidden, true, "选区在窗格下方")
  assert.equal(toolbarPlacement([rect(150, 150, 200)], short, card, { bounds: app }).hidden, false, "选区在窗格内")
})

test("STB-U07: 选区末行部分超出编辑器可见区时，App 窗口放得下就仍在下方", () => {
  const p = toolbarPlacement([rect(150, 250, 300)], short, card, { bounds: app })
  assert.equal(p.hidden, false)
  assert.equal(p.top, 270 + 8)
  assert.equal(toolbarPlacement([rect(150, 250, 300)], short, card).top, 173, "没有 bounds 时翻到上方（旧行为）")
})

test("STB-U08: 单元格文字卡片（align）在矮窗格里同样只在文字下方", () => {
  const size = { width: 300, height: 69 }
  const p = toolbarPlacement(twoLines, short, size, { bounds: app, align: 120 })
  assert.equal(p.top, 200 + 8)
  assert.equal(p.left, 120, "align 水平规则不变")
  assert.equal(toolbarPlacement(twoLines, short, size, { align: 120 }).top, short.bottom - 8 - size.height, "没有 bounds 时贴窗格底（旧行为）")
})

test("STB-U09: allowScroll 与 bounds 同时给出时，竖直与滚动量都按 bounds", () => {
  const rects = [rect(150, 400, 300), rect(150, 800, 300)], view = { left: 0, right: 1000, top: 100, bottom: 700 }, size = { width: 560, height: 400 }
  const p = toolbarPlacement(rects, view, size, { allowScroll: true, bounds: app })
  assert.equal(p.scrollBy, 820 + 8 + 400 - (app.bottom - 8))
  assert.equal(p.top, 820 + 8 - p.scrollBy)
  const old = toolbarPlacement(rects, view, size, { allowScroll: true })
  assert.equal(old.scrollBy, 0, "没有 bounds 时按窗格滚动（旧行为）")
  assert.equal(old.top, view.bottom - 8 - size.height)
})

