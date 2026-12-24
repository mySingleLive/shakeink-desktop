/**
 * docs/701: the geometry of a top-level ```mermaid block, shared by the live preview (decorations.ts draws the block
 * from it) and the diagram selection (a press on a drawn card resolves the block the card stands for). Pure: no Mermaid.
 * - `diagramBlock` is the algorithm of the `FencedCode` branch of decorations.ts, unchanged: the block spans its first
 *   to its last line; the source lies between the opening fence line and the closing one. The closing fence must use
 *   the opening fence's character, at least as many times; otherwise the block is not closed and the source runs to
 *   the block's end. A one-line block has no source.
 * - `diagramBlockAt` finds the block a widget root stands for. The position CodeMirror reports for a widget lies
 *   on a line of the range it replaces (the first line of a block widget, the last line of the zero-length preview
 *   widget); the syntax node may start after that line's indentation (an indented fence), so the lookup is by line.
 */
import { syntaxTree } from "@codemirror/language"
import type { SyntaxNode } from "@lezer/common"
import type { EditorState, Line, Text } from "@codemirror/state"
import type { EditorView } from "@codemirror/view"

export interface DiagramBlock {
  /** The whole fenced block. */
  from: number
  to: number
  /** The source between the fences, as CodeMirror holds it (LF); empty for a one-line block. */
  bodyFrom: number
  bodyTo: number
  body: string
  /** False when no closing fence ends the block. */
  closed: boolean
  first: Line
  last: Line
}

/** The block that replaces [from, to): `from` and `to` are the ends of the syntax node, so they are line boundaries. */
export function diagramBlock(doc: Text, from: number, to: number): DiagramBlock {
  const first = doc.lineAt(from), last = doc.lineAt(to)
  const fence = /^\s*(`{3,}|~{3,})/.exec(first.text)?.[1] ?? "```", close = /^\s*(`+|~+)\s*$/.exec(last.text)?.[1]
  const closed = last.number > first.number && !!close && close[0] === fence[0] && close.length >= fence.length
  const single = first.number === last.number
  const bodyFrom = single ? first.to : first.to + 1
  const bodyTo = single ? first.to : closed ? last.from - 1 : to
  return { from: first.from, to: last.to, bodyFrom, bodyTo, body: single ? "" : doc.sliceString(bodyFrom, bodyTo), closed, first, last }
}

let lookups = 0
/** How many times `diagramBlockAt` has run (docs/701 test cases DSA-B35: the host's snapshot cache). */
export const diagramLookupCount = () => lookups

/** The top-level ```mermaid block the widget root `wrap` stands for; null when its position is not in one. */
export function diagramBlockAt(view: EditorView, wrap: HTMLElement): DiagramBlock | null {
  lookups++
  const doc = view.state.doc, pos = Math.max(0, Math.min(doc.length, view.posAtDOM(wrap))), line = doc.lineAt(pos)
  let found: DiagramBlock | null = null
  syntaxTree(view.state).iterate({
    from: line.from, to: line.to,
    enter(ref) {
      const node = ref.node
      if (found || node.name !== "FencedCode" || node.from > line.to || node.to < line.from || node.parent?.name !== "Document") return
      const info = node.getChild("CodeInfo")
      if (info && doc.sliceString(info.from, info.to).trim().toLowerCase() === "mermaid") found = diagramBlock(doc, node.from, node.to)
      return false
    },
  })
  return found
}

/**
 * docs/701: a caret position next to the block, for when the selection has to leave it (a press on the drawn card
 * focuses the editor, and a replaced block must not show as source). A blank line on either side comes first, then
 * the neighbour that does not unfold another block: code and diagrams unfold wherever the caret is in them, a table
 * only at its end. Falls back to the line before the block. Null when the block is the whole document.
 */
export function caretOutside(state: EditorState, block: { from: number; to: number }): number | null {
  const doc = state.doc, before = block.from > 0 ? block.from - 1 : null, after = block.to < doc.length ? block.to + 1 : null
  if (before === null && after === null) return null
  const blank = (pos: number | null) => pos !== null && !doc.lineAt(pos).text.trim()
  if (blank(before)) return before
  if (blank(after)) return after
  // A line end belongs to the node that ends there (side -1), a line start to the node that starts there (side 1);
  // side 0 would give the parent at such a boundary, which belongs to neither neighbour.
  const free = (pos: number | null, side: -1 | 1) => pos !== null && !inRendered(state, pos, side, side < 0)
  if (free(before, -1)) return before
  if (free(after, 1)) return after
  return before ?? after
}

/** Whether the node at `pos` on the given side lies in a block that is drawn rather than shown as source: code and
 *  diagrams anywhere in them, a table only when `table` is asked for (its first row is safe). */
function inRendered(state: EditorState, pos: number, side: -1 | 1, table: boolean): boolean {
  for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(pos, side); n && n.name !== "Document"; n = n.parent) {
    if (/^(?:FencedCode|CodeBlock)$/.test(n.name) || (table && n.name === "Table")) return true
  }
  return false
}

/**
 * docs/701: whether a caret at `pos` would turn a rendered block into its source when the editor is focused: code
 * and diagrams wherever the caret is in them, a table from its body rows on.
 */
export function caretUnfolds(state: EditorState, pos: number): boolean {
  return inRendered(state, pos, -1, true) || inRendered(state, pos, 1, true)
}

/** docs/702: the top-level ```mermaid block that holds `pos` (by line, as `diagramBlockAt`); null when there is none. */
export function diagramBlockAround(view: EditorView, pos: number): DiagramBlock | null {
  const doc = view.state.doc, at = Math.max(0, Math.min(doc.length, pos)), line = doc.lineAt(at)
  let found: DiagramBlock | null = null
  syntaxTree(view.state).iterate({
    from: line.from, to: line.to,
    enter(ref) {
      const node = ref.node
      if (found || node.name !== "FencedCode" || node.from > line.to || node.to < line.from || node.parent?.name !== "Document") return
      const info = node.getChild("CodeInfo")
      if (info && doc.sliceString(info.from, info.to).trim().toLowerCase() === "mermaid" && node.from <= at && at <= node.to) found = diagramBlock(doc, node.from, node.to)
      return false
    },
  })
  return found
}

const MERMAID_FENCE = /^\s*(`{3,}|~{3,})\s*mermaid\s*$/i
const ANY_FENCE = /^\s*(`{3,}|~{3,})/
/**
 * docs/702: the mermaid block whose closing fence line holds `pos`, found by scanning lines upwards (the fallback
 * of `diagramBlockAround` when the syntax tree does not cover the position). Null when `pos` is not on a closing
 * fence line, or when the nearest fence line above it is not a matching mermaid opening fence.
 */
export function mermaidBlockEndingAt(doc: Text, pos: number): { from: number; to: number } | null {
  if (doc.length === 0) return null
  const close = doc.lineAt(Math.max(0, Math.min(doc.length, pos)))
  const fence = /^\s*(`{3,}|~{3,})\s*$/.exec(close.text)?.[1]
  if (!fence) return null
  for (let n = close.number - 1; n >= 1; n--) {
    const line = doc.line(n)
    if (!ANY_FENCE.test(line.text)) continue
    const open = MERMAID_FENCE.exec(line.text)?.[1]
    return open && open[0] === fence[0] && open.length <= fence.length ? { from: line.from, to: close.to } : null
  }
  return null
}
