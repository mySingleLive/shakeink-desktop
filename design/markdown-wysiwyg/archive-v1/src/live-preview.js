// docs/630 design prototype: CodeMirror 6 live-preview extension (Typora-style).
// The document is always the Markdown source; decorations hide markup and style content.
// Markup of the element under the cursor shows in a faint color.
import { EditorState, StateField, StateEffect } from "@codemirror/state"
import { Decoration, EditorView, ViewPlugin, WidgetType } from "@codemirror/view"
import { syntaxTree } from "@codemirror/language"

// Reveal set: ranges whose markup shows faintly. Empty when unfocused; frozen while the mouse is pressed so a drag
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
class RuleWidget extends WidgetType {
  eq() { return true }
  toDOM() { const d = document.createElement("div"); d.className = "cm-md-hr"; return d }
}
const inline = s => s
  .replace(/&/g, "&amp;").replace(/</g, "&lt;")
  .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/\*(.+?)\*/g, "<em>$1</em>").replace(/`(.+?)`/g, "<code>$1</code>")
class TableWidget extends WidgetType {
  constructor(source, from) { super(); this.source = source; this.from = from }
  eq(o) { return o.source === this.source && o.from === this.from }
  toDOM(view) {
    const rows = this.source.split("\n").filter(l => l.trim()).map(l => l.trim().replace(/^\||\|$/g, "").split("|").map(c => c.trim()))
    const table = document.createElement("table"); table.className = "cm-md-table"
    rows.forEach((cells, i) => {
      if (i === 1) return // delimiter row
      const tr = table.insertRow()
      cells.forEach(c => { const cell = document.createElement(i === 0 ? "th" : "td"); cell.innerHTML = inline(c); tr.appendChild(cell) })
    })
    const wrap = document.createElement("div"); wrap.className = "cm-md-table-wrap"; wrap.appendChild(table)
    wrap.addEventListener("mousedown", e => { e.preventDefault(); view.focus(); view.dispatch({ selection: { anchor: this.from } }) })
    return wrap
  }
  ignoreEvent() { return true }
}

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
  // A read-only or unfocused view is a clean preview (empty reveal set).
  const decos = [], doc = state.doc, readOnly = state.readOnly
  const active = (from, to) => !readOnly && touches(state, from, to)
  const hide = (from, to) => { if (to > from) decos.push(Decoration.replace({}).range(from, to)) }
  const faint = (from, to) => { if (to > from) decos.push(Decoration.mark({ class: "cm-md-mark" }).range(from, to)) }
  const markup = (from, to, isActive) => isActive ? faint(from, to) : hide(from, to)
  const lineClass = (pos, cls) => decos.push(Decoration.line({ class: cls }).range(doc.lineAt(pos).from))

  syntaxTree(state).iterate({
    enter(node) {
      const { name, from, to } = node
      const h = /^ATXHeading(\d)$/.exec(name)
      if (h) {
        lineClass(from, `cm-md-h cm-md-h${h[1]}`)
        const mark = node.node.getChild("HeaderMark")
        if (mark) {
          const end = doc.sliceString(mark.to, mark.to + 1) === " " ? mark.to + 1 : mark.to
          markup(mark.from, end, !readOnly && lineTouches(state, from, to))
        }
        return
      }
      switch (name) {
        case "Paragraph": if (node.node.parent?.name === "Document") lineClass(from, "cm-md-p"); for (let p = doc.lineAt(from).to + 1; p <= to; p = doc.lineAt(p).to + 1) lineClass(p, "cm-md-p-cont"); return
        case "Blockquote": {
          for (let p = from; p <= to; p = doc.lineAt(p).to + 1) lineClass(p, "cm-md-quote")
          return
        }
        case "QuoteMark": {
          const end = doc.sliceString(to, to + 1) === " " ? to + 1 : to
          markup(from, end, !readOnly && lineTouches(state, from, to)); return
        }
        case "ListItem": lineClass(from, "cm-md-li"); return
        case "ListMark": {
          const end = doc.sliceString(to, to + 1) === " " ? to + 1 : to
          const item = node.node.parent, isTask = !!item?.getChild("Task")
          if (isTask) { if (!active(from, end)) hide(from, end); else faint(from, end); return }
          if (/^[-*+]$/.test(doc.sliceString(from, to))) {
            if (active(from, end)) faint(from, end)
            else decos.push(Decoration.replace({ widget: new BulletWidget() }).range(from, end))
          } else decos.push(Decoration.mark({ class: "cm-md-ol" }).range(from, to))
          return
        }
        case "TaskMarker": {
          const checked = /x/i.test(doc.sliceString(from, to))
          if (active(from, to)) faint(from, to)
          else decos.push(Decoration.replace({ widget: new CheckboxWidget(checked, from) }).range(from, to))
          return
        }
        case "StrongEmphasis": decos.push(Decoration.mark({ class: "cm-md-strong" }).range(from, to)); break
        case "Emphasis": decos.push(Decoration.mark({ class: "cm-md-em" }).range(from, to)); break
        case "Strikethrough": decos.push(Decoration.mark({ class: "cm-md-del" }).range(from, to)); break
        case "InlineCode": decos.push(Decoration.mark({ class: "cm-md-code" }).range(from, to)); break
        case "Link": decos.push(Decoration.mark({ class: "cm-md-link" }).range(from, to)); break
        case "EmphasisMark": case "StrikethroughMark": case "CodeMark": case "LinkMark": case "URL": {
          const parent = node.node.parent
          if (parent?.name === "FencedCode") return
          markup(from, to, active(parent ? parent.from : from, parent ? parent.to : to)); return
        }
        case "HorizontalRule": {
          if (active(from, to)) faint(from, to)
          else decos.push(Decoration.replace({ widget: new RuleWidget(), block: true }).range(from, to))
          return false
        }
        case "Table": {
          if (!readOnly && lineTouches(state, from, to)) { for (let p = from; p <= to; p = doc.lineAt(p).to + 1) lineClass(p, "cm-md-table-src"); return false }
          decos.push(Decoration.replace({ widget: new TableWidget(doc.sliceString(from, to), from), block: true }).range(from, to))
          return false
        }
        case "FencedCode": {
          const open = !readOnly && lineTouches(state, from, to)
          const first = doc.lineAt(from), last = doc.lineAt(to)
          for (let p = from; p <= to; p = doc.lineAt(p).to + 1) {
            const line = doc.lineAt(p)
            const fence = (line.number === first.number || line.number === last.number) && /^\s*(```|~~~)/.test(line.text)
            if (fence && !open) decos.push(Decoration.replace({ block: true }).range(line.from, line.to))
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
  return Decoration.set(decos, true)
}

const livePreviewField = StateField.define({
  create: build,
  update(value, tr) { return tr.docChanged || tr.selection || tr.effects.length || syntaxTree(tr.state) !== syntaxTree(tr.startState) ? build(tr.state) : value },
  provide: f => EditorView.decorations.from(f),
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
  return [revealField, sync, EditorView.focusChangeEffect.of((_s, focusing) => focusEffect.of(focusing)), commentField, aiMarkField, livePreviewField, EditorView.lineWrapping]
}
export { EditorState }
