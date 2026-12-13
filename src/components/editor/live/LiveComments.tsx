"use client"
/**
 * docs/630 §4.5 (WYS-21): the React side of comments in the live preview (`comments.ts` holds the CodeMirror side).
 * - Bubbles (`renderBubble`) and the composer (`CommentComposer`) render through portals into the cached per-key
 *   containers of `LiveCommentHost`, inside the editor's CommentDraftProvider (drafts as in the old preview).
 * - New comments: `md.comment` (keyboard binding and menu, a command target of the editable live text) and
 *   `bridge.openers.live` (the selection card, phase 7) open the composer after the selection's last line; the
 *   paragraph button (same icon, class and position rule as CommentablePreview: 10 px into the left padding, 2 px
 *   below the paragraph top) comments the whole block (`splitMarkdownBlocks`, as the old preview). It is hidden while
 *   the composer or a text selection (the selection card) is open.
 * - Read-only (the `readOnly` prop or the split view's right pane): bubbles only, nothing new.
 * - Offsets: comments use source offsets; CodeMirror positions are converted with `eol.ts` here, at the boundary.
 *   Anchors are converted only once the view holds `source` (review phases 4–6 M2: a read-only view applies the
 *   second value of a frame one frame later); until then the extension maps the previous anchors through the edits,
 *   and the view's sync transaction triggers the conversion.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import type { EditorView } from "@codemirror/view"
import { MessageSquarePlus } from "lucide-react"
import { blockIndexAt, splitMarkdownBlocks } from "@/lib/comment-anchor"
import { selectionSnapshot } from "@/lib/comment-selection"
import { registerDesktopCommandTarget } from "@/lib/desktop/command-runtime"
import { commandScope } from "@/lib/desktop/command-scope"
import { CommentComposer } from "@/components/comments/CommentComposer"
import type { CreateCommentInput, ResolvedThread } from "@/components/comments/types"
import type { SelectionCommentBridge, SelectionCommentSnapshot } from "@/components/comments/selection-comment-bridge"
import { COMPOSER_KEY, setLiveCommentComposer, setLiveCommentThreads, type LiveCommentHost } from "./comments"
import { detectEol, fromSource, toSource } from "./eol"

export interface LiveCommentsData {
  threads: ResolvedThread[]
  showAll: boolean
  isExpanded(id: string): boolean
  onToggleThread(id: string): void
  onCreateComment(input: CreateCommentInput): Promise<void>
  renderBubble(rt: ResolvedThread): ReactNode
  bridge?: SelectionCommentBridge
}
interface LiveCommentsProps extends LiveCommentsData {
  view: EditorView
  host: LiveCommentHost
  /** The source value (comment offsets refer to it). */
  source: string
  /** The editor's readOnly prop, or the split view's read-only right pane: no new comments. */
  readOnly: boolean
}
type Composer = SelectionCommentSnapshot
/** The view's document is `source` (CodeMirror's form of it: line breaks are one character, as LiveMarkdownView). */
const holds = (view: EditorView, source: string) => view.state.sliceDoc() === source
  || (detectEol(source) === "mixed" && view.state.doc.toString() === source.replace(/\r\n?/g, "\n"))

