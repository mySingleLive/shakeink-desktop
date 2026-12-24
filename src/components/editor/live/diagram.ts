/**
 * docs/630 WYS-15 / §4.8 (port of design/markdown-wysiwyg/src/diagram.js, v17): Markdown (Mermaid) diagrams.
 * - Mermaid is loaded on the first diagram that has to be drawn (`import("mermaid")`, bundled locally, no network) and
 *   initialized with `securityLevel: "strict"`, `theme: "base"` and theme variables / CSS taken from the product
 *   tokens of the current `<html class="paper|ink">` theme. A theme switch redraws every diagram on the page.
 * - Rendering is async, serialized, and cached per theme + source. A failed parse keeps the last good drawing in the
 *   live preview under the source and shows 「图表源码第 N 行有语法错误」; Mermaid's temporary nodes never stay in <body>.
 *   A queued render whose source no canvas shows any more is skipped (typing in the source draws only the latest
 *   text). A failed Mermaid load is not cached: it shows 「图表组件加载失败」 and the next drawing loads again.
 * - Read-only views (split right, read-only editors, streaming panels): no edit button; a drawing is made only once the
 *   source has not changed for 400 ms, and a syntax error shows the source as a code block instead of an error notice.
 * - Widget roots carry `data-live-widget` and an `estimatedHeight`; a ResizeObserver asks CodeMirror to re-measure
 *   when a drawing arrives (plan §4.2 块控件高度). The root (`.cm-md-diagram`) holds the bordered card
 *   (`.cm-md-diagram-card`) and gives the space around it as padding: CodeMirror measures a block widget's border box,
 *   so a margin would be missing from its height map and every click below the diagram would land lower (BUG-630-01).
 */
import { WidgetType, type EditorView } from "@codemirror/view"
import { DIAGRAM_KINDS, diagramErrorText, kindName, repairBlockLabels, repairFlowchartLabels, repairSequenceParticipants } from "./diagram-text"

type Mermaid = typeof import("mermaid").default
type Result = { svg: string } | { error: string; parsed?: boolean }

/**
 * docs/701: the host side of the diagram selection. LiveSelectionAi registers per view; a press on a card selects the
 * whole diagram (the host resolves the block, shows the AI toolbar and keeps the card marked while it is the layer's
 * anchor).
 */
export interface DiagramTools {
  select(ctx: { wrap: HTMLElement; card: HTMLElement; preview: boolean }): void
  /** `wrap` given: only that card (nothing happens when it is not the selected one); `close`: the host closes its
   *  toolbar / request box as well. */
  drop(wrap: HTMLElement | null, close: boolean): void
  /** The widget's DOM was destroyed. The host keeps the selection when the card only left the viewport. */
  gone(wrap: HTMLElement, readOnly: boolean): void
  /** A card was created: the host hands a selection whose card had left the viewport back to it. */
  reborn(wrap: HTMLElement, card: HTMLElement, preview: boolean): void
  /** docs/702: the card's drawing status changed (drawn, failed to parse, Mermaid unavailable). */
  changed?(wrap: HTMLElement): void
}
export const diagramTools = new WeakMap<EditorView, DiagramTools>()

let loads = 0, renders = 0
let mermaidPromise: Promise<Mermaid> | null = null
/** WB-174: how many times Mermaid has been requested (0 until the first diagram is drawn, then 1). */
export const diagramLoadCount = () => loads
/** WB-164: how many Mermaid renders have run. */
export const diagramRenderCount = () => renders
/** WB-177: how Mermaid is imported; browser tests replace `load` to simulate a failed chunk load. */
export const mermaidImportForTests = { load: () => import("mermaid") }
function loadMermaid() {
  if (!mermaidPromise) { loads++; mermaidPromise = mermaidImportForTests.load().then(m => m.default, e => { mermaidPromise = null; throw e }) }
  return mermaidPromise
}

const root = () => document.documentElement
const themeName = () => root().classList.contains("ink") ? "ink" : "paper"
const css = (name: string, fallback = "") => getComputedStyle(root()).getPropertyValue(name).trim() || fallback
/* The font token references a next/font variable the desktop build may not define; then it is empty. */
const uiFont = () => css("--font-ui", '-apple-system, "PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif')

