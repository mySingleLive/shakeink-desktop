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
import { useEffect, useLayoutEffect, useRef, useState, type MutableRefObject } from "react"
import { createPortal } from "react-dom"
import { Text, Transaction } from "@codemirror/state"
import type { EditorView } from "@codemirror/view"
import { undo as cmUndo, undoDepth } from "@codemirror/commands"
import type { editor as MonacoEditor } from "monaco-editor"
import { selectionSnapshot } from "@/lib/comment-selection"
import { replacementUndo, reverseUndo, undoTakeover, type TextKind, type UndoSituation } from "@/lib/selection-ai"
import type { SelectionCommentBridge } from "@/components/comments/selection-comment-bridge"
import { useSelectionAiLayer, type TextSelectionHost } from "@/components/content/selection-ai/useSelectionAiLayer"
import { SelectionAiRow, type SelectionAiRowProps } from "@/components/content/selection-ai/SelectionAiRow"
import type { SelectionAnchor, SelectionTarget } from "../MarkdownEditor"
import { fromSource, toSource } from "./eol"
import { setLiveAiMarks } from "./ai-marks"
import { liveFormatTarget, monacoFormatTarget } from "./format-targets"
import { setLiveUndoOverride } from "./history"
import { whileEditable } from "./LiveMarkdownView"
import { tableAiRows, tableTextTools, type CellTextContext, type TableAiTarget } from "./table/widget"

type Monaco = MonacoEditor.IStandaloneCodeEditor
type Record = { at: number; replacement: string; original: string } & ({ editor: "live"; depth: number } | { editor: "monaco"; instance: Monaco; version: number })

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
  /** The source of the editor the author edits: the live preview, or Monaco in the code and split views. */
  const editableText = () => modeRef.current === "preview" ? view.state.sliceDoc() : monacoRef.current?.getModel()?.getValue() ?? view.state.sliceDoc()

  /**
   * docs/648: in a content-sized editor (grow) nothing scrolls inside the editor, so the visible area is the panel
   * column that scrolls it — the first overflow-y auto/scroll ancestor with room to scroll (the one LiveEditorChrome's
   * revealSlot scrolls). The selection card, the request box and the table cards measure against that area.
   */
  const column = () => {
    if (!grow) return null
    for (let e = root()?.parentElement ?? null; e; e = e.parentElement) {
      const y = getComputedStyle(e).overflowY
      if ((y === "auto" || y === "scroll") && e.scrollHeight > e.clientHeight) return e
    }
    return null
  }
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

  const host: TextSelectionHost = {
    kind: "text", novelId: ai.novelId, textKind: ai.kind, disabled: readOnly,
    liveText: editableText,
    revision: editableText,
    applyReplacement(range, text) {
      const original = editableText().slice(range.start, range.end)
      const editor = write(range.start, range.end, text, true)
      if (!editor) return false
      const m = monacoRef.current?.getModel()
      record.current = editor === "live" ? { editor, depth: undoDepth(view.state), at: range.start, replacement: text, original }
        : { editor, instance: monacoRef.current!, version: m!.getAlternativeVersionId(), at: range.start, replacement: text, original }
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
        return "ok"
      }
      if (decision.kind === "native-monaco" && r.editor === "monaco") { r.instance.trigger("selection-ai", "undo", null); r.instance.focus(); return "ok" }
      const plan = reverseUndo(editableText(), r.at, r.replacement, r.original)
      if (plan.kind !== "reverse") return "changed"
      write(plan.start, plan.end, plan.text, false)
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
  /* Review S1: the panel's place follows the editor's height while it is open (a resize across 300 px re-renders it
     into the editor or the outside slot), not only the height it had when it opened. */
  const [, setSmall] = useState<boolean | null>(null)
  useEffect(() => {
    const r = root()
    if (!r || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(() => setSmall(r.offsetHeight < 300))
    observer.observe(r)
    return () => observer.disconnect()
  }, [root])
  const layer = useSelectionAiLayer(host, {
    root, bridge,
    // v18: inside the editor, 16 px above its bottom edge; editors under 300 px get it below them.
    panelHost: () => { if (grow) return outside(); const r = root(); return r && r.offsetHeight < 300 ? outside() : r },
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
  useEffect(() => { layerRef.current.onEdited() }, [value])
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
      timer = null
      if (view.composing || inWidget(document.activeElement)) return
      actionsRef.current.onSelection(anchor())
    }
    const schedule = (ms: number) => { if (timer) clearTimeout(timer); timer = setTimeout(publish, ms) }
    const down = (e: MouseEvent) => { if (inWidget(e.target) || e.button !== 0) return; pressed = true; if (timer) clearTimeout(timer); actionsRef.current.onSelection(null) }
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
