"use client"
/**
 * docs/630 §4.9 (review B1/B2): desktop commands of the Markdown live preview. Three paths reach the same code:
 * 1. keyboard ⌘C/⌘X/⌘V (markdown scope, bubble phase → `captureTextShortcut`) and the right-click menu → the text
 *    context adapters registered here (`registerLiveTextContext`, `registerLiveTableTextContext`);
 * 2. keyboard ⌘Z/⇧⌘Z/⌘A → CodeMirror's own keymap (history + selectAll; `live/history.ts` for the undo override);
 *    in table cells (input scope) the table command target;
 * 3. the native 编辑 menu (`desktop:command`) → the command targets (`createLiveCommandTarget`, `createLiveTableCommandTarget`).
 * Copy writes the Markdown source (not the rendered text); paste goes through `pasteSpec`, which makes a pasted
 * Markdown table its own block. Cells use `TableTextApi` (table/widget.ts). In a read-only view a native text
 * selection inside a table belongs to that table (copy gives the selected range's source; code review 8+3 M2).
 */
import { EditorSelection, Text, type EditorState, type TransactionSpec } from "@codemirror/state"
import type { EditorView } from "@codemirror/view"
import { emptyTextContextCapabilities, type TextContextCommand } from "@desktop/shared/text-context-menu"
import { parseMarkdown } from "@/components/editor/live/markdown-syntax"
import { removeLink, setHeading, setLink, toggleBlock, toggleInline, type FormatResult } from "@/components/editor/live/formats"
import { pastedTable, serializeTable } from "@/components/editor/live/table/model"
import { focusTableCell, tableApiAt, tableApiForSelection, type TableTextApi } from "@/components/editor/live/table/widget"
import { liveCanRedo, liveCanUndo, liveRedo, liveUndo } from "@/components/editor/live/history"
import { commandScope } from "./command-scope"
import type { CommandHandler, CommandTarget } from "./command-targets"
import { registerTextContextAdapter, type TextContextCapture } from "./text-context-adapters"
export { setLiveUndoOverride } from "@/components/editor/live/history"

/* ---------- clipboard ---------- */

export interface LiveClipboard {
  readText(): Promise<string>
  writeText(text: string): Promise<void>
  /** Text plus optional HTML (copied table cells). */
  writeContent(content: { text: string; html?: string }): Promise<void>
}
const MAX = 1024 * 1024
/** The desktop bridge when present (`desktop:clipboard-*`), else the browser Clipboard API. */
export function liveClipboard(): LiveClipboard {
  return {
    async readText() {
      try { return window.desktop ? await window.desktop.readClipboardText() : await navigator.clipboard.readText() }
      catch { throw new Error("文本操作未完成：无法读取剪贴板") }
    },
    async writeText(text) {
      if (text.length > MAX) throw new Error("选区内容过长，无法复制")
      if (window.desktop) await window.desktop.writeClipboardText(text); else await navigator.clipboard.writeText(text)
    },
    async writeContent(content) {
      if (content.text.length > MAX || (content.html?.length ?? 0) > MAX) throw new Error("选区内容过长，无法复制")
      if (window.desktop) { await window.desktop.writeClipboardContent(content); return }
      if (content.html && typeof ClipboardItem === "function") {
        await navigator.clipboard.write([new ClipboardItem({ "text/plain": new Blob([content.text], { type: "text/plain" }), "text/html": new Blob([content.html], { type: "text/html" }) })])
      } else await navigator.clipboard.writeText(content.text)
    },
  }
}

/* ---------- pure transaction specs ---------- */

/** Inserted text as a CodeMirror Text: real line breaks also in a CRLF document (`state.toText` splits on the separator). */
const lines = (text: string) => Text.of(text.replace(/\r\n?/g, "\n").split("\n"))

/**
 * Paste into the live preview (WYS-11): a Markdown table becomes its own block (a blank line before and after; a
 * paragraph is split around it); anything else is inserted as source. `plain` (粘贴为纯文本) never detects tables.
 */