/** Mermaid theme variables from the editor's own tokens, so diagrams match 宣纸 / 玄墨 (design diagram.js). */
function themeVariables(ink: boolean) {
  const fg = css("--foreground"), card = css("--card"), border = css("--border")
  return {
    darkMode: ink, fontFamily: uiFont(), fontSize: "14px",
    background: card,
    primaryColor: ink ? "#1f1a17" : "#f6ecd6", primaryTextColor: fg, primaryBorderColor: ink ? "#6b5a4e" : "#c9a96a",
    secondaryColor: ink ? "#241c18" : "#efe2c4", secondaryTextColor: fg, secondaryBorderColor: ink ? "#5a4c42" : "#c2a46b",
    tertiaryColor: ink ? "#191513" : "#faf5e8", tertiaryTextColor: fg, tertiaryBorderColor: border,
    lineColor: ink ? "#8c7f74" : "#8a7553", textColor: fg,
    mainBkg: ink ? "#1f1a17" : "#f6ecd6", nodeBorder: ink ? "#6b5a4e" : "#c9a96a", nodeTextColor: fg,
    clusterBkg: ink ? "#15110f" : "#f4ead2", clusterBorder: border, titleColor: fg,
    edgeLabelBackground: card,
    actorBkg: ink ? "#1f1a17" : "#f6ecd6", actorBorder: ink ? "#6b5a4e" : "#c9a96a", actorTextColor: fg, actorLineColor: ink ? "#5a4c42" : "#c9b487",
    signalColor: fg, signalTextColor: fg, labelBoxBkgColor: card, labelBoxBorderColor: border,
    labelTextColor: fg, loopTextColor: fg, activationBkgColor: ink ? "#2a221d" : "#efe2c4", activationBorderColor: ink ? "#6b5a4e" : "#c9a96a",
    noteBkgColor: ink ? "#2a2018" : "#f7e9c3", noteBorderColor: ink ? "#7a6142" : "#d6b46a", noteTextColor: fg,
    git0: css("--primary"),
    cScale0: ink ? "#3a2a22" : "#efdcc0", cScale1: ink ? "#2c2a20" : "#e4e2c4", cScale2: ink ? "#22282a" : "#d8e4dc", cScale3: ink ? "#2a2230" : "#e6dcea", cScale4: ink ? "#302624" : "#f1d9d2",
    cScaleLabel0: fg, cScaleLabel1: fg, cScaleLabel2: fg, cScaleLabel3: fg, cScaleLabel4: fg,
  }
}
/** Shared look beyond the variables: no text halo, no colored thick lines, no brightened event boxes (v17). */
function themeCSS(ink: boolean) {
  const fg = css("--foreground"), muted = css("--muted-foreground"), primary = css("--primary"), card = css("--card")
  const line = ink ? "#8c7f74" : "#8a7553", node = ink ? "#1f1a17" : "#f6ecd6", border = ink ? "#6b5a4e" : "#c9a96a"
  const sections = ink ? ["#3a2a22", "#2c2a20", "#22282a", "#2a2230", "#302624"] : ["#f3e1c6", "#e9e6c9", "#dde8df", "#e9e0ec", "#f3ddd5"]
  const sec = sections.map((c, i) => `
  .section-${i} rect, .section-${i} path.node-bkg, .section-${i} circle, .section-${i} polygon { fill: ${c}; stroke: ${border}; stroke-width: 1px; }
  .section-${i} line, .section-edge-${i} { stroke: ${border} !important; }
  path.section-edge-${i}, .edge.section-edge-${i} { stroke: ${line}; stroke-width: 1.6px; opacity: .55; }`).join("")
  return `${sec}
  text, .nodeLabel, .label { stroke: none !important; stroke-width: 0 !important; paint-order: normal; }
  .mindmap-node .node-line-0, .mindmap-node line, .timeline-node line, [class*="node-line"] { stroke: ${border} !important; stroke-width: 1px !important; }
  .section-root rect, .section-root circle, .section-root path, .section--1 rect, .section--1 circle, .section--1 path { fill: ${ink ? "#3b231c" : "#f7e2d6"} !important; stroke: ${primary} !important; stroke-width: 1.4px !important; }
  .section-root text, .section--1 text, .section-root span, .section--1 span { fill: ${fg} !important; color: ${fg} !important; font-weight: 600; }
  .timeline-node text, .timeline-node span { font-weight: 500; }
  .timeline-node .node-bkg, .timeline-node rect, .timeline-node path { stroke: ${border} !important; stroke-width: 1px !important; }
  line.lineWrapper, .lineWrapper line, svg > g > line, g.lineWrapper { stroke: ${line} !important; stroke-width: 1.4px !important; }
  .eventWrapper { filter: none !important; }
  .timeline-node:not([class*="section-"]) rect, .eventWrapper rect, .eventWrapper path, g[class*="event"] rect, g[class*="event"] path.node-bkg { fill: ${node} !important; stroke: ${border} !important; stroke-width: 1px !important; }
  .titleText, .timeline .title, text.titleText { font-size: 16px !important; font-weight: 600 !important; fill: ${fg} !important; }
  path[stroke-dasharray], line[stroke-dasharray] { stroke: ${muted} !important; stroke-width: 1px !important; opacity: .6; }
  .node rect, .node polygon, .node circle, .node ellipse, .node path { stroke-width: 1.2px; }
  .node rect { rx: 6px; ry: 6px; }
  .flowchart-link, .edgePath .path, .messageLine0, .messageLine1, .relation { stroke-width: 1.3px; }
  .node .label, .nodeLabel, .edgeLabel, .messageText, .actor, .label text { font-size: 14px; }
  .edgeLabel { font-size: 12.5px; color: ${muted}; }
  .edgeLabel rect, .edgeLabel p { background: ${card}; }
  .node.decision polygon, .node polygon { fill: ${ink ? "#2b1d18" : "#f8e4d6"}; stroke: ${primary}; }
  .block .node rect, g.block rect { rx: 4px; ry: 4px; }`
}

