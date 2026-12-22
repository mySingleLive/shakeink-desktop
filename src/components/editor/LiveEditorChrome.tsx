"use client"
/**
 * docs/630 §4.1/§4.3/§4.10: editor chrome of the Markdown live preview (MarkdownEditor `live`).
 * - No toolbar row, status bar, word or comment count (v18–v20); 「插入图表 | 代码 / 分屏 / 预览」 float in the editor's
 *   top-right corner (v20/v21), clear of the scrollbar, visible on hover / focus-within / open menu.
 * - Fixed render tree: a three-cell grid (Monaco / divider / live preview). The live preview is always mounted in the
 *   same cell and views switch by CSS only, so its undo history and selection survive (boundaries :83). Monaco mounts
 *   in the code and split views only, as before; split reconfigures the same live view read-only.
 * - Switching views carries the selection and the top source offset from the editor that was active.
 * - Desktop commands (§4.9, phase 8): the live view registers its command targets and text context adapters (body and
 *   tables, src/lib/desktop/live-commands.ts); md.find / md.replace switch to the code view and open Monaco's find.
 * - Split view (phase 5, §4.4): Monaco and the read-only live view scroll together by source position (live/split-sync.ts).
 * - Comments (phase 6, §4.5): with `comments`, anchors, bubbles, the composer and the paragraph button in the live
 *   view (live/comments.ts, live/LiveComments.tsx) and the existing Monaco comments in the code view.
 * - Selection AI and the format card (phase 7, §4.6): with `live.ai`, the text host (live/LiveSelectionAi.tsx) inside
 *   the editor root — publishers for the live preview, Monaco and the table control, the two-row card, the panel
 *   (inside the root, or `.md-live-outside` under editors lower than 300 px). While the slot holds something, the
 *   editor keeps its height and the shell grows below it, or (a parent-sized shell) the editor makes room; the slot is
 *   scrolled into view (BUG-630-05, review S1, WE-12).
 */
import dynamic from "next/dynamic"
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MutableRefObject, type ReactNode, type Ref } from "react"
import { Text } from "@codemirror/state"
import { EditorView } from "@codemirror/view"
import { cn } from "@/lib/utils"
import type { TextKind } from "@/lib/selection-ai"
import { useDesktopCommands } from "@/lib/desktop/use-command-target"
import { registerDesktopCommandTarget, desktopCommandCatalog } from "@/lib/desktop/command-runtime"
import { createLiveCommandTarget, createLiveTableCommandTarget, registerLiveTableTextContext, registerLiveTextContext } from "@/lib/desktop/live-commands"
import { useDesktopStore } from "@/stores/desktop"
import { liveEditorEscapeOwner, liveLayerEditor, runLiveEditorEscape } from "@/lib/desktop/live-escape"
import { commandScope } from "@/lib/desktop/command-scope"
import { bindingsFor, canonicalKey, capturedKey, shortcutNamespace } from "@desktop/core/shortcuts"
import { liveEditorHandle, type MarkdownEditorHandle } from "./use-editor-commands"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { DIAGRAM_TEMPLATES, type DiagramTemplate } from "./live/diagram-text"
import { LiveMarkdownView, type LiveMarkdownHandle } from "./live/LiveMarkdownView"
import { bindSplitScroll, type SplitScrollSync } from "./live/split-sync"
import { LiveCommentHost, liveComments } from "./live/comments"
import { LiveComments, type LiveCommentsData } from "./live/LiveComments"
import { CommentDraftList } from "@/components/comments/comment-drafts"
import type { SelectionCommentBridge } from "@/components/comments/selection-comment-bridge"
import { liveAiMarks } from "./live/ai-marks"
import { LiveSelectionAi } from "./live/LiveSelectionAi"
import type { MonacoMarkdownEditorProps } from "./MonacoMarkdownEditor"
import type { EditorMode } from "./MarkdownEditor"

/** MarkdownEditor `live`: opt-in live preview; `ai` enables the text selection AI (phase 7) for that content kind;
 *  `grow` follows the content height, with a minimum in pixels and optional compact field spacing. */
