"use client"
/**
 * docs/630 §4.2: React wrapper of the CodeMirror live preview.
 * - Controlled `value` / `onChange`: `onChange` fires only after author or command transactions; a changed `value`
 *   is applied as one minimal common-prefix/suffix replacement outside the undo history, deferred until
 *   `compositionend` during IME input; a value equal to the document produces no transaction.
 * - Line endings: an all-CRLF document uses `lineSeparator: "\r\n"` and reports `state.sliceDoc()`, so CRLF survives
 *   opening and editing; mixed endings open untouched and become `\n` on the first edit. The handle speaks source
 *   offsets (`eol.ts`).
 * - `readOnly` and the placeholder live in compartments: changing them never rebuilds the view. `readOnly` is
 *   reconfigured in a layout effect, before the parent's layout effects run (an insert right after split → preview).
 * - IME (review 2 S6): no `onChange` during a composition; a value that arrives meanwhile is mapped over the
 *   composition's changes when it ends, then the merged text is reported once.
 * - Streaming read-only views (StoryWorkflowPanel) apply the latest value at most once per frame (plan §4.2).
 * - CRLF documents: text that native paste / drop inserts (CodeMirror splits it on the document's separator only)
 *   is re-split on any line break, so it becomes real lines (review 2 M4).
 * - `extensions` (the chrome's comments and split-view sync, phases 5–6) live in a compartment like `readOnly`.
 * - Multi-line text that arrives in one input never reaches the document through the browser's DOM editing
 *   (BUG-630-03, `multiLineInput`): a cancelable `insertText` (Electron's `webContents.insertText`, a paste-like
 *   commit) is applied as one transaction instead; an input method composition (`insertCompositionText`, not
 *   cancelable) has its transactions rewritten from the composition's own range and text.
 * - `whileEditable(view, run)` (docs/630 §4.6 撤销, phase 7): runs a command on a read-only view (the split view's
 *   right pane) with the view editable for that moment, e.g. the selection AI's native undo.
 */
import "./live.css"
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, type Ref } from "react"
import { Annotation, ChangeSet, Compartment, EditorState, Text, Transaction, type ChangeSpec, type Extension } from "@codemirror/state"
import { EditorView, ViewPlugin, placeholder as cmPlaceholder } from "@codemirror/view"
import { isolateHistory } from "@codemirror/commands"
import { ensureSyntaxTree } from "@codemirror/language"
import { detectEol, fromSource, toSource } from "./eol"
import { liveExtensions } from "./extensions"
import { topTables } from "./decorations"

export interface LiveMarkdownHandle {
  view(): EditorView | null
  focus(): void
  /** Selection in source offsets. */
  selection(): { anchor: number; head: number } | null
  setSelection(anchor: number, head?: number, options?: { scroll?: "center" | "nearest" | false }): void
  /** Scrolls so the line holding `offset` (source) is at the top or centre. */
  scrollToOffset(offset: number, align?: "start" | "center"): void
  /** Source offset of the line block at the top edge of the visible area. */
  topOffset(): number
}

interface LiveMarkdownViewProps {
  ref?: Ref<LiveMarkdownHandle>
  value: string
  onChange(value: string): void
  readOnly?: boolean
  placeholder?: string
  ariaLabel?: string
  /** Receives the view once created (and null on destroy). */
  onView?(view: EditorView | null): void
  /** Extra extensions from the chrome (comments, split-view sync; docs/630 phases 5–6), in a compartment: a change
   * reconfigures the view, never rebuilds it. Pass a stable value. */
  extensions?: Extension
}

