import test from "node:test"
import assert from "node:assert/strict"
import { mkdir } from "node:fs/promises"
import { assertLineProbe, bundle, clickAt, HARNESS, lineProbe, scenario, useBrowser, type Ctx } from "../helpers/markdown-live-fixture"

// docs/630 test cases §3.10 (WB-160–WB-177) and WB-33 (inline formulas); phase 4. Real MarkdownEditor (live) with real
// Mermaid 12 and KaTeX bundled into the page (esbuild, no splitting: lazy loading is observed with the load counters
// of diagram.ts / math.ts). Every request leaves through the fixture's router and is aborted and recorded (must be
// none). Keys are CDP key events (docs/598). Browser-simulation evidence only; CSP and the packaged chunks are WE-07.
const EVIDENCE = "docs/630-markdown-wysiwyg-evidence/browser"
const built = bundle("markdown-live-diagram", HARNESS + String.raw`
import {DIAGRAM_TEMPLATES} from './src/components/editor/live/diagram-text';
import {diagramLoadCount,diagramRenderCount,mermaidImportForTests} from './src/components/editor/live/diagram';
import {mathLoadCount} from './src/components/editor/live/math';
import {StoryActivityPanel} from './src/components/content/StoryWorkflowPanel';
import {useStoryActivityStore} from './src/stores/story-activity';
f.templates=DIAGRAM_TEMPLATES;
f.loads=()=>({diagram:diagramLoadCount(),math:mathLoadCount()});f.renders=diagramRenderCount;f.mermaidImport=mermaidImportForTests;
f.activity=text=>useStoryActivityStore.setState({activity:{novelId:'n1',conversationId:'conv-1',toolCallId:'tc',title:'修改',text,targetTabId:'t',state:'working'}});
f.mountActivity=()=>f.render(<div style={{height:'100%',display:'flex',flexDirection:'column'}}><StoryActivityPanel novelId='n1'/></div>,{width:900,height:600});
`)
useBrowser()

const harness = (p: Record<string, unknown>) => `window.f.harness(${JSON.stringify(p)})`
const T = { flowchart: 0, sequence: 1, block: 2, mindmap: 3, timeline: 4 } as const
const templates = (ctx: Ctx) => ctx.ev<{ key: string; name: string; source: string }[]>("f.templates")
const block = (source: string) => "```mermaid\n" + source + "\n```"
/** Rendered (collapsed) diagram widgets in view 0. */
const DIAGRAMS = "document.querySelectorAll('.cm-content .cm-md-diagram:not(.preview)')"
const PREVIEW = "document.querySelector('.cm-content .cm-md-diagram.preview')"
const svgCount = (ctx: Ctx) => ctx.ev<number>(`[...${DIAGRAMS}].filter(d=>d.querySelector('.cm-md-diagram-canvas > svg')).length`)
const until = (ctx: Ctx, expr: string, what: string, timeout = 15000) =>
  ctx.page.waitForFunction(`(()=>{const f=window.f;return ${expr}})()`, undefined, { timeout }).catch(() => { throw new Error(`timed out: ${what}`) })
const errors = (ctx: Ctx) => ctx.ev<string[]>("[...document.querySelectorAll('.cm-md-diagram-error')].map(e=>e.textContent)")
async function insertFromMenu(ctx: Ctx, name: string) {
  await ctx.page.mouse.move(300, 100)
  await ctx.page.getByRole("button", { name: "插入图表" }).click()
  await ctx.page.getByRole("menu").getByRole("menuitem", { name: new RegExp(name) }).click(); await ctx.frames()
}
const viewButton = (ctx: Ctx, label: string) => ctx.page.locator(`.desktop-markdown-editor[data-live-editor] .md-modes [aria-label="${label}"]`)
/** Text of the lines of view 0 (widgets excluded). */
const lineTexts = (ctx: Ctx) => ctx.ev<string[]>("[...document.querySelectorAll('.cm-content > .cm-line')].map(l=>l.textContent)")

test("WB-160: 插入流程图：单独成段、立即渲染 SVG、有判断节点与连线文字、无错误提示", () => scenario(built, { mount: harness({ value: "第一段\n\n第二段" }) }, async ctx => {
  const t = await templates(ctx)
  assert.deepEqual(await ctx.ev("f.loads()"), { diagram: 0, math: 0 })
  await clickAt(ctx.page, 3, 0, "right")
  await insertFromMenu(ctx, "流程图")
  assert.equal(await ctx.ev("f.current"), "第一段\n\n" + block(t[T.flowchart].source) + "\n\n第二段")
  await until(ctx, `${DIAGRAMS}.length===1&&!!${DIAGRAMS}[0].querySelector('.cm-md-diagram-canvas > svg')`, "flowchart svg")
  const facts = await ctx.ev<{ decision: number; labels: string[]; nodes: string[]; widget: boolean; aria: string | null }>(`(()=>{const d=${DIAGRAMS}[0],s=d.querySelector('svg');return {
    decision:s.querySelectorAll('.node polygon').length,
    labels:[...new Set([...s.querySelectorAll('g.edgeLabel')].map(e=>e.textContent.trim()).filter(Boolean))],
    nodes:[...s.querySelectorAll('.node')].map(n=>n.textContent.trim()),
    widget:d.hasAttribute('data-live-widget'),aria:d.getAttribute('aria-label')}})()`)
  assert.equal(facts.decision, 1, "one decision node")
  assert.deepEqual(facts.labels.sort(), ["否", "是"])
  assert.ok(facts.nodes.includes("条件成立？") && facts.nodes.includes("开始"), facts.nodes.join(","))
  assert.equal(facts.widget, true); assert.equal(facts.aria, "流程图")
  assert.deepEqual(await errors(ctx), [])
  assert.deepEqual(await ctx.ev("f.loads().diagram"), 1)
  // The cursor sits on the blank line after the block, outside it: the diagram stays drawn.
  const head = await ctx.ev<number>("f.view().state.selection.main.head")
  assert.equal(head, ("第一段\n\n" + block(t[T.flowchart].source) + "\n").length)
  // WB-167 (insert and edit undone step by step): edit the inserted diagram, then ⌘Z goes back through the inserted
  // text to the original.
  const inserted = await ctx.ev<string>("f.current")
  await ctx.page.locator(".cm-content .cm-md-diagram").hover()
  await ctx.page.locator(".cm-content .cm-md-diagram-edit").click(); await ctx.frames()
  await until(ctx, `!!${PREVIEW}`, "source open")
  await ctx.key("End"); await ctx.key("Enter"); await ctx.insert("  E --> F[补充]")
  const edited = await ctx.ev<string>("f.current")
  assert.ok(edited.includes("  E --> F[补充]") && edited !== inserted)
  const seen: string[] = []
  for (let i = 0; i < 20 && (await ctx.ev("f.current")) !== "第一段\n\n第二段"; i++) { await ctx.key("z", ["Meta"]); seen.push(await ctx.ev<string>("f.current")) }
  assert.equal(await ctx.ev("f.current"), "第一段\n\n第二段", "back to the original")
  assert.ok(seen.includes(inserted), "the undo steps pass through the inserted diagram before removing it")
  await until(ctx, `${DIAGRAMS}.length===0&&!${PREVIEW}`, "no diagram after undoing the insert")
}))