export function pasteSpec(state: EditorState, text: string, plain = false): TransactionSpec {
  const { from, to } = state.selection.main, doc = state.doc
  if (plain || !pastedTable(text)) {
    const insert = lines(text)
    return { changes: { from, to, insert }, selection: { anchor: from + insert.length }, userEvent: "input.paste", scrollIntoView: true }
  }
  const head = doc.sliceString(0, from), tail = doc.sliceString(to)
  const before = head.replace(/[ \t]+$/, ""), after = tail.replace(/^[ \t]+/, "")
  const lead = !before ? "" : "\n".repeat(Math.max(0, 2 - /\n*$/.exec(before)![0].length))
  const trail = !after ? "\n" : "\n".repeat(Math.max(0, 2 - /^\n*/.exec(after)![0].length))
  const a = from - (head.length - before.length), b = to + (tail.length - after.length)
  const body = text.replace(/\r\n?/g, "\n").trim().split("\n").map(l => l.trim()).join("\n")
  const insert = lead + body + trail
  return { changes: { from: a, to: b, insert: lines(insert) }, selection: { anchor: a + insert.length }, userEvent: "input.paste", scrollIntoView: true }
}

/** A block (`---`, a table) as its own paragraph after the cursor line (same rule as the diagram insert, design v17). */
function blockSpec(state: EditorState, block: string, caret: (at: number) => number = at => at + block.length + 1): { spec: TransactionSpec; at: number } {
  const { doc, selection } = state, line = doc.lineAt(selection.main.head), at = line.text.trim() ? line.to : line.from
  const nlBefore = /\n*$/.exec(doc.sliceString(0, at))![0].length, nlAfter = /^\n*/.exec(doc.sliceString(at))![0].length
  const lead = at === 0 ? "" : "\n".repeat(Math.max(0, 2 - nlBefore)), trail = "\n".repeat(Math.max(0, 2 - nlAfter))
  return { spec: { changes: { from: at, insert: lines(lead + block + trail) }, selection: { anchor: caret(at + lead.length) }, scrollIntoView: true, userEvent: "input.format" }, at: at + lead.length }
}

const INLINE: Record<string, Parameters<typeof toggleInline>[4]> = { "md.bold": "bold", "md.italic": "italic", "md.strikethrough": "strike", "md.inlineCode": "code" }
const BLOCK: Record<string, Parameters<typeof toggleBlock>[3]> = { "md.quote": "quote", "md.orderedList": "ordered", "md.unorderedList": "bullet", "md.taskList": "task" }
/** md.* commands the live preview runs (plan §4.9); the other Monaco md.* commands are unavailable there. */
export const LIVE_FORMAT_COMMANDS = [...Object.keys(INLINE), "md.link", ...Object.keys(BLOCK), ...Array.from({ length: 6 }, (_, i) => `md.heading${i + 1}`), "md.horizontalRule", "md.table", "md.codeBlock"]
/** Format commands of the code view with no live-preview equivalent: the menu says 「此命令在当前视图不可用」. */
export const LIVE_UNAVAILABLE_COMMANDS = ["md.image", "md.escapeMarkup", "md.reference"]
/** Header + one body row (the design's 2 × 2 insert); the first header cell takes focus. */
const TABLE_TEMPLATE = serializeTable({ header: ["列 1", "列 2"], align: [null, null], rows: [["", ""]] })

const resultSpec = (r: FormatResult): TransactionSpec => ({
  changes: r.changes.map(c => ({ from: c.from, to: c.to, insert: lines(c.insert) })),
  selection: EditorSelection.single(r.selection.from, r.selection.to), userEvent: "input.format", scrollIntoView: true,
})