/** Elements that load or embed something: never kept in labels or drawings. */
const LOADING_TAGS = ["style", "script", "img", "image", "picture", "source", "video", "audio", "track", "iframe", "frame", "object", "embed", "link", "meta", "base", "form", "input", "svg", "math", "use"]
let configured = ""
let seq = 0
let queue: Promise<unknown> = Promise.resolve()
const cache = new Map<string, Result>()
const pending = new Map<string, Promise<Result | null>>()
export const LOAD_FAILED = "图表组件加载失败"
/** Some canvas on the page is still waiting for a drawing of `source`. */
const wanted = (source: string) =>
  [...document.querySelectorAll<Canvas>(".cm-md-diagram-canvas")].some(c => c.__diagram?.source === source) ||
  [...document.querySelectorAll<HTMLElement & { __chatDiagram?: { source: string } }>(".chat-diagram-canvas")].some(c => c.__chatDiagram?.source === source)
function configure(mermaid: Mermaid, theme: string) {
  if (configured === theme) return
  const ink = theme === "ink"
  mermaid.initialize({
    startOnLoad: false, securityLevel: "strict", theme: "base", look: "classic", suppressErrorRendering: true,
    // Label HTML is sanitized with this instead of Mermaid's default (which keeps <img src>): Mermaid lays labels out
    // in the live document, so nothing in a label may load (offline rule, WB-176) or carry styles with url().
    dompurifyConfig: { FORBID_TAGS: [...LOADING_TAGS], FORBID_ATTR: ["style", "src", "srcset", "href", "xlink:href", "action", "formaction", "background", "poster"] },
    // A %%{init}%% directive in the source may not loosen these.
    secure: ["secure", "securityLevel", "startOnLoad", "maxTextSize", "suppressErrorRendering", "maxEdges", "dompurifyConfig", "themeCSS", "htmlLabels"],
    themeVariables: themeVariables(ink), themeCSS: themeCSS(ink),
    flowchart: { curve: "basis", padding: 10, nodeSpacing: 28, rankSpacing: 40, diagramPadding: 4, htmlLabels: true, useMaxWidth: false, wrappingWidth: 160 },
    sequence: { useMaxWidth: false, mirrorActors: false, actorMargin: 60, boxMargin: 8, messageFontSize: 14, noteFontSize: 13 },
    block: { useMaxWidth: false, padding: 10 }, mindmap: { useMaxWidth: false, padding: 14 }, timeline: { useMaxWidth: false },
    gantt: { useMaxWidth: false }, er: { useMaxWidth: false }, state: { useMaxWidth: false }, class: { useMaxWidth: false },
  })
  configured = theme
}
/** Mermaid's temporary render nodes (`#d<id>` wrapper, `#<id>` svg) are removed even when a render throws (WB-177). */
function removeLeftovers(id: string) {
  document.getElementById("d" + id)?.remove()
  document.getElementById(id)?.remove()
  document.getElementById("i" + id)?.remove()
}