export function LiveComments({ view, host, source, threads, showAll, isExpanded, onToggleThread, onCreateComment, renderBubble, bridge, readOnly }: LiveCommentsProps) {
  host.view = view
  const [composer, setComposer] = useState<Composer | null>(null)
  const latest = useRef({ source, readOnly, composer }); latest.current = { source, readOnly, composer }
  const lf = useCallback((offset: number) => Math.min(fromSource(latest.current.source, offset), view.state.doc.length), [view])

  /* Anchors and bubbles: after the value (and the view's document) changed, before paint. When the view does not hold
   * `source` yet, the dispatch waits for the document change that brings it (host.onDocChange). */
  const sendAnchors = useRef<() => boolean>(() => false)
  /* Code review phase 7 re-review N2: while a table cell of this view has focus, anchors are not re-sent: the field
     maps them through the typing, and a re-resolved anchor moving its bubble would make CodeMirror re-insert the
     table and take focus (and the next characters) out of the cell. They are sent once focus leaves the table. */
  const cellFocused = () => { const a = document.activeElement; return !!a && view.contentDOM.contains(a) && !!a.closest(".cm-md-table-wrap") }
  sendAnchors.current = () => {
    if (!view.dom.isConnected || !holds(view, latest.current.source) || cellFocused()) return false
    const list = threads.map(rt => ({ id: rt.thread.id, open: showAll && isExpanded(rt.thread.id), quote: rt.thread.quote ?? undefined,
      range: rt.anchor && rt.thread.quote ? { from: lf(rt.anchor.start), to: lf(rt.anchor.end) } : null }))
    view.dispatch({ effects: setLiveCommentThreads.of(list) })
    return true
  }
  const waiting = useRef(false)
  useLayoutEffect(() => { waiting.current = !sendAnchors.current() }, [view, threads, showAll, isExpanded, lf, source])
  useEffect(() => {
    host.onDocChange = () => { if (waiting.current) queueMicrotask(() => { if (waiting.current) waiting.current = !sendAnchors.current() }) }
    const out = (event: FocusEvent) => {
      const to = event.relatedTarget as Element | null
      if (!waiting.current || to?.closest?.(".cm-md-table-wrap")) return
      setTimeout(() => { if (waiting.current) waiting.current = !sendAnchors.current() }, 0)
    }
    view.contentDOM.addEventListener("focusout", out, true)
    return () => { host.onDocChange = null; view.contentDOM.removeEventListener("focusout", out, true) }
  }, [host, view])

  const close = useCallback(() => {
    setComposer(null)
    if (view.dom.isConnected) view.dispatch({ effects: setLiveCommentComposer.of(null) })
  }, [view])
  /** Opens the composer for a source-offset snapshot. The widget is placed first, so the portal's autoFocus lands. */
  const open = useCallback((snapshot: Composer) => {
    if (latest.current.readOnly || !snapshot.quote.trim()) return false
    view.dispatch({ effects: setLiveCommentComposer.of({ from: lf(snapshot.startOffset), to: lf(snapshot.endOffset) }) })
    setComposer(snapshot)
    return true
  }, [view, lf])
  useEffect(() => { if (readOnly && latest.current.composer) close() }, [readOnly, close])
  useEffect(() => () => { if (view.dom.isConnected) view.dispatch({ effects: setLiveCommentComposer.of(null) }) }, [view])

  /** The current non-empty selection as a source snapshot, or null when commenting is not possible. */
  const selection = useCallback(() => {
    const { source: src, readOnly: ro, composer: c } = latest.current
    const s = view.state.selection.main
    if (ro || c || view.state.readOnly || s.empty) return null
    const snapshot = selectionSnapshot(src, toSource(src, s.from), toSource(src, s.to))
    return snapshot.quote.trim() ? snapshot : null
  }, [view])

  /* md.comment on the editable live text (keyboard binding and the menu), like editorCommentCommand for Monaco. */
  useEffect(() => registerDesktopCommandTarget({
    owner: { view, kind: "comment" },
    accepts: target => !!target && view.dom.isConnected && view.dom.getClientRects().length > 0 && view.contentDOM.contains(target) && !target.closest("[data-live-widget]") && commandScope(target) === "markdown",
    commands: { "md.comment": { enabled: () => !!selection(), run: () => { const s = selection(); if (s) open(s) } } },
  }), [view, selection, open])

  /* The selection card (phase 7) opens the same composer. */
  useEffect(() => {
    // A read-only view (the split view's right pane) cannot open a composer: no opener, so the selection card's
    // 添加评论 is disabled there (code review phase 7 suggestion 1).
    if (!bridge || readOnly) return
    const mine = (snapshot: SelectionCommentSnapshot) => open(snapshot)
    bridge.openers.live = mine
    return () => { if (bridge.openers.live === mine) bridge.openers.live = undefined }
  }, [bridge, open, readOnly])
  useEffect(() => { bridge?.onComposerChange?.("live", !!composer) }, [bridge, composer])
  useEffect(() => () => bridge?.onComposerChange?.("live", false), [bridge])

  /* The expand / collapse icon at the anchor end (and the anchor itself in a read-only view, like the old preview). */
  useEffect(() => {
    const hit = (event: Event) => {
      const el = (event.target as HTMLElement).closest?.<HTMLElement>(".text-comment-anchor-toggle, mark.text-comment-anchor")
      if (!el || !view.contentDOM.contains(el)) return null
      return el.matches(".text-comment-anchor-toggle") || view.state.readOnly ? el.dataset.threadId ?? null : null
    }
    const down = (event: MouseEvent) => { if ((event.target as HTMLElement).closest?.(".text-comment-anchor-toggle")) event.preventDefault() }
    const click = (event: MouseEvent) => { const id = hit(event); if (id) onToggleThread(id) }
    view.contentDOM.addEventListener("mousedown", down); view.contentDOM.addEventListener("click", click)
    return () => { view.contentDOM.removeEventListener("mousedown", down); view.contentDOM.removeEventListener("click", click) }
  }, [view, onToggleThread])

  /* Paragraph button: on hover, at the paragraph's top-left (CommentablePreview blockBtn rules). */
  const blocks = useMemo(() => splitMarkdownBlocks(source), [source])
  const blocksRef = useRef(blocks); blocksRef.current = blocks
  const [overlay] = useState(() => typeof document === "undefined" ? null : Object.assign(document.createElement("div"), { className: "cm-live-comment-overlay" }))
  const [blockBtn, setBlockBtn] = useState<{ top: number; left: number; index: number } | null>(null)
  useLayoutEffect(() => {
    if (!overlay) return
    overlay.setAttribute("data-live-widget", "")
    view.scrollDOM.appendChild(overlay)
    return () => overlay.remove()
  }, [view, overlay])
  useEffect(() => {
    const scroller = view.scrollDOM
    let timer: ReturnType<typeof setTimeout> | null = null
    const clear = () => { if (timer) { clearTimeout(timer); timer = null } }
    const hideSoon = () => { clear(); timer = setTimeout(() => setBlockBtn(null), 150) }
    const move = (event: MouseEvent) => {
      const { source: src, readOnly: ro, composer: c } = latest.current
      if (ro || c || view.state.readOnly || !view.state.selection.main.empty) { clear(); setBlockBtn(null); return }
      clear()
      const target = event.target as HTMLElement
      if (target.closest('[data-testid="text-comment-block-add"]')) return // on the button itself: keep it
      if (!view.contentDOM.contains(target) || target.closest("[data-live-widget]")) { hideSoon(); return }
      const pos = view.posAtCoords({ x: event.clientX, y: event.clientY })
      const list = blocksRef.current, at = pos === null ? -1 : toSource(src, pos), index = at < 0 ? -1 : blockIndexAt(list, at)
      if (index < 0 || at > list[index].end) { hideSoon(); return }
      const rect = scroller.getBoundingClientRect(), line = view.lineBlockAt(lf(list[index].start))
      const top = view.documentTop - rect.top + scroller.scrollTop + line.top + 2
      const left = view.contentDOM.getBoundingClientRect().left - rect.left + scroller.scrollLeft + 10
      setBlockBtn(prev => prev && prev.index === index && prev.top === top && prev.left === left ? prev : { top, left, index })
    }
    scroller.addEventListener("mousemove", move); scroller.addEventListener("mouseleave", hideSoon)
    return () => { clear(); scroller.removeEventListener("mousemove", move); scroller.removeEventListener("mouseleave", hideSoon) }
  }, [view, lf])
  useEffect(() => { if (composer || readOnly) setBlockBtn(null) }, [composer, readOnly])
  const openBlock = () => {
    const block = blockBtn ? blocks[blockBtn.index] : null
    setBlockBtn(null)
    if (!block) return
    // Same range as the old preview (CommentablePreview): a CRLF line's \r stays in the block (review phases 4–6 M3).
    open({ ...selectionSnapshot(source, block.start, block.start + block.text.length), blockIndex: blockBtn!.index })
  }

  const submit = async (content: string) => {
    if (!composer) return
    await onCreateComment({ ...composer, content })
    close()
  }

  /* Portals: one per shown bubble, plus the composer. Unused containers are dropped after the commit. */
  const shown = showAll ? threads.filter(rt => isExpanded(rt.thread.id)) : []
  const composerShown = !!composer && !readOnly
  useEffect(() => { host.keep(new Set([...shown.map(rt => rt.thread.id), ...(composerShown ? [COMPOSER_KEY] : [])])) })
  return <>
    {shown.map(rt => createPortal(<div className="my-2">{renderBubble(rt)}</div>, host.container(rt.thread.id), rt.thread.id))}
    {composerShown && createPortal(<div className="my-2" data-comment-composer>
      <CommentComposer quote={composer.quote} anchor={composer} onSubmit={submit} onCancel={close} />
    </div>, host.container(COMPOSER_KEY), COMPOSER_KEY)}
    {overlay && blockBtn && !readOnly && !composer && createPortal(
      <button type="button" className="text-comment-add-btn" data-testid="text-comment-block-add" style={{ top: blockBtn.top, left: blockBtn.left }} title="评论本段"
        onMouseDown={e => e.preventDefault()} onClick={openBlock}>
        <MessageSquarePlus size={14} />
      </button>, overlay)}
  </>
}
