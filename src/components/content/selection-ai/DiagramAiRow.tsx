"use client"
/**
 * docs/702: the AI toolbar of a selected diagram — 按要求修改… · 扩展图表 · 精简图表 · 润色文字 · ⋯, plus 修复语法
 * while the diagram does not parse. The ⋯ menu lists 续画、换一种画法、总结为简图、换图表类型 ▸ (the ten kinds the
 * product knows, the current one disabled and marked), 换成文字、添加文字描述. One row, like the text toolbar.
 */
import { useRef } from "react"
import { MoreHorizontal, PenLine } from "lucide-react"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { DIAGRAM_AI_FUNCTIONS, DIAGRAM_KINDS } from "@/lib/diagram-ai"
import type { AnySelectionAiAction } from "@/lib/selection-ai"
import { ActionIcon } from "./icons"

export interface DiagramToolbarProps {
  toolbarRef: React.RefObject<HTMLDivElement | null>
  style: React.CSSProperties
  /** Why the functions are disabled (no model, too long); null when they can run. */
  blockedReason: string | null
  /** The selected diagram's kind key (null when unknown); that type is disabled in the submenu. */
  kind: string | null
  /** The diagram does not parse: 修复语法 is offered. */
  broken: boolean
  onAsk(): void
  onRun(action: AnySelectionAiAction, diagramType?: string): void
}

export function DiagramToolbar({ toolbarRef, style, blockedReason, kind, broken, onAsk, onRun }: DiagramToolbarProps) {
  const items = useRef<HTMLDivElement>(null)
  /* ←/→ move between buttons, as in the text row */
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return
    const buttons = [...(items.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])]
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (at < 0) return
    e.preventDefault()
    buttons[(at + (e.key === "ArrowRight" ? 1 : buttons.length - 1)) % buttons.length]?.focus()
  }
  const keep = (e: React.MouseEvent) => e.preventDefault() // keep the diagram selected while clicking
  const fn = (key: AnySelectionAiAction) => DIAGRAM_AI_FUNCTIONS.find(f => f.key === key)!
  return (
    <div ref={toolbarRef} className="selection-ai-float selection-ai-toolbar" style={style} role="toolbar" aria-label="图表 AI 助手" data-selection-ai-layer="">
      <div ref={items} className="contents" onKeyDown={onKeyDown}>
        <button type="button" className="selection-ai-ask" title="按要求修改" aria-label="按要求修改" onMouseDown={keep} onClick={onAsk}>
          <PenLine aria-hidden="true" /><span>按要求修改…</span>
        </button>
        <span className="selection-ai-sep" aria-hidden="true" />
        {/* 按要求修改 is the request-box button above, not a second run button. */}
        {DIAGRAM_AI_FUNCTIONS.filter(f => f.toolbar && f.key !== "ask").map(f => (f.whenBroken && !broken ? null : (
          <button key={f.key} type="button" className="selection-ai-tbtn" data-fn={f.key} disabled={!!blockedReason} title={blockedReason ?? f.boxDesc} onMouseDown={keep} onClick={() => onRun(f.key)}>
            <ActionIcon action={f.key} />{f.name}
          </button>
        )))}
        <span className="selection-ai-sep" aria-hidden="true" />
        <DropdownMenu>
          <DropdownMenuTrigger disabled={!!blockedReason} render={<button type="button" className="selection-ai-tbtn only" title={blockedReason ?? "更多图表功能"} aria-label="更多图表功能" disabled={!!blockedReason} />}>
            <MoreHorizontal aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" sideOffset={6} className="w-80">
            {DIAGRAM_AI_FUNCTIONS.filter(f => f.menu).map(f => (f.needsType ? (
              <DropdownMenuSub key={f.key}>
                <DropdownMenuSubTrigger>
                  <ActionIcon action={f.key} className="ui-menu-icon" />
                  <span className="font-medium">{f.name}</span>
                  <span className="ui-menu-desc">{f.desc}</span>
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="selection-ai-type-menu" aria-label="图表类型">
                  {DIAGRAM_KINDS.map(k => (
                    <DropdownMenuItem key={k.key} disabled={k.key === kind} onClick={() => onRun(f.key, k.key)}>
                      <span className="font-medium">{k.name}</span>
                      {k.key === kind && <span className="ui-menu-shortcut">当前</span>}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            ) : (
              <DropdownMenuItem key={f.key} disabled={!!blockedReason} two onClick={() => onRun(f.key)}>
                <ActionIcon action={f.key} className="ui-menu-icon" />
                <span className="font-medium">{f.name}</span>
                <span className="ui-menu-desc">{f.desc}</span>
              </DropdownMenuItem>
            )))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )
}
