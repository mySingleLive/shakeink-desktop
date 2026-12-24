"use client"
/**
 * docs/630 §4.6 (phase 7): the selection AI text host of a live editor (`MarkdownEditor live.ai`), mounted by
 * LiveEditorChrome inside the editor root.
 * - Publishers: the live preview (mouse release, double-click, 300 ms after the last key; `view: "live"`), Monaco in
 *   the code view and the split view's left pane (`view: "edit"`), the table control's cell text card and the AI row
 *   of its table card (live/table/widget.ts). Anchors carry source offsets (CRLF counted as two).
 * - `TextSelectionHost`: 替换 is one source-level edit in the editable editor — a CodeMirror transaction
 *   (`input.ai`) in the preview, Monaco `executeEdits` between undo stops in the code and split views (focus then goes
 *   to Monaco, at the end of the replacement). The one undo decision (plan §4.6 撤销) is kept here: native undo when
 *   the replacement is still the top of its own editor's stack — the live preview also when it is the read-only split
 *   pane (`whileEditable`) — otherwise a source-level reverse that no editor can undo again. The decision is the pure
 *   `replacementUndo` / `undoTakeover` (src/lib/selection-ai.ts).
 * - Marks (processing range, flash) are painted in the live preview by `live/ai-marks.ts`.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MutableRefObject } from "react"
import { createPortal } from "react-dom"
import { Text, Transaction } from "@codemirror/state"
import type { EditorView } from "@codemirror/view"
import { undo as cmUndo, undoDepth } from "@codemirror/commands"
import type { editor as MonacoEditor } from "monaco-editor"
import { selectionSnapshot } from "@/lib/comment-selection"
import { replacementUndo, reverseUndo, undoTakeover, type TextKind, type UndoSituation } from "@/lib/selection-ai"
import { diagramBlockRange } from "@/lib/diagram-ai"
import type { SelectionCommentBridge, SelectionCommentSnapshot } from "@/components/comments/selection-comment-bridge"
import type { SelectionTask } from "@/components/content/selection-ai/use-selection-ai"
import { useSelectionAiLayer, type TextSelectionHost } from "@/components/content/selection-ai/useSelectionAiLayer"
import { SelectionAiRow, type SelectionAiRowProps } from "@/components/content/selection-ai/SelectionAiRow"
import type { SelectionAnchor, SelectionTarget } from "../MarkdownEditor"
import { fromSource, toSource } from "./eol"
import { setLiveAiMarks } from "./ai-marks"
import { liveFormatTarget, monacoFormatTarget } from "./format-targets"
import { setLiveUndoOverride } from "./history"
import { whileEditable } from "./LiveMarkdownView"
import { tableAiRows, tableTextTools, type CellTextContext, type TableAiTarget } from "./table/widget"
import { diagramStatus, diagramSyntax, diagramTools } from "./diagram"
import { caretOutside, caretUnfolds, diagramBlock, diagramBlockAround, diagramBlockAt, mermaidBlockEndingAt } from "./diagram-range"

type Monaco = MonacoEditor.IStandaloneCodeEditor
type Record = { at: number; replacement: string; original: string; diagram: boolean } & ({ editor: "live"; depth: number } | { editor: "monaco"; instance: Monaco; version: number })

export interface LiveSelectionAiProps {
  ai: { novelId: string; kind: TextKind }
  view: EditorView
  monaco: Monaco | null
  mode: "edit" | "split" | "preview"
  readOnly: boolean
  value: string
  root(): HTMLElement | null
  outside(): HTMLElement | null
  /** docs/648: the editor grows with its content; what the author sees is the panel column that scrolls it. */
  grow?: boolean
  bridge?: SelectionCommentBridge
  composerSink?: MutableRefObject<SelectionCommentBridge["onComposerChange"]>
}

const inWidget = (t: EventTarget | null) => !!(t as Element | null)?.closest?.("[data-live-widget]")
const lineRects = (a: { left: number; top: number; bottom: number }, b: { left: number; top: number; bottom: number }, content: DOMRect) =>
  Math.abs(a.top - b.top) < 2 ? [new DOMRect(a.left, a.top, Math.max(1, b.left - a.left), a.bottom - a.top)]
    : [new DOMRect(a.left, a.top, Math.max(1, content.right - a.left), a.bottom - a.top), new DOMRect(content.left, b.top, Math.max(1, b.left - content.left), b.bottom - b.top)]

