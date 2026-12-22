/**
 * docs/630 §4.7: Markdown table model for the rendered-table editor. Pure string logic (no DOM): parse / serialize,
 * cell source ranges, cell ranges (rectangular selections), copied cells as a standalone table, HTML for the
 * clipboard, pasted-table detection, AI output for a cell range, and whole-cell formats.
 * Table sources use LF line breaks (the live preview's document); `parseTable` also accepts CRLF.
 * A backslash escapes the next character, so a pipe is a cell edge unless an odd number of backslashes precede it.
 */
import type { SyntaxNode } from "@lezer/common"
import { parseMarkdown } from "../markdown-syntax"
import { INLINE_SPECS, applyChanges, clearInline, formatState, linkHref, removeLink, setLink, toggleInline, unwrapNodes, type InlineKey, type TextChange } from "../formats"
export type Align = "left" | "center" | "right" | null
export interface TableModel { header: string[]; align: Align[]; rows: string[][] }
/** A rectangular cell selection; rows are table rows (-1 = header), `a*` is the anchor and `f*` the focus. */
export interface CellRange { r0: number; r1: number; c0: number; c1: number; ar: number; ac: number; fr: number; fc: number }
export type CellFormatKey = "bold" | "italic" | "underline" | "strike" | "code" | "highlight" | "math"

/* ---------- parse / serialize ---------- */

/** Offsets of the cell edges (unescaped pipes) in a row. */
function pipes(line: string): number[] {
  const out: number[] = []
  for (let i = 0; i < line.length; i++) {
    if (line[i] === "\\") { i++; continue }
    if (line[i] === "|") out.push(i)
  }
  return out
}

/** [start, end) of each cell's untrimmed text in one row; outer pipes are optional. */
function cellSpans(line: string): [number, number][] {
  const bars = pipes(line), first = line.search(/\S/), last = line.trimEnd().length - 1
  const edges = bars.length && bars[0] === first ? [...bars] : [-1, ...bars]
  if (!(bars.length && bars[bars.length - 1] === last) || edges.length < 2) edges.push(line.length)
  const spans: [number, number][] = []
  for (let k = 0; k + 1 < edges.length; k++) spans.push([edges[k] + 1, edges[k + 1]])
  return spans
}

export function splitRow(line: string): string[] {
  return cellSpans(line).map(([a, b]) => line.slice(a, b).trim())
}

const alignOf = (cell: string): Align => {
  const l = cell.startsWith(":"), r = cell.endsWith(":")
  return l && r ? "center" : r ? "right" : l ? "left" : null
}

export function parseTable(source: string): TableModel {
  const lines = source.replace(/\r\n/g, "\n").split("\n").filter(l => l.trim())
  const header = splitRow(lines[0] ?? ""), width = header.length
  // Short rows are padded to the header; cells beyond it are kept (GFM does not show them, but they are the author's text).
  const fit = (row: string[]) => Array.from({ length: Math.max(width, row.length) }, (_, i) => row[i] ?? "")
  const align = Array.from({ length: width }, (_, i) => splitRow(lines[1] ?? "")[i] ?? "").map(c => (c ? alignOf(c) : null))
  return { header, align, rows: lines.slice(2).map(l => fit(splitRow(l))) }
}

const DELIM: Record<"left" | "center" | "right", string> = { left: ":---", center: ":---:", right: "---:" }

/** A cell's text as one row cell: line breaks become spaces, unescaped pipes are escaped. */
export function rowCell(md: string) {
  let out = ""
  for (let i = 0; i < md.length; i++) {
    if (md[i] === "\\" && i + 1 < md.length) { out += md[i] + md[i + 1]; i++; continue }
    out += md[i] === "|" ? "\\|" : md[i]
  }
  return out.replace(/\r?\n/g, " ")
}

export function serializeTable(t: TableModel): string {
  const row = (cells: string[]) => `| ${cells.map(rowCell).join(" | ")} |`
  return [row(t.header), `| ${t.align.map(a => (a ? DELIM[a] : "---")).join(" | ")} |`, ...t.rows.map(row)].join("\n")
}