test("WB-161 / WB-162: 连续插入其余四种各自成块并全部渲染；线框图栅格布局", () => scenario(built, { mount: harness({ value: "开头" }) }, async ctx => {
  await clickAt(ctx.page, 2, 0, "right")
  for (const name of ["流程图", "时序图", "线框图", "思维导图", "时间线"]) await insertFromMenu(ctx, name)
  const value = await ctx.ev<string>("f.current")
  assert.equal(value.split("```\n\n```mermaid").length - 1, 4, "four blocks follow another block, each its own paragraph")
  const t = await templates(ctx)
  for (const tpl of t) assert.ok(value.includes(block(tpl.source)), tpl.key)
  await until(ctx, `${DIAGRAMS}.length===5&&[...${DIAGRAMS}].every(d=>d.querySelector('.cm-md-diagram-canvas > svg'))`, "five svgs")
  assert.deepEqual(await errors(ctx), [])
  assert.deepEqual(await ctx.ev(`[...${DIAGRAMS}].map(d=>d.getAttribute('aria-label'))`), ["流程图", "时序图", "线框图", "思维导图", "时间线"])
  // WB-162: header and footer span the 3 columns (same width); side and main share a row, side narrower.
  const boxes = await ctx.ev<Record<string, { x: number; y: number; w: number; h: number }>>(`(()=>{const s=${DIAGRAMS}[2].querySelector('svg'),out={};
    for(const n of s.querySelectorAll('.node')){const t=n.textContent.trim(),k=t.startsWith('顶栏')?'header':t==='侧栏'?'side':t==='主要内容'?'main':t==='底栏'?'footer':null;
      if(!k)continue;const r=(n.querySelector('rect,path,polygon')??n).getBoundingClientRect();out[k]={x:r.x,y:r.y,w:r.width,h:r.height}}return out})()`)
  assert.deepEqual(Object.keys(boxes).sort(), ["footer", "header", "main", "side"])
  assert.ok(Math.abs(boxes.header.w - boxes.footer.w) < 1, `header ${boxes.header.w} footer ${boxes.footer.w}`)
  assert.ok(Math.abs(boxes.side.y - boxes.main.y) < 1, "side and main on one row")
  assert.ok(boxes.side.w < boxes.main.w, "side narrower than main")
  assert.ok(boxes.header.y < boxes.side.y && boxes.side.y < boxes.footer.y, "header / body / footer rows")
  await mkdir(EVIDENCE, { recursive: true })
  await ctx.ev(`${DIAGRAMS}[2].scrollIntoView({block:'center'})`); await ctx.frames()
  await ctx.page.screenshot({ path: `${EVIDENCE}/wb-162-wireframe.png` })
}))