export function LiveSelectionAi({ ai, view, monaco, mode, readOnly, value, root, outside, grow = false, bridge, composerSink }: LiveSelectionAiProps) {
  const modeRef = useRef(mode); modeRef.current = mode
  const monacoRef = useRef(monaco); monacoRef.current = monaco
  const record = useRef<Record | null>(null)
  /** The text publisher's pending run after a key (300 ms); a press on a diagram card must not be followed by it. */
  const pendingPublish = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** The source of the editor the author edits: the live preview, or Monaco in the code and split views. */
  const editableText = () => modeRef.current === "preview" ? view.state.sliceDoc() : monacoRef.current?.getModel()?.getValue() ?? view.state.sliceDoc()

  // A standard field can also grow taller than the form it sits in. In that case the outer
  // scroll column determines which lines and controls are visible.
  const column = useCallback(() => {
    const editor = root()
    if (!editor) return null
    for (let e = editor.parentElement; e; e = e.parentElement) {
      const y = getComputedStyle(e).overflowY
      if ((y === "auto" || y === "scroll") && e.scrollHeight > e.clientHeight) {
        return grow || editor.offsetHeight > e.clientHeight ? e : null
      }
    }
    return null
  }, [root, grow])
  const viewportOf = (box: DOMRect) => {
    const c = column()
    if (!c) return box
    const r = c.getBoundingClientRect(), top = Math.max(box.top, r.top), bottom = Math.min(box.bottom, r.bottom)
    const left = Math.max(box.left, r.left), right = Math.min(box.right, r.right)
    return new DOMRect(left, top, Math.max(0, right - left), Math.max(0, bottom - top))
  }
  const scrollByOf = (fallback: (dy: number) => void) => (dy: number) => { const c = column(); if (c) c.scrollTop += dy; else fallback(dy) }

  /** Writes `text` over source [start, end) in the editable editor; `history: false` for a reverse no editor may undo. */
  const write = (start: number, end: number, text: string, history: boolean): Record["editor"] | null => {
    if (modeRef.current === "preview") {
      const src = view.state.sliceDoc(), a = fromSource(src, start), b = fromSource(src, end), insert = Text.of(text.split(/\r\n|\n/))
      view.dispatch({ changes: { from: a, to: b, insert }, selection: { anchor: a + insert.length }, scrollIntoView: true, userEvent: "input.ai",
        annotations: history ? [] : [Transaction.addToHistory.of(false)] })
      view.focus()
      return "live"
    }
    const e = monacoRef.current, m = e?.getModel()
    if (!e || !m) return null
    const p = m.getPositionAt(start), q = m.getPositionAt(end)
    const range = { startLineNumber: p.lineNumber, startColumn: p.column, endLineNumber: q.lineNumber, endColumn: q.column }
    if (history) { e.pushUndoStop(); e.executeEdits("selection-ai", [{ range, text }]); e.pushUndoStop() }
    else m.applyEdits([{ range, text }])
    const endPos = m.getPositionAt(start + text.length)
    e.setPosition(endPos); e.revealPositionInCenterIfOutsideViewport(endPos); e.focus()
    return "monaco"
  }

  /* ---- docs/701: a pressed diagram card is selected as a whole ---- */
  const diagram = useRef<{ wrap: HTMLElement; card: HTMLElement; size: ResizeObserver | null; preview: boolean; from: number; to: number; anchor: SelectionAnchor | null } | null>(null)
  const drop = useCallback((wrap: HTMLElement | null, close: boolean) => {
    const cur = diagram.current
    if (!cur || (wrap && cur.wrap !== wrap)) return
    cur.card.classList.remove("selected"); cur.size?.disconnect(); diagram.current = null
    // While a task is processing the panel owns the editor: only the mark goes (its card may be gone).
    if (close && !layerRef.current.busy) layerRef.current.close()
  }, [])
  const validateReplacement = useCallback(async (task: SelectionTask, text: string) =>
    // LF, like the result card draws it (docs/702): the same source then answers the check from the render cache.
    task.target?.type === "diagram" && (await diagramSyntax(text.replace(/\r\n?/g, "\n"))) === "invalid" ? "结果不是合法的图表源码，无法替换" : null, [])

  /** docs/701: the caret leaves the diagram block whose source is [start, end) (source offsets), so the block is drawn. */
  const leaveBlock = (start: number, end: number) => {
    const src = view.state.sliceDoc(), doc = view.state.doc
    // docs/702 code review M2: the whole block, fences included. A range that starts at the body puts `before` on the
    // opening fence's own line break, which lies inside the block: when nothing usable follows (the block ends the
    // document, or another block follows without a blank line) the caret would stay in the block and unfold it.
    const b = diagramBlockRange(src, start, end)
    const block = b ? { from: fromSource(src, b.from), to: fromSource(src, b.to) }
      : { from: doc.lineAt(fromSource(src, start)).from, to: doc.lineAt(Math.min(doc.length, fromSource(src, end) + 1)).to }
    const at = caretOutside(view.state, block)
    if (at !== null) view.dispatch({ selection: { anchor: at }, userEvent: "select" })
  }

  /** docs/702: the selected diagram's card shows a syntax error (not "still drawing", not "Mermaid unavailable"). */
  const diagramBroken = () => { const cur = diagram.current; return !!cur && diagramStatus(cur.card) === "error" }
  /** docs/702: the caret at CodeMirror position `pos` sits in a mermaid block → move it next to that block. */
  const leaveBlockAt = (pos: number) => {
    let block: { from: number; to: number } | null = null
    try { block = diagramBlockAround(view, pos) } catch { block = null }
    if (!block) block = mermaidBlockEndingAt(view.state.doc, pos)
    if (!block) return
    const at = caretOutside(view.state, block)
    if (at !== null) view.dispatch({ selection: { anchor: at }, userEvent: "select" })
  }
  /** docs/702: after a diagram replacement was undone the caret must not stay inside the restored block. The record's
   *  own range covers the restored source; an undone 添加文字描述 has no original text (the caret is at the block's end). */
  const leaveRestoredBlock = (r: Record) => {
    // The restored text is the block's source again → the record's own range (line arithmetic). A restored whole
    // block (换成文字) or an undone insertion (添加文字描述) has no such range: the caret's own block is used.
    const b = diagramBlockRange(editableText(), r.at, r.at + r.original.length)
    if (b && b.bodyFrom === r.at && b.bodyTo === r.at + r.original.length) leaveBlock(r.at, r.at + r.original.length)
    else leaveBlockAt(view.state.selection.main.head)
  }

  const host: TextSelectionHost = {
    kind: "text", novelId: ai.novelId, textKind: ai.kind, disabled: readOnly,
    validateReplacement,
    diagramBroken,
    liveText: editableText,
    revision: editableText,
    applyReplacement(range, text, target) {
      const source = editableText(), original = source.slice(range.start, range.end), diagram = target?.type === "diagram"
      // docs/702: only a result that replaces the block's own source needs the caret moved out afterwards; 换成文字
      // leaves no block and 添加文字描述 leaves the caret after the block already. Decided on the text before the write
      // (after it the block's source has a new length).
      const block = diagram ? diagramBlockRange(source, range.start, range.end) : null
      const sourceWrite = !!block && block.bodyFrom === range.start && block.bodyTo === range.end
      const editor = write(range.start, range.end, text, true)
      if (!editor) return false
      const m = monacoRef.current?.getModel()
      record.current = editor === "live" ? { editor, depth: undoDepth(view.state), at: range.start, replacement: text, original, diagram }
        : { editor, instance: monacoRef.current!, version: m!.getAlternativeVersionId(), at: range.start, replacement: text, original, diagram }
      // docs/701: a replaced diagram shows as its drawn card again, not as source lines with a preview under them.
      if (sourceWrite && editor === "live") leaveBlock(range.start, range.start + text.length)
      return true
    },
    undoNeedsTakeover: receiver => undoTakeover(situation(), receiver),
    undoReplacement() {
      const r = record.current, decision = replacementUndo(situation())
      record.current = null
      if (!r) return "changed"
      const end = r.at + r.replacement.length
      if (decision.kind === "native-live") {
        // Monaco (code view, split left pane) gets the same change outside its undo stack first, so neither editor
        // can bring it back; then CodeMirror's own undo — also when it is the read-only split pane.
        const e = modeRef.current !== "preview" ? monacoRef.current : null, m = e?.getModel()
        if (m && m.getValue().slice(r.at, end) === r.replacement) {
          const p = m.getPositionAt(r.at), q = m.getPositionAt(end)
          m.applyEdits([{ range: { startLineNumber: p.lineNumber, startColumn: p.column, endLineNumber: q.lineNumber, endColumn: q.column }, text: r.original }])
        }
        whileEditable(view, () => { cmUndo(view) })
        if (e) e.focus(); else view.focus()
        if (r.diagram && modeRef.current === "preview") leaveRestoredBlock(r)
        return "ok"
      }
      if (decision.kind === "native-monaco" && r.editor === "monaco") { r.instance.trigger("selection-ai", "undo", null); r.instance.focus(); return "ok" }
      const plan = reverseUndo(editableText(), r.at, r.replacement, r.original)
      if (plan.kind !== "reverse") return "changed"
      write(plan.start, plan.end, plan.text, false)
      if (r.diagram && modeRef.current === "preview") leaveRestoredBlock(r)
      return "ok"
    },
  }
  /** The undo situation now (plan §4.6 撤销): the record, CodeMirror's depth, the mounted Monaco, the view. */
  function situation(): UndoSituation {
    const r = record.current, e = monacoRef.current, m = e?.getModel()
    return {
      record: r ? (r.editor === "live" ? { editor: "live", depth: r.depth } : { editor: "monaco", version: r.version }) : null,
      liveDepth: undoDepth(view.state),
      monaco: e && m ? { same: r?.editor === "monaco" && r.instance === e, version: m.getAlternativeVersionId() } : null,
      mode: modeRef.current,
    }
  }
  // Reposition the panel when the editor or the form resizes while an action is running.
  const [, setOutside] = useState<boolean | null>(null)
  useEffect(() => {
    const r = root()
    if (!r || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(() => setOutside(r.offsetHeight < 300 || !!column()))
    observer.observe(r)
    for (let el = r.parentElement; el; el = el.parentElement) {
      if (["auto", "scroll"].includes(getComputedStyle(el).overflowY)) observer.observe(el)
    }
    return () => observer.disconnect()
  }, [root, column])
  const layer = useSelectionAiLayer(host, {
    root, bridge, onRelease: () => drop(null, false),
    panelHost: () => {
      const r = root()
      if (grow || column() || (r && r.offsetHeight < 300)) return outside()
      return r
    },
  })
  const actions = layer.selectionActions
  const actionsRef = useRef(actions); actionsRef.current = actions
  const layerRef = useRef(layer); layerRef.current = layer

  /* The live bridge's composer state closes the card (MarkdownEditor wires `onComposerChange` to this sink). */
  useEffect(() => {
    if (!composerSink) return
    composerSink.current = layer.onComposerChange
    return () => { if (composerSink.current === layer.onComposerChange) composerSink.current = undefined }
  }, [composerSink, layer.onComposerChange])

  /* An edit (local or synced) moves the tracked range, ends the undo offer and checks the selection. */
  useEffect(() => { layerRef.current.onEdited(); if (diagram.current && !diagram.current.card.isConnected) drop(null, true) }, [value]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setLiveUndoOverride(view, () => layerRef.current.liveUndoOverride()); return () => setLiveUndoOverride(view, null) }, [view])
  useEffect(() => { actions.onEditor?.(monaco); return () => { if (monaco) actionsRef.current.onEditor?.(null) } }, [monaco]) // eslint-disable-line react-hooks/exhaustive-deps

  /* Processing highlight and flash in the live preview (source → CodeMirror positions). */
  const marksKey = JSON.stringify(actions.marks)
  useEffect(() => {
    const src = view.state.sliceDoc()
    view.dispatch({ effects: setLiveAiMarks.of(actions.marks.map(m => ({ from: fromSource(src, m.start), to: fromSource(src, m.end), className: m.className ?? "selection-ai-range" }))) })
  }, [marksKey]) // eslint-disable-line react-hooks/exhaustive-deps

  /* ---- live preview publisher ---- */
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null, pressed = false
    const anchor = (): SelectionAnchor | null => {
      const sel = view.state.selection.main
      if (sel.empty || !view.state.sliceDoc(sel.from, sel.to).trim()) return null
      const src = view.state.sliceDoc(), from = sel.from, to = sel.to
      const snapshot = selectionSnapshot(src, toSource(src, from), toSource(src, to))
      return {
        snapshot: { ...snapshot, line: view.state.doc.lineAt(to).number }, view: "live", target: { type: "text" },
        rects: () => {
          const s = view.state.selection.main, a = view.coordsAtPos(s.from, 1), b = view.coordsAtPos(s.to, -1)
          return a && b && !s.empty ? lineRects(a, b, view.contentDOM.getBoundingClientRect()) : []
        },
        viewport: () => viewportOf(view.scrollDOM.getBoundingClientRect()),
        scrollBy: scrollByOf(dy => { view.scrollDOM.scrollTop += dy }),
        reselect: () => { view.focus(); view.dispatch({ selection: { anchor: from, head: to } }) },
        collapse: () => { view.dispatch({ selection: { anchor: view.state.selection.main.to } }); view.focus() },
        format: view.state.readOnly ? undefined : liveFormatTarget(view, () => publish()),
      }
    }
    const publish = () => {
      if (timer) clearTimeout(timer)
      timer = pendingPublish.current = null
      if (view.composing || inWidget(document.activeElement)) return
      actionsRef.current.onSelection(anchor())
    }
    const schedule = (ms: number) => { if (timer) clearTimeout(timer); timer = pendingPublish.current = setTimeout(publish, ms) }
    const down = (e: MouseEvent) => { if (inWidget(e.target) || e.button !== 0) return; pressed = true; if (timer) clearTimeout(timer); pendingPublish.current = null; actionsRef.current.onSelection(null) }
    const up = () => { if (!pressed) return; pressed = false; schedule(0) }
    const dbl = (e: MouseEvent) => { if (!inWidget(e.target)) schedule(0) }
    const keyup = (e: KeyboardEvent) => { if (e.key === "Escape" || inWidget(e.target)) return; schedule(300) }
    const compose = () => { if (timer) clearTimeout(timer) }
    const scroll = () => actionsRef.current.onViewportChange()
    const context = () => actionsRef.current.onSelection(null)
    view.dom.addEventListener("mousedown", down); window.addEventListener("mouseup", up, true); view.dom.addEventListener("dblclick", dbl)
    view.contentDOM.addEventListener("keyup", keyup); view.contentDOM.addEventListener("compositionstart", compose)
    view.scrollDOM.addEventListener("scroll", scroll, { passive: true }); view.contentDOM.addEventListener("contextmenu", context)
    return () => {
      if (timer) clearTimeout(timer)
      pendingPublish.current = null
      view.dom.removeEventListener("mousedown", down); window.removeEventListener("mouseup", up, true); view.dom.removeEventListener("dblclick", dbl)
      view.contentDOM.removeEventListener("keyup", keyup); view.contentDOM.removeEventListener("compositionstart", compose)
      view.scrollDOM.removeEventListener("scroll", scroll); view.contentDOM.removeEventListener("contextmenu", context)
    }
  }, [view])

  /* ---- Monaco publisher (code view, split left pane) ---- */
  useEffect(() => {
    const e = monaco
    if (!e) return
    let timer: ReturnType<typeof setTimeout> | null = null, mouseDown = false
    const publish = () => {
      timer = null
      const m = e.getModel(), range = e.getSelection(), a = actionsRef.current
      if (!m || !range || range.isEmpty()) { a.onSelection(null); return }
      const snapshot = selectionSnapshot(m.getValue(), m.getOffsetAt(range.getStartPosition()), m.getOffsetAt(range.getEndPosition()))
      if (!snapshot.quote.trim()) { a.onSelection(null); return }
      const lineHeight = e.getOption(75 as never) as number
      a.onSelection({
        snapshot: { ...snapshot, line: range.getEndPosition().lineNumber }, view: "edit", target: { type: "text" },
        rects: () => {
          const hostBox = e.getDomNode()?.getBoundingClientRect(), current = e.getSelection(), layout = e.getLayoutInfo()
          if (!hostBox || !current || current.isEmpty()) return []
          const p = e.getScrolledVisiblePosition(current.getStartPosition()), q = e.getScrolledVisiblePosition(current.getEndPosition())
          if (!p || !q) return []
          const right = hostBox.left + layout.contentLeft + layout.contentWidth
          return lineRects({ left: hostBox.left + p.left, top: hostBox.top + p.top, bottom: hostBox.top + p.top + lineHeight }, { left: hostBox.left + q.left, top: hostBox.top + q.top, bottom: hostBox.top + q.top + lineHeight },
            new DOMRect(hostBox.left + layout.contentLeft, hostBox.top, right - hostBox.left - layout.contentLeft, hostBox.height))
        },
        viewport: () => { const b = e.getDomNode()?.getBoundingClientRect(); return b ? viewportOf(b) : null },
        scrollBy: scrollByOf(dy => e.setScrollTop(e.getScrollTop() + dy)),
        reselect: () => { e.setSelection(range); e.focus() },
        format: readOnly ? undefined : monacoFormatTarget(e, () => publish()),
      })
    }
    const schedule = (delay: number) => { if (timer) clearTimeout(timer); timer = setTimeout(publish, delay) }
    // As in the chapter editor: a window mouseup ends the press (Monaco's onMouseUp is not guaranteed after a double click).
    const release = () => { if (!mouseDown) return; mouseDown = false; schedule(0) }
    window.addEventListener("mouseup", release, true)
    const dom = e.getDomNode(), dbl = () => { mouseDown = false; schedule(0) }
    dom?.addEventListener("dblclick", dbl)
    const disposables = [
      e.onMouseDown(() => { mouseDown = true; if (timer) clearTimeout(timer); actionsRef.current.onSelection(null) }),
      e.onMouseUp(() => { mouseDown = false; schedule(0) }),
      e.onDidChangeCursorSelection(ev => {
        if (ev.selection.isEmpty()) { if (timer) clearTimeout(timer); if (!mouseDown) actionsRef.current.onSelection(null); return }
        schedule(mouseDown ? 400 : 300)
      }),
      e.onDidScrollChange(() => actionsRef.current.onViewportChange()),
      e.onDidLayoutChange(() => actionsRef.current.onViewportChange()),
      e.onContextMenu(() => actionsRef.current.onSelection(null)),
    ]
    return () => { if (timer) clearTimeout(timer); window.removeEventListener("mouseup", release, true); dom?.removeEventListener("dblclick", dbl); disposables.forEach(d => d.dispose()) }
  }, [monaco, readOnly])

  /* ---- the table control: AI rows of table cards, cell text cards ---- */
  const [rows, setRows] = useState<{ el: HTMLElement; target: () => TableAiTarget; refit(): void; id: number }[]>([])
  const seq = useRef(0)
  const tableAnchor = (t: TableAiTarget, rect: () => DOMRect[], extra: Partial<SelectionAnchor> = {}): SelectionAnchor => {
    const src = view.state.sliceDoc(), s = toSource(src, t.from), e = toSource(src, t.to)
    const target: SelectionTarget = t.type === "text" ? { type: "text", cell: true } : t.type === "table" ? { type: "table", from: s, to: e } : { type: "cells", from: s, to: e, range: t.range!, rows: t.rows! }
    return { snapshot: { ...selectionSnapshot(src, s, e), line: view.state.doc.lineAt(t.to).number }, view: "live", target, rects: rect,
      viewport: () => viewportOf(view.scrollDOM.getBoundingClientRect()), scrollBy: scrollByOf(dy => { view.scrollDOM.scrollTop += dy }), reselect: () => {}, ...extra }
  }
  const cellShown = useRef(false)
  useEffect(() => {
    tableAiRows.set(view, {
      create: (target, refit) => {
        const el = document.createElement("div")
        el.className = "sai-toolbar selection-ai-toolbar"; el.setAttribute("role", "toolbar"); el.setAttribute("aria-label", "AI 助手"); el.setAttribute("data-selection-ai-layer", "")
        setRows(list => [...list.filter(r => r.el.isConnected), { el, target, refit, id: ++seq.current }])
        return el
      },
      // The table's widget was destroyed or its card rebuilt: its portal goes now (code review phase 7 S6).
      remove: el => setRows(list => list.some(r => r.el === el) ? list.filter(r => r.el !== el) : list),
    })
    tableTextTools.set(view, {
      show: (ctx: CellTextContext) => {
        cellShown.current = true
        actionsRef.current.onSelection(tableAnchor(ctx.target(), ctx.rects, { format: ctx.format, reselect: ctx.reselect, collapse: ctx.collapse }))
      },
      hide: () => { if (!cellShown.current) return; cellShown.current = false; actionsRef.current.onSelection(null) },
    })
    return () => { tableAiRows.delete(view); tableTextTools.delete(view) }
  }, [view]) // eslint-disable-line react-hooks/exhaustive-deps

  /* ---- docs/701: the diagram card's anchor. Its range is the whole block's source and is read again on every access
     (cached per document version), so a document changed from outside never leaves the toolbar on stale offsets. ---- */
  const diagramAnchor = (wrap: HTMLElement, card: HTMLElement): SelectionAnchor => {
    let cache: { doc: Text; version: number; snapshot: SelectionCommentSnapshot } | null = null
    let self: SelectionAnchor | null = null
    /** The card of the moment: the same selection comes back as a new element after it left the viewport. */
    const live = () => (self && diagram.current?.anchor === self ? diagram.current : { wrap, card })
    const snapshot = () => {
      const doc = view.state.doc, version = monacoRef.current?.getModel()?.getAlternativeVersionId() ?? 0
      if (!cache || cache.doc !== doc || cache.version !== version) {
        let next: SelectionCommentSnapshot | null = null
        try {
          const b = diagramBlockAt(view, live().wrap)
          if (b) {
            const src = editableText(), s = toSource(src, b.bodyFrom), e = toSource(src, b.bodyTo)
            next = { ...selectionSnapshot(src, s, e), line: doc.lineAt(b.bodyTo).number }
            // The card is in the document again after an outside change: remember where its block is now.
            if (self && diagram.current?.anchor === self) { diagram.current.from = b.from; diagram.current.to = b.to }
          }
        } catch { /* the card is gone or unmeasured */ }
        // Only a snapshot read from this version of the document is cached under it; otherwise the next read tries again.
        if (next) cache = { doc, version, snapshot: next }
      }
      if (!cache) throw new Error("图表已不在文档中")
      return cache.snapshot
    }
    const first = snapshot()
    return self = {
      get snapshot() { return snapshot() },
      view: "live", target: { type: "diagram", from: first.startOffset, to: first.endOffset },
      rects: () => [live().card.getBoundingClientRect()],
      viewport: () => viewportOf(view.scrollDOM.getBoundingClientRect()),
      scrollBy: scrollByOf(dy => { view.scrollDOM.scrollTop += dy }),
      // Back from the request box: the toolbar takes the next Escape, as it does for text (the press must reach the
      // editor's own Escape owner).
      reselect: () => { live().card.classList.add("selected"); view.focus() },
      collapse: () => drop(null, false),
    }
  }
  useEffect(() => {
    const select = ({ wrap, card, preview }: { wrap: HTMLElement; card: HTMLElement; preview: boolean }) => {
      if (!actionsRef.current.active) return
      const block = diagramBlockAt(view, wrap)
      if (!block || !block.body.trim()) return
      // A text selection and a selected diagram never coexist: the caret goes next to the block (inside it for the
      // preview under the source, so that the preview stays).
      const sel = view.state.selection.main, inside = sel.from >= block.from && sel.to <= block.to
      // The caret must not unfold a block when the press focuses the editor: not the pressed one, and not a
      // neighbour it happens to rest in (two diagrams without a blank line between them).
      if (preview ? !sel.empty : !sel.empty || inside || caretUnfolds(view.state, sel.head)) {
        const at = preview ? (sel.to >= block.from && sel.to <= block.to ? sel.to : block.bodyFrom) : caretOutside(view.state, block)
        // The block is the whole document: nothing lies outside it, so the press opens its source, as before.
        if (at === null) return
        view.dispatch({ selection: { anchor: at }, userEvent: "select" })
      }
      let anchor: SelectionAnchor
      try { anchor = diagramAnchor(wrap, card) } catch { return }
      if (!actionsRef.current.onSelection(anchor)) return
      // A press inside the 300 ms after a key would otherwise be followed by the text publisher's pending run, which
      // closes the toolbar again.
      if (pendingPublish.current) { clearTimeout(pendingPublish.current); pendingPublish.current = null }
      diagram.current?.card.classList.remove("selected"); diagram.current?.size?.disconnect()
      card.classList.add("selected")
      const size = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => actionsRef.current.onViewportChange()) : null
      size?.observe(card)
      diagram.current = { wrap, card, size, preview, from: block.from, to: block.to, anchor }
    }
    /** The widget's DOM was destroyed: only a card that left the viewport keeps its selection (it comes back with
     *  `reborn`); an opened source, a deleted or changed block and a read-only switch end it. */
    const gone = (wrap: HTMLElement, readOnly: boolean) => {
      const cur = diagram.current
      if (!cur || cur.wrap !== wrap) return
      // The widget's DOM is on its way out: its position can no longer be asked for, so the block is looked up where
      // the selection last saw it (kept current while the card was in the document).
      const doc = view.state.doc, sel = view.state.selection.main
      const b = cur.to <= doc.length ? diagramBlock(doc, cur.from, cur.to) : null
      const keep = !!b && b.from === cur.from && b.to === cur.to && /^\s*(`{3,}|~{3,})\s*mermaid\s*$/i.test(b.first.text)
        && readOnly === view.state.readOnly && (cur.preview || !(sel.from >= b.from && sel.to <= b.to))
      if (keep) { cur.size?.disconnect(); cur.card.classList.remove("selected") } else drop(wrap, true)
    }
    /** A card was created: a selection whose card had left the viewport takes it back when it is the same block. */
    const reborn = (wrap: HTMLElement, card: HTMLElement, preview: boolean) => {
      const cur = diagram.current
      if (!cur || cur.card.isConnected || cur.wrap === wrap) return
      let b = null
      try { b = diagramBlockAt(view, wrap) } catch { b = null }
      if (!b || b.from !== cur.from || b.to !== cur.to) return
      const sel = view.state.selection.main
      // The card came back as the source's preview although a drawn card was selected (the cursor went into the
      // block while it was out of view): the selection ends there.
      if (preview && !cur.preview && sel.from >= b.from && sel.to <= b.to) { drop(null, true); return }
      cur.wrap = wrap; cur.card = card; cur.preview = preview
      card.classList.add("selected")
      const size = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => actionsRef.current.onViewportChange()) : null
      size?.observe(card); cur.size = size
      // The toolbar was hidden while the card was away: place it on the card again.
      actionsRef.current.onViewportChange()
    }
    /** docs/702: the selected card's drawing status changed (修复语法 appears / disappears). */
    const changed = (wrap: HTMLElement) => { if (diagram.current?.wrap === wrap) actionsRef.current.onViewportChange() }
    diagramTools.set(view, { select, drop, gone, reborn, changed })
    return () => { diagramTools.delete(view); drop(null, false) }
  }, [view, drop]) // eslint-disable-line react-hooks/exhaustive-deps
  /* docs/612 §2.4: switching the view closes the toolbar and the request box. */
  useEffect(() => { drop(null, true) }, [mode, drop])

  return <>
    {actions.layer}
    {rows.map(r => createPortal(<TableAiRow key={r.id} row={r} props={layer.aiRowFor(() => tableAnchor(r.target(), () => [r.el.getBoundingClientRect()], { reselect: () => (r.el.closest(".cm-md-table-wrap")?.querySelector("td,th") as HTMLElement | null)?.focus() }))} />, r.el))}
  </>
}

/** One table card's AI row; the card is fitted again once the row has rendered (its width is measured). */
function TableAiRow({ row, props }: { row: { refit(): void }; props: SelectionAiRowProps }) {
  useLayoutEffect(() => { row.refit() }, [row, props.blockedReason, props.canComment])
  return <SelectionAiRow {...props} />
}