/** The transaction of an md.* format command on the current selection, or null (read-only, nothing to change). */
export function liveFormatSpec(state: EditorState, id: string): TransactionSpec | null {
  if (state.readOnly) return null
  const text = state.doc.toString(), { from, to } = state.selection.main
  if (INLINE[id]) { const r = toggleInline(parseMarkdown(text), text, from, to, INLINE[id]); return r && resultSpec(r) }
  if (BLOCK[id]) return resultSpec(toggleBlock(text, from, to, BLOCK[id]))
  const heading = /^md\.heading([1-6])$/.exec(id)
  if (heading) return resultSpec(setHeading(text, from, to, +heading[1]))
  if (id === "md.link") {
    // The address is edited in the link row of the format card (phase 7) or the code view; the command toggles the
    // link itself, with an address to complete (a link needs one to be a link).
    const tree = parseMarkdown(text)
    return resultSpec(removeLink(tree, text, from, to) ?? setLink(tree, text, from, to, "https://"))
  }
  if (id === "md.horizontalRule") return blockSpec(state, "---").spec
  if (id === "md.table") return blockSpec(state, TABLE_TEMPLATE, at => at + TABLE_TEMPLATE.length + 1).spec
  if (id === "md.codeBlock") {
    const a = state.doc.lineAt(from), b = state.doc.lineAt(to > from && state.doc.lineAt(to).from === to ? to - 1 : to)
    const body = state.doc.sliceString(a.from, b.to), fenced = /^(`{3,}|~{3,})[^\n]*\n([\s\S]*?)\n\1$/.exec(body)
    if (fenced) return { changes: { from: a.from, to: b.to, insert: lines(fenced[2]) }, selection: EditorSelection.single(a.from, a.from + fenced[2].length), userEvent: "input.format" }
    const fence = "`".repeat(Math.max(3, ...[...body.matchAll(/`+/g)].map(m => m[0].length + 1)))
    if (!body.trim()) return { changes: { from: a.from, to: b.to, insert: lines(fence + "\n\n" + fence) }, selection: { anchor: a.from + fence.length + 1 }, userEvent: "input.format" }
    return { changes: { from: a.from, to: b.to, insert: lines(fence + "\n" + body + "\n" + fence) }, selection: EditorSelection.single(a.from + fence.length + 1, a.from + fence.length + 1 + body.length), userEvent: "input.format" }
  }
  return null
}

/** Runs a format command on the view (keyboard ⌘B and the menu share this); md.table focuses the new header cell. */
export function runLiveFormat(view: EditorView, id: string): boolean {
  const spec = liveFormatSpec(view.state, id)
  if (!spec) return false
  if (id === "md.table") focusTableCell(view, blockSpec(view.state, TABLE_TEMPLATE).at, -1, 0)
  view.dispatch(spec)
  view.focus()
  return true
}

export function pasteMarkdown(view: EditorView, text: string, plain = false) {
  if (view.state.readOnly) return false
  view.dispatch(pasteSpec(view.state, text, plain))
  return true
}

/* ---------- body: command target and text context adapter ---------- */

const alive = (view: EditorView) => view.dom.isConnected && view.dom.getClientRects().length > 0
const selected = (view: EditorView) => { const s = view.state.selection.main; return view.state.sliceDoc(s.from, s.to) }
const deleteSelection = (view: EditorView) => { const s = view.state.selection.main; if (!s.empty) view.dispatch({ changes: { from: s.from, to: s.to }, userEvent: "delete.cut", scrollIntoView: true }) }
const selectAllText = (view: EditorView) => { view.focus(); view.dispatch({ selection: EditorSelection.single(0, view.state.doc.length), userEvent: "select" }) }
/** Read-only view: the table holding the DOM selection (its text is selected natively, not in CodeMirror). */
const readOnlyTable = (view: EditorView) => view.state.readOnly ? tableApiForSelection(view) : null
/** Text of the live view itself (not a widget: tables, the card, comments; nor a read-only table's selected text). */
const ownsText = (view: EditorView, target: HTMLElement | null) => !!target && view.contentDOM.contains(target) && !target.closest("[data-live-widget]") && !readOnlyTable(view)

export interface LiveCommandOptions {
  clipboard?: LiveClipboard
  /** md.find / md.replace: switch to the code view and open Monaco's find (plan §4.9). */
  find?(kind: "find" | "replace"): void
}

/** Native menu path (3) for the live preview text. Editable: markdown-scope targets; read-only: copy and select all. */
export function createLiveCommandTarget(view: EditorView, options: LiveCommandOptions = {}): CommandTarget<HTMLElement | null> {
  const clip = () => options.clipboard ?? liveClipboard()
  const editable = () => !view.state.readOnly
  const handler = (enabled: () => boolean, run: () => void | Promise<void>): CommandHandler => ({ enabled: () => alive(view) && enabled(), run: async () => { if (alive(view) && enabled()) await run() } })
  const commands: Record<string, CommandHandler> = {
    "text.undo": handler(() => liveCanUndo(view), () => { liveUndo(view); view.focus() }),
    "text.redo": handler(() => liveCanRedo(view), () => { liveRedo(view); view.focus() }),
    "text.copy": handler(() => !view.state.selection.main.empty, () => clip().writeText(selected(view))),
    "text.cut": handler(() => editable() && !view.state.selection.main.empty, async () => {
      const doc = view.state.doc, sel = view.state.selection.main
      await clip().writeText(selected(view))
      if (view.state.doc === doc && view.state.selection.main.eq(sel)) deleteSelection(view)
    }),
    "text.paste": handler(editable, async () => { const text = await clip().readText(); if (text) { pasteMarkdown(view, text); view.focus() } }),
    "text.pastePlain": handler(editable, async () => { const text = await clip().readText(); if (text) { pasteMarkdown(view, text, true); view.focus() } }),
    "text.selectAll": handler(() => true, () => selectAllText(view)),
  }
  for (const id of LIVE_FORMAT_COMMANDS) commands[id] = handler(editable, () => { runLiveFormat(view, id) })
  if (options.find) for (const [id, kind] of [["md.find", "find"], ["md.replace", "replace"]] as const) commands[id] = handler(() => true, () => options.find!(kind))
  return {
    owner: view,
    accepts: target => alive(view) && ownsText(view, target) && (editable() ? commandScope(target) === "markdown" : commandScope(target) === "preview"),
    commands,
  }
}

/** Keyboard (1) and right-click menu: copy/cut give the Markdown source of the selection, paste goes through pasteSpec. */
export function registerLiveTextContext(view: EditorView, clipboard?: LiveClipboard) {
  const clip = () => clipboard ?? liveClipboard()
  return registerTextContextAdapter({
    capture(target): TextContextCapture | null {
      if (!alive(view) || !ownsText(view, target)) return null
      const state = view.state, sel = state.selection.main, ro = state.readOnly, text = state.sliceDoc(sel.from, sel.to)
      const commands = emptyTextContextCapabilities()
      commands["text.quote"] = !!text.trim(); commands["text.copy"] = !!text
      commands["text.cut"] = commands["text.delete"] = !ro && !!text
      commands["text.paste"] = commands["text.pastePlain"] = !ro
      commands["text.undo"] = !ro && liveCanUndo(view); commands["text.redo"] = !ro && liveCanRedo(view)
      commands["text.selectAll"] = true
      const isCurrent = () => alive(view) && view.state.doc === state.doc && view.state.selection.main.eq(sel) && view.state.readOnly === ro
      return {
        root: view.contentDOM, kind: ro ? "preview" : "editor", text, commands, isCurrent, isContentCurrent: () => alive(view) && view.state.doc === state.doc,
        restore: () => { if (alive(view) && !view.hasFocus) view.focus() },
        async execute(id: TextContextCommand, assertCurrent) {
          assertCurrent(); if (!commands[id]) return
          switch (id) {
            case "text.copy": await clip().writeText(text); return
            case "text.cut": await clip().writeText(text); assertCurrent(); deleteSelection(view); return
            case "text.delete": deleteSelection(view); return
            case "text.paste": case "text.pastePlain": {
              const value = await clip().readText(); assertCurrent()
              if (value) pasteMarkdown(view, value, id === "text.pastePlain")
              view.focus(); return
            }
            case "text.undo": liveUndo(view); view.focus(); return
            case "text.redo": liveRedo(view); view.focus(); return
            case "text.selectAll": selectAllText(view); return
          }
        },
      }
    },
    protectRightMouseDown(target, point) {
      // A right click inside the current selection keeps it (Monaco does the same); elsewhere it puts the cursor at the
      // click before the menu captures the selection (the browser would move it only after the menu opened).
      if (!alive(view) || !ownsText(view, target)) return false
      const sel = view.state.selection.main, pos = view.posAtCoords(point)
      if (pos === null) return false
      if (sel.empty || pos < sel.from || pos > sel.to) { view.focus(); view.dispatch({ selection: { anchor: pos }, userEvent: "select.pointer" }) }
      else if (!view.hasFocus) view.focus()
      return true
    },
  })
}

/* ---------- tables: command target and text context adapter ---------- */

const tableIn = (view: EditorView, target: HTMLElement | null): TableTextApi | null => {
  const api = target ? tableApiAt(target) : null
  if (api && api.view === view && view.contentDOM.contains(api.wrap) && api.owns(target!)) return api
  // Read-only: focus stays on the content element while table text is selected.
  return target && view.contentDOM.contains(target) ? readOnlyTable(view) : null
}
async function tableCopy(api: TableTextApi, clip: LiveClipboard, cut: boolean) {
  const content = api.content()
  if (!content) return
  const identity = api.identity()
  await clip.writeContent(content)
  if (cut && api.identity() === identity) { api.restore(); api.remove() }
}
async function tablePaste(api: TableTextApi, clip: LiveClipboard, plain: boolean) {
  const identity = api.identity(), text = await clip.readText()
  if (api.identity() !== identity) throw new Error("表格选区已变化，请重新粘贴")
  api.restore()
  if (text) api.paste(text, plain)
}

/** Cells (input scope) and the range-selected table: keyboard text keys and the native menu (plan §4.7). */
export function createLiveTableCommandTarget(view: EditorView, clipboard?: LiveClipboard): CommandTarget<HTMLElement | null> {
  const clip = () => clipboard ?? liveClipboard()
  let accepted: TableTextApi | null = null
  const api = () => accepted && accepted.wrap.isConnected ? accepted : null
  /** `readOnly`: also in a read-only view (copy; select all selects the whole document there, as in the text). */
  const handler = (enabled: (api: TableTextApi) => boolean, run: (api: TableTextApi) => void | Promise<void>, readOnly = false): CommandHandler => {
    const ok = (a: TableTextApi | null): a is TableTextApi => !!a && (readOnly || a.editable()) && enabled(a)
    return { enabled: () => ok(api()), run: async () => { const a = api(); if (ok(a)) await run(a) } }
  }
  return {
    owner: { view, kind: "table" },
    accepts: target => { accepted = alive(view) ? tableIn(view, target) : null; return accepted !== null },
    commands: {
      "text.copy": handler(a => !!a.content(), a => tableCopy(a, clip(), false), true),
      "text.cut": handler(a => !!a.content(), a => tableCopy(a, clip(), true)),
      "text.paste": handler(() => true, a => tablePaste(a, clip(), false)),
      "text.pastePlain": handler(() => true, a => tablePaste(a, clip(), true)),
      "text.selectAll": handler(() => true, a => { if (a.editable()) a.selectAll(); else selectAllText(view) }, true),
      "text.undo": handler(a => a.ranging() || a.canUndo(), a => a.undo()),
      "text.redo": handler(a => a.canRedo(), a => a.redo()),
    },
  }
}

/** Right-click menu (and the generic keyboard capture) on cells: same API as the command target. */
export function registerLiveTableTextContext(view: EditorView, clipboard?: LiveClipboard) {
  const clip = () => clipboard ?? liveClipboard()
  return registerTextContextAdapter({
    capture(target): TextContextCapture | null {
      const api = alive(view) ? tableIn(view, target) : null
      if (!api) return null
      const identity = api.identity(), content = api.content(), text = api.selectedText(), ranging = api.ranging()
      const commands = emptyTextContextCapabilities()
      if (!api.editable()) {
        // Read-only (plan §4.9 能力表「只读」): quote, copy, select all.
        commands["text.quote"] = !!text.trim(); commands["text.copy"] = !!content; commands["text.selectAll"] = true
        const isCurrent = () => api.wrap.isConnected && api.identity() === identity
        return {
          root: api.wrap, kind: "preview", text, commands, isCurrent, isContentCurrent: isCurrent, restore: () => {},
          async execute(id: TextContextCommand, assertCurrent) {
            assertCurrent(); if (!commands[id]) return
            if (id === "text.copy") await tableCopy(api, clip(), false)
            else if (id === "text.selectAll") selectAllText(view)
          },
        }
      }
      commands["text.quote"] = !!text.trim(); commands["text.copy"] = commands["text.cut"] = commands["text.delete"] = !!content
      commands["text.paste"] = commands["text.pastePlain"] = true
      commands["text.undo"] = ranging || api.canUndo(); commands["text.redo"] = api.canRedo()
      commands["text.selectAll"] = true
      const isCurrent = () => api.wrap.isConnected && api.identity() === identity
      return {
        root: api.wrap, kind: "editor", text, commands, isCurrent, isContentCurrent: isCurrent, restore: () => api.restore(),
        async execute(id: TextContextCommand, assertCurrent) {
          assertCurrent(); if (!commands[id]) return
          switch (id) {
            case "text.copy": await tableCopy(api, clip(), false); return
            case "text.cut": await tableCopy(api, clip(), true); return
            case "text.delete": api.restore(); api.remove(); return
            case "text.paste": case "text.pastePlain": await tablePaste(api, clip(), id === "text.pastePlain"); return
            case "text.undo": api.undo(); return
            case "text.redo": api.redo(); return
            case "text.selectAll": api.restore(); api.selectAll(); return
          }
        },
      }
    },
    protectRightMouseDown(target) {
      // While cells are range-selected, a right click inside the range keeps it (WB-120 右键路径).
      const api = alive(view) ? tableIn(view, target) : null
      return !!api?.ranging() && !!target.closest("th.in-range,td.in-range")
    },
  })
}