const NO_EXTENSIONS: Extension = []
const editableRunners = new WeakMap<EditorView, (run: () => void) => void>()
/** Runs `run` with `view` editable (the read-only compartment switched off and back, outside the history). */
export function whileEditable(view: EditorView, run: () => void) {
  const runner = editableRunners.get(view)
  if (runner && view.state.readOnly) runner(run); else run()
}
/** Marks the transactions this wrapper makes to follow `value`; they never call `onChange`. */
const externalSync = Annotation.define<boolean>()
const separator = (value: string): Extension => detectEol(value) === "crlf" ? EditorState.lineSeparator.of("\r\n") : []
/* A read-only view stays focusable (tabindex -1): ⌘A / ⌘C and the menus act on its selection (plan §4.9 只读复制). */
const readOnlyExt = (readOnly: boolean) => [EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly), readOnly ? [EditorView.contentAttributes.of({ tabindex: "-1" }), EditorView.editorAttributes.of({ class: "cm-live-readonly" })] : []]
/** The value as CodeMirror's `doc.toString()` would hold it (line breaks are one `\n`). */
const docText = (value: string) => detectEol(value) === "crlf" ? value.replace(/\r\n/g, "\n") : value.replace(/\r\n?/g, "\n")
/** Common prefix / suffix difference of two LF texts as one change. */
function textDiff(current: string, target: string) {
  let a = 0
  const max = Math.min(current.length, target.length)
  while (a < max && current.charCodeAt(a) === target.charCodeAt(a)) a++
  let b = 0
  while (b < max - a && current.charCodeAt(current.length - 1 - b) === target.charCodeAt(target.length - 1 - b)) b++
  return { from: a, to: current.length - b, insert: Text.of(target.slice(a, target.length - b).split("\n")) }
}
/**
 * Review 2 M4: in a CRLF document, inserted text whose "lines" still hold \n or \r is split into real lines. The fix is
 * a sequential spec after the transaction itself, so its annotations (externalSync, userEvent, history), effects and
 * selection (mapped over the fix: dropped text stays selected) are kept (code review 8+3 S3). A \r ending a line that
 * the insert continues is part of that line break.
 */
const crlfInsert = EditorState.transactionFilter.of(tr => {
  if (!tr.docChanged || tr.startState.lineBreak !== "\r\n") return tr
  const fix: ChangeSpec[] = []
  tr.changes.iterChanges((_a, _b, fromB, _c, inserted) => {
    const lines = [...inserted.iterLines()]
    let pos = fromB
    lines.forEach((line, i) => {
      for (let k = 0; k < line.length; k++) {
        if (line[k] !== "\r" && line[k] !== "\n") continue
        const joined = line[k] === "\r" && k === line.length - 1 && i < lines.length - 1
        fix.push({ from: pos + k, to: pos + k + 1, insert: joined ? "" : Text.of(["", ""]) })
      }
      pos += line.length + 1
    })
  })
  return fix.length ? [tr, { changes: fix, sequential: true }] : tr
})

/**
 * BUG-630-03: Chromium inserts multi-line text input by splitting the line's DOM into new, untracked block elements.
 * The text node's mutation has no tile of its own, so CodeMirror re-reads the whole document from the DOM, and its DOM
 * reader (@codemirror/view 6.44) emits no line break between a block widget and the line after it: the blank lines
 * after diagrams, tables and rules vanished from text the author never touched, and the empty last line merged with
 * the new text. Paste never goes through the DOM. Two input paths carry such text:
 * - a cancelable `insertText` (Electron `webContents.insertText`): prevented and applied as one selection replacement,
 *   its own undo step (`isolateHistory`);
 * - an input method composition (`insertCompositionText`, not cancelable, e.g. a multi-line custom phrase): the browser
 *   edits the DOM anyway, so every text transaction of that composition, from the first input whose text holds a
 *   line break until it ends, is rewritten to the one change the input method meant: the composition's range (from
 *   `compositionstart`, mapped) replaced by the input's text. A composition without line breaks is left to CodeMirror.
 * `composing()` reports the wrapper's own composition state (set at `compositionstart`, before CodeMirror counts it).
 */
