/**
 * docs/630 §4.7 (design v6, v9–v13, v23; port of design/markdown-wysiwyg/src/table.js): tables stay rendered while
 * editing. Cells are edited in place; a card above the table holds the table tools (and, phase 7, the selection AI
 * row). Cells can be range-selected (drag, Shift+click, Shift+arrows, ⌘A twice); the card then shows the cell tools.
 * Every structural edit rewrites the table source as one transaction; typing in a cell keeps the DOM.
 *
 * Desktop ⌘C/⌘X/⌘V/⌘A/⌘Z never reach the cells (captured by DesktopCommandController, menus go through command
 * targets), so everything they do is exposed as `TableTextApi` (`tableApiAt`) for the live command target and text
 * context adapter (src/lib/desktop/live-commands.ts). The native copy/cut/paste events and the keydown fallbacks stay
 * for plain browsers. Escape layers (cell range → cell editing, fold menu) go through live-escape.ts.
 *
 * Cell text ↔ source (code review 8+3 M1): every rendered cell keeps the source map of its Markdown (`cellMap`, one run
 * per DOM text node). Typing replaces only the changed characters inside the cell's source range (`cellTyped`), and
 * copying a fragment slices the source (`cellSlice`), so escapes, code spans, links and entities are never rewritten.
 * Read-only tables (split right pane, StoryWorkflowPanel) are not editable but their text is selectable; a read-only
 * `TableTextApi` copies the selected range's source (M2).
 */
import { WidgetType, type EditorView } from "@codemirror/view"
import { StateEffect } from "@codemirror/state"
import { syntaxTree } from "@codemirror/language"
import { isolateHistory } from "@codemirror/commands"
import { registerLiveLayer } from "@/lib/desktop/live-escape"
import { liveCanRedo, liveCanUndo, liveRedo, liveUndo } from "../history"
import {
  CELL_FORMAT_KEYS, cellAt, cellClear, cellFormat, cellFormatState, cellHas, cellHtml, cellMap, cellRange, cellSlice, cellTyped, cellWrap, eachCell, isWholeTable, normRange, parseTable, pastedTable,
  rangeRows, rangeTable, renderedIndex, rowCell, runEdge, runOffset, serializeTable, setCell, tableHtml,
  type Align, type CellAdded, type CellFormatKey, type CellMap, type CellRange, type CellTextOp, type RunKind, type TableModel,
} from "./model"
import type { FormatTarget } from "@/components/content/selection-ai/SelectionFormatRow"
import { tablePlacement } from "./placement"

/* ---------- icons and tools (design v6/v10) ---------- */

