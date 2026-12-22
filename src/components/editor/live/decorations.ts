/**
 * docs/630 §4.2 / §4.13: live-preview decorations (port of design/markdown-wysiwyg/src/live-preview.js `build()`).
 * The document is always the Markdown source; decorations hide markup and style content, never change text.
 * - v4: recognized markup is always hidden, also under the cursor; hidden ranges are atomic (the cursor steps over
 *   them, Backspace removes a whole marker).
 * - v5: block markers render only once a space follows; empty blocks show a faint hint; the heading being edited and
 *   a `---` with the cursor on it get a left label; blank lines compress to block spacing.
 * - WYS-05: while the mouse is pressed the cursor-dependent decorations freeze, so a drag never reflows text.
 * Top-level tables render as TableWidget (phase 3). Phase 4 (§4.8): a top-level ```mermaid block renders as
 * DiagramWidget, or — cursor in the block — its source lines with a DiagramPreviewWidget under them and the left label
 * 「图表」; `$…$` renders with KaTeX (MathWidget) unless the cursor is in it or next to it, then the TeX source shows
 * in the formula style with both `$` still hidden and atomic.
 * docs/630 §4.9 (BUG-630-04): an open diagram source is the `diagram` layer of the live Escape stack (live-escape.ts),
 * below the link row, menus, card and table layers; Esc moves the cursor out of the block, so the diagram draws again.
 */
import { EditorSelection, EditorState, StateEffect, StateField, type Extension, type Range, type Text } from "@codemirror/state"
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet } from "@codemirror/view"
import { syntaxTree } from "@codemirror/language"
import type { SyntaxNode } from "@lezer/common"
import hljs from "highlight.js/lib/common"
import { cellFocusEffect, TableWidget } from "./table/widget"
import { DiagramPreviewWidget, DiagramWidget } from "./diagram"
import { MathWidget } from "./math"
import { registerLiveLayer } from "@/lib/desktop/live-escape"

/* ---------- focus / press state ---------- */

export const focusEffect = StateEffect.define<boolean>()
export const pressEffect = StateEffect.define<boolean>()
/** An input method composition started (true) or ended (false) in the text (third review: tables' source lines). */
export const composeEffect = StateEffect.define<boolean>()
export interface RevealState {
  focused: boolean
  pressed: boolean
  /** An input method composition is in progress (set at compositionstart, before the browser builds its DOM). */
  composing: boolean
  /** Cursor head used by cursor-dependent decorations; frozen while the mouse is pressed or a composition runs, so
   * neither a drag nor a composition (whose text may hold line breaks) reflows the text under it. */
  head: number
  /** Selection ranges (tables and diagrams open by these in later phases); empty when unfocused, frozen with `head`. */
  ranges: readonly { from: number; to: number }[]
}
export const revealField = StateField.define<RevealState>({
  create: state => ({ focused: false, pressed: false, composing: false, head: state.selection.main.head, ranges: [] }),
  update(v, tr) {
    let { focused, pressed, composing, head, ranges } = v
    if (tr.docChanged) {
      head = tr.changes.mapPos(head)
      ranges = ranges.map(r => ({ from: tr.changes.mapPos(r.from, -1), to: tr.changes.mapPos(r.to, 1) }))
    }
    for (const e of tr.effects) { if (e.is(focusEffect)) focused = e.value; if (e.is(pressEffect)) pressed = e.value; if (e.is(composeEffect)) composing = e.value; if (e.is(cellFocusEffect)) focused = false }
    // A composition the browser dropped without compositionend: plain typing or focus loss ends the freeze.
    if (composing && (!focused || (tr.isUserEvent("input") && !tr.isUserEvent("input.type.compose")) || tr.isUserEvent("delete"))) composing = false
    if (!pressed && !composing) { head = tr.state.selection.main.head; ranges = focused ? tr.state.selection.ranges.map(r => ({ from: r.from, to: r.to })) : [] }
    else if (!focused) ranges = []
    return focused === v.focused && pressed === v.pressed && composing === v.composing && head === v.head && ranges === v.ranges ? v : { focused, pressed, composing, head, ranges }
  },
})

/* ---------- widgets (every root carries data-live-widget, plan §4.2 DOM constraints) ---------- */