test("WB-163–WB-167: 双击/「编辑流程图」打开源码与实时预览、行左「图表」；编辑、语法错误、移出、撤销", () => scenario(built, { mount: harness({ value: "前文\n\n" + "```mermaid\nflowchart LR\n  A[开始] --> B[结束]\n```" + "\n\n后文" }) }, async ctx => {
  const original = await ctx.ev<string>("f.current")
  await until(ctx, `!!${DIAGRAMS}[0]?.querySelector('.cm-md-diagram-canvas > svg')`, "initial svg")
  // Double-click the drawing.
  const box = (await ctx.page.locator(".cm-content .cm-md-diagram").boundingBox())!
  await ctx.page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2); await ctx.frames()
  await until(ctx, `!!${PREVIEW}`, "preview after double-click")
  const lines = await lineTexts(ctx)
  assert.ok(lines.includes("```mermaid") && lines.includes("flowchart LR") && lines.includes("  A[开始] --> B[结束]"), lines.join("|"))
  assert.equal(await ctx.ev("document.querySelector('.cm-content > .cm-line[data-md-label]')?.textContent"), "```mermaid", "first source line labelled")
  assert.equal(await ctx.ev("document.querySelector('.cm-content > .cm-line[data-md-label]')?.getAttribute('data-md-label')"), "图表")
  assert.equal(await ctx.ev(`${PREVIEW}.querySelector('.cm-md-diagram-head').textContent`), "流程图 · 实时预览光标移出代码块即完成")
  await until(ctx, `!!${PREVIEW}.querySelector('.cm-md-diagram-canvas > svg')`, "preview svg")
  const previewTop = await ctx.ev<number>(`${PREVIEW}.getBoundingClientRect().top`)
  const lastLineBottom = await ctx.ev<number>("(()=>{const ls=[...document.querySelectorAll('.cm-content > .cm-line')].filter(l=>l.textContent==='```');return ls[0].getBoundingClientRect().bottom})()")
  assert.ok(previewTop >= lastLineBottom - 1, "preview under the source")
  assert.equal(await ctx.ev("f.view().state.doc.lineAt(f.view().state.selection.main.head).text"), "flowchart LR", "cursor at the end of the first source line")
  assert.equal(await ctx.ev("f.changes.length"), 0, "opening the source changes nothing")

  // WB-164: edit — a new node appears in the preview.
  const end = await ctx.ev<number>("f.view().state.doc.line(5).to")
  await clickAt(ctx.page, end, 0, "right"); await ctx.key("Enter"); await ctx.insert("  B --> C[新节点]")
  await until(ctx, `[...${PREVIEW}.querySelectorAll('.node')].some(n=>n.textContent.trim()==='新节点')`, "new node in preview")
  assert.deepEqual(await errors(ctx), [])

  // WB-165: a syntax error keeps the last drawing and names the line; fixing it removes the notice.
  await ctx.key("Enter"); await ctx.insert("  C --> ")
  await until(ctx, `${PREVIEW}.querySelector('.cm-md-diagram-error')?.textContent.length>0`, "error notice")
  assert.match((await errors(ctx))[0], /^图表源码第 \d+ 行有语法错误$/)
  assert.equal(await ctx.ev(`[...${PREVIEW}.querySelectorAll('.node')].some(n=>n.textContent.trim()==='新节点')`), true, "last good drawing kept")
  await ctx.insert("D[终点]")
  await until(ctx, `!${PREVIEW}.querySelector('.cm-md-diagram-error')&&[...${PREVIEW}.querySelectorAll('.node')].some(n=>n.textContent.trim()==='终点')`, "fixed")

  // WB-166: leaving the block restores the drawing, with the edits.
  const after = await ctx.ev<number>("f.view().state.doc.length")
  await clickAt(ctx.page, after, 0, "right")
  await until(ctx, `!${PREVIEW}&&${DIAGRAMS}.length===1&&[...${DIAGRAMS}[0].querySelectorAll('.node')].some(n=>n.textContent.trim()==='终点')`, "collapsed with edits")
  assert.ok(!(await lineTexts(ctx)).some(l => l.includes("mermaid")), "source hidden again")

  // Hover → 「编辑流程图」 opens the source too.
  await ctx.page.locator(".cm-content .cm-md-diagram").hover()
  const edit = ctx.page.locator(".cm-content .cm-md-diagram-edit")
  assert.equal(await edit.textContent(), "编辑流程图")
  assert.equal(await edit.isVisible(), true)
  await edit.click(); await ctx.frames()
  await until(ctx, `!!${PREVIEW}`, "preview after 编辑流程图")
  await ctx.key("ArrowDown", ["Meta"])

  // WB-167: ⌘Z steps back to the original text.
  for (let i = 0; i < 20 && (await ctx.ev("f.current")) !== original; i++) await ctx.key("z", ["Meta"])
  assert.equal(await ctx.ev("f.current"), original)
  await ctx.key("ArrowDown", ["Meta"])
  await until(ctx, `${DIAGRAMS}.length===1&&!!${DIAGRAMS}[0].querySelector('svg')&&![...${DIAGRAMS}[0].querySelectorAll('.node')].some(n=>n.textContent.trim()==='新节点')`, "original drawing")
}))

test("WB-164: 连续键入时只绘制最新源码（过期的渲染任务跳过）", () => scenario(built, { mount: harness({ value: "前文\n\n```mermaid\nflowchart LR\n  A[开始] --> B[结束]\n```" }) }, async ctx => {
  await until(ctx, `!!${DIAGRAMS}[0]?.querySelector('.cm-md-diagram-canvas > svg')`, "initial svg")
  await ctx.ev("(f.view().focus(),f.view().dispatch({selection:{anchor:f.view().state.doc.line(5).to}}),true)"); await ctx.frames()
  await until(ctx, `!!${PREVIEW}?.querySelector('.cm-md-diagram-canvas > svg')`, "preview svg")
  await ctx.page.waitForTimeout(200)
  const before = await ctx.ev<number>("f.renders()")
  // Eight keystrokes in one task: each one asks for a drawing of its source.
  await ctx.ev(`(()=>{const v=f.view();for(const ch of "\\n  B-->C"){const p=v.state.selection.main.head;v.dispatch({changes:{from:p,insert:ch},selection:{anchor:p+ch.length},userEvent:'input.type'})}return true})()`)
  await until(ctx, `[...${PREVIEW}.querySelectorAll('.node')].some(n=>n.textContent.trim()==='C')`, "latest source drawn")
  await ctx.page.waitForTimeout(300)
  const renders = (await ctx.ev<number>("f.renders()")) - before
  assert.ok(renders >= 1 && renders <= 2, `renders for 8 changes: ${renders}`)
  assert.deepEqual(await errors(ctx), [])
}))

test("WB-168 / WB-169: 切换玄墨/宣纸按新主题重绘；无文字描边、无彩色粗线、事件框无提亮", () => scenario(built, { mount: harness({ value: ["flowchart", "mindmap", "timeline"].map((_, i) => `段${i}`).join("\n\n") }) }, async ctx => {
  const t = await templates(ctx)
  await ctx.ev(`f.setValue(${JSON.stringify([block(t[T.flowchart].source), block(t[T.mindmap].source), block(t[T.timeline].source)].join("\n\n"))})`)
  await until(ctx, `${DIAGRAMS}.length===3&&[...${DIAGRAMS}].every(d=>d.querySelector('.cm-md-diagram-canvas > svg'))`, "three svgs")
  const fill = () => ctx.ev<string>(`getComputedStyle(${DIAGRAMS}[0].querySelector('.node rect')).fill`)
  const paper = await fill()
  await ctx.ev("window.__svg0=" + `${DIAGRAMS}[0].querySelector('svg')`)
  await ctx.ev("f.setTheme('ink')"); await ctx.page.waitForFunction(() => document.documentElement.classList.contains("ink"))
  await until(ctx, `${DIAGRAMS}[0].querySelector('svg')!==window.__svg0&&!!${DIAGRAMS}[0].querySelector('svg')`, "redrawn for ink")
  const ink = await fill()
  assert.notEqual(ink, paper, "node fill follows the theme")
  await mkdir(EVIDENCE, { recursive: true })
  await ctx.page.screenshot({ path: `${EVIDENCE}/wb-168-diagrams-ink.png` })
  await ctx.ev("window.__svg0=" + `${DIAGRAMS}[0].querySelector('svg')`)
  await ctx.ev("f.setTheme('paper')"); await ctx.page.waitForFunction(() => document.documentElement.classList.contains("paper"))
  await until(ctx, `${DIAGRAMS}[0].querySelector('svg')!==window.__svg0`, "redrawn for paper")
  assert.equal(await fill(), paper, "switching back restores")
  await ctx.page.screenshot({ path: `${EVIDENCE}/wb-168-diagrams-paper.png` })

  // WB-169
  const style = await ctx.ev<{ textStrokes: string[]; lineWidths: number[]; filters: string[] }>(`(()=>{const ds=[...${DIAGRAMS}];
    const texts=ds.flatMap(d=>[...d.querySelectorAll('svg text')]);
    const lines=[...ds[1].querySelectorAll('svg path.edge, svg [class*="section-edge"]'),...ds[2].querySelectorAll('svg line')];
    return {textStrokes:[...new Set(texts.map(x=>getComputedStyle(x).stroke))],lineWidths:lines.map(l=>parseFloat(getComputedStyle(l).strokeWidth)),
      filters:[...ds[2].querySelectorAll('svg .eventWrapper')].map(e=>getComputedStyle(e).filter)}})()`)
  assert.deepEqual(style.textStrokes, ["none"], "no text halo")
  assert.ok(style.lineWidths.length > 0 && style.lineWidths.every(w => w <= 1.6), `line widths ${style.lineWidths}`)
  assert.ok(style.filters.length > 0 && style.filters.every(f => f === "none"), `event filters ${style.filters}`)
}))

