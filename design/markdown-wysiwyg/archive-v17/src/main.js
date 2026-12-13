// docs/630 design prototype page logic. Sample texts, model names and AI outputs are review placeholders only.
import { EditorState, Compartment } from "@codemirror/state"
import { EditorView, keymap, lineNumbers, placeholder as cmPlaceholder, drawSelection } from "@codemirror/view"
import { defaultKeymap, history, historyKeymap, undo, insertNewline } from "@codemirror/commands"
import { markdown, markdownLanguage, insertNewlineContinueMarkup } from "@codemirror/lang-markdown"
import { syntaxTree } from "@codemirror/language"
import { livePreview, setComments, commentField, setAiMarks, inlineFormats } from "./live-preview.js"
import { tableAiRows, tableTextTools, pastedTable } from "./table.js"
import { FORMATS } from "./formats.js"
import { DIAGRAM_TEMPLATES } from "./diagram.js"

const $ = (s, r = document) => r.querySelector(s)
const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e }
const words = s => (s.match(/[一-鿿]|[A-Za-z0-9]+/g) || []).length
const isMac = () => document.body.dataset.platform !== "win"

const ACTIONS = [
  { key: "polish", name: "润色", desc: "优化措辞与节奏，不改原意" },
  { key: "expand", name: "扩写", desc: "补充细节，篇幅约增加一半" },
  { key: "shrink", name: "缩写", desc: "精简冗余，保留要点" },
  { key: "continue", name: "续写", desc: "接着选中内容往下写" },
  { key: "rewrite", name: "重写", desc: "换一种写法重新表达" },
  { key: "summary", name: "总结", desc: "概括为一段简述" },
]
const TOOLBAR = ["polish", "expand", "continue"]
const ICON = {
  comment: '<svg viewBox="0 0 24 24"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M12 7v6M9 10h6"/></svg>',
  pen: '<svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
  polish: '<svg viewBox="0 0 24 24"><path d="m12 3 1.9 5.8L20 10l-6.1 1.2L12 17l-1.9-5.8L4 10l6.1-1.2Z"/></svg>',
  expand: '<svg viewBox="0 0 24 24"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>',
  shrink: '<svg viewBox="0 0 24 24"><path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/></svg>',
  continue: '<svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  rewrite: '<svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M21 12a9 9 0 0 1-15 6.7L3 16M3 21v-5h5"/></svg>',
  summary: '<svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h10M4 18h7"/></svg>',
  more: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg>',
  code: '<svg viewBox="0 0 24 24"><path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.4 2.6a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4Z"/></svg>',
  split: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M12 3v18"/></svg>',
  eye: '<svg viewBox="0 0 24 24"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>',
  msg: '<svg viewBox="0 0 24 24"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
  quote: '<svg viewBox="0 0 24 24"><path d="M7 7h4v4c0 3-2 5-4 6M15 7h4v4c0 3-2 5-4 6"/></svg>',
}
const actionInfo = k => ACTIONS.find(a => a.key === k)

