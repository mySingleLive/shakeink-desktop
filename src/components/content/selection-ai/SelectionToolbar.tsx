"use client"
/**
 * docs/612 §2: 选区工具栏 — 添加评论 · 输入修改要求 · 润色 · 扩写 · 续写 · ⋯ (the chapter toolbar: one row, unchanged).
 * docs/630 §4.6: with `formatRow` (text editors) the toolbar is a two-row card — the format row over the AI row, same
 * width, 34 px each, a 1 px divider — or, after 链接, the address row in its place.
 * docs/641: the card keeps its natural width (every tool shown, 输入修改要求 with its text) and is a floating layer
 * that may leave a narrow editor; the layer (useSelectionAiLayer) places and portals it.
 */
import { useEffect, useRef, useState, type MutableRefObject } from "react"
import { registerLiveLayer } from "@/lib/desktop/live-escape"
import type { SelectionAiAction } from "@/lib/selection-ai"
import { SelectionAiRow } from "./SelectionAiRow"
import { SelectionFormatRow, SelectionLinkRow, type FormatTarget } from "./SelectionFormatRow"

interface ToolbarProps {
  style: React.CSSProperties
  /** Why functions are disabled (no model, too long); null when they can run. */
  blockedReason: string | null
  canComment: boolean
  onComment(): void
  onAsk(): void
  onRun(action: SelectionAiAction): void
  toolbarRef: React.RefObject<HTMLDivElement | null>
  /** docs/630: the format row (text editors); absent in chapters and read-only panes. */
  formatRow?: FormatTarget
  /** docs/630: no 添加评论 (and its separator) when there is no comment target. */
  hideComment?: boolean
}

export function SelectionToolbar(props: ToolbarProps) {
  const { style, blockedReason, canComment, onComment, onAsk, onRun, toolbarRef, formatRow, hideComment } = props
  if (formatRow) return <SelectionCard {...props} target={formatRow} />
  return (
    <div ref={toolbarRef} className="selection-ai-float selection-ai-toolbar" style={style} role="toolbar" aria-label="AI 助手" data-selection-ai-layer="">
      <SelectionAiRow blockedReason={blockedReason} canComment={canComment} hideComment={hideComment} onComment={onComment} onAsk={onAsk} onRun={onRun} />
    </div>
  )
}

function SelectionCard({ style, blockedReason, canComment, hideComment, onComment, onAsk, onRun, toolbarRef, target }: ToolbarProps & { target: FormatTarget }) {
  const [menu, setMenu] = useState<"heading" | null>(null)
  const [link, setLink] = useState(false)
  const width = useRef(0)
  const targetRef = useRef(target); targetRef.current = target
  /* The address row and the heading menu are layers of the live Escape stack (link row → menu → card). */
  useEffect(() => {
    if (!menu && !link) return
    return registerLiveLayer({
      kind: link ? "link" : "menu", element: () => toolbarRef.current, active: () => true,
      close: () => { if (link) { setLink(false); targetRef.current.reselect() } else setMenu(null) },
    })
  }, [menu, link, toolbarRef])
  const setRef = (el: HTMLDivElement | null) => { (toolbarRef as MutableRefObject<HTMLDivElement | null>).current = el; if (el && !link) width.current = el.offsetWidth }
  if (link) return <SelectionLinkRow target={target} width={width.current} style={style} boxRef={toolbarRef} onDone={() => setLink(false)} />
  return (
    <div ref={setRef} className="selection-ai-float selection-ai-card" style={style} role="group" aria-label="文本与 AI 工具栏" data-selection-ai-layer="" data-variant={target.variant}>
      <SelectionFormatRow target={target} menu={menu} onMenu={setMenu} onLink={() => { width.current = (toolbarRef.current?.offsetWidth ?? width.current); setLink(true) }} />
      <div className="selection-ai-divider" aria-hidden="true" />
      <div className="selection-ai-toolbar fill" role="toolbar" aria-label="AI 助手">
        <SelectionAiRow blockedReason={blockedReason} canComment={canComment} hideComment={hideComment} onComment={onComment} onAsk={onAsk} onRun={onRun} />
      </div>
    </div>
  )
}
