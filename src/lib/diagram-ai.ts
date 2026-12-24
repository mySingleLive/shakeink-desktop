/**
 * docs/702: the shared pure module of the diagram AI functions (front end and service). No Mermaid, no React.
 * - Kinds: the table the editor's diagram-text.ts used to own, moved here so the service can name a target type.
 * - Functions: what each toolbar / menu / request-box entry is called, says, and asks of the model.
 * - Metrics and contract: the source-level check that a result did what its function promises (approximate).
 */
import type { AnySelectionAiAction } from "./selection-ai"

export const DIAGRAM_KINDS: readonly { key: string; name: string; head: RegExp }[] = [
  { key: "flowchart", name: "流程图", head: /^(flowchart|graph)\b/ }, { key: "sequence", name: "时序图", head: /^sequenceDiagram\b/ },
  { key: "block", name: "线框图", head: /^block(-beta)?\b/ }, { key: "mindmap", name: "思维导图", head: /^mindmap\b/ },
  { key: "timeline", name: "时间线", head: /^timeline\b/ }, { key: "state", name: "状态图", head: /^stateDiagram/ },
  { key: "class", name: "类图", head: /^classDiagram\b/ }, { key: "er", name: "关系图", head: /^erDiagram\b/ },
  { key: "gantt", name: "甘特图", head: /^gantt\b/ }, { key: "pie", name: "饼图", head: /^pie\b/ },
]

/** A diagram type declaration on a line (the service validates `diagramType` against DIAGRAM_KINDS, the metrics skip this line). */
const HEAD = /^(?:flowchart|graph|sequenceDiagram|stateDiagram(?:-v2)?|classDiagram|erDiagram|mindmap|timeline|gantt|pie|block(?:-beta)?|journey|quadrantChart|xychart-beta|sankey-beta|architecture-beta|gitGraph|packet-beta|kanban|radar-beta|treemap|requirementDiagram|C4\w+|zenuml)\b/

/** The first line that says what the diagram is: the first non-blank, non-comment line after a `---` frontmatter. */
export function diagramHeadLine(source: string): string {
  let lines = source.replace(/\r\n?/g, "\n").split("\n").map(l => l.trim())
  const open = lines.findIndex(l => l)
  if (open >= 0 && lines[open] === "---") {
    const close = lines.indexOf("---", open + 1)
    lines = close < 0 ? [] : lines.slice(close + 1)
  }
  return lines.find(l => l && !l.startsWith("%%")) ?? ""
}

/** The kind key of a diagram, or null when the product does not recognise its type. A `textmate flowchart` header counts as a flowchart. */
export function diagramKindKey(source: string): string | null {
  const head = diagramHeadLine(source).replace(/^textmate\s+/u, "")
  const m = HEAD.exec(head)
  return m ? DIAGRAM_KINDS.find(k => k.head.test(m[0]))?.key ?? null : null
}
export const diagramKindName = (key: string | null): string => DIAGRAM_KINDS.find(k => k.key === key)?.name ?? "图表"

/* ---------- functions ---------- */

export interface DiagramAiFunction {
  key: AnySelectionAiAction
  name: string
  /** One line in the ⋯ menu (empty for entries that are not in it). */
  desc: string
  /** One line in the request box list. */
  boxDesc: string
  /** Whether the result is Mermaid source or prose. */
  result: "diagram" | "text"
  /** Where it can be started: toolbar button, ⋯ menu, request box list. */
  toolbar: boolean; menu: boolean; box: boolean
  /** 修复语法: only while the selected diagram does not parse. */
  whenBroken?: boolean
  /** 换图表类型: needs the target type. */
  needsType?: boolean
}

