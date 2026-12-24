import test from "node:test"
import assert from "node:assert/strict"
import { bundle, HARNESS, scenario, useBrowser, type Ctx } from "../helpers/markdown-live-fixture"
import { AI_PAGE, clickCard, clickPanel, clickTableAi, doc, drag, undoBar, until } from "../helpers/markdown-live-ai"
import { clickCell } from "../helpers/markdown-live-table"

// docs/702 test cases §3 (DAF-B01–DAF-B67, DAF-B69, DAF-B70): the diagram AI functions in the Markdown live preview
// (live: AI, 900×600, viewport 1280×900). Real MarkdownEditor + real Mermaid + real CSS; only /api and the Electron
// bridge are stubbed. Browser-simulation evidence only.
const built = bundle("markdown-live-diagram-ai-functions", HARNESS + AI_PAGE + String.raw`
import { diagramLookupCount } from './src/components/editor/live/diagram-range';
import { mermaidImportForTests, diagramStatus } from './src/components/editor/live/diagram';
f.lookups = diagramLookupCount; f.mermaidImport = mermaidImportForTests; f.diagramStatus = diagramStatus;
`)
useBrowser()

/* §0 samples */
const FLOW = "flowchart LR\n  A[甲] --> B[乙]"
const FLOW3 = "flowchart LR\n  A[甲] --> B[乙]\n  B --> C[丙]"
const FLOW4 = "flowchart LR\n  A[甲] --> B[乙]\n  B --> C[丙]\n  C --> D[丁]"
const FLOW_SAME = "flowchart LR\n  A[甲] --> B[丙]"
const FLOW3_SAME = "flowchart LR\n  A[甲] --> B[乙]\n  B --> C[丁]"
const FLOW_LINKS_UP = "flowchart LR\n  A[甲] --> B[乙]\n  C[丙]\n  D[丁]"
const FLOW_LINKS_DOWN = "flowchart LR\n  A[甲] --> B[乙]\n  A --> C[丙]"
const SEQ = "sequenceDiagram\n  participant 甲\n  participant 乙\n  甲->>乙: 问\n  乙-->>甲: 答"
const SEQ_EMPTY = "sequenceDiagram"
const INVALID = "flowchart LR\n  A[甲 --> B[乙"
const PROSE = "示例结果：甲先到乙，乙再把结果交回甲。"
const PROSE2 = PROSE + "\n\n" + PROSE
const PROSE_FENCED = "```mermaid\n" + FLOW + "\n```"
const block = (s: string) => "```mermaid\n" + s + "\n```"
const DOC = "前文一段。\n\n" + block(FLOW) + "\n\n后文一段。"
const DOC3 = "前文一段。\n\n" + block(FLOW3) + "\n\n后文一段。"
const DOC_SEQ = "前文一段。\n\n" + block(SEQ) + "\n\n后文一段。"
const DOC_BAD = "前文一段。\n\n" + block(INVALID) + "\n\n后文一段。"
const DOC_TIGHT = "前文一段。\n\n" + block(FLOW) + "\n后文一段。"
const DOC_OPEN = "前文一段。\n\n```mermaid\n" + FLOW
const DOC_OPEN_NL = "前文一段。\n\n```mermaid\n" + FLOW + "\n"
const DOC_CRLF = DOC.replace(/\n/g, "\r\n")
const JOURNEY = "journey\n  title 旅程\n  买票: 5"
const TABLE = "| 名称 | 所在 |\n| --- | --- |\n| 天衡宗 | 北境 |"
const AI = { ai: { novelId: "novel-1", kind: "world" } }
const TYPE_NAMES = ["流程图", "时序图", "线框图", "思维导图", "时间线", "状态图", "类图", "关系图", "甘特图", "饼图"]
const words = (s: string) => Array.from(s.replace(/\s/g, "")).length
const crlf = (s: string) => s.replace(/\n/g, "\r\n")

const mount = (p: Record<string, unknown> = {}) => `window.f.harness(${JSON.stringify({ width: 900, height: 600, live: AI, value: DOC, ...p })})`

type Box = { left: number; right: number; top: number; bottom: number; width: number; height: number }
interface AiBody { kind?: string; shape?: string; action?: string; quote?: string; before?: string; after?: string; requirement?: string; diagramType?: string; modelId?: string; thinkingEffort?: string | null; continuation?: string }
interface PanelInfo {
  status: string; small: string | null; metrics: string | null; metricsWarn: boolean; note: string | null
  buttons: string[]; replace: boolean | null; img: string | null; svg: boolean; pre: boolean; preFont: string | null
  preText: string | null; paragraphs: number; pTexts: string[]; thumbSvgHeight: number | null; scrolls: boolean
  error: string | null; src: string | null; done: boolean
}

/* §0 in-page helpers */
const READY = "(()=>{const b=[...document.querySelectorAll('.selection-ai-panel .selection-ai-foot button')].find(b=>b.textContent.trim()==='替换');return !!b&&!b.disabled})()"
const SLOW = "(()=>{const real=window.f.mermaidImport.load;window.f.mermaidImport.load=()=>real().then(m=>({default:new Proxy(m.default,{get:(t,k)=>k==='parse'?(...a)=>new Promise(r=>setTimeout(()=>r(t.parse(...a)),600)):Reflect.get(t,k)})}));return 0})()"
const LOAD_FAIL = "window.f.mermaidImport.load=()=>Promise.reject(new Error('chunk load failed'))"
const COUNT_PARSE = "(()=>{const real=window.f.mermaidImport.load;window.f.parses=[];window.f.mermaidImport.load=()=>real().then(m=>({default:new Proxy(m.default,{get:(t,k)=>k==='parse'?(...a)=>{window.f.parses.push(a[0]);return t.parse(...a)}:Reflect.get(t,k)})}));return 0})()"
const WATCH_CHECKING = "(()=>{f.__checking=0;f.__mo?.disconnect();f.__mo=new MutationObserver(()=>{const s=document.querySelector('.selection-ai-panel .selection-ai-state')?.textContent;if(s&&s.includes('正在检查结果'))f.__checking++});f.__mo.observe(document.body,{subtree:true,childList:true,characterData:true});return true})()"
const WATCH_BROKEN = "(()=>{f.__brokenSeen=false;f.__brokenMo?.disconnect();f.__brokenMo=new MutationObserver(()=>{const t=document.querySelector('.selection-ai-float.selection-ai-toolbar');if(t&&[...t.querySelectorAll('button')].some(b=>(b.getAttribute('aria-label')||b.textContent||'').includes('修复语法')))f.__brokenSeen=true});f.__brokenMo.observe(document.body,{subtree:true,childList:true,attributes:true,characterData:true});return true})()"

const DIAGRAM = (preview: boolean) => preview ? ".cm-content .cm-md-diagram.preview" : ".cm-content .cm-md-diagram:not(.preview)"
const cardExpr = (preview = false, i = 0) => `[...document.querySelectorAll(${JSON.stringify(DIAGRAM(preview))})][${i}]?.querySelector('.cm-md-diagram-card')`
/** Real left click on the i-th diagram card (waiting until drawn); `drawn: false` only waits for the card. */
const clickDiagram = async (ctx: Ctx, i = 0, preview = false, o: { drawn?: boolean } = {}) => {
  const c = cardExpr(preview, i)
  if (o.drawn !== false) await until(ctx, `(()=>{const c=${c};return !!c&&(!!c.querySelector('.cm-md-diagram-canvas > svg')||!!c.querySelector('.cm-md-diagram-canvas > .cm-md-diagram-error'))})()`, `diagram ${i} drawn`)
  else await until(ctx, `!!(${c})`, `diagram ${i} card`)
  const p = await ctx.ev<{ x: number; y: number } | null>(`(()=>{const c=${c};if(!c)return null;const r=c.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`)
  assert.ok(p, `diagram card ${i}`)
  await ctx.page.mouse.click(p!.x, p!.y, { button: "left" })
  await ctx.frames(); await ctx.frames()
}
const toolbarLabels = (ctx: Ctx) => ctx.ev<string[]>("[...document.querySelectorAll('.selection-ai-float.selection-ai-toolbar button')].filter(b=>b.getClientRects().length>0).map(b=>(b.getAttribute('aria-label')||b.textContent||'').trim())")
const toolbarBox = (ctx: Ctx) => ctx.ev<{ box: Box; labels: string[]; role: string | null; ariaLabel: string | null; rows: number } | null>(`(()=>{const c=document.querySelector('.selection-ai-float.selection-ai-toolbar');if(!c||!c.getClientRects().length)return null;
  const r=c.getBoundingClientRect();const bs=[...c.querySelectorAll('button')].filter(b=>b.getClientRects().length>0);
  return {box:{left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height},role:c.getAttribute('role'),ariaLabel:c.getAttribute('aria-label'),
    labels:bs.map(b=>(b.getAttribute('aria-label')||b.textContent||'').trim()),rows:[...new Set(bs.map(b=>{const q=b.getBoundingClientRect();return Math.round((q.top+q.bottom)/2)}))].length}})()`)
const toolbarButtons = (ctx: Ctx) => ctx.ev<{ label: string; disabled: boolean; title: string }[]>("[...document.querySelectorAll('.selection-ai-float.selection-ai-toolbar button')].filter(b=>b.getClientRects().length>0).map(b=>({label:(b.getAttribute('aria-label')||b.textContent||'').trim(),disabled:!!b.disabled,title:b.title}))")
const selected = (ctx: Ctx) => ctx.ev<string[]>("[...document.querySelectorAll('.cm-md-diagram-card.selected')].map(c=>c.closest('.cm-md-diagram').classList.contains('preview')?'preview':'widget')")
const settled = (ctx: Ctx) => until(ctx, "(()=>{const c=document.querySelector('.selection-ai-float.selection-ai-toolbar');return !c||getComputedStyle(c).transform==='none'})()", "toolbar settled")
const askVisible = (ctx: Ctx) => ctx.ev<boolean>("(()=>{const e=document.querySelector('.selection-ai-request');if(!e)return false;const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(e).visibility!=='hidden'})()")
const cardRect = (ctx: Ctx, selector = ".cm-content .cm-md-diagram:not(.preview) .cm-md-diagram-card") => ctx.ev<Box | null>(`(()=>{const c=document.querySelector(${JSON.stringify(selector)});if(!c)return null;const r=c.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height}})()`)
const requestFuncs = (ctx: Ctx) => ctx.ev<{ fn: string; name: string; pressed: boolean }[]>("[...document.querySelectorAll('.selection-ai-request .selection-ai-funcs .selection-ai-func')].map(b=>({fn:b.dataset.fn??'',name:b.querySelector('b')?.textContent?.trim()??'',pressed:b.getAttribute('aria-pressed')==='true'}))")

const aiRequests = (ctx: Ctx) => ctx.ev<{ path: string; body: AiBody }[]>("f.streams.map(s=>({path:s.path,body:s.request}))")
const lastRequest = (ctx: Ctx) => ctx.ev<{ path: string; body: AiBody }>("({path:f.streams.at(-1).path,body:f.streams.at(-1).request})")
const waitRequest = (ctx: Ctx, n = 1) => until(ctx, `f.streams.length===${n}&&!!document.querySelector('.selection-ai-panel')`, "request and panel")
const answer = async (ctx: Ctx, text: string) => {
  await ctx.ev(`(f.answer(${JSON.stringify(text)}),true)`)
  await until(ctx, "!!document.querySelector('.selection-ai-panel.done')", "panel done")
}
const pushDelta = async (ctx: Ctx, text: string) => {
  await ctx.ev(`(()=>{const s=f.streams.at(-1);s.push('queued');s.push('text-delta',{delta:${JSON.stringify(text)}});return 0})()`)
  await ctx.frames()
}
const pushDone = async (ctx: Ctx) => {
  await ctx.ev("(()=>{const s=f.streams.at(-1);s.push('done',{finishReason:'stop'});s.end();return 0})()")
  await until(ctx, "!!document.querySelector('.selection-ai-panel.done')", "panel done")
}
const waitStatus = (ctx: Ctx, text: string) => until(ctx, `document.querySelector('.selection-ai-panel .selection-ai-state')?.textContent?.includes(${JSON.stringify(text)})??false`, `status: ${text}`)
const blockBody = (text: string, i = 0) => {
  const re = /```mermaid\r?\n([\s\S]*?)\r?\n```/g, out: string[] = []
  for (let m = re.exec(text); m; m = re.exec(text)) out.push(m[1])
  return out[i]
}
const openAsk = async (ctx: Ctx) => {
  await clickCard(ctx, "按要求修改")
  await until(ctx, "!!document.querySelector('.selection-ai-request')", "request box")
  await ctx.frames()
}
const clickMore = async (ctx: Ctx, name: string) => {
  await ctx.page.getByRole("button", { name: "更多图表功能" }).click()
  const items = ctx.page.getByRole("menuitem")
  await items.first().waitFor()
  await items.filter({ hasText: name }).first().click()
  await ctx.frames()
}
const clickType = async (ctx: Ctx, name: string) => {
  await ctx.page.getByRole("button", { name: "更多图表功能" }).click()
  await ctx.page.getByRole("menuitem", { name: /换图表类型/ }).hover()
  await ctx.page.getByRole("menuitem", { name, exact: true }).click()
  await ctx.frames()
}
const clickRequestFunc = async (ctx: Ctx, key: string) => {
  const p = await ctx.ev<{ x: number; y: number } | null>(`(()=>{const b=document.querySelector('.selection-ai-request .selection-ai-funcs [data-fn="${key}"]');if(!b)return null;const r=b.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`)
  assert.ok(p, `request function ${key}`)
  await ctx.page.mouse.click(p!.x, p!.y)
  await ctx.frames(); await ctx.frames()
}
const panelInfo = (ctx: Ctx) => ctx.ev<PanelInfo | null>(String.raw`(()=>{
  const p=document.querySelector('.selection-ai-panel'); if(!p) return null;
  const st=p.querySelector('.selection-ai-state');
  const state=st?st.cloneNode(true):null;
  if(state) state.querySelectorAll('small').forEach(e=>e.remove());
  const small=st?.querySelector('small')?.textContent?.trim()??null;
  const stream=p.querySelector('.selection-ai-stream');
  const metrics=p.querySelector('.selection-ai-metrics');
  const note=p.querySelector('.selection-ai-note');
  const btnAll=[...p.querySelectorAll('.selection-ai-foot button')];
  const rep=btnAll.find(b=>b.textContent.trim()==='替换');
  const resultCanvas=[...p.querySelectorAll('.selection-ai-stream .chat-diagram-canvas')].find(c=>!c.closest('.selection-ai-diagram-thumb'))??null;
  const thumbSvg=p.querySelector('.selection-ai-diagram-thumb .chat-diagram-canvas > svg');
  const pre=p.querySelector('.selection-ai-stream pre');
  return {
    status: state?state.textContent.replace(/\s+/g,' ').trim():'',
    small,
    metrics: metrics?metrics.textContent.replace(/\s+/g,' ').trim():null,
    metricsWarn: !!metrics&&metrics.classList.contains('warn'),
    note: note?note.textContent.trim():null,
    buttons: btnAll.map(b=>(b.getAttribute('aria-label')||b.textContent||'').trim()),
    replace: rep?!rep.disabled:null,
    img: resultCanvas?resultCanvas.getAttribute('aria-label'):null,
    svg: !!resultCanvas?.querySelector(':scope > svg'),
    pre: !!pre,
    preFont: pre?getComputedStyle(pre).fontFamily:null,
    preText: pre?pre.textContent:null,
    paragraphs: stream?stream.querySelectorAll(':scope > p').length:0,
    pTexts: stream?[...stream.querySelectorAll(':scope > p')].map(e=>e.textContent):[],
    thumbSvgHeight: thumbSvg?thumbSvg.getBoundingClientRect().height:null,
    scrolls: stream?stream.scrollHeight>stream.clientHeight:false,
    error: p.querySelector('.chat-diagram-error')?.textContent?.trim()??null,
    src: p.querySelector('.chat-diagram-src')?.textContent??null,
    done: p.classList.contains('done'),
  }
})()`)
const menuItems = (ctx: Ctx, selector = '[data-slot="dropdown-menu-content"] [role="menuitem"]') => ctx.ev<{ name: string; desc: string; disabled: boolean; current: boolean; top: number; left: number }[]>(String.raw`[...document.querySelectorAll(${JSON.stringify(selector)})].map(el=>{
  const r=el.getBoundingClientRect();
  return {name:el.querySelector('.font-medium')?.textContent?.trim()??'',desc:el.querySelector('.ui-menu-desc')?.textContent?.trim()??'',
    disabled:el.getAttribute('aria-disabled')==='true'||el.hasAttribute('data-disabled'),current:!!el.querySelector('.ui-menu-shortcut'),top:Math.round(r.top),left:Math.round(r.left)}
})`)
const diagramStatusOf = (ctx: Ctx, selector: string) => ctx.ev<string | null>(`(()=>{const c=document.querySelector(${JSON.stringify(selector)});return c?f.diagramStatus(c):null})()`)

