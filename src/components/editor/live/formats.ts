/**
 * docs/630 §4.2 / §4.6: format tools as pure functions over Markdown text (LF line breaks) and its lezer tree.
 * Shared by the live preview (CodeMirror transactions) and the code view (Monaco edits, via `formatSource`).
 * Results are change lists in input offsets plus the selection in result offsets; nothing here touches the DOM.
 */
import type { SyntaxNode, Tree } from "@lezer/common"
import { INLINE_NODES, parseMarkdown } from "./markdown-syntax"
import { detectEol, toLf, toSource, fromSource } from "./eol"

export type InlineKey = "bold" | "italic" | "underline" | "strike" | "code" | "highlight" | "math"
export type BlockKey = "quote" | "bullet" | "ordered" | "task"
export interface TextChange { from: number; to: number; insert: string }
export interface FormatResult { changes: TextChange[]; selection: { from: number; to: number } }
export type FormatState = Record<InlineKey | "link" | BlockKey, boolean> & { headingLevel: number | null }

/** `tag`: HTML fallback used when the Markdown delimiters would not render (CommonMark flanking rules). */
export const INLINE_SPECS: Record<InlineKey, { node: string; mark: string; open: string; close: string; tag?: string }> = {
  bold: { node: "StrongEmphasis", mark: "EmphasisMark", open: "**", close: "**", tag: "strong" },
  italic: { node: "Emphasis", mark: "EmphasisMark", open: "*", close: "*", tag: "em" },
  underline: { node: "Underline", mark: "UnderlineMark", open: "<u>", close: "</u>" },
  strike: { node: "Strikethrough", mark: "StrikethroughMark", open: "~~", close: "~~", tag: "del" },
  code: { node: "InlineCode", mark: "CodeMark", open: "`", close: "`" },
  highlight: { node: "Highlight", mark: "HighlightMark", open: "==", close: "==", tag: "mark" },
  math: { node: "InlineMath", mark: "InlineMathMark", open: "$", close: "$" },
}
const MARK_OF: Record<string, string> = Object.fromEntries(Object.values(INLINE_SPECS).map(s => [s.node, s.mark]))

/* ---------- change helpers ---------- */

const sortChanges = (changes: TextChange[]) => [...changes].sort((a, b) => a.from - b.from || (a.to - a.from) - (b.to - b.from))

export function applyChanges(text: string, changes: TextChange[]): string {
  let out = "", at = 0
  for (const c of sortChanges(changes)) { out += text.slice(at, c.from) + c.insert; at = c.to }
  return out + text.slice(at)
}

/** Maps a position through the changes; assoc > 0 places it after text inserted exactly at it. */
export function mapPos(changes: TextChange[], pos: number, assoc: 1 | -1): number {
  let off = 0
  for (const c of sortChanges(changes)) {
    if (c.from === c.to) {
      if (c.from < pos || (c.from === pos && assoc > 0)) off += c.insert.length
      else if (c.from > pos) break
      continue
    }
    if (c.to <= pos) { off += c.insert.length - (c.to - c.from); continue }
    if (c.from >= pos) break
    return c.from + off + (assoc > 0 ? c.insert.length : 0)
  }
  return pos + off
}

const result = (changes: TextChange[], from: number, to: number): FormatResult =>
  ({ changes: sortChanges(changes), selection: { from: mapPos(changes, from, 1), to: Math.max(mapPos(changes, from, 1), mapPos(changes, to, -1)) } })

function dedupe(changes: TextChange[]) {
  const seen = new Set<string>()
  return changes.filter(c => { const k = `${c.from}:${c.to}`; if (seen.has(k)) return false; seen.add(k); return true })
}

/* ---------- inline ---------- */

/** A `[text](url)` link (lezer parses any `[text]` as Link; only links with a destination count). */
const isRealLink = (node: SyntaxNode) => node.name === "Link" && !!node.getChild("URL")