test("WB-170 / WB-171: 代码视图显示源码不渲染；分屏右侧渲染图形、无「编辑××」按钮", () => scenario(built, { mount: harness({ value: "段落\n\n```mermaid\nflowchart LR\n  A[开始] --> B[结束]\n```" }) }, async ctx => {
  await until(ctx, `!!${DIAGRAMS}[0]?.querySelector('svg')`, "preview svg")
  await viewButton(ctx, "代码").click(); await ctx.page.locator(".monaco-editor .view-lines").waitFor()
  const code = await ctx.ev<{ text: string; svg: number }>("(()=>{const c=document.querySelector('.md-live-code');return {text:f.monaco().getValue(),svg:c.querySelectorAll('svg.flowchart, .cm-md-diagram').length}})()")
  assert.ok(code.text.includes("```mermaid\nflowchart LR"), "source in the code view"); assert.equal(code.svg, 0)
  await viewButton(ctx, "分屏").click(); await ctx.page.locator(".monaco-editor .view-lines").waitFor()
  await until(ctx, `${DIAGRAMS}.length===1&&!!${DIAGRAMS}[0].querySelector('.cm-md-diagram-canvas > svg')`, "split right svg")
  assert.equal(await ctx.ev("document.querySelectorAll('.cm-content .cm-md-diagram-edit').length"), 0, "no edit button")
  const box = (await ctx.page.locator(".cm-content .cm-md-diagram").boundingBox())!
  await ctx.page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2); await ctx.frames()
  assert.equal(await ctx.ev(`!!${PREVIEW}`), false, "double-click does not open the source")
  // The right pane follows Monaco edits.
  await ctx.ev(`window.monacoType(f.monaco().getValue().indexOf('  A['), '  A --> Z[右侧新节点]\\n')`)
  await until(ctx, `[...${DIAGRAMS}[0].querySelectorAll('.node')].some(n=>n.textContent.trim()==='右侧新节点')`, "right pane redraw")
}))

test("WB-172: 流式只读逐段喂入半截图表：停止变化 400 ms 后才渲染，中途不显示错误提示", () => scenario(built, { setup: "window.f.activity('')", mount: "window.f.mountActivity()", ready: "true" }, async ctx => {
  const full = "正在生成\n\n```mermaid\nflowchart LR\n  A[开始] --> B{判断}\n  B -->|是| C[完成]\n  B -->|否| D[重来]\n```\n"
  const cuts = [22, 30, 40, 48, 60, 72, 84, full.length]
  await ctx.ev(`f.activity(${JSON.stringify(full.slice(0, cuts[0]))})`)
  await ctx.page.locator(".desktop-markdown-editor[data-live-editor] .cm-editor").waitFor()
  const seen = { svg: false, error: false }
  for (const n of cuts.slice(1)) {
    await ctx.page.waitForTimeout(120)
    await ctx.ev(`f.activity(${JSON.stringify(full.slice(0, n))})`); await ctx.frames()
    const s = await ctx.ev<{ svg: boolean; error: boolean; src: string | null }>("(()=>{const c=document.querySelector('.cm-content .cm-md-diagram-canvas');return {svg:!!c?.querySelector(':scope > svg'),error:!!document.querySelector('.cm-md-diagram-error'),src:c?.querySelector('.cm-md-diagram-src')?.textContent??null}})()")
    seen.svg ||= s.svg; seen.error ||= s.error
    if (n >= 40) assert.ok(s.src !== null, `source shown as code while streaming (${n})`)
  }
  assert.deepEqual(seen, { svg: false, error: false }, "nothing drawn and no error while the source keeps changing")
  // The last chunk, timed in the page: the drawing appears no sooner than 400 ms after it.
  await ctx.ev(`(()=>{f.tSvg=0;new MutationObserver((_,o)=>{if(document.querySelector('.cm-content .cm-md-diagram-canvas > svg')){f.tSvg=performance.now();o.disconnect()}}).observe(document.body,{subtree:true,childList:true});f.t0=performance.now();f.activity(${JSON.stringify(full + "\n")});return true})()`)
  await until(ctx, "f.tSvg>0", "drawn after the stream settles")
  const waited = await ctx.ev<number>("f.tSvg-f.t0")
  assert.ok(waited >= 400, `drawn ${waited.toFixed(0)} ms after the last chunk`)
  assert.deepEqual(await errors(ctx), [])
  assert.equal(await ctx.ev("document.querySelectorAll('.cm-content .cm-md-diagram-edit').length"), 0)
  // A source that does not parse in a read-only view shows as code, never as an error notice.
  await ctx.ev(`f.activity(${JSON.stringify("段\n\n```mermaid\nflowchart LR\n  A --> \n```\n")})`)
  await ctx.page.waitForTimeout(900)
  assert.deepEqual(await errors(ctx), [])
}))