function multiLineInput(composing: () => boolean, onAbort: () => void): Extension {
  /** The composition being typed: its range in the document, the latest input's text, and whether it went multi-line. */
  let ime: { from: number; to: number; data: string | null; multi: boolean; ended: boolean } | null = null
  const lines = (text: string) => Text.of(text.split(/\r\n?|\n/))
  /* The range is kept up to date here rather than in an update listener: when the composed text joins a block widget
     CodeMirror's view update can fail part-way, and its update listeners then never run. */
  const rewrite = EditorState.transactionFilter.of(tr => {
    if (!ime || !tr.docChanged) return tr
    // Third review: the range is clamped to the document before every use, so no bookkeeping can make the filter
    // throw (a throwing filter drops the whole update).
    const len = tr.startState.doc.length
    ime.from = Math.min(Math.max(0, ime.from), len); ime.to = Math.min(Math.max(ime.from, ime.to), len)
    const map = () => { ime!.from = tr.changes.mapPos(ime!.from, -1); ime!.to = Math.max(ime!.from, tr.changes.mapPos(ime!.to, 1)) }
    const compose = tr.isUserEvent("input.type.compose"), touches = !!tr.changes.touchesRange(ime.from, ime.to)
    // Re-review N1: plain typing (not `.compose`) at the composition before compositionend means the browser dropped
    // the composition without ending it; stop tracking it so this transaction (and every later one) goes through.
    if (!ime.ended && !compose && touches && tr.isUserEvent("input.type")) { ime = null; onAbort(); return tr }
    // Re-review suggestion: a transaction is the composition's when CodeMirror marks it so (`.compose`: its DOM read may
    // have produced changes anywhere, which is the bug) or, after compositionend, when it touches the composition.
    // Other `input.type` transactions (a command, another view's sync) are only mapped over.
    const input = ime.data !== null && (compose || (ime.ended && touches && tr.isUserEvent("input.type")))
    if (!input) { map(); return tr }
    if (!ime.multi) { map(); ime.to = Math.min(ime.from + lines(ime.data!).length, tr.state.doc.length); return tr }
    const insert = lines(ime.data!), { from, to } = ime
    ime.to = from + insert.length
    if (tr.startState.doc.slice(from, to).eq(insert)) return { selection: { anchor: from + insert.length } }
    return { changes: { from, to, insert }, selection: { anchor: from + insert.length }, scrollIntoView: true, userEvent: tr.annotation(Transaction.userEvent) }
  })
  /* Native listeners on the content (capture): CodeMirror's own handlers skip events whose target is inside a widget,
     and once the composed text joins a block (a line right after a table becomes a table row) the browser may report
     the composition's later input from inside that widget's DOM. A composition that starts in a widget (a table
     cell, which commits its own text) is not tracked. */
  const events = ViewPlugin.define(view => {
    const inWidget = (e: Event) => { const t = e.target as Element | null; return !!t && t !== view.contentDOM && !!t.closest?.("[data-live-widget]") }
    const start = (e: Event) => {
      if (inWidget(e)) { ime = null; return }
      const { from, to } = view.state.selection.main
      ime = { from, to, data: null, multi: false, ended: false }
    }
    const end = () => {
      const ending = ime
      if (ending) { ending.ended = true; setTimeout(() => { if (ime === ending) ime = null }, 0) }
    }
    /* Re-review N1 fallbacks for a composition the browser drops without compositionend: a key that is not part of a
       composition (keyCode 229 is the input method's), or focus leaving the text, ends it. */
    const abort = () => { if (ime && !ime.ended && !view.composing) { ime = null; onAbort() } }
    const key = (e: KeyboardEvent) => { if (!e.isComposing && e.keyCode !== 229) abort() }
    const input = (event: InputEvent) => {
      if (!event.isComposing && event.inputType !== "insertCompositionText") abort()
      if (event.inputType === "insertCompositionText") {
        if (ime && !ime.ended) { ime.data = event.data ?? ""; if (/[\r\n]/.test(ime.data)) ime.multi = true }
        return
      }
      if (event.inputType !== "insertText" || !event.cancelable || event.defaultPrevented || event.isComposing || view.composing || composing() || ime || !event.data) return
      // Fourth review N2: a selection that starts or ends at a table widget's edge or inside it (⌘A, Shift) has no
      // exact DOM counterpart (the browser's selection stops at the widget), so typing replaces CodeMirror's selection.
      // Real-environment re-verification (offline-r8, WE-04): the same holds for any non-empty selection when a block
      // widget sits at the end of the document (an orphan comment bubble) — the browser's own edit reads back with an
      // extra line break. Every non-empty selection therefore replaces CodeMirror's selection; an empty one is left to
      // CodeMirror as before.
      if (!/[\r\n]/.test(event.data) && view.state.selection.main.empty) return
      if (!view.state.facet(EditorView.editable) || view.state.readOnly || inWidget(event)) return // table cells handle their own input
      event.preventDefault()
      // Fifth review S-c: only a multi-line commit is its own undo step; a character typed over a selection groups with
      // the typing after it, as in any document.
      view.dispatch(view.state.replaceSelection(event.data), { scrollIntoView: true, userEvent: "input.type", annotations: /[\r\n]/.test(event.data) ? isolateHistory.of("full") : [] })
    }
    const dom = view.contentDOM
    const listeners: [string, EventListener][] = [["compositionstart", start], ["compositionend", end], ["beforeinput", input as EventListener], ["keydown", key as EventListener], ["focusout", abort]]
    for (const [type, fn] of listeners) dom.addEventListener(type, fn, true)
    return { destroy() { for (const [type, fn] of listeners) dom.removeEventListener(type, fn, true) } }
  })
  return [rewrite, events]
}