/* ---------------- §3.1 工具栏与菜单 ---------------- */

test("DAF-B01: 点选 DOC 的图表", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  assert.deepEqual(await selected(ctx), ["widget"])
  await until(ctx, "!!document.querySelector('.selection-ai-float.selection-ai-toolbar')", "toolbar")
  await settled(ctx)
  const tb = await toolbarBox(ctx)
  assert.ok(tb, "toolbar visible")
  assert.equal(tb!.role, "toolbar")
  assert.equal(tb!.ariaLabel, "图表 AI 助手")
  assert.deepEqual(tb!.labels, ["按要求修改", "扩展图表", "精简图表", "润色文字", "更多图表功能"])
  assert.equal(tb!.rows, 1, "single row")
  assert.ok(Math.abs(tb!.box.height - 34) <= 0.5, `toolbar height 34 (${tb!.box.height})`)
  assert.equal(await ctx.ev("document.querySelectorAll('.selection-ai-comment').length"), 0, "no 添加评论")
  assert.equal(await ctx.ev("document.querySelectorAll('.selection-ai-fmt').length"), 0, "no format row")
  assert.equal(await ctx.ev("document.querySelectorAll('.selection-ai-card').length"), 0, "no selection card")
  const card = await cardRect(ctx)
  assert.ok(card, "diagram card")
  assert.ok(Math.abs(tb!.box.top - card!.bottom - 8) <= 1, `top - card bottom = 8 (${tb!.box.top - card!.bottom})`)
  assert.ok(Math.abs((tb!.box.left + tb!.box.right) / 2 - (card!.left + card!.right) / 2) <= 1, "horizontally centred")
  const vp = await ctx.ev<{ w: number; h: number }>("({w:innerWidth,h:innerHeight})")
  assert.ok(tb!.box.left >= 0 && tb!.box.right <= vp.w && tb!.box.top >= 0 && tb!.box.bottom <= vp.h, `inside viewport (${JSON.stringify(tb!.box)} in ${JSON.stringify(vp)})`)
}))

test("DAF-B02: 无模型时功能禁用、按要求修改仍可打开输入框", () => scenario(built, { setup: "window.f.models=[]", mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await until(ctx, "!!document.querySelector('.selection-ai-float.selection-ai-toolbar')", "toolbar")
  const bs = await toolbarButtons(ctx)
  assert.deepEqual(bs.map(b => b.label), ["按要求修改", "扩展图表", "精简图表", "润色文字", "更多图表功能"])
  for (const label of ["扩展图表", "精简图表", "润色文字", "更多图表功能"]) {
    const b = bs.find(x => x.label === label)!
    assert.equal(b.disabled, true, `${label} disabled`)
    assert.equal(b.title, "请先在 设置 → 模型 中添加模型", `${label} title`)
  }
  assert.equal(bs[0].disabled, false, "按要求修改 enabled")
  await openAsk(ctx)
  assert.equal(await askVisible(ctx), true, "request box visible")
}))

test("DAF-B03: 语法错误的图表多出「修复语法」", async () => {
  await scenario(built, { mount: mount({ value: DOC_BAD }) }, async ctx => {
    await clickDiagram(ctx)
    await until(ctx, "!!document.querySelector('.selection-ai-float.selection-ai-toolbar')", "toolbar")
    assert.deepEqual(await toolbarLabels(ctx), ["按要求修改", "扩展图表", "精简图表", "润色文字", "修复语法", "更多图表功能"])
    const err = await ctx.ev<string>("document.querySelector('.cm-content .cm-md-diagram:not(.preview) .cm-md-diagram-error')?.textContent??''")
    assert.match(err, /^图表源码第 \d+ 行有语法错误$/)
  })
  await scenario(built, { mount: mount() }, async ctx => {
    await clickDiagram(ctx)
    await until(ctx, "!!document.querySelector('.selection-ai-float.selection-ai-toolbar')", "toolbar")
    const labels = await toolbarLabels(ctx)
    assert.deepEqual(labels, ["按要求修改", "扩展图表", "精简图表", "润色文字", "更多图表功能"])
    assert.equal(labels.includes("修复语法"), false, "no 修复语法 for a valid diagram")
  })
})

test("DAF-B04: 预览控件与分屏只读预览的语法错误都有「修复语法」", async () => {
  // ① cursor inside the block: the preview widget shows the syntax error
  await scenario(built, { mount: mount({ value: DOC_BAD }) }, async ctx => {
    await until(ctx, "!!document.querySelector('.cm-content .cm-md-diagram:not(.preview)')", "diagram card")
    const pos = await ctx.ev<number>("(()=>{const v=f.lv(),d=v.state.doc;for(let n=1;n<=d.lines;n++){const l=d.line(n);if(l.text.startsWith('flowchart LR'))return l.from}return -1})()")
    assert.ok(pos > 0, "flowchart line found")
    await ctx.ev(`(()=>{const v=f.lv();v.focus();v.dispatch({selection:{anchor:${pos + 3}}});return true})()`)
    await ctx.frames(); await ctx.frames()
    await until(ctx, "!!document.querySelector('.cm-md-diagram.preview .cm-md-diagram-canvas > .cm-md-diagram-error')", "preview error")
    await clickDiagram(ctx, 0, true)
    await until(ctx, "!!document.querySelector('.selection-ai-float.selection-ai-toolbar')", "toolbar")
    assert.deepEqual(await selected(ctx), ["preview"])
    assert.ok((await toolbarLabels(ctx)).includes("修复语法"), "preview toolbar has 修复语法")
  })
  // ② split view: the read-only right preview shows the unparsable diagram as source
  await scenario(built, { mount: mount({ value: DOC_BAD, defaultMode: "split" }) }, async ctx => {
    await until(ctx, "(()=>{const c=document.querySelector('.md-live-preview .cm-md-diagram-card');return !!c&&f.diagramStatus(c)==='error'})()", "split preview error", 12000)
    const src = await ctx.ev<string>("document.querySelector('.md-live-preview .cm-md-diagram-canvas > .cm-md-diagram-src')?.textContent??''")
    assert.ok(src.includes("flowchart LR"), "read-only preview shows the source")
    await clickDiagram(ctx, 0, false, { drawn: false })
    await until(ctx, "!!document.querySelector('.selection-ai-float.selection-ai-toolbar')", "toolbar")
    assert.ok((await toolbarLabels(ctx)).includes("修复语法"), "split preview toolbar has 修复语法")
  })
})

test("DAF-B05: Mermaid 加载失败没有「修复语法」", () => scenario(built, { setup: LOAD_FAIL, mount: mount() }, async ctx => {
  await until(ctx, "document.querySelector('.cm-content .cm-md-diagram:not(.preview) .cm-md-diagram-canvas')?.textContent.includes('图表组件加载失败')", "load failure card")
  await clickDiagram(ctx)
  await until(ctx, "!!document.querySelector('.selection-ai-float.selection-ai-toolbar')", "toolbar")
  assert.deepEqual(await toolbarLabels(ctx), ["按要求修改", "扩展图表", "精简图表", "润色文字", "更多图表功能"])
}))

test("DAF-B06: ⋯ 菜单六项与说明", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await ctx.page.getByRole("button", { name: "更多图表功能" }).click()
  await ctx.page.getByRole("menuitem").first().waitFor()
  const items = await menuItems(ctx)
  assert.deepEqual(items.map(i => [i.name, i.desc]), [
    ["续画", "接着已有内容补后续节点或分支"],
    ["换一种画法", "保留关系与要点，换布局方向或组织方式"],
    ["总结为简图", "只保留最核心的节点与关系"],
    ["换图表类型", "改画成另一种图表"],
    ["换成文字", "把图表转成文字描述"],
    ["添加文字描述", "保留图表，在下方加一段说明"],
  ])
}))

test("DAF-B07: 悬停「换图表类型」子菜单十项、两列、当前禁用", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await ctx.page.getByRole("button", { name: "更多图表功能" }).click()
  await ctx.page.getByRole("menuitem", { name: /换图表类型/ }).hover()
  await until(ctx, "!!document.querySelector('.selection-ai-type-menu[aria-label=\"图表类型\"]')", "type submenu")
  const info = await ctx.ev<{ display: string; cols: string[] }>("(()=>{const m=document.querySelector('.selection-ai-type-menu');const s=getComputedStyle(m);return {display:s.display,cols:s.gridTemplateColumns.split(' ').filter(Boolean)}})()")
  assert.equal(info.display, "grid")
  assert.equal(info.cols.length, 2, `two columns (${info.cols.join(' / ')})`)
  const items = await menuItems(ctx, '.selection-ai-type-menu [role="menuitem"]')
  assert.deepEqual(items.map(i => i.name), TYPE_NAMES)
  assert.deepEqual(items.map(i => i.disabled), [true, false, false, false, false, false, false, false, false, false])
  assert.deepEqual(items.map(i => i.current), [true, false, false, false, false, false, false, false, false, false])
  assert.equal(items[0].top, items[1].top, "first row holds two items")
  assert.ok(items[1].left > items[0].left, "second column is to the right")
  assert.ok(items[2].top > items[0].top, "third item wraps to the next row")
}))

test("DAF-B08: 选「时序图」发出 retype 请求、工具栏收起", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await clickType(ctx, "时序图")
  await waitRequest(ctx)
  const r = await lastRequest(ctx)
  assert.equal(r.path, "/api/novels/novel-1/selection-ai")
  const b = r.body
  assert.deepEqual({ kind: b.kind, shape: b.shape, action: b.action, diagramType: b.diagramType, quote: b.quote, modelId: b.modelId },
    { kind: "world", shape: "diagram", action: "retype", diagramType: "sequence", quote: FLOW, modelId: "m1" })
  assert.equal("requirement" in b, false, "no requirement key")
  assert.ok(b.before?.endsWith("```mermaid\n"), `before ends with fence (${b.before})`)
  assert.ok(b.after?.startsWith("\n```"), `after starts with fence (${b.after})`)
  assert.equal(await ctx.ev("!!document.querySelector('.selection-ai-float.selection-ai-toolbar')"), false, "toolbar hidden")
  assert.equal(await ctx.ev("!!document.querySelector('.selection-ai-panel')"), true, "panel appears")
}))

test("DAF-B09: DOC_SEQ 的时序图为当前项，选「流程图」→ diagramType: flowchart", () => scenario(built, { mount: mount({ value: DOC_SEQ }) }, async ctx => {
  await clickDiagram(ctx)
  await ctx.page.getByRole("button", { name: "更多图表功能" }).click()
  await ctx.page.getByRole("menuitem", { name: /换图表类型/ }).hover()
  await until(ctx, "!!document.querySelector('.selection-ai-type-menu[aria-label=\"图表类型\"]')", "type submenu")
  const items = await menuItems(ctx, '.selection-ai-type-menu [role="menuitem"]')
  const seq = items.find(i => i.name === "时序图")!
  assert.equal(seq.disabled, true, "时序图 disabled")
  assert.equal(seq.current, true, "时序图 marked 当前")
  assert.equal(items.find(i => i.name === "流程图")!.disabled, false, "流程图 enabled")
  await ctx.page.getByRole("menuitem", { name: "流程图", exact: true }).click()
  await ctx.frames()
  await waitRequest(ctx)
  const b = (await lastRequest(ctx)).body
  assert.equal(b.action, "retype")
  assert.equal(b.diagramType, "flowchart")
  assert.equal(b.quote, SEQ)
}))