test("WB-173: 手写 gantt 块：渲染成功或给出错误提示，页面无未捕获错误", () => scenario(built, { mount: harness({ value: "段落\n\n```mermaid\ngantt\n  title 计划\n  dateFormat YYYY-MM-DD\n  section 第一阶段\n  任务一 :a1, 2026-01-01, 3d\n  任务二 :after a1, 2d\n```" }) }, async ctx => {
  await until(ctx, `!!${DIAGRAMS}[0]?.querySelector('.cm-md-diagram-canvas > svg, .cm-md-diagram-error')`, "gantt drawn or error shown")
  const r = await ctx.ev<{ svg: boolean; error: string | null; aria: string }>(`(()=>{const d=${DIAGRAMS}[0];return {svg:!!d.querySelector('.cm-md-diagram-canvas > svg'),error:d.querySelector('.cm-md-diagram-error')?.textContent??null,aria:d.getAttribute('aria-label')}})()`)
  assert.equal(r.aria, "甘特图")
  assert.ok(r.svg || (r.error ?? "").startsWith("图表"), JSON.stringify(r))
  // scenario() asserts no pageerror and no request.
}))

test("WB-174: 无图表/公式时不加载 Mermaid/KaTeX；首个图表/公式后各加载一次；全程无外部请求", () => scenario(built, { mount: harness({ value: "# 标题\n\n普通段落，**粗体**与 `代码`。\n\n```js\nconst a = 1\n```" }) }, async ctx => {
  await ctx.page.waitForTimeout(300)
  assert.deepEqual(await ctx.ev("f.loads()"), { diagram: 0, math: 0 })
  let value = await ctx.ev<string>("f.current")
  const append = (text: string) => { value += text; return ctx.ev(`f.setValue(${JSON.stringify(value)})`) }
  await append("\n\n```mermaid\nflowchart LR\n  A --> B\n```")
  await until(ctx, `!!${DIAGRAMS}[0]?.querySelector('svg')`, "diagram drawn")
  assert.deepEqual(await ctx.ev("f.loads()"), { diagram: 1, math: 0 })
  await append("\n\n公式 $a+b$ 与 $c^2$")
  await until(ctx, "document.querySelectorAll('.cm-content .katex').length===2", "formulas rendered")
  await append("\n\n```mermaid\nsequenceDiagram\n  甲->>乙: 你好\n```")
  await until(ctx, `${DIAGRAMS}.length===2&&!!${DIAGRAMS}[1].querySelector('svg')`, "second diagram")
  assert.deepEqual(await ctx.ev("f.loads()"), { diagram: 1, math: 1 })
}))

test("WB-175: 代码视图中点「插入图表」先切到预览再插入，图表立即渲染", () => scenario(built, { mount: harness({ value: "第一段" }) }, async ctx => {
  await viewButton(ctx, "代码").click(); await ctx.page.locator(".monaco-editor .view-lines").waitFor()
  await insertFromMenu(ctx, "思维导图")
  assert.equal(await viewButton(ctx, "预览").getAttribute("aria-pressed"), "true")
  const t = await templates(ctx)
  assert.ok((await ctx.ev<string>("f.current")).includes(block(t[T.mindmap].source)))
  await until(ctx, `${DIAGRAMS}.length===1&&!!${DIAGRAMS}[0].querySelector('.cm-md-diagram-canvas > svg')`, "mindmap drawn")
  assert.equal(await ctx.ev(`!!${PREVIEW}`), false, "cursor after the block: drawn, not source")
}))

test("WB-176: securityLevel strict：click 回调与节点内 <img onerror> 不执行、不创建 <img>、无对话框与请求", () => scenario(built, {
  setup: "window.__pwned=0",
  mount: harness({ value: "段落\n\n```mermaid\nflowchart LR\n  A[\"<img src=x onerror=window.__pwned=1>点我\"] --> B\n  click A call alert()\n  click B href \"https://example.invalid/b\"\n```" }),
}, async ctx => {
  const dialogs: string[] = []
  ctx.page.on("dialog", d => { dialogs.push(d.message()); void d.dismiss() })
  await until(ctx, `!!${DIAGRAMS}[0]?.querySelector('.cm-md-diagram-canvas > svg')`, "drawn")
  assert.deepEqual(await ctx.ev(`[...${DIAGRAMS}[0].querySelectorAll('.node')].map(n=>n.textContent.trim())`), ["点我", "B"], "label text kept, tag dropped")
  const nodes = ctx.page.locator(".cm-content .cm-md-diagram .node")
  if (await nodes.count()) { await nodes.first().click(); await nodes.last().click() }
  await ctx.page.waitForTimeout(300)
  assert.deepEqual(dialogs, [])
  assert.equal(await ctx.ev("window.__pwned"), 0)
  assert.equal(await ctx.ev("document.querySelectorAll('.cm-content .cm-md-diagram img, .cm-content .cm-md-diagram image').length"), 0)
  assert.equal(await ctx.ev("document.querySelectorAll('.cm-content .cm-md-diagram [href]:not([href^=\"#\"]), .cm-content .cm-md-diagram [onclick], .cm-content .cm-md-diagram [onerror]').length"), 0)
}))

