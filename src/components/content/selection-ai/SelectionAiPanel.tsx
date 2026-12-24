"use client"
/** docs/612 §4–§6: 处理框 / 结果框 / 冲突 / 撤销条, bottom-centred over the manuscript. Shows only AI output.
 *  docs/702: a diagram task shows its result as a drawing (streaming: the source first, drawn once it has settled), a
 *  metrics line and, for the prose functions, the text with its note; `name` is the function's name. */
import { useEffect, useRef, useState } from "react"
import { ChevronDown, ChevronRight, Loader2, Play, Square, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { countChineseWords } from "@/lib/text"
import { actionInfo, isSelectionAiAction } from "@/lib/selection-ai"
import { ChatDiagram } from "@/components/chat/ChatDiagram"
import type { SelectionAiState } from "./use-selection-ai"

/** docs/702: what a diagram task's panel shows (built by the layer). */
export interface DiagramPanel {
  mode: "diagram" | "totext" | "describe"
  /** What would be written (Mermaid source or prose) when the result is structurally usable; null otherwise. */
  written: string | null
  /** The original diagram source (LF). */
  original: string
  /** The metrics line, once the syntax check has passed. */
  metrics: { head: string; verdict: string; ok: boolean } | null
  /** 「流程图 → 时序图」 for 换图表类型. */
  typeChange?: string
}

function Paragraphs({ text, className }: { text: string; className?: string }) {
  return <>{text.split(/\n{2,}|\r\n\r\n/).filter(p => p.trim()).map((p, i) => <p key={i} className={className}>{p}</p>)}</>
}

/** docs/702: the result area of a diagram task. */
function DiagramBody({ diagram, output, phase, done }: { diagram: DiagramPanel; output: string; phase: string; done: boolean }) {
  const running = phase === "running" || phase === "queued"
  if (diagram.mode === "diagram") {
    // Streaming: the source shows at once and is drawn after it has been quiet (the chat card's own rule).
    if (running) return <><ChatDiagram source={output} streaming caret /><div className="selection-ai-note">流式期间先显示源码，静默后绘制</div></>
    if (!done || !diagram.written) return <pre className="selection-ai-diagram-src">{output}</pre>
    return <>
      <ChatDiagram source={diagram.written} />
      {diagram.metrics && <div className={cn("selection-ai-metrics", !diagram.metrics.ok && "warn")}>{diagram.metrics.head} · <b>{diagram.metrics.verdict}</b></div>}
    </>
  }
  if (diagram.mode === "totext") return <>
    <Paragraphs text={diagram.written ?? output} />
    {done && diagram.written && <div className="selection-ai-note">替换后整段图表（含代码围栏）由这段文字取代，图表不再保留。</div>}
  </>
  return <>
    {done && <div className="selection-ai-note">图表保持不变，这段文字插入到图表下方另起一段。</div>}
    {done && <div className="selection-ai-diagram-thumb"><ChatDiagram source={diagram.original} /></div>}
    <Paragraphs text={diagram.written ?? output} />
  </>
}

export function SelectionAiPanel({ state, onStop, onResume, onDiscard, onRetry, onReplace, onCopy, replacing, panelRef, replaceBlocked, whole, name, diagram }: {
  state: SelectionAiState
  onStop(): void; onResume(): void; onDiscard(): void; onRetry(): void; onReplace(): void; onCopy(): void
  replacing: boolean
  panelRef: React.RefObject<HTMLDivElement | null>
  /** docs/630 §4.6 (text editors): why the finished result cannot replace the selection (original edited, cell
   * rows/columns differ); 替换 is disabled and 复制结果 offered. Absent for chapters (unchanged). */
  replaceBlocked?: string | null
  /** docs/630 (table / cells): the result is complete (also for 续写, it is not appended to the original); `original`
   * is the selected text the counts refer to (the cells' rows, not the whole table). */
  whole?: { original: string }
  /** docs/702: the function's name (a diagram's own name; the action's name otherwise). */
  name?: string
  /** docs/702: a diagram task's result area, metrics and notes. */
  diagram?: DiagramPanel
}) {
  const task = state.task!
  const info = isSelectionAiAction(task.action) ? actionInfo(task.action) : null
  const title = name ?? info?.name ?? ""
  const streamRef = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const [thinkOpen, setThinkOpen] = useState(false)
  const done = state.phase === "done" || state.phase === "conflict"
  const thinkingActive = (state.phase === "running" || state.phase === "queued") && !state.output && !!state.thinking
  useEffect(() => { setThinkOpen(thinkingActive) }, [thinkingActive])
  useEffect(() => { const el = streamRef.current; if (el && stick.current) el.scrollTop = el.scrollHeight }, [state.output, state.thinking, state.phase])

  const words = countChineseWords(state.output)
  const original = countChineseWords(whole ? whole.original : task.quote)
  const appends = task.action === "continue" && !whole
  const after = appends ? original + words : words
  const attempt = task.attempt > 1 ? ` · 第 ${task.attempt} 次` : ""
  const unchanged = done && state.output.trim() === task.quote.trim()
  /** The small print after 「{功能名}完成」. */
  const summary = diagram?.typeChange ?? (diagram?.mode === "describe" ? `图表不变 · 新增 ${words.toLocaleString()} 字` : `${attempt} · 原文 ${original.toLocaleString()} 字 → ${after.toLocaleString()} 字`)

  let status: React.ReactNode, actions: React.ReactNode
  if (state.phase === "queued" || state.phase === "running") {
    status = <span className="selection-ai-state" title={`修改要求：${task.requirement || "无"}`}><Loader2 className="size-3.5 animate-spin text-primary" aria-hidden="true" />
      {diagram ? `${title} · 生成中` : state.phase === "queued" && !state.output ? "等待中…" : `${info?.name ?? title}中`}
      {!diagram && <small>{attempt} · 已生成 {words.toLocaleString()} 字</small>}
      {state.changed && <em className="selection-ai-warn">选中原文已改动，完成后无法直接替换</em>}</span>
    actions = <button type="button" className="selection-ai-ibtn stop" title="停止" aria-label="停止" onClick={onStop}><Square className="size-3" fill="currentColor" strokeWidth={0} /></button>
  } else if (state.phase === "stopped" || state.phase === "failed") {
    status = state.phase === "failed"
      ? <span className="selection-ai-state error">{title}失败：{state.error ?? "生成失败"}<small> · 已生成 {words.toLocaleString()} 字</small></span>
      : <span className="selection-ai-state">已停止<small> · 已生成 {words.toLocaleString()} 字</small></span>
    actions = <>
      <button type="button" className="selection-ai-ibtn" title="继续" aria-label="继续" onClick={onResume}><Play className="size-3" fill="currentColor" strokeWidth={0} /></button>
      <button type="button" className="selection-ai-ibtn" title="放弃" aria-label="放弃" onClick={onDiscard}><X className="size-3.5" /></button>
    </>
  } else if (state.phase === "conflict") {
    status = <span className="selection-ai-state warn">正文在处理期间已改动，无法替换。结果已保留，可复制后手动修改</span>
    actions = <><button type="button" className="selection-ai-btn" onClick={onCopy}>复制结果</button><button type="button" className="selection-ai-btn" onClick={onDiscard}>放弃</button></>
  } else if (replaceBlocked) {
    status = <span className="selection-ai-state warn">{title}完成 · {replaceBlocked}</span>
    actions = <>
      <button type="button" className="selection-ai-btn" onClick={onDiscard}>放弃</button>
      <button type="button" className="selection-ai-btn" title="按相同功能和要求重新生成，替换当前结果" onClick={onRetry}>重试</button>
      <button type="button" className="selection-ai-btn" onClick={onCopy}>复制结果</button>
      <button type="button" className="selection-ai-btn primary" disabled>替换</button>
    </>
  } else {
    status = state.changed
      ? <span className="selection-ai-state warn">{title}完成 · 选中原文已改动，无法直接替换</span>
      : unchanged ? <span className="selection-ai-state warn">{title}完成 · 生成结果与原文相同</span>
      : <span className="selection-ai-state"><span className="selection-ai-dot" aria-hidden="true" />{title}完成<small>{summary}</small></span>
    actions = <>
      <button type="button" className="selection-ai-btn" onClick={onDiscard}>放弃</button>
      <button type="button" className="selection-ai-btn" title="按相同功能和要求重新生成，替换当前结果" onClick={onRetry}>重试</button>
      {diagram && <button type="button" className="selection-ai-btn" onClick={onCopy}>复制结果</button>}
      {!unchanged && <button type="button" className="selection-ai-btn primary" disabled={replacing} onClick={onReplace}>{replacing ? "替换中…" : "替换"}</button>}
    </>
  }

  const thinkLabel = thinkingActive ? "思考中…" : state.thinkingSeconds ? `已思考 ${state.thinkingSeconds} 秒` : "思考过程"
  return (
    <div ref={panelRef} className={cn("selection-ai-float selection-ai-panel", done && "done")} role="region" aria-label={`AI ${title}`} data-selection-ai-layer="">
      <div ref={streamRef} className="selection-ai-stream" data-text-preview="" onScroll={e => { const el = e.currentTarget; stick.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 8 }}>
        {state.thinking && <div className="selection-ai-think">
          <button type="button" onClick={() => setThinkOpen(v => !v)} aria-expanded={thinkOpen}>{thinkOpen ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}{thinkLabel}</button>
          {thinkOpen && <div className="selection-ai-think-text">{state.thinking}</div>}
        </div>}
        {done && appends && <Paragraphs text={task.quote} className="orig" />}
        {diagram ? <DiagramBody diagram={diagram} output={state.output} phase={state.phase} done={done} /> : <Paragraphs text={state.output} />}
        {!diagram && (state.phase === "running" || state.phase === "queued") && <span className="selection-ai-caret" aria-hidden="true" />}
      </div>
      <div className="selection-ai-foot">{status}<span className="flex shrink-0 items-center gap-1.5">{actions}</span></div>
    </div>
  )
}

export function SelectionUndoBar({ action, onUndo, onClose }: { action: string; onUndo(): void; onClose(): void }) {
  return (
    <div className="selection-ai-float selection-ai-undo" role="status" data-selection-ai-layer="">
      <span>已替换为{action}结果</span>
      <button type="button" className="selection-ai-btn" onClick={onUndo}>撤销</button>
      <button type="button" className="selection-ai-x" title="关闭" aria-label="关闭" onClick={onClose}><X className="size-3.5" /></button>
    </div>
  )
}
