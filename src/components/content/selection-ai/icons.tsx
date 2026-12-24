import { ArrowRight, FileText, List, Maximize2, MessageSquarePlus, Minimize2, PenLine, RotateCw, Shapes, Sparkles, Wrench } from "lucide-react"
import type { AnySelectionAiAction } from "@/lib/selection-ai"

// docs/702: the five diagram-only functions (按要求修改 / 修复语法 / 换图表类型 / 换成文字 / 添加文字描述) got their own icons.
const ICONS = { polish: Sparkles, expand: Maximize2, shrink: Minimize2, continue: ArrowRight, rewrite: RotateCw, summary: List, ask: PenLine, fix: Wrench, retype: Shapes, totext: FileText, describe: MessageSquarePlus } as const

export function ActionIcon({ action, className = "size-3.5" }: { action: AnySelectionAiAction; className?: string }) {
  const Icon = ICONS[action]
  return <Icon aria-hidden="true" className={className} />
}