/** Source offsets [start, end) of a cell's trimmed content inside the table source (LF; row -1 = header). */
export function cellRange(source: string, row: number, col: number): [number, number] | null {
  let offset = 0, n = 0
  for (const line of source.split("\n")) {
    if (line.trim()) {
      if (n === (row < 0 ? 0 : row + 2)) {
        const span = cellSpans(line)[col]
        if (!span) return null
        let [x, y] = span
        while (x < y && /\s/.test(line[x])) x++
        while (y > x && /\s/.test(line[y - 1])) y--
        return [offset + x, offset + y]
      }
      n++
    }
    offset += line.length + 1
  }
  return null
}

/* ---------- cell ranges ---------- */

export const normRange = (r: { ar: number; ac: number; fr: number; fc: number }): CellRange =>
  ({ r0: Math.min(r.ar, r.fr), r1: Math.max(r.ar, r.fr), c0: Math.min(r.ac, r.fc), c1: Math.max(r.ac, r.fc), ar: r.ar, ac: r.ac, fr: r.fr, fc: r.fc })

export const cellAt = (t: TableModel, row: number, col: number) => (row < 0 ? t.header[col] : t.rows[row]?.[col]) ?? ""
export function setCell(t: TableModel, row: number, col: number, md: string) { if (row < 0) t.header[col] = md; else t.rows[row][col] = md }
export function eachCell(t: TableModel, r: CellRange, fn: (row: number, col: number, md: string) => void) {
  for (let row = r.r0; row <= r.r1; row++) for (let col = r.c0; col <= r.c1; col++) fn(row, col, cellAt(t, row, col))
}
export const isWholeTable = (t: TableModel, r: CellRange) => r.r0 === -1 && r.c0 === 0 && r.r1 === t.rows.length - 1 && r.c1 === t.header.length - 1

/** v11: the selected cells as a standalone table. The first copied row becomes the header; copied columns keep their alignment. */
export function rangeTable(t: TableModel, r: CellRange): TableModel {
  const rows: string[][] = []
  for (let row = r.r0; row <= r.r1; row++) { const cells: string[] = []; for (let col = r.c0; col <= r.c1; col++) cells.push(cellAt(t, row, col)); rows.push(cells) }
  return { header: rows[0], align: t.align.slice(r.c0, r.c1 + 1), rows: rows.slice(1) }
}

/** The selected cells as table rows (AI request for a cell range, docs/630 §4.6 `shape: "cells"`). */
export function rangeRows(t: TableModel, r: CellRange): string {
  const out: string[] = []
  for (let row = r.r0; row <= r.r1; row++) { const cells: string[] = []; for (let col = r.c0; col <= r.c1; col++) cells.push(cellAt(t, row, col)); out.push(`| ${cells.join(" | ")} |`) }
  return out.join("\n")
}

/** A Markdown table in pasted text (header row + delimiter row, every line starting with `|`), or null. */
export function pastedTable(text: string): TableModel | null {
  const lines = text.replace(/\r\n?/g, "\n").trim().split("\n").map(l => l.trim())
  if (lines.length < 2 || !lines.every(l => l.startsWith("|")) || !/^\|(\s*:?-+:?\s*\|)+$/.test(lines[1])) return null
  if (splitRow(lines[0]).length !== splitRow(lines[1]).length) return null
  return parseTable(lines.join("\n"))
}

const isDelimiterRow = (line: string) => splitRow(line).every(c => /^:?-{3,}:?$/.test(c))

/**
 * AI output for a cell range as cells, or null when its rows/columns don't match the range (delimiter rows, every
 * cell `---` with optional colons, are ignored). Pure: the caller writes the cells back only when this is non-null.
 */
export function rangeOutput(output: string, r: CellRange): string[][] | null {
  const lines = output.replace(/\r\n?/g, "\n").split("\n").map(l => l.trim()).filter(l => l.startsWith("|") && !isDelimiterRow(l))
  if (lines.length !== r.r1 - r.r0 + 1) return null
  const cells = lines.map(splitRow)
  return cells.every(c => c.length === r.c1 - r.c0 + 1) ? cells : null
}

export function applyCells(t: TableModel, r: CellRange, cells: string[][]) {
  cells.forEach((row, i) => row.forEach((md, j) => setCell(t, r.r0 + i, r.c0 + j, md)))
}