export interface LiveEditorOptions {
  ai?: { novelId: string; kind: TextKind }
  grow?: { min?: number; compact?: boolean }
}

type Monaco = Parameters<NonNullable<MonacoMarkdownEditorProps["onMountEditor"]>>[0]
type LiveMode = "edit" | "split" | "preview"
type Position = { anchor: number; head: number; top: number }

const MonacoMarkdownEditor = dynamic(() => import("./MonacoMarkdownEditor"), {
  ssr: false,
  loading: () => <div className="flex h-full items-center justify-center text-sm text-muted-foreground">编辑器加载中…</div>,
})

/* Icons from the approved design (v14/v16/v17). `</>` is the same shape as the format tool 行内代码. */
const ICON = {
  insert: <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="7" height="5" rx="1" /><rect x="14" y="16" width="7" height="5" rx="1" /><path d="M6.5 8v4.5a2 2 0 0 0 2 2H17.5V16" /></svg>,
  edit: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m16 18 6-6-6-6M8 6l-6 6 6 6" /></svg>,
  split: <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M12 3v18" /></svg>,
  preview: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></svg>,
}
const DIAGRAM_ICONS: Record<string, ReactNode> = {
  flowchart: <><rect x="3" y="3" width="7" height="5" rx="1" /><rect x="14" y="16" width="7" height="5" rx="1" /><path d="M6.5 8v4.5a2 2 0 0 0 2 2H17.5V16" /></>,
  sequence: <><path d="M6 3v18M18 3v18M6 8h12M18 14H6" /><path d="m15 5 3 3-3 3M9 11l-3 3 3 3" /></>,
  block: <><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 8h18M9 8v13" /></>,
  mindmap: <><circle cx="12" cy="12" r="3" /><path d="M12 9V4M12 15v5M9 12H4M15 12h5" /><circle cx="12" cy="3" r="1" /><circle cx="12" cy="21" r="1" /><circle cx="3" cy="12" r="1" /><circle cx="21" cy="12" r="1" /></>,
  timeline: <><path d="M3 12h18" /><circle cx="6" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="18" cy="12" r="2" /><path d="M6 6v4M12 14v4M18 6v4" /></>,
}
const VIEWS: { mode: LiveMode; label: string }[] = [{ mode: "edit", label: "代码" }, { mode: "split", label: "分屏" }, { mode: "preview", label: "预览" }]

export interface LiveEditorChromeProps {
  value: string
  onChange(value: string): void
  readOnly?: boolean
  placeholder?: string
  className?: string
  defaultMode?: EditorMode
  modes?: EditorMode[]
  mode?: EditorMode
  onModeChange?(mode: EditorMode): void
  focusText?: { text: string; key: number }
  live: LiveEditorOptions
  theme: "paper" | "ink"
  /** MarkdownEditorHandle on the live preview (plan §4.9: CodeMirror selection, no view switch). */
  handleRef?: Ref<MarkdownEditorHandle>
  /** Comments (phase 6): present only for editors with a comments target (MarkdownEditor `commentsTarget`). */
  comments?: LiveCommentsData
  /** The editor's comment bridge (also without comments: no openers) and the sink of its composer state (phase 7). */
  bridge?: SelectionCommentBridge
  composerSink?: MutableRefObject<SelectionCommentBridge["onComposerChange"]>
}

/** Re-review N3: scrolls the nearest overflow-y auto/scroll ancestor of `slot` just enough to show it whole, keeping its
 * top in view when it is taller than the visible area. Overflow-hidden ancestors are never scrolled. */
function revealSlot(slot: HTMLElement) {
  let scroller: HTMLElement | null = null
  for (let e = slot.parentElement; e; e = e.parentElement) {
    const y = getComputedStyle(e).overflowY
    if ((y === "auto" || y === "scroll") && e.scrollHeight > e.clientHeight) { scroller = e; break }
  }
  if (!scroller) return
  const r = slot.getBoundingClientRect(), c = scroller.getBoundingClientRect()
  const top = c.top + scroller.clientTop, bottom = top + scroller.clientHeight
  if (r.bottom > bottom) scroller.scrollTop += Math.min(r.bottom - bottom, r.top - top)
  else if (r.top < top) scroller.scrollTop -= top - r.top
}