const widgetRoot = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string) => {
  const el = document.createElement(tag); el.className = cls; el.setAttribute("data-live-widget", ""); return el
}
class BreakWidget extends WidgetType {
  get lineBreaks() { return 1 }
  eq() { return true }
  toDOM() {
    const el = widgetRoot("span", "cm-md-break")
    el.appendChild(document.createElement("br"))
    return el
  }
}
class BulletWidget extends WidgetType {
  eq() { return true }
  toDOM() { const s = widgetRoot("span", "cm-md-bullet"); s.textContent = "•"; return s }
  ignoreEvent() { return false } // a drag may start on the bullet
}
class CheckboxWidget extends WidgetType {
  constructor(readonly checked: boolean, readonly pos: number) { super() }
  eq(o: CheckboxWidget) { return o.checked === this.checked && o.pos === this.pos }
  toDOM(view: EditorView) {
    const box = widgetRoot("input", "cm-md-task"); box.type = "checkbox"; box.checked = this.checked
    box.addEventListener("mousedown", e => {
      e.preventDefault()
      if (view.state.readOnly) return
      view.dispatch({ changes: { from: this.pos + 1, to: this.pos + 2, insert: this.checked ? " " : "x" }, userEvent: "input.toggle" })
    })
    // Review 2 M3: the box only shows the source; a click never toggles it by itself (read-only views stay unchanged,
    // editable ones re-render from the changed source).
    box.addEventListener("click", e => e.preventDefault())
    return box
  }
  ignoreEvent() { return true }
}
/** Faint placeholder inside an empty block (「标题 2」「引用」「列表」…): tells the author which format the line is in. */
class HintWidget extends WidgetType {
  constructor(readonly text: string) { super() }
  eq(o: HintWidget) { return o.text === this.text }
  toDOM() { const s = widgetRoot("span", "cm-md-hint"); s.textContent = this.text; s.setAttribute("aria-hidden", "true"); return s }
}
class RuleWidget extends WidgetType {
  eq() { return true }
  toDOM() { return widgetRoot("div", "cm-md-hr") }
}
/** Plan §4.13: only local addresses load (offline rule); anything else shows the alt text and a faint note, no request. */
const LOCAL_IMAGE = /^(shakeink|data|blob):/i
class ImageWidget extends WidgetType {
  constructor(readonly src: string, readonly alt: string) { super() }
  eq(o: ImageWidget) { return o.src === this.src && o.alt === this.alt }
  toDOM() {
    const root = widgetRoot("span", "cm-md-image")
    if (LOCAL_IMAGE.test(this.src)) {
      const img = document.createElement("img"); img.src = this.src; img.alt = this.alt; img.draggable = false; root.append(img)
    } else {
      root.classList.add("cm-md-image-missing")
      const alt = document.createElement("span"); alt.textContent = this.alt
      const note = document.createElement("span"); note.className = "cm-md-image-note"; note.textContent = "图片无法加载"
      root.append(alt, note)
    }
    return root
  }
}

/* ---------- code highlighting (same highlight.js token classes as src/lib/markdown.ts) ---------- */

const tokenCache = new Map<string, { from: number; to: number; cls: string }[]>()
/** highlight.js output → token ranges over the code text. Only a language highlight.js knows is coloured (like marked). */
function codeTokens(code: string, lang: string) {
  if (!lang || !hljs.getLanguage(lang)) return []
  const key = lang + "\u0000" + code, hit = tokenCache.get(key)
  if (hit) return hit
  const html = hljs.highlight(code, { language: lang, ignoreIllegals: true }).value
  const out: { from: number; to: number; cls: string }[] = [], stack: { cls: string; from: number }[] = []
  let pos = 0
  for (let i = 0; i < html.length;) {
    if (html.startsWith('<span class="', i)) { const end = html.indexOf('">', i); stack.push({ cls: html.slice(i + 13, end), from: pos }); i = end + 2; continue }
    if (html.startsWith("</span>", i)) { const s = stack.pop(); if (s && pos > s.from) out.push({ from: s.from, to: pos, cls: s.cls }); i += 7; continue }
    i = html[i] === "&" ? html.indexOf(";", i) + 1 : i + 1
    pos++
  }
  tokenCache.set(key, out)
  if (tokenCache.size > 200) tokenCache.delete(tokenCache.keys().next().value!)
  return out
}

/* ---------- the table's last lines (third review) ---------- */