/** The node of this type holding the selection, or exactly covered by it (whitespace allowed around it). */
function formatNode(tree: Tree, text: string, from: number, to: number, name: string): SyntaxNode | null {
  let hit: SyntaxNode | null = null
  tree.iterate({
    from: Math.max(0, from - 1), to: Math.min(text.length, to + 1),
    enter: n => {
      if (hit || n.name !== name) return
      if (name === "Link" && !isRealLink(n.node)) return
      const covers = n.from <= from && n.to >= to
      const inside = n.from >= from && n.to <= to && !text.slice(from, n.from).trim() && !text.slice(n.to, to).trim()
      if (covers || inside) hit = n.node
    },
  })
  return hit
}

/** Delete ranges that remove a node's own markup and keep its text (raw: no escaping, used when re-wrapping). */
function unwrap(text: string, node: SyntaxNode): TextChange[] {
  if (node.name === "Link") {
    const close = node.getChildren("LinkMark").find(m => text.slice(m.from, m.to) === "]")
    return close ? [{ from: node.from, to: node.from + 1, insert: "" }, { from: close.from, to: node.to, insert: "" }] : []
  }
  const mark = MARK_OF[node.name], own: TextChange[] = []
  for (let c = node.firstChild; c; c = c.nextSibling) if (c.name === mark) own.push({ from: c.from, to: c.to, insert: "" })
  return own
}

/** Characters that would become markup once a code span / inline math loses its delimiters. */
const LITERAL_SPECIAL = /[\\`*_~=$<[&]/
/** First characters that can start a block (heading, quote, list, break, fence, HTML, table, link definition). */
const BLOCK_START = /[#>\-+*=_~`<|[]/
/** Text before `pos` on its line is only indentation, quote markers and list markers (so `pos` starts block content). */
function atBlockStart(text: string, pos: number) {
  return /^(?:[ \t]*(?:>|[-+*][ \t]|\d{1,9}[.)][ \t]))*[ \t]*$/.test(text.slice(text.lastIndexOf("\n", pos - 1) + 1, pos))
}
const inTableCell = (node: SyntaxNode) => { for (let p = node.parent; p; p = p.parent) if (p.name === "TableCell") return true; return false }

/**
 * Removes the markup of `nodes` and keeps their text as the author sees it: the content of a code span or inline
 * math is escaped where it would otherwise turn into formats (`**x**` in code stays literal), and content that would
 * start a block at the line start (`# x`, `- a`, `1. a`) gets its first character escaped.
 */
export function unwrapNodes(text: string, nodes: SyntaxNode[]): TextChange[] {
  const deletions = dedupe(nodes.flatMap(n => unwrap(text, n)))
  const escapes = new Set<number>()
  for (const n of nodes) {
    if (n.name !== "InlineCode" && n.name !== "InlineMath") continue
    const marks = n.getChildren(MARK_OF[n.name])
    if (marks.length < 2) continue
    let from = marks[0].to, to = marks[marks.length - 1].from
    const body = text.slice(from, to)
    if (n.name === "InlineCode" && body.length > 2 && body.startsWith(" ") && body.endsWith(" ") && body.trim()) {
      deletions.push({ from, to: from + 1, insert: "" }, { from: to - 1, to, insert: "" }); from++; to--
    }
    const cell = inTableCell(n)
    for (let i = from; i < to; i++) {
      if (cell && text[i] === "\\" && text[i + 1] === "|") { i++; continue } // `\|` belongs to the table row
      if (LITERAL_SPECIAL.test(text[i])) escapes.add(i)
    }
  }
  const deleted = (pos: number) => deletions.some(d => d.from <= pos && pos < d.to)
  /* A character that comes to a line start is escaped only when the line would really become another block
     (`# x`, `- a`, `1. a`, a fence…): the block structure at that spot is compared before and after (code review
     phase 7 re-review N1 — `***粗体***` losing its italic starts with the bold's own `**`, which stays a format). */
  let after: { text: string; tree: Tree; changes: TextChange[] } | null = null
  for (const n of nodes) {
    if (!atBlockStart(text, n.from)) continue
    let i = n.from
    while (i < text.length && deleted(i)) i++
    const lead = /^\d{1,9}[.)]/.exec(text.slice(i, i + 11))
    if (!lead && !(i < text.length && BLOCK_START.test(text[i]))) continue
    if (!after) { const changes = [...deletions, ...[...escapes].map(k => ({ from: k, to: k, insert: "\\" }))]; const t = applyChanges(text, changes); after = { text: t, tree: parseMarkdown(t), changes } }
    if (blockChain(parseMarkdown(text), i) === blockChain(after.tree, mapPos(after.changes, i, 1))) continue
    escapes.add(lead ? i + lead[0].length - 1 : i)
  }
  return [...deletions, ...[...escapes].map(i => ({ from: i, to: i, insert: "\\" }))]
}

