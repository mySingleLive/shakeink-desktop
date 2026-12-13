// docs/630 v6 (user 2026-12-11): tables stay rendered while editing. Cells are edited in place; a toolbar above the
// table changes column alignment, inserts/deletes rows and columns, swaps rows and columns, and deletes the table.
// Every edit rewrites that table's Markdown source as one undoable transaction.
import { WidgetType } from "@codemirror/view"
import { undo, redo } from "@codemirror/commands"
import { FORMATS } from "./formats.js"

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
  .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, text, href) => `<a href="${href.replace(/"/g, "&quot;")}">${text}</a>`)
  .replace(/&lt;u>(.+?)&lt;\/u>/g, "<u>$1</u>").replace(/==(.+?)==/g, "<mark>$1</mark>").replace(/(?<!\\)\$(?! )(.+?)(?<! )\$/g, '<span class="math">$1</span>')
  .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/(?<!\*)\*(?!\*)(.+?)\*/g, "<em>$1</em>")
  .replace(/~~(.+?)~~/g, "<del>$1</del>").replace(/`(.+?)`/g, "<code>$1</code>").replace(/\\\|/g, "|")
function cellMarkdown(el) {
  let out = ""
  for (const n of el.childNodes) {
    if (n.nodeType === Node.TEXT_NODE) { out += n.nodeValue.replace(/\|/g, "\\|"); continue }
    if (n.nodeType !== Node.ELEMENT_NODE) continue
    const inner = cellMarkdown(n), tag = n.tagName
    out += tag === "STRONG" || tag === "B" ? `**${inner}**` : tag === "EM" || tag === "I" ? `*${inner}*`
      : tag === "DEL" || tag === "S" ? `~~${inner}~~` : tag === "CODE" ? `\`${inner}\`` : tag === "U" ? `<u>${inner}</u>`
      : tag === "MARK" ? `==${inner}==` : tag === "A" ? `[${inner}](${n.getAttribute("href") ?? ""})` : tag === "SPAN" && n.classList.contains("math") ? `$${inner}$` : tag === "BR" ? " " : inner
  }
  return out.replace(/ /g, " ")
}

/* ---------- v10: whole-cell formats for a cell range ---------- */
const CELL_FORMATS = ["bold", "italic", "underline", "strike", "code", "highlight", "math"].map(k => FORMATS.find(f => f.key === k))
/** Whether a cell's whole content carries this format. `*x*` is italic, `**x**` bold, `***x***` both. */
function cellHas(md, f) {
  if (md.length < f.open.length + f.close.length || !md.startsWith(f.open) || !md.endsWith(f.close)) return false
  if (f.key === "italic") return !md.startsWith("**") || md.startsWith("***")
  return true
}
const cellWrap = (md, f, on) => !md ? md : on ? (cellHas(md, f) ? md : f.open + md + f.close) : (cellHas(md, f) ? md.slice(f.open.length, md.length - f.close.length) : md)
/** Removes every inline format and link from a cell (清除格式). */
export function cellClear(md) {
  let prev
  do {
    prev = md
    md = md.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/<\/?u>/g, "").replace(/==(.+?)==/g, "$1").replace(/~~(.+?)~~/g, "$1")
      .replace(/`(.+?)`/g, "$1").replace(/(?<!\\)\$(.+?)\$/g, "$1").replace(/\*\*(.+?)\*\*/g, "$1").replace(/(?<!\*)\*(?!\*)(.+?)\*/g, "$1")
  } while (md !== prev)
  return md
}
/** Selected cell range in table coordinates (row -1 = header). */
const norm = r => ({ r0: Math.min(r.ar, r.fr), r1: Math.max(r.ar, r.fr), c0: Math.min(r.ac, r.fc), c1: Math.max(r.ac, r.fc), ar: r.ar, ac: r.ac, fr: r.fr, fc: r.fc })
const eachCell = (t, r, fn) => { for (let row = r.r0; row <= r.r1; row++) for (let col = r.c0; col <= r.c1; col++) fn(row, col, row < 0 ? t.header[col] : t.rows[row][col]) }
const setCell = (t, row, col, md) => { if (row < 0) t.header[col] = md; else t.rows[row][col] = md }
/** The selected cells as Markdown table rows (no delimiter row). */
function rangeMarkdown(t, r) {
  const out = []
  for (let row = r.r0; row <= r.r1; row++) { const cells = []; for (let col = r.c0; col <= r.c1; col++) cells.push(row < 0 ? t.header[col] : t.rows[row][col]); out.push(`| ${cells.join(" | ")} |`) }
  return out.join("\n")
}
/** v11 (user 2026-12-11): the selected cells as a standalone Markdown table. The first copied row becomes the header and
 * the copied columns keep their alignment, so pasting it anywhere renders a normal table with the same contents. */
