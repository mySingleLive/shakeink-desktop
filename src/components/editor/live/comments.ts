/**
 * docs/630 §4.5 (WYS-21): comments in the Markdown live preview, separate from the Markdown decorations.
 * - Anchors: `<mark class="text-comment-anchor" data-thread-id>` over the resolved source range, with the old
 *   preview's expand/collapse icon (`.text-comment-anchor-toggle`) at the anchor end. Review phases 4–6 M1: where the
 *   live preview draws a widget instead of the text (`livePreviewField`'s replaced ranges), an inline widget (formula,
 *   image) is wrapped whole by the mark and the icon follows it; an anchor ending in a block widget (table, diagram)
 *   gets its icon in a row right after the block (`.cm-live-comment-toggles`, the quote next to the icon). Inside table
 *   cells the table widget draws the marks itself (phase 7, `setTableCommentAnchors`): the anchors go to it here.
 * - Bubbles: a block widget after the anchor's last line (after the whole block when that line is inside a table or a
 *   fenced block, which render as one widget); orphan and whole-text comments gathered at the end of the document;
 *   the composer after the selection's last line. Each widget's DOM is a container the React layer fills through a
 *   portal (`LiveComments.tsx`). Containers are cached per key (thread id, `composer`) in `LiveCommentHost` and the
 *   widgets compare by key, so a portal never remounts when the text above changes: drafts and focus survive
 *   (plan §4.2 块控件高度). Container size changes call `requestMeasure()`.
 * - Positions here are CodeMirror (LF) positions; the React layer converts source offsets with `eol.ts`.
 *   Between a document change and the next `setLiveComments`, positions are mapped through the changes.
 */
import { StateEffect, StateField, type EditorState, type Extension, type Range } from "@codemirror/state"
import { Decoration, EditorView, WidgetType, type DecorationSet } from "@codemirror/view"
import { syntaxTree } from "@codemirror/language"
import { livePreviewField } from "./decorations"
import { setTableCommentAnchors } from "./table/widget"

export interface LiveCommentThread {
  id: string
  /** LF range of the resolved anchor; null for orphan and whole-text comments. */
  range: { from: number; to: number } | null
  /** The bubble is shown (expanded and comments shown). */
  open: boolean
  /** The quoted text (shown next to the icon when the icon sits in a row after a table or diagram). */
  quote?: string
}
export interface LiveCommentState { threads: LiveCommentThread[]; composer: { from: number; to: number } | null }

export const setLiveCommentThreads = StateEffect.define<LiveCommentThread[]>()
export const setLiveCommentComposer = StateEffect.define<{ from: number; to: number } | null>()
export const COMPOSER_KEY = "composer"

/** Portal containers of one live view, cached by key; their size changes re-measure the view. */
export class LiveCommentHost {
  private containers = new Map<string, HTMLElement>()
  private heights = new Map<string, number>()
  private observer: ResizeObserver | null = null
  view: EditorView | null = null
  /** Called after each document change of the view (LiveComments re-sends anchors that waited for it). */
  onDocChange: (() => void) | null = null
  container(key: string): HTMLElement {
    let el = this.containers.get(key)
    if (!el) {
      el = document.createElement("div")
      el.className = "cm-live-comment"; el.dataset.commentKey = key; el.setAttribute("data-live-widget", "")
      el.contentEditable = "false"
      this.containers.set(key, el)
      this.observer ??= typeof ResizeObserver === "function" ? new ResizeObserver(entries => {
        let changed = false
        for (const entry of entries) {
          const k = (entry.target as HTMLElement).dataset.commentKey!, h = (entry.target as HTMLElement).offsetHeight
          if (this.heights.get(k) !== h) { this.heights.set(k, h); changed = true }
        }
        if (changed && this.view?.dom.isConnected) this.view.requestMeasure()
      }) : null
      this.observer?.observe(el)
    }
    return el
  }
  height(key: string) { return this.heights.get(key) ?? -1 }
  /** Drops containers whose key is no longer shown (their portal has unmounted). */
  keep(keys: Set<string>) {
    for (const [key, el] of this.containers) if (!keys.has(key)) { this.observer?.unobserve(el); this.containers.delete(key); this.heights.delete(key) }
  }
  destroy() { this.observer?.disconnect(); this.observer = null; this.containers.clear(); this.heights.clear() }
}