test("WB-176: style / classDef 与标签内 url()、%%{init}%% 的 themeVariables 注入：不发请求、绘制结果无外部 url()", () => scenario(built, { mount: harness({ value: "段落" }) }, async ctx => {
  const src = [
    "```mermaid\nflowchart LR\n  A[甲] --> B[乙]\n  style A fill:url(https://example.invalid/style.png)\n  classDef c fill:url(https://example.invalid/class.png)\n  class B c\n```",
    "```mermaid\nflowchart LR\n  C[\"<span style='background-image:url(https://example.invalid/span.png)'>丙</span>\"] --> D\n```",
    "```mermaid\n%%{init: {\"themeVariables\": {\"primaryColor\": \"url(https://example.invalid/init.png)\"}, \"themeCSS\": \".node rect{fill:url(https://example.invalid/css.png)}\"}}%%\nflowchart LR\n  E --> F\n```",
  ].join("\n\n")
  await ctx.ev(`f.setValue(${JSON.stringify("段落\n\n" + src)})`)
  await until(ctx, `${DIAGRAMS}.length===3&&[...${DIAGRAMS}].every(d=>d.querySelector('.cm-md-diagram-canvas > svg, .cm-md-diagram-error'))`, "three diagrams settled")
  await ctx.page.waitForTimeout(500)
  const facts = await ctx.ev<{ svg: boolean[]; urls: string[]; labels: string[] }>(`(()=>{const ds=[...${DIAGRAMS}];
    const attr=ds.flatMap(d=>[...d.querySelectorAll('*')].flatMap(e=>[...e.attributes].map(a=>a.value))).filter(v=>/url\\(/i.test(v)&&!/url\\(\\s*['"]?#/i.test(v));
    const css=ds.flatMap(d=>[...d.querySelectorAll('style')].flatMap(s=>s.textContent.match(/url\\([^)]*\\)/gi)||[])).filter(u=>!/url\\(\\s*['"]?#/i.test(u));
    return {svg:ds.map(d=>!!d.querySelector('.cm-md-diagram-canvas > svg')),urls:[...attr,...css],labels:[...ds[1].querySelectorAll('.node')].map(n=>n.textContent.trim())}})()`)
  assert.deepEqual(facts.urls, [], "no external url() anywhere in the drawings")
  assert.deepEqual(facts.svg.slice(1), [true, true], "label and init diagrams still draw")
  assert.ok(facts.labels.includes("丙"), "label text kept")
  // scenario() asserts that no request left the page.
}))

test("WB-177: 渲染失败后 <body> 不残留 Mermaid 的临时/错误节点", () => scenario(built, { mount: harness({ value: "段落\n\n```mermaid\nflowchart LR\n  A --> \n```\n\n```mermaid\nsequenceDiagram\n  甲->>\n```" }) }, async ctx => {
  await until(ctx, "document.querySelectorAll('.cm-content .cm-md-diagram-error').length===2", "both errors shown")
  for (const e of await errors(ctx)) assert.match(e, /^图表(源码第 \d+ 行有语法错误|语法有误)/)
  assert.equal(await ctx.ev("[...document.body.children].filter(c=>/^(d|i)?live-mmd-|^d?mermaid/.test(c.id)).length"), 0)
  assert.equal(await ctx.ev("document.querySelectorAll('[id^=\"dlive-mmd-\"],[id^=\"ilive-mmd-\"],body > svg[id^=\"live-mmd-\"]').length"), 0)
}))

test("WB-177: Mermaid 加载失败：单独提示、不当作语法错误缓存；恢复后重试即可绘制", () => scenario(built, { setup: "window.__realImport=window.f.mermaidImport.load;window.f.mermaidImport.load=()=>Promise.reject(new Error('chunk load failed'))", mount: harness({ value: "段落\n\n```mermaid\nflowchart LR\n  A --> B\n```" }) }, async ctx => {
  await until(ctx, "document.querySelectorAll('.cm-content .cm-md-diagram-error').length===1", "load failure shown")
  assert.deepEqual(await errors(ctx), ["图表组件加载失败"])
  await ctx.ev("(f.mermaidImport.load=window.__realImport,true)")
  // The same source again (theme switch redraws): it loads now and draws.
  await ctx.ev("f.setTheme('ink')"); await ctx.page.waitForFunction(() => document.documentElement.classList.contains("ink"))
  await until(ctx, `!!${DIAGRAMS}[0].querySelector('.cm-md-diagram-canvas > svg')`, "drawn after the retry")
  assert.deepEqual(await errors(ctx), [])
  assert.equal(await ctx.ev("f.loads().diagram"), 2, "requested again after the failure")
}))

test("「编辑××」按钮可由键盘获得焦点并显示；四个反引号的围栏正确闭合", () => scenario(built, { mount: harness({ value: "段落\n\n````mermaid\nflowchart LR\n  A[开始] --> B[结束]\n````\n\n后文" }) }, async ctx => {
  await until(ctx, `!!${DIAGRAMS}[0]?.querySelector('.cm-md-diagram-canvas > svg')`, "four-backtick diagram drawn")
  assert.deepEqual(await errors(ctx), [], "the closing fence is not diagram source")
  assert.deepEqual(await ctx.ev(`[...${DIAGRAMS}[0].querySelectorAll('.node')].map(n=>n.textContent.trim()).sort()`), ["开始", "结束"])
  await ctx.page.mouse.move(5, 5)
  const hidden = await ctx.ev<{ opacity: string }>("(()=>{const s=getComputedStyle(document.querySelector('.cm-md-diagram-edit'));return {opacity:s.opacity}})()")
  assert.equal(hidden.opacity, "0", "not shown without hover or focus")
  await ctx.ev("document.querySelector('.cm-md-diagram-edit').focus()")
  const focused = await ctx.ev<{ focused: boolean; opacity: string; visible: boolean }>("(()=>{const b=document.querySelector('.cm-md-diagram-edit'),s=getComputedStyle(b);return {focused:document.activeElement===b,opacity:s.opacity,visible:s.display!=='none'&&b.getClientRects().length>0}})()")
  assert.deepEqual(focused, { focused: true, opacity: "1", visible: true })
  await ctx.key("Enter")
  await until(ctx, `!!${PREVIEW}`, "Enter on the focused button opens the source")
  assert.deepEqual(await errors(ctx), [])
}))