const BLOCK_NODES = /^(Document|Paragraph|ATXHeading[1-6]|SetextHeading[12]|BulletList|OrderedList|ListItem|Blockquote|FencedCode|CodeBlock|HorizontalRule|HTMLBlock|Table|TableRow|TableHeader|TableCell|LinkReference)$/
/** The block nodes holding `pos` (innermost first), as one string to compare. */
function blockChain(tree: Tree, pos: number) {
  const names: string[] = []
  for (let n: SyntaxNode | null = tree.resolveInner(pos, 1); n; n = n.parent) if (BLOCK_NODES.test(n.name)) names.push(n.name)
  return names.join(">")
}

/** Leaf blocks whose content is inline Markdown: the only places an inline format can go. */
const INLINE_BLOCK = /^(Paragraph|ATXHeading[1-6]|SetextHeading[12]|TableCell)$/
/** Inline nodes whose inside is not parsed for formats: a format may go around them, never into them. */
const ATOMIC = new Set(["InlineCode", "InlineMath", "Autolink", "Image", "URL", "HTMLTag", "HTMLBreak", "Escape", "Entity"])

interface Span { from: number; to: number; block: SyntaxNode }

function walk(node: SyntaxNode, fn: (n: SyntaxNode) => boolean | void) {
  for (let c = node.firstChild; c; c = c.nextSibling) if (fn(c) !== false) walk(c, fn)
}

/** Inline content of a leaf block (heading marks excluded). */
function blockContent(node: SyntaxNode): [number, number] {
  let from = node.from, to = node.to
  const marks = node.getChildren("HeaderMark")
  if (node.name.startsWith("ATXHeading")) {
    if (marks[0]?.from === node.from) from = marks[0].to
    const last = marks[marks.length - 1]
    if (last && last.to === node.to && last.from > from) to = last.from
  } else if (node.name.startsWith("SetextHeading") && marks.length) to = marks[marks.length - 1].from
  return [from, to]
}

/**
 * The selected part of each inline block the selection touches, without surrounding whitespace or quote markers of
 * continuation lines. Blocks are formatted separately: one span across a blank line (or a heading and the next
 * paragraph) would not parse as a format.
 */
function inlineSpans(tree: Tree, text: string, from: number, to: number): Span[] {
  const spans: Span[] = []
  tree.iterate({ from, to, enter: n => {
    if (!INLINE_BLOCK.test(n.name)) return
    const [cf, ct] = blockContent(n.node), dead: [number, number][] = []
    walk(n.node, c => { if (c.name === "QuoteMark") dead.push([c.from, c.to]); return !/Mark$/.test(c.name) })
    const skip = (i: number) => /\s/.test(text[i]) || dead.some(([a, b]) => i >= a && i < b)
    let a = Math.max(from, cf), b = Math.min(to, ct)
    while (a < b && skip(a)) a++
    while (b > a && skip(b - 1)) b--
    if (a < b) spans.push({ from: a, to: b, block: n.node })
    return false
  } })
  return spans
}

/** Where a node's own content lies (between its first two marks), or null when nothing may be nested inside it. */
function contentOf(node: SyntaxNode): [number, number] | null {
  if (ATOMIC.has(node.name)) return null
  const marks: SyntaxNode[] = []
  for (let c = node.firstChild; c; c = c.nextSibling) if (/Mark$/.test(c.name)) marks.push(c)
  return marks.length >= 2 ? [marks[0].to, marks[1].from] : null
}