class CommentBlockWidget extends WidgetType {
  constructor(readonly key: string, readonly host: LiveCommentHost) { super() }
  eq(other: CommentBlockWidget) { return other.key === this.key && other.host === this.host }
  toDOM() { return this.host.container(this.key) }
  get estimatedHeight() { return this.host.height(this.key) }
  ignoreEvent() { return true }
  /** The container is cached: never emptied when CodeMirror drops the widget. */
  destroy() {}
}

const TOGGLE_ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>'
class CommentToggleWidget extends WidgetType {
  constructor(readonly id: string) { super() }
  eq(other: CommentToggleWidget) { return other.id === this.id }
  toDOM() {
    const b = document.createElement("button")
    b.type = "button"; b.className = "text-comment-anchor-toggle"; b.dataset.threadId = this.id; b.title = "显示/隐藏评论"
    b.setAttribute("data-live-widget", ""); b.innerHTML = TOGGLE_ICON
    return b
  }
  ignoreEvent() { return true }
}
/** Icons of the anchors that end inside a block widget (table, diagram), in a row right after the block. */
class CommentToggleRowWidget extends WidgetType {
  constructor(readonly items: readonly { id: string; quote: string }[]) { super() }
  eq(other: CommentToggleRowWidget) { return other.items.length === this.items.length && other.items.every((t, i) => t.id === this.items[i].id && t.quote === this.items[i].quote) }
  toDOM() {
    const row = document.createElement("div")
    row.className = "cm-live-comment-toggles"; row.setAttribute("data-live-widget", ""); row.contentEditable = "false"
    for (const t of this.items) {
      const item = document.createElement("span"); item.className = "cm-live-comment-toggle-item"
      const b = new CommentToggleWidget(t.id).toDOM()
      const q = document.createElement("span"); q.className = "cm-live-comment-toggle-quote"
      q.textContent = t.quote.length > 16 ? t.quote.slice(0, 16) + "…" : t.quote
      item.append(b, q); row.append(item)
    }
    return row
  }
  ignoreEvent() { return true }
}

/**
 * Where an anchor's mark and icon go, given the ranges the live preview replaces with widgets or hides: an inline
 * replaced range the anchor touches only in part is taken in whole (the mark then wraps the widget); an anchor whose
 * end lies in a block replaced range gets its icon after that block (`row`: the end of the block's last line).
 */
function anchorSpots(state: EditorState, r: { from: number; to: number }) {
  let from = r.from, to = r.to, row: number | null = null, inBlock = false
  const replaced = state.field(livePreviewField, false)?.atomic
  replaced?.between(r.from, r.to, (a, b, d) => {
    if (b <= r.from || a >= r.to) return
    if (d.spec.block) { if (r.to <= b) row = state.doc.lineAt(b).to; if (a <= r.from && r.to <= b) inBlock = true; return }
    if (a < from) from = a
    if (b > to) to = b
  })
  return { from, to, row, inBlock }
}

/** End of the line after which a block widget for position `pos` goes: a table or a fenced block is one widget. */
function blockEnd(state: EditorState, pos: number) {
  let node = syntaxTree(state).resolveInner(pos, 1)
  for (let n: typeof node | null = node; n; n = n.parent) {
    if (n.parent?.name === "Document") { node = n; break }
  }
  const whole = node.parent?.name === "Document" && /^(Table|FencedCode|HTMLBlock)$/.test(node.name)
  return state.doc.lineAt(whole ? Math.min(node.to, state.doc.length) : pos).to
}

function build(state: EditorState, value: LiveCommentState, host: LiveCommentHost): DecorationSet {
  const decos: Range<Decoration>[] = [], len = state.doc.length, rows = new Map<number, { id: string; quote: string }[]>()
  let tail = 0
  for (const t of value.threads) {
    const r = t.range
    if (r && r.to > r.from) {
      const spot = anchorSpots(state, r)
      // A mark wraps a replaced range with the same ends only when inclusive there (CodeMirror puts a non-inclusive
      // replace just outside a non-inclusive mark). Inside a block widget (table, diagram) the mark draws nothing —
      // the table widget highlights cells itself — and a changing mark there would make CodeMirror re-insert the
      // block's DOM, taking focus out of a cell (code review phase 7 S5).
      if (!spot.inBlock) decos.push(Decoration.mark({ tagName: "mark", class: "text-comment-anchor", attributes: { "data-thread-id": t.id },
        inclusiveStart: spot.from < r.from, inclusiveEnd: spot.to > r.to }).range(spot.from, spot.to))
      if (spot.row === null) decos.push(Decoration.widget({ widget: new CommentToggleWidget(t.id), side: 1 }).range(spot.to))
      else { const list = rows.get(spot.row) ?? []; list.push({ id: t.id, quote: t.quote ?? state.sliceDoc(r.from, r.to) }); rows.set(spot.row, list) }
    }
    if (!t.open) continue
    if (r && r.to > r.from) decos.push(Decoration.widget({ widget: new CommentBlockWidget(t.id, host), block: true, side: 1 }).range(blockEnd(state, Math.max(r.from, r.to - 1))))
    else decos.push(Decoration.widget({ widget: new CommentBlockWidget(t.id, host), block: true, side: 10 + tail++ }).range(len))
  }
  // Below the block, before its bubbles (side 1) and the composer (side 5).
  for (const [pos, items] of rows) decos.push(Decoration.widget({ widget: new CommentToggleRowWidget(items), block: true, side: 0.5 }).range(pos))
  const c = value.composer
  if (c) decos.push(Decoration.widget({ widget: new CommentBlockWidget(COMPOSER_KEY, host), block: true, side: 5 }).range(blockEnd(state, Math.max(c.from, c.to - 1))))
  return Decoration.set(decos, true)
}