/**
 * docs/630 §4.6 (v10): the table source with an AI result for a cell range written back cell by cell, or null when the
 * result's rows/columns differ from the range. Only the selected cells' text changes (spacing, alignment row and every
 * other cell keep their source); a CRLF table source stays CRLF.
 */
export function cellsReplacement(tableSource: string, r: CellRange, output: string): string | null {
  const cells = rangeOutput(output, r)
  if (!cells) return null
  const crlf = tableSource.includes("\r\n")
  let lf = crlf ? tableSource.replace(/\r\n/g, "\n") : tableSource
  // A row with fewer cells than the range needs (GFM pads it on display) gets the missing cells written first.
  {
    const lines = lf.split("\n")
    let n = 0
    for (let i = 0; i < lines.length; i++) {
      if (!lines[i].trim()) continue
      const row = n === 0 ? -1 : n - 2
      n++
      if (n === 2 || row < r.r0 || row > r.r1) continue
      const have = cellSpans(lines[i]).length, missing = r.c1 + 1 - have
      if (missing <= 0) continue
      const closed = /\|\s*$/.test(lines[i]) && pipes(lines[i]).length > 0
      lines[i] = lines[i].replace(/\s*$/, "") + (closed ? "" : " |") + " |".repeat(missing)
    }
    lf = lines.join("\n")
  }
  const edits: { a: number; b: number; md: string }[] = []
  for (let i = 0; i < cells.length; i++) for (let j = 0; j < cells[i].length; j++) {
    const span = cellRange(lf, r.r0 + i, r.c0 + j)
    if (!span) return null
    // An empty cell's range sits right before its closing pipe: keep a space before the pipe.
    const md = rowCell(cells[i][j]), pad = span[0] === span[1] && lf[span[1]] === "|" && md ? " " : ""
    edits.push({ a: span[0], b: span[1], md: (span[0] === span[1] && md && lf[span[0] - 1] !== " " ? " " : "") + md + pad })
  }
  let out = lf
  for (const e of edits.sort((x, y) => y.a - x.a)) out = out.slice(0, e.a) + e.md + out.slice(e.b)
  return crlf ? out.replace(/\n/g, "\r\n") : out
}

/* ---------- whole-cell formats (cell range tools) ---------- */

export const CELL_FORMAT_KEYS: CellFormatKey[] = ["bold", "italic", "underline", "strike", "code", "highlight", "math"]

/**
 * A cell's Markdown parsed the way GFM parses it inside a table: as the only cell of a one-column table, so `# x` or
 * `1. x` stay inline text. The cell text starts at CELL_AT in `doc`. Null when the text cannot be one cell (a line
 * break or an unescaped pipe); `cell` is null for blank text.
 */
const CELL_AT = 2, CELL_TAIL = " |\n| --- |"
function cellDoc(md: string): { doc: string; cell: SyntaxNode | null } | null {
  if (/[\r\n]/.test(md)) return null
  const doc = `| ${md}${CELL_TAIL}`, header = parseMarkdown(doc).topNode.getChild("Table")?.getChild("TableHeader")
  if (!header) return null
  const cells = header.getChildren("TableCell")
  if (cells.length > 1 || header.getChildren("TableDelimiter").length !== 2) return null
  return { doc, cell: cells[0] ?? null }
}
const cellText = (doc: string, changes: TextChange[]) => { const next = applyChanges(doc, changes); return next.slice(CELL_AT, next.length - CELL_TAIL.length) }

/** The node chain covering the whole cell: each node is the only thing inside its parent's content (`***x***` → em, strong). */
function wholeChain(cell: SyntaxNode): SyntaxNode[] {
  const chain: SyntaxNode[] = []
  let node = cell, from = cell.from, to = cell.to
  for (;;) {
    const kids: SyntaxNode[] = []
    for (let c = node.firstChild; c; c = c.nextSibling) if (!/Mark$/.test(c.name)) kids.push(c)
    if (kids.length !== 1 || kids[0].from !== from || kids[0].to !== to) return chain
    node = kids[0]; chain.push(node)
    const marks = marksOf(node)
    if (marks.length < 2 || node.name === "InlineCode" || node.name === "InlineMath") return chain
    from = marks[0].to; to = marks[marks.length - 1].from
  }
}

