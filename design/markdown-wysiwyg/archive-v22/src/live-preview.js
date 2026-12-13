// docs/630 design prototype: CodeMirror 6 live-preview extension (Typora-style).
// The document is always the Markdown source; decorations hide markup and style content.
// Recognized markup is always hidden (v4); tables are edited in place (v6).
import { EditorState, Prec, StateField, StateEffect } from "@codemirror/state"
import { Decoration, EditorView, ViewPlugin, WidgetType, keymap } from "@codemirror/view"
import { syntaxTree } from "@codemirror/language"
import { TableWidget } from "./table.js"
import { DiagramWidget, DiagramPreviewWidget } from "./diagram.js"

/* v7 (user 2026-12-11): inline syntax the format toolbar writes besides GFM: ==高亮==, <u>下划线</u>, $公式$. */
const HighlightDelim = { resolve: "Highlight", mark: "HighlightMark" }
const UnderlineDelim = { resolve: "Underline", mark: "UnderlineMark" }
export const inlineFormats = {
  defineNodes: ["Highlight", "HighlightMark", "Underline", "UnderlineMark", "InlineMath", "InlineMathMark"],
  parseInline: [
    { name: "Highlight", parse(cx, next, pos) {
      if (next !== 61 || cx.char(pos + 1) !== 61 || cx.char(pos + 2) === 61) return -1
      const before = cx.slice(pos - 1, pos), after = cx.slice(pos + 2, pos + 3)
      return cx.addDelimiter(HighlightDelim, pos, pos + 2, !/\s|^$/.test(after), !/\s|^$/.test(before))
    } },
    { name: "Underline", before: "HTMLTag", parse(cx, next, pos) {
      if (next !== 60) return -1
      if (cx.slice(pos, pos + 3) === "<u>") return cx.addDelimiter(UnderlineDelim, pos, pos + 3, true, false)
      if (cx.slice(pos, pos + 4) === "</u>") return cx.addDelimiter(UnderlineDelim, pos, pos + 4, false, true)
      return -1
    } },
    { name: "InlineMath", parse(cx, next, pos) {
      if (next !== 36 || cx.char(pos + 1) === 36 || cx.char(pos + 1) === 32) return -1
      for (let i = pos + 1; i < cx.end; i++) {
        if (cx.char(i) === 36) {
          if (i === pos + 1 || cx.char(i - 1) === 32) return -1
          return cx.addElement(cx.elt("InlineMath", pos, i + 1, [cx.elt("InlineMathMark", pos, pos + 1), cx.elt("InlineMathMark", i, i + 1)]))
        }
      }
      return -1
    } },
  ],
}

// Reveal set (tables only): ranges that open a table as source. Empty when unfocused; frozen while the mouse is pressed so a drag
// never reflows text under the pointer; refreshed from the selection on release and on keyboard moves.
const touches = (state, from, to) => state.field(revealField).ranges.some(r => r.from <= to && r.to >= from)
const lineTouches = (state, from, to) => {
  const a = state.doc.lineAt(from).from, b = state.doc.lineAt(to).to
  return touches(state, a, b)
}
const focusEffect = StateEffect.define(), pressEffect = StateEffect.define()
const revealField = StateField.define({
  create: () => ({ focused: false, pressed: false, ranges: [] }),
  update(v, tr) {
    let { focused, pressed, ranges } = v
    if (tr.docChanged) ranges = ranges.map(r => ({ from: tr.changes.mapPos(r.from, -1), to: tr.changes.mapPos(r.to, 1) }))
    for (const e of tr.effects) { if (e.is(focusEffect)) focused = e.value; if (e.is(pressEffect)) pressed = e.value }
    if (!focused) ranges = []
    else if (!pressed) ranges = tr.state.selection.ranges.map(r => ({ from: r.from, to: r.to }))
    return { focused, pressed, ranges }
  },
})