export function rangeTable(t, r) {
  const rows = []
  for (let row = r.r0; row <= r.r1; row++) { const cells = []; for (let col = r.c0; col <= r.c1; col++) cells.push(row < 0 ? t.header[col] : t.rows[row][col]); rows.push(cells) }
  return { header: rows[0], align: t.align.slice(r.c0, r.c1 + 1), rows: rows.slice(1) }
}
/** The same table as HTML, for pasting into other applications. */
export function tableHtml(t) {
  const cell = (tag, md, a) => `<${tag}${a ? ` style="text-align:${a}"` : ""}>${cellHtml(md)}</${tag}>`
  return `<table><thead><tr>${t.header.map((md, i) => cell("th", md, t.align[i])).join("")}</tr></thead><tbody>${t.rows.map(r => `<tr>${r.map((md, i) => cell("td", md, t.align[i])).join("")}</tr>`).join("")}</tbody></table>`
}
/** A Markdown table in pasted text (header row + delimiter row), or null. */
export function pastedTable(text) {
  const lines = text.replace(/\r\n?/g, "\n").trim().split("\n").map(l => l.trim())
  if (lines.length < 2 || !lines.every(l => l.startsWith("|")) || !/^\|(\s*:?-+:?\s*\|)+$/.test(lines[1])) return null
  return parseTable(lines.join("\n"))
}