/** A top-level table's line range and where its body rows start (-1: header and delimiter only). */
export interface TableSpan { from: number; to: number; bodyFrom: number }
function tableSpan(state: EditorState, node: SyntaxNode): TableSpan {
  const doc = state.doc, first = doc.lineAt(node.from), last = doc.lineAt(node.to)
  return { from: first.from, to: last.to, bodyFrom: first.number + 2 <= last.number ? doc.line(first.number + 2).from : -1 }
}
/** Where the source lines start for cursor `head` (-1: the whole table renders). */
function tableSourceFrom(span: TableSpan, head: number, doc: Text): number {
  if (head > span.to || head < span.from) return -1
  if (span.bodyFrom >= 0) return head >= span.bodyFrom ? doc.lineAt(head).from : -1
  return head === span.to ? span.from : -1
}
/** The top-level tables of the document. */
export function topTables(state: EditorState): TableSpan[] {
  const out: TableSpan[] = []
  syntaxTree(state).iterate({ enter(n) { if (n.name === "Table") { if (n.node.parent?.name === "Document") out.push(tableSpan(state, n.node)); return false } if (n.name !== "Document") return false } })
  return out
}
/**
 * The caret never rests on the rendered header and delimiter rows (from the table's first position up to its first body
 * row): it moves on past them, to the first body row going forward (the end of a table with no body rows), to the line
 * before the table going back. A table that starts the document has no line before it: the caret goes to its first
 * body row either way (text goes above it with ⌘↑ and Enter). Such a position is the widget's inside or its first
 * edge, with no place in the DOM (fourth review N2: typing landed below the table, an input method corrupted the source).
 */
const tableCaret = EditorState.transactionFilter.of(tr => {
  if (!tr.selection || tr.state.readOnly) return tr
  const sel = tr.state.selection.main
  // Not tied to focus: a selection set right after focus() arrives before CodeMirror reports the focus (10 ms later).
  if (!sel.empty) return tr
  const head = sel.head, before = tr.changes.mapPos(tr.startState.selection.main.head)
  for (const t of topTables(tr.state)) {
    const end = t.bodyFrom >= 0 ? t.bodyFrom : t.to
    if (head < t.from || head >= end) continue
    const back = head < before
    const to = back ? (t.from > 0 ? t.from - 1 : end) : end
    return [tr, { selection: EditorSelection.cursor(to), sequential: true }]
  }
  return tr
})

/* ---------- build ---------- */

/** CommonMark label matching: case-insensitive, whitespace collapsed. */
const normalizeLabel = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase()
const isList = (n: SyntaxNode | null) => n?.name === "BulletList" || n?.name === "OrderedList"

export interface LiveDecorations {
  decos: DecorationSet
  atomic: DecorationSet
  /** Line start → end of the hidden markup run at the line start (cursor is kept after it). */
  leads: ReadonlyMap<number, number>
  /** Diagram blocks shown as source (cursor in them): first line start → last line end. */
  diagrams: readonly { from: number; to: number }[]
}

function linkReferences(state: EditorState, doc: Text): Set<string> {
  const refs = new Set<string>()
  if (!doc.sliceString(0).includes("]:")) return refs
  syntaxTree(state).iterate({ enter(n) {
    if (n.name === "LinkReference") { const l = n.node.getChild("LinkLabel"); if (l) refs.add(normalizeLabel(doc.sliceString(l.from + 1, l.to - 1))); return false }
    if (/^(Paragraph|FencedCode|CodeBlock|HTMLBlock|Table|ATXHeading\d|SetextHeading\d)$/.test(n.name)) return false
  } })
  return refs
}

