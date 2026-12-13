// docs/630 v6 (user 2026-12-11): tables stay rendered while editing. Cells are edited in place; a toolbar above the
// table changes column alignment, inserts/deletes rows and columns, swaps rows and columns, and deletes the table.
// Every edit rewrites that table's Markdown source as one undoable transaction.
import { WidgetType } from "@codemirror/view"
import { undo, redo } from "@codemirror/commands"

/* ---------- Markdown table model ---------- */
const splitRow = line => {
  const body = line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "")
  const cells = []; let cur = ""
  for (let i = 0; i < body.length; i++) {
    if (body[i] === "\\" && body[i + 1] === "|") { cur += "\\|"; i++; continue }
    if (body[i] === "|") { cells.push(cur.trim()); cur = ""; continue }
    cur += body[i]
  }
  cells.push(cur.trim())
  return cells
}
const alignOf = cell => { const l = cell.startsWith(":"), r = cell.endsWith(":"); return l && r ? "center" : r ? "right" : l ? "left" : null }
export function parseTable(source) {
  const lines = source.split("\n").filter(l => l.trim())
  const header = splitRow(lines[0]), width = header.length
  const align = splitRow(lines[1] ?? "").map(alignOf)
  const fit = row => Array.from({ length: width }, (_, i) => row[i] ?? "")
  return { header, align: fit(align).map(a => a || null), rows: lines.slice(2).map(l => fit(splitRow(l))) }
}
const DELIM = { left: ":---", center: ":---:", right: "---:" }
export function serializeTable(t) {
  const row = cells => `| ${cells.map(c => c.replace(/\n/g, " ")).join(" | ")} |`
  return [row(t.header), `| ${t.align.map(a => DELIM[a] ?? "---").join(" | ")} |`, ...t.rows.map(row)].join("\n")
}

/* ---------- cell HTML <-> Markdown ---------- */
const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;")
const cellHtml = md => esc(md)
  .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/(?<!\*)\*(?!\*)(.+?)\*/g, "<em>$1</em>")
  .replace(/~~(.+?)~~/g, "<del>$1</del>").replace(/`(.+?)`/g, "<code>$1</code>").replace(/\\\|/g, "|")
function cellMarkdown(el) {
  let out = ""
  for (const n of el.childNodes) {
    if (n.nodeType === Node.TEXT_NODE) { out += n.nodeValue.replace(/\|/g, "\\|"); continue }
    if (n.nodeType !== Node.ELEMENT_NODE) continue
    const inner = cellMarkdown(n), tag = n.tagName
    out += tag === "STRONG" || tag === "B" ? `**${inner}**` : tag === "EM" || tag === "I" ? `*${inner}*`
      : tag === "DEL" || tag === "S" ? `~~${inner}~~` : tag === "CODE" ? `\`${inner}\`` : tag === "BR" ? " " : inner
  }
  return out.replace(/ /g, " ")
}

