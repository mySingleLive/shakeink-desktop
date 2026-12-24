"use client"
/**
 * docs/612 §4.5: wires the selection AI state machine into the chapter editor — toolbar/request box placement,
 * the bottom panel, replace / undo commits, Escape ownership, Cmd/Ctrl+Z undo in Monaco, comment hand-off.
 * docs/630 §4.6: a second host type for Markdown text editors (`TextSelectionHost`, wired by LiveEditorChrome):
 * requests go to `/api/novels/[id]/selection-ai` with `kind` and `shape`; 替换 is a source-level edit in the editable
 * editor (no server commit, no version history); the undo bar and ⌘Z share one decision (`undoNeedsTakeover` /
 * `undoReplacement`); the two-row card (`SelectionToolbar` with `formatRow`), the table card's AI row (`aiRowFor`),
 * the panel in `panelHost`, and the live Escape stack. The chapter host behaves as before (`ChapterSelectionHost`).
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { toast } from "sonner"
import type { editor as MonacoEditor } from "monaco-editor"
import { useChatStore } from "@/stores/chat"
import { useChatModels } from "@/components/chat/use-chat-models"
import { useDesktopCommands } from "@/lib/desktop/use-command-target"
import { registerSelectionAiEscape } from "@/lib/desktop/selection-ai-escape"
import { liveSelectionAiEscapeAllowed, registerLiveLayer } from "@/lib/desktop/live-escape"
import { setMonacoUndoOverride } from "@/lib/desktop/monaco-commands"
import { useDesktopStore } from "@/stores/desktop"
import { desktopCommandCatalog } from "@/lib/desktop/command-runtime"
import { bindingsFor } from "@desktop/core/shortcuts"
import { browserTextHash } from "@/lib/text-baseline"
import { actionInfo, applyReplacement, DEFAULT_PICK, overLimit, selectionContext, toolbarPlacement, type AnySelectionAiAction, type Box, type SelectionAiAction, type TextKind } from "@/lib/selection-ai"
import { diagramContract, diagramFunction, diagramKindKey, diagramKindName, diagramSummary, DIAGRAM_AI_FUNCTIONS } from "@/lib/diagram-ai"
import { registerFloatingLayer } from "@/lib/desktop/floating-layers"
import type { SelectionActions, SelectionAnchor, SelectionTarget } from "@/components/editor/MarkdownEditor"
import type { SelectionCommentBridge } from "@/components/comments/selection-comment-bridge"
import type { ContentReceipt } from "@/lib/services/content-commit"
import { diagramWrite, textReplacement } from "./text-replacement"
import { SelectionToolbar } from "./SelectionToolbar"
import { DiagramToolbar } from "./DiagramAiRow"
import type { SelectionAiRowProps } from "./SelectionAiRow"
import { SelectionRequestBox, type RequestModel } from "./SelectionRequestBox"
import { SelectionAiPanel, SelectionUndoBar, type DiagramPanel } from "./SelectionAiPanel"
import { chapterRequest, postSelection, textRequestBody, useSelectionAi, type CommitResult, type SelectionTask } from "./use-selection-ai"

const NO_MODEL = "请先在 设置 → 模型 中添加模型"
const TOO_LONG = "选中文字超过 1 万字，请缩小范围"
const CHANGED = "选中原文已改动，无法直接替换"
const MISMATCH = "结果的行列与所选单元格不一致，无法替换"
const TABLE_MISMATCH = "结果不是与原表同列数的完整表格，无法替换"
const DIAGRAM_MISMATCH = "结果不是一段完整的图表源码，无法替换"
const TEXT_MISMATCH = "结果不是一段文字，无法替换"
const SAME = "生成结果与原文相同"
const CHECKING = "正在检查结果…"
const EDITED = "替换后内容已改动，请用撤销键逐步撤销"
const BUSY = "正在处理当前 AI 修改，请先完成或放弃"
/** docs/641: the app's own bounds (the renderer viewport) — the only thing that clamps a toolbar wider than its pane. */
const appBounds = (): Box => ({ left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight })

/** The chapter content panel (docs/612): server commits, version history. */
export interface ChapterSelectionHost {
  kind?: "chapter"
  novelId: string
  chapterId: string
  /** Whole-chapter generation or another blocking state. */
  disabled: boolean
  /** Saves pending input; resolves with the saved version and text. */
  flush(): Promise<{ version: number; content: string }>
  liveText(): string
  /** Pause autosave around a server commit and apply the receipt (ChapterContentPanel.receiveCommit). */
  beforeCommit(): { expectedVersion: number; localRevision: number; content: string }
  applyCommit(receipt: ContentReceipt, content: string, boundary: { expectedVersion: number; localRevision: number; content: string }): void
  commitFailed(): void
  /** Autosave revision counter; changes on every local edit. */
  revision(): number
  /** Called with history entries created by a replace/undo (for the version history fresh-row hint). */
  onHistory(versions: number[]): void
}

