/**
 * docs/630 §4.6: format targets of the selection card (SelectionFormatRow) for the live preview and Monaco. Both run
 * the pure `formats.ts` operations on the current selection: the live preview as one CodeMirror transaction
 * (`input.format`), Monaco as `executeEdits("selection-format")` between undo stops (the code view keeps Monaco's own
 * ⌘B actions, markdown-actions.ts). `after` republishes the selection so the card stays with new pressed states.
 */
import { EditorSelection, Text } from "@codemirror/state"
import type { EditorView } from "@codemirror/view"
import type { editor as MonacoEditor } from "monaco-editor"
import type { Tree } from "@lezer/common"
import type { FormatKey, FormatRunKey, FormatStateView, FormatTarget } from "@/components/content/selection-ai/SelectionFormatRow"
import { parseMarkdown } from "./markdown-syntax"
import { clearInline, formatSource, formatState, linkHref, removeLink, setHeading, setLink, toggleBlock, toggleInline, type BlockKey, type FormatResult, type InlineKey } from "./formats"

type Op = (tree: Tree, text: string, from: number, to: number) => FormatResult | null
const BLOCKS: readonly string[] = ["quote", "bullet", "ordered", "task"]
const opFor = (key: FormatRunKey): Op => key === "clear" ? clearInline
  : BLOCKS.includes(key) ? (_t, text, from, to) => toggleBlock(text, from, to, key as BlockKey)
  : (tree, text, from, to) => toggleInline(tree, text, from, to, key as InlineKey)

function viewState(tree: Tree, text: string, from: number, to: number): FormatStateView {
  const s = formatState(tree, text, from, to)
  const on: Partial<Record<FormatKey, boolean>> = {}
  for (const k of ["bold", "italic", "underline", "strike", "code", "highlight", "math", "link", "quote", "task", "ordered"] as const) on[k] = s[k]
  on.bullet = s.bullet
  return { on, heading: s.headingLevel, href: linkHref(tree, text, from, to) }
}

export function liveFormatTarget(view: EditorView, after: () => void): FormatTarget {
  const run = (op: Op) => {
    const text = view.state.doc.toString(), { from, to } = view.state.selection.main
    const r = op(parseMarkdown(text), text, from, to)
    if (!r) return
    view.dispatch({ changes: r.changes.map(c => ({ from: c.from, to: c.to, insert: Text.of(c.insert.split("\n")) })),
      selection: EditorSelection.single(r.selection.from, r.selection.to), userEvent: "input.format" })
    view.focus(); after()
  }
  return {
    variant: "text",
    state: () => { const text = view.state.doc.toString(), { from, to } = view.state.selection.main; return viewState(parseMarkdown(text), text, from, to) },
    run: key => run(opFor(key)),
    heading: level => run((_t, text, from, to) => setHeading(text, from, to, level)),
    setLink: href => run((tree, text, from, to) => setLink(tree, text, from, to, href)),
    removeLink: () => run(removeLink),
    reselect: () => view.focus(),
  }
}

export function monacoFormatTarget(editor: MonacoEditor.IStandaloneCodeEditor, after: () => void): FormatTarget {
  const range = () => {
    const m = editor.getModel(), s = editor.getSelection()
    return m && s ? { m, from: m.getOffsetAt(s.getStartPosition()), to: m.getOffsetAt(s.getEndPosition()) } : null
  }
  const run = (op: Op) => {
    const r = range()
    if (!r) return
    const out = formatSource(r.m.getValue(), r.from, r.to, op)
    if (!out) return
    const at = (o: number) => r.m.getPositionAt(o)
    const edits = out.changes.map(c => { const a = at(c.from), b = at(c.to); return { range: { startLineNumber: a.lineNumber, startColumn: a.column, endLineNumber: b.lineNumber, endColumn: b.column }, text: c.insert } })
    editor.pushUndoStop()
    editor.executeEdits("selection-format", edits)
    editor.pushUndoStop()
    const a = r.m.getPositionAt(out.selection.from), b = r.m.getPositionAt(out.selection.to)
    editor.setSelection({ startLineNumber: a.lineNumber, startColumn: a.column, endLineNumber: b.lineNumber, endColumn: b.column })
    editor.focus(); after()
  }
  return {
    variant: "text",
    state: () => {
      const r = range()
      if (!r) return { on: {}, heading: null, href: null }
      const src = r.m.getValue(), lf = src.replace(/\r\n/g, "\n"), shift = (o: number) => o - (src.slice(0, o).match(/\r\n/g)?.length ?? 0)
      return viewState(parseMarkdown(lf), lf, shift(r.from), shift(r.to))
    },
    run: key => run(opFor(key)),
    heading: level => run((_t, text, from, to) => setHeading(text, from, to, level)),
    setLink: href => run((tree, text, from, to) => setLink(tree, text, from, to, href)),
    removeLink: () => run(removeLink),
    reselect: () => editor.focus(),
  }
}
