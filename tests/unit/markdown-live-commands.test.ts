import test from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { EditorState } from "@codemirror/state"
import { history, undo, undoDepth } from "@codemirror/commands"

// docs/630 test cases §1.4 (WU-60–WU-68) and the pure parts of the phase-8 live commands. No DOM library: the scope and
// Escape-stack checks use a minimal element tree that implements `closest` / `matches` / `contains` for the simple
// selectors these modules use.
import { commandScope } from "../../src/lib/desktop/command-scope"
import { platformCommands } from "../../desktop/shared/command-registry"
import { bindingConflicts } from "../../desktop/core/shortcuts"
import { commandContextsOverlap } from "../../desktop/core/shortcut-context"
import { registerLiveLayer, liveEscapeTop, liveEditorEscapeOwner, liveSelectionAiEscapeAllowed, runLiveEditorEscape, liveLayerEditor, LIVE_LAYER_ORDER, type LiveLayerKind } from "../../src/lib/desktop/live-escape"
import { registerFloatingLayer } from "../../src/lib/desktop/floating-layers"
import { LIVE_FORMAT_COMMANDS, LIVE_UNAVAILABLE_COMMANDS, liveFormatSpec, pasteSpec } from "../../src/lib/desktop/live-commands"

class El {
  parent: El | null = null
  children: El[] = []
  constructor(readonly tag: string, readonly attrs: Record<string, string> = {}) {}
  add(child: El) { child.parent = this; this.children.push(child); return child }
  get isConnected() { return true }
  get ownerDocument() { return { body: null, documentElement: null } }
  private one(selector: string) {
    const m = /^([a-z]+)?((?:\.[\w-]+|\[[\w-]+(?:="[^"]*")?\])*)$/i.exec(selector.trim())
    if (!m) return false
    if (m[1] && m[1].toLowerCase() !== this.tag) return false
    const classes = (this.attrs.class ?? "").split(/\s+/)
    for (const part of m[2].match(/\.[\w-]+|\[[\w-]+(?:="[^"]*")?\]/g) ?? []) {
      if (part.startsWith(".")) { if (!classes.includes(part.slice(1))) return false; continue }
      const [, name, value] = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(part)!
      if (!(name in this.attrs) || (value !== undefined && this.attrs[name] !== value)) return false
    }
    return true
  }
  matches(selector: string) { return selector.split(",").some(s => this.one(s)) }
  closest(selector: string): El | null { for (let e: El | null = this; e; e = e.parent) if (e.matches(selector)) return e; return null }
  contains(other: El | null) { for (let e = other; e; e = e.parent) if (e === this) return true; return false }
}
const h = (el: El) => el as unknown as HTMLElement

/** One live editor: root > grid > .cm-editor > .cm-content (> line, table widget > cell / card button / link input). */
function liveTree(editable = true) {
  const root = new El("div", { class: "desktop-markdown-editor", "data-live-editor": "" })
  const content = root.add(new El("div", { class: "md-live-grid" })).add(new El("div", { class: "cm-editor" })).add(new El("div", { class: "cm-content", contenteditable: editable ? "true" : "false" }))
  const line = content.add(new El("div", { class: "cm-line" })).add(new El("span"))
  const wrap = content.add(new El("div", { class: "cm-md-table-wrap", "data-live-widget": "" }))
  const cell = wrap.add(new El("table")).add(new El("tr")).add(new El("td", { contenteditable: editable ? "true" : "false" }))
  const button = wrap.add(new El("div", { class: "cm-md-table-bar" })).add(new El("button"))
  const link = content.add(new El("div", { class: "sai-linkbox", "data-live-widget": "" })).add(new El("input"))
  return { root, content, line, wrap, cell, button, link }
}

test("WU-60: commandScope 两步判断（可编辑 .cm-content → markdown，控件排除，只读 → preview）", () => {
  const t = liveTree()
  assert.equal(commandScope(h(t.content)), "markdown")
  assert.equal(commandScope(h(t.line)), "markdown")
  assert.equal(commandScope(h(t.button)), "preview", "a widget button is not the text surface")
  assert.equal(commandScope(h(t.wrap)), "preview")
  assert.equal(commandScope(h(t.cell)), "input", "an editable cell stays an input")
  assert.equal(commandScope(h(t.link)), "input", "the link address box stays an input")
  const ro = liveTree(false)
  assert.equal(commandScope(h(ro.content)), "preview")
  assert.equal(commandScope(h(ro.line)), "preview")
  assert.equal(commandScope(h(ro.cell)), "preview", "a read-only cell is preview text")
  // A .cm-content outside the Markdown editor keeps the original rules (contenteditable → input).
  const other = new El("div").add(new El("div", { class: "cm-content", contenteditable: "true" }))
  assert.equal(commandScope(h(other)), "input")
})

const PLATFORMS = ["darwin", "win32"] as const
test("WU-62: liveEditor.escape 命令目录", () => {
  for (const platform of PLATFORMS) {
    const c = platformCommands(platform).find(x => x.id === "liveEditor.escape")
    assert.ok(c, platform)
    assert.equal(c.scope, "global"); assert.deepEqual(c.defaults, ["Escape"])
    assert.equal(c.label, "关闭编辑浮层"); assert.equal(c.group, "Markdown 编辑器")
    assert.deepEqual(c.contexts, { liveEditor: true, worldlineEdit: false, selectionAi: false, storyNavigation: false, mention: false })
  }
})

test("WU-63: 其他全局 Esc 命令的上下文含 liveEditor:false", () => {
  for (const platform of PLATFORMS) for (const id of ["ai.stop", "selectionAi.escape", "storyNavigation.escape", "worldline.escape"]) {
    assert.equal(platformCommands(platform).find(x => x.id === id)!.contexts?.liveEditor, false, `${platform} ${id}`)
  }
})

test("WU-64 / WU-65: liveEditor.escape 与其他 Esc 命令互斥；冲突集合", () => {
  for (const platform of PLATFORMS) {
    const commands = platformCommands(platform), c = (id: string) => commands.find(x => x.id === id)!
    for (const other of ["ai.stop", "selectionAi.escape", "storyNavigation.escape", "worldline.escape", "ai.mentionClose"]) {
      assert.equal(commandContextsOverlap(c("liveEditor.escape"), c(other)), false, `${platform} ${other}`)
    }
    const ids = (id: string) => bindingConflicts(commands, {}, id, "Escape", 0).map(x => x.command.id).sort()
    assert.deepEqual(ids("liveEditor.escape"), ["input.cancel", "md.selectionCancel"])
    // The existing sets (SAU-12, RU-03) are unchanged.
    assert.deepEqual(ids("ai.stop"), ["input.cancel", "md.selectionCancel"])
    assert.deepEqual(ids("storyNavigation.escape"), ["input.cancel", "md.selectionCancel"])
    assert.deepEqual(ids("selectionAi.escape"), ["ai.mentionClose", "input.cancel", "md.selectionCancel"])
  }
})

// Code review 8+3: this checks the live-escape helpers only (liveEditorEscapeOwner vs liveSelectionAiEscapeAllowed).
// selectionAi.escape's real `enabled` calls liveSelectionAiEscapeAllowed since docs/630 phase 7
// (src/components/content/selection-ai/useSelectionAiLayer.tsx); this file still asserts the helpers, not that wiring.
test("WU-66: live 层栈顺序；live-escape 辅助函数 liveEditorEscapeOwner 与 liveSelectionAiEscapeAllowed 任何时刻至多一个为真（selectionAi.escape 的 enabled 已接入，见 useSelectionAiLayer.tsx）", () => {
  assert.deepEqual(LIVE_LAYER_ORDER, ["link", "menu", "selection-ai", "cell-range", "cell-edit", "diagram"])
  const t = liveTree(), open = new Set<LiveLayerKind>(), closed: string[] = []
  const disposers = LIVE_LAYER_ORDER.map(kind => registerLiveLayer({ kind, element: () => h(t.wrap), active: () => open.has(kind), close: () => { closed.push(kind); open.delete(kind) } }))
  try {
    assert.equal(liveEscapeTop(h(t.cell)), null)
    assert.equal(liveEditorEscapeOwner(h(t.cell)), null)
    assert.equal(liveSelectionAiEscapeAllowed(h(t.cell)), true, "no live layer: selection AI keeps its own rule")
    // Every subset of open layers: the top is the first in order; exactly one of the two commands may run.
    for (let mask = 1; mask < 1 << LIVE_LAYER_ORDER.length; mask++) {
      open.clear(); LIVE_LAYER_ORDER.forEach((k, i) => { if (mask & (1 << i)) open.add(k) })
      const top: LiveLayerKind = LIVE_LAYER_ORDER.find(k => open.has(k))!
      assert.equal(liveEscapeTop(h(t.cell))?.kind, top)
      const live = !!liveEditorEscapeOwner(h(t.cell)), ai = top === "selection-ai" && liveSelectionAiEscapeAllowed(h(t.cell))
      assert.equal(live, top !== "selection-ai"); assert.equal(liveSelectionAiEscapeAllowed(h(t.cell)), top === "selection-ai")
      assert.ok(!(live && ai), `mask ${mask}`)
    }
    // Esc closes one layer at a time, top first.
    open.clear(); for (const k of ["link", "cell-range", "cell-edit"] as const) open.add(k)
    runLiveEditorEscape(h(t.cell)); runLiveEditorEscape(h(t.cell)); runLiveEditorEscape(h(t.cell)); runLiveEditorEscape(h(t.cell))
    assert.deepEqual(closed, ["link", "cell-range", "cell-edit"])
    // Another editor's layers never own this target.
    const other = liveTree(); open.add("cell-edit")
    assert.equal(liveEscapeTop(h(other.cell)), null)
  } finally { for (const d of disposers) d() }
})

test("WU-67: live 层存在时 ai.stop 让位（ChatPanel 条件）", () => {
  const t = liveTree()
  const dispose = registerLiveLayer({ kind: "cell-edit", element: () => h(t.wrap), active: () => true, close: () => {} })
  try { assert.ok(liveEditorEscapeOwner(h(t.cell))) } finally { dispose() }
  assert.equal(liveEditorEscapeOwner(h(t.cell)), null)
  const source = readFileSync("src/components/layout/ChatPanel.tsx", "utf8")
  const stop = /"ai\.stop":\{enabled:\(\)=>([^,]+),run:stop\}/.exec(source)
  assert.ok(stop, "ai.stop registration")
  assert.match(stop[1], /!liveEditorEscapeOwner\(\)/)
})

test("WU-68: 命令目录生成结果与源一致", () => {
  execFileSync(process.execPath, ["scripts/verify-command-catalogs.mjs"], { stdio: "pipe" })
})

/* ---------- live-commands pure parts ---------- */

const state = (doc: string, from: number, to = from) => EditorState.create({ doc, selection: { anchor: from, head: to }, extensions: [history()] })
const apply = (s: EditorState, spec: ReturnType<typeof liveFormatSpec>) => { assert.ok(spec); return s.update(spec).state }

test("live format commands: md.* 映射 formats.ts；Monaco 专属命令不在其中", () => {
  assert.deepEqual([...LIVE_FORMAT_COMMANDS].sort(), ["md.bold", "md.codeBlock", "md.heading1", "md.heading2", "md.heading3", "md.heading4", "md.heading5", "md.heading6", "md.horizontalRule", "md.inlineCode", "md.italic", "md.link", "md.orderedList", "md.quote", "md.strikethrough", "md.table", "md.taskList", "md.unorderedList"])
  assert.deepEqual([...LIVE_UNAVAILABLE_COMMANDS].sort(), ["md.escapeMarkup", "md.image", "md.reference"])
  let s = state("前文字后", 1, 3)
  s = apply(s, liveFormatSpec(s, "md.bold")); assert.equal(s.doc.toString(), "前**文字**后"); assert.deepEqual([s.selection.main.from, s.selection.main.to], [3, 5])
  s = apply(s, liveFormatSpec(s, "md.bold")); assert.equal(s.doc.toString(), "前文字后", "toggle off")
  s = apply(s, liveFormatSpec(s, "md.italic")); assert.equal(s.doc.toString(), "前*文字*后")
  s = state("甲\n乙", 0, 3)
  s = apply(s, liveFormatSpec(s, "md.unorderedList")); assert.equal(s.doc.toString(), "- 甲\n- 乙")
  s = apply(s, liveFormatSpec(s, "md.taskList")); assert.equal(s.doc.toString(), "- [ ] 甲\n- [ ] 乙", "lists switch directly")
  s = apply(s, liveFormatSpec(s, "md.quote")); assert.equal(s.doc.toString(), "> - [ ] 甲\n> - [ ] 乙")
  s = state("标题", 0, 2)
  s = apply(s, liveFormatSpec(s, "md.heading2")); assert.equal(s.doc.toString(), "## 标题")
  s = state("前文后", 1, 2)
  s = apply(s, liveFormatSpec(s, "md.strikethrough")); assert.equal(s.doc.toString(), "前~~文~~后")
  s = state("前文后", 1, 2)
  s = apply(s, liveFormatSpec(s, "md.inlineCode")); assert.equal(s.doc.toString(), "前`文`后")
  s = state("前文后", 1, 2)
  s = apply(s, liveFormatSpec(s, "md.link")); assert.equal(s.doc.toString(), "前[文](https://)后")
  s = apply(s, liveFormatSpec(s, "md.link")); assert.equal(s.doc.toString(), "前文后", "md.link on a link removes it")
})

test("live block inserts: md.table / md.horizontalRule / md.codeBlock 单独成块", () => {
  let s = state("第一段\n第二段", 2)
  s = apply(s, liveFormatSpec(s, "md.table"))
  assert.equal(s.doc.toString(), "第一段\n\n| 列 1 | 列 2 |\n| --- | --- |\n|  |  |\n\n第二段")
  s = state("段落", 2)
  s = apply(s, liveFormatSpec(s, "md.horizontalRule")); assert.equal(s.doc.toString(), "段落\n\n---\n\n")
  s = state("甲\n乙", 0, 3)
  s = apply(s, liveFormatSpec(s, "md.codeBlock")); assert.equal(s.doc.toString(), "```\n甲\n乙\n```")
  s = state("", 0)
  s = apply(s, liveFormatSpec(s, "md.codeBlock")); assert.equal(s.doc.toString(), "```\n\n```"); assert.equal(s.selection.main.head, 4)
  // A CRLF document keeps CRLF in inserted line breaks.
  s = EditorState.create({ doc: "甲\r\n乙", extensions: [EditorState.lineSeparator.of("\r\n")], selection: { anchor: 1 } })
  s = apply(s, liveFormatSpec(s, "md.horizontalRule")); assert.equal(s.sliceDoc(), "甲\r\n\r\n---\r\n\r\n乙")
  assert.equal(liveFormatSpec(EditorState.create({ doc: "x", extensions: [EditorState.readOnly.of(true)] }), "md.bold"), null, "read-only")
})

test("pasteSpec: Markdown 表格单独成块；纯文本照插；可撤销一次恢复", () => {
  const table = "| 甲 | 乙 |\n| --- | :---: |\n| 1 | 2 |"
  let s = state("前文后文", 2)
  s = s.update(pasteSpec(s, table)).state
  assert.equal(s.doc.toString(), "前文\n\n" + table + "\n\n后文")
  assert.equal(s.selection.main.head, ("前文\n\n" + table + "\n\n").length)
  assert.equal(undoDepth(s), 1)
  const back = (() => { let x = s; undo({ state: x, dispatch: tr => { x = tr.state } }); return x })()
  assert.equal(back.doc.toString(), "前文后文")
  s = state("段落", 2); s = s.update(pasteSpec(s, table)).state
  assert.equal(s.doc.toString(), "段落\n\n" + table + "\n")
  s = state("", 0); s = s.update(pasteSpec(s, "  " + table.replace(/\n/g, "\r\n") + "  ")).state
  assert.equal(s.doc.toString(), table + "\n")
  s = state("前后", 1); s = s.update(pasteSpec(s, "**粗**\n二行")).state
  assert.equal(s.doc.toString(), "前**粗**\n二行后", "Markdown text is inserted as source")
  s = state("前后", 1); s = s.update(pasteSpec(s, table, true)).state
  assert.equal(s.doc.toString(), "前" + table + "后", "pastePlain does not detect tables")
  s = EditorState.create({ doc: "前后", selection: { anchor: 1 }, extensions: [EditorState.lineSeparator.of("\r\n")] })
  s = s.update(pasteSpec(s, "一\n二")).state
  assert.equal(s.sliceDoc(), "前一\r\n二后", "a CRLF document gets real line breaks")
})

// docs/641 (STW-U07): a layer portaled out of the editor (the selection toolbar) still belongs to it.
test("STW-U07: 浮层归属的 live 层栈", () => {
  const t = liveTree(), other = liveTree()
  const float = new El("span", { "data-floating-owner": "" })
  const cardEl = float.add(new El("div", { class: "selection-ai-card" }))
  const offLayer = registerFloatingLayer(h(float), () => h(t.root))
  const off = registerLiveLayer({ kind: "menu", element: () => h(cardEl), active: () => true, close: () => {} })
  try {
    assert.equal(liveLayerEditor(h(cardEl)), h(t.root), "浮层内的元素归属编辑器")
    assert.equal(liveLayerEditor(h(t.cell)), h(t.root), "编辑器内的元素仍用 closest")
    assert.equal(liveLayerEditor(h(new El("div"))), null, "既不在编辑器内也不在浮层内")
    assert.equal(liveEscapeTop(h(cardEl))?.kind, "menu", "焦点在浮层内")
    assert.equal(liveEscapeTop(h(t.cell))?.kind, "menu", "焦点在编辑器内也归本编辑器的层")
    assert.equal(liveEscapeTop(h(other.cell)), null, "另一个编辑器不认这个浮层")
    assert.equal(liveEditorEscapeOwner(h(cardEl))?.kind, "menu")
    assert.equal(liveSelectionAiEscapeAllowed(h(cardEl)), false, "menu 在 selection-ai 之上")
  } finally { off(); offLayer() }
})