test("DAF-B10: 未知类型 journey 的子菜单十项都可点", () => scenario(built, { mount: mount({ value: "前文一段。\n\n" + block(JOURNEY) + "\n\n后文一段。" }) }, async ctx => {
  await clickDiagram(ctx)
  await ctx.page.getByRole("button", { name: "更多图表功能" }).click()
  await ctx.page.getByRole("menuitem", { name: /换图表类型/ }).hover()
  await until(ctx, "!!document.querySelector('.selection-ai-type-menu[aria-label=\"图表类型\"]')", "type submenu")
  const items = await menuItems(ctx, '.selection-ai-type-menu [role="menuitem"]')
  assert.deepEqual(items.map(i => i.name), TYPE_NAMES)
  assert.ok(items.every(i => !i.disabled && !i.current), "all ten enabled, none marked 当前")
}))

test("DAF-B11: 工具栏焦点按 → / ← 在可见按钮间移动", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await until(ctx, "!!document.querySelector('.selection-ai-float.selection-ai-toolbar')", "toolbar")
  const focus = async (name: string) => {
    const ok = await ctx.ev<boolean>(`(()=>{const b=[...document.querySelectorAll('.selection-ai-float.selection-ai-toolbar button')].find(b=>((b.getAttribute('aria-label')||b.textContent||'').trim()===${JSON.stringify(name)}));if(!b)return false;b.focus();return document.activeElement===b})()`)
    assert.ok(ok, `focus ${name}`)
  }
  const active = () => ctx.ev<string>("(()=>{const a=document.activeElement;return a?(a.getAttribute('aria-label')||a.textContent||'').trim():''})()")
  await focus("按要求修改")
  assert.equal(await active(), "按要求修改")
  await ctx.key("ArrowRight")
  assert.equal(await active(), "扩展图表")
  await ctx.key("ArrowRight")
  assert.equal(await active(), "精简图表")
  await ctx.key("ArrowLeft")
  assert.equal(await active(), "扩展图表")
  await ctx.key("ArrowLeft")
  assert.equal(await active(), "按要求修改")
  await ctx.key("ArrowLeft")
  assert.equal(await active(), "更多图表功能", "wraps to the last button")
  await ctx.key("ArrowRight")
  assert.equal(await active(), "按要求修改", "wraps back to the first")
}))

/* ---------------- §3.2 各功能的请求、流式与完成态 ---------------- */

test("DAF-B12: 扩展图表：流式源码、静默绘制、完成态度量", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await clickCard(ctx, "扩展图表")
  await waitRequest(ctx)
  const b = (await lastRequest(ctx)).body
  assert.deepEqual({ shape: b.shape, action: b.action, quote: b.quote, modelId: b.modelId }, { shape: "diagram", action: "expand", quote: FLOW, modelId: "m1" })
  await pushDelta(ctx, FLOW3)
  await until(ctx, "!!document.querySelector('.selection-ai-panel .selection-ai-stream pre')", "streaming source")
  let p = (await panelInfo(ctx))!
  assert.equal(p.status, "扩展图表 · 生成中")
  assert.ok(p.note?.includes("流式期间先显示源码，静默后绘制"), `note (${p.note})`)
  assert.equal(p.pre, true)
  const preFont = p.preFont
  assert.equal(p.preText, FLOW3)
  assert.equal(p.svg, false, "source shown before the quiet period")
  assert.equal(p.done, false)
  const started = Date.now()
  await until(ctx, "(()=>{const c=document.querySelector('.selection-ai-panel .chat-diagram-canvas[role=\"img\"]');return !!c&&!!c.querySelector('svg')})()", "streaming drawing", 2500)
  const elapsed = Date.now() - started
  assert.ok(elapsed >= 300 && elapsed <= 1500, `drawn after the 400ms quiet (${elapsed}ms)`)
  p = (await panelInfo(ctx))!
  assert.equal(p.done, false, "still running after the drawing appears")
  assert.equal(p.status, "扩展图表 · 生成中")
  assert.equal(p.img, "流程图")
  assert.equal(p.svg, true)
  assert.equal(p.metrics, null, "no metrics while running")
  await pushDone(ctx)
  await until(ctx, READY, "precheck passed")
  p = (await panelInfo(ctx))!
  assert.equal(p.done, true)
  assert.equal(p.status, "扩展图表完成")
  assert.match(p.small ?? "", /原文 \d+ 字 → \d+ 字/)
  assert.equal(p.metrics, "节点 2 → 3 · 连线 1 → 2 · 已扩展")
  assert.equal(p.metricsWarn, false)
  assert.deepEqual(p.buttons, ["放弃", "重试", "复制结果", "替换"])
  assert.equal(p.replace, true)
  assert.equal(p.img, "流程图")
  assert.equal(p.svg, true)
  // Streaming source is not monospace in the desktop build (product defect: .chat-diagram-src's var(--font-mono) has no fallback)
  assert.match(preFont ?? "", /mono/i, `pre monospace font (${preFont})`)
}))

test("DAF-B13: 各功能的请求、状态行功能名与度量结论词", async () => {
  interface Case { label: string; value?: string; action: string; name: string; verdict: string; metrics: string; quote: string; result: string; run: (ctx: Ctx) => Promise<void> }
  const ask = async (ctx: Ctx) => {
    await openAsk(ctx)
    await ctx.insert("把乙改成丙")
    await until(ctx, "document.querySelector('.selection-ai-request-editor')?.textContent?.includes('把乙改成丙')", "draft written")
    await ctx.key("Enter")
  }
  const cases: Case[] = [
    { label: "精简图表", value: DOC3, action: "shrink", name: "精简图表", verdict: "已精简", metrics: "节点 3 → 2 · 连线 2 → 1 · 已精简", quote: FLOW3, result: FLOW, run: ctx => clickCard(ctx, "精简图表") },
    { label: "润色文字", action: "polish", name: "润色文字", verdict: "已润色", metrics: "节点 2 → 3 · 连线 1 → 2 · 已润色", quote: FLOW, result: FLOW3, run: ctx => clickCard(ctx, "润色文字") },
    { label: "续画", action: "continue", name: "续画", verdict: "已续画", metrics: "节点 2 → 3 · 连线 1 → 2 · 已续画", quote: FLOW, result: FLOW3, run: ctx => clickMore(ctx, "续画") },
    { label: "换一种画法", action: "rewrite", name: "换一种画法", verdict: "已重画", metrics: "节点 2 → 2 · 连线 1 → 1 · 已重画", quote: FLOW, result: "flowchart TD\n  A[甲] --> B[乙]", run: ctx => clickMore(ctx, "换一种画法") },
    { label: "总结为简图", value: DOC3, action: "summary", name: "总结为简图", verdict: "已简化", metrics: "节点 3 → 2 · 连线 2 → 1 · 已简化", quote: FLOW3, result: FLOW, run: ctx => clickMore(ctx, "总结为简图") },
    { label: "修复语法", value: DOC_BAD, action: "fix", name: "修复语法", verdict: "已修复", metrics: "节点 2 → 2 · 连线 1 → 1 · 已修复", quote: INVALID, result: FLOW, run: ctx => clickCard(ctx, "修复语法") },
    { label: "按要求修改", action: "ask", name: "按要求修改", verdict: "已按要求修改", metrics: "节点 2 → 2 · 连线 1 → 1 · 已按要求修改", quote: FLOW, result: FLOW_SAME, run: ask },
  ]
  for (const c of cases) {
    await scenario(built, { mount: mount({ value: c.value ?? DOC }) }, async ctx => {
      await clickDiagram(ctx)
      await c.run(ctx)
      await waitRequest(ctx)
      const b = (await lastRequest(ctx)).body
      assert.equal(b.shape, "diagram", `${c.label}: shape`)
      assert.equal(b.action, c.action, `${c.label}: action`)
      assert.equal(b.quote, c.quote, `${c.label}: quote`)
      await answer(ctx, c.result)
      await until(ctx, READY, `${c.label}: ready`)
      const p = (await panelInfo(ctx))!
      assert.equal(p.status, `${c.name}完成`, `${c.label}: status (${p.status})`)
      assert.equal(p.metrics, c.metrics, `${c.label}: metrics (${p.metrics})`)
      assert.equal(p.metricsWarn, false, `${c.label}: metrics are not a warning`)
      assert.ok(p.metrics!.endsWith(`· ${c.verdict}`), `${c.label}: verdict word`)
    })
  }
})

test("DAF-B14: 换图表类型结果、度量、小字与查看源码", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await clickType(ctx, "时序图")
  await waitRequest(ctx)
  await answer(ctx, SEQ)
  await until(ctx, READY, "ready")
  await until(ctx, "!!document.querySelector('.selection-ai-panel .chat-diagram-canvas[role=\"img\"][aria-label=\"时序图\"] svg')", "result drawn")
  let p = (await panelInfo(ctx))!
  assert.equal(p.img, "时序图")
  assert.equal(p.svg, true)
  assert.equal(p.metrics, "类型 流程图 → 时序图 · 条目 2 → 4 · 已换成时序图")
  assert.equal(p.metrics!.includes("连线"), false, "no link segment for retype")
  assert.equal(p.metricsWarn, false)
  assert.equal(p.small, "流程图 → 时序图")
  assert.equal(p.status, "换图表类型完成")
  await clickPanel(ctx, "查看源码")
  await until(ctx, "!!document.querySelector('.selection-ai-panel .chat-diagram-src')", "source shown")
  p = (await panelInfo(ctx))!
  assert.equal(p.img, null, "role=img gone")
  assert.equal(await ctx.ev("document.querySelectorAll('.selection-ai-panel [role=\"img\"]').length"), 0)
  assert.equal(p.src, SEQ, "shows the result source")
  assert.equal(p.svg, false)
  assert.equal(p.pre, true)
}))

test("DAF-B15: 换成文字：流式与完成态都是正文段落与说明", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await clickMore(ctx, "换成文字")
  await waitRequest(ctx)
  const b = (await lastRequest(ctx)).body
  assert.deepEqual({ shape: b.shape, action: b.action, quote: b.quote }, { shape: "diagram", action: "totext", quote: FLOW })
  assert.equal("diagramType" in b, false, "no diagramType key")
  await pushDelta(ctx, PROSE)
  await until(ctx, "document.querySelector('.selection-ai-panel .selection-ai-state')?.textContent?.includes('生成中')", "running")
  let p = (await panelInfo(ctx))!
  assert.equal(p.status, "换成文字 · 生成中")
  assert.equal(p.paragraphs, 1)
  assert.deepEqual(p.pTexts, [PROSE])
  assert.equal(p.svg, false)
  assert.equal(p.pre, false)
  assert.equal(p.note, null, "no prose note while running")
  await pushDone(ctx)
  await until(ctx, READY, "ready without syntax check")
  p = (await panelInfo(ctx))!
  assert.equal(p.status, "换成文字完成")
  assert.equal(p.paragraphs, 1)
  assert.deepEqual(p.pTexts, [PROSE])
  assert.equal(p.svg, false)
  assert.equal(p.pre, false)
  assert.equal(p.img, null)
  assert.equal(p.note, "替换后整段图表（含代码围栏）由这段文字取代，图表不再保留。")
  assert.equal(p.replace, true)
  assert.equal(await ctx.ev("document.querySelectorAll('.selection-ai-panel .chat-diagram-canvas').length"), 0, "no drawing in the result")
}))

test("DAF-B16: 添加文字描述：说明、缩略图、文字段落与不滚动", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await clickMore(ctx, "添加文字描述")
  await waitRequest(ctx)
  assert.equal((await lastRequest(ctx)).body.action, "describe")
  await answer(ctx, PROSE)
  await until(ctx, "!!document.querySelector('.selection-ai-diagram-thumb .chat-diagram-canvas > svg')", "thumbnail drawn")
  await until(ctx, READY, "ready")
  const p = (await panelInfo(ctx))!
  assert.equal(p.status, "添加文字描述完成")
  assert.equal(p.note, "图表保持不变，这段文字插入到图表下方另起一段。")
  assert.ok(p.thumbSvgHeight !== null && p.thumbSvgHeight > 0 && p.thumbSvgHeight <= 120.5, `thumbnail svg height <= 120 (${p.thumbSvgHeight})`)
  assert.equal(p.paragraphs, 1)
  assert.deepEqual(p.pTexts, [PROSE])
  assert.equal(p.small, `图表不变 · 新增 ${words(PROSE)} 字`)
  assert.equal(p.scrolls, false, "result area does not scroll")
  assert.equal(p.svg, false, "no result drawing outside the thumbnail")
  assert.equal(p.img, null)
  assert.equal(p.replace, true)
}))

test("DAF-B17: 完成态在源码与图形之间切换", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await clickCard(ctx, "扩展图表")
  await waitRequest(ctx)
  await answer(ctx, FLOW3)
  await until(ctx, READY, "ready")
  await until(ctx, "!!document.querySelector('.selection-ai-panel .chat-diagram-canvas[role=\"img\"] svg')", "result drawn")
  let p = (await panelInfo(ctx))!
  assert.equal(p.img, "流程图")
  assert.equal(p.svg, true)
  assert.equal(p.pre, false)
  await clickPanel(ctx, "查看源码")
  await until(ctx, "!!document.querySelector('.selection-ai-panel .chat-diagram-src')", "source shown")
  p = (await panelInfo(ctx))!
  assert.equal(p.svg, false)
  assert.equal(p.img, null)
  assert.equal(p.pre, true)
  assert.equal(p.src, FLOW3)
  assert.equal(await ctx.ev("document.querySelector('.selection-ai-panel .chat-diagram-btn')?.textContent?.trim()"), "查看图表")
  await clickPanel(ctx, "查看图表")
  await until(ctx, "!!document.querySelector('.selection-ai-panel .chat-diagram-canvas[role=\"img\"] svg')", "chart shown again")
  p = (await panelInfo(ctx))!
  assert.equal(p.img, "流程图")
  assert.equal(p.svg, true)
  assert.equal(p.src, null)
  assert.equal(await ctx.ev("document.querySelector('.selection-ai-panel .chat-diagram-btn')?.textContent?.trim()"), "查看源码")
}))