export function LiveEditorChrome({ value, onChange, readOnly, placeholder, className, defaultMode, modes, mode: controlledMode, onModeChange, focusText, live, theme, handleRef, comments, bridge, composerSink }: LiveEditorChromeProps) {
  const [innerMode, setInnerMode] = useState<EditorMode>(defaultMode ?? "preview")
  const allowed = useCallback((m: EditorMode): m is LiveMode => m !== "review" && (!modes || modes.includes(m)), [modes])
  const requested = controlledMode ?? innerMode
  const mode: LiveMode = allowed(requested) ? requested : (modes?.find(allowed) as LiveMode | undefined) ?? "preview"
  const setMode = onModeChange ?? setInnerMode
  const rootRef = useRef<HTMLDivElement>(null)
  const liveRef = useRef<LiveMarkdownHandle>(null)
  const monacoRef = useRef<Monaco | null>(null)
  const [monaco, setMonaco] = useState<Monaco | null>(null)
  const [liveView, setLiveView] = useState<EditorView | null>(null)
  const modeRef = useRef(mode); modeRef.current = mode
  /** docs/648: a content-sized editor (live.grow): the shell keeps its own height (never pinned or shrunk by the outside slot). */
  const grow = !!live.grow
  /** Selection + top offset taken from the editor that was active, for the one that becomes active. */
  const transfer = useRef<Position | null>(null)
  const switched = useRef(false)
  const pendingInsert = useRef<DiagramTemplate | null>(null)
  /** md.find / md.replace from the live preview: run on the Monaco that the switch to the code view mounts. */
  const pendingFind = useRef<"find" | "replace" | null>(null)
  const openFind = (kind: "find" | "replace") => {
    const e = monacoRef.current
    if (e) { e.focus(); void e.getAction(kind === "find" ? "actions.find" : "editor.action.startFindReplaceAction")?.run(); return }
    if (!allowed("edit")) return
    pendingFind.current = kind; switchMode("edit")
  }
  const [menuOpen, setMenuOpen] = useState(false)

  const capture = (): Position | null => {
    if (modeRef.current === "preview") {
      const h = liveRef.current, s = h?.selection()
      return h && s ? { ...s, top: h.topOffset() } : null
    }
    const e = monacoRef.current, m = e?.getModel(), s = e?.getSelection()
    if (!e || !m || !s) return null
    return { anchor: m.getOffsetAt({ lineNumber: s.selectionStartLineNumber, column: s.selectionStartColumn }), head: m.getOffsetAt(s.getPosition()),
      top: m.getOffsetAt({ lineNumber: e.getVisibleRanges()[0]?.startLineNumber ?? 1, column: 1 }) }
  }
  const switchMode = (next: EditorMode) => {
    if (!allowed(next) || next === modeRef.current) return
    // Code ↔ split keeps the same Monaco instance; only a change between Monaco and the live preview moves positions.
    transfer.current = (modeRef.current === "preview") !== (next === "preview") ? capture() : null
    switched.current = true
    setMode(next)
  }

  /** Inserts a ```mermaid block as its own paragraph after the cursor line (design v17 `insertDiagram`). */
  const insertDiagram = (t: DiagramTemplate) => {
    const view = liveRef.current?.view()
    if (!view || view.state.readOnly) return
    const { doc, selection } = view.state, line = doc.lineAt(selection.main.head), at = line.text.trim() ? line.to : line.from
    // The block always gets a blank line on both sides, otherwise it would run into the paragraph or another fence.
    const nlBefore = /\n*$/.exec(doc.sliceString(0, at))![0].length, nlAfter = /^\n*/.exec(doc.sliceString(at))![0].length
    const lead = at === 0 ? "" : "\n".repeat(Math.max(0, 2 - nlBefore)), trail = "\n".repeat(Math.max(0, 2 - nlAfter))
    const block = "```mermaid\n" + t.source + "\n```"
    view.focus()
    // Text.of: in a CRLF document a "\n" inside an inserted string would not become a line break.
    view.dispatch({ changes: { from: at, insert: Text.of((lead + block + trail).split("\n")) }, selection: { anchor: at + lead.length + block.length + 1 },
      scrollIntoView: true, userEvent: "input.diagram" })
  }
  const chooseDiagram = (t: DiagramTemplate) => {
    setMenuOpen(false)
    // The code view cannot show the diagram: switch to the preview first, insert once it is active.
    if (modeRef.current !== "preview") { pendingInsert.current = t; switchMode("preview") } else insertDiagram(t)
    // The closing menu releases focus after this handler; give it back to the text.
    requestAnimationFrame(() => liveRef.current?.focus())
  }

  useLayoutEffect(() => {
    if (!switched.current) return
    switched.current = false
    if (mode === "preview") {
      const h = liveRef.current, view = h?.view()
      if (!h || !view) return
      view.requestMeasure()
      const t = transfer.current; transfer.current = null
      if (t) { h.setSelection(t.anchor, t.head); h.scrollToOffset(t.top, "start") }
      const insert = pendingInsert.current; pendingInsert.current = null
      if (insert) insertDiagram(insert)
      // Also after the frame: Monaco's disposal (a passive effect of the unmount) can take focus back to the body.
      h.focus(); requestAnimationFrame(() => { if (modeRef.current === "preview") h.focus() })
    } else if (monacoRef.current) monacoRef.current.focus() // code ↔ split; a fresh Monaco takes over in onMountEditor
  }, [mode]) // eslint-disable-line react-hooks/exhaustive-deps

  const onMountEditor = (e: Monaco) => {
    monacoRef.current = e; setMonaco(e)
    e.onDidDispose(() => { if (monacoRef.current === e) { monacoRef.current = null; setMonaco(null) } })
    const find = pendingFind.current; pendingFind.current = null
    if (find) requestAnimationFrame(() => { if (monacoRef.current === e) { e.focus(); void e.getAction(find === "find" ? "actions.find" : "editor.action.startFindReplaceAction")?.run() } })
    const t = transfer.current; transfer.current = null
    if (!t) return
    requestAnimationFrame(() => {
      const m = e.getModel()
      if (!m || monacoRef.current !== e) return
      const a = m.getPositionAt(t.anchor), h = m.getPositionAt(t.head)
      e.setSelection({ selectionStartLineNumber: a.lineNumber, selectionStartColumn: a.column, positionLineNumber: h.lineNumber, positionColumn: h.column })
      e.setScrollTop(e.getTopForLineNumber(m.getPositionAt(t.top).lineNumber))
      e.focus()
    })
  }

  /* 文本内定位（对话区实体芯片跳转）：选中首个匹配文本并滚动到中央（plan §4.10）。Each request (key) runs once:
     the effect also re-runs when Monaco mounts or unmounts, which must not select the old match again (review 2 M1);
     a request made while the code view's Monaco is still mounting waits for it. */
  const focusDone = useRef<number | null>(null)
  useEffect(() => {
    if (!focusText || focusDone.current === focusText.key) return
    if (modeRef.current === "preview") {
      focusDone.current = focusText.key
      const view = liveRef.current?.view(), at = view?.state.doc.toString().indexOf(focusText.text) ?? -1
      if (!view || at < 0) return
      view.dispatch({ selection: { anchor: at, head: at + focusText.text.length }, effects: EditorView.scrollIntoView(at, { y: "center" }) })
      view.focus()
      return
    }
    const model = monaco?.getModel()
    if (!monaco || !model) return
    focusDone.current = focusText.key
    const [match] = model.findMatches(focusText.text, false, false, false, null, false, 1)
    if (!match) return
    monaco.revealRangeInCenterIfOutsideViewport(match.range)
    monaco.setSelection(match.range)
    monaco.focus()
  }, [focusText, monaco])

  /* Split view (phase 5, §4.4): two-way scroll sync by source position; re-aligned when live heights change. */
  const splitSync = useRef<SplitScrollSync | null>(null)
  const splitListener = useMemo(() => EditorView.updateListener.of(u => { if (u.heightChanged || u.geometryChanged) splitSync.current?.realign() }), [])
  /* Comments (phase 6): one portal-container host per live view; the CodeMirror extension only with a target. */
  const [commentHost] = useState(() => new LiveCommentHost())
  useEffect(() => () => commentHost.destroy(), [commentHost])
  const hasComments = !!comments
  const liveExtras = useMemo(() => [splitListener, hasComments ? liveComments(commentHost) : [], live.ai ? liveAiMarks : []], [splitListener, hasComments, commentHost, !!live.ai]) // eslint-disable-line react-hooks/exhaustive-deps
  const outsideRef = useRef<HTMLDivElement>(null)
  /* BUG-630-05 / review S1: room for the outside slot (processing panel, undo bar; v18 小编辑器 "below the editor").
     - grow (`data-outside`): the caller fixed the shell's own height (伏笔 `h-40` / `h-64`, 叙事规划视角, 创作要求).
       The editor keeps the height it had (`--md-live-h`) and the shell grows, pushing the following fields down.
     - fit (`data-fit`): the shell's height comes from its parent (`h-full` in a flex or fixed box, ProseView) and the
       parent does not grow with it. Growing would only overflow the parent, so the shell keeps the caller's layout and
       the editor shrinks to make room for the slot (live.css keeps a minimum); a resize is plain CSS, nothing to go stale.
     The mode is chosen when the slot fills: grow, unless the grown shell then overflows its parent.
     WE-12: when the slot fills or grows, its scroll container scrolls just enough to show it whole (the README does
     not say; the chapter body's panel never leaves its editor). Re-review N3: only the nearest overflow-y auto/scroll
     ancestor scrolls (scrollIntoView also scrolled overflow-hidden panes, hiding their headers), never so far that
     the slot's top (the panel's title row and buttons) leaves the view; in fit mode the slot scrolls inside itself. */
  useEffect(() => {
    const root = rootRef.current, slot = outsideRef.current, shell = root?.parentElement
    if (!root || !slot || !shell) return
    let height = root.offsetHeight, slotHeight = 0
    const overflowsParent = () => {
      const parent = shell.parentElement
      if (!parent) return false
      const style = getComputedStyle(parent), box = parent.getBoundingClientRect()
      return shell.getBoundingClientRect().bottom > box.bottom - parseFloat(style.paddingBottom) - parseFloat(style.borderBottomWidth) + 1
    }
    const sync = () => {
      if (grow || !slot.childElementCount) { shell.removeAttribute("data-outside"); shell.removeAttribute("data-fit"); shell.style.removeProperty("--md-live-h"); return }
      if (shell.hasAttribute("data-outside") || shell.hasAttribute("data-fit")) return
      shell.style.setProperty("--md-live-h", `${height}px`); shell.setAttribute("data-outside", "")
      if (overflowsParent()) { shell.removeAttribute("data-outside"); shell.style.removeProperty("--md-live-h"); shell.setAttribute("data-fit", "") }
    }
    // Remembered only while the slot is empty: its content must not change the height the editor keeps.
    const resize = new ResizeObserver(() => {
      if (!slot.childElementCount) { height = root.offsetHeight; slotHeight = 0; return }
      const h = slot.offsetHeight
      // docs/648: in grow mode the editor's own height follows its content (CodeMirror replaces estimated line
      // heights as it draws more of the document), which moves the slot below it; reveal it again on every
      // resize while it holds the panel, not only when the slot itself grows.
      if (h > slotHeight + 0.5 || grow) requestAnimationFrame(() => { if (slot.childElementCount) revealSlot(slot) })
      slotHeight = h
    })
    const slotChanges = new MutationObserver(sync)
    resize.observe(root); resize.observe(slot); slotChanges.observe(slot, { childList: true }); sync()
    return () => { resize.disconnect(); slotChanges.disconnect() }
  }, [grow])
  useEffect(() => {
    const view = liveRef.current?.view()
    if (mode !== "split" || !monaco || !view) return
    const sync = bindSplitScroll(monaco, view)
    splitSync.current = sync; sync.realign()
    return () => { sync.dispose(); if (splitSync.current === sync) splitSync.current = null }
  }, [mode, monaco])

  /* Floating buttons stay clear of the scrollbar of the right-most pane (live: measured; Monaco: self-drawn). */
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const update = () => {
      let width = 0
      if (modeRef.current === "edit") width = monacoRef.current?.getLayoutInfo().verticalScrollbarWidth ?? 0
      else { const s = liveRef.current?.view()?.scrollDOM; width = s ? s.offsetWidth - s.clientWidth : 0 }
      root.style.setProperty("--md-sbw", `${width}px`)
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(root)
    const content = liveRef.current?.view()?.contentDOM
    if (content) observer.observe(content)
    const layout = monaco?.onDidLayoutChange(update)
    return () => { observer.disconnect(); layout?.dispose() }
  }, [mode, monaco])

  /* Desktop commands of the live view (plan §4.9): body and table command targets, text context adapters. */
  const findRef = useRef(openFind); findRef.current = openFind
  useEffect(() => {
    const view = liveRef.current?.view()
    if (!view) return
    const disposers = [
      registerLiveTableTextContext(view), registerLiveTextContext(view),
      registerDesktopCommandTarget(createLiveTableCommandTarget(view)),
      registerDesktopCommandTarget(createLiveCommandTarget(view, { find: kind => findRef.current(kind) })),
      // Escape for live layers outside the text (cells, cell range, card buttons): liveEditor.escape (live-escape.ts).
      registerDesktopCommandTarget({
        owner: { view, kind: "escape" },
        accepts: target => { const top = liveEditorEscapeOwner(target); return !!top && !!rootRef.current && liveLayerEditor(top.element()) === rootRef.current },
        commands: { "liveEditor.escape": { enabled: () => !!liveEditorEscapeOwner(), run: () => { runLiveEditorEscape() } } },
      }),
    ]
    /* Find keys (md.find / md.replace have Monaco bindings, so the dispatcher leaves them to the editor): the author's
       current bindings, like useSelectionAiLayer's undo binding. */
    const keydown = (event: KeyboardEvent) => {
      const bootstrap = useDesktopStore.getState().bootstrap
      if (!bootstrap || event.defaultPrevented || event.isComposing) return
      // Same targets as the menu's md.find (createLiveCommandTarget): the text (markdown scope), or a read-only view
      // (preview scope); never a cell or a card control (code review 8+3 S1/S2).
      if (commandScope(event.target as HTMLElement | null) !== (view.state.readOnly ? "preview" : "markdown")) return
      const stroke = capturedKey({ key: event.key, code: event.code, metaKey: event.metaKey, ctrlKey: event.ctrlKey, altKey: event.altKey, shiftKey: event.shiftKey, isComposing: event.isComposing, keyCode: event.keyCode, repeat: false }, bootstrap.platform)
      if (!stroke) return
      const commands = desktopCommandCatalog(bootstrap.platform), overrides = bootstrap.settings.shortcuts[shortcutNamespace(bootstrap.platform)]
      for (const [id, kind] of [["md.find", "find"], ["md.replace", "replace"]] as const) {
        const command = commands.find(c => c.id === id)
        if (command && bindingsFor(command, overrides).some(b => canonicalKey(b) === canonicalKey(stroke))) { event.preventDefault(); findRef.current(kind); return }
      }
    }
    view.contentDOM.addEventListener("keydown", keydown)
    return () => { view.contentDOM.removeEventListener("keydown", keydown); for (const dispose of disposers) dispose() }
  }, [])
  useImperativeHandle(handleRef, () => liveEditorHandle(() => liveRef.current?.view() ?? null), [])

  useDesktopCommands({
    "view.edit": { enabled: () => allowed("edit"), run: () => switchMode("edit") },
    "view.preview": { enabled: () => allowed("preview"), run: () => switchMode("preview") },
    "view.split": { enabled: () => allowed("split"), run: () => switchMode("split") },
    "editor.focus": () => { if (modeRef.current === "preview") liveRef.current?.focus(); else monacoRef.current?.focus() },
  }, rootRef)

  return (
    <div className={cn("md-live-shell", grow && "md-live-auto", live.grow?.compact && "md-live-compact", className)} style={grow ? { "--md-live-min": `${live.grow?.min ?? 0}px` } as CSSProperties : undefined}>
      <div ref={rootRef} tabIndex={-1} data-live-editor="" data-live-ai={live.ai?.kind}
        className="desktop-markdown-editor relative flex min-h-0 flex-col overflow-hidden rounded-lg border bg-editor">
        {/* Not "grid min-h-0 flex-1": tests/browser/workspace-surfaces.test.ts keys the classic split grid on that class. */}
        <div className="md-live-grid" data-view={mode}>
          <div className="md-live-cell md-live-code">
            {mode !== "preview" && <MonacoMarkdownEditor value={value} onChange={onChange} readOnly={readOnly} theme={theme} placeholder={placeholder} onMountEditor={onMountEditor} grow={grow} compact={live.grow?.compact}
              commentsEnabled={hasComments} comments={comments && { showAll: comments.showAll, readOnly, threads: comments.threads, isExpanded: comments.isExpanded,
                onToggleThread: comments.onToggleThread, onCreateComment: comments.onCreateComment, renderBubble: comments.renderBubble, bridge: comments.bridge }} />}
          </div>
          <div className="md-live-divider" />
          <div className="md-live-cell md-live-preview">
            <LiveMarkdownView ref={liveRef} value={value} onChange={onChange} readOnly={readOnly || mode === "split"} placeholder={placeholder} extensions={liveExtras} onView={setLiveView} />
            {comments && liveView && <LiveComments {...comments} view={liveView} host={commentHost} source={value} readOnly={!!readOnly || mode === "split"} />}
          </div>
        </div>
        <div className="md-float-tools" role="toolbar" aria-label="编辑器视图" data-live-widget="" data-menu-open={menuOpen || undefined}>
          {!readOnly && <>
            <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
              <DropdownMenuTrigger render={<button type="button" className="md-insert" title="插入图表" aria-label="插入图表" />}>{ICON.insert}</DropdownMenuTrigger>
              <DropdownMenuContent align="end" sideOffset={6} className="md-insert-menu" data-live-widget="" finalFocus={false}>
                {DIAGRAM_TEMPLATES.map(t => <DropdownMenuItem key={t.key} data-diagram={t.key} className="md-insert-item" onClick={() => chooseDiagram(t)}>
                  <svg viewBox="0 0 24 24" aria-hidden="true">{DIAGRAM_ICONS[t.key]}</svg><span><b>{t.name}</b><small>{t.desc}</small></span>
                </DropdownMenuItem>)}
              </DropdownMenuContent>
            </DropdownMenu>
            <span className="md-bar-sep" aria-hidden="true" />
          </>}
          <div className="md-modes">
            {VIEWS.filter(v => !modes || modes.includes(v.mode)).map(v => (
              <button key={v.mode} type="button" className="md-mode" title={v.label} aria-label={v.label} aria-pressed={mode === v.mode} onClick={() => switchMode(v.mode)}>{ICON[v.mode]}</button>
            ))}
          </div>
        </div>
        {live.ai && liveView && <LiveSelectionAi ai={live.ai} view={liveView} monaco={monaco} mode={mode} readOnly={!!readOnly} value={value} grow={grow}
          root={() => rootRef.current} outside={() => outsideRef.current} bridge={comments?.bridge ?? bridge} composerSink={composerSink} />}
      </div>
      <div ref={outsideRef} className="md-live-outside" />
      {comments && <CommentDraftList />}
    </div>
  )
}