/** docs/630 §4.6: a Markdown text editor (world description, settings, foreshadows, planning, prose). */
export interface TextSelectionHost {
  kind: "text"
  novelId: string
  textKind: TextKind
  disabled: boolean
  /** Current source of the editable editor (CRLF kept). */
  liveText(): string
  /** Changes on every edit (the text itself serves). */
  revision(): string | number
  /** Source-level replacement in the editable editor as one undoable edit; false when no editor can take it. */
  applyReplacement(range: { start: number; end: number }, text: string, target?: SelectionTarget): boolean
  /** Whether an undo arriving at `receiver` must be taken over (it is not the edit's own editor, or not its top). */
  undoNeedsTakeover(receiver: "live" | "monaco"): boolean
  /** Undoes the last replacement (native undo when still on top, else the source-level reverse). */
  undoReplacement(): "ok" | "changed"
  /** docs/701: refuses a result for a reason only this host can tell (a diagram's source must parse); null when it
   *  may be written. Called once per finished result, before 替换 can be pressed. */
  validateReplacement?(task: SelectionTask, text: string): Promise<string | null>
  /** docs/702: the selected diagram's card shows a syntax error (修复语法 is offered then). */
  diagramBroken?(): boolean
}

export type SelectionHost = ChapterSelectionHost | TextSelectionHost

export interface SelectionLayerOptions {
  /** The editor root (`.desktop-markdown-editor`); the classic chrome infers it from the layer's own position. */
  root(): HTMLElement | null
  /** Where the processing panel and the undo bar mount (inside the root, or the slot below small editors). */
  panelHost?(): HTMLElement | null
  /** The editor's comment bridge (openers for 添加评论); the layer receives its composer state via `onComposerChange`. */
  bridge?: SelectionCommentBridge
  /** docs/701: the layer stopped showing its anchor (closed, or replaced by another selection); not called while a
   *  task is processing. The host drops the mark on its selected diagram card. */
  onRelease?(): void
}

const isText = (host: SelectionHost): host is TextSelectionHost => host.kind === "text"
/** docs/702: the function's name as the panel and the undo bar show it. */
const taskName = (task: SelectionTask) => task.target?.type === "diagram" ? diagramFunction(task.action).name : actionInfo(task.action as SelectionAiAction).name
/** docs/702: the functions a diagram's request box lists (换图表类型 and 修复语法 are not in it). */
const DIAGRAM_BOX_ACTIONS = DIAGRAM_AI_FUNCTIONS.filter(f => f.box).map(f => ({ key: f.key, name: f.name, desc: f.boxDesc }))

export { textReplacement } from "./text-replacement"