export const DIAGRAM_AI_FUNCTIONS: readonly DiagramAiFunction[] = [
  { key: "ask", name: "按要求修改", desc: "", boxDesc: "按上面写下的要求修改整张图", result: "diagram", toolbar: true, menu: false, box: true },
  { key: "expand", name: "扩展图表", desc: "", boxDesc: "补充节点或连线，结构与含义不变", result: "diagram", toolbar: true, menu: false, box: true },
  { key: "shrink", name: "精简图表", desc: "", boxDesc: "合并或删去次要节点，保留主干", result: "diagram", toolbar: true, menu: false, box: true },
  { key: "polish", name: "润色文字", desc: "", boxDesc: "只优化节点与连线文字，结构不变", result: "diagram", toolbar: true, menu: false, box: true },
  { key: "continue", name: "续画", desc: "接着已有内容补后续节点或分支", boxDesc: "接着已有内容补后续节点或分支", result: "diagram", toolbar: false, menu: true, box: true },
  { key: "rewrite", name: "换一种画法", desc: "保留关系与要点，换布局方向或组织方式", boxDesc: "保留关系与要点，换布局方向或组织方式", result: "diagram", toolbar: false, menu: true, box: true },
  { key: "summary", name: "总结为简图", desc: "只保留最核心的节点与关系", boxDesc: "只保留最核心的节点与关系", result: "diagram", toolbar: false, menu: true, box: true },
  { key: "fix", name: "修复语法", desc: "把报错的图表源码改成能解析的", boxDesc: "把报错的图表源码改成能解析的", result: "diagram", toolbar: true, menu: false, box: false, whenBroken: true },
  { key: "retype", name: "换图表类型", desc: "改画成另一种图表", boxDesc: "改画成另一种图表", result: "diagram", toolbar: false, menu: true, box: false, needsType: true },
  { key: "totext", name: "换成文字", desc: "把图表转成文字描述", boxDesc: "把图表转成文字描述，替换整段图表", result: "text", toolbar: false, menu: true, box: true },
  { key: "describe", name: "添加文字描述", desc: "保留图表，在下方加一段说明", boxDesc: "保留图表，在图表下方另起一段说明", result: "text", toolbar: false, menu: true, box: true },
]

export function diagramFunction(key: AnySelectionAiAction): DiagramAiFunction {
  const fn = DIAGRAM_AI_FUNCTIONS.find(f => f.key === key)
  if (!fn) throw new Error(`未知的图表 AI 功能：${key}`)
  return fn
}

/** What each function asks of the model (docs/701's DIAGRAM_INSTRUCTIONS for the six reused keys). */
const INSTRUCTIONS: Record<AnySelectionAiAction, string> = {
  polish: "只优化节点、连线与说明文字的措辞，使其更准确、易读；节点数量、连线关系与图表结构不变",
  expand: "在不改变原有结构与含义的前提下，补充 2–4 个节点或连线，把图中表达的内容展开得更具体",
  shrink: "精简图表：合并或删去次要节点与连线，保留主干关系，文字更短",
  continue: "承接图表已有的内容，在末尾续写 1–3 个新节点或连线，风格与已有节点一致；输出包含原有全部内容与新增内容的完整 Mermaid 源码",
  rewrite: "保留图表要表达的关系与要点，换一种布局方向或组织方式重新绘制",
  summary: "把图表概括成一张更简单的图：只保留最核心的节点与关系，输出 Mermaid 源码",
  ask: "按作者在【作者的修改要求】里写下的要求修改整张图",
  fix: "这段 Mermaid 源码无法解析。把它改成能解析的 Mermaid 源码：只修正语法错误，尽量保留原有的节点、连线与文字，不要增删内容",
  retype: "",
  totext: "把这张图表达的内容写成文字描述：说明图中的各个部分以及它们之间的关系，让不看图的人也能读懂",
  describe: "为这张图写一段说明文字：说明图在讲什么、各部分如何关联，让不看图的人也能读懂",
}

export function diagramInstruction(key: AnySelectionAiAction, diagramType?: string | null): string {
  if (key !== "retype") return INSTRUCTIONS[key]
  const name = diagramKindName(diagramType ?? null)
  return `把这张图表达的信息与关系按「${name}」重新组织，画成一张${name}：保留原有的要点与关系，输出完整的${name} Mermaid 源码；信息不足以画成该类型时用最接近的合理方式表达，不要输出别的类型`
}