const INLINE = ["StrongEmphasis", "Emphasis", "Underline", "Strikethrough", "InlineCode", "Highlight", "InlineMath", "Link"]
/** The node of this type holding the selection, or exactly covered by it. */
function formatNode(state, from, to, name) {
  let hit = null
  syntaxTree(state).iterate({ from: Math.max(0, from - 1), to: Math.min(state.doc.length, to + 1), enter: n => {
    if (hit || n.name !== name) return
    if ((n.from <= from && n.to >= to) || (n.from >= from && n.to <= to && state.sliceDoc(from, n.from).trim() === "" && state.sliceDoc(n.to, to).trim() === "")) hit = n.node
  } })
  return hit
}
/** Delete ranges that remove a node's markup and keep its text. */
function unwrapChanges(state, node) {
  if (node.name === "Link") {
    const close = node.getChildren("LinkMark").find(m => state.sliceDoc(m.from, m.to) === "]")
    return close ? [{ from: node.from, to: node.from + 1 }, { from: close.from, to: node.to }] : []
  }
  const marks = FORMATS.find(f => f.node === node.name)?.mark
  const own = []; for (let c = node.firstChild; c; c = c.nextSibling) if (c.name === marks) own.push({ from: c.from, to: c.to })
  return own
}
function toggleFormat(view, f) {
  const { from, to } = view.state.selection.main, node = formatNode(view.state, from, to, f.node)
  if (node) { view.dispatch({ changes: unwrapChanges(view.state, node), userEvent: "input.format" }); return }
  // Same-format spans overlapping the selection merge into one span: drop their markup and wrap the union.
  let a = from, b = to; const inner = []
  syntaxTree(view.state).iterate({ from, to, enter: n => { if (n.name === f.node && n.from < to && n.to > from) { a = Math.min(a, n.from); b = Math.max(b, n.to); inner.push(...unwrapChanges(view.state, n.node)) } } })
  const changes = view.state.changes([{ from: a, insert: f.open }, ...inner, { from: b, insert: f.close }])
  view.dispatch({ changes, selection: { anchor: changes.mapPos(from, 1), head: changes.mapPos(to, -1) }, userEvent: "input.format" })
}
function clearFormats(view) {
  const { from, to } = view.state.selection.main, changes = []
  syntaxTree(view.state).iterate({ from, to, enter: n => { if (INLINE.includes(n.name) && n.from < to && n.to > from) changes.push(...unwrapChanges(view.state, n.node)) } })
  if (!changes.length) return
  const seen = new Set(), list = changes.filter(c => { const k = c.from + ":" + c.to; if (seen.has(k)) return false; seen.add(k); return true })
  view.dispatch({ changes: list, userEvent: "input.format" })
}
/* v8 block tools: act on every non-blank line the selection touches. */
const LIST_PREFIX = /^([-*+] \[[ xX]\] |[-*+] |\d+[.)] )/
const BLOCK_TEST = { quote: /^> /, bullet: /^[-*+] (?!\[[ xX]\] )/, ordered: /^\d+[.)] /, task: /^[-*+] \[[ xX]\] / }
function selectedLines(state) {
  const { from, to } = state.selection.main, doc = state.doc, out = []
  let last = doc.lineAt(to).number; if (to > from && to === doc.line(last).from && last > doc.lineAt(from).number) last--
  for (let n = doc.lineAt(from).number; n <= last; n++) { const l = doc.line(n); if (l.text.trim()) out.push(l) }
  return out
}
/** Current heading level shared by all selected lines (0 = 正文, null = mixed). */
function headingLevel(state) {
  const levels = new Set(selectedLines(state).map(l => (/^(#{1,6}) /.exec(l.text)?.[1].length) ?? 0))
  return levels.size === 1 ? [...levels][0] : null
}
function blockActive(state, key) {
  if (key === "heading") return !!headingLevel(state)
  const lines = selectedLines(state)
  return lines.length > 0 && lines.every(l => BLOCK_TEST[key].test(l.text))
}
function applyBlock(view, key, level) {
  const state = view.state, lines = selectedLines(state), on = key !== "heading" && blockActive(state, key)
  const changes = state.changes(lines.map((l, i) => {
    const strip = key === "heading" ? /^#{1,6} / : key === "quote" ? /^> ?/ : LIST_PREFIX
    const prefix = key === "heading" ? (level ? "#".repeat(level) + " " : "") : on ? "" : key === "quote" ? "> " : key === "bullet" ? "- " : key === "ordered" ? `${i + 1}. ` : "- [ ] "
    const m = strip.exec(l.text)
    return { from: l.from, to: l.from + (m ? m[0].length : 0), insert: prefix }
  }))
  const { from, to } = state.selection.main
  view.dispatch({ changes, selection: { anchor: changes.mapPos(from, 1), head: changes.mapPos(to, -1) }, userEvent: "input.format" })
}
const HEADINGS = [{ level: 0, name: "正文" }, { level: 1, name: "标题 1" }, { level: 2, name: "标题 2" }, { level: 3, name: "标题 3" }]
/** Trimmed first when the format row is wider than the AI row (compact editors); they move into 更多格式. */
const OVERFLOW_ORDER = ["math", "task", "ordered", "code", "underline", "highlight", "quote"]

function simulate(action, text) {
  switch (action) {
    case "polish": return text.replace(/北境(?!雪)/g, "北境雪原").replace(/中州(?!腹)/g, "中州腹地").replace(/逐渐/g, "渐次").replace(/组成/g, "构成").replace(/，/g, "，").replace(/也/g, "亦").replace(/非常/g, "极为").replace(/很/g, "颇")
    case "expand": return text + "其间细节层层铺开：风声、灯影与人群的低语交织在一处，叫人不觉放慢了脚步。"
    case "shrink": return text.slice(0, Math.max(6, Math.ceil(text.length / 2))).replace(/[，、；]$/, "") + "。"
    case "continue": return "\n\n消息传到北境时已是三日之后，守关的老兵只淡淡看了一眼，便把那封信压在了酒坛底下。"
    case "rewrite": return text.replace(/。/g, "；").replace(/；(\s*)$/, "。$1")
    case "summary": return "概括：" + text.replace(/[#>*`\-\n]/g, "").slice(0, 36) + "……"
  }
}

/** v11: a pasted Markdown table becomes its own block (blank line before and after) so it renders as a table. */
function pasteTable(e, view) {
  if (view.state.readOnly) return false
  const text = e.clipboardData?.getData("text/plain") ?? ""
  if (!pastedTable(text)) return false
  e.preventDefault()
  const { from, to } = view.state.selection.main, doc = view.state.doc
  const before = doc.sliceString(0, from).replace(/[ \t]+$/, ""), after = doc.sliceString(to).replace(/^[ \t]+/, "")
  const lead = !before ? "" : "\n".repeat(Math.max(0, 2 - (/\n*$/.exec(before)[0].length)))
  const trail = !after ? "\n" : "\n".repeat(Math.max(0, 2 - (/^\n*/.exec(after)[0].length)))
  const a = from - (doc.sliceString(0, from).length - before.length), b = to + (doc.sliceString(to).length - after.length)
  const body = text.replace(/\r\n?/g, "\n").trim().split("\n").map(l => l.trim()).join("\n")
  const insert = lead + body + trail
  view.dispatch({ changes: { from: a, to: b, insert }, selection: { anchor: a + insert.length }, userEvent: "input.paste", scrollIntoView: true })
  return true
}

/* v15 (user 2026-12-11): split view scrolls both sides together, either side leading. The block at the leader's top
 * edge is matched by source position, and the follower shows the same place at the same relative offset inside it. A
 * range is widened to cover the leader's and the follower's block, so a table (several source lines, one rendered
 * widget) or collapsed blank lines still line up. */
function syncScroll(left, right) {
  const docTop = v => v.documentTop - v.scrollDOM.getBoundingClientRect().top + v.scrollDOM.scrollTop // document top in scroller coordinates
  const maxTop = v => v.scrollDOM.scrollHeight - v.scrollDOM.clientHeight
  const span = (v, from, to) => { const a = v.lineBlockAt(from), b = v.lineBlockAt(to); return [a.top, b.bottom] }
  const follow = (lead, other) => {
    const ls = lead.scrollDOM, os = other.scrollDOM
    let top
    if (ls.scrollTop <= 0) top = 0
    else if (ls.scrollTop >= maxTop(lead) - 1) top = maxTop(other)
    else {
      const h = ls.scrollTop - docTop(lead), a = lead.lineBlockAtHeight(Math.max(0, h)), b = other.lineBlockAt(Math.min(a.from, other.state.doc.length))
      const from = Math.min(a.from, b.from), to = Math.max(a.to, b.to)
      const [t1, b1] = span(lead, from, to), [t2, b2] = span(other, from, to)
      const k = b1 > t1 ? Math.min(1, Math.max(0, (h - t1) / (b1 - t1))) : 0
      top = t2 + k * (b2 - t2) + docTop(other)
    }
    top = Math.max(0, Math.min(maxTop(other), Math.round(top)))
    if (Math.abs(os.scrollTop - top) < 1) return
    os.scrollTop = top; os.__syncedTop = os.scrollTop
  }
  const bind = (lead, other) => lead.scrollDOM.addEventListener("scroll", () => {
    const s = lead.scrollDOM
    if (s.__syncedTop !== undefined && Math.abs(s.scrollTop - s.__syncedTop) < 2) { s.__syncedTop = undefined; return } // our own move
    s.__syncedTop = undefined
    follow(lead, other)
    // heights of newly rendered lines/widgets are measured after this frame: align once more
    cancelAnimationFrame(s.__syncFrame); s.__syncFrame = requestAnimationFrame(() => follow(lead, other))
  }, { passive: true })
  bind(left, right); bind(right, left)
}

/* ---------------- editor ---------------- */
let editorSeq = 0
export function createEditor(host, opts) {
  const id = ++editorSeq
  let value = opts.value, mode = "preview", views = [], comments = opts.comments ? opts.initialComments ?? [] : null
  const root = h("div", "md-editor"); root.style.height = opts.height; root.dataset.editor = String(id)
  const wrap = h("div", "md-wrap"); wrap.appendChild(root); host.appendChild(wrap)
  const bar = h("div", "md-toolbar"), body = h("div", "md-body"), status = h("div", "md-status")
  root.append(bar, body, status)
  const left = h("div", "md-tools"), count = h("span", "md-count"); left.appendChild(count)
  let commentBtn = null
  if (comments) { commentBtn = h("button", "md-comments-btn"); commentBtn.type = "button"; commentBtn.title = "显示/隐藏所有评论"; left.appendChild(commentBtn) }
  const switcher = h("div", "md-modes")
  for (const [m, label, icon] of [["edit", "代码", ICON.code], ["split", "分屏", ICON.split], ["preview", "预览", ICON.eye]]) {
    // v16: icon only; the view name is the tooltip and accessible name
    const b = h("button", "md-mode", icon); b.type = "button"; b.dataset.mode = m; b.title = label; b.setAttribute("aria-label", label)
    b.addEventListener("click", () => setMode(m)); switcher.appendChild(b)
  }
  // v17: 插入图表 — Markdown (Mermaid) diagrams from templates; only where the preview can be edited
  const right = h("div", "md-right")
  if (!opts.readOnly && opts.diagrams !== false) {
    const ins = h("button", "md-insert", `<svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="5" rx="1"/><rect x="14" y="16" width="7" height="5" rx="1"/><path d="M6.5 8v4.5a2 2 0 0 0 2 2H17.5V16"/></svg>`)
    ins.type = "button"; ins.title = "插入图表"; ins.setAttribute("aria-label", "插入图表"); ins.setAttribute("aria-haspopup", "menu")
    ins.addEventListener("mousedown", e => e.preventDefault())
    ins.addEventListener("click", () => {
      const open = bar.querySelector(".md-insert-menu"); open?.remove(); if (open) return
      const m = h("div", "sai-menu md-insert-menu"); m.setAttribute("role", "menu")
      for (const t of DIAGRAM_TEMPLATES) {
        const i = h("button", "sai-menu-item", `<svg viewBox="0 0 24 24">${t.icon}</svg><span><b>${t.name}</b><small>${t.desc}</small></span>`); i.type = "button"; i.dataset.diagram = t.key
        i.addEventListener("mousedown", e => e.preventDefault()); i.addEventListener("click", () => { m.remove(); insertDiagram(t) }); m.appendChild(i)
      }
      right.appendChild(m)
      const away = e => { if (!m.contains(e.target) && e.target !== ins && !ins.contains(e.target)) { m.remove(); document.removeEventListener("mousedown", away, true) } }
      document.addEventListener("mousedown", away, true)
    })
    right.append(ins, h("span", "md-bar-sep"))
  }
  right.append(switcher)
  bar.append(left, right)
  /** Inserts a ```mermaid block as its own paragraph at the cursor, switching to the preview so it renders right away. */
  function insertDiagram(t) {
    if (mode === "edit") setMode("preview")
    const v = views.find(x => !x.state.readOnly) ?? views[0], { state } = v, sel = state.selection.main, doc = state.doc
    // Insert after the current line (or on it when it is blank); the block always gets a blank line on both sides,
    // otherwise it would run into the paragraph or the previous code fence.
    const line = doc.lineAt(sel.head), at = line.text.trim() ? line.to : line.from
    const textBefore = doc.sliceString(0, at), textAfter = doc.sliceString(at)
    const nlBefore = /\n*$/.exec(textBefore)[0].length, nlAfter = /^\n*/.exec(textAfter)[0].length
    const lead = at === 0 ? "" : "\n".repeat(Math.max(0, 2 - nlBefore)), trail = "\n".repeat(Math.max(0, 2 - nlAfter))
    const block = "```mermaid\n" + t.source + "\n```", insert = lead + block + trail
    v.focus()
    // cursor after the block: the diagram renders immediately; clicking it opens the source
    // cursor on the blank line after the block: the diagram renders at once, and the next insert lands below it
    v.dispatch({ changes: { from: at, insert }, selection: { anchor: at + lead.length + block.length + 1 }, scrollIntoView: true, userEvent: "input.diagram" })
  }
  const cursorEl = h("span"), themeEl = h("span")
  status.append(cursorEl, h("span", "grow"), h("span", "", "Markdown"), themeEl)

  const refresh = () => {
    count.textContent = `字数 ${words(value).toLocaleString()}`
    if (commentBtn) commentBtn.innerHTML = `${ICON.msg}${comments.length}`
    switcher.querySelectorAll(".md-mode").forEach(b => { b.classList.toggle("on", b.dataset.mode === mode); b.setAttribute("aria-pressed", String(b.dataset.mode === mode)) })
    themeEl.textContent = document.body.classList.contains("ink") ? "玄墨" : "宣纸"
  }

  const enterKeys = opts.enterRuns ? [{ key: "Enter", run: () => { opts.enterRuns(); return true } }, { key: "Shift-Enter", run: v => insertNewlineContinueMarkup(v) || insertNewline(v) }] : []
  const sync = (from) => EditorView.updateListener.of(u => {
    if (u.docChanged) {
      value = u.state.doc.toString()
      if (comments) comments = u.state.field(commentField, false) ?? comments
      for (const v of views) if (v !== from.view && v.state.doc.toString() !== value) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } })
      refresh(); ai.edited(u)
    }
    if (u.selectionSet || u.focusChanged) { const pos = u.state.selection.main.head, line = u.state.doc.lineAt(pos); cursorEl.textContent = `行 ${line.number}，列 ${pos - line.from + 1}` }
  })
  function makeView(parent, kind, readOnly) {
    const holder = { view: null }
    const ext = [
      history(), drawSelection(),
      keymap.of([...enterKeys, ...historyKeymap, ...defaultKeymap]),
      markdown({ base: markdownLanguage, extensions: [inlineFormats] }),
      cmPlaceholder(opts.placeholder ?? ""), sync(holder),
      EditorState.readOnly.of(!!readOnly), EditorView.editable.of(!readOnly),
      EditorView.contentAttributes.of({ "aria-label": opts.label ?? "Markdown 编辑器" }),
      EditorView.domEventHandlers({ paste: (e, v) => pasteTable(e, v) }),
    ]
    const cls = kind === "live" ? "cm-live" + (opts.novel ? " novel" : "") : "cm-source"
    ext.push(EditorView.editorAttributes.of({ class: cls }))
    if (kind === "live") ext.push(livePreview())
    else ext.push(lineNumbers(), EditorView.lineWrapping)
    const view = new EditorView({ parent, state: EditorState.create({ doc: value, extensions: ext }) })
    holder.view = view
    if (comments && kind === "live") view.dispatch({ effects: setComments.of(comments.map(c => ({ ...c }))) })
    ai.attach(view)
    if (kind === "live" && opts.ai && !opts.readOnly && !readOnly) {
      tableAiRows.set(view, target => ai.tableAiRow(view, target))
      tableTextTools.set(view, { show: ctx => ai.cellText(view, ctx), hide: () => ai.cellText(view, null) })
    }
    return view
  }
  function setMode(m) {
    if (views.length && m === mode) return
    ai.close(); views.forEach(v => v.destroy()); views = []; body.innerHTML = ""; mode = m
    body.className = "md-body " + m
    if (m === "edit") views.push(makeView(body, "source"))
    else if (m === "preview") views.push(makeView(body, "live", opts.readOnly))
    else {
      const a = h("div", "md-pane"), d = h("div", "md-divider"), b = h("div", "md-pane")
      body.append(a, d, b); views.push(makeView(a, "source"), makeView(b, "live", true))
      syncScroll(views[0], views[1])
    }
    refresh()
  }

  /* ---------- selection AI layer ---------- */
  const ai = selectionLayer({ root, wrap, opts, getComments: () => comments, addComment: (view, c) => {
    comments = [...comments, c]
    for (const v of views) if (v.dom.classList.contains("cm-live")) v.dispatch({ effects: setComments.of(comments) })
    refresh()
  }, views: () => views })

  setMode("preview")
  ;(window.__md ??= []).push({ value: () => value, head: () => views[0]?.state.selection.main.head,
    // review self-check only: source line at the top edge of each pane, and the block range there
    topLines: () => views.map(v => { const s = v.scrollDOM, h = s.scrollTop - (v.documentTop - s.getBoundingClientRect().top + s.scrollTop), b = v.lineBlockAtHeight(Math.max(0, h)); return { line: v.state.doc.lineAt(b.from).number, last: v.state.doc.lineAt(b.to).number, k: b.height ? (h - b.top) / b.height : 0, top: s.scrollTop, max: s.scrollHeight - s.clientHeight } }) })
  return { root, setMode, refresh, value: () => value }
}

/* ---------------- selection AI layer (mirrors docs/612 components) ---------------- */
function selectionLayer({ root, wrap, opts, addComment, views }) {
  let float = null, panel = null, undoBar = null, sel = null, task = null, timer = null, pick = "polish", draft = ""
  const enabled = () => opts.ai && !opts.readOnly
  const noModel = () => document.body.dataset.model === "none"
  const removeFloat = () => { float?.remove(); float = null }
  const close = () => { removeFloat(); if (task && task.phase !== "done") stop(true); panel?.remove(); panel = null; task = null; paint() }
  const paint = () => {
    for (const v of views()) if (v.dom.classList.contains("cm-live") || v.dom.classList.contains("cm-source"))
      v.dispatch({ effects: setAiMarks.of(task ? [{ from: task.from, to: task.to, cls: "cm-ai-range" }] : []) })
  }
  function place(el, view) {
    root.appendChild(el)
    const cellRects = sel.cell?.rects()
    const r = cellRects ? cellRects.at(-1) : view.coordsAtPos(sel.to, -1) ?? view.coordsAtPos(sel.from), s = cellRects ? cellRects[0] : view.coordsAtPos(sel.from)
    if (!r) { el.remove(); if (float === el) float = null; return }
    const box = root.getBoundingClientRect(), bodyBox = view.dom.getBoundingClientRect()
    const w = el.offsetWidth
    let left = Math.min((s?.left ?? box.left) - box.left, box.width - w - 8); left = Math.max(8, left)
    let top = r.bottom - box.top + 6
    if (top + el.offsetHeight > box.height && r.top - box.top - el.offsetHeight - 6 > 30) top = (s?.top ?? r.top) - box.top - el.offsetHeight - 6
    el.style.left = left + "px"; el.style.top = top + "px"
    void bodyBox
  }
  function settle(view) {
    if (!enabled() || task || float?.dataset.kind === "ask" || float?.dataset.kind === "comment" || float?.dataset.kind === "link") return
    const dom = getSelection().anchorNode, domEl = dom?.nodeType === 3 ? dom.parentElement : dom
    if (domEl && view.dom.contains(domEl) && domEl.closest?.(".cm-md-table-wrap")) return // cell text: shown by table.js
    const r = view.state.selection.main
    const text = view.state.sliceDoc(r.from, r.to)
    if (r.empty || !text.trim()) { if (float?.dataset.kind === "toolbar") removeFloat(); return }
    sel = { from: r.from, to: r.to, text, view }
    showToolbar(view)
  }
  function showToolbar(view) {
    removeFloat()
    const compact = root.offsetWidth < 520
    const stack = h("div", "sai-float sai-stack" + (compact ? " compact" : "") + (sel?.cell ? " cell" : "")); stack.dataset.kind = "toolbar"
    const t = aiRowEl(compact)
    const btn = (cls, html, title, on, disabled) => { const b = h("button", cls, html); b.type = "button"; b.title = title; b.disabled = !!disabled; b.addEventListener("mousedown", e => e.preventDefault()); b.addEventListener("click", on); return b }
    // v7: format row on top; read-only views (split preview) get the AI row only.
    if (!view.state.readOnly) {
      const fmt = h("div", "sai-fmt"); fmt.setAttribute("role", "toolbar"); fmt.setAttribute("aria-label", "文本格式")
      const cell = sel.cell
      for (const f of cell ? FORMATS.filter(x => x === "sep" || CELL_KEYS.includes(x.key)) : FORMATS) {
        if (f === "sep") { fmt.append(h("span", "sai-sep")); continue }
        const on = cell ? cell.isOn(f.key) : f.block ? blockActive(view.state, f.key) : f.node && formatNode(view.state, sel.from, sel.to, f.node)
        const icon = `<svg viewBox="0 0 24 24">${f.icon}</svg>` + (f.key === "heading" ? '<svg class="sai-caret" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>' : "")
        const b = btn("sai-tbtn only sai-fbtn" + (f.key === "heading" ? " sai-hbtn" : ""), icon, f.name, () => f.key === "heading" ? headingMenu(view, b, fmt) : applyFormat(view, f))
        b.dataset.fmt = f.key; b.setAttribute("aria-label", f.name); if (f.node || f.block) b.setAttribute("aria-pressed", on ? "true" : "false")
        if (f.key === "heading") b.setAttribute("aria-haspopup", "menu")
        fmt.append(b)
      }
      stack.append(fmt, h("div", "sai-divider"))
    }
    stack.append(t)
    fillAiRow(view, t, () => {})
    float = stack; place(stack, view)
    const fmt = stack.querySelector(".sai-fmt")
    if (fmt) {
      // Card width: wide enough for every format tool when the editor has room (the 输入修改要求 field absorbs the extra
      // width, so ⋯ stays at the right edge); compact or cramped editors keep the AI row's width and fold tools into 更多格式.
      for (const row of [t, fmt]) row.style.width = "max-content"
      const aiW = Math.ceil(t.getBoundingClientRect().width), fmtW = Math.ceil(fmt.getBoundingClientRect().width)
      const width = compact ? aiW : Math.max(aiW, Math.min(fmtW, root.offsetWidth - 16))
      t.style.width = width + "px"; t.classList.toggle("fill", width > aiW)
      fitFormats(view, fmt, width); place(stack, view)
    }
  }
  /* v13 (user 2026-12-11): text selected inside a table cell gets the same two-row toolbar under the selection. The cell
   * context comes from table.js: { rects, isOn, apply, linkHref, target, reselect }. */
  const CELL_KEYS = ["bold", "italic", "underline", "strike", "code", "highlight", "link", "math", "clear"]
  function cellText(view, ctx) {
    if (!ctx) { if (sel?.cell && float?.dataset.kind === "toolbar") removeFloat(); return }
    if (!enabled() || task || ["ask", "comment", "link"].includes(float?.dataset.kind)) return
    sel = { ...ctx.target(), view, cell: ctx }
    showToolbar(view)
  }
  function refreshCell(view) {
    const ctx = sel.cell; ctx.reselect()
    sel = { ...ctx.target(), view, cell: ctx }
    showToolbar(view); if (float) float.style.animation = "none"
  }
  function openCellLink(view) {
    const ctx = sel.cell, href = ctx.linkHref(), width = float?.offsetWidth ?? 300
    removeFloat()
    const l = h("div", "sai-float sai-linkbox"); l.dataset.kind = "link"; l.style.width = width + "px"
    l.innerHTML = `<svg viewBox="0 0 24 24">${FORMATS.find(f => f.key === "link").icon}</svg><input type="url" placeholder="输入或粘贴链接地址，Enter 确定" aria-label="链接地址">${href != null ? '<button type="button" class="sai-tbtn" data-a="unlink">移除链接</button>' : ""}<button type="button" class="sai-tbtn sai-link-ok" data-a="ok">确定</button>`
    const input = $("input", l); input.value = href ?? ""
    const done = fn => { removeFloat(); ctx.reselect(); fn?.(); refreshCell(view) }
    const ok = () => { const v = input.value.trim(); if (!v) { input.focus(); return } done(() => ctx.apply("link", v)) }
    l.querySelector("[data-a=ok]").onclick = ok
    l.querySelector("[data-a=unlink]")?.addEventListener("click", () => done(() => ctx.apply("unlink")))
    input.addEventListener("keydown", e => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); ok() } if (e.key === "Escape") { e.preventDefault(); done() } })
    float = l; place(l, view); input.focus()
  }
  const aiRowEl = compact => { const t = h("div", "sai-toolbar" + (compact ? " compact" : "")); t.setAttribute("role", "toolbar"); t.setAttribute("aria-label", "AI 助手"); return t }
  /** The AI row: 添加评论 · 输入修改要求 · 润色 · 扩写 · 续写 · ⋯. `prepare` sets the target selection before an action. */
  function fillAiRow(view, t, prepare) {
    const btn = (cls, html, title, on, disabled) => { const b = h("button", cls, html); b.type = "button"; b.title = title; b.disabled = !!disabled; b.addEventListener("mousedown", e => e.preventDefault()); b.addEventListener("click", () => { prepare(); on() }); return b }
    if (opts.comments) { t.append(btn("sai-tbtn only sai-comment", ICON.comment, "添加评论", () => openComment(view)), h("span", "sai-sep")) }
    t.append(btn("sai-ask", `${ICON.pen}<span>输入修改要求…</span>`, "输入修改要求", () => openAsk(view)), h("span", "sai-sep"))
    const blocked = noModel() ? "请先在 设置 → 模型 中添加模型" : null
    for (const k of TOOLBAR) t.append(btn("sai-tbtn", `${ICON[k]}${actionInfo(k).name}`, blocked ?? actionInfo(k).desc, () => run(k, ""), blocked))
    t.append(h("span", "sai-sep"))
    const more = btn("sai-tbtn only", ICON.more, "更多 AI 修改", () => {
      if (t.querySelector(".sai-menu")) { t.querySelector(".sai-menu").remove(); return }
      const m = h("div", "sai-menu")
      for (const a of ACTIONS) { const i = btn("sai-menu-item", `${ICON[a.key]}<span><b>${a.name}</b><small>${a.desc}</small></span>`, a.desc, () => run(a.key, ""), blocked); m.appendChild(i) }
      t.appendChild(m)
    })
    t.appendChild(more)
    return t
  }
  /** v9: AI row under the table toolbar. Target = text selected inside one cell, else the whole table. */
  function tableAiRow(view, target) {
    const t = aiRowEl(root.offsetWidth < 520)
    return fillAiRow(view, t, () => { removeFloat(); sel = { ...target(), view } })
  }
  /* The format row never widens the card: it takes the AI row's width and moves tools into 更多格式 until it fits. */
  function fitFormats(view, fmt, width) {
    fmt.style.width = width + "px"
    const moved = []
    let moreBtn = null
    for (const key of OVERFLOW_ORDER) {
      if (!overflows(fmt)) break
      const b = fmt.querySelector(`[data-fmt=${key}]`); if (!b) continue
      if (!moreBtn) {
        moreBtn = h("button", "sai-tbtn only sai-fbtn", ICON.more); moreBtn.type = "button"; moreBtn.title = "更多格式"; moreBtn.setAttribute("aria-label", "更多格式"); moreBtn.dataset.fmt = "more"
        moreBtn.addEventListener("mousedown", e => e.preventDefault())
        moreBtn.addEventListener("click", () => toggleMenu(fmt, moreBtn, "sai-fmenu", m => {
          for (const k of moved) {
            const f = FORMATS.find(x => x.key === k), on = sel.cell ? sel.cell.isOn(k) : f.block ? blockActive(view.state, k) : formatNode(view.state, sel.from, sel.to, f.node)
            const i = h("button", "sai-menu-item sai-fitem" + (on ? " on" : ""), `<svg viewBox="0 0 24 24">${f.icon}</svg><span>${f.name}</span>`); i.type = "button"; i.dataset.fmt = k
            i.addEventListener("mousedown", e => e.preventDefault()); i.onclick = () => applyFormat(view, f); m.appendChild(i)
          }
        }))
        fmt.appendChild(moreBtn)
      }
      moved.unshift(key); b.remove()
    }
    // a separator never starts, ends or doubles up
    let prev = null
    for (const el of [...fmt.children]) { const sep = el.classList.contains("sai-sep"); if (sep && (!prev || prev.classList.contains("sai-sep"))) el.remove(); else prev = el }
    while (fmt.lastElementChild?.classList.contains("sai-sep")) fmt.lastElementChild.remove()
    moved.sort((a, b) => FORMATS.indexOf(FORMATS.find(f => f.key === a)) - FORMATS.indexOf(FORMATS.find(f => f.key === b)))
  }
  /** Children sum wider than the row's content box (scrollWidth ignores the right padding of a flex row). */
  function overflows(row) {
    const cs = getComputedStyle(row), inner = row.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
    let used = 0; for (const el of row.children) { if (el.classList.contains("sai-menu")) continue; const m = getComputedStyle(el); used += el.getBoundingClientRect().width + parseFloat(m.marginLeft) + parseFloat(m.marginRight) }
    return used > inner + 0.5
  }
  function toggleMenu(row, anchor, cls, fill) {
    const open = row.querySelector(".sai-menu"); open?.remove()
    if (open?.dataset.for === anchor.dataset.fmt) return
    const m = h("div", "sai-menu " + cls); m.dataset.for = anchor.dataset.fmt; m.setAttribute("role", "menu")
    fill(m); row.appendChild(m)
    m.style.left = Math.min(anchor.offsetLeft, row.clientWidth - m.offsetWidth) + "px"
  }
  function headingMenu(view, b, fmt) {
    const current = headingLevel(view.state)
    toggleMenu(fmt, b, "sai-hmenu", m => {
      for (const x of HEADINGS) {
        const i = h("button", `sai-menu-item sai-hitem h${x.level}` + (current === x.level ? " on" : ""), `<span>${x.name}</span>`); i.type = "button"; i.dataset.level = String(x.level)
        i.addEventListener("mousedown", e => e.preventDefault()); i.onclick = () => { applyBlock(view, "heading", x.level); after(view) }
        m.appendChild(i)
      }
    })
  }
  function after(view) { view.focus(); settle(view); if (float) float.style.animation = "none" }
  function applyFormat(view, f) {
    if (sel?.cell) { if (f.key === "link") openCellLink(view); else { sel.cell.apply(f.key); refreshCell(view) } return }
    if (f.key === "link") { openLink(view); return }
    if (f.key === "clear") clearFormats(view); else if (f.block) applyBlock(view, f.key); else toggleFormat(view, f)
    after(view) // the toolbar stays on the (re-mapped) selection with updated pressed states, without replaying the pop-in
  }
  function openLink(view) {
    const existing = formatNode(view.state, sel.from, sel.to, "Link"), url = existing?.getChild("URL")
    const width = float?.offsetWidth ?? 300
    removeFloat()
    const l = h("div", "sai-float sai-linkbox"); l.dataset.kind = "link"; l.style.width = width + "px"
    l.innerHTML = `<svg viewBox="0 0 24 24">${FORMATS.find(f => f.key === "link").icon}</svg><input type="url" placeholder="输入或粘贴链接地址，Enter 确定" aria-label="链接地址">${existing ? '<button type="button" class="sai-tbtn" data-a="unlink">移除链接</button>' : ""}<button type="button" class="sai-tbtn sai-link-ok" data-a="ok">确定</button>`
    const input = $("input", l)
    if (url) input.value = view.state.sliceDoc(url.from, url.to)
    const back = () => { removeFloat(); view.focus(); view.dispatch({ selection: { anchor: sel.from, head: sel.to } }); settle(view) }
    const ok = () => {
      const href = input.value.trim(); if (!href) { input.focus(); return }
      if (url) view.dispatch({ changes: { from: url.from, to: url.to, insert: href }, userEvent: "input.format" })
      else { const { from, to } = sel; view.dispatch({ changes: [{ from, insert: "[" }, { from: to, insert: `](${href})` }], selection: { anchor: from + 1, head: to + 1 }, userEvent: "input.format" }) }
      removeFloat(); view.focus(); settle(view)
    }
    l.querySelector("[data-a=ok]").onclick = ok
    l.querySelector("[data-a=unlink]")?.addEventListener("click", () => { view.dispatch({ changes: unwrapChanges(view.state, existing), userEvent: "input.format" }); removeFloat(); view.focus(); settle(view) })
    input.addEventListener("keydown", e => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); ok() } if (e.key === "Escape") { e.preventDefault(); back() } })
    float = l; place(l, view); input.focus()
  }
  function openComment(view) {
    removeFloat()
    const c = h("div", "sai-float sai-composer"); c.dataset.kind = "comment"
    c.innerHTML = `<div class="sai-quote">${ICON.quote}<span>${esc(sel.text.slice(0, 40))}</span></div><textarea placeholder="写下评论…（⌘Enter 发表）"></textarea><div class="sai-row"><span class="grow"></span><button type="button" class="btn ghost">取消</button><button type="button" class="btn primary">发表</button></div>`
    const ta = $("textarea", c), [cancel, post] = c.querySelectorAll("button")
    const submit = () => { if (!ta.value.trim()) return; addComment(view, { id: "c" + Date.now(), from: sel.from, to: sel.to, text: ta.value.trim(), card: true }); removeFloat() }
    cancel.onclick = () => { removeFloat(); view.focus() }; post.onclick = submit
    ta.addEventListener("keydown", e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit() } if (e.key === "Escape") { removeFloat(); view.focus() } })
    float = c; place(c, view); ta.focus()
  }
  function openAsk(view) {
    removeFloat()
    const a = h("div", "sai-float sai-askbox"); a.dataset.kind = "ask"
    a.style.width = Math.min(560, root.offsetWidth - 32) + "px"
    const hint = () => `${isMac() ? "⌘↑↓" : "Alt+↑↓"} 选择功能 · Enter 执行${actionInfo(pick).name} · Esc 关闭`
    a.innerHTML = `<div class="sai-askhead"><div class="sai-quote">${ICON.quote}<span>${esc(sel.text.replace(/\n/g, " ").slice(0, 60))}</span></div><span class="muted">已选 ${words(sel.text)} 字</span></div>
      <textarea rows="2" placeholder="输入修改要求，例如：语气更克制；@ 引用设定"></textarea>
      <div class="sai-list"></div>
      <div class="sai-askfoot"><span class="sai-model">示例模型 ▾</span><span class="grow"></span><span class="muted sai-hint"></span></div>`
    const ta = $("textarea", a), list = $(".sai-list", a), hintEl = $(".sai-hint", a)
    ta.value = draft
    const draw = () => {
      list.innerHTML = ""
      for (const x of ACTIONS) {
        const it = h("button", "sai-item" + (x.key === pick ? " picked" : ""), `${ICON[x.key]}<b>${x.name}</b><span class="muted">${x.desc}</span>`); it.type = "button"
        it.disabled = noModel(); it.addEventListener("mousedown", e => e.preventDefault()); it.onclick = () => run(x.key, ta.value)
        list.appendChild(it)
      }
      hintEl.textContent = noModel() ? "请先在 设置 → 模型 中添加模型" : hint()
    }
    ta.addEventListener("input", () => { draft = ta.value })
    ta.addEventListener("keydown", e => {
      const mod = isMac() ? e.metaKey : e.altKey
      if ((e.key === "ArrowDown" || e.key === "ArrowUp") && mod) { e.preventDefault(); const i = ACTIONS.findIndex(x => x.key === pick); pick = ACTIONS[(i + (e.key === "ArrowDown" ? 1 : ACTIONS.length - 1)) % ACTIONS.length].key; draw() }
      else if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!noModel()) run(pick, ta.value) }
      else if (e.key === "Escape") { e.preventDefault(); removeFloat(); if (sel.cell) { sel.cell.reselect(); refreshCell(view); return } view.focus(); view.dispatch({ selection: { anchor: sel.from, head: sel.to } }) }
    })
    draw(); float = a; place(a, view); ta.focus()
  }
  function run(action, requirement) {
    removeFloat(); undoBar?.remove(); undoBar = null
    const attempt = task && task.action === action && task.phase === "done" ? task.attempt + 1 : 1
    task = { action, requirement, from: sel.from, to: sel.to, quote: sel.text, view: sel.view, apply: sel.apply, phase: "running", output: "", attempt, changed: false }
    paint(); renderPanel(); stream()
  }
  function stream() {
    const full = simulate(task.action, task.quote) + (task.attempt > 1 ? "" : ""), target = task
    let i = 0; clearInterval(timer)
    timer = setInterval(() => {
      if (task !== target) { clearInterval(timer); return }
      i = Math.min(full.length, i + 3); task.output = full.slice(0, i)
      if (i >= full.length) { clearInterval(timer); task.phase = "done" }
      renderPanel()
    }, 40)
  }
  function stop(silent) { clearInterval(timer); if (task && !silent) { task.phase = "stopped"; renderPanel() } }
  function renderPanel() {
    if (!task) return
    if (!panel) {
      panel = h("div", "sai-panel")
      const small = root.offsetHeight < 300
      panel.classList.toggle("outside", small)
      ;(small ? wrap : root).appendChild(panel)
    }
    const name = actionInfo(task.action).name
    const title = task.phase === "running" ? `${name}中${task.attempt > 1 ? ` · 第 ${task.attempt} 次` : ""}…` : task.phase === "stopped" ? `已停止${name}` : `${name}完成`
    const buttons = task.phase === "running" ? `<button type="button" class="btn ghost" data-a="stop">停止</button>`
      : task.phase === "stopped" ? `<button type="button" class="btn ghost" data-a="discard">放弃</button><button type="button" class="btn ghost" data-a="resume">继续</button>`
      : `<button type="button" class="btn ghost" data-a="discard">放弃</button><button type="button" class="btn ghost" data-a="retry">重试</button><button type="button" class="btn primary" data-a="replace" ${task.changed || task.mismatch ? "disabled" : ""}>替换</button>`
    panel.innerHTML = `<div class="sai-panel-head">${ICON[task.action]}<b>${title}</b>${task.requirement ? `<span class="muted">· ${esc(task.requirement.slice(0, 24))}</span>` : ""}<span class="grow"></span>${buttons}</div>
      <div class="sai-panel-body">${esc(task.output) || '<span class="muted">正在准备…</span>'}</div>
      ${task.changed ? '<div class="sai-warn">⚠ 处理期间原文已改动，无法替换，可复制结果或重新框选</div>' : ""}
      ${task.mismatch && !task.changed ? '<div class="sai-warn">⚠ 结果的行列与所选单元格不一致，无法替换，可重试或复制结果</div>' : ""}`
    panel.querySelectorAll("button").forEach(b => b.addEventListener("click", () => {
      const a = b.dataset.a
      if (a === "stop") stop()
      if (a === "resume") { task.phase = "running"; renderPanel(); stream() }
      if (a === "discard") { const v = task.view; panel.remove(); panel = null; task = null; paint(); v.focus() }
      if (a === "retry") { sel = { from: task.from, to: task.to, text: task.quote, view: task.view, apply: task.apply }; run(task.action, task.requirement) }
      if (a === "replace") replace()
    }))
    const bodyEl = panel.querySelector(".sai-panel-body"); bodyEl.scrollTop = bodyEl.scrollHeight
  }
  function replace() {
    const t = task, v = t.view
    const insert = t.action === "continue" ? t.quote + t.output : t.output
    if (t.apply) {
      // v10 cell range: the result must be a table of the same rows × columns; it is written back cell by cell
      if (!t.apply(t.action === "continue" ? t.output.trim() : insert, { from: t.from, to: t.to })) { t.mismatch = true; renderPanel(); return }
      panel.remove(); panel = null; task = null
    } else {
      panel.remove(); panel = null; task = null
      v.dispatch({ changes: { from: t.from, to: t.to, insert }, selection: { anchor: t.from + insert.length }, userEvent: "input.ai" })
      v.dispatch({ effects: setAiMarks.of([{ from: t.from, to: t.from + insert.length, cls: "cm-ai-flash" }]) })
      setTimeout(() => { try { v.dispatch({ effects: setAiMarks.of([]) }) } catch { /* destroyed */ } }, 1400)
    }
    undoBar = h("div", "sai-undo", `已${actionInfo(t.action).name}<button type="button">撤销</button><span class="muted">${isMac() ? "⌘Z" : "Ctrl+Z"}</span>`)
    ;(root.offsetHeight < 300 ? wrap : root).appendChild(undoBar)
    undoBar.querySelector("button").onclick = () => { undo(v); undoBar.remove(); undoBar = null; v.focus() }
    setTimeout(() => { undoBar?.remove(); undoBar = null }, 8000)
    v.focus()
  }
  function edited(u) {
    if (!task) return
    const mapped = { from: u.changes.mapPos(task.from, 1), to: u.changes.mapPos(task.to, -1) }
    let touched = false
    u.changes.iterChangedRanges((a, b) => { if (a < task.to && b > task.from) touched = true })
    task.from = mapped.from; task.to = mapped.to
    if (touched && !task.changed) { task.changed = true; renderPanel() }
  }
  function attach(view) {
    let pressed = false, keyTimer = null
    view.dom.addEventListener("mousedown", () => { pressed = true; if (float?.dataset.kind === "toolbar") removeFloat() })
    // The editor may apply the final drag selection after this listener runs: settle now and once more shortly after.
    window.addEventListener("mouseup", () => { if (!pressed) return; pressed = false; setTimeout(() => settle(view), 0); setTimeout(() => { if (!float && view.dom.isConnected) settle(view) }, 120) }, true)
    view.dom.addEventListener("keyup", e => { if (e.key === "Escape") return; clearTimeout(keyTimer); keyTimer = setTimeout(() => settle(view), 300) })
    view.dom.addEventListener("keydown", e => { if (e.key === "Escape" && float) { e.preventDefault(); removeFloat() } })
    view.scrollDOM.addEventListener("scroll", () => { if (float && sel?.view === view) place(float, view) })
  }
  document.addEventListener("mousedown", e => { if (float && !float.contains(e.target) && !root.contains(e.target)) removeFloat() })
  return { attach, close, edited, tableAiRow, cellText }
}
const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>")