/** Whether a cell's whole content carries this format (one span over the whole cell). `*x*` is italic, `**x**` bold, `***x***` both. */
export function cellHas(md: string, key: CellFormatKey): boolean {
  const c = cellDoc(md)
  return !!c?.cell && wholeChain(c.cell).some(n => n.name === INLINE_SPECS[key].node)
}

/** Turns a whole-cell format on (spans of the same format inside merge) or off; text that cannot carry it is returned unchanged. */
export function cellWrap(md: string, key: CellFormatKey, on: boolean): string {
  const c = cellDoc(md)
  if (!c?.cell) return md
  const node = wholeChain(c.cell).find(n => n.name === INLINE_SPECS[key].node)
  if (on) {
    if (node) return md
    const r = toggleInline(parseMarkdown(c.doc), c.doc, CELL_AT, CELL_AT + md.length, key)
    return r ? cellText(c.doc, r.changes) : md
  }
  return node ? cellText(c.doc, unwrapNodes(c.doc, [node])) : md
}

/** 清除格式 for a whole cell: every inline format and link removed, text kept as the reader sees it. */
export function cellClear(md: string): string {
  const c = cellDoc(md)
  if (!c?.cell) return md
  const r = clearInline(parseMarkdown(c.doc), c.doc, CELL_AT, CELL_AT + md.length)
  return r ? cellText(c.doc, r.changes) : md
}

/* ---------- display HTML ---------- */

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
/** Only these protocols become links (docs/630 §4.7 HTML safety); anything else is shown as text. */
export const safeHref = (href: string) => /^(https?:|shakeink:)/i.test(href.trim())

const FORMAT_TAG: Record<string, string> = { StrongEmphasis: "strong", Emphasis: "em", Strikethrough: "del", Highlight: "mark", Underline: "u" }

function marksOf(node: SyntaxNode) {
  const marks: SyntaxNode[] = []
  for (let c = node.firstChild; c; c = c.nextSibling) if (/Mark$/.test(c.name)) marks.push(c)
  return marks
}

/** HTML for doc[from, to) inside `node`: text escaped, child nodes rendered. */
function inlineHtml(doc: string, node: SyntaxNode, from: number, to: number): string {
  let out = "", at = from
  for (let c = node.firstChild; c; c = c.nextSibling) {
    if (c.to <= from || c.from >= to) continue
    out += esc(doc.slice(at, c.from)) + nodeHtml(doc, c); at = c.to
  }
  return out + esc(doc.slice(at, to))
}

function nodeHtml(doc: string, n: SyntaxNode): string {
  const src = doc.slice(n.from, n.to), marks = marksOf(n)
  const body = () => doc.slice(marks[0].to, marks[marks.length - 1].from)
  switch (n.name) {
    case "Escape": return esc(src.slice(1))
    case "Entity": return src
    case "HTMLBreak": return "<br>"
    case "InlineCode": {
      if (marks.length < 2) return esc(src)
      let code = body().replace(/\\\|/g, "|") // inside a table `\|` is a pipe, also in code (GFM)
      if (code.length > 2 && code.startsWith(" ") && code.endsWith(" ") && code.trim()) code = code.slice(1, -1)
      return `<code>${esc(code)}</code>`
    }
    case "InlineMath": return marks.length < 2 ? esc(src) : `<span class="math">${esc(body())}</span>`
    case "Link": {
      const url = n.getChild("URL"), close = n.getChildren("LinkMark").find(m => doc.slice(m.from, m.to) === "]")
      if (!url || !close) return inlineHtml(doc, n, n.from, n.to)
      const raw = doc.slice(url.from, url.to), href = raw.startsWith("<") && raw.endsWith(">") ? raw.slice(1, -1) : raw
      const text = inlineHtml(doc, n, n.from + 1, close.from)
      return safeHref(href) ? `<a href="${esc(href)}">${text}</a>` : text
    }
    case "Autolink": {
      const url = n.getChild("URL"), href = url ? doc.slice(url.from, url.to) : ""
      return url && safeHref(href) ? `<a href="${esc(href)}">${esc(href)}</a>` : esc(src)
    }
  }
  const tag = Object.hasOwn(FORMAT_TAG, n.name) && FORMAT_TAG[n.name]
  if (tag && marks.length >= 2) {
    // Only fixed tags enter the DOM or clipboard. The source keeps its spelling.
    return `<${tag}>${inlineHtml(doc, n, marks[0].to, marks[marks.length - 1].from)}</${tag}>`
  }
  return n.firstChild ? inlineHtml(doc, n, n.from, n.to) : esc(src)
}