/** The output rule appended to the prompt as {{shapeGuide}} (item 7, after the template's own rules). */
const SOURCE_GUIDE = "7. 选中的是一段 Mermaid 图表源码（不含代码围栏）。只输出修改后的完整 Mermaid 源码，保留原有的开头指令与注释，图表类型与方向不变，节点与连线文字沿用原文语言；不要输出 ``` 代码围栏、解释或任何图表以外的文字。本条优先于上面第 2 条的「总结时用一段话概括」和第 5 条的「输出仍是合法的 Markdown」：总结也要输出图表源码，不要输出散文。"
const PROSE_GUIDE = "7. 选中的是一段 Mermaid 图表源码（不含代码围栏）。只输出文字本身：不要输出图表源码、代码围栏、标题、列表或解释。"

export function diagramGuide(key: AnySelectionAiAction, diagramType?: string | null): string {
  if (key === "totext") return PROSE_GUIDE + "本条优先于上面第 2 条与第 5 条。"
  if (key === "describe") return PROSE_GUIDE + "本条优先于上面第 1 条、第 2 条与第 5 条。"
  if (key === "fix") return SOURCE_GUIDE + "修正后必须是能解析的 Mermaid 源码。"
  if (key === "retype") return SOURCE_GUIDE + `开头指令必须是${diagramKindName(diagramType ?? null)}。`
  return SOURCE_GUIDE
}

const TEXT_KEYS = new Set<string>(["polish", "expand", "shrink", "continue", "rewrite", "summary"])
/** Usage record name: the six reused keys keep `selection.<key>`, the diagram-only ones are `selection.diagram-<key>`. */
export const diagramUsage = (key: AnySelectionAiAction): string => TEXT_KEYS.has(key) ? `selection.${key}` : `selection.diagram-${key}`

/* ---------- metrics ---------- */

export interface DiagramMetrics {
  /** Flow charts: distinct node identifiers; every other kind: content lines. */
  count: number
  /** Link / arrow markers. */
  links: number
  /** The unit of `count`. */
  unit: "节点" | "条目"
}