/**
 * BUG-630-02: Mermaid 12's block diagram layout (`setBlockSizes`) builds a debug string with `JSON.stringify` of a d3
 * selection whatever the log level, and d3's `select(string)` keeps `document.documentElement` as the selection's
 * parent. In the app React renders <html>, which then holds a `__reactFiber$…` fiber pointing back at it, so the
 * stringify throws "Converting circular structure to JSON" and the 线框图 never draws. While a block diagram renders,
 * <html> serializes as a plain marker: a non-enumerable own `toJSON`, removed afterwards only if it is still the one
 * put there (review S4). Other diagram kinds, and an element that already has a `toJSON`, are left alone; renders run
 * one at a time. Nothing else about the element or the render changes.
 */
const BLOCK_NAME = DIAGRAM_KINDS.find(k => k.key === "block")!.name
async function withSerializableRoot<T>(source: string, run: () => Promise<T>): Promise<T> {
  const el = document.documentElement as HTMLElement & { toJSON?: unknown }
  // kindName: the first line after the frontmatter and %% comments (`block` / `block-beta` → 线框图).
  if (kindName(source) !== BLOCK_NAME || "toJSON" in el) return run()
  const marker = () => "<html>"
  Object.defineProperty(el, "toJSON", { value: marker, configurable: true, writable: true, enumerable: false })
  try { return await run() } finally { if (Object.getOwnPropertyDescriptor(el, "toJSON")?.value === marker) delete el.toJSON }
}

/** A source Mermaid rejects is tried again after the label repairs: the source to draw, or null when none parses. */
async function repairable(mermaid: Mermaid, source: string, error: unknown): Promise<string | null> {
  const editorPrefix = /^\s*textmate[ \t]+flowchart\s/u.test(source)
  if (!editorPrefix && (!(error instanceof Error) || !/^(?:Parse|Lexical) error on line /u.test(error.message))) return null
  const repaired = repairFlowchartLabels(source) ?? repairSequenceParticipants(source) ?? repairBlockLabels(source)
  return repaired && await mermaid.parse(repaired, { suppressErrors: true }) ? repaired : null
}

/**
 * Renders Mermaid source to SVG markup for the current theme (cached; renders run one at a time). Resolves null when
 * the render was skipped because no canvas shows that source any more.
 */
export function renderDiagram(source: string): Promise<Result | null> {
  const theme = themeName(), key = theme + "\n" + source
  const hit = cache.get(key)
  if (hit) return Promise.resolve(hit)
  const waiting = pending.get(key)
  if (waiting) return waiting
  const job = queue.then(async (): Promise<Result | null> => {
    if (!wanted(source)) { pending.delete(key); return null }
    let mermaid: Mermaid
    try { mermaid = await loadMermaid() } catch {
      pending.delete(key)
      return { error: LOAD_FAILED }
    }
    let result: Result, parsed = false
    const id = `live-mmd-${++seq}`
    try {
      configure(mermaid, theme)
      let input = source
      try { await mermaid.parse(source) } catch (error) {
        const repaired = await repairable(mermaid, source, error)
        if (!repaired) throw error
        input = repaired
      }
      parsed = true
      renders++
      result = { svg: (await withSerializableRoot(input, () => mermaid.render(id, input))).svg }
    } catch (e) {
      // parsed: valid Mermaid whose drawing failed (docs/702's syntax check must not take it for invalid).
      result = { error: diagramErrorText(e), ...(parsed ? { parsed: true } : {}) }
    } finally { removeLeftovers(id) }
    cache.set(key, result)
    if (cache.size > 200) cache.delete(cache.keys().next().value!)
    pending.delete(key)
    return result
  })
  queue = job.catch(() => {})
  pending.set(key, job)
  return job
}
/**
 * docs/701: whether `source` parses, after the same repairs as a drawing; "unavailable" when Mermaid cannot load (the
 * card cannot draw then either, so a result is not refused for it). Runs in the render queue: `configure` is global.
 */