test("DAF-B18: 结果不能解析：源码与错误、替换禁用、无度量行", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await clickCard(ctx, "扩展图表")
  await waitRequest(ctx)
  await answer(ctx, INVALID)
  await waitStatus(ctx, "结果不是合法的图表源码，无法替换")
  const p = (await panelInfo(ctx))!
  assert.equal(p.status, "扩展图表完成 · 结果不是合法的图表源码，无法替换")
  assert.equal(p.replace, false)
  assert.equal(p.metrics, null, "no metrics line")
  assert.deepEqual(p.buttons, ["放弃", "重试", "复制结果", "替换"])
  assert.equal(p.src, INVALID, "source is shown")
  assert.equal(p.error, "图表源码第 2 行有语法错误")
  assert.equal(p.img, null)
  assert.equal(p.svg, false)
}))

test("DAF-B19: 玄墨主题下结果卡片重绘", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await clickCard(ctx, "扩展图表")
  await waitRequest(ctx)
  await answer(ctx, FLOW3)
  await until(ctx, READY, "ready")
  await until(ctx, "!!document.querySelector('.selection-ai-panel .chat-diagram-canvas[role=\"img\"] svg')", "result drawn")
  const before = await ctx.ev<string>("document.querySelector('.selection-ai-panel .chat-diagram-canvas[role=\"img\"] svg')?.outerHTML??''")
  assert.ok(before.length > 100, "result svg before")
  await ctx.ev("f.setTheme('ink')")
  await ctx.page.waitForFunction(() => document.documentElement.classList.contains("ink"))
  await until(ctx, `(()=>{const s=document.querySelector(".selection-ai-panel .chat-diagram-canvas[role='img'] svg");return !!s&&s.outerHTML!==${JSON.stringify(before)}})()`, "result redrawn for ink theme", 12000)
  const p = (await panelInfo(ctx))!
  assert.equal(p.img, "流程图")
  assert.equal(p.svg, true)
  assert.equal(p.status, "扩展图表完成")
}))

test("DAF-B20: 运行中停止再继续", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await clickCard(ctx, "扩展图表")
  await waitRequest(ctx)
  await pushDelta(ctx, FLOW3)
  await until(ctx, "!!document.querySelector('.selection-ai-panel .selection-ai-stream pre')", "streaming source")
  await clickPanel(ctx, "停止")
  await until(ctx, "document.querySelector('.selection-ai-panel .selection-ai-state')?.textContent?.includes('已停止')", "stopped")
  let p = (await panelInfo(ctx))!
  assert.equal(p.status, "已停止")
  assert.equal(p.pre, true, "source is shown as pre")
  assert.match(p.preFont ?? "", /mono/i, `stopped source is monospace (${p.preFont})`)
  assert.equal(p.preText, FLOW3)
  assert.deepEqual(p.buttons, ["继续", "放弃"])
  assert.equal(p.replace, null)
  await clickPanel(ctx, "继续")
  await waitRequest(ctx, 2)
  const first = (await aiRequests(ctx))[0], second = (await aiRequests(ctx))[1]
  assert.equal(second.path, first.path)
  assert.equal(second.body.action, "expand")
  assert.equal(second.body.quote, FLOW)
  assert.equal(second.body.continuation, FLOW3, "continuation carries the output so far")
  assert.equal(second.body.shape, "diagram")
  await pushDone(ctx)
  await until(ctx, READY, "ready")
  p = (await panelInfo(ctx))!
  assert.equal(p.status, "扩展图表完成")
  assert.equal(p.metrics, "节点 2 → 3 · 连线 1 → 2 · 已扩展")
}))

test("DAF-B21: 重试沿用 action、requirement 与 diagramType", async () => {
  const pick = (b: AiBody) => ({ action: b.action, requirement: b.requirement, diagramType: b.diagramType, quote: b.quote })
  await scenario(built, { mount: mount() }, async ctx => {
    await clickDiagram(ctx)
    await clickType(ctx, "时序图")
    await waitRequest(ctx)
    const first = (await lastRequest(ctx)).body
    assert.deepEqual(pick(first), { action: "retype", requirement: undefined, diagramType: "sequence", quote: FLOW })
    await answer(ctx, SEQ)
    await until(ctx, READY, "ready")
    await clickPanel(ctx, "重试")
    await waitRequest(ctx, 2)
    const second = (await lastRequest(ctx)).body
    assert.deepEqual(pick(second), pick(first), "retry keeps action, requirement and diagramType")
    await answer(ctx, SEQ)
    await until(ctx, READY, "ready after retry")
  })
  await scenario(built, { mount: mount() }, async ctx => {
    await clickDiagram(ctx)
    await openAsk(ctx)
    await ctx.insert("把乙改成丙")
    await until(ctx, "document.querySelector('.selection-ai-request-editor')?.textContent?.includes('把乙改成丙')", "draft written")
    await ctx.key("Enter")
    await waitRequest(ctx)
    const first = (await lastRequest(ctx)).body
    assert.deepEqual(pick(first), { action: "ask", requirement: "把乙改成丙", diagramType: undefined, quote: FLOW })
    await answer(ctx, FLOW_SAME)
    await until(ctx, READY, "ready")
    await clickPanel(ctx, "重试")
    await waitRequest(ctx, 2)
    const second = (await lastRequest(ctx)).body
    assert.deepEqual(pick(second), pick(first), "retry keeps action and requirement")
    assert.equal("diagramType" in second, false, "no diagramType key")
    await answer(ctx, FLOW_SAME)
    await until(ctx, READY, "ready after retry")
  })
})

/* ---------------- §3.3 输入框 ---------------- */

test("DAF-B22: 输入框：引用区摘要、占位、九项功能与默认选中", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await openAsk(ctx)
  assert.equal(await askVisible(ctx), true)
  const info = await ctx.ev<{ aria: string | null; quote: string; title: string | null; count: string; placeholder: string | null; funcsLabel: string | null }>(`(()=>{const r=document.querySelector('.selection-ai-request');const q=r.querySelector('.selection-ai-quote-text');const ed=r.querySelector('[role="textbox"][aria-label="修改要求"]');const fs=r.querySelector('.selection-ai-funcs');
    return {aria:r.getAttribute('aria-label'),quote:q?.querySelector('span')?.textContent??'',title:q?.getAttribute('title')??null,count:r.querySelector('.selection-ai-quote-count')?.textContent??'',placeholder:ed?.getAttribute('data-placeholder')??null,funcsLabel:fs?.getAttribute('aria-label')??null}})()`)
  assert.equal(info.aria, "图表修改要求")
  assert.equal(info.quote, "流程图 · 2 个节点 · 1 条连线")
  assert.equal(info.title, "选中的原文")
  assert.equal(info.count, "图表")
  assert.equal(info.placeholder, "写下对图表的修改要求…")
  assert.equal(info.funcsLabel, "图表 AI 功能")
  const fs = await requestFuncs(ctx)
  assert.deepEqual(fs.map(f => f.fn), ["ask", "expand", "shrink", "polish", "continue", "rewrite", "summary", "totext", "describe"])
  assert.deepEqual(fs.map(f => f.name), ["按要求修改", "扩展图表", "精简图表", "润色文字", "续画", "换一种画法", "总结为简图", "换成文字", "添加文字描述"])
  assert.deepEqual(fs.map(f => f.pressed), [true, false, false, false, false, false, false, false, false])
}))

test("DAF-B23: 不写要求直接按 Enter 提示且不发请求", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await openAsk(ctx)
  await ctx.key("Enter")
  await until(ctx, "document.querySelector('.selection-ai-hint')?.textContent?.includes('请先写下修改要求')", "requirement hint")
  assert.equal(await ctx.ev("f.streams.length"), 0, "no request sent")
  assert.equal(await ctx.ev("document.querySelector('.selection-ai-hint')?.textContent?.trim()"), "请先写下修改要求")
  assert.ok(await askVisible(ctx), "request box stays")
  assert.equal(await ctx.ev("!!document.querySelector('.selection-ai-panel')"), false, "no panel")
}))

test("DAF-B24: 写下要求后按 Enter 发出 ask 请求", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await openAsk(ctx)
  await ctx.insert("把乙改成丙")
  await until(ctx, "document.querySelector('.selection-ai-request-editor')?.textContent?.includes('把乙改成丙')", "draft written")
  await ctx.key("Enter")
  await waitRequest(ctx)
  const b = (await lastRequest(ctx)).body
  assert.equal(b.action, "ask")
  assert.equal(b.requirement, "把乙改成丙")
  assert.equal(b.shape, "diagram")
  assert.equal(b.quote, FLOW)
}))

test("DAF-B25: ⌘↑ / ⌘↓ 在九项间循环，选中「续画」后 Enter 发出 continue", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await openAsk(ctx)
  const pressed = () => ctx.ev<string>("document.querySelector('.selection-ai-funcs [data-fn][aria-pressed=\"true\"]')?.dataset.fn??''")
  assert.equal(await pressed(), "ask", "starts on 按要求修改")
  await ctx.key("ArrowUp", ["Meta"])
  await until(ctx, "document.querySelector('.selection-ai-funcs [data-fn][aria-pressed=\"true\"]')?.dataset.fn==='describe'", "wraps to the last")
  await ctx.key("ArrowDown", ["Meta"])
  await until(ctx, "document.querySelector('.selection-ai-funcs [data-fn][aria-pressed=\"true\"]')?.dataset.fn==='ask'", "wraps to the first")
  for (const next of ["expand", "shrink", "polish", "continue"]) {
    await ctx.key("ArrowDown", ["Meta"])
    await until(ctx, `document.querySelector('.selection-ai-funcs [data-fn][aria-pressed="true"]')?.dataset.fn===${JSON.stringify(next)}`, `pick ${next}`)
  }
  assert.equal(await pressed(), "continue")
  await ctx.key("Enter")
  await waitRequest(ctx)
  const b = (await lastRequest(ctx)).body
  assert.equal(b.action, "continue")
  assert.equal("requirement" in b, false, "no requirement key")
  assert.equal(b.shape, "diagram")
}))

test("DAF-B26: Esc 回到图表工具栏，再 Esc 关闭并取消选中", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await openAsk(ctx)
  await ctx.key("Escape")
  await until(ctx, "!document.querySelector('.selection-ai-request')&&!!document.querySelector('.selection-ai-float.selection-ai-toolbar')", "back to toolbar")
  assert.deepEqual(await selected(ctx), ["widget"])
  assert.ok(await toolbarBox(ctx), "toolbar visible")
  await ctx.key("Escape")
  await until(ctx, "!document.querySelector('.selection-ai-float.selection-ai-toolbar')&&document.querySelectorAll('.cm-md-diagram-card.selected').length===0", "deselected")
  assert.deepEqual(await selected(ctx), [])
  assert.equal(await toolbarBox(ctx), null)
}))

test("DAF-B27: 写下要求后选「换成文字」执行，requirement 一并发出", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await openAsk(ctx)
  await ctx.insert("改写成通俗的说明")
  await until(ctx, "document.querySelector('.selection-ai-request-editor')?.textContent?.includes('改写成通俗的说明')", "draft written")
  await clickRequestFunc(ctx, "totext")
  await waitRequest(ctx)
  const b = (await lastRequest(ctx)).body
  assert.equal(b.action, "totext")
  assert.equal(b.requirement, "改写成通俗的说明")
  assert.equal(b.shape, "diagram")
  assert.equal(b.quote, FLOW)
  assert.equal("diagramType" in b, false)
}))

test("DAF-B28: 九项列表的输入框在 900×600 编辑器中完整可见", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await openAsk(ctx)
  await ctx.page.waitForTimeout(80)
  const g = await ctx.ev<{ vis: string; box: Box; root: Box; vw: number; vh: number; last: Box | null }>(`(()=>{const r=document.querySelector('.selection-ai-request');const root=document.querySelector('.desktop-markdown-editor');const b=r.getBoundingClientRect(),o=root.getBoundingClientRect();const last=[...r.querySelectorAll('.selection-ai-funcs .selection-ai-func')].at(-1);const l=last?.getBoundingClientRect();return {vis:getComputedStyle(r).visibility,box:{left:b.left,right:b.right,top:b.top,bottom:b.bottom,width:b.width,height:b.height},root:{left:o.left,right:o.right,top:o.top,bottom:o.bottom,width:o.width,height:o.height},vw:innerWidth,vh:innerHeight,last:l?{left:l.left,right:l.right,top:l.top,bottom:l.bottom,width:l.width,height:l.height}:null}})()`)
  assert.equal(g.vis, "visible", "request box visibility")
  assert.ok(g.box.left >= g.root.left - 1 && g.box.right <= g.root.right + 1, `horizontally inside root (${JSON.stringify(g.box)} in ${JSON.stringify(g.root)})`)
  assert.ok(g.box.top >= g.root.top - 1 && g.box.bottom <= g.root.bottom + 1, `vertically inside root (${JSON.stringify(g.box)} in ${JSON.stringify(g.root)})`)
  assert.ok(g.box.left >= 0 && g.box.right <= g.vw && g.box.top >= 0 && g.box.bottom <= g.vh, "inside viewport")
  assert.ok(g.last && g.last.top >= g.box.top - 1 && g.last.bottom <= g.box.bottom + 1, `ninth item visible inside the box (${JSON.stringify(g.last)})`)
}))

/* ---------------- §3.4 契约与替换可用性 ---------------- */