export function buildLive(state: EditorState): LiveDecorations {
  const decos: Range<Decoration>[] = [], atomic: Range<Decoration>[] = [], leads = new Map<number, number>(), diagrams: { from: number; to: number }[] = []
  const doc = state.doc, reveal = state.field(revealField), editing = !state.readOnly && reveal.focused
  const lineAt = (pos: number) => doc.lineAt(pos)
  /** Hidden ranges at the start of a line, contiguous from the line start, form its "lead". */
  const lead = (from: number, to: number) => { const l = lineAt(from); if ((leads.get(l.from) ?? l.from) === from) leads.set(l.from, to) }
  const atomicReplace = (from: number, to: number, spec: Parameters<typeof Decoration.replace>[0]) => {
    const d = Decoration.replace(spec).range(from, to)
    decos.push(d)
    atomic.push(d)
  }
  const replace = (from: number, to: number, spec: Parameters<typeof Decoration.replace>[0] = {}) => {
    if (to <= from) return
    atomicReplace(from, to, spec)
    if (!spec.block) lead(from, to)
  }
  const hide = (from: number, to: number) => replace(from, to)
  const mark = (from: number, to: number, cls: string) => { if (to > from) decos.push(Decoration.mark({ class: cls }).range(from, to)) }
  const lineClass = (pos: number, cls: string) => decos.push(Decoration.line({ class: cls }).range(lineAt(pos).from))
  const spaced = (pos: number) => /[ \t]/.test(doc.sliceString(pos, pos + 1))
  /** The line holding the cursor while the editor is focused and editable. */
  const current = (line: { from: number; to: number }) => editing && reveal.head >= line.from && reveal.head <= line.to
  const hint = (pos: number, text: string) => { if (editing) decos.push(Decoration.widget({ widget: new HintWidget(text), side: 1 }).range(pos)) }
  /** Format label left of the line being edited (H1–H6, 分隔线, 标题 N). */
  const label = (line: { from: number }, text: string) => decos.push(Decoration.line({ attributes: { "data-md-label": text } }).range(line.from))
  const eachLine = (from: number, to: number, fn: (line: ReturnType<typeof lineAt>) => void) => {
    for (let p = from; ; ) { const l = lineAt(p); fn(l); if (l.to >= to || l.number === doc.lines) break; p = l.to + 1 }
  }
  const refs = linkReferences(state, doc)
  /** Inline links render; reference links only when their label is defined (lezer parses any `[text]` as Link). */
  const linkActive = (node: SyntaxNode) => {
    const marks = node.getChildren("LinkMark")
    if (node.getChild("URL") || marks.some(m => doc.sliceString(m.from, m.to) === "(")) return true
    const label = node.getChild("LinkLabel"), close = marks[1]
    const text = label && label.to - label.from > 2 ? doc.sliceString(label.from + 1, label.to - 1) : doc.sliceString(node.from + 1, close ? close.from : node.to)
    return refs.has(normalizeLabel(text))
  }
  /** Review 2 S2: the `>` of every line of a code block inside a quote is hidden, not only the first one. */
  const hideQuoteMarks = (node: SyntaxNode, skipLine: (lineFrom: number) => boolean = () => false) => {
    for (let c = node.firstChild; c; c = c.nextSibling) if (c.name === "QuoteMark" && !skipLine(lineAt(c.from).from)) hide(c.from, spaced(c.to) ? c.to + 1 : c.to)
  }
  const quoteDepth = new Map<number, number>(), listLines = new Map<number, { depth: number; first: boolean }>(), noBlank: [number, number][] = []

  syntaxTree(state).iterate({
    enter(ref) {
      const { name, from, to } = ref, node = ref.node
      const atx = /^ATXHeading(\d)$/.exec(name)
      if (atx) {
        const [open, ...close] = node.getChildren("HeaderMark")
        if (!open || !spaced(open.to)) return false // "##" alone is still text
        const level = +atx[1], line = lineAt(from)
        lineClass(from, `cm-md-h cm-md-h${level}`)
        // Review 2 S3: up to three spaces of indentation before `#` are hidden with it.
        hide(/^[ \t]*$/.test(doc.sliceString(line.from, open.from)) ? line.from : open.from, open.to + 1)
        for (const c of close) { let s = c.from; while (s > open.to + 1 && /[ \t]/.test(doc.sliceString(s - 1, s))) s--; hide(s, c.to) }
        const textEnd = close.length ? close[0].from : line.to
        if (!doc.sliceString(open.to + 1, textEnd).trim()) hint(line.to, `标题 ${level}`)
        if (current(line)) label(line, `H${level}`)
        return
      }
      const setext = /^SetextHeading(\d)$/.exec(name)
      if (setext) {
        // Plan §4.13: the underline hides once the cursor leaves it (like `---`), so typing it never makes a line vanish.
        const level = +setext[1], underline = node.getChild("HeaderMark"), u = underline && lineAt(underline.from)
        // Review 2 S4: a lone `-` under a paragraph is a list item being typed, not a heading underline yet.
        if (u && level === 2 && /^\s*-\s*$/.test(u.text)) { lineClass(from, "cm-md-p"); return false }
        eachLine(from, u ? u.from - 1 : to, l => { lineClass(l.from, `cm-md-h cm-md-h${level}`); if (current(l)) label(l, `H${level}`) })
        if (u) {
          if (current(u)) { lineClass(u.from, "cm-md-setext-src"); label(u, `标题 ${level}`) }
          else replace(u.from, u.to, { block: true })
        }
        return
      }
      switch (name) {
        case "Paragraph": {
          if (node.parent?.name === "Document") {
            lineClass(from, "cm-md-p")
            const first = lineAt(from)
            if (first.to < to) eachLine(first.to + 1, to, l => lineClass(l.from, "cm-md-p-cont"))
          }
          return
        }
        case "Blockquote": {
          // A quote renders once one of its markers has a space after it (a lone `>` being typed stays text); an empty
          // `>` first line does not stop an existing quote from rendering (review 2 S8).
          let marked = false
          node.cursor().iterate(n => { if (n.name === "QuoteMark" && spaced(n.to)) marked = true; return !marked })
          if (!node.getChild("QuoteMark") || !marked) return false
          let depth = 1
          for (let p = node.parent; p; p = p.parent) if (p.name === "Blockquote") depth++
          eachLine(from, to, l => quoteDepth.set(l.from, Math.max(depth, quoteDepth.get(l.from) ?? 0)))
          return
        }
        case "QuoteMark": {
          const end = spaced(to) ? to + 1 : to, line = lineAt(from)
          hide(from, end)
          if (!doc.sliceString(end, line.to).trim() && node.parent && line.number === lineAt(node.parent.to).number) hint(line.to, "引用")
          return
        }
        case "ListItem": {
          const listMark = node.getChild("ListMark")
          if (!listMark || !spaced(listMark.to)) return false // "-" or "1." alone is still text
          let depth = 0
          for (let p: SyntaxNode | null = node.parent; p; p = p.parent) if (isList(p)) depth++
          const line = lineAt(from), start = leads.get(line.from) ?? line.from
          // The source indentation of a nested item is hidden; the level is drawn as padding.
          if (listMark.from > start && !doc.sliceString(start, listMark.from).trim()) hide(start, listMark.from)
          eachLine(from, to, l => listLines.set(l.from, { depth, first: l.from === line.from }))
          const task = node.getChild("Task")
          const rest = doc.sliceString(listMark.to + 1, line.to).replace(/^\[[ xX]\][ \t]?/, task ? "" : "$&")
          if (!rest.trim()) hint(line.to, task ? "待办事项" : "列表")
          return
        }
        case "ListMark": {
          const end = spaced(to) ? to + 1 : to, item = node.parent
          if (item?.getChild("Task")) hide(from, end)
          else if (/^[-*+]$/.test(doc.sliceString(from, to))) replace(from, end, { widget: new BulletWidget() })
          else mark(from, to, "cm-md-ol")
          return
        }
        case "TaskMarker": replace(from, spaced(to) ? to + 1 : to, { widget: new CheckboxWidget(/x/i.test(doc.sliceString(from, to)), from) }); return
        case "StrongEmphasis": mark(from, to, "cm-md-strong"); break
        case "Emphasis": mark(from, to, "cm-md-em"); break
        case "Strikethrough": mark(from, to, "cm-md-del"); break
        case "InlineCode": mark(from, to, "cm-md-code"); break
        case "Highlight": mark(from, to, "cm-md-hl"); break
        case "Underline": mark(from, to, "cm-md-u"); break
        case "InlineMath": {
          // Rendered unless the cursor is in the formula or right next to it (so arrow keys can enter it).
          if (!editing || reveal.head < from || reveal.head > to) {
            atomicReplace(from, to, { widget: new MathWidget(doc.sliceString(from + 1, to - 1)) })
            return false
          }
          mark(from, to, "cm-md-math cm-md-math-src"); break
        }
        case "EmphasisMark": case "StrikethroughMark": case "HighlightMark": case "UnderlineMark": case "InlineMathMark": hide(from, to); return
        case "CodeMark": if (node.parent?.name === "InlineCode") hide(from, to); return
        case "Escape": hide(from, from + 1); return
        case "HTMLBreak":
          // A break is content, not a hidden lead. Keep both cursor stops. At the end of a
          // physical line CodeMirror already supplies the break.
          atomicReplace(from, to, to === lineAt(to).to ? {} : { widget: new BreakWidget() })
          return
        case "HardBreak": if (doc.sliceString(from, from + 1) === "\\") hide(from, from + 1); return
        case "Link": {
          if (!linkActive(node)) return // brackets stay as typed; inline content is still styled
          const close = node.getChildren("LinkMark")[1]
          mark(from, to, "cm-md-link")
          hide(from, from + 1)
          if (close) hide(close.from, to)
          return
        }
        case "Image": {
          const marks = node.getChildren("LinkMark"), url = node.getChild("URL")
          const alt = doc.sliceString(from + 2, marks[1] ? marks[1].from : to)
          replace(from, to, { widget: new ImageWidget(url ? doc.sliceString(url.from, url.to) : "", alt) })
          return false
        }
        case "Autolink": mark(from, to, "cm-md-link"); return
        case "LinkMark": if (node.parent?.name === "Autolink") hide(from, to); return
        case "URL": {
          const p = node.parent?.name
          if (p !== "Link" && p !== "Image" && p !== "Autolink" && p !== "LinkReference") mark(from, to, "cm-md-link") // GFM bare URL
          return
        }
        case "LinkReference": case "Entity": case "HTMLTag": case "Comment": case "ProcessingInstruction":
          mark(from, to, "cm-md-raw"); return false // kept as source (plan §4.13), never executed
        case "HTMLBlock": case "CommentBlock": case "ProcessingInstructionBlock":
          noBlank.push([from, to]); eachLine(from, to, l => lineClass(l.from, "cm-md-raw-block")); return false
        case "HorizontalRule": {
          // Rendered once the cursor leaves the line: "---" is typed one dash at a time.
          const line = lineAt(from)
          if (current(line)) { lineClass(from, "cm-md-hr-src"); label(line, "分隔线") }
          else {
            // Review 2 S3: indentation before the rule goes with it (no empty line left).
            let start = from
            while (start > line.from && /[ \t]/.test(doc.sliceString(start - 1, start))) start--
            replace(start, to, { widget: new RuleWidget(), block: true })
          }
          return false
        }
        case "Table": {
          // v6: a top-level table is always rendered and edited cell by cell (table/widget.ts). Tables inside quotes or
          // list items keep their source style: their lines carry the container's markers.
          if (node.parent?.name !== "Document") { eachLine(from, to, l => lineClass(l.from, "cm-md-table-src")); return false }
          // Third review (BUG-630-03 follow-up): one rule for the table's last lines. The cursor needs a place in the
          // DOM, and a position inside or at the end of the table widget has none (keys and input method text landed
          // above the table, a Backspace there removed the whole atomic widget). So while the editor is focused and
          // the cursor is in the table's body rows (after the delimiter row) or at its end, the rows from the cursor's
          // line to the table's end are shown as their source lines, split at line starts; the widget keeps the rows
          // above. A table with no body rows shows whole as source with the cursor at its end. Selection state only:
          // it is in place before any key or composition starts (⌘↓, mouse, undo, Backspace, arrows alike).
          const span = tableSpan(state, node)
          const sourceFrom = editing ? tableSourceFrom(span, reveal.head, doc) : -1
          if (sourceFrom >= 0) eachLine(sourceFrom, span.to, l => lineClass(l.from, "cm-md-table-src"))
          if (sourceFrom === span.from) return false
          const a = span.from, b = sourceFrom >= 0 ? sourceFrom - 1 : span.to
          noBlank.push([a, b])
          replace(a, b, { widget: new TableWidget(doc.sliceString(a, b), a, state.readOnly), block: true })
          return false
        }
        case "CodeBlock": noBlank.push([from, to]); hideQuoteMarks(node); eachLine(from, to, l => lineClass(l.from, "cm-md-codeblock")); return false
        case "FencedCode": {
          noBlank.push([from, to])
          const info = node.getChild("CodeInfo"), lang = info ? doc.sliceString(info.from, info.to).trim().toLowerCase() : ""
          const first = lineAt(from), last = lineAt(to), hiddenFences = new Set<number>()
          if (lang === "mermaid" && node.parent?.name === "Document") {
            // v17: a diagram; with the cursor in the block its source shows (fences included) with a live preview under it.
            // The closing fence uses the opening fence's character, at least as many times (review phases 4–6 S5).
            const fence = /^\s*(`{3,}|~{3,})/.exec(first.text)?.[1] ?? "```", close = /^\s*(`+|~+)\s*$/.exec(last.text)?.[1]
            const closed = last.number > first.number && !!close && close[0] === fence[0] && close.length >= fence.length
            const body = first.number === last.number ? "" : doc.sliceString(first.to + 1, closed ? last.from - 1 : to)
            const inside = editing && reveal.ranges.some(r => r.from <= last.to && r.to >= first.from)
            if (!inside) { replace(first.from, last.to, { widget: new DiagramWidget(body, state.readOnly), block: true }); return false }
            diagrams.push({ from: first.from, to: last.to })
            eachLine(from, to, l => lineClass(l.from, l.number === first.number || (closed && l.number === last.number) ? "cm-md-fence cm-md-mermaid-fence" : "cm-md-codeblock cm-md-mermaid-src"))
            label(first, "图表")
            decos.push(Decoration.widget({ widget: new DiagramPreviewWidget(body), block: true, side: 1 }).range(last.to))
            return false
          }
          eachLine(from, to, l => {
            const fence = (l.number === first.number || (l.number === last.number && last.number > first.number)) && /^\s*(?:>\s?)*\s*(```|~~~)/.test(l.text)
            // Fences hide like other markup; the fence line the cursor is on stays visible so it can be typed.
            if (fence && !current(l)) { replace(l.from, l.to, { block: true }); hiddenFences.add(l.from) }
            else lineClass(l.from, fence ? "cm-md-fence" : "cm-md-codeblock")
          })
          hideQuoteMarks(node, lf => hiddenFences.has(lf))
          const code = node.getChild("CodeText")
          if (code) for (const t of codeTokens(doc.sliceString(code.from, code.to), lang)) mark(code.from + t.from, code.from + t.to, t.cls)
          return false
        }
      }
    },
  })

  for (const [pos, depth] of quoteDepth) decos.push(Decoration.line({ class: "cm-md-quote", attributes: { style: `--md-quote-depth:${depth}` } }).range(pos))
  for (const [pos, { depth, first }] of listLines) decos.push(Decoration.line({ class: first ? "cm-md-li" : "cm-md-li-cont", attributes: { style: `--md-li-depth:${depth}` } }).range(pos))
  // Blank source lines between blocks render as block spacing, not a full text line.
  for (let i = 1; i <= doc.lines; i++) {
    const line = doc.line(i)
    if (!line.text.trim() && !noBlank.some(([a, b]) => line.from > a && line.from < b)) decos.push(Decoration.line({ class: "cm-md-blank" }).range(line.from))
  }
  return { decos: Decoration.set(decos, true), atomic: Decoration.set(atomic, true), leads, diagrams }
}

export const livePreviewField = StateField.define<LiveDecorations>({
  create: buildLive,
  update(value, tr) {
    return tr.docChanged || tr.selection || tr.effects.length || tr.reconfigured || syntaxTree(tr.state) !== syntaxTree(tr.startState) ? buildLive(tr.state) : value
  },
  provide: f => [EditorView.decorations.from(f, v => v.decos), EditorView.atomicRanges.of(view => view.state.field(f).atomic)],
})

/**
 * A cursor never rests in front of a line's hidden lead (`## `, `> `, `- `): typing there would break the block.
 * Moving left from just after the lead goes on to the previous line; any other arrival lands after the lead.
 */
const leadCursor = EditorState.transactionFilter.of(tr => {
  if (!tr.selection) return tr
  const field = tr.state.field(livePreviewField, false)
  if (!field || !field.leads.size) return tr
  const before = tr.changes.mapPos(tr.startState.selection.main.head)
  let changed = false
  const ranges = tr.selection.ranges.map(r => {
    if (!r.empty) return r
    const line = tr.state.doc.lineAt(r.head), end = field.leads.get(line.from)
    if (end === undefined || r.head !== line.from || end === line.from) return r
    changed = true
    return EditorSelection.cursor(before === end && line.from > 0 && !tr.docChanged ? line.from - 1 : end)
  })
  return changed ? [tr, { selection: EditorSelection.create(ranges, tr.selection.mainIndex), sequential: true }] : tr
})

/** Focus and mouse-press tracking for the decorations (prototype `livePreview()` sync plugin). */
const pressSync = ViewPlugin.define(view => {
  // Focus events can be missed when a focused overlay button is removed: resync from the real focus after updates.
  const check = () => { if (view.dom.isConnected && view.hasFocus !== view.state.field(revealField).focused) view.dispatch({ effects: focusEffect.of(view.hasFocus) }) }
  const later = () => setTimeout(check, 0)
  /** Fourth review S-a: a composition the browser never ended; a key that is not the input method's (229) or a mouse
   * press ends the freeze, so the cursor-dependent decorations follow the cursor again. */
  const unfreeze = () => { if (view.state.field(revealField).composing && !view.composing) view.dispatch({ effects: composeEffect.of(false) }) }
  const keyDown = (e: KeyboardEvent) => { if (!e.isComposing && e.keyCode !== 229) unfreeze() }
  const down = (e: MouseEvent) => { unfreeze(); if (e.button === 0) view.dispatch({ effects: pressEffect.of(true) }) }
  /* Composition freeze (third review): set before the browser builds the composition's DOM (no decoration changes, the
     head is where it was); lifted after CodeMirror has applied the commit. A composition inside a widget (a cell) is
     the widget's own. */
  const inText = (e: Event) => { const t = e.target as Element | null; return !t || t === view.contentDOM || !t.closest?.("[data-live-widget]") }
  const composeStart = (e: Event) => { if (inText(e) && !view.state.field(revealField).composing) view.dispatch({ effects: composeEffect.of(true) }) }
  const composeEnd = () => setTimeout(() => { if (view.dom.isConnected && view.state.field(revealField).composing && !view.composing) view.dispatch({ effects: composeEffect.of(false) }) }, 0)
  const up = () => { if (view.state.field(revealField).pressed) setTimeout(() => { if (view.dom.isConnected) view.dispatch({ effects: pressEffect.of(false) }) }, 0) }
  view.dom.addEventListener("mousedown", down, true); window.addEventListener("mouseup", up, true)
  view.contentDOM.addEventListener("focus", later); view.contentDOM.addEventListener("blur", later)
  view.contentDOM.addEventListener("compositionstart", composeStart, true); view.contentDOM.addEventListener("compositionend", composeEnd, true)
  view.contentDOM.addEventListener("keydown", keyDown, true)
  return {
    update: () => queueMicrotask(check),
    destroy() {
      view.dom.removeEventListener("mousedown", down, true); window.removeEventListener("mouseup", up, true)
      view.contentDOM.removeEventListener("focus", later); view.contentDOM.removeEventListener("blur", later)
      view.contentDOM.removeEventListener("compositionstart", composeStart, true); view.contentDOM.removeEventListener("compositionend", composeEnd, true)
      view.contentDOM.removeEventListener("keydown", keyDown, true)
    },
  }
})

/** The open diagram source holding the main cursor, if any. */
function openDiagram(view: EditorView) {
  const head = view.state.selection.main.head
  return view.state.field(livePreviewField, false)?.diagrams.find(b => head >= b.from && head <= b.to) ?? null
}
/**
 * BUG-630-04: the open diagram source as a live Escape layer (plan §4.9: closing it puts the cursor after the block).
 * Without it Esc fell through to the global commands and stopped a running chat generation (`ai.stop`). With no line
 * after the block the cursor goes to the end of the line before it; a block that is the whole document blurs.
 */
const diagramEscape = ViewPlugin.define(view => ({
  destroy: registerLiveLayer({
    kind: "diagram",
    element: () => view.contentDOM,
    active: target => (target === view.contentDOM || (view.contentDOM.contains(target) && !target.closest("[data-live-widget]"))) && !!openDiagram(view),
    close: () => {
      const block = openDiagram(view)
      if (!block) return
      const doc = view.state.doc, last = doc.lineAt(block.to), first = doc.lineAt(block.from)
      const pos = last.number < doc.lines ? last.to + 1 : first.number > 1 ? first.from - 1 : -1
      if (pos < 0) { view.contentDOM.blur(); return }
      view.dispatch({ selection: { anchor: pos }, scrollIntoView: true, userEvent: "select" })
    },
  }),
}))

export function livePreview(): Extension {
  return [revealField, tableCaret, pressSync, EditorView.focusChangeEffect.of((_s, focusing) => focusEffect.of(focusing)), livePreviewField, leadCursor, diagramEscape]
}