class BulletWidget extends WidgetType {
  eq() { return true }
  toDOM() { const s = document.createElement("span"); s.className = "cm-md-bullet"; s.textContent = "•"; return s }
  ignoreEvent() { return false } // a drag may start on the bullet
}
class CheckboxWidget extends WidgetType {
  constructor(checked, pos) { super(); this.checked = checked; this.pos = pos }
  eq(o) { return o.checked === this.checked && o.pos === this.pos }
  toDOM(view) {
    const box = document.createElement("input"); box.type = "checkbox"; box.className = "cm-md-task"; box.checked = this.checked
    box.addEventListener("mousedown", e => {
      e.preventDefault()
      if (view.state.readOnly) return
      view.dispatch({ changes: { from: this.pos + 1, to: this.pos + 2, insert: this.checked ? " " : "x" } })
    })
    return box
  }
  ignoreEvent() { return true }
}
/** Faint placeholder inside an empty block ("标题 2", "引用", "列表"…): tells the author which format the line is in. */
class HintWidget extends WidgetType {
  constructor(text) { super(); this.text = text }
  eq(o) { return o.text === this.text }
  toDOM() { const s = document.createElement("span"); s.className = "cm-md-hint"; s.textContent = this.text; s.setAttribute("aria-hidden", "true"); return s }
}
class RuleWidget extends WidgetType {
  eq() { return true }
  toDOM() { const d = document.createElement("div"); d.className = "cm-md-hr"; return d }
}
const inline = s => s
  .replace(/&/g, "&amp;").replace(/</g, "&lt;")
  .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/\*(.+?)\*/g, "<em>$1</em>").replace(/`(.+?)`/g, "<code>$1</code>")
/** Comment anchors (ranges) and posted comment cards, for the review prototype. */
export const setComments = StateEffect.define()
export const commentField = StateField.define({
  create: () => [],
  update(list, tr) {
    for (const e of tr.effects) if (e.is(setComments)) return e.value
    if (!tr.docChanged) return list
    return list.map(c => ({ ...c, from: tr.changes.mapPos(c.from, 1), to: tr.changes.mapPos(c.to, -1) })).filter(c => c.to > c.from)
  },
})
class CommentCard extends WidgetType {
  constructor(c) { super(); this.c = c }
  eq(o) { return o.c.id === this.c.id && o.c.text === this.c.text }
  toDOM() {
    const d = document.createElement("div"); d.className = "cm-comment-card"
    d.innerHTML = `<div class="cm-comment-head"><span class="cm-comment-avatar">我</span><b>我</b><span class="muted">刚刚</span></div><div>${inline(this.c.text)}</div>`
    const w = document.createElement("div"); w.className = "cm-comment-wrap"; w.appendChild(d); return w
  }
  ignoreEvent() { return true }
}

/** Extra marks painted by the AI layer (processing range, replacement flash). */
export const setAiMarks = StateEffect.define()
export const aiMarkField = StateField.define({
  create: () => [],
  update(list, tr) {
    for (const e of tr.effects) if (e.is(setAiMarks)) return e.value
    if (!tr.docChanged) return list
    return list.map(m => ({ ...m, from: tr.changes.mapPos(m.from, 1), to: tr.changes.mapPos(m.to, -1) })).filter(m => m.to > m.from)
  },
})


