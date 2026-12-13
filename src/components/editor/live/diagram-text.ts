/**
 * docs/630 WYS-15 (design v17): text-only helpers for Markdown (Mermaid) diagrams — kind names, error text and the
 * 插入图表 templates. Kept apart from `diagram.ts` so nothing here loads Mermaid. Template texts are generic
 * placeholders for the author to replace.
 */
export const DIAGRAM_KINDS: readonly { key: string; name: string; head: RegExp }[] = [
  { key: "flowchart", name: "流程图", head: /^(flowchart|graph)\b/ }, { key: "sequence", name: "时序图", head: /^sequenceDiagram\b/ },
  { key: "block", name: "线框图", head: /^block(-beta)?\b/ }, { key: "mindmap", name: "思维导图", head: /^mindmap\b/ },
  { key: "timeline", name: "时间线", head: /^timeline\b/ }, { key: "state", name: "状态图", head: /^stateDiagram/ },
  { key: "class", name: "类图", head: /^classDiagram\b/ }, { key: "er", name: "关系图", head: /^erDiagram\b/ },
  { key: "gantt", name: "甘特图", head: /^gantt\b/ }, { key: "pie", name: "饼图", head: /^pie\b/ },
]

/** Chinese name of a diagram from its first line after the YAML frontmatter (`---` … `---`) and comments; 「图表」 when unknown. */
export function kindName(source: string): string {
  let lines = source.replace(/\r\n?/g, "\n").split("\n").map(l => l.trim())
  const open = lines.findIndex(l => l)
  if (lines[open] === "---") {
    const close = lines.indexOf("---", open + 1)
    lines = close < 0 ? [] : lines.slice(close + 1)
  }
  const head = lines.find(l => l && !l.startsWith("%%")) ?? ""
  return DIAGRAM_KINDS.find(k => k.head.test(head))?.name ?? "图表"
}

/** Error text shown under a diagram whose source does not parse. */
export function diagramErrorText(error: unknown): string {
  const lines = String((error as { message?: unknown })?.message ?? error ?? "").split("\n").filter(Boolean)
  const at = /line (\d+)/i.exec(lines.find(l => /line \d+/i.test(l)) ?? "")?.[1]
  if (at) return `图表源码第 ${at} 行有语法错误`
  return "图表语法有误" + (lines[0] && !/^Parse error/i.test(lines[0]) ? `：${lines[0].slice(0, 80)}` : "")
}

export interface DiagramTemplate { key: string; name: string; desc: string; source: string }

export const DIAGRAM_TEMPLATES: readonly DiagramTemplate[] = [
  { key: "flowchart", name: "流程图", desc: "步骤、判断与分支",
    source: "flowchart LR\n  A[开始] --> B{条件成立？}\n  B -->|是| C[执行步骤]\n  B -->|否| D[另一条路]\n  C --> E[结束]\n  D --> E" },
  { key: "sequence", name: "时序图", desc: "角色之间的往来",
    source: "sequenceDiagram\n  participant 甲\n  participant 乙\n  甲->>乙: 提出请求\n  乙-->>甲: 给出答复\n  Note over 甲,乙: 补充说明" },
  { key: "block", name: "线框图", desc: "界面或版面的分区布局",
    source: "block\n  columns 3\n  header[\"顶栏：标题 · 搜索\"]:3\n  side[\"侧栏\"] main[\"主要内容\"]:2\n  footer[\"底栏\"]:3" },
  { key: "mindmap", name: "思维导图", desc: "从一个中心向外展开",
    source: "mindmap\n  root((中心主题))\n    分支一\n      细节\n    分支二\n    分支三" },
  { key: "timeline", name: "时间线", desc: "按时间排列的事件",
    source: "timeline\n  title 时间线标题\n  第一阶段 : 事件一\n  第二阶段 : 事件二 : 事件三\n  第三阶段 : 事件四" },
]