const svg = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`
type Tool = { id: string; title: string; icon?: string; text?: string } | "sep"
const TOOLS: Tool[] = [
  { id: "align-left", title: "左对齐", icon: svg('<path d="M4 6h16M4 12h10M4 18h13"/>') },
  { id: "align-center", title: "居中", icon: svg('<path d="M4 6h16M7 12h10M5.5 18h13"/>') },
  { id: "align-right", title: "右对齐", icon: svg('<path d="M4 6h16M10 12h10M7 18h13"/>') },
  "sep",
  { id: "row-above", title: "上方插入行", icon: svg('<path d="M8 20V8M4 12l4-4 4 4M16 9v6M13 12h6"/>') },
  { id: "row-below", title: "下方插入行", icon: svg('<path d="M8 4v12M4 12l4 4 4-4M16 9v6M13 12h6"/>') },
  { id: "col-left", title: "左侧插入列", icon: svg('<path d="M14 8H4M8 4 4 8l4 4M17 13v6M14 16h6"/>') },
  { id: "col-right", title: "右侧插入列", icon: svg('<path d="M4 8h10M10 4l4 4-4 4M17 13v6M14 16h6"/>') },
  { id: "transpose", title: "行列互换", icon: svg('<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>') },
  "sep",
  { id: "delete-row", title: "删除行", text: "删除行" },
  { id: "delete-col", title: "删除列", text: "删除列" },
  { id: "delete-table", title: "删除表格", icon: svg('<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6"/>') },
]
const FORMAT_TOOLS: Record<CellFormatKey | "clear", { name: string; icon: string }> = {
  bold: { name: "粗体", icon: '<path d="M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8"/>' },
  italic: { name: "斜体", icon: '<path d="M19 4h-9M14 20H5M15 4 9 20"/>' },
  underline: { name: "下划线", icon: '<path d="M6 4v6a6 6 0 0 0 12 0V4M4 20h16"/>' },
  strike: { name: "删除线", icon: '<path d="M16 4H9a3 3 0 0 0-2.83 4"/><path d="M14 12a4 4 0 0 1 0 8H6M4 12h16"/>' },
  code: { name: "行内代码", icon: '<path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/>' },
  highlight: { name: "高亮", icon: '<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>' },
  math: { name: "行内公式", icon: '<path d="M18 7V5a1 1 0 0 0-1-1H6.5a.5.5 0 0 0-.4.8l4.5 6a2 2 0 0 1 0 2.4l-4.5 6a.5.5 0 0 0 .4.8H17a1 1 0 0 0 1-1v-2"/>' },
  clear: { name: "清除格式", icon: '<path d="M21 21H8a2 2 0 0 1-1.42-.59l-4-4a2 2 0 0 1 0-2.82l10-10a2 2 0 0 1 2.83 0l6 6a2 2 0 0 1 0 2.82L12.83 21M5.08 11.09l8.83 8.83"/>' },
}
/** Narrow editors fold top-row tools into ⋯ in this order (v9 table tools, v10 cell tools). */
export const TABLE_FOLD = {
  table: ["transpose", "delete-col", "delete-row", "col-left", "col-right", "row-above", "row-below"],
  range: ["fmt-math", "fmt-code", "fmt-underline", "fmt-highlight", "delete-col", "delete-row", "align-right", "align-center", "align-left"],
}

/**
 * docs/630 §4.6 (phase 7): per editor view, builds the selection AI row shown under the table tools. `target` gives the
 * AI target at click time; `refit` lays the card out again once the row has rendered.
 */
export const tableAiRows = new WeakMap<EditorView, { create(target: () => TableAiTarget, refit: () => void): HTMLElement; remove(el: HTMLElement): void }>()
/** CodeMirror positions: `text` is the raw source of the text selected in one cell; `table` and `cells` the whole
 * table (`cells` also the selected cells as table rows). */
export interface TableAiTarget { type: "text" | "table" | "cells"; from: number; to: number; text: string; range?: CellRange; rows?: string }
/** docs/630 WYS-12 (v13): text selected inside a cell — the text card's target, rects and format operations. */
export interface CellTextContext { target(): TableAiTarget; rects(): DOMRect[]; format: FormatTarget; reselect(): void; collapse(): void }
/** Per editor view: shows / hides the text + AI card under text selected in a cell (set by the selection AI layer). */
export const tableTextTools = new WeakMap<EditorView, { show(ctx: CellTextContext): void; hide(): void }>()

/* ---------- comment anchors inside cells (code review phases 4–6 M1, as the old preview) ---------- */

/** CodeMirror ranges of the comment anchors of a view (live/comments.ts keeps them current). */
const tableAnchors = new WeakMap<EditorView, { id: string; from: number; to: number }[]>()
const painters = new WeakMap<HTMLElement, () => void>()
export function setTableCommentAnchors(view: EditorView, anchors: { id: string; from: number; to: number }[]) {
  tableAnchors.set(view, anchors)
  for (const wrap of view.contentDOM.querySelectorAll<HTMLElement>(".cm-md-table-wrap")) painters.get(wrap)?.()
}
const ANCHOR = "mark.text-comment-anchor"
/** The element a text node belongs to for formatting (comment marks are not formats). */
const formatParent = (n: Node) => { let p = n.parentNode; while (p instanceof Element && p.matches(ANCHOR)) p = p.parentNode; return p }

/* ---------- cell DOM ↔ source map ---------- */

/** The DOM's own entity decoder (the map must match the text the browser shows). */
let decoder: HTMLTextAreaElement | null = null
const decode = (entity: string) => { decoder ??= document.createElement("textarea"); decoder.innerHTML = entity; return decoder.value }
const nb = (s: string) => s.replace(/\u00a0/g, " ")
/** Non-empty text nodes of a cell, in order. */
function textNodes(el: HTMLElement): Text[] {
  const out: Text[] = [], walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  for (let n = walk.nextNode(); n; n = walk.nextNode()) if ((n as Text).data) out.push(n as Text)
  return out
}
/** A cell's Markdown (`md`, untrimmed while typing), its map and the DOM text nodes of each run (a comment mark
 * splits a run into several nodes). */
interface CellBind { md: string; map: CellMap; nodes: Text[][]; breaks: HTMLBRElement[] }
const binds = new WeakMap<HTMLElement, CellBind>()
/** Pairs the cell's text nodes with the map of `md`; false when the DOM does not show exactly that text. */
function bindCell(el: HTMLElement, md: string): boolean {
  const map = cellMap(md, decode), nodes = textNodes(el), groups: Text[][] = []
  let k = 0
  for (const run of map.runs) {
    const group: Text[] = []
    let text = ""
    while (text.length < run.text.length && k < nodes.length) { group.push(nodes[k]); text += nodes[k].data; k++ }
    if (nb(text) !== nb(run.text)) return false
    groups.push(group)
  }
  if (k !== nodes.length) return false
  // Empty contenteditables can have a browser-created placeholder <br>.
  const breaks = map.breaks.length ? [...el.querySelectorAll("br")] : []
  if (breaks.length !== map.breaks.length) return false
  binds.set(el, { md, map, nodes: groups, breaks }); return true
}
/** Comment anchors over a cell, as rendered-text ranges (`cellStart`: the cell content's CodeMirror position). */
function cellAnchors(view: EditorView, el: HTMLElement, cellStart: number) {
  const b = binds.get(el), list = tableAnchors.get(view)
  if (!b || !list?.length) return []
  const end = cellStart + b.md.length, out: { id: string; a: number; b: number }[] = []
  for (const t of list) {
    if (t.to <= cellStart || t.from >= end) continue
    const a = renderedIndex(b.map, Math.max(0, t.from - cellStart)), z = renderedIndex(b.map, Math.min(b.md.length, t.to - cellStart))
    if (z > a) out.push({ id: t.id, a, b: z })
  }
  return out
}
/** Wraps rendered-text range [a, b) of a cell in a comment mark (text nodes split at the ends). */
function wrapRange(el: HTMLElement, a: number, b: number, id: string) {
  let at = 0
  for (const n of textNodes(el)) {
    const len = n.data.length, s = Math.max(a, at), e = Math.min(b, at + len)
    if (e > s) {
      let node = n
      if (s > at) node = node.splitText(s - at)
      if (e < at + len) node.splitText(e - s)
      const mark = document.createElement("mark"); mark.className = "text-comment-anchor"; mark.dataset.threadId = id
      node.replaceWith(mark); mark.append(node)
    }
    at += len
  }
}
/** Draws a cell's comment marks again (old marks removed); the binding is redone over the split nodes. True when the
 * cell's DOM changed (its text nodes were replaced: a selection in it must be restored). */
function paintCell(view: EditorView, el: HTMLElement, cellStart: number | null): boolean {
  const b = binds.get(el)
  if (!b) return false
  const old = [...el.querySelectorAll(ANCHOR)]
  const next = cellStart === null ? [] : cellAnchors(view, el, cellStart)
  const key = JSON.stringify(next)
  if (!old.length && !next.length) return false
  if (el.dataset.anchors === key && old.length) return false
  for (const m of old) m.replaceWith(...m.childNodes)
  el.normalize()
  for (const x of next) wrapRange(el, x.a, x.b, x.id)
  el.dataset.anchors = key
  if (!bindCell(el, b.md)) { el.innerHTML = cellHtml(b.md); bindCell(el, b.md); for (const x of next) wrapRange(el, x.a, x.b, x.id); bindCell(el, b.md) }
  return true
}
function renderCell(el: HTMLElement, md: string) { el.innerHTML = cellHtml(md); delete el.dataset.anchors; bindCell(el, md) }
function cellPrefix(el: HTMLElement, node: Node, offset: number) {
  const r = document.createRange(); r.selectNodeContents(el); r.setEnd(node, offset); return r
}
/** Rendered-text offset of a DOM boundary inside a cell. */
function textIndex(el: HTMLElement, node: Node, offset: number) {
  return cellPrefix(el, node, offset).toString().length
}
/** Cell-source offset of rendered-text offset `index` (a selection start or end). */
function mdOffset(el: HTMLElement, index: number, side: "start" | "end") {
  const map = binds.get(el)?.map
  if (!map?.runs.length) return side === "start" ? 0 : map?.md.length ?? 0
  let acc = 0
  for (let i = 0; i < map.runs.length; i++) {
    const len = map.runs[i].text.length
    if (side === "start" ? index < acc + len : index <= acc + len) return runOffset(map, i, index - acc, side)
    acc += len
  }
  return runOffset(map, map.runs.length - 1, map.runs[map.runs.length - 1].text.length, side)
}
/** Text offsets alone cannot distinguish either side of a <br>. Keep the
 * source boundary between the last break in the DOM prefix and the next. */
function mdBoundary(el: HTMLElement, node: Node, offset: number, side: "start" | "end") {
  const binding = binds.get(el)
  if (!binding || !el.contains(node)) return side === "start" ? 0 : binding?.md.length ?? 0
  const prefix = cellPrefix(el, node, offset)
  let at = mdOffset(el, prefix.toString().length, side)
  for (const [i, br] of binding.breaks.entries()) {
    if (!el.contains(br)) continue
    const [from, to] = binding.map.breaks[i]
    if (prefix.comparePoint(br, 0) > 0) return Math.min(at, from)
    at = Math.max(at, to)
  }
  return at
}
const mdRange = (el: HTMLElement, r: Range) => ({
  a: mdBoundary(el, r.startContainer, r.startOffset, "start"),
  b: mdBoundary(el, r.endContainer, r.endOffset, "end"),
})
/** Caret at rendered-text offset `index` of a cell (the end of the earlier node at a boundary). */
function placeCaret(el: HTMLElement, index: number) {
  let left = index
  for (const n of textNodes(el)) {
    if (left <= n.data.length) { const r = document.createRange(); r.setStart(n, left); r.collapse(true); const s = getSelection(); s?.removeAllRanges(); s?.addRange(r); return }
    left -= n.data.length
  }
  placeEnd(el)
}
function caretIndex(el: HTMLElement) {
  const s = getSelection()
  return s?.rangeCount && el.contains(s.anchorNode) ? textIndex(el, s.anchorNode!, s.anchorOffset) : el.textContent?.length ?? 0
}
const kindOf = (n: Node): RunKind => n.parentElement?.closest("code") ? "code" : n.parentElement?.closest("span.math") ? "math" : "text"
/** The cell's Markdown after the browser changed its DOM (typing, IME, paste, delete): only the changed text is
 * replaced in the source (`cellTyped`). Null when the cell has no map. */
function typedMarkdown(el: HTMLElement): string | null {
  const b = binds.get(el)
  if (!b) return null
  const nodes = textNodes(el), runOf = new Map<Text, number>()
  b.nodes.forEach((group, i) => group.forEach(n => runOf.set(n, i)))
  const now = b.nodes.map(group => group.map(n => (n.isConnected && el.contains(n) ? n.data : "")).join(""))
  const added: CellAdded[] = []
  nodes.forEach((n, i) => {
    if (runOf.has(n)) return
    // A new text node on a previously empty line belongs on its own side
    // of the break, even when a text run exists on the preceding line.
    const before = n.previousSibling instanceof HTMLBRElement ? b.breaks.indexOf(n.previousSibling) : -1
    const after = n.nextSibling instanceof HTMLBRElement ? b.breaks.indexOf(n.nextSibling) : -1
    if (before >= 0 || after >= 0) {
      const at = before >= 0 ? b.map.breaks[before][1] : b.map.breaks[after][0]
      added.push({ at, text: n.data, kind: kindOf(n) })
      return
    }
    let prev: Text | undefined, next: Text | undefined
    for (let j = i - 1; j >= 0 && !prev; j--) if (runOf.has(nodes[j])) prev = nodes[j]
    for (let j = i + 1; j < nodes.length && !next; j++) if (runOf.has(nodes[j])) next = nodes[j]
    const at = prev ? runEdge(b.map, runOf.get(prev)!, "after", formatParent(prev) !== formatParent(n))
      : next ? runEdge(b.map, runOf.get(next)!, "before", formatParent(next) !== formatParent(n)) : b.map.md.length
    added.push({ at, text: n.data, kind: kindOf(n) })
  })
  const removed = b.breaks.flatMap((br, i) => el.contains(br) ? [] : [i])
  return cellTyped(b.map, now, added, removed)
}
/** Source of the selected part of one cell (formats around a fragment included). */
function cellRangeSource(el: HTMLElement, r: Range) {
  const map = binds.get(el)?.map
  if (!map) return el.textContent ?? ""
  const { a, b } = mdRange(el, r)
  return cellSlice(map, a, b)
}

/* ---------- the text API (desktop command target, text context adapter) ---------- */

export interface TableTextApi {
  readonly view: EditorView
  readonly wrap: HTMLElement
  /** A cell of this table, or anything in it while cells are range-selected. */
  owns(target: HTMLElement): boolean
  editable(): boolean
  ranging(): boolean
  /** Identity of the table source, the cell range and the text selection in a cell (menus check it is unchanged). */
  identity(): string
  /** Range: the standalone table; else the selected cell text (Markdown). */
  selectedText(): string
  /** What copy writes: range → Markdown table + HTML; else the selected cell text. Null when nothing is selected. */
  content(): { text: string; html?: string } | null
  /** Cut / delete: clears the selected cells, or deletes the selected cell text. */
  remove(): void
  paste(text: string, plain: boolean): void
  /** First ⌘A: the cell's text; second (or in an empty cell): the whole table. */
  selectAll(): void
  undo(): void
  redo(): void
  canUndo(): boolean
  canRedo(): boolean
  /** Focuses the anchor / focused cell again with its selection (after a menu). */
  restore(): void
}
const apis = new WeakMap<HTMLElement, TableTextApi>()
export function tableApiAt(target: Element | null | undefined): TableTextApi | null {
  const wrap = target?.closest?.(".cm-md-table-wrap") as HTMLElement | null | undefined
  return wrap ? apis.get(wrap) ?? null : null
}
/** The table of `view` holding the whole DOM selection (read-only views select table text natively), or null. */
export function tableApiForSelection(view: EditorView): TableTextApi | null {
  const s = getSelection()
  if (!s?.rangeCount || s.isCollapsed) return null
  const el = (n: Node | null) => (n instanceof Element ? n : n?.parentElement) ?? null
  const a = tableApiAt(el(s.anchorNode)), b = tableApiAt(el(s.focusNode))
  return a && a === b && a.view === view && view.contentDOM.contains(a.wrap) ? a : null
}

/* ---------- pending focus / range after a rebuild (per view) ---------- */

/** `text` / `caret`: the cell's text and caret before an undo or redo (the caret goes to the changed spot). `point`: a
 * mouse press to finish on the rebuilt table (caret at that point; `drag`: a cell range may follow, fourth review N1).
 * `at`: the caret offset the cell had when it took focus (Tab, programmatic focus; fifth review S-b). */
interface Pending { from: number; row: number; col: number; range?: CellRange; text?: string; caret?: number; point?: { x: number; y: number }; drag?: boolean; at?: number }
const pendings = new WeakMap<EditorView, Pending>()
/** The rebuilt table's pending restore, run at once by a split-table handoff (otherwise on the next frame). */
const restorers = new WeakMap<EditorView, () => void>()
/** Sixth review S-d: a right click handed over during a composition; its context menu waits for the rebuilt cell. */
interface MenuReplay { x: number; y: number; caught: boolean; restored: boolean; sent: boolean }
const menuReplays = new WeakMap<EditorView, MenuReplay>()
/**
 * Opens a held-back context menu again at its point (sixth review S-d). Seventh review S-e: whichever path gets there
 * first sends it exactly once — the rebuilt cell's restore, a restore that cannot focus a cell, or the 1 s fallback —
 * so a held-back right click never disappears without a trace.
 */
function replayMenu(replay: MenuReplay, fallback: Element) {
  if (replay.sent) return
  replay.sent = true; replay.restored = true
  // The text context menu adapter captures by target, not by coordinates: a hit outside `fallback` opens no menu at
  // all (eighth review suggestion 1, ninth review S-i), so the fallback element is used unless the hit lies in it.
  const hit = document.elementFromPoint(replay.x, replay.y)
  ;(hit && fallback.contains(hit) ? hit : fallback).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: replay.x, clientY: replay.y, button: 2, view: window }))
}
/**
 * Fifth review N3 / S-b: a cell of a split table is about to take focus (decorations.ts marks the editor unfocused, so
 * the whole table renders in the same transaction).
 */
export const cellFocusEffect = StateEffect.define<null>()
/** docs/630 §4.9 md.table: focus a cell of the table that will render at `from` (row -1 = header). */
export function focusTableCell(view: EditorView, from: number, row: number, col: number) { pendings.set(view, { from, row, col }) }

/** End of the source table that starts at `from` (its last line's end), or -1. */
function fullTableEnd(view: EditorView, from: number) {
  for (let n: ReturnType<typeof syntaxTree>["topNode"] | null = syntaxTree(view.state).resolveInner(from, 1); n; n = n.parent)
    if (n.name === "Table") return view.state.doc.lineAt(n.to).to
  return -1
}
/** Minimal change between two strings (common prefix / suffix), so one cell edit is one small change. */
function diff(before: string, after: string) {
  let a = 0
  const max = Math.min(before.length, after.length)
  while (a < max && before.charCodeAt(a) === after.charCodeAt(a)) a++
  let b = 0
  while (b < max - a && before.charCodeAt(before.length - 1 - b) === after.charCodeAt(after.length - 1 - b)) b++
  return { from: a, to: before.length - b, insert: after.slice(a, after.length - b) }
}

function placeEnd(el: HTMLElement) {
  const r = document.createRange(); r.selectNodeContents(el); r.collapse(false)
  const s = getSelection(); s?.removeAllRanges(); s?.addRange(r)
}
/** True when the caret is on the first (dir -1) or last (dir 1) visual line of the cell. */
function caretAtEdge(el: HTMLElement, dir: -1 | 1) {
  const s = getSelection(); if (!s?.rangeCount) return true
  const caret = s.getRangeAt(0).getBoundingClientRect(), box = el.getBoundingClientRect()
  if (!caret.height) return true
  return dir < 0 ? caret.top - box.top < caret.height : box.bottom - caret.bottom < caret.height
}

export class TableWidget extends WidgetType {
  constructor(readonly source: string, readonly from: number, readonly readOnly: boolean) { super() }
  eq(o: TableWidget) { return o.source === this.source && o.from === this.from && o.readOnly === this.readOnly }
  get estimatedHeight() { return 24 + 34 * this.source.split("\n").filter(l => l.trim()).length }
  /** Keep the live DOM while the author types in a cell (the new source is what the DOM shows), or when only the
   * table's position moved: the DOM depends on the source and read-only state alone. */
  updateDOM(dom: HTMLElement) {
    const st = states.get(dom)
    if (!st) return false
    if (st.typing === this.source || (st.widget.source === this.source && st.widget.readOnly === this.readOnly)) {
      st.widget = this; st.typing = null; st.refresh(); return true
    }
    return false
  }
  ignoreEvent() { return true }
  destroy(dom: HTMLElement) { states.get(dom)?.cleanup() }
  toDOM(view: EditorView) { return buildTable(this, view) }
}

interface TableState { widget: TableWidget; typing: string | null; refresh(): void; cleanup(): void }
const states = new WeakMap<HTMLElement, TableState>()

function buildTable(initial: TableWidget, view: EditorView): HTMLElement {
  const wrap = document.createElement("div"); wrap.className = "cm-md-table-wrap"; wrap.setAttribute("data-live-widget", "")
  const st: TableState = { widget: initial, typing: null, refresh: () => { refresh(); painters.get(wrap)?.() }, cleanup: () => cleanup() }
  states.set(wrap, st)
  const widget = () => st.widget
  const ro = initial.readOnly
  const model = parseTable(initial.source), width = model.header.length

  const table = document.createElement("table"); table.className = "cm-md-table"
  /** [row + 1][col] cell elements; only the header's columns render (GFM). */
  const cells: HTMLElement[][] = []
  ;[model.header, ...model.rows].forEach((row, r) => {
    const tr = table.insertRow(); cells.push([])
    for (let c = 0; c < width; c++) {
      const cell = document.createElement(r === 0 ? "th" : "td")
      // Read-only cells carry no contenteditable attribute: they stay non-editable (the content is) and selectable.
      if (!ro) cell.contentEditable = "true"
      cell.spellcheck = false
      renderCell(cell, row[c] ?? ""); cell.style.textAlign = model.align[c] ?? ""
      cell.dataset.row = String(r - 1); cell.dataset.col = String(c)
      tr.appendChild(cell); cells[r].push(cell)
    }
  })
  wrap.append(table)
  const cellOf = (node: EventTarget | Node | null) => {
    const el = (node instanceof Element ? node : (node as Node | null)?.parentElement)?.closest?.("th,td") as HTMLElement | null
    return el && table.contains(el) ? el : null
  }
  /* Comment anchors inside cells: drawn now, after each anchor update, and when the table moves. The focused cell is
     drawn with its caret / selection kept (by rendered-text position), except during an IME composition. */
  const cellStart = (el: HTMLElement) => { const w = widget(), span = cellRange(w.source, +el.dataset.row!, +el.dataset.col!); return span ? w.from + span[0] : null }
  const paint = () => {
    for (const el of cells.flat()) {
      if (el !== document.activeElement) { paintCell(view, el, cellStart(el)); continue }
      if (composing) continue
      const sel = getSelection(), r = sel?.rangeCount ? sel.getRangeAt(0) : null
      const keep = r && el.contains(r.startContainer) && el.contains(r.endContainer) ? [textIndex(el, r.startContainer, r.startOffset), textIndex(el, r.endContainer, r.endOffset)] : null
      // Restore whenever the DOM changed: removing a mark (the anchor left the cell) also replaces the text nodes the
      // caret was in (re-review N2).
      if (paintCell(view, el, cellStart(el)) && keep) {
        const p = pointAt(el, keep[0], "start"), q = pointAt(el, keep[1], keep[1] > keep[0] ? "end" : "start")
        const range = document.createRange(); range.setStart(p[0], p[1]); range.setEnd(q[0], q[1])
        const was = restoring; restoring = true
        try { select(range) } finally { restoring = was }
      }
    }
  }
  painters.set(wrap, paint)
  paint()
  table.addEventListener("focusout", e => { const el = cellOf(e.target); if (el) paintCell(view, el, cellStart(el)) })
  if (ro) { buildReadOnly(wrap, cells, widget, view, cellOf); st.refresh = () => paint(); st.cleanup = () => { painters.delete(wrap) }; return wrap }

  /* ---- card: top row (table tools / cell tools), AI row slot (phase 7) ---- */
  const bar = document.createElement("div"); bar.className = "cm-md-table-bar stacked"; bar.setAttribute("aria-label", "表格与 AI 工具栏")
  const button = (id: string, title: string, html: string, text: boolean, run: (id: string) => void) => {
    const b = document.createElement("button"); b.type = "button"; b.dataset.tool = id; b.title = title; b.setAttribute("aria-label", title); b.innerHTML = html
    if (text) b.classList.add("text")
    b.addEventListener("mousedown", e => e.preventDefault())
    b.addEventListener("click", () => run(id))
    return b
  }
  const sep = () => { const s = document.createElement("span"); s.className = "cm-md-table-sep"; return s }
  const tools = document.createElement("div"); tools.className = "cm-md-table-tools"; tools.setAttribute("role", "toolbar"); tools.setAttribute("aria-label", "表格工具栏")
  for (const t of TOOLS) tools.append(t === "sep" ? sep() : button(t.id, t.title, t.icon ?? t.text!, !!t.text, run))
  ;[...tools.children].forEach((el, i) => { (el as HTMLElement).dataset.order = String(i) })
  bar.append(tools)
  wrap.prepend(bar)
  let rangeTools: HTMLElement | null = null
  const buildRangeTools = () => {
    const row = document.createElement("div"); row.className = "cm-md-table-tools cm-md-range-tools"; row.setAttribute("role", "toolbar"); row.setAttribute("aria-label", "单元格工具栏")
    for (const key of [...CELL_FORMAT_KEYS, "clear"] as const) row.append(button("fmt-" + key, FORMAT_TOOLS[key].name, svg(FORMAT_TOOLS[key].icon), false, runRange))
    row.append(sep())
    for (const id of ["align-left", "align-center", "align-right"]) { const t = TOOLS.find(x => x !== "sep" && x.id === id) as Exclude<Tool, "sep">; row.append(button(id, t.title + "（所选列）", t.icon!, false, runRange)) }
    row.append(sep())
    row.append(button("delete-row", "删除所选行", "删除行", true, runRange), button("delete-col", "删除所选列", "删除列", true, runRange))
    row.append(button("delete-table", "删除表格", (TOOLS.find(x => x !== "sep" && x.id === "delete-table") as { icon: string }).icon, false, runRange))
    ;[...row.children].forEach((el, i) => { (el as HTMLElement).dataset.order = String(i) })
    return row
  }
  const top = () => range ? (rangeTools ??= buildRangeTools()) : tools
  const showTop = () => { const want = top(), cur = bar.firstElementChild!; if (cur !== want) cur.replaceWith(want); refresh(); fit() }

  /* ---- AI row (phase 7 supplies tableAiRows); the target is the selected cell text, cells, or the whole table ---- */
  let divider: HTMLElement | null = null
  const aiTarget = (): TableAiTarget => {
    const w = widget(), all: TableAiTarget = { type: "table", from: w.from, to: w.from + w.source.length, text: w.source }
    if (range) {
      const t = current()
      // The selected cells go to the AI as table rows (docs/630 §4.6 shape "cells").
      if (isWholeTable(t, range)) return all
      const rows = rangeRows(t, range)
      return { ...all, type: "cells", text: rows, rows, range: { ...range } }
    }
    const text = cellTextTarget()
    return text ?? all
  }
  const mountAi = () => {
    const aiRow = tableAiRows.get(view); if (!aiRow) return
    if (!divider) { divider = document.createElement("div"); divider.className = "sai-divider"; bar.append(divider) }
    const old = bar.querySelector<HTMLElement>(":scope > .sai-toolbar")
    if (old) { old.remove(); aiRow.remove(old) }
    divider.after(aiRow.create(aiTarget, () => { if (bar.isConnected) fit() }))
    fit()
  }

  /* ---- narrow editors: fold top-row tools into ⋯ so the card stays inside the editor ---- */
  let foldBtn: HTMLButtonElement | null = null, foldMenu: HTMLElement | null = null
  const fit = () => {
    for (const b of [...(foldMenu?.querySelectorAll<HTMLElement>("button") ?? [])]) {
      const home = bar.querySelector(`[data-slot="${b.dataset.tool}"]`)
      if (home) { b.className = b.dataset.cls ?? ""; b.removeAttribute("role"); b.removeAttribute("data-variant"); b.removeAttribute("data-disabled"); b.querySelector("span.mlabel")?.remove(); if (b.dataset.textLabel) b.textContent = b.dataset.textLabel; home.replaceWith(b) }
    }
    foldBtn?.remove(); foldMenu?.remove(); foldBtn = foldMenu = null
    const row = top(), ai = bar.querySelector<HTMLElement>(":scope > .sai-toolbar"), editor = view.dom.getBoundingClientRect()
    if (!row.isConnected || !editor.width) return
    row.style.width = "max-content"; if (ai) ai.style.width = "max-content"
    const aiW = ai ? Math.ceil(ai.getBoundingClientRect().width) : 0, rowW = Math.ceil(row.getBoundingClientRect().width)
    const cs = getComputedStyle(bar), border = (parseFloat(cs.borderLeftWidth) || 0) + (parseFloat(cs.borderRightWidth) || 0)
    const cardW = Math.min(Math.max(aiW, rowW), Math.floor(editor.width - 6 - border))
    row.style.width = cardW + "px"; if (ai) { ai.style.width = cardW + "px"; ai.classList.toggle("fill", cardW > aiW) }
    const over = () => {
      const gap = parseFloat(getComputedStyle(row).columnGap) || 0, shown = [...row.children].filter(el => !(el as HTMLElement).hidden && getComputedStyle(el).display !== "none")
      let used = gap * Math.max(0, shown.length - 1) + 8
      for (const el of shown) { const m = getComputedStyle(el); used += el.getBoundingClientRect().width + parseFloat(m.marginLeft) + parseFloat(m.marginRight) }
      return used > cardW + 0.5
    }
    for (const id of TABLE_FOLD[range ? "range" : "table"]) {
      if (!over()) break
      const b = row.querySelector<HTMLButtonElement>(`:scope > [data-tool="${id}"]`); if (!b) continue
      if (!foldBtn) {
        foldBtn = document.createElement("button"); foldBtn.type = "button"; foldBtn.className = "cm-md-table-more"
        foldBtn.title = range ? "更多单元格操作" : "更多表格操作"; foldBtn.setAttribute("aria-label", foldBtn.title); foldBtn.setAttribute("aria-haspopup", "menu")
        foldBtn.innerHTML = svg('<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>')
        foldBtn.addEventListener("mousedown", e => e.preventDefault())
        foldBtn.addEventListener("click", () => { foldMenu?.classList.toggle("open"); foldBtn?.setAttribute("aria-expanded", String(!!foldMenu?.classList.contains("open"))) })
        foldMenu = document.createElement("div"); foldMenu.className = "sai-menu cm-md-table-menu ui-menu"; foldMenu.setAttribute("role", "menu")
        row.append(foldBtn); bar.append(foldMenu)
      }
      const slot = document.createElement("span"); slot.dataset.slot = id; slot.hidden = true
      b.replaceWith(slot); b.dataset.cls = b.className; b.className = "sai-menu-item cm-md-table-mitem ui-menu-item"; b.setAttribute("role", "menuitem")
      if (id.startsWith("delete-")) b.setAttribute("data-variant", "destructive")
      if (b.disabled) b.setAttribute("data-disabled", "")
      if (b.dataset.cls.includes("text")) { b.dataset.textLabel = b.textContent ?? ""; b.textContent = "" }
      b.insertAdjacentHTML("beforeend", `<span class="mlabel">${b.title}</span>`)
      foldMenu!.prepend(b)
    }
    if (foldMenu) {
      [...foldMenu.children].sort((a, b) => +(a as HTMLElement).dataset.order! - +(b as HTMLElement).dataset.order!).forEach(el => foldMenu!.append(el))
      const firstDestructive = foldMenu.querySelector<HTMLElement>('button[data-variant="destructive"]')
      if (firstDestructive?.previousElementSibling) {
        const separator = document.createElement("div"); separator.className = "ui-menu-separator"; separator.setAttribute("role", "separator")
        foldMenu.insertBefore(separator, firstDestructive)
      }
    }
    for (const el of row.querySelectorAll<HTMLElement>(".cm-md-table-sep")) {
      let n = el.nextElementSibling as HTMLElement | null; while (n?.hidden) n = n.nextElementSibling as HTMLElement | null
      let p = el.previousElementSibling as HTMLElement | null; while (p?.hidden) p = p.previousElementSibling as HTMLElement | null
      el.style.display = !n || !p || n.classList.contains("cm-md-table-sep") || n === foldBtn ? "none" : ""
    }
    place()
  }

  /* ---- v23 placement: above the table, or at the selected cell (table/placement.ts) ---- */
  const place = () => {
    if (getComputedStyle(bar).display === "none") return
    bar.style.top = ""; bar.style.bottom = ""; bar.style.left = ""; bar.classList.remove("at-cell")
    bar.removeAttribute("data-placement")
    const pos = range ? { row: range.r0, col: range.c0 } : at()
    const visible = view.scrollDOM.getBoundingClientRect(), wr = wrap.getBoundingClientRect(), editor = view.dom.getBoundingClientRect()
    const card = bar.getBoundingClientRect(), head = table.rows[0].getBoundingClientRect()
    const cell = pos ? cells[pos.row + 1]?.[pos.col]?.getBoundingClientRect() : null
    const p = tablePlacement({
      anchorRow: pos && cell ? pos.row : null, header: head, cardDefaultTop: card.top, cell: cell ?? head,
      view: visible, cardHeight: bar.offsetHeight, cardWidth: card.width, tableLeft: wr.left, editor,
    })
    bar.dataset.placement = p.mode
    if (p.mode !== "table") { bar.style.bottom = "auto"; bar.style.top = Math.round(p.top - wr.top) + "px"; bar.classList.add("at-cell") }
    bar.style.left = Math.round(p.left - wr.left) + "px"
  }
  let placeFrame = 0
  const placeSoon = () => { cancelAnimationFrame(placeFrame); placeFrame = requestAnimationFrame(place) }
  const onScroll = () => { if (wrap.matches(":focus-within")) placeSoon() }
  view.scrollDOM.addEventListener("scroll", onScroll, { passive: true })

  /* ---- v10 cell range ---- */
  let range: CellRange | null = null, drag: { row: number; col: number } | null = null, rangeBox: HTMLElement | null = null
  /** The press point of a handed-over drag (no native text drag to extend; sixth review N4). */
  let dragAnchor: { node: Node; offset: number } | null = null
  const paintRange = () => {
    table.classList.toggle("ranging", !!range)
    table.classList.toggle("whole", !!range && isWholeTable(current(), range))
    cells.forEach((row, i) => row.forEach((el, c) => {
      const r = i - 1
      el.classList.toggle("in-range", !!range && r >= range.r0 && r <= range.r1 && c >= range.c0 && c <= range.c1)
    }))
    if (!range) { rangeBox?.remove(); rangeBox = null; return }
    if (!rangeBox) { rangeBox = document.createElement("div"); rangeBox.className = "cm-md-range-box"; rangeBox.setAttribute("aria-hidden", "true"); wrap.appendChild(rangeBox) }
    const w = wrap.getBoundingClientRect(), a = cells[range.r0 + 1][range.c0].getBoundingClientRect(), b = cells[range.r1 + 1][range.c1].getBoundingClientRect()
    Object.assign(rangeBox.style, { left: a.left - w.left + "px", top: a.top - w.top + "px", width: b.right - a.left + "px", height: b.bottom - a.top + "px" })
  }
  /** v12: the anchor cell's text stays selected (invisible) so browsers keep the copy command and key events. */
  const holdSelection = () => {
    if (!range) return
    const el = cells[range.ar + 1][range.ac], s = getSelection(), r = document.createRange()
    r.selectNodeContents(el); if (!el.textContent) r.collapse(true)
    s?.removeAllRanges(); s?.addRange(r)
  }
  const setRange = (r: { ar: number; ac: number; fr: number; fc: number } | null) => {
    const was = !!range
    range = r ? normRange(r) : null
    if (range) holdSelection()
    paintRange()
    if (was !== !!range) { foldMenu?.classList.remove("open"); showTop() } else { refresh(); place() }
  }
  const wholeRange = () => ({ ar: -1, ac: 0, fr: cells.length - 2, fc: width - 1 })
  /** Cell under (x, y), clamped to the table so a drag past its edge reaches the outer row/column. */
  const cellAtPoint = (x: number, y: number) => {
    const rows = [...table.rows]; let r = 0
    rows.forEach((tr, i) => { if (tr.getBoundingClientRect().top <= y) r = i })
    let c = 0; [...rows[0].cells].forEach((td, i) => { if (td.getBoundingClientRect().left <= x) c = i })
    return { row: r - 1, col: c }
  }
  /* ---- split table handoff (fourth review N1, fifth review N3 / S-b) ----
     This widget may hold only the rows above the cursor's source lines (decorations.ts, the table's last lines). A cell
     taking focus leaves the text, so the whole table renders and this DOM is rebuilt, which took the focused cell
     away. Every way into a cell (mouse with any button, Tab / Shift+Tab, programmatic focus) hands over instead: the
     whole table renders in one synchronous transaction, then the rebuilt table focuses the same cell at once (caret
     at the press point; a cell range drag may follow). A cell never edits a part of the table. */
  const isSplit = () => !view.state.readOnly && fullTableEnd(view, widget().from) > widget().from + widget().source.length
  const handoff = (p: Pending, button = -1) => {
    pendings.set(view, p)
    // An input method composition in the text: rebuilding the DOM under it breaks CodeMirror's composition tracking.
    // Leave the text instead (the browser commits the composition); the table renders whole once CodeMirror reports
    // the focus change, and the rebuilt table restores the cell on the next frame. A right click's context menu would
    // open on the old cell and be cancelled by that restore: it is held back and opened again on the rebuilt cell
    // (sixth review S-d).
    if (view.composing || view.compositionStarted) {
      if (button === 2 && p.point) {
        const replay: MenuReplay = { x: p.point.x, y: p.point.y, caught: false, restored: false, sent: false }
        menuReplays.set(view, replay)
        // Seventh review S-e, eighth review suggestions 1 and 2: a held-back menu must never disappear, and must not
        // make the user wait out the whole listener window. Once caught, a short grace period lets the rebuilt cell's
        // restore open it on that cell; after that it opens on whatever is under the point — or on the editor text,
        // which the text context menu adapter accepts by target (a body fallback opens nothing).
        const send = () => { if (replay.caught && !replay.sent) { menuReplays.delete(view); replayMenu(replay, view.contentDOM) } }
        // Ninth review S-h: a restore that is merely slow must still open the menu on the rebuilt cell, so the short
        // fallback only fires when this widget is gone and no restore is registered; otherwise the 1 s fallback covers it.
        const sendIfNoRestore = () => { if (!wrap.isConnected && !restorers.get(view)) send() }
        const hold = (ev: MouseEvent) => {
          window.removeEventListener("contextmenu", hold, true)
          if (replay.restored) return
          ev.preventDefault(); ev.stopImmediatePropagation(); replay.caught = true
          setTimeout(sendIfNoRestore, 150)
        }
        window.addEventListener("contextmenu", hold, true)
        setTimeout(() => { window.removeEventListener("contextmenu", hold, true); send() }, 1000)
      }
      view.contentDOM.blur(); return
    }
    view.dispatch({ effects: cellFocusEffect.of(null) })
    restorers.get(view)?.()
  }
  table.addEventListener("focusin", e => {
    const el = cellOf(e.target)
    if (el && isSplit()) handoff({ from: widget().from, row: +el.dataset.row!, col: +el.dataset.col!, at: caretIndex(el) })
  })
  table.addEventListener("mousedown", e => {
    const el = cellOf(e.target); if (!el) return
    const row = +el.dataset.row!, col = +el.dataset.col!
    // Fourth/fifth review N1, N3: a press with any button on a split table goes through the handoff (a right click's
    // context menu then reads the rebuilt cell, so its commands act on it like the keys and the app menu).
    if (isSplit()) { e.preventDefault(); handoff({ from: widget().from, row, col, point: { x: e.clientX, y: e.clientY }, drag: e.button === 0 && !e.shiftKey }, e.button); return }
    dragAnchor = null
    if (e.button !== 0) return
    if (e.shiftKey) {
      const anchor = range ? { row: range.ar, col: range.ac } : at()
      if (anchor) { e.preventDefault(); setRange({ ar: anchor.row, ac: anchor.col, fr: row, fc: col }); return }
    }
    if (range) setRange(null)
    drag = { row, col }
  })
  const move = (e: MouseEvent) => {
    if (!drag) return
    if (!(e.buttons & 1)) { drag = null; return }
    const p = cellAtPoint(e.clientX, e.clientY)
    if (!range && p.row === drag.row && p.col === drag.col) {
      // Still inside the first cell: normal text selection. After a split-table handoff there is no native drag (the
      // press was prevented), so the selection is extended from the press point here (sixth review N4).
      if (dragAnchor) {
        const cell = cells[drag.row + 1]?.[drag.col], at = document.caretRangeFromPoint?.(e.clientX, e.clientY)
        if (cell && at && cell.contains(at.startContainer)) { e.preventDefault(); getSelection()?.setBaseAndExtent(dragAnchor.node, dragAnchor.offset, at.startContainer, at.startOffset) }
      }
      return
    }
    dragAnchor = null
    e.preventDefault()
    setRange({ ar: drag.row, ac: drag.col, fr: p.row, fc: p.col })
  }
  const up = () => {
    dragAnchor = null
    if (!drag) return
    drag = null
    if (range) { const el = cells[range.ar + 1][range.ac]; if (document.activeElement !== el) el.focus({ preventScroll: true }); holdSelection() }
  }
  document.addEventListener("mousemove", move, true); document.addEventListener("mouseup", up, true)

  /* ---- browser fallbacks: native copy / cut / paste events (desktop uses TableTextApi through command targets) ---- */
  let copyPending = false
  const copyEvent = (e: ClipboardEvent) => {
    if (!range) return
    copyPending = false
    const copied = rangeTable(current(), range)
    e.preventDefault(); e.stopPropagation()
    e.clipboardData?.setData("text/plain", serializeTable(copied)); e.clipboardData?.setData("text/html", tableHtml(copied))
    if (e.type === "cut") clearCells()
  }
  table.addEventListener("copy", copyEvent); table.addEventListener("cut", copyEvent)
  table.addEventListener("paste", e => {
    if (!cellOf(e.target) && !cellOf(document.activeElement)) return
    e.preventDefault(); e.stopPropagation()
    paste(e.clipboardData?.getData("text/plain") ?? "", false)
  })
  // Rich drops and the browser's own formatting commands (⌘B/⌘I in a contenteditable) would write HTML into the cell;
  // cell formats go through the card only (plan §4.9).
  table.addEventListener("beforeinput", e => {
    if (e.inputType.startsWith("format") || e.inputType === "insertParagraph" || e.inputType === "insertLineBreak") { e.preventDefault(); return }
    // Review S6: a cell holds one line. Multi-line text in one input (webContents.insertText) would split the cell's
    // DOM (the browser put the parts in reverse order); its line breaks become a space, as for paste and drop.
    if (e.inputType === "insertText" && e.cancelable && e.data && /[\r\n]/.test(e.data) && cellOf(e.target)) {
      e.preventDefault(); document.execCommand("insertText", false, e.data.replace(/\s*[\r\n]+\s*/g, " "))
    }
  })
  table.addEventListener("drop", e => {
    e.preventDefault()
    const text = e.dataTransfer?.getData("text/plain")
    if (text && cellOf(e.target)) { cellOf(e.target)!.focus(); document.execCommand("insertText", false, text.replace(/\s*[\r\n]+\s*/g, " ")) }
  })

  /* ---- edits ---- */
  const current = () => parseTable(widget().source)
  const at = () => { const el = cellOf(document.activeElement); return el ? { row: +el.dataset.row!, col: +el.dataset.col! } : null }
  const commit = (next: TableModel, focus: { row: number; col: number } | null, typing = false, keepRange?: CellRange) => {
    const w = widget(), source = serializeTable(next)
    if (source === w.source) { if (keepRange) setRange(keepRange); return }
    const d = diff(w.source, source)
    if (typing) st.typing = source
    else if (focus || keepRange) pendings.set(view, { from: w.from, row: focus?.row ?? keepRange!.ar, col: focus?.col ?? keepRange!.ac, range: keepRange })
    else pendings.delete(view)
    view.dispatch({ changes: { from: w.from + d.from, to: w.from + d.to, insert: d.insert }, userEvent: typing ? "input.type" : "input.table" })
  }
  const commitRange = (t: TableModel, r: CellRange = range!) => commit(t, { row: r.ar, col: r.ac }, false, { ...r })
  const clearCells = () => { if (!range) return; const t = current(); eachCell(t, range, (r, c) => setCell(t, r, c, "")); commitRange(t) }
  const focusCell = (row: number, col: number) => { const el = cells[row + 1]?.[col]; if (!el) return false; el.focus(); placeEnd(el); return true }

  function run(id: string) {
    const pos = at() ?? { row: 0, col: 0 }, t = current()
    const blank = () => Array<string>(width).fill("")
    switch (id) {
      case "align-left": case "align-center": case "align-right": {
        const a = id.slice(6) as Exclude<Align, null>; t.align[pos.col] = t.align[pos.col] === a ? null : a; commit(t, pos); break
      }
      case "row-above": if (pos.row < 0) return; t.rows.splice(pos.row, 0, blank()); commit(t, { row: pos.row, col: pos.col }); break
      case "row-below": t.rows.splice(pos.row + 1, 0, blank()); commit(t, { row: pos.row + 1, col: pos.col }); break
      case "col-left": case "col-right": {
        const i = id === "col-left" ? pos.col : pos.col + 1
        t.header.splice(i, 0, ""); t.align.splice(i, 0, null); t.rows.forEach(r => r.splice(i, 0, ""))
        commit(t, { row: pos.row, col: i }); break
      }
      case "transpose": {
        const all = [t.header.slice(0, width), ...t.rows.map(r => r.slice(0, width))], next = all[0].map((_, c) => all.map(r => r[c]))
        commit({ header: next[0], align: next[0].map(() => null), rows: next.slice(1) }, { row: pos.col - 1, col: pos.row + 1 }); break
      }
      case "delete-row": if (pos.row < 0) return; t.rows.splice(pos.row, 1); commit(t, { row: Math.min(pos.row, t.rows.length - 1), col: pos.col }); break
      case "delete-col": {
        if (width <= 1) return
        t.header.splice(pos.col, 1); t.align.splice(pos.col, 1); t.rows.forEach(r => r.splice(pos.col, 1))
        commit(t, { row: pos.row, col: Math.min(pos.col, width - 2) }); break
      }
      case "delete-table": {
        const w = widget(), doc = view.state.doc, end = w.from + w.source.length
        const to = doc.sliceString(end, end + 1) === "\n" ? end + 1 : end
        pendings.delete(view)
        view.dispatch({ changes: { from: w.from, to }, selection: { anchor: w.from }, userEvent: "delete.table" }); view.focus(); break
      }
    }
  }
  const rangeState = () => {
    const t = current(), mds: string[] = []
    eachCell(t, range!, (_r, _c, md) => { if (md) mds.push(md) })
    return { t, mds, cols: Array.from({ length: range!.c1 - range!.c0 + 1 }, (_, i) => t.align[range!.c0 + i] ?? null) }
  }
  function runRange(id: string) {
    if (!range) return
    const { t, mds, cols } = rangeState(), r = range
    if (id.startsWith("fmt-") && id !== "fmt-clear") {
      const key = id.slice(4) as CellFormatKey, on = !(mds.length && mds.every(md => cellHas(md, key)))
      eachCell(t, r, (row, col, md) => setCell(t, row, col, cellWrap(md, key, on))); commitRange(t, r); return
    }
    switch (id) {
      case "fmt-clear": eachCell(t, r, (row, col, md) => setCell(t, row, col, cellClear(md))); commitRange(t, r); return
      case "align-left": case "align-center": case "align-right": {
        const a = id.slice(6) as Exclude<Align, null>, same = cols.every(x => x === a)
        for (let c = r.c0; c <= r.c1; c++) t.align[c] = same ? null : a
        commitRange(t, r); return
      }
      case "delete-row": {
        if (r.r0 < 0) return
        t.rows.splice(r.r0, r.r1 - r.r0 + 1); setRange(null)
        commit(t, { row: Math.min(r.r0, t.rows.length - 1), col: r.c0 }); return
      }
      case "delete-col": {
        if (r.c0 === 0 && r.c1 === width - 1) return
        const n = r.c1 - r.c0 + 1
        t.header.splice(r.c0, n); t.align.splice(r.c0, n); t.rows.forEach(x => x.splice(r.c0, n)); setRange(null)
        commit(t, { row: Math.max(-1, r.r0), col: Math.min(r.c0, width - n - 1) }); return
      }
      case "delete-table": setRange(null); run("delete-table"); return
    }
  }
  /** Pasted text: a Markdown table fills cells from the focused cell (or the range's top-left), adding rows and columns
   * as needed, and the filled area stays range-selected; other text goes into the cell as one line (v11). */
  function paste(text: string, plain: boolean) {
    const pasted = plain ? null : pastedTable(text)
    if (!pasted) {
      if (range) { const a = cells[range.ar + 1][range.ac]; setRange(null); a.focus(); placeEnd(a) }
      const el = cellOf(document.activeElement); if (!el) return
      const line = text.replace(/\s*[\r\n]+\s*/g, " ")
      // The input event this fires commits as a paste: its own undo step (code review 8+3 S5, plan §4.7).
      if (line) { pasting = true; try { document.execCommand("insertText", false, line) } finally { pasting = false } }
      return
    }
    const t = current(), focused = at(), start = range ? { row: range.r0, col: range.c0 } : focused ?? { row: -1, col: 0 }
    const block = [pasted.header, ...pasted.rows], cols = Math.max(...block.map(r => r.length))
    while (t.header.length < start.col + cols) { t.header.push(""); t.align.push(null); t.rows.forEach(r => r.push("")) }
    while (t.rows.length < start.row + block.length) t.rows.push(Array<string>(t.header.length).fill(""))
    block.forEach((row, i) => row.forEach((md, j) => setCell(t, start.row + i, start.col + j, md)))
    const r = normRange({ ar: start.row, ac: start.col, fr: start.row + block.length - 1, fc: start.col + cols - 1 })
    range = null; paintRange(); showTop()
    commit(t, { row: start.row, col: start.col }, false, r)
  }

  /* ---- toolbar state ---- */
  function refresh() {
    if (range) {
      const { mds, cols } = rangeState()
      for (const b of bar.querySelectorAll<HTMLButtonElement>("button[data-tool]")) {
        const id = b.dataset.tool!, key = id.startsWith("fmt-") && id !== "fmt-clear" ? id.slice(4) as CellFormatKey : null
        if (key) b.setAttribute("aria-pressed", mds.length && mds.every(md => cellHas(md, key)) ? "true" : "false")
        b.classList.toggle("on", id.startsWith("align-") && cols.every(x => x === id.slice(6)))
        b.disabled = id === "delete-row" && range.r0 < 0 || id === "delete-col" && range.c0 === 0 && range.c1 === width - 1
        if (b.disabled) b.setAttribute("data-disabled", ""); else b.removeAttribute("data-disabled")
      }
      return
    }
    const pos = at(), w = current()
    for (const b of bar.querySelectorAll<HTMLButtonElement>("button[data-tool]")) {
      const id = b.dataset.tool!
      b.classList.toggle("on", !!pos && id.startsWith("align-") && w.align[pos.col] === id.slice(6))
      b.disabled = (id === "row-above" || id === "delete-row") && (!pos || pos.row < 0) || id === "delete-col" && width <= 1
      if (b.disabled) b.setAttribute("data-disabled", ""); else b.removeAttribute("data-disabled")
    }
  }
  // Entering the table: (re)build the card at the editor's current width (fit → place); moving between cells: place.
  table.addEventListener("focusin", e => {
    refresh()
    if (table.contains(e.relatedTarget as Node | null)) place()
    else if (tableAiRows.has(view)) mountAi()
    else fit()
  })
  wrap.addEventListener("focusout", e => { if (range && !wrap.contains(e.relatedTarget as Node | null)) setRange(null) })

  /* ---- typing (IME: nothing is committed during composition, once at compositionend) ---- */
  /** Review S6: an input method committed text with line breaks (not cancelable): the browser split the cell into
   * lines (`<br>`, block elements). They are joined with a space, the caret kept at the same text position. */
  const flattenLines = (el: HTMLElement) => {
    const caret = caretIndex(el)
    const original = binds.get(el)?.breaks
    for (const br of [...el.querySelectorAll("br")]) if (!original?.includes(br)) br.replaceWith(" ")
    for (const block of [...el.querySelectorAll("div, p")].reverse()) { block.before(block.previousSibling ? " " : ""); block.replaceWith(...block.childNodes) }
    el.normalize()
    const raw = el.textContent ?? ""
    if (/\n/.test(raw)) for (const t of textNodes(el)) t.data = t.data.replace(/\s*\n+\s*/g, " ")
    placeCaret(el, Math.min(caret, (el.textContent ?? "").length))
  }
  let composing = false, pasting = false
  /** Writes the cell's new Markdown into its source range only (the rest of the table source is untouched). */
  const commitCell = (el: HTMLElement) => {
    const row = +el.dataset.row!, col = +el.dataset.col!
    const md = typedMarkdown(el)
    if (md === null) { renderCell(el, cellAt(current(), row, col)); return }
    const w = widget(), span = cellRange(w.source, row, col)
    // GFM trims cell content: the source holds the trimmed text, the map keeps what the DOM shows.
    let source: string
    if (span) source = w.source.slice(0, span[0]) + rowCell(md.trim()) + w.source.slice(span[1])
    else { const t = current(); setCell(t, row, col, md.trim()); source = serializeTable(t) }
    // The DOM no longer shows exactly this Markdown (the browser split or merged nodes): render it, caret kept.
    if (!bindCell(el, md)) { const caret = caretIndex(el); renderCell(el, md); placeCaret(el, caret) }
    if (source === w.source) return
    const d = diff(w.source, source)
    st.typing = source
    const caret = caretIndex(el)
    view.dispatch({ changes: { from: w.from + d.from, to: w.from + d.to, insert: d.insert }, userEvent: pasting ? "input.paste" : "input.type", annotations: pasting ? isolateHistory.of("full") : [] })
    // Fallback (re-review N2): an update that re-inserted the table's DOM took focus out of the cell; give it back
    // with the caret where it was, so the next characters still go into the cell.
    if (el.isConnected && document.activeElement !== el) { el.focus({ preventScroll: true }); placeCaret(el, caret) }
  }
  table.addEventListener("compositionstart", () => { composing = true })
  table.addEventListener("compositionend", e => {
    composing = false
    const el = cellOf(e.target); if (!el) return
    if (/[\r\n]/.test(e.data ?? "")) flattenLines(el)
    commitCell(el)
  })
  table.addEventListener("input", e => {
    const el = cellOf(e.target); if (!el || composing || (e as InputEvent).isComposing) return
    commitCell(el)
  })

  /* ---- keys (desktop: text keys and Escape are dispatched before they get here) ---- */
  table.addEventListener("keydown", e => {
    const el = cellOf(e.target); if (!el || e.defaultPrevented || e.isComposing || composing) return
    const row = +el.dataset.row!, col = +el.dataset.col!, t = current(), last = t.rows.length - 1
    const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase()
    if (mod && k === "a") { e.preventDefault(); e.stopPropagation(); api.selectAll(); return }
    if (range) {
      const r = range
      if (e.key === "Escape") { e.preventDefault(); closeRange(); return }
      if (e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); clearCells(); return }
      if (e.key.startsWith("Arrow") && e.shiftKey) {
        e.preventDefault()
        const fr = Math.max(-1, Math.min(last, r.fr + (e.key === "ArrowDown" ? 1 : 0) - (e.key === "ArrowUp" ? 1 : 0)))
        const fc = Math.max(0, Math.min(width - 1, r.fc + (e.key === "ArrowRight" ? 1 : 0) - (e.key === "ArrowLeft" ? 1 : 0)))
        setRange({ ar: r.ar, ac: r.ac, fr, fc }); return
      }
      if (mod && (k === "c" || k === "x")) {
        // Browser fallback: the copy/cut event normally handles it; with none, write the clipboard directly.
        const cut = k === "x"; copyPending = true
        setTimeout(() => {
          if (!copyPending || !range) return
          copyPending = false
          const content = api.content()!
          const write = typeof ClipboardItem === "function" && content.html
            ? navigator.clipboard.write([new ClipboardItem({ "text/plain": new Blob([content.text], { type: "text/plain" }), "text/html": new Blob([content.html], { type: "text/html" }) })])
            : navigator.clipboard.writeText(content.text)
          write.then(() => { if (cut) clearCells() }, () => navigator.clipboard.writeText(content.text).then(() => { if (cut) clearCells() }, () => {}))
        }, 0)
        return
      }
      if (mod && k === "v") return // paste event: fills the selected cells
      if (mod && k !== "z" && k !== "y") { e.preventDefault(); return }
      if (!mod && !e.altKey && (e.key.length === 1 || e.key.startsWith("Arrow") || e.key === "Tab" || e.key === "Enter")) {
        const a = cells[r.ar + 1][r.ac]; setRange(null); if (document.activeElement !== a) a.focus(); placeEnd(a)
        if (e.key.length === 1 || e.key.startsWith("Arrow")) { if (e.key.startsWith("Arrow")) e.preventDefault(); return }
      }
    }
    if (e.shiftKey && (e.key === "ArrowUp" || e.key === "ArrowDown") && caretAtEdge(el, e.key === "ArrowUp" ? -1 : 1)) {
      // Shift+↑/↓ at a cell's edge starts a range with the neighbouring cell.
      const fr = Math.max(-1, Math.min(last, row + (e.key === "ArrowDown" ? 1 : -1)))
      if (fr !== row) { e.preventDefault(); setRange({ ar: row, ac: col, fr, fc: col }); return }
    }
    if (mod && k === "z") { e.preventDefault(); if (e.shiftKey) api.redo(); else api.undo(); return }
    if (mod && k === "y") { e.preventDefault(); api.redo(); return }
    if (e.key === "Tab") {
      e.preventDefault()
      let r = row, c = col + (e.shiftKey ? -1 : 1)
      if (c >= width) { c = 0; r++ } else if (c < 0) { c = width - 1; r-- }
      if (r > last) { t.rows.push(Array<string>(t.header.length).fill("")); commit(t, { row: r, col: 0 }); return }
      if (r >= -1) focusCell(r, c)
      return
    }
    if (e.key === "Enter") {
      e.preventDefault()
      if (e.shiftKey) { if (row > -1) focusCell(row - 1, col); return }
      if (row < last) focusCell(row + 1, col)
      else { t.rows.push(Array<string>(t.header.length).fill("")); commit(t, { row: row + 1, col }) }
      return
    }
    if (e.key === "Escape") { e.preventDefault(); leave(1); return }
    if (e.key === "ArrowUp" && row === -1 && caretAtEdge(el, -1)) { e.preventDefault(); leave(-1); return }
    if (e.key === "ArrowDown" && row === last && caretAtEdge(el, 1)) { e.preventDefault(); leave(1); return }
    if (e.key === "ArrowUp" && caretAtEdge(el, -1)) { e.preventDefault(); focusCell(row - 1, col); return }
    if (e.key === "ArrowDown" && caretAtEdge(el, 1)) { e.preventDefault(); focusCell(row + 1, col) }
  })
  table.addEventListener("keyup", () => { if (!range) placeSoon() })
  /** Leave the table: the editor cursor goes to the line before (-1) or after (1) it. */
  const leave = (dir: -1 | 1) => {
    const w = widget(), doc = view.state.doc, end = w.from + w.source.length
    const pos = dir < 0 ? Math.max(0, w.from - 1) : Math.min(doc.length, end + 1)
    view.focus(); view.dispatch({ selection: { anchor: pos }, scrollIntoView: true })
  }
  /** Esc in a range: back to editing the anchor cell, caret at its end. */
  const closeRange = () => { if (!range) return; const a = cells[range.ar + 1][range.ac]; setRange(null); a.focus(); placeEnd(a) }

  /** Text selected inside one cell (not while ranging). */
  const cellSelection = () => {
    const s = getSelection()
    if (range || !s?.rangeCount || s.isCollapsed) return ""
    const r = s.getRangeAt(0), a = cellOf(r.startContainer), b = cellOf(r.endContainer)
    if (!a || a !== b) return ""
    return cellRangeSource(a, r)
  }
  /* ---- v13 (WYS-12): text selected inside one cell → the text + AI card under it; the table card hides meanwhile.
     Formats are cell-source edits (`cellFormat`): the cell is rendered again in place (DOM kept, like typing) and the
     same text selected, so the card stays with new pressed states. ---- */
  let textSel: { el: HTMLElement; range: Range } | null = null, restoring = false
  const selectedInCell = () => {
    const s = getSelection()
    if (range || !s?.rangeCount || s.isCollapsed || !s.toString().trim()) return null
    const r = s.getRangeAt(0), a = cellOf(r.startContainer), b = cellOf(r.endContainer)
    return a && a === b ? { el: a, range: r.cloneRange() } : null
  }
  const cellTextTarget = (sel = textSel ?? selectedInCell()): TableAiTarget | null => {
    if (!sel) return null
    const w = widget(), span = cellRange(w.source, +sel.el.dataset.row!, +sel.el.dataset.col!)
    if (!span) return null
    const { a, b } = mdRange(sel.el, sel.range), from = w.from + span[0] + a, to = w.from + span[0] + b
    return to > from ? { type: "text", from, to, text: w.source.slice(from - w.from, to - w.from) } : null
  }
  const select = (r: Range) => { const s = getSelection(); s?.removeAllRanges(); s?.addRange(r); if (textSel) textSel.range = r.cloneRange() }
  /** DOM point of rendered index `index` in a cell: a start goes into the next node, an end stays in the previous one. */
  const pointAt = (el: HTMLElement, index: number, side: "start" | "end"): [Node, number] => {
    let left = index
    const nodes = textNodes(el)
    for (const n of nodes) { if (side === "start" ? left < n.data.length : left <= n.data.length) return [n, left]; left -= n.data.length }
    const last = nodes[nodes.length - 1]
    return last ? [last, last.data.length] : [el, 0]
  }
  const applyText = (op: CellTextOp) => {
    const sel = textSel, bind = sel && binds.get(sel.el)
    if (!sel || !bind) return
    const { a, b } = mdRange(sel.el, sel.range), r = cellFormat(bind.md, a, b, op)
    const el = sel.el, w = widget(), span = cellRange(w.source, +el.dataset.row!, +el.dataset.col!)
    if (!r || !span) return
    const source = w.source.slice(0, span[0]) + rowCell(r.md) + w.source.slice(span[1])
    restoring = true
    try {
      renderCell(el, r.md)
      const d = diff(w.source, source)
      if (d.from !== d.to || d.insert) {
        st.typing = source
        view.dispatch({ changes: { from: w.from + d.from, to: w.from + d.to, insert: d.insert }, userEvent: "input.format", annotations: isolateHistory.of("full") })
      }
      // With comment widgets after the table, CodeMirror re-inserts the table's DOM on this update, which blurs the
      // cell: focus goes back to it.
      if (el.isConnected && document.activeElement !== el) el.focus({ preventScroll: true })
      // The cell's comment marks come back at once (the anchors were mapped by the change; code review phase 7 S5),
      // then the same text is selected again over the new nodes.
      paintCell(view, el, w.from + span[0])
      const map = binds.get(el)!.map, p = pointAt(el, renderedIndex(map, r.from), "start"), q = pointAt(el, renderedIndex(map, r.to), "end")
      const range = document.createRange(); range.setStart(p[0], p[1]); range.setEnd(q[0], q[1]); select(range)
    } finally { restoring = false }
    showText()
  }
  const formatTarget: FormatTarget = {
    variant: "cell",
    state() {
      const sel = textSel, bind = sel && binds.get(sel.el)
      if (!sel || !bind) return { on: {}, heading: null, href: null }
      const { a, b } = mdRange(sel.el, sel.range), f = cellFormatState(bind.md, a, b)
      return { on: { bold: f.bold, italic: f.italic, underline: f.underline, strike: f.strike, code: f.code, highlight: f.highlight, math: f.math, link: f.link }, heading: null, href: f.href }
    },
    run: key => { if (key === "clear" || (CELL_FORMAT_KEYS as string[]).includes(key)) applyText(key as CellTextOp) },
    heading: () => {},
    setLink: href => applyText({ link: href }),
    removeLink: () => applyText("unlink"),
    reselect: () => textCtx.reselect(),
  }
  const textCtx: CellTextContext = {
    target: () => cellTextTarget() ?? { type: "table", from: widget().from, to: widget().from + widget().source.length, text: widget().source },
    rects: () => (textSel ? [...textSel.range.getClientRects()].filter(r => r.width > 0) : []),
    format: formatTarget,
    reselect() {
      const sel = textSel
      if (!sel) return
      restoring = true
      try { if (document.activeElement !== sel.el) sel.el.focus({ preventScroll: true }); select(sel.range) } finally { restoring = false }
    },
    collapse() {
      const sel = textSel
      hideText()
      if (sel) { const r = sel.range.cloneRange(); r.collapse(false); const s = getSelection(); s?.removeAllRanges(); s?.addRange(r) }
    },
  }
  function showText() { const tools = tableTextTools.get(view); if (tools && textSel) { wrap.classList.add("text-tools"); tools.show(textCtx) } }
  function hideText() { if (!textSel) return; textSel = null; wrap.classList.remove("text-tools"); tableTextTools.get(view)?.hide(); place() }
  const checkText = () => {
    if (!tableTextTools.has(view) || view.state.readOnly || composing) return
    const hit = selectedInCell()
    if (!hit) { hideText(); return }
    textSel = hit; showText()
  }
  const soonText = () => { setTimeout(checkText, 0) }
  table.addEventListener("mouseup", soonText); table.addEventListener("dblclick", soonText)
  table.addEventListener("keyup", e => { if (e.shiftKey || e.key === "Shift" || e.key.toLowerCase() === "a" || e.key === "Meta" || e.key === "Control") soonText() })
  table.addEventListener("mousedown", () => hideText(), true)
  // Focus moving to the card's own controls (link address, 修改要求) also changes the selection: the context stays.
  const onSelChange = () => { if (textSel && !restoring && wrap.contains(document.activeElement) && !selectedInCell()) hideText() }
  document.addEventListener("selectionchange", onSelChange)
  wrap.addEventListener("focusout", e => { const to = e.relatedTarget as Element | null; if (textSel && !wrap.contains(to) && !to?.closest?.("[data-selection-ai-layer]")) hideText() })

  const selectionKey = () => {
    const s = getSelection(), r = s?.rangeCount ? s.getRangeAt(0) : null
    return r && cellOf(r.startContainer) ? [cellOf(r.startContainer)!.dataset.row, cellOf(r.startContainer)!.dataset.col, r.startOffset, cellOf(r.endContainer)?.dataset.col, r.endOffset, s!.toString()].join(":") : ""
  }

  const api: TableTextApi = {
    view, wrap,
    owns: target => !!target && wrap.isConnected && (!!range ? wrap.contains(target) : !!cellOf(target)),
    editable: () => !view.state.readOnly,
    ranging: () => !!range,
    identity: () => JSON.stringify([widget().from, widget().source, range, range ? "" : selectionKey(), document.activeElement === null ? null : at()]),
    selectedText: () => range ? serializeTable(rangeTable(current(), range)) : cellSelection(),
    content() {
      if (range) { const copied = rangeTable(current(), range); return { text: serializeTable(copied), html: tableHtml(copied) } }
      const text = cellSelection()
      return text ? { text } : null
    },
    remove() {
      if (range) { clearCells(); return }
      if (cellSelection()) document.execCommand("delete", false)
    },
    paste: (text, plain) => paste(text, plain),
    selectAll() {
      if (range) { setRange(wholeRange()); return }
      const el = cellOf(document.activeElement) ?? cells[0][0]
      const s = getSelection(), breaks = binds.get(el)?.breaks ?? []
      // Selection.toString() adds visual newlines at <br>. Range and textContent both use DOM text.
      const selected = s?.rangeCount && !s.isCollapsed ? s.getRangeAt(0) : null
      const full = (!el.textContent && !breaks.length) || (selected && el.contains(selected.commonAncestorContainer) &&
        selected.toString() === el.textContent && breaks.every(br => selected.intersectsNode(br)))
      if (full) { if (document.activeElement !== el) el.focus({ preventScroll: true }); setRange(wholeRange()); return }
      if (document.activeElement !== el) el.focus({ preventScroll: true })
      const r = document.createRange(); r.selectNodeContents(el); s?.removeAllRanges(); s?.addRange(r)
    },
    undo() { history(liveUndo) },
    redo() { history(liveRedo) },
    canUndo: () => liveCanUndo(view),
    canRedo: () => liveCanRedo(view),
    restore() {
      if (range) { const a = cells[range.ar + 1][range.ac]; if (document.activeElement !== a) a.focus({ preventScroll: true }); holdSelection(); return }
      const el = cellOf(document.activeElement); if (el) return
      cells[0][0].focus({ preventScroll: true })
    },
  }
  /** ⌘Z / ⇧⌘Z in the table (v12: a range is cancelled first). Focus comes back to the same cell when the table is
   * rebuilt by the undo; otherwise to the editor text. */
  const history = (step: (view: EditorView) => boolean) => {
    const pos = range ? { row: range.ar, col: range.ac } : at(), el = pos ? cells[pos.row + 1]?.[pos.col] : null
    const caret = !range && el ? { text: el.textContent ?? "", caret: caretIndex(el) } : {}
    if (range) setRange(null)
    const mine: Pending | null = pos ? { from: widget().from, row: pos.row, col: pos.col, ...caret } : null
    if (mine) pendings.set(view, mine)
    step(view)
    // Not consumed: the step did not rebuild this table (the change was elsewhere), so the editor text takes focus.
    requestAnimationFrame(() => { if (!mine || pendings.get(view) === mine) { if (mine) pendings.delete(view); view.focus() } })
  }
  apis.set(wrap, api)

  /* ---- Escape layers (live-escape.ts): fold menu → cell range → cell editing (leave the table) ---- */
  const layers = [
    registerLiveLayer({ kind: "menu", element: () => wrap, active: t => !!foldMenu?.classList.contains("open") && wrap.contains(t), close: () => { foldMenu?.classList.remove("open") } }),
    registerLiveLayer({ kind: "cell-range", element: () => wrap, active: t => !!range && wrap.contains(t), close: () => closeRange() }),
    registerLiveLayer({ kind: "cell-edit", element: () => wrap, active: t => !range && !view.state.readOnly && (!!cellOf(t) || bar.contains(t)), close: () => leave(1) }),
  ]

  /* ---- restore focus / range after a rebuild ---- */
  const pending = pendings.get(view)
  if (pending && pending.from === initial.from) {
    pendings.delete(view)
    let done = false
    const restore = () => {
      if (done) return
      const replay = menuReplays.get(view)
      // Seventh review S-e: a restore that cannot run (the widget is disconnected) still opens the held-back menu.
      // Tenth review, suggestion 2: it must not leave a stale `restorers` entry behind either — that entry would keep
      // suppressing the short fallback for this view.
      if (!wrap.isConnected) {
        if (restorers.get(view) === restore) restorers.delete(view)
        if (replay) { menuReplays.delete(view); replay.restored = true; if (replay.caught) replayMenu(replay, view.contentDOM) }
        return
      }
      done = true
      if (restorers.get(view) === restore) restorers.delete(view)
      const r = pending.range
      if (r && r.r1 <= cells.length - 2 && r.c1 <= width - 1) {
        const a = cells[r.ar + 1][r.ac]; if (document.activeElement !== a) a.focus({ preventScroll: true }); setRange(r)
        if (replay) { menuReplays.delete(view); replay.restored = true; if (replay.caught) replayMenu(replay, a) }
      } else {
        // The target cell may be gone (undoing an inserted row): the nearest existing cell takes focus.
        const row = Math.max(-1, Math.min(pending.row, cells.length - 2)), col = Math.max(0, Math.min(pending.col, width - 1))
        if (focusCell(row, col)) {
          const el = cells[row + 1][col]
          if (pending.point) {
            const at = document.caretRangeFromPoint?.(pending.point.x, pending.point.y)
            if (at && el.contains(at.startContainer)) { const sel = getSelection(); sel?.removeAllRanges(); sel?.addRange(at) }
            if (pending.drag) { drag = { row, col }; dragAnchor = at && el.contains(at.startContainer) ? { node: at.startContainer, offset: at.startOffset } : null }
          } else if (pending.at !== undefined) {
            placeCaret(el, Math.min(pending.at, (el.textContent ?? "").length))
          } else if (pending.text !== undefined) {
            const text = el.textContent ?? ""
            // Undo / redo: the caret goes where the text changed, or stays where it was (code review 8+3 S4).
            const d = diff(pending.text, text)
            placeCaret(el, d.from === d.to && !d.insert ? Math.min(pending.caret ?? text.length, text.length) : d.from + d.insert.length)
          }
          if (replay) { menuReplays.delete(view); replay.restored = true; if (replay.caught) replayMenu(replay, el) }
        } else if (replay) {
          // Seventh review S-e: the cell is gone (an undone row, a changed table); the menu still opens under the point.
          menuReplays.delete(view); replay.restored = true; if (replay.caught) replayMenu(replay, view.contentDOM)
        }
        refresh()
      }
    }
    restorers.set(view, restore)
    requestAnimationFrame(restore)
  }
  if (tableAiRows.has(view)) mountAi()

  /* ---- the editor's width changes while the card is shown: fold or unfold again (code review 8+3 S7) ---- */
  let fitFrame = 0
  const resize = new ResizeObserver(() => {
    cancelAnimationFrame(fitFrame)
    fitFrame = requestAnimationFrame(() => { if (wrap.isConnected && getComputedStyle(bar).display !== "none") fit() })
  })
  resize.observe(view.dom)

  function cleanup() {
    view.scrollDOM.removeEventListener("scroll", onScroll); cancelAnimationFrame(placeFrame)
    resize.disconnect(); cancelAnimationFrame(fitFrame)
    document.removeEventListener("mousemove", move, true); document.removeEventListener("mouseup", up, true)
    document.removeEventListener("selectionchange", onSelChange); painters.delete(wrap)
    const row = bar.querySelector<HTMLElement>(":scope > .sai-toolbar")
    if (row) tableAiRows.get(view)?.remove(row)
    if (textSel) { textSel = null; tableTextTools.get(view)?.hide() }
    for (const dispose of layers) dispose()
  }
  return wrap
}

/**
 * Code review 8+3 M2: a read-only table's text is selectable (the app's text-selection policy is opted in on the
 * focusable wrapper) and its API copies the selected range as source: one cell → `cellSlice`; several cells → the table source
 * between the two ends.
 */
function buildReadOnly(wrap: HTMLElement, cells: HTMLElement[][], widget: () => TableWidget, view: EditorView, cellOf: (n: Node | null) => HTMLElement | null) {
  wrap.style.setProperty("--desktop-text-selection", "text")
  // A click focuses the wrapper, not the content element: CodeMirror then leaves the native selection alone (it redraws
  // the DOM selection only while its content element has focus), and the commands find the table from the focus.
  wrap.tabIndex = -1; wrap.style.outline = "none"
  /** The cell and cell-source offset of a selection boundary; outside the cells it snaps to the nearest cell edge. */
  const boundary = (node: Node, at: number, side: "start" | "end"): { el: HTMLElement; md: number } | null => {
    const el = cellOf(node)
    if (el) return { el, md: mdBoundary(el, node, at, side) }
    const point = document.createRange(); point.setStart(node, at)
    const list = side === "start" ? cells.flat() : cells.flat().reverse()
    for (const c of list) {
      const box = document.createRange(); box.selectNodeContents(c)
      if (side === "start" ? point.compareBoundaryPoints(Range.START_TO_START, box) <= 0 : point.compareBoundaryPoints(Range.END_TO_END, box) >= 0)
        return { el: c, md: side === "start" ? 0 : binds.get(c)?.md.length ?? 0 }
    }
    return null
  }
  const selected = () => {
    const s = getSelection()
    if (!s?.rangeCount || s.isCollapsed) return ""
    const r = s.getRangeAt(0)
    if (!wrap.contains(r.startContainer) || !wrap.contains(r.endContainer)) return ""
    const a = cellOf(r.startContainer), b = cellOf(r.endContainer)
    if (a && a === b) return cellRangeSource(a, r)
    // Several cells: the first cell's tail and the last cell's head (formats balanced), the table source between.
    const from = boundary(r.startContainer, r.startOffset, "start"), to = boundary(r.endContainer, r.endOffset, "end")
    const ma = from && binds.get(from.el), mb = to && binds.get(to.el)
    if (!from || !to || !ma || !mb) return ""
    const source = widget().source, ra = cellRange(source, +from.el.dataset.row!, +from.el.dataset.col!), rb = cellRange(source, +to.el.dataset.row!, +to.el.dataset.col!)
    if (!ra || !rb || rb[0] < ra[0]) return ""
    if (from.el === to.el) return cellSlice(ma.map, from.md, to.md)
    return cellSlice(ma.map, from.md, ma.md.length) + source.slice(ra[1], rb[0]) + cellSlice(mb.map, 0, to.md)
  }
  const key = () => { const s = getSelection(); return s?.rangeCount ? [s.anchorOffset, s.focusOffset, s.toString()].join(":") : "" }
  const noop = () => {}
  apis.set(wrap, {
    view, wrap,
    owns: target => wrap.isConnected && wrap.contains(target),
    editable: () => false,
    ranging: () => false,
    identity: () => JSON.stringify([widget().from, widget().source, key()]),
    selectedText: selected,
    content() { const text = selected(); return text ? { text } : null },
    remove: noop, paste: noop, selectAll: noop, undo: noop, redo: noop, restore: noop,
    canUndo: () => false, canRedo: () => false,
  })
}

/** Whole-cell text (Markdown) of a table row/column, for tests and AI targets. */
export const tableCell = (source: string, row: number, col: number) => cellAt(parseTable(source), row, col)
