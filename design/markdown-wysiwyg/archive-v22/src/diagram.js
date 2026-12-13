// docs/630 v17 (user 2026-12-11): Markdown diagrams. A ```mermaid fenced block (the de facto Markdown diagram syntax:
// GitHub, Typora, Obsidian) renders as a diagram in the live preview. Mermaid is loaded from mermaid.min.js (bundled
// locally, no network). Rendering is async and cached per source + theme; a syntax error keeps the last good drawing and
// shows the error under it.
import { WidgetType } from "@codemirror/view"

const mermaid = () => globalThis.mermaid
const css = name => getComputedStyle(document.body).getPropertyValue(name).trim()
const isInk = () => document.body.classList.contains("ink")

/** Mermaid theme variables taken from the editor's own tokens, so diagrams match 宣纸 / 玄墨. */
function themeVariables() {
  const ink = isInk()
  return {
    darkMode: ink, fontFamily: css("--font-ui"), fontSize: "14px",
    background: css("--card"),
    primaryColor: ink ? "#1f1a17" : "#f6ecd6", primaryTextColor: css("--foreground"), primaryBorderColor: ink ? "#6b5a4e" : "#c9a96a",
    secondaryColor: ink ? "#241c18" : "#efe2c4", secondaryTextColor: css("--foreground"), secondaryBorderColor: ink ? "#5a4c42" : "#c2a46b",
    tertiaryColor: ink ? "#191513" : "#faf5e8", tertiaryTextColor: css("--foreground"), tertiaryBorderColor: css("--border"),
    lineColor: ink ? "#8c7f74" : "#8a7553", textColor: css("--foreground"),
    mainBkg: ink ? "#1f1a17" : "#f6ecd6", nodeBorder: ink ? "#6b5a4e" : "#c9a96a", nodeTextColor: css("--foreground"),
    clusterBkg: ink ? "#15110f" : "#f4ead2", clusterBorder: css("--border"), titleColor: css("--foreground"),
    edgeLabelBackground: css("--card"),
    actorBkg: ink ? "#1f1a17" : "#f6ecd6", actorBorder: ink ? "#6b5a4e" : "#c9a96a", actorTextColor: css("--foreground"), actorLineColor: ink ? "#5a4c42" : "#c9b487",
    signalColor: css("--foreground"), signalTextColor: css("--foreground"), labelBoxBkgColor: css("--card"), labelBoxBorderColor: css("--border"),
    labelTextColor: css("--foreground"), loopTextColor: css("--foreground"), activationBkgColor: ink ? "#2a221d" : "#efe2c4", activationBorderColor: ink ? "#6b5a4e" : "#c9a96a",
    noteBkgColor: ink ? "#2a2018" : "#f7e9c3", noteBorderColor: ink ? "#7a6142" : "#d6b46a", noteTextColor: css("--foreground"),
    // accent for decisions / start-end
    git0: css("--primary"), cScale0: ink ? "#3a2a22" : "#efdcc0", cScale1: ink ? "#2c2a20" : "#e4e2c4", cScale2: ink ? "#22282a" : "#d8e4dc", cScale3: ink ? "#2a2230" : "#e6dcea", cScale4: ink ? "#302624" : "#f1d9d2",
    cScaleLabel0: css("--foreground"), cScaleLabel1: css("--foreground"), cScaleLabel2: css("--foreground"), cScaleLabel3: css("--foreground"), cScaleLabel4: css("--foreground"),
  }
}
/** Shared look beyond theme variables: rounded nodes, quieter edges, the primary color on decisions. */
const themeCSS = () => {
  const ink = isInk(), fg = css("--foreground"), muted = css("--muted-foreground"), line = ink ? "#8c7f74" : "#8a7553"
  const node = ink ? "#1f1a17" : "#f6ecd6", border = ink ? "#6b5a4e" : "#c9a96a"
  const sections = ink ? ["#3a2a22", "#2c2a20", "#22282a", "#2a2230", "#302624"] : ["#f3e1c6", "#e9e6c9", "#dde8df", "#e9e0ec", "#f3ddd5"]
  const sec = sections.map((c, i) => `
  .section-${i} rect, .section-${i} path.node-bkg, .section-${i} circle, .section-${i} polygon { fill: ${c}; stroke: ${border}; stroke-width: 1px; }
  .section-${i} line, .section-edge-${i} { stroke: ${border} !important; }
  path.section-edge-${i}, .edge.section-edge-${i} { stroke: ${line}; stroke-width: 1.6px; opacity: .55; }`).join("")
  return `${sec}
  /* mind map / timeline: no text halo, no colored underline, quiet lines */
  text, .nodeLabel, .label { stroke: none !important; stroke-width: 0 !important; paint-order: normal; }
  .mindmap-node .node-line-0, .mindmap-node line, .timeline-node line, [class*="node-line"] { stroke: ${border} !important; stroke-width: 1px !important; }
  .section-root rect, .section-root circle, .section-root path, .section--1 rect, .section--1 circle, .section--1 path { fill: ${ink ? "#3b231c" : "#f7e2d6"} !important; stroke: ${css("--primary")} !important; stroke-width: 1.4px !important; }
  .section-root text, .section--1 text, .section-root span, .section--1 span { fill: ${fg} !important; color: ${fg} !important; font-weight: 600; }
  .timeline-node text, .timeline-node span { font-weight: 500; }
  .timeline-node .node-bkg, .timeline-node rect, .timeline-node path { stroke: ${border} !important; stroke-width: 1px !important; }
  line.lineWrapper, .lineWrapper line, svg > g > line, g.lineWrapper { stroke: ${line} !important; stroke-width: 1.4px !important; }
  .eventWrapper { filter: none !important; } /* mermaid brightens event boxes to near-white */
  .timeline-node:not([class*="section-"]) rect, .eventWrapper rect, .eventWrapper path, g[class*="event"] rect, g[class*="event"] path.node-bkg { fill: ${node} !important; stroke: ${border} !important; stroke-width: 1px !important; }
  .titleText, .timeline .title, text.titleText { font-size: 16px !important; font-weight: 600 !important; fill: ${fg} !important; }
  path[stroke-dasharray], line[stroke-dasharray] { stroke: ${muted} !important; stroke-width: 1px !important; opacity: .6; }
  ${baseCSS()}`
}
const baseCSS = () => `
  .node rect, .node polygon, .node circle, .node ellipse, .node path { stroke-width: 1.2px; }
  .node rect { rx: 6px; ry: 6px; }
  .flowchart-link, .edgePath .path, .messageLine0, .messageLine1, .relation { stroke-width: 1.3px; }
  .node .label, .nodeLabel, .edgeLabel, .messageText, .actor, .label text { font-size: 14px; }
  .edgeLabel { font-size: 12.5px; color: ${css("--muted-foreground")}; }
  .edgeLabel rect, .edgeLabel p { background: ${css("--card")}; }
  .node.decision polygon, .node polygon { fill: ${isInk() ? "#2b1d18" : "#f8e4d6"}; stroke: ${css("--primary")}; }
  .block .node rect, g.block rect { rx: 4px; ry: 4px; }
`
let seq = 0, configured = ""
const cache = new Map() // `${theme}\n${source}` -> { svg } | { error }
const pending = new Map()
function configure() {
  const key = isInk() ? "ink" : "paper"
  if (configured === key) return key
  mermaid().initialize({ startOnLoad: false, securityLevel: "strict", theme: "base", look: "classic", themeVariables: themeVariables(), themeCSS: themeCSS(),
    flowchart: { curve: "basis", padding: 10, nodeSpacing: 28, rankSpacing: 40, diagramPadding: 4, htmlLabels: true, useMaxWidth: false, wrappingWidth: 160 },
    sequence: { useMaxWidth: false, mirrorActors: false, actorMargin: 60, boxMargin: 8, messageFontSize: 14, noteFontSize: 13 },
    block: { useMaxWidth: false, padding: 10 }, mindmap: { useMaxWidth: false, padding: 14 }, timeline: { useMaxWidth: false },
    gantt: { useMaxWidth: false }, er: { useMaxWidth: false }, state: { useMaxWidth: false }, class: { useMaxWidth: false } })
  configured = key; cache.clear()
  return key
}
/** Renders Mermaid source to SVG markup (cached). */
export function renderDiagram(source) {
  if (!mermaid()) return Promise.resolve({ error: "图表组件未加载" })
  const theme = configure(), key = theme + "\n" + source
  if (cache.has(key)) return Promise.resolve(cache.get(key))
  if (pending.has(key)) return pending.get(key)
  const job = (async () => {
    let result
    try {
      await mermaid().parse(source)
      const { svg } = await mermaid().render("mmd-" + ++seq, source)
      result = { svg }
    } catch (e) {
      result = { error: friendly(e) }
      document.getElementById("dmmd-" + seq)?.remove() // mermaid leaves its error drawing in <body>
    }
    cache.set(key, result); pending.delete(key)
    return result
  })()
  pending.set(key, job)
  return job
}
function friendly(e) {
  const msg = String(e?.message ?? e ?? "").split("\n").filter(Boolean)
  const line = msg.find(l => /line \d+/i.test(l))
  const at = /line (\d+)/i.exec(line ?? "")?.[1]
  return (at ? `图表源码第 ${at} 行有语法错误` : "图表语法有误") + (msg[0] && !/^Parse error/i.test(msg[0]) ? `：${msg[0].slice(0, 80)}` : "")
}
export const DIAGRAM_KINDS = [
  { key: "flowchart", name: "流程图", head: /^(flowchart|graph)\b/ }, { key: "sequence", name: "时序图", head: /^sequenceDiagram\b/ },
  { key: "block", name: "线框图", head: /^block(-beta)?\b/ }, { key: "mindmap", name: "思维导图", head: /^mindmap\b/ },
  { key: "timeline", name: "时间线", head: /^timeline\b/ }, { key: "state", name: "状态图", head: /^stateDiagram/ },
  { key: "class", name: "类图", head: /^classDiagram\b/ }, { key: "er", name: "关系图", head: /^erDiagram\b/ },
  { key: "gantt", name: "甘特图", head: /^gantt\b/ }, { key: "pie", name: "饼图", head: /^pie\b/ },
]
export const kindName = source => DIAGRAM_KINDS.find(k => k.head.test(source.trim().split("\n").find(l => l.trim() && !l.trim().startsWith("%%"))?.trim() ?? ""))?.name ?? "图表"