function build(state) {
  // v4 (user 2026-12-11): recognized markup is never shown, even under the cursor. Hidden ranges are atomic, so the
  // cursor steps over them and Backspace/Delete removes a whole marker (e.g. "## " turns the heading back into text).
  // Tables stay rendered and are edited cell by cell (v6).
  const decos = [], atomic = [], doc = state.doc, readOnly = state.readOnly
  const replace = (from, to, spec = {}) => { if (to <= from) return; const d = Decoration.replace(spec).range(from, to); decos.push(d); atomic.push(d) }
  const hide = (from, to) => replace(from, to)
  const markup = (from, to) => hide(from, to)
  const lineClass = (pos, cls) => decos.push(Decoration.line({ class: cls }).range(doc.lineAt(pos).from))
  // v5 (user 2026-12-11): block markers ("##", "-", "1.", ">") stay plain text until a space follows them.
  const spaced = pos => /[ \t]/.test(doc.sliceString(pos, pos + 1))
  const reveal = state.field(revealField)
  /** The line holding the cursor while the editor is focused. */
  const current = line => { const head = state.selection.main.head; return !readOnly && reveal.focused && head >= line.from && head <= line.to }
  const hint = (pos, text) => decos.push(Decoration.widget({ widget: new HintWidget(text), side: 1 }).range(pos))
  /** Format label left of the line being edited (H1–H6, 分隔线). */
  const label = (line, text) => decos.push(Decoration.line({ attributes: { "data-md-label": text } }).range(line.from))

  syntaxTree(state).iterate({
    enter(node) {
      const { name, from, to } = node
      const h = /^ATXHeading(\d)$/.exec(name)
      if (h) {
        const mark = node.node.getChild("HeaderMark")
        if (!mark || !spaced(mark.to)) return false // "##" alone is still text
        const level = +h[1], line = doc.lineAt(from)
        lineClass(from, `cm-md-h cm-md-h${level}`)
        markup(mark.from, mark.to + 1)
        if (!doc.sliceString(mark.to + 1, line.to).trim()) hint(line.to, `标题 ${level}`)
        if (current(line)) label(line, `H${level}`)
        return
      }
      switch (name) {
        case "Paragraph": if (node.node.parent?.name === "Document") lineClass(from, "cm-md-p"); for (let p = doc.lineAt(from).to + 1; p < to; p = doc.lineAt(p).to + 1) lineClass(p, "cm-md-p-cont"); return
        case "Blockquote": {
          const first = node.node.getChild("QuoteMark")
          if (!first || !spaced(first.to)) return false
          for (let p = from; p < to || p === from; p = doc.lineAt(p).to + 1) lineClass(p, "cm-md-quote")
          return
        }
        case "QuoteMark": {
          const end = spaced(to) ? to + 1 : to, line = doc.lineAt(from)
          markup(from, end)
          if (!doc.sliceString(end, line.to).trim() && line.number === doc.lineAt(node.node.parent.to).number) hint(line.to, "引用")
          return
        }
        case "ListItem": {
          const mark = node.node.getChild("ListMark")
          if (!mark || !spaced(mark.to)) return false // "-" or "1." alone is still text
          lineClass(from, "cm-md-li")
          const line = doc.lineAt(from), task = node.node.getChild("Task")
          const rest = doc.sliceString(mark.to + 1, line.to).replace(/^\[[ xX]\]\s?/, task ? "" : "$&")
          if (!rest.trim()) hint(line.to, task ? "待办事项" : "列表")
          return
        }
        case "ListMark": {
          const end = doc.sliceString(to, to + 1) === " " ? to + 1 : to
          const item = node.node.parent, isTask = !!item?.getChild("Task")
          if (isTask) { hide(from, end); return }
          if (/^[-*+]$/.test(doc.sliceString(from, to))) {
            replace(from, end, { widget: new BulletWidget() })
          } else decos.push(Decoration.mark({ class: "cm-md-ol" }).range(from, to))
          return
        }
        case "TaskMarker": {
          const checked = /x/i.test(doc.sliceString(from, to))
          replace(from, to, { widget: new CheckboxWidget(checked, from) })
          return
        }
        case "StrongEmphasis": decos.push(Decoration.mark({ class: "cm-md-strong" }).range(from, to)); break
        case "Emphasis": decos.push(Decoration.mark({ class: "cm-md-em" }).range(from, to)); break
        case "Strikethrough": decos.push(Decoration.mark({ class: "cm-md-del" }).range(from, to)); break
        case "InlineCode": decos.push(Decoration.mark({ class: "cm-md-code" }).range(from, to)); break
        case "Link": decos.push(Decoration.mark({ class: "cm-md-link" }).range(from, to)); break
        case "Highlight": decos.push(Decoration.mark({ class: "cm-md-hl" }).range(from, to)); break
        case "Underline": decos.push(Decoration.mark({ class: "cm-md-u" }).range(from, to)); break
        case "InlineMath": decos.push(Decoration.mark({ class: "cm-md-math" }).range(from, to)); break
        case "HighlightMark": case "UnderlineMark": case "InlineMathMark": markup(from, to); return
        case "EmphasisMark": case "StrikethroughMark": case "CodeMark": case "LinkMark": case "URL": {
          const parent = node.node.parent
          if (parent?.name === "FencedCode") return
          markup(from, to); return
        }
        case "HorizontalRule": {
          // Rendered once the cursor leaves the line: "---" is typed one dash at a time.
          const line = doc.lineAt(from)
          if (current(line)) { lineClass(from, "cm-md-hr-src"); label(line, "分隔线") }
          else replace(from, to, { widget: new RuleWidget(), block: true })
          return false
        }
        case "Table": {
          // v6: always rendered; cells are edited in place (src/table.js).
          replace(from, to, { widget: new TableWidget(doc.sliceString(from, to), from), block: true })
          return false
        }
        case "FencedCode": {
          // v17: ```mermaid renders as a diagram; with the cursor inside, the source shows with a live preview under it
          const info = node.node.getChild("CodeInfo"), lang = info ? doc.sliceString(info.from, info.to).trim().toLowerCase() : ""
          if (lang === "mermaid") {
            const first = doc.lineAt(from), last = doc.lineAt(to), closed = last.number > first.number && /^\s*(```|~~~)\s*$/.test(last.text)
            const body = doc.sliceString(first.to + 1, closed ? last.from - 1 : to)
            const inside = !readOnly && reveal.focused && lineTouches(state, from, to)
            if (!inside) { replace(from, to, { widget: new DiagramWidget(body, from), block: true }); return false }
            for (let p = from; p < to || p === from; p = doc.lineAt(p).to + 1) {
              const line = doc.lineAt(p), fence = (line.number === first.number || (closed && line.number === last.number))
              lineClass(p, fence ? "cm-md-fence cm-md-mermaid-fence" : "cm-md-codeblock cm-md-mermaid-src")
              if (p >= to) break
            }
            label(first, "图表")
            decos.push(Decoration.widget({ widget: new DiagramPreviewWidget(body), block: true, side: 1 }).range(last.to))
            return false
          }
          const open = false
          const first = doc.lineAt(from), last = doc.lineAt(to)
          for (let p = from; p < to || p === from; p = doc.lineAt(p).to + 1) {
            const line = doc.lineAt(p)
            const fence = (line.number === first.number || line.number === last.number) && /^\s*(```|~~~)/.test(line.text)
            if (fence && !open) replace(line.from, line.to, { block: true })
            else lineClass(p, fence ? "cm-md-fence" : "cm-md-codeblock")
          }
          return false
        }
      }
    },
  })

  // Blank source lines between blocks render as block spacing, not a full text line.
  const code = []
  syntaxTree(state).iterate({ enter: n => { if (n.name === "FencedCode") { code.push([n.from, n.to]); return false } } })
  for (let i = 1; i <= doc.lines; i++) {
    const line = doc.line(i)
    if (!line.text.trim() && !code.some(([a, b]) => line.from >= a && line.from <= b)) decos.push(Decoration.line({ class: "cm-md-blank" }).range(line.from))
  }
  for (const c of state.field(commentField, false) ?? []) {
    decos.push(Decoration.mark({ class: "cm-comment-anchor" }).range(c.from, c.to))
    if (c.card) decos.push(Decoration.widget({ widget: new CommentCard(c), block: true, side: 1 }).range(doc.lineAt(c.to).to))
  }
  for (const m of state.field(aiMarkField, false) ?? []) decos.push(Decoration.mark({ class: m.cls }).range(m.from, m.to))
  return { decos: Decoration.set(decos, true), atomic: Decoration.set(atomic, true) }
}