const NL = String.fromCharCode(10)
const CRLF_EOL = String.fromCharCode(13, 10)
const FENCE = String.fromCharCode(96, 96, 96)
const bareLf = (s: string) => s.split(CRLF_EOL).join(``).includes(NL)
const docAround = (diagram: string) => `前文一段。` + NL + NL + block(diagram) + NL + NL + `后文一段。`
const monacoValue = (ctx: Ctx) => ctx.ev<string>(`f.monaco().getModel().getValue()`)
const caretHead = (ctx: Ctx) => ctx.ev<number>(`f.lv().state.selection.main.head`)
const caretLineText = (ctx: Ctx) => ctx.ev<string>(`f.lv().state.doc.lineAt(f.lv().state.selection.main.head).text`)
/** The caret is outside the fenced block that opens with the line `marker` (its opening fence and info string). */
const outsideFenceAt = async (ctx: Ctx, label: string, marker: string) => {
  const c = await ctx.ev<{ head: number; text: string }>(`({head:f.lv().state.selection.main.head,text:f.lv().state.sliceDoc()})`)
  const from = c.text.indexOf(marker), close = from < 0 ? -1 : c.text.indexOf(NL + FENCE, from + marker.length)
  assert.ok(from >= 0 && close > from, `${label}: block present in the doc`)
  const to = close + 1 + FENCE.length
  assert.ok(c.head < from || c.head > to, `${label}: cursor outside the block (${c.head} vs ${from}–${to})`)
}
const outsideBlock = async (ctx: Ctx, label: string) => {
  const c = await ctx.ev<{ head: number; text: string }>(`({head:f.lv().state.selection.main.head,text:f.lv().state.sliceDoc()})`)
  const from = c.text.indexOf(FENCE + `mermaid`), close = from < 0 ? -1 : c.text.indexOf(NL + FENCE, from + 3)
  assert.ok(from >= 0 && close > from, `${label}: block present in the doc`)
  const to = close + 1 + FENCE.length
  assert.ok(c.head < from || c.head > to, `${label}: cursor outside the block (${c.head} vs ${from}–${to})`)
}
const contractFail = async (ctx: Ctx, trigger: (c: Ctx) => Promise<void>, result: string, want: { status: string; metrics: string }, docText: string = DOC) => {
  await trigger(ctx)
  await waitRequest(ctx)
  await answer(ctx, result)
  await waitStatus(ctx, want.status.split(` · `)[1])
  const p = (await panelInfo(ctx))!
  assert.equal(p.done, true, `panel done`)
  assert.equal(p.status, want.status, `status (${p.status})`)
  assert.equal(p.metrics, want.metrics, `metrics (${p.metrics})`)
  assert.equal(p.metricsWarn, true, `metrics marked as a warning`)
  assert.equal(p.replace, false, `replace disabled`)
  assert.deepEqual(p.buttons, [`放弃`, `重试`, `复制结果`, `替换`])
  assert.equal(await doc(ctx), docText, `doc unchanged`)
  return p
}

test(`DAF-B29: 扩展图表结果没有扩展：替换禁用、警示度量、重试与复制结果`, () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await contractFail(ctx, c => clickCard(c, `扩展图表`), FLOW_SAME, {
    status: `扩展图表完成 · 结果没有扩展图表，无法替换`,
    metrics: `节点 2 → 2 · 连线 1 → 1 · 未检测到新增`,
  })
  await clickPanel(ctx, `复制结果`)
  await until(ctx, `f.clipboardWrites.length>0`, `clipboard write`)
  assert.equal(await ctx.ev(`f.clipboardWrites.at(-1)`), FLOW_SAME, `copied the result`)
  await clickPanel(ctx, `重试`)
  await waitRequest(ctx, 2)
  const second = (await lastRequest(ctx)).body
  assert.equal(second.action, `expand`, `retry keeps the action`)
  assert.equal(second.quote, FLOW, `retry keeps the quote`)
}))

test(`DAF-B30: 扩展图表结果原有连线减少了`, () => scenario(built, { mount: mount({ value: DOC3 }) }, async ctx => {
  await clickDiagram(ctx)
  await contractFail(ctx, c => clickCard(c, `扩展图表`), FLOW_LINKS_UP, {
    status: `扩展图表完成 · 结果没有扩展图表，无法替换`,
    metrics: `节点 3 → 4 · 连线 2 → 1 · 原有连线减少了`,
  }, DOC3)
}))

test(`DAF-B31: 精简图表结果没有精简`, () => scenario(built, { mount: mount({ value: DOC3 }) }, async ctx => {
  await clickDiagram(ctx)
  await contractFail(ctx, c => clickCard(c, `精简图表`), FLOW3_SAME, {
    status: `精简图表完成 · 结果没有精简图表，无法替换`,
    metrics: `节点 3 → 3 · 连线 2 → 2 · 未检测到精简`,
  }, DOC3)
}))

test(`DAF-B32: 精简图表结果连线增加了`, () => scenario(built, { mount: mount({ value: docAround(FLOW_LINKS_UP) }) }, async ctx => {
  await clickDiagram(ctx)
  await contractFail(ctx, c => clickCard(c, `精简图表`), FLOW_LINKS_DOWN, {
    status: `精简图表完成 · 结果没有精简图表，无法替换`,
    metrics: `节点 4 → 3 · 连线 1 → 2 · 连线增加了`,
  }, docAround(FLOW_LINKS_UP))
}))

test(`DAF-B33: 续画结果没有新增`, () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await contractFail(ctx, c => clickMore(c, `续画`), FLOW_SAME, {
    status: `续画完成 · 结果没有续画内容，无法替换`,
    metrics: `节点 2 → 2 · 连线 1 → 1 · 未检测到新增`,
  })
}))

test(`DAF-B34: 总结为简图结果没有简化`, () => scenario(built, { mount: mount({ value: DOC3 }) }, async ctx => {
  await clickDiagram(ctx)
  await contractFail(ctx, c => clickMore(c, `总结为简图`), FLOW3_SAME, {
    status: `总结为简图完成 · 结果没有简化图表，无法替换`,
    metrics: `节点 3 → 3 · 连线 2 → 2 · 未检测到精简`,
  }, DOC3)
}))

test(`DAF-B35: 换图表类型结果不是所选的时序图`, () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await contractFail(ctx, c => clickType(c, `时序图`), FLOW3, {
    status: `换图表类型完成 · 结果不是所选的时序图，无法替换`,
    metrics: `类型 流程图 → 时序图 · 节点 2 → 3 · 结果不是所选的时序图，无法替换`,
  })
}))

test(`DAF-B36: 换图表类型结果为空的时序图`, () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await contractFail(ctx, c => clickType(c, `时序图`), SEQ_EMPTY, {
    status: `换图表类型完成 · 结果里没有任何条目，无法替换`,
    metrics: `类型 流程图 → 时序图 · 条目 2 → 0 · 结果里没有任何条目，无法替换`,
  })
}))

test(`DAF-B37: 结构不合格的结果（围栏包住 / 两个块）禁用替换`, async () => {
  const nested = FENCE + `mermaid` + NL + block(FLOW3) + NL + FENCE
  const two = block(FLOW3) + NL + NL + block(FLOW)
  for (const [label, result] of [[`nested fences`, nested], [`two blocks`, two]] as const) {
    await scenario(built, { mount: mount() }, async ctx => {
      await clickDiagram(ctx)
      await clickCard(ctx, `扩展图表`)
      await waitRequest(ctx)
      await answer(ctx, result)
      await waitStatus(ctx, `结果不是一段完整的图表源码，无法替换`)
      const p = (await panelInfo(ctx))!
      assert.equal(p.status, `扩展图表完成 · 结果不是一段完整的图表源码，无法替换`, `${label}: status`)
      assert.equal(p.replace, false, `${label}: replace disabled`)
      assert.equal(p.metrics, null, `${label}: no metrics`)
      assert.equal(p.pre, true, `${label}: result shown as source`)
      assert.deepEqual(p.buttons, [`放弃`, `重试`, `复制结果`, `替换`])
      assert.equal(await doc(ctx), DOC, `${label}: doc unchanged`)
    })
  }
})

test(`DAF-B38: 润色文字结果与原文相同`, () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await clickCard(ctx, `润色文字`)
  await waitRequest(ctx)
  await answer(ctx, FLOW)
  await waitStatus(ctx, `生成结果与原文相同`)
  const p = (await panelInfo(ctx))!
  assert.equal(p.status, `润色文字完成 · 生成结果与原文相同`)
  assert.equal(p.replace, false, `replace disabled`)
  assert.deepEqual(p.buttons, [`放弃`, `重试`, `复制结果`, `替换`])
  assert.equal(await doc(ctx), DOC)
}))

test(`DAF-B39: 换成文字的空结果与不是文字的结果`, async () => {
  await scenario(built, { mount: mount() }, async ctx => {
    await clickDiagram(ctx)
    await clickMore(ctx, `换成文字`)
    await waitRequest(ctx)
    await ctx.ev(`(f.answer(''),true)`)
    await until(ctx, `!!document.querySelector('.selection-ai-panel .selection-ai-state.error')`, `failed state`)
    const p = (await panelInfo(ctx))!
    assert.equal(p.status, `换成文字失败：没有收到生成内容`)
    assert.equal(p.done, false, `failed is not the done state`)
    assert.deepEqual(p.buttons, [`继续`, `放弃`])
    assert.equal(p.replace, null, `no replace button`)
    assert.equal(await doc(ctx), DOC)
  })
  await scenario(built, { mount: mount() }, async ctx => {
    await clickDiagram(ctx)
    await clickMore(ctx, `换成文字`)
    await waitRequest(ctx)
    await answer(ctx, PROSE_FENCED)
    await waitStatus(ctx, `结果不是一段文字，无法替换`)
    const p = (await panelInfo(ctx))!
    assert.equal(p.status, `换成文字完成 · 结果不是一段文字，无法替换`)
    assert.equal(p.replace, false, `replace disabled`)
    assert.equal(p.note, null, `no replacement note`)
    assert.deepEqual(p.buttons, [`放弃`, `重试`, `复制结果`, `替换`])
    assert.equal(await doc(ctx), DOC)
  })
})

test(`DAF-B40: 添加文字描述结果不是一段文字`, () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await clickMore(ctx, `添加文字描述`)
  await waitRequest(ctx)
  await answer(ctx, PROSE_FENCED)
  await waitStatus(ctx, `结果不是一段文字，无法替换`)
  const p = (await panelInfo(ctx))!
  assert.equal(p.status, `添加文字描述完成 · 结果不是一段文字，无法替换`)
  assert.equal(p.replace, false, `replace disabled`)
  assert.deepEqual(p.buttons, [`放弃`, `重试`, `复制结果`, `替换`])
  assert.equal(await doc(ctx), DOC)
  assert.equal(await ctx.ev<boolean>(`!!document.querySelector('.selection-ai-panel.done')`), true, `result kept`)
}))

test(`DAF-B41: 结果既不能解析又不满足契约时显示语法原因`, () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await clickCard(ctx, `扩展图表`)
  await waitRequest(ctx)
  await answer(ctx, INVALID)
  await waitStatus(ctx, `结果不是合法的图表源码，无法替换`)
  const p = (await panelInfo(ctx))!
  assert.equal(p.status, `扩展图表完成 · 结果不是合法的图表源码，无法替换`)
  assert.equal(p.replace, false, `replace disabled`)
  assert.equal(p.metrics, null, `no metrics line for an unparsable result`)
  assert.equal(p.pre, true, `source shown`)
  assert.equal(p.preText, INVALID)
  assert.deepEqual(p.buttons, [`放弃`, `重试`, `复制结果`, `替换`])
  assert.equal(await doc(ctx), DOC)
}))

test(`DAF-B42: 文字类结果不出现「正在检查结果…」，完成后替换立即可用`, async () => {
  await scenario(built, { setup: WATCH_CHECKING, mount: mount() }, async ctx => {
    await clickDiagram(ctx)
    await clickMore(ctx, `换成文字`)
    await waitRequest(ctx)
    await answer(ctx, PROSE)
    await until(ctx, READY, `replace available at once`)
    await ctx.page.waitForTimeout(120)
    const p = (await panelInfo(ctx))!
    assert.equal(p.status, `换成文字完成`)
    assert.equal(p.replace, true)
    assert.equal(await ctx.ev<number>(`f.__checking`), 0, `never showed 正在检查结果…`)
  })
  await scenario(built, { setup: WATCH_CHECKING, mount: mount() }, async ctx => {
    await clickDiagram(ctx)
    await clickMore(ctx, `添加文字描述`)
    await waitRequest(ctx)
    await answer(ctx, PROSE)
    await until(ctx, `!!document.querySelector('.selection-ai-diagram-thumb .chat-diagram-canvas > svg')`, `thumbnail drawn`)
    await until(ctx, READY, `replace available at once`)
    await ctx.page.waitForTimeout(120)
    const p = (await panelInfo(ctx))!
    assert.equal(p.status, `添加文字描述完成`)
    assert.equal(p.replace, true)
    assert.equal(await ctx.ev<number>(`f.__checking`), 0, `never showed 正在检查结果…`)
  })
})

test(`DAF-B43: 复制结果：图表类为去围栏源码，文字类为文字`, async () => {
  await scenario(built, { mount: mount() }, async ctx => {
    await clickDiagram(ctx)
    await clickCard(ctx, `扩展图表`)
    await waitRequest(ctx)
    await answer(ctx, FENCE + `mermaid` + NL + FLOW3 + NL + FENCE)
    await until(ctx, READY, `precheck passed`)
    await clickPanel(ctx, `复制结果`)
    await until(ctx, `f.clipboardWrites.length>0`, `clipboard write`)
    assert.equal(await ctx.ev(`f.clipboardWrites.at(-1)`), FLOW3, `unwrapped source`)
  })
  await scenario(built, { mount: mount() }, async ctx => {
    await clickDiagram(ctx)
    await clickMore(ctx, `换成文字`)
    await waitRequest(ctx)
    await answer(ctx, `  ` + PROSE + NL)
    await until(ctx, READY, `ready`)
    await clickPanel(ctx, `复制结果`)
    await until(ctx, `f.clipboardWrites.length>0`, `clipboard write`)
    assert.equal(await ctx.ev(`f.clipboardWrites.at(-1)`), PROSE, `the prose text`)
  })
})