/** Templates for 插入图表 (placeholder texts are examples for the author to replace). */
export const DIAGRAM_TEMPLATES = [
  { key: "flowchart", name: "流程图", desc: "步骤、判断与分支", icon: '<rect x="3" y="3" width="7" height="5" rx="1"/><rect x="14" y="16" width="7" height="5" rx="1"/><path d="M6.5 8v4.5a2 2 0 0 0 2 2H17.5V16"/>',
    source: "flowchart LR\n  A[开始] --> B{条件成立？}\n  B -->|是| C[执行步骤]\n  B -->|否| D[另一条路]\n  C --> E[结束]\n  D --> E" },
  { key: "sequence", name: "时序图", desc: "角色之间的往来", icon: '<path d="M6 3v18M18 3v18M6 8h12M18 14H6"/><path d="m15 5 3 3-3 3M9 11l-3 3 3 3"/>',
    source: "sequenceDiagram\n  participant 甲\n  participant 乙\n  甲->>乙: 提出请求\n  乙-->>甲: 给出答复\n  Note over 甲,乙: 补充说明" },
  { key: "block", name: "线框图", desc: "界面或版面的分区布局", icon: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 8h18M9 8v13"/>',
    source: "block\n  columns 3\n  header[\"顶栏：标题 · 搜索\"]:3\n  side[\"侧栏\"] main[\"主要内容\"]:2\n  footer[\"底栏\"]:3" },
  { key: "mindmap", name: "思维导图", desc: "从一个中心向外展开", icon: '<circle cx="12" cy="12" r="3"/><path d="M12 9V4M12 15v5M9 12H4M15 12h5"/><circle cx="12" cy="3" r="1"/><circle cx="12" cy="21" r="1"/><circle cx="3" cy="12" r="1"/><circle cx="21" cy="12" r="1"/>',
    source: "mindmap\n  root((中心主题))\n    分支一\n      细节\n    分支二\n    分支三" },
  { key: "timeline", name: "时间线", desc: "按时间排列的事件", icon: '<path d="M3 12h18"/><circle cx="6" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="18" cy="12" r="2"/><path d="M6 6v4M12 14v4M18 6v4"/>',
    source: "timeline\n  title 时间线标题\n  第一阶段 : 事件一\n  第二阶段 : 事件二 : 事件三\n  第三阶段 : 事件四" },
]