/** Cell Markdown → display HTML, from the same parse as the editor (code spans are literal; text is escaped; unsafe links become text). */
export function cellHtml(md: string): string {
  const c = cellDoc(md)
  if (!c) return esc(md.replace(/\r?\n/g, " "))
  return c.cell ? inlineHtml(c.doc, c.cell, c.cell.from, c.cell.to) : ""
}

/** The table as an HTML `<table>` for the clipboard. */
export function tableHtml(t: TableModel): string {
  const cell = (tag: string, md: string, a: Align) => `<${tag}${a ? ` style="text-align:${a}"` : ""}>${cellHtml(md)}</${tag}>`
  return `<table><thead><tr>${t.header.map((md, i) => cell("th", md, t.align[i])).join("")}</tr></thead><tbody>${t.rows.map(r => `<tr>${r.map((md, i) => cell("td", md, t.align[i])).join("")}</tr>`).join("")}</tbody></table>`
}

/* ---------- cell source map (code review 8+3 M1): rendered text ↔ cell source ---------- */

export type RunKind = "text" | "code" | "math"
/**
 * One DOM text node of the rendered cell (`cellHtml` writes one per run: element edges split runs, escapes and entities
 * do not). `starts[k]` / `ends[k]` are the cell-source offsets [start, end) of rendered character k (an escape or an
 * entity is one piece: its characters share the whole source range).
 */
export interface CellRun { text: string; starts: number[]; ends: number[]; kind: RunKind; span?: number }
/** A rendered format, code, math or link: source [from, to), its content [cf, ct) (marks and the link address outside). */
export interface CellSpan { from: number; to: number; cf: number; ct: number; code?: boolean }
export interface CellMap { md: string; runs: CellRun[]; spans: CellSpan[]; breaks: [number, number][] }

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " }
/** Entity → text (the widget passes the DOM's own decoder; this covers numeric and the common named entities). */
export function decodeEntity(src: string): string {
  const num = /^&#(x[\da-f]+|\d+);$/i.exec(src)
  if (num) { const n = /^x/i.test(num[1]) ? parseInt(num[1].slice(1), 16) : +num[1]; try { return String.fromCodePoint(n) } catch { return src } }
  const name = /^&(\w+);$/.exec(src)?.[1]
  return name && Object.hasOwn(NAMED, name) ? NAMED[name] : src
}