/* ---------------- §3.5 写回与撤销 ---------------- */

test(`DAF-B44: 扩展图表替换写回、围栏不变、光标在块外、撤销条`, () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await clickCard(ctx, `扩展图表`)
  await waitRequest(ctx)
  await answer(ctx, FLOW3)
  await until(ctx, READY, `precheck passed`)
  const depth = await ctx.ev<number>(`f.undoDepth(f.lv().state)`)
  await clickPanel(ctx, `替换`)
  const want = DOC.replace(FLOW, FLOW3)
  await until(ctx, `f.current===` + JSON.stringify(want), `doc written`)
  assert.equal(await doc(ctx), want)
  assert.equal(blockBody(want), FLOW3)
  assert.deepEqual(want.split(NL).filter(l => l.startsWith(FENCE)), [FENCE + `mermaid`, FENCE], `fences and language marker unchanged`)
  assert.ok(want.startsWith(`前文一段。` + NL + NL + FENCE + `mermaid` + NL) && want.endsWith(NL + FENCE + NL + NL + `后文一段。`), `outside the block unchanged`)
  await outsideBlock(ctx, `after replace`)
  assert.equal(await panelInfo(ctx), null, `panel closed`)
  assert.deepEqual(await selected(ctx), [], `selection class removed`)
  await until(ctx, `(()=>{const s=document.querySelector('.cm-content .cm-md-diagram:not(.preview) .cm-md-diagram-canvas > svg');return !!s&&s.textContent.includes('丙')})()`, `redrawn card with 丙`)
  assert.equal(await ctx.ev(`document.querySelectorAll('.cm-md-diagram.preview').length`), 0, `shown as the drawn card`)
  assert.equal(await ctx.ev(`document.querySelectorAll('.cm-md-diagram-error').length`), 0, `no diagram error`)
  assert.equal(await ctx.ev<number>(`f.undoDepth(f.lv().state)`), depth + 1, `one undo step`)
  assert.ok((await undoBar(ctx))?.startsWith(`已替换为扩展图表结果`), `undo bar text`)
}))

test(`DAF-B45: 扩展图表替换后点撤销回到原文、卡片重绘、撤销条消失`, () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await clickCard(ctx, `扩展图表`)
  await waitRequest(ctx)
  await answer(ctx, FLOW3)
  await until(ctx, READY, `precheck passed`)
  await clickPanel(ctx, `替换`)
  await until(ctx, `f.current===` + JSON.stringify(DOC.replace(FLOW, FLOW3)), `replaced`)
  await clickPanel(ctx, `撤销`)
  await until(ctx, `f.current===` + JSON.stringify(DOC), `undo restored`)
  assert.equal(await doc(ctx), DOC)
  await until(ctx, `(()=>{const s=document.querySelector('.cm-content .cm-md-diagram:not(.preview) .cm-md-diagram-canvas > svg');return !!s&&s.textContent.includes('甲')&&!s.textContent.includes('丙')})()`, `card redrawn without 丙`)
  await until(ctx, `document.querySelectorAll('.selection-ai-undo').length===0`, `undo bar gone`)
  await outsideBlock(ctx, `after undo`)
}))

test(`DAF-B46: 换成文字替换：整段图表（含围栏）变成段落、无卡片、撤销条`, () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await clickMore(ctx, `换成文字`)
  await waitRequest(ctx)
  await answer(ctx, PROSE)
  await until(ctx, READY, `ready`)
  await clickPanel(ctx, `替换`)
  const want = DOC.replace(block(FLOW), PROSE)
  await until(ctx, `f.current===` + JSON.stringify(want), `doc written`)
  assert.equal(await doc(ctx), want)
  assert.equal(await ctx.ev(`document.querySelectorAll('.cm-md-diagram').length`), 0, `no diagram card left`)
  assert.equal(await ctx.ev(`document.querySelectorAll('.cm-md-diagram-card.selected').length`), 0, `no selected class`)
  assert.ok(want.startsWith(`前文一段。` + NL + NL) && want.endsWith(NL + NL + `后文一段。`), `neighbouring paragraphs unchanged`)
  assert.ok((await undoBar(ctx))?.startsWith(`已替换为换成文字结果`), `undo bar text`)
  assert.equal(await panelInfo(ctx), null, `panel closed`)
}))

test(`DAF-B47: 换成文字替换后撤销：图表与围栏恢复、卡片重绘、光标在块外`, () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await clickMore(ctx, `换成文字`)
  await waitRequest(ctx)
  await answer(ctx, PROSE)
  await until(ctx, READY, `ready`)
  await clickPanel(ctx, `替换`)
  await until(ctx, `f.current===` + JSON.stringify(DOC.replace(block(FLOW), PROSE)), `replaced`)
  await clickPanel(ctx, `撤销`)
  await until(ctx, `f.current===` + JSON.stringify(DOC), `restored`)
  assert.equal(await doc(ctx), DOC)
  await until(ctx, `!!document.querySelector('.cm-content .cm-md-diagram:not(.preview) .cm-md-diagram-canvas > svg')`, `card redrawn`)
  assert.equal(await ctx.ev(`document.querySelectorAll('.cm-md-diagram').length`), 1, `one diagram block`)
  await outsideBlock(ctx, `after undo`)
}))

test(`DAF-B48: 添加文字描述替换：图表不变、段落位于闭合围栏之后、卡片已绘制`, () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await clickMore(ctx, `添加文字描述`)
  await waitRequest(ctx)
  await answer(ctx, PROSE)
  await until(ctx, READY, `ready`)
  await clickPanel(ctx, `替换`)
  const want = DOC.replace(block(FLOW), block(FLOW) + NL + NL + PROSE)
  await until(ctx, `f.current===` + JSON.stringify(want), `doc written`)
  assert.equal(await doc(ctx), want)
  assert.equal(blockBody(want), FLOW, `diagram source unchanged`)
  assert.ok(want.endsWith(FENCE + NL + NL + PROSE + NL + NL + `后文一段。`), `prose after the closing fence, one blank line before 后文`)
  await outsideBlock(ctx, `after replace`)
  assert.equal(await ctx.ev(`document.querySelectorAll('.cm-md-diagram.preview').length`), 0, `card stays drawn`)
  await until(ctx, `(()=>{const s=document.querySelector('.cm-content .cm-md-diagram:not(.preview) .cm-md-diagram-canvas > svg');return !!s&&s.textContent.includes('甲')})()`, `card still drawn`)
  assert.ok((await undoBar(ctx))?.startsWith(`已替换为添加文字描述结果`), `undo bar text`)
}))

test(`DAF-B49: 添加文字描述替换后撤销：段落移除、文档回到原文、光标在块外`, () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await clickMore(ctx, `添加文字描述`)
  await waitRequest(ctx)
  await answer(ctx, PROSE)
  await until(ctx, READY, `ready`)
  await clickPanel(ctx, `替换`)
  await until(ctx, `f.current===` + JSON.stringify(DOC.replace(block(FLOW), block(FLOW) + NL + NL + PROSE)), `replaced`)
  await clickPanel(ctx, `撤销`)
  await until(ctx, `f.current===` + JSON.stringify(DOC), `restored`)
  assert.equal(await doc(ctx), DOC)
  assert.equal(await ctx.ev(`document.querySelectorAll('.cm-md-diagram').length`), 1, `diagram block present`)
  assert.equal(await ctx.ev(`document.querySelectorAll('.cm-md-diagram.preview').length`), 0, `shown as the card, not source`)
  await until(ctx, `!!document.querySelector('.cm-content .cm-md-diagram:not(.preview) .cm-md-diagram-canvas > svg')`, `card still drawn`)
  await outsideBlock(ctx, `after undo`)
}))

test(`DAF-B50: 预览视图添加文字描述替换后按 ⌘Z 原生撤销`, () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await clickMore(ctx, `添加文字描述`)
  await waitRequest(ctx)
  await answer(ctx, PROSE)
  await until(ctx, READY, `ready`)
  await clickPanel(ctx, `替换`)
  await until(ctx, `f.current===` + JSON.stringify(DOC.replace(block(FLOW), block(FLOW) + NL + NL + PROSE)), `replaced`)
  await ctx.key(`z`, [`Meta`])
  await until(ctx, `f.current===` + JSON.stringify(DOC), `native undo`)
  assert.equal(await doc(ctx), DOC)
  await until(ctx, `document.querySelectorAll('.selection-ai-undo').length===0`, `undo bar gone`)
  await until(ctx, `!!document.querySelector('.cm-content .cm-md-diagram:not(.preview) .cm-md-diagram-canvas > svg')`, `card drawn`)
  await outsideBlock(ctx, `after ⌘Z`)
}))

test(`DAF-B51: 修复语法替换后正文可解析、卡片不再显示错误`, () => scenario(built, { mount: mount({ value: DOC_BAD }) }, async ctx => {
  await clickDiagram(ctx)
  assert.ok((await toolbarLabels(ctx)).includes(`修复语法`), `precondition: 修复语法 offered`)
  await clickCard(ctx, `修复语法`)
  await waitRequest(ctx)
  assert.equal((await lastRequest(ctx)).body.quote, INVALID)
  await answer(ctx, FLOW)
  await until(ctx, READY, `precheck passed`)
  await clickPanel(ctx, `替换`)
  await until(ctx, `f.current===` + JSON.stringify(DOC), `fixed`)
  assert.equal(await doc(ctx), DOC)
  assert.equal(blockBody(DOC), FLOW)
  await until(ctx, `(()=>{const c=document.querySelector('.cm-content .cm-md-diagram:not(.preview) .cm-md-diagram-canvas');return !!c&&!!c.querySelector('svg')&&!c.querySelector('.cm-md-diagram-error')})()`, `card drawn without error`)
  assert.equal(await ctx.ev(`document.querySelectorAll('.cm-md-diagram-error').length`), 0, `no error anywhere`)
  assert.ok((await undoBar(ctx))?.startsWith(`已替换为修复语法结果`), `undo bar text`)
}))

test(`DAF-B52: CRLF 文档：添加文字描述与换成文字的替换都用 CRLF`, async () => {
  await scenario(built, { mount: mount({ value: DOC_CRLF }) }, async ctx => {
    await clickDiagram(ctx)
    await clickMore(ctx, `添加文字描述`)
    await waitRequest(ctx)
    await answer(ctx, PROSE)
    await until(ctx, READY, `ready`)
    await clickPanel(ctx, `替换`)
    const want = crlf(DOC.replace(block(FLOW), block(FLOW) + NL + NL + PROSE))
    await until(ctx, `f.current===` + JSON.stringify(want), `doc written (describe)`)
    assert.equal(await ctx.ev(`f.current`), want)
    assert.equal(bareLf(want), false, `no bare LF`)
    assert.ok(want.includes(CRLF_EOL + CRLF_EOL + PROSE + CRLF_EOL + CRLF_EOL + `后文一段。`), `inserted paragraph uses CRLF`)
  })
  await scenario(built, { mount: mount({ value: DOC_CRLF }) }, async ctx => {
    await clickDiagram(ctx)
    await clickMore(ctx, `换成文字`)
    await waitRequest(ctx)
    await answer(ctx, PROSE)
    await until(ctx, READY, `ready`)
    await clickPanel(ctx, `替换`)
    const want = crlf(DOC.replace(block(FLOW), PROSE))
    await until(ctx, `f.current===` + JSON.stringify(want), `doc written (totext)`)
    assert.equal(await ctx.ev(`f.current`), want)
    assert.equal(bareLf(want), false, `no bare LF`)
    assert.ok(want.includes(`前文一段。` + CRLF_EOL + CRLF_EOL + PROSE + CRLF_EOL + CRLF_EOL + `后文一段。`), `whole block replaced, CRLF kept`)
    assert.equal(await ctx.ev(`document.querySelectorAll('.cm-md-diagram').length`), 0, `no diagram card left`)
  })
})

test(`DAF-B53: 处理期间的三种插入位置与替换可用性`, async () => {
  await scenario(built, { mount: mount() }, async ctx => {
    const mid = DOC.replace(FLOW, `flowchart LR` + NL + `  X[插]` + NL + `  A[甲] --> B[乙]`)
    await clickDiagram(ctx)
    await clickCard(ctx, `扩展图表`)
    await waitRequest(ctx)
    await ctx.ev(`f.setValue(` + JSON.stringify(mid) + `)`)
    await until(ctx, `f.lv().state.sliceDoc()===` + JSON.stringify(mid), `doc edited`)
    await answer(ctx, FLOW3)
    await waitStatus(ctx, `选中原文已改动，无法直接替换`)
    const p = (await panelInfo(ctx))!
    assert.equal(p.status, `扩展图表完成 · 选中原文已改动，无法直接替换`)
    assert.equal(p.replace, false, `replace disabled`)
    assert.deepEqual(p.buttons, [`放弃`, `重试`, `复制结果`, `替换`])
    assert.equal(await doc(ctx), mid, `doc unchanged`)
  })
  await scenario(built, { mount: mount() }, async ctx => {
    const top = DOC.replace(FLOW, `%% 开头` + NL + FLOW)
    await clickDiagram(ctx)
    await clickCard(ctx, `扩展图表`)
    await waitRequest(ctx)
    await ctx.ev(`f.setValue(` + JSON.stringify(top) + `)`)
    await until(ctx, `f.lv().state.sliceDoc()===` + JSON.stringify(top), `doc edited`)
    await answer(ctx, FLOW3)
    await until(ctx, READY, `replace still offered`)
    await clickPanel(ctx, `替换`)
    await until(ctx, `document.querySelector('.selection-ai-panel .selection-ai-state')?.textContent?.includes('正文在处理期间已改动')??false`, `conflict`)
    const p = (await panelInfo(ctx))!
    assert.equal(p.status, `正文在处理期间已改动，无法替换。结果已保留，可复制后手动修改`)
    assert.deepEqual(p.buttons, [`复制结果`, `放弃`])
    assert.equal(p.replace, null, `no replace button in conflict`)
    assert.equal(p.done, true, `result kept`)
    assert.equal(await doc(ctx), top, `doc unchanged`)
  })
  await scenario(built, { mount: mount() }, async ctx => {
    const after = DOC.replace(`后文一段。`, `块外新文字。` + NL + NL + `后文一段。`)
    await clickDiagram(ctx)
    await clickCard(ctx, `扩展图表`)
    await waitRequest(ctx)
    await ctx.ev(`f.setValue(` + JSON.stringify(after) + `)`)
    await until(ctx, `f.lv().state.sliceDoc()===` + JSON.stringify(after), `doc edited`)
    await answer(ctx, FLOW3)
    await until(ctx, READY, `replace still offered`)
    await clickPanel(ctx, `替换`)
    const want = after.replace(FLOW, FLOW3)
    await until(ctx, `f.current===` + JSON.stringify(want), `replaced`)
    assert.equal(await doc(ctx), want)
    assert.equal(blockBody(want), FLOW3)
    assert.ok(want.includes(`块外新文字。` + NL + NL + `后文一段。`), `text inserted after the block is kept`)
    assert.ok((await undoBar(ctx))?.startsWith(`已替换为扩展图表结果`), `undo bar text`)
  })
})