/** Rendered diagram for a ```mermaid block. Clicking it puts the cursor in the block (the source then shows). */
export class DiagramWidget extends WidgetType {
  constructor(source, from) { super(); this.source = source; this.from = from }
  eq(o) { return o.source === this.source }
  updateDOM(dom) { if (dom.__source === this.source) return true; return false }
  get estimatedHeight() { return 220 }
  toDOM(view) {
    const wrap = document.createElement("div"); wrap.className = "cm-md-diagram"; wrap.__source = this.source
    wrap.setAttribute("role", "img"); wrap.setAttribute("aria-label", kindName(this.source))
    wrap.innerHTML = `<div class="cm-md-diagram-canvas"><span class="cm-md-diagram-wait">正在绘制${kindName(this.source)}…</span></div>`
    if (!view.state.readOnly) {
      const edit = document.createElement("button"); edit.type = "button"; edit.className = "cm-md-diagram-edit"; edit.title = "编辑图表源码"
      edit.innerHTML = `<svg viewBox="0 0 24 24"><path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/></svg><span>编辑${kindName(this.source)}</span>`
      edit.addEventListener("mousedown", e => e.preventDefault())
      edit.addEventListener("click", () => openSource(view, wrap))
      wrap.appendChild(edit)
      wrap.addEventListener("dblclick", () => openSource(view, wrap))
    }
    paint(wrap.firstChild, this.source)
    return wrap
  }
  ignoreEvent() { return true } // a single click keeps reading; double-click or 编辑 opens the source
}
function openSource(view, wrap) {
  const pos = view.posAtDOM(wrap)
  const line = view.state.doc.lineAt(Math.min(view.state.doc.length, pos))
  const next = line.number < view.state.doc.lines ? view.state.doc.line(line.number + 1) : line
  view.focus(); view.dispatch({ selection: { anchor: next.to }, scrollIntoView: true })
}
/** Live preview under the source while the cursor is in the block. */
export class DiagramPreviewWidget extends WidgetType {
  constructor(source) { super(); this.source = source }
  eq(o) { return o.source === this.source }
  updateDOM(dom) { if (dom.__source === this.source) return true; dom.__source = this.source; paint(dom.querySelector(".cm-md-diagram-canvas"), this.source, true); return true }
  toDOM() {
    const d = document.createElement("div"); d.className = "cm-md-diagram preview"; d.__source = this.source
    d.innerHTML = `<div class="cm-md-diagram-head"><span>${kindName(this.source)} · 实时预览</span><span class="muted">光标移出代码块即完成</span></div><div class="cm-md-diagram-canvas"></div>`
    paint(d.querySelector(".cm-md-diagram-canvas"), this.source, true)
    return d
  }
  ignoreEvent() { return true }
}
/** Draws into a canvas element; a failed parse keeps the previous drawing (live preview) and shows the error. */
function paint(canvas, source, keep) {
  const token = (canvas.__token = (canvas.__token ?? 0) + 1)
  canvas.__source = source; canvas.__keep = !!keep
  if (!source.trim()) { canvas.innerHTML = '<span class="cm-md-diagram-wait">在代码块中输入图表内容</span>'; return }
  renderDiagram(source).then(r => {
    if (canvas.__token !== token || !canvas.isConnected && !keep) return
    canvas.querySelector(".cm-md-diagram-error")?.remove()
    if (r.svg) { canvas.innerHTML = r.svg; canvas.classList.remove("failed") }
    else {
      if (!keep || !canvas.querySelector("svg")) canvas.innerHTML = ""
      canvas.classList.toggle("failed", !canvas.querySelector("svg"))
      const e = document.createElement("div"); e.className = "cm-md-diagram-error"; e.textContent = r.error; canvas.appendChild(e)
    }
  })
}

/* 宣纸 / 玄墨 switch: redraw every diagram on the page with the new theme */
new MutationObserver(() => {
  const theme = isInk() ? "ink" : "paper"
  if (theme === configured) return
  for (const c of document.querySelectorAll(".cm-md-diagram-canvas")) if (c.__source != null) paint(c, c.__source, c.__keep)
}).observe(document.body, { attributes: true, attributeFilter: ["class"] })