const clampRange = (r: { from: number; to: number }, len: number) => ({ from: Math.min(r.from, len), to: Math.min(r.to, len) })

/** The comments extension of one live view (comments target present). */
export function liveComments(host: LiveCommentHost): Extension {
  const field = StateField.define<{ value: LiveCommentState; decos: DecorationSet }>({
    create: state => { const value = { threads: [], composer: null }; return { value, decos: build(state, value, host) } },
    update(prev, tr) {
      let value = prev.value
      if (tr.docChanged) {
        const map = (r: { from: number; to: number }) => ({ from: tr.changes.mapPos(r.from, 1), to: tr.changes.mapPos(r.to, -1) })
        value = { threads: value.threads.map(t => t.range ? { ...t, range: map(t.range) } : t), composer: value.composer && map(value.composer) }
      }
      let set = false
      for (const e of tr.effects) {
        if (e.is(setLiveCommentThreads)) { value = { ...value, threads: e.value.map(t => t.range ? { ...t, range: clampRange(t.range, tr.state.doc.length) } : t) }; set = true }
        if (e.is(setLiveCommentComposer)) { value = { ...value, composer: e.value && clampRange(e.value, tr.state.doc.length) }; set = true }
      }
      // The syntax tree decides where block widgets go (tables, fences), and the live preview's replaced ranges
      // (they follow the cursor, e.g. a formula) where marks and icons go: rebuild when either changes too.
      if (!set && !tr.docChanged && syntaxTree(tr.state) === syntaxTree(tr.startState)
        && tr.state.field(livePreviewField, false) === tr.startState.field(livePreviewField, false)) return prev
      return { value, decos: build(tr.state, value, host) }
    },
    provide: f => EditorView.decorations.from(f, v => v.decos),
  })
  return [
    field,
    EditorView.updateListener.of(u => {
      if (host.view !== u.view) host.view = u.view
      if (u.docChanged) host.onDocChange?.()
      // Anchors inside tables are drawn by the table widget (as the old preview highlights them in cells).
      const now = u.state.field(field).value.threads, before = u.startState.field(field, false)?.value.threads
      if (now !== before || u.docChanged) setTableCommentAnchors(u.view, now.filter(t => t.range && t.range.to > t.range.from).map(t => ({ id: t.id, from: t.range!.from, to: t.range!.to })))
    }),
    EditorView.baseTheme({
      // The bubble and composer are UI, not body text (the content's serif font, pre-wrap and caret do not apply).
      ".cm-live-comment": { whiteSpace: "normal", fontFamily: "var(--font-ui, inherit)", fontSize: "14px", lineHeight: "1.5", caretColor: "auto", cursor: "auto", padding: "4px 0", userSelect: "text" },
      ".cm-live-comment:empty": { padding: "0" },
      ".cm-live-comment-toggles": { display: "flex", flexWrap: "wrap", gap: "4px 12px", padding: "2px 0", whiteSpace: "normal", fontFamily: "var(--font-ui, inherit)", fontSize: "12px", lineHeight: "18px", cursor: "auto", userSelect: "none" },
      ".cm-live-comment-toggle-item": { display: "inline-flex", alignItems: "center", color: "var(--muted-foreground)" },
      ".cm-live-comment-overlay": { position: "absolute", top: "0", left: "0", width: "0", height: "0", zIndex: "5" },
    }),
  ]
}