const livePreviewField = StateField.define({
  create: build,
  update(value, tr) { return tr.docChanged || tr.selection || tr.effects.length || syntaxTree(tr.state) !== syntaxTree(tr.startState) ? build(tr.state) : value },
  provide: f => [EditorView.decorations.from(f, v => v.decos), EditorView.atomicRanges.of(view => view.state.field(f).atomic)],
})

export function livePreview() {
  // Focus events can be missed when a focused overlay button is removed: resync from the real focus after updates.
  const sync = ViewPlugin.define(view => {
    const check = () => { if (view.dom.isConnected && view.hasFocus !== view.state.field(revealField).focused) view.dispatch({ effects: focusEffect.of(view.hasFocus) }) }
    const later = () => setTimeout(check, 0)
    const down = e => { if (e.button === 0) view.dispatch({ effects: pressEffect.of(true) }) }
    const up = () => { if (view.state.field(revealField).pressed) setTimeout(() => { if (view.dom.isConnected) view.dispatch({ effects: pressEffect.of(false) }) }, 0) }
    view.dom.addEventListener("mousedown", down, true); window.addEventListener("mouseup", up, true)
    view.contentDOM.addEventListener("focus", later); view.contentDOM.addEventListener("blur", later)
    return { update: () => queueMicrotask(check), destroy() { view.dom.removeEventListener("mousedown", down, true); window.removeEventListener("mouseup", up, true); view.contentDOM.removeEventListener("focus", later); view.contentDOM.removeEventListener("blur", later) } }
  })
  // Enter on an empty quote line leaves the quote (CodeMirror's default keeps adding ">" lines).
  const exitQuote = Prec.highest(keymap.of([{ key: "Enter", run: view => {
    const { state } = view, sel = state.selection.main
    if (!sel.empty) return false
    const line = state.doc.lineAt(sel.head), m = /^(\s*>)+\s?$/.exec(line.text)
    if (!m || sel.head !== line.to) return false
    // Keep a blank line: a line right after a quote would otherwise be lazily continued into it.
    view.dispatch({ changes: { from: line.from, to: line.to, insert: "\n" }, selection: { anchor: line.from + 1 }, userEvent: "input" })
    return true
  } }]))
  return [exitQuote, revealField, sync, EditorView.focusChangeEffect.of((_s, focusing) => focusEffect.of(focusing)), commentField, aiMarkField, livePreviewField, EditorView.lineWrapping]
}
export { EditorState }