/** The source map of a cell, from the same parse (and the same choices) as `cellHtml`. */
export function cellMap(md: string, decode: (entity: string) => string = decodeEntity): CellMap {
  const runs: CellRun[] = [], spans: CellSpan[] = [], breaks: [number, number][] = []
  let cur: CellRun | null = null, base = CELL_AT
  const flush = () => { if (cur?.text) runs.push(cur); cur = null }
  /** Rendered `text` from doc[from, to): one character per source character, or one piece. */
  const put = (text: string, from: number, to: number, kind: RunKind = "text", span?: number) => {
    if (!text) return
    cur ??= { text: "", starts: [], ends: [], kind, span }
    const each = text.length === to - from
    for (let i = 0; i < text.length; i++) { cur.starts.push((each ? from + i : from) - base); cur.ends.push((each ? from + i + 1 : to) - base) }
    cur.text += text
  }
  const c = cellDoc(md)
  if (!c) {
    base = 0
    for (let i = 0; i < md.length; i++) { const crlf = md[i] === "\r" && md[i + 1] === "\n"; put(/[\r\n]/.test(md[i]) ? " " : md[i], i, i + (crlf ? 2 : 1)); if (crlf) i++ }
    flush(); return { md, runs, spans, breaks }
  }
  const doc = c.doc
  const span = (s: CellSpan) => { spans.push({ from: s.from - base, to: s.to - base, cf: s.cf - base, ct: s.ct - base, code: s.code }); return spans.length - 1 }
  const inline = (node: SyntaxNode, from: number, to: number) => {
    let at = from
    for (let ch = node.firstChild; ch; ch = ch.nextSibling) {
      if (ch.to <= from || ch.from >= to) continue
      put(doc.slice(at, ch.from), at, ch.from); visit(ch); at = ch.to
    }
    put(doc.slice(at, to), at, to)
  }
  const visit = (n: SyntaxNode) => {
    const src = doc.slice(n.from, n.to), marks = marksOf(n)
    switch (n.name) {
      case "Escape": put(src.slice(1), n.from, n.to); return
      case "Entity": put(decode(src), n.from, n.to); return
      // <br> separates DOM text nodes but contributes no text to Range.toString().
      case "HTMLBreak": flush(); breaks.push([n.from - base, n.to - base]); return
      case "InlineCode": {
        if (marks.length < 2) { put(src, n.from, n.to); return }
        let a = marks[0].to, b = marks[marks.length - 1].from
        const code = doc.slice(a, b).replace(/\\\|/g, "|")
        if (code.length > 2 && code.startsWith(" ") && code.endsWith(" ") && code.trim()) { a++; b-- }
        flush()
        const s = span({ from: n.from, to: n.to, cf: a, ct: b, code: true })
        for (let i = a; i < b; i++) { if (doc[i] === "\\" && doc[i + 1] === "|") { put("|", i, i + 2, "code", s); i++ } else put(doc[i], i, i + 1, "code", s) }
        flush(); return
      }
      case "InlineMath": {
        if (marks.length < 2) { put(src, n.from, n.to); return }
        const a = marks[0].to, b = marks[marks.length - 1].from
        flush(); const s = span({ from: n.from, to: n.to, cf: a, ct: b }); put(doc.slice(a, b), a, b, "math", s); flush(); return
      }
      case "Link": {
        const url = n.getChild("URL"), close = n.getChildren("LinkMark").find(m => doc.slice(m.from, m.to) === "]")
        if (!url || !close) { inline(n, n.from, n.to); return }
        const raw = doc.slice(url.from, url.to), href = raw.startsWith("<") && raw.endsWith(">") ? raw.slice(1, -1) : raw
        span({ from: n.from, to: n.to, cf: n.from + 1, ct: close.from })
        // An unsafe link renders as text (no element), so its text joins the surrounding run.
        if (safeHref(href)) { flush(); inline(n, n.from + 1, close.from); flush() } else inline(n, n.from + 1, close.from)
        return
      }
      case "Autolink": {
        const url = n.getChild("URL"), href = url ? doc.slice(url.from, url.to) : ""
        if (!url || !safeHref(href)) { put(src, n.from, n.to); return }
        flush(); span({ from: n.from, to: n.to, cf: url.from, ct: url.to }); put(href, url.from, url.to); flush(); return
      }
    }
    if (Object.hasOwn(FORMAT_TAG, n.name) && marks.length >= 2) {
      const a = marks[0].to, b = marks[marks.length - 1].from
      flush(); span({ from: n.from, to: n.to, cf: a, ct: b }); inline(n, a, b); flush(); return
    }
    if (n.firstChild) inline(n, n.from, n.to); else put(src, n.from, n.to)
  }
  if (c.cell) inline(c.cell, c.cell.from, c.cell.to)
  flush()
  return { md, runs, spans, breaks }
}

/** Cell-source offset of a DOM boundary at character `index` of run `run` (a selection start or end). */
export function runOffset(map: CellMap, run: number, index: number, side: "start" | "end"): number {
  const r = map.runs[run]
  if (!r) return side === "start" ? 0 : map.md.length
  const k = Math.max(0, Math.min(index, r.text.length))
  if (side === "start") return k < r.text.length ? r.starts[k] : r.ends[k - 1]
  return k > 0 ? r.ends[k - 1] : r.starts[0]
}

/** Where a text node the browser added next to run `run` goes: just inside the run's element, or outside every span
 * that ends (after) or starts (before) right there. */
export function runEdge(map: CellMap, run: number, side: "before" | "after", outside: boolean): number {
  const r = map.runs[run]
  if (!r) return map.md.length
  let at = side === "after" ? r.ends[r.ends.length - 1] : r.starts[0]
  if (!outside) return at
  for (let grown = true; grown;) {
    grown = false
    for (const s of map.spans) {
      if (side === "after" && s.ct === at && s.to > at) { at = s.to; grown = true }
      if (side === "before" && s.cf === at && s.from < at) { at = s.from; grown = true }
    }
  }
  return at
}

