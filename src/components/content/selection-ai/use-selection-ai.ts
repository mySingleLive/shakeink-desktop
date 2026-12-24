"use client"
/**
 * docs/612 §4.5: selection AI state machine for one editor. docs/630 §4.6: the host supplies the request
 * (`buildRequest`): the chapter host keeps its base version + hash and the chapter endpoint; the text host posts to
 * `/api/novels/[id]/selection-ai` with `kind` and `shape`. Stop, resume, retry and change detection are shared.
 */
import { useCallback, useEffect, useRef, useState } from "react"
import { readSSE } from "@/lib/sse"
import { DEFAULT_PICK, resultText, selectionStillMatches, type AnySelectionAiAction, type SelectionAiAction } from "@/lib/selection-ai"
import { diagramFunction, diagramProse } from "@/lib/diagram-ai"
import type { SelectionAnchor, SelectionTarget } from "@/components/editor/MarkdownEditor"
import type { ContentReceipt } from "@/lib/services/content-commit"
import { diagramSource } from "./text-replacement"

export type SelectionAiPhase = "idle" | "toolbar" | "ask" | "queued" | "running" | "stopped" | "failed" | "done" | "conflict"

export interface SelectionTask {
  action: AnySelectionAiAction
  requirement: string
  modelId: string
  effort: string | null
  /** docs/702: the chosen type of 换图表类型. */
  diagramType?: string | null
  /** Source range and text the task was started from. */
  start: number; end: number; quote: string
  baseVersion: number; baseHash: string
  attempt: number
  /** docs/630: what the selection is (text, a whole table, a cell range); absent for chapters. */
  target?: SelectionTarget
}
export interface SelectionAiState {
  phase: SelectionAiPhase
  anchor: SelectionAnchor | null
  /** Request box draft and current pick survive closing for the same selection. */
  draft: string
  pick: AnySelectionAiAction
  task: SelectionTask | null
  output: string
  thinking: string
  thinkingStartedAt: number | null
  thinkingSeconds: number | null
  error: string | null
  /** The selected source text was edited while processing. */
  changed: boolean
}
export interface SelectionReplacement { operationId: string; version: number; action: AnySelectionAiAction; at: number }

const initial: SelectionAiState = { phase: "idle", anchor: null, draft: "", pick: DEFAULT_PICK, task: null, output: "", thinking: "", thinkingStartedAt: null, thinkingSeconds: null, error: null, changed: false }
// docs/702: the same offsets in another view or of another kind of target (a diagram and the text at its offsets) are
// a different selection: the draft and the pick do not carry over.
const sameRange = (a: SelectionAnchor | null, b: SelectionAnchor | null) => !!a && !!b && a.snapshot.startOffset === b.snapshot.startOffset && a.snapshot.endOffset === b.snapshot.endOffset
  && a.view === b.view && (a.target?.type ?? "text") === (b.target?.type ?? "text")

/** One request of a task: endpoint and JSON body (docs/630 §4.6 `buildRequest`). */
export interface SelectionRequest { url: string; body: unknown }

/** The chapter host's request (docs/612, unchanged). */
export function chapterRequest(novelId: string, chapterId: string, task: SelectionTask, continuation: string): SelectionRequest {
  return { url: `/api/novels/${novelId}/chapters/${chapterId}/selection-ai`,
    body: { action: task.action, start: task.start, end: task.end, quote: task.quote, baseVersion: task.baseVersion, baseHash: task.baseHash,
      requirement: task.requirement || undefined, modelId: task.modelId, thinkingEffort: task.effort, ...(continuation ? { continuation } : {}) } }
}

/** docs/630 §4.6: the text host's request body (`/api/novels/[id]/selection-ai`). */
export function textRequestBody(input: { kind: string; shape: "text" | "table" | "cells" | "diagram"; action: AnySelectionAiAction; quote: string; before: string; after: string; requirement: string; modelId: string; effort: string | null; diagramType?: string | null }, continuation: string) {
  return { kind: input.kind, shape: input.shape, action: input.action, quote: input.quote, before: input.before, after: input.after,
    ...(input.requirement ? { requirement: input.requirement } : {}), ...(input.diagramType ? { diagramType: input.diagramType } : {}),
    modelId: input.modelId, thinkingEffort: input.effort, ...(continuation ? { continuation } : {}) }
}