export function useSelectionAiLayer(host: SelectionHost, options?: SelectionLayerOptions) {
  const hostRef = useRef(host); hostRef.current = host
  const optionsRef = useRef(options); optionsRef.current = options
  const text = isText(host)
  const monacoRef = useRef<MonacoEditor.IStandaloneCodeEditor | null>(null)
  const decorations = useRef<MonacoEditor.IEditorDecorationsCollection | null>(null)
  /* preview-only offset tracking: shift the task range by edits outside it (Monaco decorations do this themselves) */
  const previewRange = useRef<{ start: number; end: number } | null>(null)
  const lastText = useRef<string | null>(null)
  const [editorEpoch, setEditorEpoch] = useState(0)
  const ai = useSelectionAi({
    buildRequest: (task, continuation) => {
      const h = hostRef.current
      if (!isText(h)) return chapterRequest(h.novelId, h.chapterId, task, continuation)
      const source = h.liveText(), r = trackedRange() ?? { start: task.start, end: task.end }, context = selectionContext(source, r.start, r.end), t = task.target
      return { url: `/api/novels/${h.novelId}/selection-ai`, body: textRequestBody({ kind: h.textKind, shape: t?.type ?? "text", action: task.action,
        quote: t?.type === "cells" ? t.rows : task.quote, before: context.before, after: context.after, requirement: task.requirement, modelId: task.modelId, effort: task.effort, diagramType: task.diagramType }, continuation) }
    },
    flush: () => { const h = hostRef.current; return isText(h) ? Promise.resolve({ version: 0, content: h.liveText() }) : h.flush() },
    liveText: () => hostRef.current.liveText(),
    trackedRange: () => trackedRange(),
    hash: content => isText(hostRef.current) ? Promise.resolve("") : browserTextHash(content),
  })
  const { state } = ai
  /** docs/701: every close tells the host its anchor is gone (the mark on a selected diagram card goes with it). */
  const close = useCallback(() => { ai.close(); optionsRef.current?.onRelease?.() }, [ai])
  const blockedRef = useRef<string | null>(null)
  const [composers, setComposers] = useState({ edit: false, preview: false, live: false })
  const composerOpen = composers.edit || composers.preview || composers.live
  const [replacing, setReplacing] = useState(false)
  const [undoable, setUndoable] = useState<{ operationId: string; version: number; action: AnySelectionAiAction; name: string; revision: number | string } | null>(null)
  const [tick, setTick] = useState(0)
  const toolbarRef = useRef<HTMLDivElement>(null), requestRef = useRef<HTMLDivElement>(null), panelRef = useRef<HTMLDivElement>(null)
  const toolbarSize = useRef({ width: 0, height: 0 })
  const mentionOpen = useRef(false)
  const rootRef = useRef<HTMLElement | null>(null)
  // docs/630: the text host's chrome names its root (the classic chrome infers it from the layer's position).
  if (options) rootRef.current = options.root()

  /* model: default to the chat's current choice; this request only */
  const chatChoice = useChatStore(s => s.modelChoice)
  const { data: models } = useChatModels()
  const [model, setModel] = useState<RequestModel>({ modelId: chatChoice.modelId, effort: chatChoice.effort })
  useEffect(() => { if (state.phase === "idle") setModel({ modelId: chatChoice.modelId, effort: chatChoice.effort }) }, [chatChoice.modelId, chatChoice.effort, state.phase])
  // A failed or malformed /api/models response must never break the manuscript panel.
  const modelList = Array.isArray(models?.models) ? models.models : []
  const usableModel = modelList.find(m => m.id === model.modelId) ?? null
  const hasModel = modelList.length > 0
  const quote = state.anchor?.snapshot.quote ?? ""
  const blockedReason = !hasModel || !usableModel ? NO_MODEL : overLimit(quote) ? TOO_LONG : null

  /* processing range tracked through edits elsewhere: Monaco decoration when available, else the task offsets */
  const processing = ["queued", "running", "stopped", "failed", "done", "conflict"].includes(state.phase)
  const trackedRange = () => {
    const task = ai.state.task
    if (!task) return null
    const model = monacoRef.current?.getModel(), range = decorations.current?.getRange(0)
    if (model && range) return { start: model.getOffsetAt(range.getStartPosition()), end: model.getOffsetAt(range.getEndPosition()) }
    return previewRange.current ?? { start: task.start, end: task.end }
  }
  useEffect(() => {
    const instance = monacoRef.current, model = instance?.getModel(), task = state.task
    decorations.current?.clear(); decorations.current = null
    if (!instance || !model || !task || !processing) return
    const seed = previewRange.current ?? { start: task.start, end: task.end }
    const a = model.getPositionAt(seed.start), b = model.getPositionAt(seed.end)
    decorations.current = instance.createDecorationsCollection([{ range: { startLineNumber: a.lineNumber, startColumn: a.column, endLineNumber: b.lineNumber, endColumn: b.column }, options: { inlineClassName: "selection-ai-range", stickiness: 1 } }])
    return () => { decorations.current?.clear(); decorations.current = null }
    // Created once per task (and editor). Edits elsewhere move the decoration; re-creating it on every edit (tick)
    // would snap it back to the original offsets (code review blocker 1).
  }, [processing, state.task?.start, state.task?.end, state.task?.quote, editorEpoch]) // eslint-disable-line react-hooks/exhaustive-deps

  /* close conditions (product §2.4) and disabled states (§2.1) */
  useEffect(() => { if ((host.disabled || composerOpen) && (state.phase === "toolbar" || state.phase === "ask")) close() }, [host.disabled, composerOpen]) // eslint-disable-line react-hooks/exhaustive-deps
  /* leaving the chapter (unmount) aborts; handled by useSelectionAi cleanup */
  /* a press outside the toolbar/request box (and their menus) closes them; a new drag reopens on mouseup (product §2.4, §3) */
  useEffect(() => {
    if (state.phase !== "toolbar" && state.phase !== "ask") return
    const down = (event: MouseEvent) => {
      const target = event.target as Element | null
      if (target?.closest('[data-selection-ai-layer],[role="menu"],[data-slot="dropdown-menu-content"],[data-testid="mention-popup"]')) return
      close()
    }
    document.addEventListener("mousedown", down, true)
    return () => document.removeEventListener("mousedown", down, true)
  }, [state.phase, ai])
  /* the request box scrolls the manuscript at most once per opening (plan §4.4) */
  const scrolledFor = useRef<object | null>(null)

  /* undo bar: 10 s, or until the author edits */
  useEffect(() => {
    if (!undoable) return
    const timer = setTimeout(() => setUndoable(null), 10000)
    return () => clearTimeout(timer)
  }, [undoable])
  const undoContext = useRef<MonacoEditor.IContextKey<boolean> | null>(null)
  /* The default Cmd/Ctrl+Z hook applies only while text.undo is still bound to it (rebinding is honoured by the
   * desktop command path through setMonacoUndoOverride). */
  const defaultUndoBound = () => {
    const boot = useDesktopStore.getState().bootstrap
    if (!boot) return true
    const command = desktopCommandCatalog(boot.platform).find(c => c.id === "text.undo")
    const keys = command ? bindingsFor(command, boot.settings.shortcuts[boot.platform] ?? {}) : []
    return keys.some(k => /^(Cmd|Ctrl)\+Z$/i.test(k))
  }
  /* docs/630: in a text editor Monaco's ⌘Z is taken over only when the replacement is not its own top edit. */
  const monacoTakeover = () => { const h = hostRef.current; return !isText(h) || h.undoNeedsTakeover("monaco") }
  useEffect(() => { undoContext.current?.set(!!undoable && defaultUndoBound() && monacoTakeover()) }, [undoable, editorEpoch]) // eslint-disable-line react-hooks/exhaustive-deps

  const onComposerChange = useCallback((view: "edit" | "preview" | "live", open: boolean) => setComposers(c => c[view] === open ? c : { ...c, [view]: open }), [])
  const ownBridge = useMemo<SelectionCommentBridge>(() => ({ openers: {}, hideSelectionButton: true, onComposerChange }), [onComposerChange])
  const bridge = options?.bridge ?? ownBridge

  /* ---- actions ---- */
  const run = useCallback((action: AnySelectionAiAction, requirement = "", anchor?: SelectionAnchor, diagramType?: string | null) => {
    const blocked = anchor ? (!hasModel || !usableModel ? NO_MODEL : overLimit(anchor.snapshot.quote) ? TOO_LONG : null) : blockedReason
    if (blocked) { toast.error(blocked); return }
    // docs/702: 按要求修改 needs a written requirement (the request box says so; the service refuses it too).
    if (action === "ask" && !requirement.trim()) return
    setUndoable(null)
    void ai.start(action, { modelId: model.modelId!, effort: model.effort }, requirement, anchor, diagramType).catch(error => toast.error(error instanceof Error ? error.message : "无法开始 AI 修改"))
  }, [ai, blockedReason, model, hasModel, usableModel])

  const replacingRef = useRef(false)
  const replace = useCallback(async () => {
    const task = ai.state.task
    if (!task || replacingRef.current) return
    replacingRef.current = true; setReplacing(true)
    const h = hostRef.current
    if (isText(h)) {
      // docs/630 §4.6: checked against the tracked range, then one source-level edit in the editable editor.
      try {
        const source = h.liveText(), range = trackedRange() ?? { start: task.start, end: task.end }
        if (source.slice(range.start, range.end) !== task.quote) { ai.update({ phase: "conflict" }); return }
        const replacement = textReplacement(task, ai.state.output, source)
        if (replacement === null || blockedRef.current) return
        // docs/702: a diagram writes where its function says (the block's source, the whole block, or after the block).
        const plan = task.target?.type === "diagram" ? diagramWrite(task, ai.state.output, source, range) : { start: range.start, end: range.end, text: replacement }
        if (!plan) { ai.update({ phase: "conflict" }); return }
        // The result stays in the panel when no editor can take it (code review phase 7 suggestion 4).
        if (!h.applyReplacement({ start: plan.start, end: plan.end }, plan.text, task.target)) { toast.error("替换失败，请重试"); return }
        close()
        flash(plan.start, plan.start + plan.text.length)
        setUndoable({ operationId: "", version: 0, action: task.action, name: taskName(task), revision: h.revision() })
      } finally { replacingRef.current = false; setReplacing(false) }
      return
    }
    try {
      await (hostRef.current as ChapterSelectionHost).flush()
      const text = hostRef.current.liveText()
      const range = trackedRange() ?? { start: task.start, end: task.end }
      if (text.slice(range.start, range.end) !== task.quote) { ai.update({ phase: "conflict" }); return }
      const chapter = hostRef.current as ChapterSelectionHost
      const boundary = chapter.beforeCommit()
      const replacement = ai.replacementText()
      const operationId = crypto.randomUUID()
      let result: CommitResult
      try {
        result = await postSelection<CommitResult>(`/api/novels/${task && chapter.novelId}/chapters/${chapter.chapterId}/selection-ai/commit`, {
          action: task.action, start: range.start, end: range.end, quote: task.quote, replacement,
          expectedVersion: boundary.expectedVersion, expectedContentHash: await browserTextHash(text), operationId })
      } catch (error) {
        const code = (error as { code?: string }).code
        if (code === "SELECTION_CHANGED" || code === "VERSION_CONFLICT" || code === "CONTENT_HASH_CONFLICT") { if (ai.state.task) ai.update({ phase: "conflict" }); chapter.commitFailed(); return }
        chapter.commitFailed(); throw error
      }
      chapter.applyCommit(result.receipt, result.content, boundary)
      chapter.onHistory([result.receipt.version - 1, result.receipt.version])
      const at = range.start, len = replacement.length
      ai.close()
      // flash the new text once and bring it into view; arm undo after the receipt is applied (review N5)
      requestAnimationFrame(() => {
        flash(at, at + len)
        setUndoable({ operationId, version: result.receipt.version, action: task.action, name: actionInfo(task.action as SelectionAiAction).name, revision: chapter.revision() })
      })
    } catch (error) { toast.error(error instanceof Error ? error.message : "替换失败，请重试") }
    finally { replacingRef.current = false; setReplacing(false) }
  }, [ai]) // eslint-disable-line react-hooks/exhaustive-deps

  const undo = useCallback(async () => {
    const target = undoable
    if (!target) return
    setUndoable(null)
    const h = hostRef.current
    if (isText(h)) {
      // docs/630 §4.6 撤销: one decision for the bar, ⌘Z and the menu (TextSelectionHost.undoReplacement).
      if (h.undoReplacement() === "changed") toast.error(EDITED)
      return
    }
    const chapter = () => hostRef.current as ChapterSelectionHost
    let paused = false
    try {
      await chapter().flush()
      const boundary = chapter().beforeCommit(); paused = true
      const result = await postSelection<CommitResult>(`/api/novels/${chapter().novelId}/chapters/${chapter().chapterId}/selection-ai/undo`, { replacementOperationId: target.operationId, expectedVersion: boundary.expectedVersion, operationId: crypto.randomUUID() })
      paused = false
      chapter().applyCommit(result.receipt, result.content, boundary)
      chapter().onHistory([result.receipt.version])
      toast.success("已撤销")
    } catch (error) {
      // Resume only the pause this undo took; a pause owned by a conflict or comparison stays (code review 2).
      if (paused) chapter().commitFailed()
      toast.error(error instanceof Error ? error.message : "撤销失败")
    }
  }, [undoable])
  const undoRef = useRef(undo); undoRef.current = undo

  /* an edit after the replacement ends the undo offer (product §6.2) */
  const onEdited = useCallback(() => {
    setUndoable(u => u && hostRef.current.revision() !== u.revision ? null : u)
    // Move the text-diff tracker by the edit's common prefix/suffix; Monaco's decoration (when mounted) is preferred.
    const text = hostRef.current.liveText(), before = lastText.current, range = previewRange.current
    // Always tracked (also while Monaco is mounted) so a later view switch, which drops the decoration, keeps the range.
    if (range && before !== null) {
      let a = 0; while (a < before.length && a < text.length && before[a] === text[a]) a++
      let b = 0; while (b < before.length - a && b < text.length - a && before[before.length - 1 - b] === text[text.length - 1 - b]) b++
      const delta = text.length - before.length, editEnd = before.length - b
      if (editEnd <= range.start) previewRange.current = { start: range.start + delta, end: range.end + delta }
      else if (a >= range.end) { /* after the selection: unchanged */ }
      else previewRange.current = { start: range.start, end: Math.max(range.start, range.end + delta) }
    }
    lastText.current = text
    ai.checkChanged()
    setTick(t => t + 1)
  }, [ai])
  /* reset preview tracking when a task starts or ends */
  useEffect(() => {
    if (processing && state.task) { previewRange.current = { start: state.task.start, end: state.task.end }; lastText.current = hostRef.current.liveText() }
    else { previewRange.current = null; lastText.current = null }
  }, [processing, state.task?.start, state.task?.end]) // eslint-disable-line react-hooks/exhaustive-deps

  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [flashRange, setFlashRange] = useState<{ start: number; end: number } | null>(null)
  const flash = (start: number, end: number) => {
    setFlashRange({ start, end })
    const instance = monacoRef.current, model = instance?.getModel()
    let collection: MonacoEditor.IEditorDecorationsCollection | null = null
    if (instance && model) {
      const a = model.getPositionAt(start), b = model.getPositionAt(end)
      const range = { startLineNumber: a.lineNumber, startColumn: a.column, endLineNumber: b.lineNumber, endColumn: b.column }
      collection = instance.createDecorationsCollection([{ range, options: { inlineClassName: "selection-ai-flash" } }])
      instance.revealRangeInCenterIfOutsideViewport(range)
    } else requestAnimationFrame(() => rootRef.current?.querySelector("mark.selection-ai-flash")?.scrollIntoView({ block: "nearest" }))
    if (flashTimer.current) clearTimeout(flashTimer.current)
    flashTimer.current = setTimeout(() => { setFlashRange(null); collection?.clear() }, 1600)
  }

  /* ---- Escape owner (plan §4.7) ---- */
  const escapeLayer = useCallback(() => {
    const s = ai.state
    if (s.phase === "ask") {
      const anchor = s.anchor
      // docs/630: a request box opened from the table card goes back to the table, not to a text card. A diagram has
      // a floating toolbar like text, so its request box goes back to that toolbar (docs/701).
      if (anchor?.target && (anchor.target.type === "table" || anchor.target.type === "cells")) { close(); anchor.reselect(); return }
      ai.update({ phase: "toolbar" }); anchor?.reselect(); return
    }
    if (s.phase === "toolbar") {
      close()
      if (s.anchor?.view === "edit") { const editor = monacoRef.current, sel = editor?.getSelection(); if (editor && sel) editor.setPosition(sel.getEndPosition()) }
      // docs/630 §4.6: the live preview collapses its own selection to the end; the DOM selection is not removed.
      else if (s.anchor?.view === "live") s.anchor.collapse?.()
      else window.getSelection()?.removeAllRanges()
    }
  }, [ai, close])
  useEffect(() => {
    if (state.phase !== "toolbar" && state.phase !== "ask") return
    return registerSelectionAiEscape({
      root: () => rootRef.current,
      wants: () => !mentionOpen.current,
      run: () => escapeLayer(),
    })
  }, [state.phase, escapeLayer])
  /* docs/630 §4.9: in a live editor the card is a layer of the live Escape stack, below the link row and the menus;
     selectionAi.escape runs only while it is the top layer (liveEditor.escape owns the press otherwise). */
  useEffect(() => {
    if (!text || (state.phase !== "toolbar" && state.phase !== "ask")) return
    return registerLiveLayer({ kind: "selection-ai", element: () => rootRef.current, active: () => true, close: () => escapeLayer() })
  }, [text, state.phase, escapeLayer])
  useDesktopCommands({ "selectionAi.escape": { enabled: () => (ai.state.phase === "toolbar" || ai.state.phase === "ask") && !mentionOpen.current && liveSelectionAiEscapeAllowed(), run: escapeLayer } }, rootRef as React.RefObject<HTMLElement | null>)

  /* ---- Monaco: undo right after a replacement undoes it on the server (plan §4.5, review N4) ----
   * - text.undo (any binding the author chose) and the native 编辑 → 撤销 menu go through the desktop Monaco command
   *   target, which asks setMonacoUndoOverride first;
   * - the untouched default Cmd/Ctrl+Z is resolved by Monaco itself, so a context-keyed addCommand covers it, registered
   *   once per editor instance (monaco 0.56 addCommand cannot be removed). */
  const undoArmed = useRef(false)
  useEffect(() => { undoArmed.current = !!undoable }, [undoable])
  const contextKeys = useRef(new WeakMap<object, MonacoEditor.IContextKey<boolean>>())
  const onEditor = useCallback((instance: MonacoEditor.IStandaloneCodeEditor | null) => {
    const previous = monacoRef.current
    if (previous && previous !== instance) setMonacoUndoOverride(previous, null)
    monacoRef.current = instance
    if (previous !== instance) setEditorEpoch(n => n + 1) // decorations follow the live editor (view switches)
    if (!instance) { undoContext.current = null; return }
    setMonacoUndoOverride(instance, () => undoArmed.current && monacoTakeover() ? () => { void undoRef.current() } : null)
    const cached = contextKeys.current.get(instance)
    if (cached) { undoContext.current = cached; cached.set(undoArmed.current && defaultUndoBound() && monacoTakeover()); return } // code review 5
    const key = instance.createContextKey("selectionAiUndoable", false)
    contextKeys.current.set(instance, key); undoContext.current = key
    void import("monaco-editor").then(monaco => {
      if (!contextKeys.current.has(instance)) return
      instance.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyZ, () => { void undoRef.current() }, "selectionAiUndoable")
    })
  }, [])

  /* ---- placement ---- */
  const [, force] = useState(0)
  const onViewportChange = useCallback(() => force(n => n + 1), [])
  const panelHost = (el: HTMLElement | null) => { rootRef.current = optionsRef.current ? optionsRef.current.root() : el?.closest(".desktop-markdown-editor") as HTMLElement | null }
  /** docs/630 v13: the card under text selected in a table cell is left-aligned with the text. */
  const cellLeft = (anchor: SelectionAnchor) => anchor.target?.type === "text" && anchor.target.cell ? anchor.rects()[0]?.left : undefined
  /** The request box stays inside the editor root (root-relative coordinates; unchanged by docs/641). */
  const placeInRoot = (anchor: SelectionAnchor, size: { width: number; height: number }, allowScroll = false) => {
    const root = rootRef.current?.getBoundingClientRect(), view = anchor.viewport()
    if (!root || !view) return { display: "none" } as React.CSSProperties
    const once = allowScroll && scrolledFor.current !== anchor
    const p = toolbarPlacement(anchor.rects(), view, size, { allowScroll: once, align: cellLeft(anchor) })
    if (once && requestRef.current) scrolledFor.current = anchor
    if (p.scrollBy) { anchor.scrollBy(p.scrollBy); requestAnimationFrame(onViewportChange) }
    return { top: p.top - root.top, left: p.left - root.left, visibility: p.hidden ? "hidden" : "visible" } as React.CSSProperties
  }
  /**
   * docs/641: the toolbar is a floating layer (viewport coordinates). It keeps its natural width; when the pane is
   * narrower than the toolbar only the app bounds clamp it, so it leaves the editor instead of being squeezed. An
   * editor that is not shown (an inactive content tab) gets no toolbar at all.
   * docs/698: vertically the app bounds are the only reference too — the editor's own top and bottom edges never move
   * the toolbar: it stays 8px under the selection and may leave the editor, and flips above the first line only when
   * the window's bottom is reached (toolbarPlacement).
   */
  const placeFloat = (anchor: SelectionAnchor, size: { width: number; height: number }) => {
    const root = rootRef.current, view = anchor.viewport()
    if (!root || !view || !root.getClientRects().length || root.closest("[hidden],[inert]") || view.right <= view.left || view.bottom <= view.top) return { display: "none" } as React.CSSProperties
    const p = toolbarPlacement(anchor.rects(), view, size, { bounds: appBounds(), align: cellLeft(anchor) })
    return { position: "fixed", top: p.top, left: p.left, zIndex: "var(--z-selection-float, 45)", visibility: p.hidden ? "hidden" : "visible" } as React.CSSProperties
  }
  /** docs/641: the floating layer's owner editor — Escape layers, command targets and the command scope resolve through it. */
  const floatOff = useRef<(() => void) | null>(null)
  const floatRef = useCallback((el: HTMLSpanElement | null) => {
    floatOff.current?.(); floatOff.current = null
    if (el) floatOff.current = registerFloatingLayer(el, () => rootRef.current)
  }, [])
  /* docs/641: place the toolbar from its real width (measured before the first paint) and keep it on its selection. */
  useLayoutEffect(() => { if (state.phase === "toolbar") force(n => n + 1) }, [state.phase, state.anchor])
  useEffect(() => {
    if (state.phase !== "toolbar") return
    const on = () => onViewportChange()
    window.addEventListener("scroll", on, true); window.addEventListener("resize", on)
    const root = rootRef.current, observer = root && typeof ResizeObserver !== "undefined" ? new ResizeObserver(on) : null
    if (root && observer) observer.observe(root)
    // An inactive content tab hides its panel with the `hidden` attribute: follow it without waiting for a resize.
    const mutations = typeof MutationObserver === "undefined" ? null : new MutationObserver(on)
    for (let el = root; mutations && el; el = el.parentElement) mutations.observe(el, { attributes: true, attributeFilter: ["hidden", "inert"] })
    return () => { window.removeEventListener("scroll", on, true); window.removeEventListener("resize", on); observer?.disconnect(); mutations?.disconnect() }
  }, [state.phase, onViewportChange])
  const rootWidth = rootRef.current?.getBoundingClientRect().width ?? 1200
  const requestWidth = Math.min(560, rootWidth - 32)
  const requestHeight = requestRef.current?.offsetHeight ?? (state.anchor?.target?.type === "diagram" ? 440 : 380)
  const format = text ? state.anchor?.format : undefined
  /* docs/641 (code review M1): a toolbar hidden by the guard above measures 0; keep the last real measurement so the
     card is not placed from a zero width when the editor becomes visible again without a resize. */
  const measured = { width: toolbarRef.current?.offsetWidth ?? 0, height: toolbarRef.current?.offsetHeight ?? 0 }
  if (measured.width && measured.height) toolbarSize.current = measured
  const toolbarWidth = toolbarSize.current.width || 430
  const toolbarHeight = toolbarSize.current.height || (format ? 69 : 34)
  /* docs/630: the table card's targets (whole table, cells) have no text card; their row lives in the table card. */
  const textAnchor = !state.anchor?.target || state.anchor.target.type === "text" || state.anchor.target.type === "diagram"
  /* docs/701: what 替换 would write once the result is done (undefined while it is not), and the host's own verdict
     on it (a diagram's source must parse). The verdict is rendered as CHECKING until it is there, so 替换 can never
     be pressed before the check has run. */
  const written = text && state.task && state.phase === "done" ? textReplacement(state.task, state.output, host.liveText()) : undefined
  const diagramTask = text && state.task?.target?.type === "diagram" ? state.task : null
  const diagramResult = diagramTask ? diagramFunction(diagramTask.action).result : null
  // Only a diagram's source needs the host's own verdict (it must parse); prose results, text, tables and cells keep their path.
  const checker = diagramResult === "diagram" ? (host as TextSelectionHost).validateReplacement : undefined
  const checkerRef = useRef(checker); checkerRef.current = checker
  const [verdict, setVerdict] = useState<{ task: SelectionTask; output: string; reason: string | null } | null>(null)
  useEffect(() => {
    const check = checkerRef.current
    if (!check || written === undefined || written === null || !state.task) { setVerdict(null); return }
    const task = state.task, output = state.output
    let live = true
    void check(task, written).then(reason => { if (live) setVerdict({ task, output, reason }) }, () => { if (live) setVerdict({ task, output, reason: null }) })
    return () => { live = false }
  }, [state.task, state.output, written])
  const checked = !checker || written === undefined || written === null ? null
    : verdict && verdict.task === state.task && verdict.output === state.output ? verdict.reason : CHECKING
  // docs/702: did the result do what its function promises (source-level metrics; only for a result that is source).
  const contract = diagramTask && diagramResult === "diagram" && written ? diagramContract(diagramTask.action, diagramTask.quote, written, diagramTask.diagramType) : null
  const replaceBlocked = text && state.task && (state.phase === "done" || state.phase === "running" || state.phase === "queued")
    ? state.changed ? CHANGED : written === null ? (state.task.target?.type === "table" ? TABLE_MISMATCH : diagramResult === "text" ? TEXT_MISMATCH : state.task.target?.type === "diagram" ? DIAGRAM_MISMATCH : MISMATCH)
      : written !== undefined && state.task.target?.type === "diagram" && written === state.task.quote.trim() ? SAME
        : checked !== null ? checked : contract && !contract.ok ? contract.statusReason : null
    : null
  blockedRef.current = replaceBlocked
  /** docs/702: what a diagram task's panel shows: the result as a drawing or prose, its metrics line, its notes. */
  const typeChange = diagramTask?.action === "retype" ? `${diagramKindName(diagramKindKey(diagramTask.quote))} → ${diagramKindName(diagramTask.diagramType ?? null)}` : undefined
  const diagramPanel: DiagramPanel | undefined = diagramTask && diagramResult ? {
    mode: diagramResult === "text" ? (diagramTask.action === "totext" ? "totext" : "describe") : "diagram",
    written: written === undefined || written === null ? null : written.replace(/\r\n?/g, "\n"),
    original: diagramTask.quote.replace(/\r\n?/g, "\n"),
    // The metrics line waits for the syntax check: a result that does not parse shows its source and the error only.
    metrics: contract && checked === null ? {
      head: `${typeChange ? `类型 ${typeChange} · ` : ""}${contract.after.unit} ${contract.before.count} → ${contract.after.count}${typeChange ? "" : ` · 连线 ${contract.before.links} → ${contract.after.links}`}`,
      verdict: contract.verdict, ok: contract.ok,
    } : null,
    typeChange,
  } : undefined
  const diagramAnchor = state.anchor?.target?.type === "diagram"
  /** Text editors: 添加评论 shows when the editor has a comment target (an opener in either view); it is enabled only
   * where the selection's own view can open a composer (not the read-only split pane, code review phase 7 S1). */
  const hasCommentTarget = !!(bridge.openers.live || bridge.openers.edit)
  const portal = (node: React.ReactNode) => { const target = options?.panelHost?.(); return target ? createPortal(node, target) : node }

  const layer = (
    <span ref={panelHost} className="contents">
      {state.phase === "toolbar" && state.anchor && textAnchor && !host.disabled && !composerOpen && typeof document !== "undefined" && createPortal(
        <span ref={floatRef} className="contents" data-floating-owner="">
          {state.anchor.target?.type === "diagram"
            ? <DiagramToolbar toolbarRef={toolbarRef} style={placeFloat(state.anchor, { width: toolbarWidth, height: toolbarHeight })} blockedReason={blockedReason}
                kind={diagramKindKey(quote)} broken={(host as TextSelectionHost).diagramBroken?.() ?? false}
                onAsk={() => ai.update({ phase: "ask" })}
                onRun={(action, diagramType) => run(action, "", undefined, diagramType)} />
            : <SelectionToolbar toolbarRef={toolbarRef} style={placeFloat(state.anchor, { width: toolbarWidth, height: toolbarHeight })} blockedReason={blockedReason}
                formatRow={format} hideComment={text && !hasCommentTarget}
                canComment={!!bridge.openers[state.anchor.view]}
                onComment={() => { const anchor = state.anchor; if (anchor && bridge.openers[anchor.view]?.(anchor.snapshot)) close() }}
                onAsk={() => ai.update({ phase: "ask" })}
                onRun={action => run(action)} />}
        </span>, document.body)}
      {state.phase === "ask" && state.anchor && (
        <SelectionRequestBox boxRef={requestRef} novelId={host.novelId} quote={quote} draft={state.draft} onDraft={draft => ai.update({ draft })}
          pick={state.pick} onPick={pick => ai.update({ pick })} model={model} onModel={setModel} hasModel={hasModel}
          blockedReason={blockedReason} mentionOpenRef={mentionOpen}
          actions={diagramAnchor ? DIAGRAM_BOX_ACTIONS : undefined} quoteText={diagramAnchor ? diagramSummary(quote) : undefined} quoteLabel={diagramAnchor ? "图表" : undefined}
          placeholder={diagramAnchor ? "写下对图表的修改要求…" : undefined} ariaLabel={diagramAnchor ? "图表修改要求" : undefined} funcsLabel={diagramAnchor ? "图表 AI 功能" : undefined}
          style={{ ...placeInRoot(state.anchor, { width: requestWidth, height: requestHeight }, true), width: requestWidth }}
          onRun={(action, requirement) => run(action, requirement)} onClose={close} />
      )}
      {processing && state.task && portal(
        <SelectionAiPanel panelRef={panelRef} state={state} replacing={replacing} replaceBlocked={text ? replaceBlocked : undefined} name={taskName(state.task)} diagram={diagramPanel}
          whole={text && !!state.task.target && state.task.target.type !== "text" ? { original: state.task.target.type === "cells" ? state.task.target.rows : state.task.quote } : undefined}
          onStop={ai.stop} onResume={ai.resume} onRetry={ai.retry} onDiscard={close} onReplace={() => void replace()}
          onCopy={() => { const result = ai.replacementText(); void (window.desktop ? window.desktop.writeClipboardText(result) : navigator.clipboard.writeText(result)).then(() => toast.success("已复制结果"), () => toast.error("复制失败")) }} />
      )}
      {undoable && !processing && portal(<SelectionUndoBar action={undoable.name} onUndo={() => void undo()} onClose={() => setUndoable(null)} />)}
    </span>
  )

  const marks = useMemo(() => {
    const list: { start: number; end: number; className?: string }[] = []
    if (processing && state.task) list.push(trackedRange() ?? { start: state.task.start, end: state.task.end })
    if (flashRange) list.push({ ...flashRange, className: "selection-ai-flash" })
    return list
  }, [processing, state.task, tick, flashRange]) // eslint-disable-line react-hooks/exhaustive-deps

  const selectionActions: SelectionActions = {
    active: !host.disabled,
    /* docs/701: whether the anchor was taken; a taken anchor that is not a diagram releases the host's diagram card. */
    onSelection: anchor => {
      if (host.disabled || composerOpen) { if (!anchor) { ai.onSelection(null); optionsRef.current?.onRelease?.() } return false }
      const taken = ai.onSelection(anchor)
      if (taken && anchor?.target?.type !== "diagram") optionsRef.current?.onRelease?.()
      return taken
    },
    layer, bridge, marks, onViewportChange, onEditor,
  }
  const panelOffset = processing ? (state.phase === "done" || state.phase === "conflict" ? 314 : 214) : undoable ? 92 : 0

  /* docs/630 §4.6 / §4.7: the AI row of a table card. `anchor()` gives the table control's current target (text in a
     cell, a cell range, the whole table) as an anchor at click time. */
  /* While a task is processing or finished, the row can start nothing (code review phase 7 must-fix 2): the panel
     holds that task and its result, as the text card is hidden meanwhile. */
  const busyRef = useRef(processing); busyRef.current = processing
  const aiRowFor = (anchor: () => SelectionAnchor | null): SelectionAiRowProps => ({
    blockedReason: processing ? BUSY : !hasModel || !usableModel ? NO_MODEL : null, busy: processing ? BUSY : null,
    canComment: !processing && !!bridge.openers.live, hideComment: !hasCommentTarget,
    onComment: () => { const a = anchor(); if (a && !busyRef.current && bridge.openers.live?.(a.snapshot)) close() },
    onAsk: () => { const a = anchor(); if (a && !busyRef.current && !hostRef.current.disabled) ai.update({ phase: "ask", anchor: a, draft: "", pick: DEFAULT_PICK }) },
    onRun: action => { const a = anchor(); if (a && !busyRef.current && !hostRef.current.disabled) run(action, "", a) },
  })
  /* ⌘Z / 撤销 in the live preview (setLiveUndoOverride): taken over when the replacement is not its own top edit. */
  const liveUndoOverride = useCallback(() => {
    const h = hostRef.current
    return undoArmed.current && isText(h) && h.undoNeedsTakeover("live") ? () => { void undoRef.current() } : null
  }, [])
  return { selectionActions, onEdited, busy: processing, panelOffset, flashRange, replaceText: applyReplacement, aiRowFor, liveUndoOverride, onComposerChange, close: ai.close }
}