const textDiff = (a: string, b: string) => {
  let x = 0
  const max = Math.min(a.length, b.length)
  while (x < max && a[x] === b[x]) x++
  let y = 0
  while (y < max - x && a[a.length - 1 - y] === b[b.length - 1 - y]) y++
  return { from: x, to: a.length - y, insert: b.slice(x, b.length - y) }
}
const escapeText = (s: string) => s.replace(/[\\`*_~=$<[\]&|]/g, "\\$&")
/** A code span holding `content` (rendered text): fence longer than any backtick run, pipes written `\|`. */
function fenceCode(content: string) {
  const tick = "`".repeat(Math.max(0, ...[...content.matchAll(/`+/g)].map(m => m[0].length)) + 1)
  const pad = /^`|`$/.test(content) || (/^ .* $/.test(content) && !!content.trim()) ? " " : ""
  return tick + pad + content.replace(/\|/g, "\\|") + pad + tick
}
interface Change { from: number; to: number; insert: string; raw: string; esc: string }
function applyAll(md: string, changes: Change[], pick: "raw" | "esc") {
  let out = md
  for (const c of [...changes].sort((a, b) => b.from - a.from || b.to - a.to)) out = out.slice(0, c.from) + c[pick] + out.slice(c.to)
  return out
}
/** `p` after `changes` (ascending, non-overlapping); assoc -1 stays before text inserted at p, 1 goes after it. */
function mapThrough(changes: Change[], p: number, assoc: -1 | 1, pick: "raw" | "esc") {
  let delta = 0
  for (const c of changes) {
    const len = c[pick].length
    if (c.to < p || (c.to === p && c.from < p)) { delta += len - (c.to - c.from); continue }
    if (c.from > p || (c.from === p && c.to === p && assoc < 0)) break
    return c.from + delta + (assoc < 0 ? 0 : len)
  }
  return p + delta
}

export interface CellAdded { at: number; text: string; kind: RunKind }
/**
 * The cell source after typing: `now[i]` is the current text of run i ("" when its node is gone), `added` are text
 * nodes the browser created (placed with `runEdge`). Only the changed characters are replaced in the source; a span
 * whose content is gone is removed with its marks; typed Markdown characters are escaped when they would otherwise
 * change the rendering (pipes always); a backtick typed into code re-fences the code span.
 */
export function cellTyped(map: CellMap, now: string[], added: CellAdded[] = [], removedBreaks: number[] = []): string {
  const nb = (s: string) => s.replace(/ /g, " ")
  const changes: Change[] = []
  const push = (from: number, to: number, text: string, kind: RunKind) => {
    const pipes = text.replace(/\|/g, "\\|")
    changes.push({ from, to, insert: text, raw: pipes, esc: kind === "text" ? escapeText(text) : pipes })
  }
  map.runs.forEach((run, i) => {
    const before = nb(run.text), after = nb(now[i] ?? "")
    if (before === after) return
    if (run.kind === "code" && after.includes("`") && run.span !== undefined) {
      const s = map.spans[run.span], code = fenceCode(after)
      changes.push({ from: s.from, to: s.to, insert: after, raw: code, esc: code }); return
    }
    const d = textDiff(before, after)
    const from = d.from < d.to ? run.starts[d.from] : d.from > 0 ? run.ends[d.from - 1] : run.starts[0]
    push(from, d.from < d.to ? run.ends[d.to - 1] : from, d.insert, run.kind)
  })
  for (const a of added) if (a.text) push(a.at, a.at, nb(a.text), a.kind)
  for (const i of removedBreaks) {
    const [from, to] = map.breaks[i]
    push(from, to, "", "text")
  }
  if (!changes.length) return map.md
  changes.sort((a, b) => a.from - b.from || a.to - b.to)
  const variant = (pick: "raw" | "esc") => {
    let out = applyAll(map.md, changes, pick)
    // Spans whose content is now empty go with their marks (inner first, so an emptied outer span goes too).
    const removed: [number, number][] = []
    const covered = (a: number, b: number) => { let at = a; for (const [x, y] of [...removed].sort((p, q) => p[0] - q[0])) if (x <= at && y > at) at = y; return at >= b }
    for (const s of [...map.spans].filter(s => s.ct > s.cf).sort((a, b) => (a.to - a.from) - (b.to - b.from))) {
      const cf = mapThrough(changes, s.cf, -1, pick), ct = mapThrough(changes, s.ct, 1, pick)
      if (cf === ct || covered(cf, ct)) removed.push([mapThrough(changes, s.from, 1, pick), mapThrough(changes, s.to, -1, pick)])
    }
    const outer = removed.filter(([x, y]) => !removed.some(([p, q]) => (p < x && q >= y) || (p <= x && q > y)))
    for (const [x, y] of outer.sort((a, b) => b[0] - a[0])) out = out.slice(0, x) + out.slice(y)
    return out
  }
  const raw = variant("raw"), esc = variant("esc")
  return raw === esc || cellHtml(raw) === cellHtml(esc) ? raw : esc
}

/** Cell source of [s, e) (cell-source offsets): a fragment inside formats, code or a link gets their marks around it. */
export function cellSlice(map: CellMap, s: number, e: number): string {
  const { md, spans } = map
  if (e <= s) return ""
  // A boundary inside a closing (opening) mark moves past it.
  for (let moved = true; moved;) {
    moved = false
    for (const p of spans) {
      if (s >= p.ct && s < p.to && s !== p.to) { s = p.to; moved = true }
      if (e <= p.cf && e > p.from) { e = p.from; moved = true }
    }
  }
  if (e <= s) return ""
  const open = spans.filter(p => p.cf <= s && s < p.ct && p.from < s).sort((a, b) => a.from - b.from)
  const close = spans.filter(p => p.cf < e && e <= p.ct && p.to > e).sort((a, b) => b.to - a.to)
  return open.map(p => md.slice(p.from, p.cf)).join("") + md.slice(s, e) + close.reverse().map(p => md.slice(p.ct, p.to)).join("")
}

/* ---------- docs/630 WYS-12 (v13): formats on text selected inside a cell (cell-source offsets) ---------- */

export type CellTextOp = InlineKey | "clear" | "unlink" | { link: string }
/** Pressed states of the cell text card for cell-source [from, to), and the address of the link holding it. */
export function cellFormatState(md: string, from: number, to: number): Record<InlineKey | "link", boolean> & { href: string | null } {
  const c = cellDoc(md)
  const none = { bold: false, italic: false, underline: false, strike: false, code: false, highlight: false, math: false, link: false, href: null }
  if (!c?.cell) return none
  const tree = parseMarkdown(c.doc), a = from + CELL_AT, b = to + CELL_AT, s = formatState(tree, c.doc, a, b)
  return { bold: s.bold, italic: s.italic, underline: s.underline, strike: s.strike, code: s.code, highlight: s.highlight, math: s.math, link: s.link, href: linkHref(tree, c.doc, a, b) }
}
/** A format change on cell-source [from, to): the new cell Markdown and the selection in it; null when nothing changes. */
export function cellFormat(md: string, from: number, to: number, op: CellTextOp): { md: string; from: number; to: number } | null {
  const c = cellDoc(md)
  if (!c?.cell || to <= from) return null
  const tree = parseMarkdown(c.doc), a = from + CELL_AT, b = to + CELL_AT
  const r = op === "clear" ? clearInline(tree, c.doc, a, b) : op === "unlink" ? removeLink(tree, c.doc, a, b)
    : typeof op === "object" ? setLink(tree, c.doc, a, b, op.link) : toggleInline(tree, c.doc, a, b, op)
  if (!r) return null
  const next = cellText(c.doc, r.changes)
  // Formats only ever add or drop marks: the cell must stay one cell (no pipe, no line break).
  if (!cellDoc(next)) return null
  return { md: next, from: r.selection.from - CELL_AT, to: r.selection.to - CELL_AT }
}

/** Rendered-text index of cell-source offset `offset`: the number of rendered characters whose source ends at or
 * before it (marks between characters fall to the boundary they touch; an escape or entity counts once). */
export function renderedIndex(map: CellMap, offset: number): number {
  let n = 0
  for (const run of map.runs) for (const end of run.ends) if (end <= offset) n++
  return n
}