/** Configuration lines: never content. Matched on the trimmed line, and only when the line holds no link marker. */
const DIRECTIVE = /^(?:%%\{.*\}%%|title\s|direction\s+(?:TB|TD|BT|RL|LR)\s*$|classDef\s+\S+|class\s+\w+(?:[ \t]*,[ \t]*\w+)*[ \t]+[\w-]+\s*$|style\s+\S+\s+[\w-]+\s*:|linkStyle\s+\d|click\s+\S+\s+(?:href|call|callback)\b|callback\b|columns\s+\d|space(?::\d+)?\s*$|dateFormat\s|axisFormat\s|tickInterval\s|excludes\s|includes\s|todayMarker\s|weekday\s|weekend\s|showData\b|autonumber\b|themeVariables\b|x-axis\b|y-axis\b|quadrant-\d\b)/
/** Structure lines (block openers / closers): never content. */
const STRUCTURAL = /^(?:end|else|alt|loop|opt|par|and|rect|critical|break|box)(?:[ \t]|$)|^subgraph(?:[ \t]|$)|^state[ \t]+\S+[ \t]*\{$|^namespace[ \t]+\S+[ \t]*\{$|^\}$/
/** Link markers, longest first, non-overlapping; every run is bounded so a long line cannot backtrack. */
const LINK = /<-\.{1,8}->|<-{1,8}>|<={1,8}>|[xo]--[xo]|(?:\|\||\}o|\}\|)-{2,}(?:o\{|\|\||o\||\|\{)|(?:\|\||\}o|\}\|)\.{2,}(?:o\{|\|\||o\||\|\{)|<\|\.{1,8}|<\|-{1,8}|\.\.\|>|\*--|o--|--o|x--|-\.{1,8}->|-\.{1,8}-|={1,8}>|={2,}|-{1,8}>>|-{1,8}>|--\|>|-{1,8}x|-{1,8}\)|--[ \t]+[^\s>-][^\n>]{0,200}?[ \t]+--(?!>)(?!-)|-{2,}|\.{1,8}>|\.{2,}|~{2,}/g
/** Kinds whose lines carry a message / transition / relation label after the first colon. */
const COLON_LABEL = new Set(["sequence", "state", "class", "er"])

/**
 * The line cut at its link markers: the parts are the node sides, `links` counts the markers. An edge label
 * `|…|` right after a marker is dropped with it; text before a marker is never touched (an ER relation's
 * `}|..|{` must not be taken for a label).
 */
function linkParts(text: string): { parts: string[]; links: number } {
  const parts: string[] = []
  let rest = text, links = 0
  for (;;) {
    LINK.lastIndex = 0
    const m = LINK.exec(rest)
    if (!m) break
    links++
    parts.push(rest.slice(0, m.index))
    rest = rest.slice(m.index + m[0].length).replace(/^[ \t]*\|[^|\n]*\|/, "")
  }
  parts.push(rest)
  return { parts, links }
}

/**
 * Source-level size of a diagram (approximate, no Mermaid): content lines and link markers; a flow chart counts
 * its distinct node identifiers instead of its lines.
 */
export function diagramMetrics(source: string): DiagramMetrics {
  const kind = diagramKindKey(source)
  let lines = source.replace(/\r\n?/g, "\n").split("\n")
  const first = lines.findIndex(l => l.trim())
  if (first >= 0 && lines[first].trim() === "---") {
    const close = lines.findIndex((l, i) => i > first && l.trim() === "---")
    lines = close < 0 ? [] : lines.slice(close + 1)
  }
  let header = true, count = 0, links = 0
  const ids = new Set<string>()
  for (const raw of lines) {
    const line = raw.trim()
    if (!line || line.startsWith("%%")) continue
    // The type declaration (a `textmate flowchart` header included) is the first line only.
    if (header && (HEAD.test(line) || HEAD.test(line.replace(/^textmate\s+/u, "")))) { header = false; continue }
    header = false
    // Labels cannot hold links: empty quoted text, edge labels, bracketed / parenthesized / braced text.
    let text = line.replace(/"[^"]*"/g, '""')
    for (let i = 0; i < 4; i++) text = text.replace(/\[[^\[\]]*\]/g, "[]").replace(/\([^()]*\)/g, "()").replace(/\{[^^{}]*\}/g, "{}")
    if (COLON_LABEL.has(kind ?? "")) text = text.split(":")[0]
    const scan = linkParts(text)
    if (scan.links === 0 && (DIRECTIVE.test(text) || STRUCTURAL.test(text))) continue
    count++; links += scan.links
    if (kind !== "flowchart") continue
    for (const part of scan.parts) for (const side of part.split("&")) {
      const id = /^\s*([^\s[\]{}()>|&"'@]+)/.exec(side)?.[1]
      if (id && id !== "end") ids.add(id)
    }
  }
  return kind === "flowchart" ? { count: ids.size, links, unit: "节点" } : { count, links, unit: "条目" }
}

/** 「流程图 · 6 个节点 · 5 条连线」 */
export function diagramSummary(source: string): string {
  const m = diagramMetrics(source)
  return `${diagramKindName(diagramKindKey(source))} · ${m.count} 个${m.unit} · ${m.links} 条连线`
}

/* ---------- contract ---------- */

export interface DiagramContract {
  ok: boolean
  /** Why the result cannot replace the diagram (status line); null when it can. */
  statusReason: string | null
  /** The conclusion at the end of the metrics line. */
  verdict: string
  before: DiagramMetrics; after: DiagramMetrics
}

/** The conclusion of the functions that only need the result to parse and to differ from the original. */
const PLAIN_VERDICTS: Partial<Record<AnySelectionAiAction, string>> = { ask: "已按要求修改", polish: "已润色", rewrite: "已重画", fix: "已修复" }

/** Whether `after` did what `key` promises to `before` (the first failing rule decides the reason). */
export function diagramContract(key: AnySelectionAiAction, before: string, after: string, diagramType?: string | null): DiagramContract {
  const b = diagramMetrics(before), a = diagramMetrics(after)
  const pass = (verdict: string): DiagramContract => ({ ok: true, statusReason: null, verdict, before: b, after: a })
  const fail = (statusReason: string, verdict: string): DiagramContract => ({ ok: false, statusReason, verdict, before: b, after: a })
  const grew = a.count > b.count || a.links > b.links
  switch (key) {
    case "expand":
      if (a.links < b.links) return fail("结果没有扩展图表，无法替换", "原有连线减少了")
      return grew ? pass("已扩展") : fail("结果没有扩展图表，无法替换", "未检测到新增")
    case "continue":
      return grew ? pass("已续画") : fail("结果没有续画内容，无法替换", "未检测到新增")
    case "shrink":
    case "summary": {
      const name = key === "shrink" ? "精简" : "简化", reason = `结果没有${name}图表，无法替换`
      if (a.count >= b.count) return fail(reason, "未检测到精简")
      return a.links > b.links ? fail(reason, "连线增加了") : pass(key === "shrink" ? "已精简" : "已简化")
    }
    case "retype": {
      const name = diagramKindName(diagramType ?? null)
      if (diagramKindKey(after) !== (diagramType ?? null)) return fail(`结果不是所选的${name}，无法替换`, `结果不是所选的${name}，无法替换`)
      return a.count === 0 ? fail("结果里没有任何条目，无法替换", "结果里没有任何条目，无法替换") : pass(`已换成${name}`)
    }
    default:
      return pass(PLAIN_VERDICTS[key] ?? "已完成")
  }
}

/* ---------- prose results and block geometry ---------- */

const FENCE_LINE = /^\s*(`{3,}|~{3,})/

/** The prose of a 换成文字 / 添加文字描述 result: non-empty and without a code fence line; null otherwise. */
export function diagramProse(output: string): string | null {
  const text = output.trim()
  return !text || text.split(/\r?\n/).some(l => FENCE_LINE.test(l)) ? null : text
}

export interface DiagramBlockRange {
  /** The whole fenced block (opening fence line start – closing fence line end). */
  from: number; to: number
  /** The block's source as it is now (may hold lines added after the tracked range). */
  bodyFrom: number; bodyTo: number
  closed: boolean
  /** The opening fence. */
  fence: string
}

/**
 * The ```mermaid block around the tracked source range [start, end): the fence line right before `start` must be a
 * mermaid fence; the closing fence is the first matching fence line at or after `end` (the document's end when there
 * is none). Source offsets, so CRLF counts as two characters.
 */
export function diagramBlockRange(source: string, start: number, end: number): DiagramBlockRange | null {
  // The tracked range must start a line (right after the opening fence's line break).
  if (start > 0 && source[start - 1] !== "\n") return null
  // The opening fence line is the line that ends at start - 1; its own start is after the previous line break.
  const from = start >= 2 ? source.lastIndexOf("\n", start - 2) + 1 : 0
  const fence = /^\s*(`{3,}|~{3,})\s*mermaid\s*$/i.exec(source.slice(from, start).replace(/\r?\n$/, ""))?.[1]
  if (!fence) return null
  let pos = end, bodyTo = end, closed = false, to = source.length
  for (;;) {
    const nl = /^\r?\n/.exec(source.slice(pos))
    if (!nl) break
    const lineStart = pos + nl[0].length, next = source.indexOf("\n", lineStart)
    const lineEnd = next < 0 ? source.length : next > lineStart && source[next - 1] === "\r" ? next - 1 : next
    const close = /^\s*(`{3,}|~{3,})\s*$/.exec(source.slice(lineStart, lineEnd))?.[1]
    if (close && close[0] === fence[0] && close.length >= fence.length) { closed = true; to = lineEnd; break }
    pos = lineEnd; bodyTo = lineEnd
  }
  // No closing fence: only a block that was unclosed when it was selected (its source runs to the end of the
  // document). Otherwise the closing fence was removed or changed while the task ran — the range after the tracked
  // source is unknown territory, so nothing is written (the layer turns null into a conflict).
  if (!closed && end < source.length) return null
  return { from, to, bodyFrom: start, bodyTo, closed, fence }
}