// BUG-630-02 (WE-07): in the Next app React renders <html>, which then carries a `__reactFiber$…` property whose fiber
// points back at the element. Mermaid's block layout JSON.stringify's a d3 selection whose `_parents` is
// `document.documentElement` (d3 `select(string)`), so the 线框图 failed with "Converting circular structure to JSON".
// The fixture mounts React on #app, so the same property is put on <html> here, shaped like React's.
const REACT_OWNED_HTML = "(()=>{const h=document.documentElement,fiber={tag:5,type:'html',stateNode:h,return:null,child:null};fiber.return=fiber;h.__reactFiber$fixture=fiber;h.__reactProps$fixture={lang:'zh-CN',children:fiber}})()"
const GANTT = "gantt\n  title 计划\n  dateFormat YYYY-MM-DD\n  section 第一阶段\n  任务一 :a1, 2026-01-01, 3d\n  任务二 :after a1, 2d"
test("WB-162b（BUG-630-02）: <html> 带 React 的循环 fiber 属性时，五种模板（含线框图）与 gantt 都渲染为 SVG", () => scenario(built, {
  setup: REACT_OWNED_HTML,
  mount: `window.f.harness({value:'开头\\n\\n'+window.f.templates.map(t=>'\`\`\`mermaid\\n'+t.source+'\\n\`\`\`').join('\\n\\n')+${JSON.stringify("\n\n" + block(GANTT) + "\n\n末段")},height:3900})`, viewport: { width: 1280, height: 4000 },
}, async ctx => {
  assert.equal(await ctx.ev("(()=>{try{JSON.stringify(document.documentElement);return 'serializable'}catch(e){return e.message.split('\\n')[0]}})()"), "Converting circular structure to JSON", "the fixture's <html> is circular like the app's")
  await until(ctx, `${DIAGRAMS}.length===6&&[...${DIAGRAMS}].every(d=>d.querySelector('.cm-md-diagram-canvas > svg, .cm-md-diagram-error'))`, "six diagrams settled", 30000)
  assert.deepEqual(await errors(ctx), [])
  assert.deepEqual(await ctx.ev(`[...${DIAGRAMS}].map(d=>d.getAttribute('aria-label')+':'+!!d.querySelector('.cm-md-diagram-canvas > svg'))`), ["流程图:true", "时序图:true", "线框图:true", "思维导图:true", "时间线:true", "甘特图:true"])
  // <html> is left as it was: React's properties kept, nothing added.
  assert.deepEqual(await ctx.ev("Object.getOwnPropertyNames(document.documentElement).sort()"), ["__reactFiber$fixture", "__reactProps$fixture"])
}))

// Review S5: v23 (style.css:307, diagram.js:148): the hover border is on the card, live preview included; double-click
// opens the source on the card only, not on the 10 px spacing around it.
test("WB-163b（审核 S5）: 双击卡片外的留白不打开源码、双击卡片打开；实时预览卡片悬停边框变色", () => scenario(built, { mount: harness({ value: "前文\n\n" + block("flowchart LR\n  A[开始] --> B[结束]") + "\n\n后文" }) }, async ctx => {
  await until(ctx, `!!${DIAGRAMS}[0]?.querySelector('.cm-md-diagram-canvas > svg')`, "drawn")
  const box = await ctx.ev<{ x: number; gap: number; card: number }>(`(()=>{const d=${DIAGRAMS}[0],c=d.querySelector('.cm-md-diagram-card'),r=d.getBoundingClientRect(),k=c.getBoundingClientRect();return {x:k.left+k.width/2,gap:(r.top+k.top)/2,card:k.top+k.height/2}})()`)
  await ctx.page.mouse.dblclick(box.x, box.gap); await ctx.frames()
  assert.equal(await ctx.ev(`!!${PREVIEW}`), false, "the spacing above the card is not the diagram")
  await ctx.page.mouse.dblclick(box.x, box.card); await ctx.frames()
  await until(ctx, `!!${PREVIEW}?.querySelector('.cm-md-diagram-canvas > svg')`, "source open, preview drawn")
  const border = () => ctx.ev<string>(`getComputedStyle(${PREVIEW}.querySelector('.cm-md-diagram-card')).borderBottomColor`)
  await ctx.page.mouse.move(5, 5); await ctx.page.waitForTimeout(50)
  const idle = await border()
  const p = await ctx.ev<{ x: number; y: number }>(`(()=>{const r=${PREVIEW}.querySelector('.cm-md-diagram-card').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`)
  await ctx.page.mouse.move(p.x, p.y); await ctx.page.waitForTimeout(50)
  assert.notEqual(await border(), idle, "the live preview card's border changes on hover")
}))

// Review S4: the temporary <html>.toJSON is only for block diagrams, and is removed only if it is still the one put there.
const RENDER_SPY = "(()=>{const real=window.f.mermaidImport.load;window.f.seen=[];window.f.mermaidImport.load=()=>real().then(m=>{const r=m.default.render.bind(m.default);m.default.render=async(id,src)=>{const h=document.documentElement;window.f.seen.push(src.split('\\n')[0]+':'+('toJSON' in h));if(src.startsWith('block')&&window.f.replaceToJSON)h.toJSON=window.f.replaceToJSON;return r(id,src)};return m})})()"
test("WB-162c（审核 S4）: 临时 toJSON 只在线框图渲染期间存在；渲染中被别人改写的 toJSON 不被删除", () => scenario(built, {
  setup: REACT_OWNED_HTML + ";" + RENDER_SPY + ";window.f.replaceToJSON=function other(){return 'other'}",
  mount: harness({ value: "开头\n\n" + block("flowchart LR\n  A --> B") + "\n\n" + block("block\n  columns 2\n  a[\"甲\"] b[\"乙\"]") + "\n\n末段" }),
}, async ctx => {
  await until(ctx, `${DIAGRAMS}.length===2&&[...${DIAGRAMS}].every(d=>d.querySelector('.cm-md-diagram-canvas > svg, .cm-md-diagram-error'))`, "both settled", 30000)
  assert.deepEqual(await ctx.ev("f.seen.slice().sort()"), ["block:true", "flowchart LR:false"], "toJSON only while the block diagram renders")
  assert.equal(await ctx.ev("document.documentElement.toJSON?.name"), "other", "a toJSON set by someone else during the render stays")
  assert.deepEqual(await errors(ctx), [])
}))