export function useSelectionAi(options: {
  /** Endpoint and body of a request for the task (continuation: the output kept on 继续). */
  buildRequest(task: SelectionTask, continuation: string): SelectionRequest
  /** Saves pending input; resolves with the saved version and the current text. */
  flush(): Promise<{ version: number; content: string }>
  /** Latest live text for offset tracking and change detection. */
  liveText(): string
  /** Current tracked range of the processing highlight (moves with edits elsewhere). */
  trackedRange(): { start: number; end: number } | null
  hash(text: string): Promise<string>
}) {
  const [state, setState] = useState<SelectionAiState>(initial)
  const stateRef = useRef(state); stateRef.current = state
  const abortRef = useRef<AbortController | null>(null)
  const opts = useRef(options); opts.current = options
  useEffect(() => () => abortRef.current?.abort(), [])

  const update = useCallback((patch: Partial<SelectionAiState> | ((s: SelectionAiState) => Partial<SelectionAiState>)) =>
    setState(s => ({ ...s, ...(typeof patch === "function" ? patch(s) : patch) })), [])

  /**
   * A settled selection from the editor (null when it collapses). docs/701: returns whether the layer took it — false
   * while a task is processing (the panel owns the editor) and for a null selection outside the toolbar phase.
   */
  const onSelection = useCallback((anchor: SelectionAnchor | null) => {
    const s = stateRef.current
    if (["queued", "running", "stopped", "failed", "done", "conflict"].includes(s.phase)) return false
    if (!anchor) { if (s.phase !== "toolbar") return false; update({ phase: "idle", anchor: null }); return true }
    const keep = sameRange(anchor, s.anchor)
    // docs/702: a diagram's request box opens on 按要求修改; a new text selection goes back to the default pick.
    update({ phase: "toolbar", anchor, ...(keep ? {} : { draft: "" }), pick: anchor.target?.type === "diagram" ? "ask" : keep ? s.pick : DEFAULT_PICK })
    return true
  }, [update])

  const close = useCallback(() => { abortRef.current?.abort(); abortRef.current = null; setState(s => ({ ...initial, draft: s.draft, pick: s.pick, anchor: null })) }, [])

  const stream = useCallback(async (task: SelectionTask, continuation: string) => {
    abortRef.current?.abort()
    const abort = new AbortController(); abortRef.current = abort
    update({ phase: "queued", task, error: null, ...(continuation ? {} : { output: "", thinking: "", thinkingStartedAt: null, thinkingSeconds: null }) })
    let output = continuation, finish: string | null = null
    try {
      const request = opts.current.buildRequest(task, continuation)
      const res = await fetch(request.url, { method: "POST", headers: { "Content-Type": "application/json" }, signal: abort.signal, body: JSON.stringify(request.body) })
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => null) as { error?: string } | null
        throw new Error(data?.error ?? "生成失败，请稍后重试")
      }
      for await (const event of readSSE(res.body)) {
        if (abort.signal.aborted) return
        const data = (event.data ?? {}) as { delta?: string; finishReason?: string; message?: string }
        if (event.type === "queued") update({ phase: "queued" })
        else if (event.type === "reasoning-delta") update(s => ({ phase: "running", thinking: s.thinking + (data.delta ?? ""), thinkingStartedAt: s.thinkingStartedAt ?? Date.now() }))
        else if (event.type === "text-delta") { output += data.delta ?? ""; const text = output; update(s => ({ phase: "running", output: text, thinkingSeconds: s.thinkingStartedAt && s.thinkingSeconds === null ? Math.max(1, Math.round((Date.now() - s.thinkingStartedAt) / 1000)) : s.thinkingSeconds })) }
        else if (event.type === "done") finish = data.finishReason ?? "unknown"
        else if (event.type === "error") throw new Error(data.message ?? "生成失败，请稍后重试")
      }
      if (abort.signal.aborted) return
      if (finish === "stop" && output.trim()) update({ phase: "done" })
      else update({ phase: "failed", error: finish === "length" ? "输出达到长度上限，未完整结束" : output.trim() ? "生成未正常结束" : "没有收到生成内容" })
    } catch (error) {
      if (abort.signal.aborted) return
      update({ phase: "failed", error: error instanceof Error ? error.message : "生成失败，请稍后重试" })
    } finally { if (abortRef.current === abort) abortRef.current = null }
  }, [update])

  /** Starts a function from the toolbar, menu or request box (docs/630: or for `anchor`, the table card's target). */
  const start = useCallback(async (action: AnySelectionAiAction, model: { modelId: string; effort: string | null }, requirement: string, explicit?: SelectionAnchor, diagramType?: string | null) => {
    if (explicit) { stateRef.current = { ...stateRef.current, anchor: explicit }; update({ anchor: explicit }) }
    const anchor = stateRef.current.anchor
    if (!anchor) return
    const { version, content } = await opts.current.flush()
    if (stateRef.current.anchor !== anchor) return // closed or reselected while saving (code review)
    const { startOffset: start, endOffset: end, quote } = anchor.snapshot
    if (!selectionStillMatches(content, start, end, quote)) { update({ phase: "idle", anchor: null }); throw new Error("正文已变化，请重新框选") }
    const task: SelectionTask = { action, requirement, modelId: model.modelId, effort: model.effort, start, end, quote, baseVersion: version, baseHash: await opts.current.hash(content), attempt: 1, ...(anchor.target ? { target: anchor.target } : {}), ...(diagramType ? { diagramType } : {}) }
    update({ changed: false, pick: action })
    await stream(task, "")
  }, [stream, update])

  const stop = useCallback(() => { abortRef.current?.abort(); abortRef.current = null; update({ phase: "stopped" }) }, [update])
  const resume = useCallback(() => { const s = stateRef.current; if (s.task) void stream(s.task, s.output) }, [stream])
  const retry = useCallback(() => { const s = stateRef.current; if (s.task) void stream({ ...s.task, attempt: s.task.attempt + 1 }, "") }, [stream])

  /** Re-check whether the selected source text is still intact (called on every editor change). */
  const checkChanged = useCallback(() => {
    const s = stateRef.current
    if (!s.task || !["queued", "running", "stopped", "failed", "done"].includes(s.phase)) return
    const range = opts.current.trackedRange() ?? { start: s.task.start, end: s.task.end }
    const intact = selectionStillMatches(opts.current.liveText(), range.start, range.end, s.task.quote)
    if (intact === s.changed) update({ changed: !intact })
  }, [update])

  /** Text written in place of the selection on 替换. docs/701: a diagram's result is the complete source the model
   *  returned (续写 is not appended to the original, as it is for plain text). */
  const replacementText = () => {
    const s = stateRef.current
    if (!s.task) return ""
    if (s.task.target?.type !== "diagram") return resultText(s.task.action as SelectionAiAction, s.task.quote, s.output)
    return diagramFunction(s.task.action).result === "text" ? diagramProse(s.output) ?? s.output : diagramSource(s.output) ?? s.output
  }

  return { state, update, onSelection, close, start, stop, resume, retry, checkChanged, replacementText }
}

export type SelectionAiController = ReturnType<typeof useSelectionAi>

/** POST helpers (plain fetch: these endpoints must never be staged). */
export async function postSelection<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
  const data = await res.json().catch(() => null) as (T & { error?: string; code?: string }) | null
  if (!res.ok) { const error = new Error(data?.error ?? "操作失败") as Error & { code?: string; status?: number }; error.code = data?.code; error.status = res.status; throw error }
  return data as T
}
export type CommitResult = { receipt: ContentReceipt; content: string }