export function LiveMarkdownView({ ref, value, onChange, readOnly = false, placeholder, ariaLabel, onView, extensions = NO_EXTENSIONS }: LiveMarkdownViewProps) {
  const host = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  /** The source string the document currently corresponds to (last value applied or emitted). */
  const source = useRef(value)
  const latest = useRef({ value, onChange, onView })
  latest.current = { value, onChange, onView }
  const pending = useRef(false)
  /** An IME composition in progress: the document at its start and the changes made since. */
  const composition = useRef<{ start: Text; changes: ChangeSet } | null>(null)
  const frame = useRef(0)
  const readOnlyRef = useRef(readOnly); readOnlyRef.current = readOnly
  const compartments = useRef({ readOnly: new Compartment(), placeholder: new Compartment(), eol: new Compartment(), extra: new Compartment() })

  const apply = (next: string) => {
    const view = viewRef.current
    if (!view || next === source.current) { pending.current = false; return }
    if (view.composing || composition.current) { pending.current = true; return }
    pending.current = false
    const crlf = detectEol(next) === "crlf"
    if (crlf !== (view.state.lineBreak === "\r\n")) view.dispatch({ effects: compartments.current.eol.reconfigure(separator(next)), annotations: externalSync.of(true) })
    source.current = next
    const current = view.state.doc.toString(), target = docText(next)
    if (current === target) return
    view.dispatch({ changes: textDiff(current, target), annotations: [externalSync.of(true), Transaction.addToHistory.of(false)] })
  }
  /** End of an IME composition: a value that arrived meanwhile is mapped over the composed text, then reported once. */
  const finishComposition = () => {
    const view = viewRef.current, comp = composition.current
    if (!view || !comp || view.composing) return
    composition.current = null
    const external = pending.current ? latest.current.value : null
    pending.current = false
    if (external !== null && external !== source.current) {
      const base = comp.start.toString(), d = textDiff(base, docText(external))
      if (d.from !== d.to || d.insert.length) {
        const mapped = ChangeSet.of([d], comp.start.length).map(comp.changes)
        view.dispatch({ changes: mapped, annotations: [externalSync.of(true), Transaction.addToHistory.of(false)] })
      }
    }
    const merged = view.state.sliceDoc()
    if (merged !== source.current || external !== null) { source.current = merged; if (merged !== external) latest.current.onChange(merged) }
  }

  useLayoutEffect(() => {
    const c = compartments.current
    let state = EditorState.create({
      doc: source.current,
      extensions: [
        c.eol.of(separator(source.current)),
        c.readOnly.of(readOnlyExt(readOnly)),
        c.placeholder.of(placeholder ? cmPlaceholder(placeholder) : []),
        liveExtensions({ ariaLabel }),
        c.extra.of(extensions),
        crlfInsert,
        multiLineInput(() => !!composition.current, () => setTimeout(finishComposition, 0)),
        EditorView.updateListener.of(update => {
          const comp = composition.current
          if (comp) {
            for (const tr of update.transactions) if (tr.docChanged) comp.changes = comp.changes.compose(tr.changes)
            // Re-review N1: typing that is not part of a composition while one is recorded (the browser dropped it
            // without compositionend): finish it, so onChange reports again.
            if (!update.view.composing && update.transactions.some(tr => tr.isUserEvent("input") && !tr.isUserEvent("input.type.compose"))) queueMicrotask(finishComposition)
            return
          }
          if (update.docChanged && update.transactions.some(tr => tr.docChanged && !tr.annotation(externalSync))) {
            const next = update.state.sliceDoc()
            source.current = next
            latest.current.onChange(next)
          }
          if (pending.current && !update.view.composing) queueMicrotask(() => apply(latest.current.value))
        }),
        EditorView.domEventHandlers({
          compositionstart: (_e, view) => { if (!composition.current) composition.current = { start: view.state.doc, changes: ChangeSet.empty(view.state.doc.length) } },
          // CodeMirror applies the composed text right after compositionend; finish once it has.
          compositionend: () => { setTimeout(finishComposition, 0) },
        }),
      ],
    })
    // Parse the whole document before the first paint (plan §4.2), without a view transaction.
    if (ensureSyntaxTree(state, state.doc.length, 200)) state = state.update({}).state
    const view = new EditorView({ state, parent: host.current! })
    viewRef.current = view
    editableRunners.set(view, run => {
      view.dispatch({ effects: c.readOnly.reconfigure(readOnlyExt(false)), annotations: externalSync.of(true) })
      try { run() } finally { view.dispatch({ effects: c.readOnly.reconfigure(readOnlyExt(readOnlyRef.current)), annotations: externalSync.of(true) }) }
    })
    latest.current.onView?.(view)
    return () => { latest.current.onView?.(null); view.destroy(); viewRef.current = null }
    // The view is created once; props flow in through the effects below.
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    // A streaming read-only view (StoryWorkflowPanel) gets many values per frame: the first is applied at once, later
    // ones in the same frame are merged into one apply of the latest value on the next frame.
    if (!readOnly || !viewRef.current) { apply(value); return }
    if (frame.current) return
    apply(value)
    frame.current = requestAnimationFrame(() => { frame.current = 0; apply(latest.current.value) })
  }, [value]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => cancelAnimationFrame(frame.current), [])
  const mounted = useRef(false)
  useLayoutEffect(() => {
    if (!mounted.current) { mounted.current = true; return }
    viewRef.current?.dispatch({ effects: compartments.current.readOnly.reconfigure(readOnlyExt(readOnly)), annotations: externalSync.of(true) })
  }, [readOnly])
  const placeholderSeen = useRef(placeholder)
  useEffect(() => {
    if (placeholderSeen.current === placeholder) return
    placeholderSeen.current = placeholder
    viewRef.current?.dispatch({ effects: compartments.current.placeholder.reconfigure(placeholder ? cmPlaceholder(placeholder) : []), annotations: externalSync.of(true) })
  }, [placeholder])
  const extensionsSeen = useRef(extensions)
  useLayoutEffect(() => {
    if (extensionsSeen.current === extensions) return
    extensionsSeen.current = extensions
    viewRef.current?.dispatch({ effects: compartments.current.extra.reconfigure(extensions), annotations: externalSync.of(true) })
  }, [extensions])

  useImperativeHandle(ref, () => {
    const toSrc = (pos: number) => toSource(source.current, pos)
    const fromSrc = (offset: number) => Math.min(fromSource(source.current, offset), viewRef.current?.state.doc.length ?? 0)
    return {
      view: () => viewRef.current,
      focus: () => viewRef.current?.focus(),
      selection() {
        const s = viewRef.current?.state.selection.main
        return s ? { anchor: toSrc(s.anchor), head: toSrc(s.head) } : null
      },
      setSelection(anchor, head = anchor, options = {}) {
        const view = viewRef.current
        if (!view) return
        const a = fromSrc(anchor), h = fromSrc(head)
        view.dispatch({ selection: { anchor: a, head: h }, effects: options.scroll ? EditorView.scrollIntoView(h, { y: options.scroll }) : undefined, annotations: externalSync.of(true) })
      },
      scrollToOffset(offset, align = "start") {
        const view = viewRef.current
        if (!view) return
        view.dispatch({ effects: EditorView.scrollIntoView(fromSrc(offset), { y: align, yMargin: 0 }), annotations: externalSync.of(true) })
      },
      topOffset() {
        const view = viewRef.current
        if (!view) return 0
        const top = view.scrollDOM.getBoundingClientRect().top - view.documentTop
        return toSrc(view.lineBlockAtHeight(Math.max(0, top) + 1).from)
      },
    }
  }, [])

  return <div ref={host} className="md-live-host" />
}