// BUG-630-01 (WE-11 probe): a block widget's vertical margin is not in CodeMirror's height map, so every line below a
// diagram was drawn 20 px lower than the map and clicks landed on the next line. Wide editor: one-line paragraphs.
const SVG_IMAGE = "data:image/svg+xml;base64," + Buffer.from("<svg xmlns='http://www.w3.org/2000/svg' width='160' height='64'><rect width='160' height='64' fill='#c9a96a'/></svg>").toString("base64")
const GEOMETRY = ["# 标题", "第一段文字。", block("flowchart LR\n  A[开始] --> B[结束]"), "图表下方一行。", "| 甲 | 乙 |\n| --- | --- |\n| 一 | 二 |", "表格下方一行。", "---", "分隔线下方一行。",
  `![示意图](${SVG_IMAGE})`, "图片下方一行。", block("sequenceDiagram\n  甲->>乙: 请求"), "末段文字。"].join("\n\n")
test("WB-178（BUG-630-01）: 块控件下方的行（图表、图表实时预览、表格、分隔线、图片）：高度图与绘制位置一致，真实点击落在所点的行", () => scenario(built, { mount: harness({ value: GEOMETRY, width: 1200, height: 800 }) }, async ctx => {
  await until(ctx, `[...${DIAGRAMS}].filter(d=>d.querySelector('.cm-md-diagram-canvas > svg')).length===2`, "both diagrams drawn")
  await until(ctx, "[...document.querySelectorAll('.cm-content .cm-md-image img')].every(i=>i.complete&&i.naturalHeight>0)", "image loaded")
  for (const text of ["图表下方一行。", "表格下方一行。", "分隔线下方一行。", "图片下方一行。", "末段文字。"]) assertLineProbe(await lineProbe(ctx, text), text)
  // Cursor in the first diagram's source: its live preview widget sits under the source, above the probed line.
  await ctx.page.locator(".cm-content .cm-md-diagram").first().hover()
  await ctx.page.locator(".cm-content .cm-md-diagram-edit").first().click(); await ctx.frames()
  await until(ctx, `!!${PREVIEW}?.querySelector('.cm-md-diagram-canvas > svg')`, "live preview drawn")
  assertLineProbe(await lineProbe(ctx, "图表下方一行。", { click: false }), "below the live preview")
  assertLineProbe(await lineProbe(ctx, "末段文字。", { click: false }), "last line, live preview open")
}))

test("WB-33: 公式 $x^2$：光标在外 KaTeX 渲染；进入显示 TeX 源码、两侧 $ 不可见；离开恢复；错误公式源码样式加虚线下划线", () => scenario(built, { mount: harness({ value: "公式 $x^2$ 结束\n\n错误 $\\frac{1$ 公式" }) }, async ctx => {
  await until(ctx, "document.querySelectorAll('.cm-content .katex').length===1", "katex rendered")
  const line = (n: number) => ctx.ev<string>(`(()=>{const l=[...document.querySelectorAll('.cm-content > .cm-line')][${n}].cloneNode(true);l.querySelectorAll('.cm-widgetBuffer,.katex-mathml').forEach(x=>x.remove());return l.textContent})()`)
  assert.equal(await line(0), "公式 x2 结束", "rendered (KaTeX HTML: x, superscript 2)")
  assert.equal(await ctx.ev("!!document.querySelector('.cm-content .cm-md-math-render .katex .msupsub')"), true)
  assert.equal(await ctx.ev("document.querySelector('.cm-content .cm-md-math-render').closest('[data-live-widget]')!==null"), true)
  // Error formula: source style, dotted underline, no KaTeX error box.
  const bad = await ctx.ev<{ text: string; deco: string; katexError: number }>("(()=>{const e=document.querySelector('.cm-content .cm-md-math-error');const s=getComputedStyle(e);return {text:e.textContent,deco:s.textDecorationLine+' '+s.textDecorationStyle,katexError:document.querySelectorAll('.katex-error').length}})()")
  assert.deepEqual(bad, { text: "\\frac{1", deco: "underline dotted", katexError: 0 })
  assert.equal(await line(2), "错误 \\frac{1 公式")
  // Enter the formula: TeX source shows, the `$` stay hidden.
  const box = (await ctx.page.locator(".cm-content .cm-md-math-render").first().boundingBox())!
  await ctx.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2); await ctx.frames()
  assert.equal(await line(0), "公式 x^2 结束", "source shown, $ hidden")
  const src = await ctx.ev<{ text: string; style: string; bg: string }>("(()=>{const e=document.querySelector('.cm-content .cm-md-math-src');const s=getComputedStyle(e);return {text:e.textContent,style:s.fontStyle,bg:s.backgroundColor}})()")
  assert.equal(src.text, "x^2"); assert.equal(src.style, "italic"); assert.notEqual(src.bg, "rgba(0, 0, 0, 0)")
  const head = await ctx.ev<number>("f.view().state.selection.main.head")
  // A click on the rendered formula puts the cursor at one of its edges (before the opening `$` or after the closing one).
  assert.ok(head === 3 || head === 8, `cursor at an edge of the formula (${head})`)
  // The `$` are atomic: arrows step over them; typing inside edits the TeX.
  await ctx.ev("f.view().dispatch({selection:{anchor:5}})"); await ctx.frames()
  await ctx.insert("y"); assert.equal(await ctx.ev("f.current.split('\\n')[0]"), "公式 $xy^2$ 结束")
  await ctx.key("z", ["Meta"])
  // Leave: rendered again.
  await clickAt(ctx.page, await ctx.ev<number>("f.view().state.doc.line(1).to"), 0, "right")
  await ctx.key("End")
  await until(ctx, "document.querySelectorAll('.cm-content .katex').length===1&&!document.querySelector('.cm-content .cm-md-math-src')", "rendered after leaving")
  // Keyboard: ArrowLeft from after the formula enters it (source), stepping over the closing `$`.
  await clickAt(ctx.page, 10, 0, "left"); await ctx.key("ArrowLeft"); await ctx.key("ArrowLeft")
  assert.ok([7, 8].includes(await ctx.ev<number>("f.view().state.selection.main.head")), "at or before the closing $")
  assert.equal(await ctx.ev("!!document.querySelector('.cm-content .cm-md-math-src')"), true, "keyboard enters the formula")
  assert.equal(await line(0), "公式 x^2 结束")
  assert.equal(await ctx.ev("f.current"), "公式 $x^2$ 结束\n\n错误 $\\frac{1$ 公式", "nothing rewritten")
}))