export function diagramSyntax(source: string): Promise<"ok" | "invalid" | "unavailable"> {
  const verdict = (r: Result): "ok" | "invalid" | "unavailable" => "svg" in r || r.parsed ? "ok" : r.error === LOAD_FAILED ? "unavailable" : "invalid"
  // docs/702: the result card draws first in the same queue, so a drawing already cached for this source (now, or by
  // the time the job runs) answers the check without parsing the source again.
  const hit = cached(source)
  if (hit) return Promise.resolve(verdict(hit))
  const job = queue.then(async (): Promise<"ok" | "invalid" | "unavailable"> => {
    const again = cached(source)
    if (again) return verdict(again)
    let mermaid: Mermaid
    try { mermaid = await loadMermaid() } catch { return "unavailable" }
    try {
      configure(mermaid, themeName())
      try { await mermaid.parse(source); return "ok" } catch (error) { return await repairable(mermaid, source, error) ? "ok" : "invalid" }
    } catch { return "invalid" }
  })
  queue = job.catch(() => {})
  return job
}
/** Cached result for the current theme, if any (read-only views show it without waiting). */
const cached = (source: string) => cache.get(themeName() + "\n" + source)
/** The same cached result for the chat diagram card (docs/647): a hit paints at once, without a source flash. */
export const cachedDiagram = cached

/**
 * The drawing as nodes, parsed inert in a <template>. Defense in depth on top of Mermaid's strict sanitizing: nothing
 * that could load (img / image / iframe / external href / url() / @import) or run (script, on* attributes) is kept.
 */