test(`DAF-B54: 处理期间删掉整个图表块：替换禁用、文档不变`, () => scenario(built, { mount: mount() }, async ctx => {
  const gone = `前文一段。` + NL + NL + `后文一段。`
  await clickDiagram(ctx)
  await clickCard(ctx, `扩展图表`)
  await waitRequest(ctx)
  await ctx.ev(`f.setValue(` + JSON.stringify(gone) + `)`)
  await until(ctx, `f.lv().state.sliceDoc()===` + JSON.stringify(gone), `doc edited`)
  await answer(ctx, FLOW3)
  await waitStatus(ctx, `选中原文已改动，无法直接替换`)
  const p = (await panelInfo(ctx))!
  assert.equal(p.status, `扩展图表完成 · 选中原文已改动，无法直接替换`)
  assert.equal(p.replace, false, `replace disabled`)
  assert.equal(await doc(ctx), gone, `doc unchanged`)
}))

test(`DAF-B55: 处理期间把开围栏 mermaid 改成 js：替换进入冲突态、文档不变`, async () => {
  const renamed = DOC.replace(FENCE + `mermaid`, FENCE + `js`)
  const cases: [string, (c: Ctx) => Promise<void>, string][] = [
    [`扩展图表`, c => clickCard(c, `扩展图表`), FLOW3],
    [`添加文字描述`, c => clickMore(c, `添加文字描述`), PROSE],
  ]
  for (const [label, trigger, result] of cases) {
    await scenario(built, { mount: mount() }, async ctx => {
      await clickDiagram(ctx)
      await trigger(ctx)
      await waitRequest(ctx)
      await ctx.ev(`f.setValue(` + JSON.stringify(renamed) + `)`)
      await until(ctx, `f.lv().state.sliceDoc()===` + JSON.stringify(renamed), `doc edited`)
      await answer(ctx, result)
      await until(ctx, READY, `${label}: replace offered`)
      await clickPanel(ctx, `替换`)
      await until(ctx, `document.querySelector('.selection-ai-panel .selection-ai-state')?.textContent?.includes('正文在处理期间已改动')??false`, `${label}: conflict`)
      const p = (await panelInfo(ctx))!
      assert.equal(p.status, `正文在处理期间已改动，无法替换。结果已保留，可复制后手动修改`, `${label}: status`)
      assert.deepEqual(p.buttons, [`复制结果`, `放弃`], `${label}: conflict buttons`)
      assert.equal(p.replace, null, `${label}: no replace button`)
      assert.equal(await doc(ctx), renamed, `${label}: doc unchanged`)
    })
  }
})

test(`DAF-B56: 分屏在右侧只读预览点选 → 扩展图表 → 替换写入 Monaco`, () => scenario(built, { mount: mount({ defaultMode: `split` }) }, async ctx => {
  await until(ctx, `!!f.monaco()&&!!document.querySelector('.md-live-code .monaco-editor .view-lines')`, `Monaco mounted`)
  await clickDiagram(ctx, 0, false)
  await until(ctx, `!!document.querySelector('.selection-ai-float.selection-ai-toolbar')`, `toolbar`)
  await clickCard(ctx, `扩展图表`)
  await waitRequest(ctx)
  await answer(ctx, FLOW3)
  await until(ctx, READY, `precheck passed`)
  await clickPanel(ctx, `替换`)
  const want = DOC.replace(FLOW, FLOW3)
  await until(ctx, `f.monaco().getModel().getValue()===` + JSON.stringify(want), `Monaco has the new source`)
  assert.equal(await monacoValue(ctx), want)
  assert.equal(blockBody(want), FLOW3)
  await until(ctx, `!!document.querySelector('.md-live-preview .cm-md-diagram-canvas > svg')`, `right preview redrawn`)
  await until(ctx, `f.current===` + JSON.stringify(want), `saved value in sync`)
  assert.ok((await undoBar(ctx))?.startsWith(`已替换为扩展图表结果`), `undo bar text`)
}))

test(`DAF-B57: 分屏：换成文字 → 替换 → 撤销；添加文字描述 → 替换 → 撤销`, () => scenario(built, { mount: mount({ defaultMode: `split` }) }, async ctx => {
  await until(ctx, `!!f.monaco()&&!!document.querySelector('.md-live-code .monaco-editor .view-lines')`, `Monaco mounted`)
  const totext = DOC.replace(block(FLOW), PROSE)
  const described = DOC.replace(block(FLOW), block(FLOW) + NL + NL + PROSE)
  const proseInPreview = `document.querySelector('.md-live-preview .cm-content')?.textContent.includes(` + JSON.stringify(PROSE) + `)`
  const waitProsePreview = `document.querySelectorAll('.md-live-preview .cm-md-diagram').length===0&&` + proseInPreview
  const waitCardPreview = `document.querySelectorAll('.md-live-preview .cm-md-diagram-canvas > svg').length===1&&!` + proseInPreview
  const waitDescribedPreview = `document.querySelectorAll('.md-live-preview .cm-md-diagram-canvas > svg').length===1&&` + proseInPreview
  await clickDiagram(ctx, 0, false)
  await until(ctx, `!!document.querySelector('.selection-ai-float.selection-ai-toolbar')`, `toolbar`)
  await clickMore(ctx, `换成文字`)
  await waitRequest(ctx)
  await answer(ctx, PROSE)
  await until(ctx, READY, `totext ready`)
  await clickPanel(ctx, `替换`)
  await until(ctx, `f.monaco().getModel().getValue()===` + JSON.stringify(totext), `Monaco: whole block replaced by prose`)
  assert.equal(await monacoValue(ctx), totext)
  await until(ctx, waitProsePreview, `right preview synced (prose, no diagram)`)
  assert.equal(await ctx.ev(`document.querySelectorAll('.md-live-preview .cm-md-diagram').length`), 0)
  await clickPanel(ctx, `撤销`)
  await until(ctx, `f.monaco().getModel().getValue()===` + JSON.stringify(DOC), `Monaco: restored`)
  assert.equal(await monacoValue(ctx), DOC)
  await until(ctx, waitCardPreview, `right preview synced (diagram back)`)
  await clickDiagram(ctx, 0, false)
  await until(ctx, `!!document.querySelector('.selection-ai-float.selection-ai-toolbar')`, `toolbar again`)
  await clickMore(ctx, `添加文字描述`)
  await waitRequest(ctx, 2)
  await answer(ctx, PROSE)
  await until(ctx, READY, `describe ready`)
  await clickPanel(ctx, `替换`)
  await until(ctx, `f.monaco().getModel().getValue()===` + JSON.stringify(described), `Monaco: paragraph after the diagram`)
  assert.equal(await monacoValue(ctx), described)
  await until(ctx, waitDescribedPreview, `right preview synced (diagram + prose)`)
  await clickPanel(ctx, `撤销`)
  await until(ctx, `f.monaco().getModel().getValue()===` + JSON.stringify(DOC), `Monaco: restored again`)
  assert.equal(await monacoValue(ctx), DOC)
  await until(ctx, waitCardPreview, `right preview synced (original again)`)
}))

test(`DAF-B58: 分屏 + CRLF 文档：添加文字描述 → 替换，Monaco 值里段落用 CRLF`, () => scenario(built, { mount: mount({ value: DOC_CRLF, defaultMode: `split` }) }, async ctx => {
  await until(ctx, `!!f.monaco()&&!!document.querySelector('.md-live-code .monaco-editor .view-lines')`, `Monaco mounted`)
  await clickDiagram(ctx, 0, false)
  await until(ctx, `!!document.querySelector('.selection-ai-float.selection-ai-toolbar')`, `toolbar`)
  await clickMore(ctx, `添加文字描述`)
  await waitRequest(ctx)
  await answer(ctx, PROSE)
  await until(ctx, READY, `ready`)
  await clickPanel(ctx, `替换`)
  const want = crlf(DOC.replace(block(FLOW), block(FLOW) + NL + NL + PROSE))
  await until(ctx, `f.monaco().getModel().getValue()===` + JSON.stringify(want), `Monaco value with CRLF`)
  const value = await monacoValue(ctx)
  assert.equal(value, want)
  assert.equal(bareLf(value), false, `no bare LF`)
  assert.ok(value.includes(CRLF_EOL + CRLF_EOL + PROSE + CRLF_EOL + CRLF_EOL + `后文一段。`), `inserted paragraph uses CRLF`)
}))

test(`DAF-B59: DOC_TIGHT（块后紧跟段落）：添加文字描述替换后文字前后各一个空行`, () => scenario(built, { mount: mount({ value: DOC_TIGHT }) }, async ctx => {
  await clickDiagram(ctx)
  await clickMore(ctx, `添加文字描述`)
  await waitRequest(ctx)
  await answer(ctx, PROSE)
  await until(ctx, READY, `ready`)
  await clickPanel(ctx, `替换`)
  const want = DOC_TIGHT.replace(block(FLOW), block(FLOW) + NL + NL + PROSE + NL)
  await until(ctx, `f.current===` + JSON.stringify(want), `doc written`)
  assert.equal(await doc(ctx), want)
  assert.ok(want.endsWith(FENCE + NL + NL + PROSE + NL + NL + `后文一段。`), `prose between blank lines, separated from 后文`)
  assert.equal(await ctx.ev(`document.querySelectorAll('.cm-md-diagram-error').length`), 0, `no diagram error`)
}))

test(`DAF-B60: DOC_OPEN（未闭合围栏）：添加文字描述补出闭合围栏，正文逐字不变`, () => scenario(built, { mount: mount({ value: DOC_OPEN }) }, async ctx => {
  await clickDiagram(ctx)
  await clickMore(ctx, `添加文字描述`)
  await waitRequest(ctx)
  await answer(ctx, PROSE)
  await until(ctx, READY, `ready`)
  await clickPanel(ctx, `替换`)
  const want = DOC_OPEN + NL + FENCE + NL + NL + PROSE
  await until(ctx, `f.current===` + JSON.stringify(want), `doc written`)
  assert.equal(await doc(ctx), want)
  assert.equal(blockBody(want), FLOW, `block body byte for byte`)
  await until(ctx, `(()=>{const c=document.querySelector('.cm-content .cm-md-diagram:not(.preview) .cm-md-diagram-canvas');return !!c&&!!c.querySelector('svg')&&!c.querySelector('.cm-md-diagram-error')})()`, `card drawn without error`)
  assert.equal(await ctx.ev(`document.querySelectorAll('.cm-md-diagram-error').length`), 0, `no diagram error`)
}))

test(`DAF-B61: DOC_OPEN_NL（未闭合、正文以换行结尾）：补出闭合围栏，正文为原正文加换行`, () => scenario(built, { mount: mount({ value: DOC_OPEN_NL }) }, async ctx => {
  await clickDiagram(ctx)
  await clickMore(ctx, `添加文字描述`)
  await waitRequest(ctx)
  await answer(ctx, PROSE)
  await until(ctx, READY, `ready`)
  await clickPanel(ctx, `替换`)
  const want = DOC_OPEN_NL + NL + FENCE + NL + NL + PROSE
  await until(ctx, `f.current===` + JSON.stringify(want), `doc written`)
  assert.equal(await doc(ctx), want)
  assert.equal(blockBody(want), FLOW + NL, `closed block body is the original source plus its line break`)
  await until(ctx, `(()=>{const c=document.querySelector('.cm-content .cm-md-diagram:not(.preview) .cm-md-diagram-canvas');return !!c&&!!c.querySelector('svg')&&!c.querySelector('.cm-md-diagram-error')})()`, `card drawn without error`)
  assert.equal(await ctx.ev(`document.querySelectorAll('.cm-md-diagram-error').length`), 0, `no diagram error`)
}))

/* ---------------- §3.6 状态变化与回归 ---------------- */

test(`DAF-B62: 分屏只读预览里尚未绘制时点选：全程不出现「修复语法」`, () => scenario(built, {
  setup: `(()=>{` + SLOW + `;` + WATCH_BROKEN + `;return 1})()`,
  mount: mount({ defaultMode: `split` }),
}, async ctx => {
  const card = `.cm-content .cm-md-diagram:not(.preview) .cm-md-diagram-card`
  await until(ctx, `(()=>{const c=document.querySelector('` + card + `');if(!c)return false;const r=c.getBoundingClientRect();return r.width>10&&r.height>4})()`, `undrawn card`)
  await clickDiagram(ctx, 0, false, { drawn: false })
  await until(ctx, `!!document.querySelector('.selection-ai-float.selection-ai-toolbar')`, `toolbar`)
  assert.equal((await toolbarLabels(ctx)).includes(`修复语法`), false, `no 修复语法 while still drawing`)
  assert.notEqual(await diagramStatusOf(ctx, card), `ok`, `not drawn yet when selected`)
  await until(ctx, `!!document.querySelector('.cm-content .cm-md-diagram:not(.preview) .cm-md-diagram-canvas > svg')`, `diagram drawn`, 12000)
  await ctx.page.waitForTimeout(150)
  assert.equal((await toolbarLabels(ctx)).includes(`修复语法`), false, `no 修复语法 after drawing`)
  assert.equal(await ctx.ev<boolean>(`f.__brokenSeen`), false, `修复语法 never appeared`)
}))