/* ---------- toolbar ---------- */
const svg = d => `<svg viewBox="0 0 24 24">${d}</svg>`
const TOOLS = [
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

/** Pending focus after a structural edit rebuilds the widget: { from, row, col } (row -1 = header). */
let pendingFocus = null

export class TableWidget extends WidgetType {
  constructor(source, from) { super(); this.source = source; this.from = from }
  eq(o) { return o.source === this.source && o.from === this.from }
  /** Keep the live DOM while the author types in a cell (the source then changes to what the DOM already shows). */
  updateDOM(dom) {
    if (dom.__typing && dom.__typing === this.source) { dom.__widget = this; dom.__typing = null; return true }
    return false
  }
  ignoreEvent() { return true }
  toDOM(view) {
    const wrap = document.createElement("div"); wrap.className = "cm-md-table-wrap"; wrap.__widget = this
    const model = parseTable(this.source)
    const bar = document.createElement("div"); bar.className = "cm-md-table-bar"; bar.setAttribute("role", "toolbar"); bar.setAttribute("aria-label", "表格工具栏")
    for (const t of TOOLS) {
      if (t === "sep") { const s = document.createElement("span"); s.className = "cm-md-table-sep"; bar.appendChild(s); continue }
      const b = document.createElement("button"); b.type = "button"; b.dataset.tool = t.id; b.title = t.title; b.setAttribute("aria-label", t.title)
      b.innerHTML = t.icon ?? t.text; if (t.text) b.classList.add("text")
      b.addEventListener("mousedown", e => e.preventDefault())
      b.addEventListener("click", () => run(t.id))
      bar.appendChild(b)
    }
    const table = document.createElement("table"); table.className = "cm-md-table"
    const cells = [] // [row][col] elements, row 0 = header
    ;[model.header, ...model.rows].forEach((row, r) => {
      const tr = table.insertRow(); cells.push([])
      row.forEach((md, c) => {
        const cell = document.createElement(r === 0 ? "th" : "td")
        cell.contentEditable = view.state.readOnly ? "false" : "true"; cell.spellcheck = false
        cell.innerHTML = cellHtml(md); cell.style.textAlign = model.align[c] ?? ""
        cell.dataset.row = String(r - 1); cell.dataset.col = String(c)
        tr.appendChild(cell); cells[r].push(cell)
      })
    })
    wrap.append(bar, table)

    const widget = () => wrap.__widget
    const at = () => { const el = document.activeElement; return el && table.contains(el) ? { row: +el.dataset.row, col: +el.dataset.col } : null }
    const commit = (next, focus, typing) => {
      const w = widget(), source = serializeTable(next)
      if (source === w.source) return
      if (typing) wrap.__typing = source
      else pendingFocus = focus ? { from: w.from, ...focus } : null
      view.dispatch({ changes: { from: w.from, to: w.from + w.source.length, insert: source }, userEvent: typing ? "input.type" : "input.table" })
    }
    const current = () => parseTable(widget().source)
    const focusCell = (row, col) => { const el = cells[row + 1]?.[col]; if (!el) return false; el.focus(); placeEnd(el); return true }

    function run(id) {
      const pos = at() ?? { row: 0, col: 0 }, t = current(), width = t.header.length
      const blank = () => Array(width).fill("")
      switch (id) {
        case "align-left": case "align-center": case "align-right": {
          const a = id.slice(6); t.align[pos.col] = t.align[pos.col] === a ? null : a; commit(t, pos); break
        }
        case "row-above": if (pos.row < 0) return; t.rows.splice(pos.row, 0, blank()); commit(t, { row: pos.row, col: pos.col }); break
        case "row-below": t.rows.splice(pos.row + 1, 0, blank()); commit(t, { row: pos.row + 1, col: pos.col }); break
        case "col-left": case "col-right": {
          const i = id === "col-left" ? pos.col : pos.col + 1
          t.header.splice(i, 0, ""); t.align.splice(i, 0, null); t.rows.forEach(r => r.splice(i, 0, ""))
          commit(t, { row: pos.row, col: i }); break
        }
        case "transpose": {
          const all = [t.header, ...t.rows], next = all[0].map((_, c) => all.map(r => r[c]))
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
          pendingFocus = null
          view.dispatch({ changes: { from: w.from, to }, selection: { anchor: w.from }, userEvent: "delete.table" }); view.focus(); break
        }
      }
    }
    const refresh = () => {
      const pos = at(), w = current()
      for (const b of bar.querySelectorAll("button")) {
        const id = b.dataset.tool
        b.classList.toggle("on", !!pos && id.startsWith("align-") && w.align[pos.col] === id.slice(6))
        b.disabled = (id === "row-above" || id === "delete-row") && (!pos || pos.row < 0) || id === "delete-col" && w.header.length <= 1
      }
    }
    table.addEventListener("focusin", refresh)
    table.addEventListener("input", e => {
      const el = e.target.closest("th,td"); if (!el) return
      const t = current(), row = +el.dataset.row, col = +el.dataset.col, md = cellMarkdown(el)
      if (row < 0) t.header[col] = md; else t.rows[row][col] = md
      commit(t, null, true)
    })
    table.addEventListener("keydown", e => {
      const el = e.target.closest("th,td"); if (!el) return
      const row = +el.dataset.row, col = +el.dataset.col, t = current(), last = t.rows.length - 1, width = t.header.length
      const mod = e.metaKey || e.ctrlKey
      if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); (e.shiftKey ? redo : undo)(view); view.focus(); return }
      if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); redo(view); view.focus(); return }
      if (e.key === "Tab") {
        e.preventDefault()
        let r = row, c = col + (e.shiftKey ? -1 : 1)
        if (c >= width) { c = 0; r++ } else if (c < 0) { c = width - 1; r-- }
        if (r > last) { t.rows.push(Array(width).fill("")); commit(t, { row: r, col: 0 }); return }
        if (r >= -1) focusCell(r, c)
        return
      }
      if (e.key === "Enter" && !e.isComposing) {
        e.preventDefault()
        if (e.shiftKey) { if (row > -1 || last >= 0) focusCell(row - 1 < -1 ? -1 : row - 1, col); return }
        if (row < last) focusCell(row + 1, col)
        else { t.rows.push(Array(width).fill("")); commit(t, { row: row + 1, col }) }
        return
      }
      if (e.key === "Escape") { e.preventDefault(); leave(1); return }
      if (e.key === "ArrowUp" && row === -1 && caretAtEdge(el, -1)) { e.preventDefault(); leave(-1); return }
      if (e.key === "ArrowDown" && row === last && caretAtEdge(el, 1)) { e.preventDefault(); leave(1); return }
      if (e.key === "ArrowUp" && caretAtEdge(el, -1)) { e.preventDefault(); focusCell(row - 1, col); return }
      if (e.key === "ArrowDown" && caretAtEdge(el, 1)) { e.preventDefault(); focusCell(row + 1, col) }
    })
    /** Leave the table: put the editor cursor on the line before (-1) or after (1) it. */
    const leave = dir => {
      const w = widget(), doc = view.state.doc, end = w.from + w.source.length
      const pos = dir < 0 ? Math.max(0, w.from - 1) : Math.min(doc.length, end + 1)
      view.focus(); view.dispatch({ selection: { anchor: pos }, scrollIntoView: true })
    }
    if (pendingFocus && pendingFocus.from === this.from) {
      const f = pendingFocus; pendingFocus = null
      requestAnimationFrame(() => { focusCell(f.row, f.col) || focusCell(-1, 0); refresh() })
    }
    return wrap
  }
}

function placeEnd(el) {
  const r = document.createRange(); r.selectNodeContents(el); r.collapse(false)
  const s = getSelection(); s.removeAllRanges(); s.addRange(r)
}
/** True when the caret is on the first (dir -1) or last (dir 1) visual line of the cell. */
function caretAtEdge(el, dir) {
  const s = getSelection(); if (!s.rangeCount) return true
  const caret = s.getRangeAt(0).getBoundingClientRect(), box = el.getBoundingClientRect()
  if (!caret.height) return true
  return dir < 0 ? caret.top - box.top < caret.height : box.bottom - caret.bottom < caret.height
}