/** Writes AI output for a cell range back into the table at [from, to). False when its rows/columns don't match the range. */
export function applyRangeOutput(view, at, range, output) {
  const lines = output.split("\n").map(l => l.trim()).filter(l => l.startsWith("|") && !/^\|[\s:|-]+\|$/.test(l))
  const rows = range.r1 - range.r0 + 1, cols = range.c1 - range.c0 + 1
  if (lines.length !== rows) return false
  const cells = lines.map(splitRow)
  if (cells.some(c => c.length !== cols)) return false
  const source = view.state.sliceDoc(at.from, at.to), t = parseTable(source)
  cells.forEach((row, i) => row.forEach((md, j) => setCell(t, range.r0 + i, range.c0 + j, md)))
  pendingRange = { from: at.from, range }
  view.dispatch({ changes: { from: at.from, to: at.to, insert: serializeTable(t) }, userEvent: "input.ai" })
  return true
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

/** v13 (user 2026-12-11): per editor view, { show(ctx), hide() } for the text + AI toolbar under text selected in a cell. */
export const tableTextTools = new WeakMap()
/* Formats inside a cell are edited on the cell's DOM (the input handler turns it back into Markdown), so the selection
 * keeps working across nested formatting. */
const FORMAT_TAGS = { bold: ["STRONG", "B"], italic: ["EM", "I"], underline: ["U"], strike: ["DEL", "S"], code: ["CODE"], highlight: ["MARK"], link: ["A"] }
const isFormat = (el, key) => key === "math" ? el.tagName === "SPAN" && el.classList.contains("math") : (FORMAT_TAGS[key] ?? []).includes(el.tagName)
const ANY_FORMAT = el => Object.keys(FORMAT_TAGS).some(k => isFormat(el, k)) || isFormat(el, "math")
function formatAncestor(node, cell, key) {
  for (let el = node?.nodeType === 3 ? node.parentElement : node; el && el !== cell; el = el.parentElement) if (isFormat(el, key)) return el
  return null
}
function makeFormat(key, href) {
  const el = document.createElement(key === "math" ? "span" : FORMAT_TAGS[key][0].toLowerCase())
  if (key === "math") el.className = "math"
  if (key === "link") el.setAttribute("href", href)
  return el
}
/** Replaces an element with its children; returns a range over them. */
function unwrap(el) {
  const r = document.createRange(), first = el.firstChild, last = el.lastChild
  el.replaceWith(...el.childNodes)
  if (first) { r.setStartBefore(first); r.setEndAfter(last) }
  return r
}

/** v9 (user 2026-12-11): per editor view, builds the selection-AI row shown under the table tools (set by main.js). */
export const tableAiRows = new WeakMap()

/** Source offsets [start, end) of a cell's trimmed content inside the table source (row -1 = header). */
export function cellRange(source, row, col) {
  let offset = 0, n = 0
  for (const line of source.split("\n")) {
    if (line.trim()) {
      if (n === (row < 0 ? 0 : row + 2)) {
        const bounds = []
        for (let i = 0; i < line.length; i++) { if (line[i] === "\\" && line[i + 1] === "|") { i++; continue } if (line[i] === "|") bounds.push(i) }
        const lead = line.trimStart().startsWith("|"), edges = lead ? bounds : [-1, ...bounds]
        if (!line.trimEnd().endsWith("|") || edges.length < 2) edges.push(line.length)
        const a = edges[col] + 1, b = edges[col + 1] ?? line.length
        let x = a, y = b; while (x < y && line[x] === " ") x++; while (y > x && line[y - 1] === " ") y--
        return [offset + x, offset + y]
      }
      n++
    }
    offset += line.length + 1
  }
  return null
}

/** Pending focus after a structural edit rebuilds the widget: { from, row, col } (row -1 = header). */
/** Cell range to restore after an edit rebuilds the widget: { from, range }. */
let pendingRange = null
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
  destroy(dom) { dom.__cleanup?.() }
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
    // v9: one card above the table — the top row holds the table tools (or, v10, the cell-range tools), the selection-AI
    // row sits below it with the same width and height. The AI row is looked up when a cell gains focus: the first render
    // happens while the editor view is still being constructed.
    const tools = document.createElement("div"); tools.className = "cm-md-table-tools"; tools.setAttribute("role", "toolbar"); tools.setAttribute("aria-label", "表格工具栏")
    tools.append(...bar.childNodes); bar.removeAttribute("role"); bar.setAttribute("aria-label", "表格与 AI 工具栏"); bar.classList.add("stacked")
    bar.append(tools)
    ;[...tools.children].forEach((el, i) => { el.dataset.order = String(i) })
    let divider = null, rangeTools = null
    /** v10 top row while cells are range-selected: whole-cell formats, column alignment, delete rows/columns/table. */
    const buildRangeTools = () => {
      const row = document.createElement("div"); row.className = "cm-md-table-tools cm-md-range-tools"; row.setAttribute("role", "toolbar"); row.setAttribute("aria-label", "单元格工具栏")
      const add = (id, title, html, text) => {
        const b = document.createElement("button"); b.type = "button"; b.dataset.tool = id; b.title = title; b.setAttribute("aria-label", title); b.innerHTML = html
        if (text) b.classList.add("text")
        b.addEventListener("mousedown", e => e.preventDefault()); b.addEventListener("click", () => runRange(id)); row.appendChild(b)
      }
      const sep = () => { const x = document.createElement("span"); x.className = "cm-md-table-sep"; row.appendChild(x) }
      for (const f of CELL_FORMATS) add("fmt-" + f.key, f.name, svg(f.icon))
      add("fmt-clear", "清除格式", svg(FORMATS.find(f => f.key === "clear").icon))
      sep()
      for (const id of ["align-left", "align-center", "align-right"]) { const t = TOOLS.find(x => x.id === id); add(id, t.title + "（所选列）", t.icon) }
      sep()
      add("delete-row", "删除所选行", "删除行", true); add("delete-col", "删除所选列", "删除列", true)
      add("delete-table", "删除表格", TOOLS.find(x => x.id === "delete-table").icon)
      ;[...row.children].forEach((el, i) => { el.dataset.order = String(i) })
      return row
    }
    const top = () => range ? (rangeTools ??= buildRangeTools()) : tools
    const showTop = () => { const want = top(), cur = bar.firstElementChild; if (cur !== want) cur.replaceWith(want); refresh(); fit() }
    /** Text selected inside one cell; v10: the selected cells; else the whole table. */
    const aiTarget = () => {
      const w = widget(), all = { from: w.from, to: w.from + w.source.length, text: w.source }
      if (range) {
        const t = current()
        if (range.r0 === -1 && range.c0 === 0 && range.r1 === t.rows.length - 1 && range.c1 === t.header.length - 1) return all
        const r = { ...range }
        return { ...all, text: rangeMarkdown(t, r), apply: (output, at) => applyRangeOutput(view, at, r, output) }
      }
      const s = getSelection(), node = s.anchorNode, el = (node?.nodeType === 3 ? node.parentElement : node)?.closest?.("th,td")
      if (el && table.contains(el) && !s.isCollapsed && el.contains(s.focusNode)) {
        const text = s.toString(), r = cellRange(w.source, +el.dataset.row, +el.dataset.col)
        const i = r ? w.source.slice(r[0], r[1]).indexOf(text) : -1
        if (text.trim() && i >= 0) return { from: w.from + r[0] + i, to: w.from + r[0] + i + text.length, text }
      }
      return all
    }
    const mountAi = () => {
      const aiRow = tableAiRows.get(view); if (!aiRow || view.state.readOnly) return
      if (!divider) { divider = document.createElement("div"); divider.className = "sai-divider"; bar.append(divider) }
      bar.querySelector(":scope > .sai-toolbar")?.remove(); divider.after(aiRow(aiTarget))
      fit()
    }
    /* Narrow editors: the card takes the AI row's width (never wider than the editor), folds top-row tools into ⋯ and
     * shifts left so it stays inside the editor. */
    const FOLD = {
      table: ["transpose", "delete-col", "delete-row", "col-left", "col-right", "row-above", "row-below"],
      range: ["fmt-math", "fmt-code", "fmt-underline", "fmt-highlight", "delete-col", "delete-row", "align-right", "align-center", "align-left"],
    }
    const fit = () => {
      for (const b of [...(foldMenu?.querySelectorAll("button") ?? [])]) { const home = bar.querySelector(`[data-slot="${b.dataset.tool}"]`); if (home) { b.className = b.dataset.cls; b.querySelector("span.mlabel")?.remove(); if (b.dataset.textLabel) b.textContent = b.dataset.textLabel; home.replaceWith(b) } }
      foldBtn?.remove(); foldMenu?.remove(); foldBtn = foldMenu = null
      const row = top(), ai = bar.querySelector(":scope > .sai-toolbar"), editor = wrap.closest(".md-editor")?.getBoundingClientRect()
      if (!editor || !row.isConnected) return
      row.style.width = "max-content"; if (ai) ai.style.width = "max-content"
      const aiW = ai ? Math.ceil(ai.getBoundingClientRect().width) : 0, rowW = Math.ceil(row.getBoundingClientRect().width)
      const width = Math.min(Math.max(aiW, rowW), Math.floor(editor.width - 6))
      row.style.width = width + "px"; if (ai) { ai.style.width = width + "px"; ai.classList.toggle("fill", width > aiW) }
      const over = () => {
        const gap = parseFloat(getComputedStyle(row).columnGap) || 0, shown = [...row.children].filter(el => !el.hidden && getComputedStyle(el).display !== "none")
        let used = gap * Math.max(0, shown.length - 1)
        for (const el of shown) { const m = getComputedStyle(el); used += el.getBoundingClientRect().width + parseFloat(m.marginLeft) + parseFloat(m.marginRight) }
        return used > width - 8 + 0.5
      }
      for (const id of FOLD[range ? "range" : "table"]) {
        if (!over()) break
        const b = row.querySelector(`:scope > [data-tool="${id}"]`); if (!b) continue
        if (!foldBtn) {
          foldBtn = document.createElement("button"); foldBtn.type = "button"; foldBtn.className = "cm-md-table-more"; foldBtn.title = foldBtn.ariaLabel = range ? "更多单元格操作" : "更多表格操作"
          foldBtn.innerHTML = svg('<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>')
          foldBtn.addEventListener("mousedown", e => e.preventDefault())
          foldBtn.addEventListener("click", () => foldMenu.classList.toggle("open"))
          foldMenu = document.createElement("div"); foldMenu.className = "sai-menu cm-md-table-menu"; foldMenu.setAttribute("role", "menu")
          row.append(foldBtn); bar.append(foldMenu)
        }
        const slot = document.createElement("span"); slot.dataset.slot = id; slot.hidden = true
        b.replaceWith(slot); b.dataset.cls = b.className; b.className = "sai-menu-item cm-md-table-mitem"
        if (b.classList.contains("text") || b.dataset.cls.includes("text")) { b.dataset.textLabel = b.textContent; b.textContent = "" }
        b.insertAdjacentHTML("beforeend", `<span class="mlabel">${b.title}</span>`)
        foldMenu.prepend(b)
      }
      if (foldMenu) [...foldMenu.children].sort((a, b) => +a.dataset.order - +b.dataset.order).forEach(el => foldMenu.append(el))
      for (const el of row.querySelectorAll(".cm-md-table-sep")) { let n = el.nextElementSibling; while (n?.hidden) n = n.nextElementSibling; let p = el.previousElementSibling; while (p?.hidden) p = p.previousElementSibling; el.style.display = !n || !p || n.classList.contains("cm-md-table-sep") || n === foldBtn ? "none" : "" }
      place()
    }
    let foldBtn = null, foldMenu = null
    /* v23 (user 2026-12-11): the card normally sits above the table. When the selected cell is more than FAR_ROWS body rows
     * below the header, or the header (or the card above it) is outside the visible area, it sits right above the selected
     * cell (the top row of a cell range) instead, aligned with that cell; with no room above, right below it. Scrolling
     * re-evaluates. Horizontally it stays inside the editor. */
    const FAR_ROWS = 3, GAP = 6
    const place = () => {
      const editor = wrap.closest(".md-editor")?.getBoundingClientRect()
      if (!editor || getComputedStyle(bar).display === "none") return
      bar.style.top = ""; bar.style.bottom = ""; bar.style.left = ""; bar.classList.remove("at-cell")
      const pos = range ? { row: range.r0, col: range.c0 } : at()
      const view_ = view.scrollDOM.getBoundingClientRect(), wr = wrap.getBoundingClientRect()
      let left = 0
      if (pos) {
        const head = table.rows[0].getBoundingClientRect(), card = bar.getBoundingClientRect()
        const headerShown = head.top >= view_.top - 0.5 && head.bottom <= view_.bottom + 0.5 && card.top >= view_.top - 0.5
        if (pos.row > FAR_ROWS || !headerShown) {
          const cell = cells[pos.row + 1][pos.col].getBoundingClientRect(), h = bar.offsetHeight
          let top = cell.top - wr.top - h - GAP
          if (wr.top + top < view_.top + 4) top = cell.bottom - wr.top + GAP // no room above inside the visible area
          bar.style.bottom = "auto"; bar.style.top = Math.round(top) + "px"; bar.classList.add("at-cell")
          left = cell.left - wr.left
        }
      }
      bar.style.left = Math.round(left) + "px"
      const box = bar.getBoundingClientRect()
      if (box.right > editor.right - 3) left -= box.right - (editor.right - 3)
      if (wr.left + left < editor.left + 3) left = editor.left + 3 - wr.left
      bar.style.left = Math.round(left) + "px"
    }
    let placeFrame = 0
    const onScroll = () => { if (!wrap.matches(":focus-within")) return; cancelAnimationFrame(placeFrame); placeFrame = requestAnimationFrame(place) }
    view.scrollDOM.addEventListener("scroll", onScroll, { passive: true })

    /* ---- v10 (user 2026-12-11): drag across cells selects a rectangle; across all cells (or ⌘A twice) the whole table ---- */
    let range = null, drag = null, rangeBox = null
    const paintRange = () => {
      table.classList.toggle("ranging", !!range)
      const whole = range && range.r0 === -1 && range.c0 === 0 && range.r1 === cells.length - 2 && range.c1 === cells[0].length - 1
      table.classList.toggle("whole", !!whole)
      cells.forEach((row, i) => row.forEach((el, c) => {
        const r = i - 1
        el.classList.toggle("in-range", !!range && r >= range.r0 && r <= range.r1 && c >= range.c0 && c <= range.c1)
      }))
      // one outline around the whole rectangle
      if (!range) { rangeBox?.remove(); rangeBox = null; return }
      if (!rangeBox) { rangeBox = document.createElement("div"); rangeBox.className = "cm-md-range-box"; rangeBox.setAttribute("aria-hidden", "true"); wrap.appendChild(rangeBox) }
      const w = wrap.getBoundingClientRect(), a = cells[range.r0 + 1][range.c0].getBoundingClientRect(), b = cells[range.r1 + 1][range.c1].getBoundingClientRect()
      Object.assign(rangeBox.style, { left: a.left - w.left + "px", top: a.top - w.top + "px", width: b.right - a.left + "px", height: b.bottom - a.top + "px" })
    }
    const setRange = r => {
      const was = !!range
      range = r ? norm(r) : null
      if (range) { hideText(); holdSelection() }
      paintRange()
      if (was !== !!range) { foldMenu?.classList.remove("open"); showTop() } else { refresh(); place() }
    }
    /* Safari and Firefox fire copy/cut only with a non-collapsed selection: while cells are range-selected the anchor
     * cell's text stays selected (invisible, see .ranging ::selection); with an empty anchor cell the copy falls back to
     * the Clipboard API in the keydown handler. */
    const holdSelection = () => {
      const el = cells[range.ar + 1][range.ac], s = getSelection(), r = document.createRange()
      // An empty anchor keeps a collapsed (transparent) caret: WebKit stops sending key events to a cell with no selection.
      r.selectNodeContents(el); if (!el.textContent) r.collapse(true)
      s.removeAllRanges(); s.addRange(r)
    }
    const wholeRange = () => ({ ar: -1, ac: 0, fr: cells.length - 2, fc: cells[0].length - 1 })
    /** Cell under (x, y), clamped to the table so a drag past its edge reaches the outer row/column. */
    const cellAt = (x, y) => {
      const rows = [...table.rows]; let r = 0
      rows.forEach((tr, i) => { if (tr.getBoundingClientRect().top <= y) r = i })
      let c = 0; [...rows[0].cells].forEach((td, i) => { if (td.getBoundingClientRect().left <= x) c = i })
      return { row: r - 1, col: c }
    }
    table.addEventListener("mousedown", e => {
      const el = e.target.closest("th,td"); if (!el || e.button !== 0 || view.state.readOnly) return
      const row = +el.dataset.row, col = +el.dataset.col
      if (e.shiftKey) {
        const anchor = range ? { row: range.ar, col: range.ac } : at()
        if (anchor) { e.preventDefault(); setRange({ ar: anchor.row, ac: anchor.col, fr: row, fc: col }); return }
      }
      if (range) setRange(null)
      drag = { row, col }
    })
    const move = e => {
      if (!drag) return
      if (!(e.buttons & 1)) { drag = null; return }
      const p = cellAt(e.clientX, e.clientY)
      if (!range && p.row === drag.row && p.col === drag.col) return // still inside the first cell: normal text selection
      e.preventDefault()
      setRange({ ar: drag.row, ac: drag.col, fr: p.row, fc: p.col })
    }
    const up = () => {
      if (!drag) return
      drag = null
      if (range) { const el = cells[range.ar + 1][range.ac]; if (document.activeElement !== el) el.focus({ preventScroll: true }); holdSelection() }
    }
    document.addEventListener("mousemove", move, true); document.addEventListener("mouseup", up, true)
    let copyPending = false
    const copyRange = e => {
      if (!range) return
      copyPending = false
      const copied = rangeTable(current(), range)
      e.preventDefault(); e.stopPropagation()
      e.clipboardData?.setData("text/plain", serializeTable(copied)); e.clipboardData?.setData("text/html", tableHtml(copied))
      if (e.type === "cut") clearCells()
    }
    table.addEventListener("copy", copyRange); table.addEventListener("cut", copyRange)

    /* ---- v13: text selected inside one cell → text + AI toolbar under the selection (table toolbar hidden meanwhile) ---- */
    let textSel = null, restoring = false // { cell, range }; restoring: refocusing the cell to put the saved selection back
    const selectedInCell = () => {
      const s = getSelection(); if (range || !s.rangeCount || s.isCollapsed || !s.toString().trim()) return null
      const r = s.getRangeAt(0), el = (r.commonAncestorContainer.nodeType === 3 ? r.commonAncestorContainer.parentElement : r.commonAncestorContainer)?.closest?.("th,td")
      return el && table.contains(el) ? { cell: el, range: r.cloneRange() } : null
    }
    const hideText = () => { if (!textSel) return; textSel = null; wrap.classList.remove("text-tools"); tableTextTools.get(view)?.hide(); place() }
    const select = r => { const s = getSelection(); s.removeAllRanges(); s.addRange(r); if (textSel) textSel.range = r.cloneRange() }
    const cellChanged = cell => cell.dispatchEvent(new Event("input", { bubbles: true }))
    const textCtx = {
      rects: () => [...textSel.range.getClientRects()].filter(r => r.width > 0),
      reselect: () => {
        if (!textSel) return
        const { cell: c, range: saved } = textSel
        restoring = true
        try { if (document.activeElement !== c) c.focus({ preventScroll: true }); select(saved) } finally { restoring = false }
      },
      isOn: key => {
        if (!textSel || key === "clear") return false
        const { cell, range: r } = textSel, a = formatAncestor(r.startContainer, cell, key)
        return !!a && a.contains(r.endContainer)
      },
      linkHref: () => { const a = textSel && formatAncestor(textSel.range.startContainer, textSel.cell, "link"); return a ? a.getAttribute("href") : null },
      apply: (key, href) => {
        if (!textSel) return
        const { cell } = textSel, r = textSel.range.cloneRange()
        if (key === "clear") {
          // the selection becomes one plain text node; then every format element around it is unwrapped
          const text = document.createTextNode(r.toString()); r.deleteContents(); r.insertNode(text)
          for (let el = text.parentElement; el && el !== cell;) { const up = el.parentElement; if (ANY_FORMAT(el)) unwrap(el); el = up }
          for (const el of [...cell.querySelectorAll("*")]) if (ANY_FORMAT(el) && !el.textContent) el.remove() // empty leftovers
          const nr = document.createRange(); nr.selectNodeContents(text); select(nr)
        } else if (key === "unlink" || (key !== "link" && textCtx.isOn(key))) {
          select(unwrap(formatAncestor(r.startContainer, cell, key === "unlink" ? "link" : key)))
        } else if (key === "link" && textCtx.isOn("link")) {
          formatAncestor(r.startContainer, cell, "link").setAttribute("href", href)
        } else {
          const el = makeFormat(key, href), frag = r.extractContents()
          for (const inner of frag.querySelectorAll?.("*") ?? []) if (isFormat(inner, key)) inner.replaceWith(...inner.childNodes) // merge
          el.append(frag); r.insertNode(el)
          const nr = document.createRange(); nr.selectNodeContents(el); select(nr)
        }
        cellChanged(cell)
      },
      target: () => {
        const w = widget(), { cell, range: r } = textSel, text = r.toString()
        const cr = cellRange(w.source, +cell.dataset.row, +cell.dataset.col)
        const i = cr ? w.source.slice(cr[0], cr[1]).indexOf(text) : -1
        if (i >= 0) return { from: w.from + cr[0] + i, to: w.from + cr[0] + i + text.length, text }
        return cr ? { from: w.from + cr[0], to: w.from + cr[1], text: w.source.slice(cr[0], cr[1]) } : { from: w.from, to: w.from + w.source.length, text: w.source }
      },
    }
    const checkText = () => {
      const tools = tableTextTools.get(view); if (!tools || view.state.readOnly) return
      const hit = selectedInCell()
      if (!hit) { hideText(); return }
      textSel = hit; wrap.classList.add("text-tools"); tools.show(textCtx)
    }
    const soon = () => setTimeout(checkText, 0)
    table.addEventListener("mouseup", soon); table.addEventListener("dblclick", soon)
    table.addEventListener("keyup", e => { if (e.shiftKey || e.key === "Shift" || e.key.toLowerCase() === "a" || e.key === "Meta" || e.key === "Control") soon() })
    // Focus moving into the toolbar's own inputs (link address, 修改要求) also changes the selection: keep the context then.
    const onSelChange = () => { if (textSel && !restoring && wrap.contains(document.activeElement) && !selectedInCell()) hideText() }
    table.addEventListener("mousedown", () => hideText(), true)
    document.addEventListener("selectionchange", onSelChange)
    /* Paste inside the table never nests a table or line breaks in a cell: a copied table fills cells from the focused cell
     * (or the selection's top-left), adding rows/columns as needed; other text goes in as one line. */
    table.addEventListener("paste", e => {
      const el = e.target.closest?.("th,td") ?? document.activeElement?.closest?.("th,td"); if (!el || view.state.readOnly) return
      e.preventDefault(); e.stopPropagation()
      const text = e.clipboardData?.getData("text/plain") ?? "", pasted = pastedTable(text)
      if (!pasted) { if (range) { const a = cells[range.ar + 1][range.ac]; setRange(null); a.focus(); placeEnd(a) } document.execCommand("insertText", false, text.replace(/\s*\n\s*/g, " ")); return }
      const t = current(), start = range ? { row: range.r0, col: range.c0 } : { row: +el.dataset.row, col: +el.dataset.col }
      const block = [pasted.header, ...pasted.rows], width = Math.max(...block.map(r => r.length))
      while (t.header.length < start.col + width) { t.header.push(""); t.align.push(null); t.rows.forEach(r => r.push("")) }
      while (t.rows.length < start.row + block.length) t.rows.push(Array(t.header.length).fill(""))
      block.forEach((row, i) => row.forEach((md, j) => setCell(t, start.row + i, start.col + j, md)))
      const w = widget(), r = norm({ ar: start.row, ac: start.col, fr: start.row + block.length - 1, fc: start.col + width - 1 })
      range = null; paintRange(); showTop()
      pendingRange = { from: w.from, range: r }; commit(t, { row: start.row, col: start.col })
    })
    const commitRange = t => { const w = widget(); pendingRange = { from: w.from, range: { ...range } }; commit(t, { row: range.ar, col: range.ac }) }
    const clearCells = () => { const t = current(); eachCell(t, range, (r, c) => setCell(t, r, c, "")); commitRange(t) }
    const rangeState = () => {
      const t = current(), mds = []; eachCell(t, range, (r, c, md) => { if (md) mds.push(md) })
      return { t, mds, width: t.header.length, cols: Array.from({ length: range.c1 - range.c0 + 1 }, (_, i) => t.align[range.c0 + i] ?? null) }
    }
    function runRange(id) {
      if (!range) return
      const { t, mds, width, cols } = rangeState(), r = range
      if (id.startsWith("fmt-") && id !== "fmt-clear") {
        const f = CELL_FORMATS.find(x => "fmt-" + x.key === id), on = !(mds.length && mds.every(md => cellHas(md, f)))
        eachCell(t, r, (row, col, md) => setCell(t, row, col, cellWrap(md, f, on))); commitRange(t); return
      }
      switch (id) {
        case "fmt-clear": eachCell(t, r, (row, col, md) => setCell(t, row, col, cellClear(md))); commitRange(t); return
        case "align-left": case "align-center": case "align-right": {
          const a = id.slice(6), same = cols.every(x => x === a)
          for (let c = r.c0; c <= r.c1; c++) t.align[c] = same ? null : a
          commitRange(t); return
        }
        case "delete-row": {
          if (r.r0 < 0) return
          t.rows.splice(r.r0, r.r1 - r.r0 + 1); range = null; pendingRange = null; paintRange(); showTop()
          commit(t, { row: Math.min(r.r0, t.rows.length - 1), col: r.c0 }); return
        }
        case "delete-col": {
          if (r.c0 === 0 && r.c1 === width - 1) return
          const n = r.c1 - r.c0 + 1
          t.header.splice(r.c0, n); t.align.splice(r.c0, n); t.rows.forEach(x => x.splice(r.c0, n)); range = null; pendingRange = null; paintRange(); showTop()
          commit(t, { row: Math.max(-1, r.r0), col: Math.min(r.c0, width - n - 1) }); return
        }
        case "delete-table": range = null; run("delete-table"); return
      }
    }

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
      if (range) {
        const { mds, width, cols } = rangeState()
        for (const b of bar.querySelectorAll("button[data-tool]")) {
          const id = b.dataset.tool, f = CELL_FORMATS.find(x => "fmt-" + x.key === id)
          if (f) b.setAttribute("aria-pressed", mds.length && mds.every(md => cellHas(md, f)) ? "true" : "false")
          b.classList.toggle("on", id.startsWith("align-") && cols.every(x => x === id.slice(6)))
          b.disabled = id === "delete-row" && range.r0 < 0 || id === "delete-col" && range.c0 === 0 && range.c1 === width - 1
        }
        return
      }
      const pos = at(), w = current()
      for (const b of bar.querySelectorAll("button[data-tool]")) {
        const id = b.dataset.tool
        b.classList.toggle("on", !!pos && id.startsWith("align-") && w.align[pos.col] === id.slice(6))
        b.disabled = (id === "row-above" || id === "delete-row") && (!pos || pos.row < 0) || id === "delete-col" && w.header.length <= 1
      }
    }
    table.addEventListener("focusin", e => { refresh(); if (!table.contains(e.relatedTarget)) mountAi(); place() }) // model state may have changed
    wrap.addEventListener("focusout", e => { if (range && !wrap.contains(e.relatedTarget)) setRange(null) })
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
      if (e.isComposing) return
      // v10 range keys
      if (mod && e.key.toLowerCase() === "a") {
        const s = getSelection(), full = !el.textContent || (!s.isCollapsed && s.toString() === el.textContent)
        e.preventDefault(); e.stopPropagation()
        if (range || full) { setRange(wholeRange()); return } // second ⌘A (or an empty cell): whole table
        const r = document.createRange(); r.selectNodeContents(el); s.removeAllRanges(); s.addRange(r) // first ⌘A: the cell's text
        return
      }
      if (range) {
        const r = range
        if (e.key === "Escape") { e.preventDefault(); const a = cells[r.ar + 1][r.ac]; setRange(null); a.focus(); placeEnd(a); return }
        if (e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); clearCells(); return }
        if (e.key.startsWith("Arrow") && e.shiftKey) {
          e.preventDefault()
          const fr = Math.max(-1, Math.min(last, r.fr + (e.key === "ArrowDown") - (e.key === "ArrowUp"))), fc = Math.max(0, Math.min(width - 1, r.fc + (e.key === "ArrowRight") - (e.key === "ArrowLeft")))
          setRange({ ar: r.ar, ac: r.ac, fr, fc }); return
        }
        if (mod && "cx".includes(e.key.toLowerCase())) {
          // normally handled by the copy/cut event; if the browser sends none, write the clipboard directly
          const cut = e.key.toLowerCase() === "x"; copyPending = true
          setTimeout(() => {
            if (!copyPending || !range) return
            copyPending = false
            const copied = rangeTable(current(), range), md = serializeTable(copied), html = tableHtml(copied)
            const write = typeof ClipboardItem === "function"
              ? navigator.clipboard.write([new ClipboardItem({ "text/plain": new Blob([md], { type: "text/plain" }), "text/html": new Blob([html], { type: "text/html" }) })])
              : navigator.clipboard.writeText(md)
            write.then(() => { if (cut) clearCells() }, () => navigator.clipboard.writeText(md).then(() => { if (cut) clearCells() }))
          }, 0)
          return
        }
        if (mod && e.key.toLowerCase() === "v") return // paste event: fills the selected cells
        if (mod && e.key.toLowerCase() !== "z" && e.key.toLowerCase() !== "y") { e.preventDefault(); return }
        if (!mod && !e.altKey && (e.key.length === 1 || e.key.startsWith("Arrow") || e.key === "Tab" || e.key === "Enter")) {
          const a = cells[r.ar + 1][r.ac]; setRange(null); if (document.activeElement !== a) a.focus(); placeEnd(a)
          if (e.key.length === 1 || e.key.startsWith("Arrow")) { if (e.key.startsWith("Arrow")) e.preventDefault(); return }
        }
      }
      if (e.shiftKey && e.key.startsWith("Arrow") && (e.key === "ArrowUp" || e.key === "ArrowDown") && caretAtEdge(el, e.key === "ArrowUp" ? -1 : 1)) {
        // Shift+↑/↓ at a cell's edge starts a range with the neighbouring cell
        const fr = Math.max(-1, Math.min(last, row + (e.key === "ArrowDown" ? 1 : -1)))
        if (fr !== row) { e.preventDefault(); setRange({ ar: row, ac: col, fr, fc: col }); return }
      }
      if (mod && e.key.toLowerCase() === "z") { setRange(null); e.preventDefault(); (e.shiftKey ? redo : undo)(view); view.focus(); return }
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
    if (pendingRange && pendingRange.from === this.from) {
      const { range: r } = pendingRange; pendingRange = null
      const fits = r.r1 <= cells.length - 2 && r.c1 <= cells[0].length - 1
      if (fits) requestAnimationFrame(() => { const a = cells[r.ar + 1][r.ac]; if (document.activeElement !== a) a.focus({ preventScroll: true }); setRange(r) })
    }
    if (tableAiRows.has(view)) mountAi()
    wrap.__cleanup = () => { view.scrollDOM.removeEventListener("scroll", onScroll); cancelAnimationFrame(placeFrame); document.removeEventListener("mousemove", move, true); document.removeEventListener("mouseup", up, true); document.removeEventListener("selectionchange", onSelChange); hideText() }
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