test(`DAF-B63: 图表在点选之后才画完并报错：报错后出现「修复语法」`, () => scenario(built, { setup: SLOW, mount: mount({ value: DOC_BAD }) }, async ctx => {
  const card = `.cm-content .cm-md-diagram:not(.preview) .cm-md-diagram-card`
  await until(ctx, `(()=>{const c=document.querySelector('` + card + `');if(!c)return false;const r=c.getBoundingClientRect();return r.width>10&&r.height>4})()`, `undrawn card`)
  await clickDiagram(ctx, 0, false, { drawn: false })
  await until(ctx, `!!document.querySelector('.selection-ai-float.selection-ai-toolbar')`, `toolbar`)
  assert.equal((await toolbarLabels(ctx)).includes(`修复语法`), false, `no 修复语法 while still drawing`)
  assert.notEqual(await diagramStatusOf(ctx, card), `error`, `not failed yet when selected`)
  await until(ctx, `!!document.querySelector('.cm-content .cm-md-diagram:not(.preview) .cm-md-diagram-error')`, `error shown`, 12000)
  await until(ctx, `!!document.querySelector('.selection-ai-float.selection-ai-toolbar')&&[...document.querySelectorAll('.selection-ai-float.selection-ai-toolbar button')].some(b=>(b.getAttribute('aria-label')||b.textContent||'').trim()==='修复语法')`, `修复语法 appears`, 6000)
  assert.ok((await toolbarLabels(ctx)).includes(`修复语法`), `修复语法 in the toolbar`)
}))

test(`DAF-B64: LF 文档一次性给出结果：同一份结果源码只解析一次`, () => scenario(built, { setup: COUNT_PARSE, mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  assert.deepEqual(await ctx.ev<string[]>(`f.parses`), [FLOW], `original card parsed once`)
  await clickCard(ctx, `扩展图表`)
  await waitRequest(ctx)
  await answer(ctx, FLOW3)
  await until(ctx, READY, `precheck passed`)
  await until(ctx, `(()=>{const c=document.querySelector('.selection-ai-panel .chat-diagram-canvas[role=img]');return !!c&&!!c.querySelector('svg')})()`, `result card drawn`)
  await ctx.page.waitForTimeout(200)
  const parses = await ctx.ev<string[]>(`f.parses`)
  assert.equal(parses.filter(x => x === FLOW).length, 1, `original parsed once (` + JSON.stringify(parses) + `)`)
  assert.equal(parses.filter(x => x === FLOW3).length, 1, `result parsed once (` + JSON.stringify(parses) + `)`)
  assert.equal(parses.length, 2, `exactly two parses (` + JSON.stringify(parses) + `)`)
}))

test(`DAF-B65: 框选文本仍是文本工具栏与文本输入框`, async () => {
  await scenario(built, { mount: mount() }, async ctx => {
    await drag(ctx, 0, 5)
    const c = await ctx.ev<{ labels: string[] }>(`({labels:f.card().ai.labels})`)
    assert.deepEqual(c.labels, [`输入修改要求`, `润色`, `扩写`, `续写`, `更多 AI 修改`])
    await clickCard(ctx, `润色`)
    await waitRequest(ctx)
    const b = (await lastRequest(ctx)).body
    assert.equal(b.shape, `text`)
    assert.equal(b.action, `polish`)
    assert.equal(b.quote, `前文一段。`)
  })
  await scenario(built, { mount: mount() }, async ctx => {
    await drag(ctx, 0, 5)
    await clickCard(ctx, `输入修改要求`)
    await until(ctx, `!!document.querySelector('.selection-ai-request')`, `request box`)
    assert.equal(await ctx.ev<string | null>(`document.querySelector('.selection-ai-funcs')?.getAttribute('aria-label')??null`), `AI 修改功能`)
    const fns = await requestFuncs(ctx)
    assert.deepEqual(fns.map(x => x.name), [`润色`, `扩写`, `缩写`, `续写`, `重写`, `总结`])
  })
})

test(`DAF-B66: 选中表格仍是表格卡片的 AI 行与 shape: table`, () => scenario(built, { mount: mount({ value: `前文一段。` + NL + NL + TABLE + NL + NL + `后文一段。` }) }, async ctx => {
  await until(ctx, `!!document.querySelector('.cm-md-table')`, `table rendered`)
  await clickCell(ctx, 0, 1, { end: true })
  await until(ctx, `document.querySelectorAll('.cm-md-table-bar .sai-toolbar button').length>0`, `table AI row`)
  const labels = await ctx.ev<string[]>(`[...document.querySelectorAll('.cm-md-table-bar .sai-toolbar button')].filter(b=>b.getClientRects().length>0).map(b=>(b.getAttribute('aria-label')||b.textContent||'').trim())`)
  assert.deepEqual(labels, [`输入修改要求`, `润色`, `扩写`, `续写`, `更多 AI 修改`])
  await clickTableAi(ctx, `润色`)
  await waitRequest(ctx)
  const b = (await lastRequest(ctx)).body
  assert.equal(b.shape, `table`)
  assert.equal(b.action, `polish`)
  assert.equal(b.quote, TABLE)
}))

test(`DAF-B67: 文本选区 AI 回归（卡片、请求体、流式、替换、撤销条）`, () => scenario(built, { mount: mount() }, async ctx => {
  const TEXT = `新的开篇文字。`
  await drag(ctx, 0, 5)
  const c = await ctx.ev<{ labels: string[] }>(`({labels:f.card().ai.labels})`)
  assert.deepEqual(c.labels, [`输入修改要求`, `润色`, `扩写`, `续写`, `更多 AI 修改`])
  await clickCard(ctx, `润色`)
  await waitRequest(ctx)
  const b = (await lastRequest(ctx)).body
  assert.equal(b.shape, `text`)
  assert.equal(b.action, `polish`)
  assert.equal(b.quote, `前文一段。`)
  await pushDelta(ctx, TEXT)
  await waitStatus(ctx, `润色中`)
  const st = await ctx.ev<string>(`document.querySelector('.selection-ai-panel .selection-ai-state')?.textContent??''`)
  assert.ok(st.indexOf(`润色中`) >= 0 && st.indexOf(`已生成 ` + words(TEXT) + ` 字`) > st.indexOf(`润色中`), `streaming status shows 润色中 and the generated count (` + st + `)`)
  await pushDone(ctx)
  await until(ctx, READY, `precheck passed`)
  await clickPanel(ctx, `替换`)
  const want = TEXT + DOC.slice(5)
  await until(ctx, `f.current===` + JSON.stringify(want), `replaced`)
  assert.equal(await doc(ctx), want)
  assert.ok((await undoBar(ctx))?.startsWith(`已替换为润色结果`), `undo bar text`)
}))

test(`DAF-B69: 处理期间在块内正文末尾之后插入一行，替换后块正文整体变成结果`, () => scenario(built, { mount: mount() }, async ctx => {
  const mid = `前文一段。` + NL + NL + FENCE + `mermaid` + NL + FLOW + NL + `  C[丙]` + NL + FENCE + NL + NL + `后文一段。`
  await clickDiagram(ctx)
  await clickCard(ctx, `扩展图表`)
  await waitRequest(ctx)
  await ctx.ev(`f.setValue(` + JSON.stringify(mid) + `)`)
  await until(ctx, `f.lv().state.sliceDoc()===` + JSON.stringify(mid), `doc edited`)
  await answer(ctx, FLOW3)
  await until(ctx, READY, `replace offered`)
  await clickPanel(ctx, `替换`)
  const want = DOC.replace(FLOW, FLOW3)
  await until(ctx, `f.current===` + JSON.stringify(want), `replaced`)
  assert.equal(await doc(ctx), want)
  assert.equal(blockBody(want), FLOW3, `whole body replaced by the result`)
  assert.equal(want.includes(`  C[丙]`), false, `inserted line does not remain`)
  assert.deepEqual(want.split(NL).filter(l => l.startsWith(FENCE)), [FENCE + `mermaid`, FENCE], `fences unchanged`)
  assert.ok(want.startsWith(`前文一段。` + NL + NL) && want.endsWith(NL + FENCE + NL + NL + `后文一段。`), `outside the block unchanged`)
}))

test(`DAF-B70: 处理期间删掉闭合围栏那一行，替换进入冲突态、文档不变`, async () => {
  const open = DOC.replace(NL + FENCE + NL + NL + `后文一段。`, NL + NL + `后文一段。`)
  assert.ok(open.includes(FENCE + `mermaid`) && open.endsWith(`B[乙]` + NL + NL + `后文一段。`), `doc without the closing fence line`)
  const cases: [string, (c: Ctx) => Promise<void>, string][] = [
    [`扩展图表`, c => clickCard(c, `扩展图表`), FLOW3],
    [`添加文字描述`, c => clickMore(c, `添加文字描述`), PROSE],
  ]
  for (const [label, trigger, result] of cases) {
    await scenario(built, { mount: mount() }, async ctx => {
      await clickDiagram(ctx)
      await trigger(ctx)
      await waitRequest(ctx)
      await ctx.ev(`f.setValue(` + JSON.stringify(open) + `)`)
      await until(ctx, `f.lv().state.sliceDoc()===` + JSON.stringify(open), `doc edited`)
      await answer(ctx, result)
      await until(ctx, READY, `${label}: replace offered`)
      await clickPanel(ctx, `替换`)
      await until(ctx, `document.querySelector('.selection-ai-panel .selection-ai-state')?.textContent?.includes('正文在处理期间已改动')??false`, `${label}: conflict`)
      const p = (await panelInfo(ctx))!
      assert.equal(p.status, `正文在处理期间已改动，无法替换。结果已保留，可复制后手动修改`, `${label}: status`)
      assert.deepEqual(p.buttons, [`复制结果`, `放弃`], `${label}: conflict buttons`)
      assert.equal(p.replace, null, `${label}: no replace button`)
      assert.equal(await doc(ctx), open, `${label}: doc unchanged`)
      assert.ok(open.endsWith(NL + NL + `后文一段。`), `text after the block still present`)
    })
  }
})

/* ---- 代码评审 M2 之后新增：块在文末 / 块后紧跟另一段代码或另一张图时，替换后光标也必须在块外 ---- */

const DOC_END = `前文一段。` + NL + NL + block(FLOW)
const DOC_AFTER_CODE = `前文一段。` + NL + NL + block(FLOW) + NL + FENCE + `js` + NL + `const a = 1` + NL + FENCE
const DOC_AFTER_DIAGRAM = `前文一段。` + NL + NL + block(FLOW) + NL + block(SEQ)

test(`DAF-B71: 块在文末且文档末尾没有换行：替换后光标在块外、图表仍是已绘制的卡片`, () => scenario(built, { mount: mount({ value: DOC_END }) }, async ctx => {
  await clickDiagram(ctx)
  await clickCard(ctx, `扩展图表`)
  await waitRequest(ctx)
  await answer(ctx, FLOW3)
  await until(ctx, READY, `precheck passed`)
  await clickPanel(ctx, `替换`)
  const want = DOC_END.replace(FLOW, FLOW3)
  await until(ctx, `f.current===` + JSON.stringify(want), `doc written`)
  assert.equal(await doc(ctx), want)
  assert.equal(blockBody(want), FLOW3, `body replaced`)
  await outsideBlock(ctx, `after replace`)
  assert.equal((await caretLineText(ctx)).trim(), ``, `caret on a blank line outside the block`)
  assert.equal(await ctx.ev(`document.querySelectorAll('.cm-md-diagram.preview').length`), 0, `shown as the drawn card`)
  assert.equal(await ctx.ev(`document.querySelectorAll('.cm-md-diagram-error').length`), 0, `no diagram error`)
  await until(ctx, `(()=>{const s=document.querySelector('.cm-content .cm-md-diagram:not(.preview) .cm-md-diagram-canvas > svg');return !!s&&s.textContent.includes('丙')})`, `redrawn card with 丙`)
}))

test(`DAF-B72: 块后紧跟另一段代码块 / 另一张图（中间没有空行）：替换后光标在块外、图表仍是已绘制的卡片`, async () => {
  const docs: [string, string, string | null][] = [[`代码块`, DOC_AFTER_CODE, FENCE + `js`], [`另一张图`, DOC_AFTER_DIAGRAM, null]]
  for (const [label, value, neighbour] of docs) {
    await scenario(built, { mount: mount({ value }) }, async ctx => {
      await clickDiagram(ctx)
      await clickCard(ctx, `扩展图表`)
      await waitRequest(ctx)
      await answer(ctx, FLOW3)
      await until(ctx, READY, `precheck passed`)
      await clickPanel(ctx, `替换`)
      const want = value.replace(FLOW, FLOW3)
      await until(ctx, `f.current===` + JSON.stringify(want), `${label}: doc written`)
      assert.equal(await doc(ctx), want)
      assert.equal(blockBody(want), FLOW3, `${label}: body replaced`)
      await outsideBlock(ctx, `${label}: after replace`)
      assert.equal((await caretLineText(ctx)).trim(), ``, `${label}: caret on a blank line outside the block`)
      // The neighbouring block must not be unfolded by the caret either (code review S1).
      if (neighbour) await outsideFenceAt(ctx, `${label}: 相邻代码块`, neighbour)
      assert.equal(await ctx.ev(`document.querySelectorAll('.cm-md-diagram.preview').length`), 0, `${label}: shown as the drawn card`)
      assert.equal(await ctx.ev(`document.querySelectorAll('.cm-md-diagram-error').length`), 0, `${label}: no diagram error`)
    })
  }
})