/**
 * Widens a span so its markers do not cut another inline node in two (`前*斜体*后` with 「前*斜」 selected wraps the
 * whole `*斜体*`) and so it covers every same-format node it overlaps (they merge). A span inside another node's
 * content (bold inside `==…==`) stays nested.
 */
function settle(s: Span, own: string): [number, number] {
  let a = s.from, b = s.to
  for (let moved = true; moved;) {
    moved = false
    walk(s.block, n => {
      if (/Mark$/.test(n.name) || n.to <= a || n.from >= b) return false
      if (n.name === own) {
        if (n.from < a || n.to > b) { a = Math.min(a, n.from); b = Math.max(b, n.to); moved = true }
        return
      }
      const inA = n.from < a && a < n.to, inB = n.from < b && b < n.to
      if (!inA && !inB) return
      const c = contentOf(n)
      if (c && c[0] <= a && b <= c[1]) return
      if (inA) a = n.from
      if (inB) b = n.to
      moved = true
      return false
    })
  }
  return [a, b]
}

/** Backtick fence for a code span around `content`: longer than any backtick run inside, padded when it touches one. */
function codeFence(content: string): [string, string] {
  const fence = "`".repeat(Math.max(0, ...(content.match(/`+/g) ?? []).map(r => r.length)) + 1)
  const pad = content.startsWith("`") || content.endsWith("`") ? " " : ""
  return [fence + pad, pad + fence]
}

/** The node named `name` holding (or exactly covered by) the selection; for several blocks, every block's part must be. */
function inlineActive(tree: Tree, text: string, from: number, to: number, name: string): boolean {
  if (from === to) return !!formatNode(tree, text, from, to, name)
  const spans = inlineSpans(tree, text, from, to)
  if (!spans.length) return !!formatNode(tree, text, from, to, name)
  return spans.every(s => formatNode(tree, text, s.from, s.to, name))
}

/**
 * Toggles an inline format. An empty selection writes the empty pair with the cursor inside it (or turns off the span
 * holding the cursor). A selection over several blocks formats each block's part; null when nothing in the selection
 * can carry the format (only code blocks or blank text, or math across a line break).
 */
export function toggleInline(tree: Tree, text: string, from: number, to: number, key: InlineKey): FormatResult | null {
  const spec = INLINE_SPECS[key]
  if (from === to) {
    let holder: SyntaxNode | null = null
    tree.iterate({ from, to, enter: n => { if (!holder && n.name === spec.node && n.from < from && from < n.to) holder = n.node } })
    if (holder) return result(unwrapNodes(text, [holder]), from, to)
    const at = from + spec.open.length
    return { changes: [{ from, to, insert: spec.open + spec.close }], selection: { from: at, to: at } }
  }
  const spans = inlineSpans(tree, text, from, to)
  if (!spans.length) return null
  const active = spans.map(s => formatNode(tree, text, s.from, s.to, spec.node))
  if (active.every(Boolean)) return result(unwrapNodes(text, [...new Set(active as SyntaxNode[])]), from, to)
  // Same-format spans overlapping a block's part merge into one span: drop their markup and wrap the union.
  const inner: TextChange[] = []
  const wraps: { a: number; b: number; open: string; close: string }[] = []
  spans.forEach((s, i) => {
    if (active[i]) return
    const [a, b] = settle(s, spec.node), own: TextChange[] = []
    walk(s.block, n => { if (n.name === spec.node && n.from >= a && n.to <= b) own.push(...unwrap(text, n)) })
    const [open, close] = key === "code" ? codeFence(applyChanges(text.slice(a, b), own.map(c => ({ ...c, from: c.from - a, to: c.to - a })))) : [spec.open, spec.close]
    inner.push(...own); wraps.push({ a, b, open, close })
  })
  type Wrap = (typeof wraps)[number]
  /** Inline formats other than this one that the edit touches, with their content (they must survive it). */
  const lo = Math.min(from, ...wraps.map(w => w.a)), hi = Math.max(to, ...wraps.map(w => w.b))
  const others: { node: SyntaxNode; cf: number; ct: number; tag?: string }[] = []
  tree.iterate({ from: lo, to: hi, enter: n => {
    const other = Object.values(INLINE_SPECS).find(x => x.node === n.name && x.node !== spec.node)
    if (!other || n.to <= lo || n.from >= hi) return
    const marks = n.node.getChildren(other.mark)
    if (marks.length >= 2) others.push({ node: n.node, cf: marks[0].to, ct: marks[marks.length - 1].from, tag: other.tag })
  } })
  /** Changes of a candidate: the wraps (Markdown or HTML-tag markers), optionally the other formats rewritten as tags. */
  const build = (ws: Wrap[], tagged: boolean, convert: boolean) => {
    const marks = (w: Wrap) => tagged && spec.tag ? [`<${spec.tag}>`, `</${spec.tag}>`] : [w.open, w.close]
    const conv: TextChange[] = []
    if (convert) for (const o of others) {
      if (!o.tag) continue
      const m = o.node.getChildren(INLINE_SPECS[(Object.keys(INLINE_SPECS) as InlineKey[]).find(k => INLINE_SPECS[k].node === o.node.name)!].mark)
      const open = m[0], close = m[m.length - 1]
      if (text.slice(open.from, open.to).startsWith("<")) continue
      conv.push({ from: open.from, to: open.to, insert: `<${o.tag}>` }, { from: close.from, to: close.to, insert: `</${o.tag}>` })
    }
    return sortChanges([...dedupe(inner), ...conv, ...ws.flatMap(w => { const [o, c] = marks(w); return [{ from: w.a, to: w.a, insert: o }, { from: w.b, to: w.b, insert: c }] })])
  }
  /** The new format parses around exactly the wrapped text, and every other format still holds its content. */
  const sound = (ws: Wrap[], changes: TextChange[]) => {
    const t2 = applyChanges(text, changes), tree2 = parseMarkdown(t2), found = new Set<string>()
    tree2.iterate({ enter: n => { if (n.name === spec.node) found.add(`${n.from}:${n.to}`) } })
    if (ws.some(w => !found.has(`${mapPos(changes, w.a, -1)}:${mapPos(changes, w.b, 1)}`))) return false
    return others.every(o => { const a = mapPos(changes, o.cf, 1), b = Math.max(a, mapPos(changes, o.ct, -1)); return inlineActive(tree2, t2, a, b, o.node.name) })
  }
  /* Next to CJK text and punctuation, `**` / `~~` / `==` may not be left/right-flanking (前**==叠==**后 is not bold in
     CommonMark or marked), and a format nested in another one's content can stop the outer one from parsing
     (code review phase 7 must-fix 3). Candidates, first sound one wins: Markdown markers; the new format as an HTML
     tag; the markers around the enclosing format's markers instead of inside (甲==**乙**==丁), or inside a format the
     wrap covers whole (`**粗**` + code → **`粗`**); the enclosing formats
     rewritten as their HTML tags (前文<strong>`甲乙丙`</strong>后文). None sound: nothing changes (null), a format is
     never dropped silently. */
  const hug = (w: Wrap): Wrap => {
    const h = { ...w }
    for (let grown = true; grown;) {
      grown = false
      tree.iterate({ from: h.a, to: h.b, enter: n => {
        if (grown || n.name === spec.node) return
        const c = contentOf(n.node)
        if (c && c[0] === h.a && c[1] === h.b) { h.a = n.from; h.b = n.to; grown = true }
      } })
    }
    return h
  }
  /** The opposite of `hug`: a wrap covering a whole other format goes inside it (code around **粗** → **`粗`**). */
  const shrink = (w: Wrap): Wrap => {
    const h = { ...w }
    for (let moved = true; moved;) {
      moved = false
      const o = others.find(x => x.node.from === h.a && x.node.to === h.b)
      if (o && o.ct > o.cf) { h.a = o.cf; h.b = o.ct; moved = true }
    }
    return h
  }
  const hugged = wraps.map(hug), hugs = hugged.some((h, i) => h.a !== wraps[i].a || h.b !== wraps[i].b)
  const shrunk = wraps.map(shrink), shrinks = shrunk.some((h, i) => h.a !== wraps[i].a || h.b !== wraps[i].b)
  const convertible = others.some(o => o.tag)
  let chosen: { ws: Wrap[]; changes: TextChange[] } | null = null
  for (const [ws, tagged, convert] of [[wraps, false, false], [wraps, true, false], [hugged, false, false], [hugged, true, false], [shrunk, false, false], [shrunk, true, false],
    [wraps, false, true], [wraps, true, true], [hugged, false, true], [hugged, true, true], [shrunk, false, true], [shrunk, true, true]] as const) {
    if ((tagged && !spec.tag) || (ws === hugged && !hugs) || (ws === shrunk && !shrinks) || (convert && !convertible)) continue
    const changes = build([...ws], tagged, convert)
    if (sound([...ws], changes)) { chosen = { ws: [...ws], changes }; break }
  }
  if (!chosen) return null
  const { changes } = chosen
  wraps.splice(0, wraps.length, ...chosen.ws)
  // The selection covers what was formatted: from the first block's part to the last one's (widened spans included).
  const first = active[0] ? spans[0].from : wraps[0].a
  const last = active[spans.length - 1] ? spans[spans.length - 1].to : wraps[wraps.length - 1].b
  return { changes, selection: { from: mapPos(changes, first, 1), to: Math.max(mapPos(changes, first, 1), mapPos(changes, last, -1)) } }
}

/** 清除格式: removes every inline format and link overlapping the selection; null when there is none. */
export function clearInline(tree: Tree, text: string, from: number, to: number): FormatResult | null {
  const nodes: SyntaxNode[] = []
  tree.iterate({ from, to, enter: n => {
    if ((INLINE_NODES as readonly string[]).includes(n.name) && n.from < to && n.to > from && (n.name !== "Link" || isRealLink(n.node))) nodes.push(n.node)
  } })
  return nodes.length ? result(unwrapNodes(text, nodes), from, to) : null
}

/** The address of the link holding the selection (without the `<…>` of a destination that has spaces). */
export function linkHref(tree: Tree, text: string, from: number, to: number): string | null {
  const url = formatNode(tree, text, from, to, "Link")?.getChild("URL")
  if (!url) return null
  const raw = text.slice(url.from, url.to)
  return raw.startsWith("<") && raw.endsWith(">") ? raw.slice(1, -1) : raw
}

/** A link destination that stays one destination: `<…>` around spaces and brackets, percent-encoding where `<…>` can't hold it. */
function destination(href: string) {
  if (!/[\s()<>]/.test(href)) return href
  if (!/[<>\r\n]/.test(href)) return `<${href}>`
  return href.replace(/[\s()<>]/g, c => "%" + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0"))
}

/** Adds a link around the selection, or changes the address of the link holding it. */
export function setLink(tree: Tree, text: string, from: number, to: number, href: string): FormatResult {
  const url = formatNode(tree, text, from, to, "Link")?.getChild("URL")
  if (url) return result([{ from: url.from, to: url.to, insert: destination(href) }], from, to)
  return result([{ from, to: from, insert: "[" }, { from: to, to, insert: `](${destination(href)})` }], from, to)
}

export function removeLink(tree: Tree, text: string, from: number, to: number): FormatResult | null {
  const node = formatNode(tree, text, from, to, "Link")
  return node ? result(unwrapNodes(text, [node]), from, to) : null
}

/* ---------- blocks ---------- */

/** A list item prefix after its indentation (nested items keep their indentation). */
const LIST_PREFIX = /^([ \t]*)([-*+] \[[ xX]\] |[-*+] |\d+[.)] )?/
const BLOCK_TEST: Record<BlockKey, RegExp> = { quote: /^> /, bullet: /^[ \t]*[-*+] (?!\[[ xX]\] )/, ordered: /^[ \t]*\d+[.)] /, task: /^[ \t]*[-*+] \[[ xX]\] / }

/** Non-blank lines the selection touches (a selection ending at a line start does not include that line). */
function selectedLines(text: string, from: number, to: number) {
  const lines: { from: number; text: string }[] = []
  let start = text.lastIndexOf("\n", from - 1) + 1
  for (;;) {
    const nl = text.indexOf("\n", start), end = nl < 0 ? text.length : nl
    if (start > from && start === to && to > from) break
    const line = text.slice(start, end)
    if (line.trim()) lines.push({ from: start, text: line })
    if (nl < 0 || nl >= to) break
    start = nl + 1
  }
  return lines
}

function headingLevelOf(text: string, from: number, to: number): number | null {
  const levels = new Set(selectedLines(text, from, to).map(l => /^(#{1,6}) /.exec(l.text)?.[1].length ?? 0))
  return levels.size === 1 ? [...levels][0] : levels.size ? null : 0
}

const blockActive = (text: string, from: number, to: number, key: BlockKey) => {
  const lines = selectedLines(text, from, to)
  return lines.length > 0 && lines.every(l => BLOCK_TEST[key].test(l.text))
}

export function toggleBlock(text: string, from: number, to: number, key: BlockKey): FormatResult {
  const on = blockActive(text, from, to, key)
  const changes = selectedLines(text, from, to).map((l, i) => {
    const prefix = on ? "" : key === "quote" ? "> " : key === "bullet" ? "- " : key === "ordered" ? `${i + 1}. ` : "- [ ] "
    if (key === "quote") return { from: l.from, to: l.from + (/^> ?/.exec(l.text)?.[0].length ?? 0), insert: prefix }
    const m = LIST_PREFIX.exec(l.text)!, at = l.from + m[1].length
    return { from: at, to: at + (m[2]?.length ?? 0), insert: prefix }
  }).filter(c => c.to > c.from || c.insert)
  return result(changes, from, to)
}

/** 标题菜单: level 0 = 正文. */
export function setHeading(text: string, from: number, to: number, level: number): FormatResult {
  const changes = selectedLines(text, from, to).map(l => {
    const m = /^#{1,6} /.exec(l.text)
    return { from: l.from, to: l.from + (m ? m[0].length : 0), insert: level ? "#".repeat(level) + " " : "" }
  }).filter(c => c.to > c.from || c.insert)
  return result(changes, from, to)
}

export function formatState(tree: Tree, text: string, from: number, to: number): FormatState {
  const state = { headingLevel: headingLevelOf(text, from, to) } as FormatState
  for (const key of Object.keys(INLINE_SPECS) as InlineKey[]) state[key] = inlineActive(tree, text, from, to, INLINE_SPECS[key].node)
  state.link = !!formatNode(tree, text, from, to, "Link")
  for (const key of Object.keys(BLOCK_TEST) as BlockKey[]) state[key] = blockActive(text, from, to, key)
  return state
}

/* ---------- source with any line endings (Monaco) ---------- */

/**
 * Runs a format operation on a source string that may use CRLF: the operation sees LF text and its tree; the changes
 * are mapped back so untouched line endings stay as they were. Line breaks the operation inserts are written as CRLF
 * only in a pure CRLF source; LF and mixed sources get `\n` (docs/630 §4.2 混用按 `\n`).
 */
export function formatSource(source: string, from: number, to: number, op: (tree: Tree, text: string, from: number, to: number) => FormatResult | null) {
  const lf = toLf(source), r = op(parseMarkdown(lf), lf, fromSource(source, from), fromSource(source, to))
  if (!r) return null
  const eol = detectEol(source) === "crlf" ? "\r\n" : "\n"
  const changes = r.changes.map(c => ({ from: toSource(source, c.from), to: toSource(source, c.to), insert: c.insert.replace(/\n/g, eol) }))
  const text = applyChanges(source, changes)
  return { text, changes, selection: { from: toSource(text, r.selection.from), to: toSource(text, r.selection.to) } }
}