function svgNodes(svg: string): DocumentFragment {
  const t = document.createElement("template")
  t.innerHTML = svg
  const content = t.content
  for (const el of content.querySelectorAll("script, img, image, picture, iframe, frame, object, embed, link, meta, base, audio, video, source, track")) el.remove()
  for (const el of content.querySelectorAll("*")) {
    for (const a of [...el.attributes]) {
      const name = a.name.toLowerCase(), value = a.value.trim()
      if (name.startsWith("on")) el.removeAttribute(a.name)
      else if ((name === "href" || name === "xlink:href" || name === "src") && !value.startsWith("#")) el.removeAttribute(a.name)
    }
  }
  for (const style of content.querySelectorAll("style")) {
    style.textContent = (style.textContent ?? "").replace(/@import[^;]*;?/gi, "").replace(/url\(\s*(['"]?)(?!#|data:)[^)]*\)/gi, "none")
  }
  return content
}

/** Exported for the chat diagram card (docs/647): the same defense in depth as the live widget. */
export const diagramSvgNodes = svgNodes

/* ---------- painting ---------- */

/** docs/702: what a canvas shows: still drawing, a drawing, a syntax error, or Mermaid unavailable. */
export type DiagramStatus = "drawing" | "ok" | "error" | "unavailable"
interface CanvasState { token: number; source: string; keep: boolean; quiet: boolean; timer: ReturnType<typeof setTimeout> | 0; status: DiagramStatus; view?: EditorView; wrap?: HTMLElement }
type Canvas = HTMLElement & { __diagram?: CanvasState }
/** Read-only (streaming) views draw once the source has been unchanged this long (plan §4.2 流式只读). */
export const STREAM_QUIET_MS = 400

const message = (canvas: HTMLElement, cls: string, text: string) => {
  const el = document.createElement(cls === "cm-md-diagram-src" ? "pre" : "span"); el.className = cls; el.textContent = text
  canvas.replaceChildren(el)
}
/**
 * Draws `source` into a canvas. `keep`: a failed parse keeps the previous drawing (live preview under the source).
 * `quiet`: read-only — wait for the source to settle and never show the error notice (the source shows instead);
 * `now`: draw without waiting (a theme switch redraws a settled source).
 */
function paint(canvas: Canvas, source: string, { keep = false, quiet = false, now = false, view, wrap }: { keep?: boolean; quiet?: boolean; now?: boolean; view?: EditorView; wrap?: HTMLElement } = {}) {
  const state = canvas.__diagram ??= { token: 0, source, keep, quiet, timer: 0, status: "drawing" }
  const token = ++state.token
  // docs/702: the status follows what the canvas shows; a change tells the host (修复语法 appears / disappears).
  const setStatus = (next: DiagramStatus) => {
    if (state.status === next) return
    state.status = next
    if (state.view && state.wrap) diagramTools.get(state.view)?.changed?.(state.wrap)
  }
  if (state.source !== source) setStatus("drawing")
  Object.assign(state, { source, keep, quiet, view, wrap })
  if (state.timer) { clearTimeout(state.timer); state.timer = 0 }
  if (!source.trim()) { message(canvas, "cm-md-diagram-wait", "在代码块中输入图表内容"); canvas.classList.remove("failed"); setStatus("ok"); return }
  const show = (r: Result | null) => {
    if (!r || state.token !== token) return
    canvas.querySelector(":scope > .cm-md-diagram-error")?.remove()
    if ("svg" in r) { canvas.replaceChildren(svgNodes(r.svg)); canvas.classList.remove("failed"); setStatus("ok"); return }
    setStatus(r.error === LOAD_FAILED ? "unavailable" : "error")
    const hasSvg = !!canvas.querySelector(":scope > svg")
    if (quiet) { if (!hasSvg) message(canvas, "cm-md-diagram-src", source); return }
    if (!keep || !hasSvg) canvas.replaceChildren()
    canvas.classList.toggle("failed", !canvas.querySelector(":scope > svg"))
    const e = document.createElement("div"); e.className = "cm-md-diagram-error"; e.setAttribute("role", "status"); e.textContent = r.error
    canvas.appendChild(e)
  }
  const hit = cached(source)
  if (hit && ("svg" in hit || !quiet)) { show(hit); return }
  const hasSvg = !!canvas.querySelector(":scope > svg")
  if (quiet && !now) {
    if (!hasSvg) message(canvas, "cm-md-diagram-src", source)
    state.timer = setTimeout(() => { state.timer = 0; if (state.token === token) void renderDiagram(source).then(show) }, STREAM_QUIET_MS)
    return
  }
  if (!hasSvg) { if (quiet) message(canvas, "cm-md-diagram-src", source); else message(canvas, "cm-md-diagram-wait", `正在绘制${kindName(source)}…`) }
  void renderDiagram(source).then(show)
}

/** docs/702: what the canvas of a diagram card shows right now; null when the card has no canvas state yet. */
export function diagramStatus(card: HTMLElement): DiagramStatus | null {
  return card.querySelector<Canvas>(".cm-md-diagram-canvas")?.__diagram?.status ?? null
}

/* 宣纸 / 玄墨 switch: redraw every diagram on the page with the new theme (started with the first diagram widget). */
let observing = false
function observeTheme() {
  if (observing || typeof MutationObserver === "undefined") return
  observing = true
  let last = themeName()
  new MutationObserver(() => {
    const now = themeName()
    if (now === last) return
    last = now
    for (const c of document.querySelectorAll<Canvas>(".cm-md-diagram-canvas")) {
      const s = c.__diagram
      if (s) paint(c, s.source, { keep: s.keep, quiet: s.quiet, now: true, view: s.view, wrap: s.wrap })
    }
  }).observe(root(), { attributes: true, attributeFilter: ["class"] })
}

/* ---------- widgets ---------- */

type Measured = HTMLElement & { __resize?: ResizeObserver; __view?: EditorView; __readOnly?: boolean }
/** The widget root and the card inside it (the root's padding is the space around the card, see the header). */
function widgetRoot(cls: string, view: EditorView): { root: Measured; card: HTMLElement } {
  const el: Measured = document.createElement("div"); el.className = cls; el.setAttribute("data-live-widget", "")
  const card = document.createElement("div"); card.className = "cm-md-diagram-card"; el.append(card)
  if (typeof ResizeObserver !== "undefined") { el.__resize = new ResizeObserver(() => view.requestMeasure()); el.__resize.observe(el) }
  observeTheme()
  return { root: el, card }
}
const canvasOf = (dom: HTMLElement) => dom.querySelector<Canvas>(".cm-md-diagram-canvas")!

/** docs/701: a press on the card (not on 「编辑××」) selects the whole diagram; the host marks the card. */
function selectable(card: HTMLElement, wrap: Measured, view: EditorView, preview: boolean, readOnly: boolean) {
  card.addEventListener("mousedown", e => { if (e.button === 0 && !(e.target as Element).closest(".cm-md-diagram-edit")) diagramTools.get(view)?.select({ wrap, card, preview }) })
  wrap.__view = view; wrap.__readOnly = readOnly
  // A widget's position is known once the view has inserted it: a selection whose card left the viewport
  // (CodeMirror destroys widgets outside it) is handed its card back here — tried at once and after the frame.
  const hand = () => { if (wrap.isConnected) diagramTools.get(view)?.reborn(wrap, card, preview) }
  queueMicrotask(hand); requestAnimationFrame(hand)
}
/** The widget's DOM was destroyed (its source was opened, the block changed, the editor turned read-only, or the card
 *  left the viewport): the host decides whether the selection goes. */
function dropDiagram(dom: HTMLElement) { const view = (dom as Measured).__view; if (view) diagramTools.get(view)?.gone(dom, !!(dom as Measured).__readOnly) }

/** Puts the cursor at the end of the block's first source line: the source then shows with the live preview. */
function openSource(view: EditorView, wrap: HTMLElement) {
  const pos = view.posAtDOM(wrap), doc = view.state.doc
  const line = doc.lineAt(Math.min(doc.length, pos)), next = line.number < doc.lines ? doc.line(line.number + 1) : line
  view.focus()
  view.dispatch({ selection: { anchor: next.to }, scrollIntoView: true, userEvent: "select" })
}

/**
 * Rendered diagram of a ```mermaid block (cursor outside the block). A single click keeps reading; double-click or
 * 「编辑××」 opens the source. Read-only views get neither.
 */
export class DiagramWidget extends WidgetType {
  constructor(readonly source: string, readonly readOnly: boolean) { super() }
  eq(o: DiagramWidget) { return o.source === this.source && o.readOnly === this.readOnly }
  get estimatedHeight() { return 220 }
  toDOM(view: EditorView) {
    const { root: wrap, card } = widgetRoot("cm-md-diagram", view), name = kindName(this.source)
    wrap.setAttribute("role", "img"); wrap.setAttribute("aria-label", name)
    const canvas = document.createElement("div"); canvas.className = "cm-md-diagram-canvas"; card.append(canvas)
    if (!this.readOnly) {
      const edit = document.createElement("button"); edit.type = "button"; edit.className = "cm-md-diagram-edit"; edit.title = "编辑图表源码"
      edit.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/></svg><span></span>'
      edit.querySelector("span")!.textContent = `编辑${name}`
      edit.addEventListener("mousedown", e => e.preventDefault())
      edit.addEventListener("click", () => openSource(view, wrap))
      card.append(edit)
      // On the card, as the design's widget (v23 diagram.js:148): the spacing around it is not part of the diagram.
      card.addEventListener("dblclick", e => { e.preventDefault(); openSource(view, wrap) })
    }
    selectable(card, wrap, view, false, this.readOnly)
    paint(canvas, this.source, { quiet: this.readOnly, view, wrap })
    return wrap
  }
  updateDOM(dom: HTMLElement, view: EditorView, from: DiagramWidget) {
    if (from.readOnly !== this.readOnly) return false
    const name = kindName(this.source)
    dom.setAttribute("aria-label", name)
    const label = dom.querySelector(".cm-md-diagram-edit span")
    if (label) label.textContent = `编辑${name}`
    paint(canvasOf(dom), this.source, { quiet: this.readOnly, view, wrap: dom })
    return true
  }
  destroy(dom: HTMLElement) { (dom as Measured).__resize?.disconnect(); const s = canvasOf(dom)?.__diagram; if (s?.timer) clearTimeout(s.timer); dropDiagram(dom) }
  ignoreEvent() { return true }
}

/** Live preview under the source while the cursor is in the block; a parse error keeps the last good drawing. */
export class DiagramPreviewWidget extends WidgetType {
  constructor(readonly source: string) { super() }
  eq(o: DiagramPreviewWidget) { return o.source === this.source }
  get estimatedHeight() { return 240 }
  toDOM(view: EditorView) {
    const { root: d, card } = widgetRoot("cm-md-diagram preview", view)
    const head = document.createElement("div"); head.className = "cm-md-diagram-head"
    const title = document.createElement("span"); title.textContent = `${kindName(this.source)} · 实时预览`
    const hint = document.createElement("span"); hint.className = "muted"; hint.textContent = "光标移出代码块即完成"
    head.append(title, hint)
    const canvas = document.createElement("div"); canvas.className = "cm-md-diagram-canvas"
    card.append(head, canvas)
    selectable(card, d, view, true, view.state.readOnly)
    paint(canvas, this.source, { keep: true, view, wrap: d })
    return d
  }
  updateDOM(dom: HTMLElement, view: EditorView) {
    const title = dom.querySelector(".cm-md-diagram-head span")
    if (title) title.textContent = `${kindName(this.source)} · 实时预览`
    paint(canvasOf(dom), this.source, { keep: true, view, wrap: dom })
    return true
  }
  destroy(dom: HTMLElement) { (dom as Measured).__resize?.disconnect(); dropDiagram(dom) }
  ignoreEvent() { return true }
}
