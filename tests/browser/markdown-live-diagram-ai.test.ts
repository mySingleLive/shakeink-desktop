import test from "node:test"
import assert from "node:assert/strict"
import { bundle, clickAt, HARNESS, scenario, useBrowser, type Ctx } from "../helpers/markdown-live-fixture"
import { AI_PAGE, clickCard, clickPanel, doc, drag, panel, undoBar, until } from "../helpers/markdown-live-ai"
import { clickCell } from "../helpers/markdown-live-table"

// docs/701 test cases §3 (DSA-B01–DSA-B42): the diagram selection AI in the Markdown live preview (live: AI,
// 900×600, viewport 1280×900). Real MarkdownEditor + real Mermaid + real CSS; only /api and the Electron bridge are
// stubbed. Browser-simulation evidence only; the UI layer is implemented after this file (TDD).
const built = bundle("markdown-live-diagram-ai", HARNESS + AI_PAGE + String.raw`
import { diagramLookupCount } from './src/components/editor/live/diagram-range';
import { mermaidImportForTests } from './src/components/editor/live/diagram';
f.lookups = diagramLookupCount; f.mermaidImport = mermaidImportForTests;
`)
useBrowser()

/* §0 samples */
const FLOW = "flowchart LR\n  A[甲] --> B[乙]"
const FLOW2 = "flowchart LR\n  A[甲] --> B[乙]\n  B --> C[丙]"
const SEQ = "sequenceDiagram\n  甲->>乙: 问"
const TABLE = "| 名称 | 所在 |\n| --- | --- |\n| 天衡宗 | 北境 |"
const block = (s: string) => "```mermaid\n" + s + "\n```"
const DOC = "前文一段。\n\n" + block(FLOW) + "\n\n后文一段。"
const DOC2 = "前文一段。\n\n" + block(FLOW) + "\n\n中间一段。\n\n" + block(SEQ) + "\n\n结尾一段。"
const LONG = DOC + "\n\n" + Array.from({ length: 40 }, (_, i) => `第${i + 1}段` + "文字".repeat(40) + "。").join("\n\n")
const AI = { ai: { novelId: "novel-1", kind: "world" } }
const TARGET = { novelId: "novel-1", targetType: "WORLD", targetId: "w1" }
const INVALID = "flowchart LR\n  A[甲 --> B[乙"
const TWO_BLOCKS = block(FLOW) + "\n\n" + block("flowchart LR\n  C[丙] --> D[丁]")
const FENCED2 = block(FLOW2)
const FENCED_SAME = block(FLOW)

const mount = (p: Record<string, unknown> = {}) => `window.f.harness(${JSON.stringify({ width: 900, height: 600, live: AI, value: DOC, ...p })})`
const paragraphs = Array.from({ length: 40 }, (_, i) => `第${i + 1}段` + "文字".repeat(40) + "。").join("\n\n")

type Box = { left: number; right: number; top: number; bottom: number; width: number; height: number }
interface AiBody { kind?: string; shape?: string; action?: string; quote?: string; before?: string; after?: string; requirement?: string; modelId?: string }

/* §0 in-page helpers */
const READY = "(()=>{const b=[...document.querySelectorAll('.selection-ai-panel .selection-ai-foot button')].find(b=>b.textContent.trim()==='替换');return !!b&&!b.disabled})()"
const SLOW = "(()=>{const real=window.f.mermaidImport.load;window.f.mermaidImport.load=()=>real().then(m=>({default:new Proxy(m.default,{get:(t,k)=>k==='parse'?(...a)=>new Promise(r=>setTimeout(()=>r(t.parse(...a)),600)):Reflect.get(t,k)})}));return 0})()"
const LOAD_FAIL = "window.f.mermaidImport.load=()=>Promise.reject(new Error('chunk load failed'))"
const CLEARED = "!document.querySelector('.selection-ai-float.selection-ai-toolbar')&&!document.querySelector('.selection-ai-request')&&document.querySelectorAll('.cm-md-diagram-card.selected').length===0"

const selected = (ctx: Ctx) => ctx.ev<string[]>("[...document.querySelectorAll('.cm-md-diagram-card.selected')].map(c=>c.closest('.cm-md-diagram').classList.contains('preview')?'preview':'widget')")
const toolbarBox = (ctx: Ctx) => ctx.ev<{ box: Box; labels: string[] } | null>(`(()=>{const c=document.querySelector('.selection-ai-float.selection-ai-toolbar');if(!c||!c.getClientRects().length)return null;
  const r=c.getBoundingClientRect();const labels=[...c.querySelectorAll('button')].filter(b=>b.getClientRects().length>0).map(b=>(b.getAttribute('aria-label')||b.textContent||'').trim());
  return {box:{left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height},labels}})()`)
const settled = (ctx: Ctx) => until(ctx, "(()=>{const c=document.querySelector('.selection-ai-float.selection-ai-toolbar');return !c||getComputedStyle(c).transform==='none'})()", "toolbar settled")
const toasts = (ctx: Ctx) => ctx.ev<string>("[...document.querySelectorAll('[data-sonner-toast]')].map(t=>t.textContent).join('|')")
const bodyFrom = (ctx: Ctx) => ctx.ev<number>("(()=>{const v=f.lv(),d=v.state.doc;for(let n=1;n<=d.lines;n++){const l=d.line(n);if(l.text.startsWith('flowchart LR'))return l.from}return -1})()")
const leftovers = (ctx: Ctx) => ctx.ev<[number, number]>(`[document.querySelectorAll('[id^="dlive-mmd-"],[id^="ilive-mmd-"],body > svg[id^="live-mmd-"]').length,
  [...document.body.children].filter(c=>/^(d|i)?live-mmd-|^d?mermaid/.test(c.id)).length]`)

const DIAGRAM = (preview: boolean) => preview ? ".cm-content .cm-md-diagram.preview" : ".cm-content .cm-md-diagram:not(.preview)"
const cardExpr = (preview = false, i = 0) => `[...document.querySelectorAll(${JSON.stringify(DIAGRAM(preview))})][${i}]?.querySelector('.cm-md-diagram-card')`
const clickDiagram = async (ctx: Ctx, i = 0, preview = false, o: { drawn?: boolean } = {}) => {
  const c = cardExpr(preview, i)
  if (o.drawn !== false) await until(ctx, `(()=>{const c=${c};return !!c&&(!!c.querySelector('.cm-md-diagram-canvas > svg')||!!c.querySelector('.cm-md-diagram-canvas > .cm-md-diagram-error'))})()`, `diagram ${i} drawn`)
  else await until(ctx, `!!(${c})`, `diagram ${i} card`)
  const p = await ctx.ev<{ x: number; y: number } | null>(`(()=>{const c=${c};if(!c)return null;const r=c.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`)
  assert.ok(p, `diagram card ${i}`)
  await ctx.page.mouse.click(p!.x, p!.y, { button: "left" })
  await ctx.frames(); await ctx.frames()
}
const clickMore = async (ctx: Ctx, name: string) => {
  await ctx.page.getByRole("button", { name: "更多图表功能" }).click()
  const items = ctx.page.getByRole("menuitem")
  await items.first().waitFor()
  await items.filter({ hasText: name }).first().click()
  await ctx.frames()
}

const cardRect = (ctx: Ctx, selector = ".cm-content .cm-md-diagram:not(.preview) .cm-md-diagram-card") => ctx.ev<Box | null>(`(()=>{const c=document.querySelector(${JSON.stringify(selector)});if(!c)return null;const r=c.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height}})()`)
const cardCenter = (ctx: Ctx) => ctx.ev<{ x: number; y: number } | null>(`(()=>{const c=document.querySelector('.cm-content .cm-md-diagram:not(.preview) .cm-md-diagram-card');if(!c)return null;const r=c.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`)
const cardStyle = (ctx: Ctx, selector: string) => ctx.ev<{ outlineStyle: string; outlineWidth: string; boxShadow: string; borderColor: string } | null>(`(()=>{const c=document.querySelector(${JSON.stringify(selector)});if(!c)return null;const s=getComputedStyle(c);return {outlineStyle:s.outlineStyle,outlineWidth:s.outlineWidth,boxShadow:s.boxShadow,borderColor:s.borderColor}})()`)
const askVisible = (ctx: Ctx) => ctx.ev<boolean>("(()=>{const e=document.querySelector('.selection-ai-request');if(!e)return false;const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(e).visibility!=='hidden'})()")

const aiRequests = (ctx: Ctx) => ctx.ev<{ path: string; body: AiBody }[]>("f.streams.map(s=>({path:s.path,body:s.request}))")
const lastRequest = (ctx: Ctx) => ctx.ev<{ path: string; body: AiBody }>("({path:f.streams.at(-1).path,body:f.streams.at(-1).request})")
const waitRequest = (ctx: Ctx, n = 1) => until(ctx, `f.streams.length===${n}&&!!document.querySelector('.selection-ai-panel')`, "request and panel")
const answer = async (ctx: Ctx, text: string) => {
  await ctx.ev(`(f.answer(${JSON.stringify(text)}),true)`)
  await until(ctx, "!!document.querySelector('.selection-ai-panel.done')", "panel done")
}
const blockBody = (text: string, i = 0) => {
  const re = /```mermaid\r?\n([\s\S]*?)\r?\n```/g, out: string[] = []
  for (let m = re.exec(text); m; m = re.exec(text)) out.push(m[1])
  return out[i]
}
const requireSelectedToolbar = async (ctx: Ctx) => {
  assert.deepEqual(await selected(ctx), ["widget"], "precondition: selected widget")
  await until(ctx, "!!document.querySelector('.selection-ai-float.selection-ai-toolbar')", "toolbar")
  assert.ok(await toolbarBox(ctx), "precondition: toolbar")
}
const dblClickCard = async (ctx: Ctx) => {
  const p = await cardCenter(ctx)
  assert.ok(p, "card centre")
  await ctx.page.mouse.dblclick(p!.x, p!.y)
  await ctx.frames(); await ctx.frames()
}
const clickEditButton = async (ctx: Ctx) => {
  await ctx.page.locator(".cm-content .cm-md-diagram:not(.preview)").hover()
  await ctx.page.locator(".cm-content .cm-md-diagram-edit").click()
  await ctx.frames(); await ctx.frames()
}
/** docs/702: a finished diagram result is shown as a drawing; 「查看源码」 shows the source it was drawn from. */
const resultShown = async (ctx: Ctx, text: string) => {
  await until(ctx, "(()=>{const b=document.querySelector('.selection-ai-panel .chat-diagram-btn');return !!b&&b.textContent.trim()==='查看源码'})()", "result card drawn")
  const img = await ctx.ev<{ label: string | null; svg: boolean }>("(()=>{const c=document.querySelector('.selection-ai-panel .chat-diagram-canvas');return {label:c?.getAttribute('aria-label')??null,svg:!!c?.querySelector('svg')}})()")
  assert.equal(img.svg, true, "result card drawn with an svg")
  assert.equal(img.label, "流程图", "result card aria-label")
  await ctx.page.locator(".selection-ai-panel .chat-diagram-btn").click()
  await ctx.frames(); await ctx.frames()
  await until(ctx, "document.querySelector('.selection-ai-panel .selection-ai-stream')?.textContent?.includes(" + JSON.stringify(text) + ")", "result source shown")
  assert.ok((await panel(ctx))!.text.includes(text), "stream area shows the result")
}

/* ---------------- §3.1 选中、请求、结果 ---------------- */

test("DSA-B01: 点选、工具栏外观与位置", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  assert.deepEqual(await selected(ctx), ["widget"])
  await until(ctx, "!!document.querySelector('.selection-ai-float.selection-ai-toolbar')", "toolbar")
  await settled(ctx)
  assert.equal(await ctx.ev("document.querySelectorAll('.selection-ai-card').length"), 0, "no .selection-ai-card")
  assert.equal(await ctx.ev("document.querySelectorAll('.selection-ai-fmt').length"), 0, "no .selection-ai-fmt")
  const tb = await toolbarBox(ctx)
  assert.ok(tb, "toolbar visible")
  assert.deepEqual(tb!.labels, ["按要求修改", "扩展图表", "精简图表", "润色文字", "更多图表功能"])
  const card = await cardRect(ctx)
  assert.ok(card, "diagram card")
  assert.ok(Math.abs(tb!.box.top - card!.bottom - 8) <= 1, `top - card bottom = 8 (${tb!.box.top - card!.bottom})`)
  assert.ok(Math.abs((tb!.box.left + tb!.box.right) / 2 - (card!.left + card!.right) / 2) <= 1, "horizontally centred")
  const vp = await ctx.ev<{ w: number; h: number }>("({w:innerWidth,h:innerHeight})")
  assert.ok(tb!.box.left >= 0 && tb!.box.right <= vp.w && tb!.box.top >= 0 && tb!.box.bottom <= vp.h, "inside viewport")
  const hit = await ctx.ev<boolean>(`(()=>{const c=document.querySelector('.selection-ai-float.selection-ai-toolbar');if(!c)return false;const r=c.getBoundingClientRect();
    const pts=[[r.left+10,r.top+10],[r.right-10,r.top+10],[r.left+10,r.bottom-10],[r.right-10,r.bottom-10],[r.left+r.width/2,r.top+10],[r.left+r.width/2,r.bottom-10],[r.left+10,r.top+r.height/2],[r.right-10,r.top+r.height/2]];
    return pts.every(([x,y])=>{const e=document.elementFromPoint(x,y);return !!e&&(e===c||c.contains(e))})})()`)
  assert.equal(hit, true, "8 points hit the toolbar")
  const sel = await ctx.ev<{ from: number; to: number; text: string }>("({from:f.sel().from,to:f.sel().to,text:f.sel().text})")
  assert.equal(sel.from, sel.to, "editor selection empty")
  const head = await ctx.ev<number>("f.lv().state.selection.main.head")
  const from = DOC.indexOf(block(FLOW)), to = from + block(FLOW).length
  assert.ok(head < from || head > to, `cursor outside block (${head} vs ${from}–${to})`)
}))

test("DSA-B02: 润色文字：请求体与结果展示", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await clickCard(ctx, "润色文字")
  await waitRequest(ctx)
  assert.equal((await aiRequests(ctx)).length, 1, "one request")
  const r = await lastRequest(ctx)
  assert.equal(r.path, "/api/novels/novel-1/selection-ai")
  const b = r.body
  assert.deepEqual({ kind: b.kind, shape: b.shape, action: b.action, quote: b.quote, modelId: b.modelId },
    { kind: "world", shape: "diagram", action: "polish", quote: FLOW, modelId: "m1" })
  assert.ok(b.before?.endsWith("```mermaid\n"), `before ends with fence (${b.before})`)
  assert.ok(b.after?.startsWith("\n```"), `after starts with fence (${b.after})`)
  assert.ok(DOC.includes(b.before ?? "") && DOC.includes(b.after ?? ""), "both are source substrings")
  assert.ok(await ctx.ev("!!document.querySelector('.selection-ai-panel')"), "panel appears")
  await answer(ctx, FLOW2)
  await until(ctx, READY, "precheck passed")
  await resultShown(ctx, FLOW2)
  const p = (await panel(ctx))!
  assert.match(p.status, /原文 [\d,]+ 字 → [\d,]+ 字/)
}))

test("DSA-B03: 六种功能与修改要求", async t => {
  const seen: string[] = []
  const requirement = "把乙改成丙"
  const steps: { label: string; how: "toolbar" | "more" | "ask"; name: string; action: string }[] = [
    { label: "工具栏：润色文字", how: "toolbar", name: "润色文字", action: "polish" },
    { label: "工具栏：扩展图表", how: "toolbar", name: "扩展图表", action: "expand" },
    { label: "更多图表功能：续画", how: "more", name: "续画", action: "continue" },
    { label: "工具栏：精简图表", how: "toolbar", name: "精简图表", action: "shrink" },
    { label: "更多图表功能：换一种画法", how: "more", name: "换一种画法", action: "rewrite" },
    { label: "更多图表功能：总结为简图", how: "more", name: "总结为简图", action: "summary" },
    { label: "按要求修改：写下修改要求", how: "ask", name: "按要求修改", action: "ask" },
  ]
  for (const step of steps) {
    await t.test(step.label, () => scenario(built, { mount: mount() }, async ctx => {
      await clickDiagram(ctx)
      await requireSelectedToolbar(ctx)
      if (step.how === "toolbar") await clickCard(ctx, step.name)
      else if (step.how === "more") await clickMore(ctx, step.name)
      else {
        await clickCard(ctx, step.name)
        await until(ctx, "!!document.querySelector('.selection-ai-request')", "request box")
        const quoteText = await ctx.ev<string>("document.querySelector('.selection-ai-request .selection-ai-quote-text')?.textContent??''")
        assert.equal(quoteText, "流程图 · 2 个节点 · 1 条连线", "quote area shows the diagram summary")
        assert.equal(await ctx.ev<string>("document.querySelector('.selection-ai-request .selection-ai-quote-count')?.textContent??''"), "图表", "quote label")
        await ctx.insert(requirement)
        await until(ctx, "document.querySelector('.selection-ai-request-editor')?.textContent?.includes(" + JSON.stringify(requirement) + ")", "draft written")
        await ctx.key("Enter")
      }
      await waitRequest(ctx)
      const b = (await lastRequest(ctx)).body
      assert.equal(b.shape, "diagram")
      assert.equal(b.action, step.action)
      assert.equal(b.quote, FLOW)
      if (step.how === "ask") assert.equal(b.requirement, requirement)
      seen.push(b.action ?? "")
    }))
  }
  assert.deepEqual(seen, ["polish", "expand", "continue", "shrink", "rewrite", "summary", "ask"])
})

test("DSA-B04: 替换、重绘、撤销条", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await clickCard(ctx, "润色文字")
  await waitRequest(ctx)
  await answer(ctx, FLOW2)
  await until(ctx, READY, "precheck passed")
  const depth = await ctx.ev<number>("f.undoDepth(f.lv().state)")
  await clickPanel(ctx, "替换")
  const want = "前文一段。\n\n" + block(FLOW2) + "\n\n后文一段。"
  assert.equal(await doc(ctx), want)
  assert.equal(await ctx.ev("f.current"), want, "f.current in sync")
  assert.ok((await undoBar(ctx))?.includes("已替换为润色文字结果"), "undo bar text")
  assert.equal(await panel(ctx), null, "panel gone")
  assert.deepEqual(await selected(ctx), [])
  assert.equal(await ctx.ev("document.querySelectorAll('.cm-md-diagram.preview').length"), 0, "the drawn card stays: the caret left the block")
  await until(ctx, "(()=>{const s=document.querySelector('.cm-content .cm-md-diagram-canvas > svg');return !!s&&s.textContent.includes('丙')})()", "redrawn with 丙")
  assert.equal(await ctx.ev("document.querySelectorAll('.cm-md-diagram-error').length"), 0, "no diagram error")
  assert.equal(await ctx.ev<number>("f.undoDepth(f.lv().state)"), depth + 1, "undo depth +1")
  await clickPanel(ctx, "撤销")
  assert.equal(await doc(ctx), DOC)
  await until(ctx, "(()=>{const s=document.querySelector('.cm-content .cm-md-diagram-canvas > svg');return !!s&&!s.textContent.includes('丙')})()", "redrawn without 丙")
}))

test("DSA-B05: 续画写回完整源码", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await clickMore(ctx, "续画")
  await waitRequest(ctx)
  await answer(ctx, FLOW2)
  await until(ctx, READY, "precheck passed")
  await clickPanel(ctx, "替换")
  const text = await doc(ctx)
  assert.equal(text, DOC.replace(FLOW, FLOW2))
  assert.equal(blockBody(text), FLOW2)
  assert.ok(!blockBody(text).includes(FLOW + FLOW2), "not original + continuation")
}))

test("DSA-B06: 续画的「复制结果」", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await clickMore(ctx, "续画")
  await waitRequest(ctx)
  await answer(ctx, FLOW2)
  // The edit must fall inside the selected source (an append at its end leaves the selected text intact).
  const changed = DOC.replace("flowchart LR", "flowchart TD")
  await ctx.ev("f.setValue(" + JSON.stringify(changed) + ")")
  await until(ctx, "document.querySelector('.selection-ai-panel .selection-ai-state')?.textContent.includes('选中原文已改动')", "changed warning")
  await clickPanel(ctx, "复制结果")
  await until(ctx, "f.clipboardWrites.length>0", "clipboard write")
  assert.equal(await ctx.ev("f.clipboardWrites.at(-1)"), FLOW2, "complete source, not original + result")
  assert.notEqual(await ctx.ev("f.clipboardWrites.at(-1)"), FLOW + FLOW2)
}))

test("DSA-B07: 结构不合格：替换禁用", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await clickCard(ctx, "润色文字")
  await waitRequest(ctx)
  await answer(ctx, TWO_BLOCKS)
  await until(ctx, "document.querySelector('.selection-ai-panel .selection-ai-state')?.textContent.includes('结果不是一段完整的图表源码，无法替换')", "structure status")
  const p = (await panel(ctx))!
  assert.equal(p.replace, false)
  assert.ok(p.status.includes("结果不是一段完整的图表源码，无法替换"), p.status)
  await clickPanel(ctx, "替换")
  assert.equal(await doc(ctx), DOC)
  assert.equal(await ctx.ev("f.current"), DOC)
}))

test("DSA-B08: 语法不合格：预检后替换禁用", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await clickCard(ctx, "润色文字")
  await waitRequest(ctx)
  await answer(ctx, INVALID)
  await until(ctx, "document.querySelector('.selection-ai-panel .selection-ai-state')?.textContent.includes('结果不是合法的图表源码，无法替换')", "syntax status")
  const p = (await panel(ctx))!
  assert.equal(p.replace, false)
  assert.equal(await doc(ctx), DOC)
  assert.equal(await ctx.ev("document.querySelectorAll('.cm-md-diagram-error').length"), 0, "no diagram error")
  assert.equal(await toasts(ctx), "", "no toast")
  await clickPanel(ctx, "放弃")
  await until(ctx, "!document.querySelector('.selection-ai-panel')", "panel gone")
  await ctx.frames()
  assert.deepEqual(await selected(ctx), [])
}))

test("DSA-B09: 模型把结果包了一层围栏", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await clickCard(ctx, "润色文字")
  await waitRequest(ctx)
  await answer(ctx, FENCED2)
  await until(ctx, READY, "precheck passed")
  await clickPanel(ctx, "替换")
  const text = await doc(ctx)
  assert.equal(text, DOC.replace(FLOW, FLOW2))
  assert.equal(blockBody(text), FLOW2)
  await until(ctx, "(()=>{const s=document.querySelector('.cm-content .cm-md-diagram-canvas > svg');return !!s&&s.textContent.includes('丙')})()", "redrawn")
}))

test("DSA-B10: 归一后与原文相同", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await clickCard(ctx, "润色文字")
  await waitRequest(ctx)
  await answer(ctx, FENCED_SAME)
  await until(ctx, "document.querySelector('.selection-ai-panel .selection-ai-state')?.textContent.includes('生成结果与原文相同')", "same result status")
  const p = (await panel(ctx))!
  assert.ok(p.status.includes("生成结果与原文相同"), p.status)
  assert.equal(p.replace, false)
  assert.equal(await doc(ctx), DOC)
  assert.equal(await ctx.ev("f.current"), DOC)
}))

test("DSA-B37: ⌘Z 撤销", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await clickCard(ctx, "润色文字")
  await waitRequest(ctx)
  await answer(ctx, FLOW2)
  await until(ctx, READY, "precheck passed")
  await clickPanel(ctx, "替换")
  await ctx.key("z", ["Meta"])
  assert.equal(await doc(ctx), DOC)
  await until(ctx, "!document.querySelector('.selection-ai-undo')", "undo bar gone")
  await until(ctx, "(()=>{const s=document.querySelector('.cm-content .cm-md-diagram-canvas > svg');return !!s&&!s.textContent.includes('丙')})()", "svg without 丙")
}))

/* ---------------- §3.2 取消选中 ---------------- */

test("DSA-B11: 取消选中的各条路径", async t => {
  const pre = async (ctx: Ctx) => { await clickDiagram(ctx); await requireSelectedToolbar(ctx) }
  const cleared = async (ctx: Ctx) => {
    assert.deepEqual(await selected(ctx), [])
    assert.equal(await toolbarBox(ctx), null, "toolbar gone")
  }
  await t.test("a. Escape", () => scenario(built, { mount: mount() }, async ctx => {
    await pre(ctx)
    await ctx.key("Escape")
    await ctx.frames()
    await cleared(ctx)
  }))
  await t.test("b. 点正文", () => scenario(built, { mount: mount() }, async ctx => {
    await pre(ctx)
    await clickAt(ctx.page, 2)
    await ctx.frames()
    await cleared(ctx)
  }))
  await t.test("c. ArrowRight", () => scenario(built, { mount: mount() }, async ctx => {
    await pre(ctx)
    await ctx.key("ArrowRight")
    await until(ctx, "document.querySelectorAll('.cm-md-diagram-card.selected').length===0&&!document.querySelector('.selection-ai-float.selection-ai-toolbar')", "deselected after key debounce")
    await cleared(ctx)
  }))
  await t.test("d. 卡片上右键", () => scenario(built, { mount: mount() }, async ctx => {
    await pre(ctx)
    const p = await cardCenter(ctx)
    assert.ok(p, "card centre")
    await ctx.page.mouse.click(p!.x, p!.y, { button: "right" })
    await ctx.frames(); await ctx.frames()
    await cleared(ctx)
  }))
  await t.test("e. 点另一张图", () => scenario(built, { mount: mount({ value: DOC2 }) }, async ctx => {
    await pre(ctx)
    await clickDiagram(ctx, 1)
    const idx = await ctx.ev<number[]>("[...document.querySelectorAll('.cm-content .cm-md-diagram')].map((d,i)=>d.querySelector('.cm-md-diagram-card.selected')?i:-1).filter(i=>i>=0)")
    assert.deepEqual(idx, [1], "only the second diagram is selected")
    assert.deepEqual(await selected(ctx), ["widget"])
    await until(ctx, "!!document.querySelector('.selection-ai-float.selection-ai-toolbar')", "toolbar on second")
    await settled(ctx)
    const tb = await toolbarBox(ctx)
    assert.ok(tb, "toolbar")
    const card2 = await ctx.ev<Box>("(()=>{const c=document.querySelectorAll('.cm-content .cm-md-diagram:not(.preview) .cm-md-diagram-card')[1];const r=c.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height}})()")
    assert.ok(Math.abs(tb!.box.top - card2.bottom - 8) <= 1, `toolbar below second card (${tb!.box.top - card2.bottom})`)
    await clickCard(ctx, "润色文字")
    await waitRequest(ctx)
    assert.equal((await lastRequest(ctx)).body.quote, SEQ)
  }))
  await t.test("f. 点页面 (5,5)", () => scenario(built, { mount: mount() }, async ctx => {
    await pre(ctx)
    await ctx.page.mouse.click(5, 5)
    await ctx.frames()
    await cleared(ctx)
  }))
  await t.test("g. 切到代码再回预览", () => scenario(built, { mount: mount() }, async ctx => {
    await pre(ctx)
    await ctx.page.locator(".md-modes [aria-label=\"代码\"]").click()
    await ctx.frames(); await ctx.frames()
    await cleared(ctx)
    await ctx.page.locator(".md-modes [aria-label=\"预览\"]").click()
    await ctx.frames(); await ctx.frames()
    await cleared(ctx)
  }))
  await t.test("h. 分屏点左侧代码区", () => scenario(built, { mount: mount({ value: DOC, defaultMode: "split" }) }, async ctx => {
    await pre(ctx)
    await until(ctx, "!!document.querySelector('.md-live-code .monaco-editor .view-lines')", "Monaco mounted")
    const p = await ctx.ev<{ x: number; y: number }>("(()=>{const e=document.querySelector('.md-live-code');const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()")
    await ctx.page.mouse.click(p.x, p.y)
    await ctx.frames(); await ctx.frames()
    await cleared(ctx)
  }))
  await t.test("i. 含表格的文档里点单元格", () => scenario(built, { mount: mount({ value: DOC + "\n\n" + TABLE }) }, async ctx => {
    await pre(ctx)
    await until(ctx, "!!document.querySelector('.cm-md-table')", "table rendered")
    await clickCell(ctx, 0, 0)
    await ctx.frames()
    await cleared(ctx)
  }))
})

test("DSA-B12: 输入框阶段 Esc", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await clickCard(ctx, "按要求修改")
  await until(ctx, "!!document.querySelector('.selection-ai-request')", "request box")
  assert.equal(await askVisible(ctx), true, "request box visible")
  assert.deepEqual(await selected(ctx), ["widget"])
  await ctx.key("Escape")
  await until(ctx, "!document.querySelector('.selection-ai-request')&&!!document.querySelector('.selection-ai-float.selection-ai-toolbar')", "back to toolbar")
  assert.deepEqual(await selected(ctx), ["widget"])
  assert.ok(await toolbarBox(ctx), "toolbar back")
  await ctx.key("Escape")
  await until(ctx, "!document.querySelector('.selection-ai-float.selection-ai-toolbar')&&document.querySelectorAll('.cm-md-diagram-card.selected').length===0", "deselected")
  assert.deepEqual(await selected(ctx), [])
  assert.equal(await toolbarBox(ctx), null)
}))

test("DSA-B13: 点同一张图等于重新选中", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await clickCard(ctx, "按要求修改")
  await until(ctx, "!!document.querySelector('.selection-ai-request')", "request box")
  await ctx.insert("草稿要求")
  await until(ctx, "document.querySelector('.selection-ai-request-editor')?.textContent?.includes('草稿要求')", "draft written")
  await clickDiagram(ctx, 0)
  await until(ctx, "!document.querySelector('.selection-ai-request')&&!!document.querySelector('.selection-ai-float.selection-ai-toolbar')", "back to toolbar")
  assert.ok(await toolbarBox(ctx), "toolbar back")
  await clickCard(ctx, "按要求修改")
  await until(ctx, "!!document.querySelector('.selection-ai-request')", "request box again")
  const draft = await ctx.ev<string>("document.querySelector('.selection-ai-request-editor')?.textContent?.trim()??''")
  assert.equal(draft, "", "draft cleared")
}))

test("DSA-B14: 编辑器变为只读", async t => {
  await t.test("工具栏阶段", () => scenario(built, { mount: mount() }, async ctx => {
    await clickDiagram(ctx)
    await requireSelectedToolbar(ctx)
    await ctx.ev("(f.setReadOnly(true),true)")
    await until(ctx, CLEARED, "cleared on read-only")
    assert.deepEqual(await selected(ctx), [])
    assert.equal(await toolbarBox(ctx), null)
  }))
  await t.test("输入框阶段", () => scenario(built, { mount: mount() }, async ctx => {
    await clickDiagram(ctx)
    await requireSelectedToolbar(ctx)
    await clickCard(ctx, "按要求修改")
    await until(ctx, "!!document.querySelector('.selection-ai-request')", "request box")
    await ctx.ev("(f.setReadOnly(true),true)")
    await until(ctx, CLEARED, "cleared on read-only")
    assert.deepEqual(await selected(ctx), [])
    assert.equal(await toolbarBox(ctx), null)
    assert.equal(await askVisible(ctx), false)
  }))
  await t.test("处理中", () => scenario(built, { mount: mount() }, async ctx => {
    await clickDiagram(ctx)
    await requireSelectedToolbar(ctx)
    await clickCard(ctx, "润色文字")
    await waitRequest(ctx)
    await ctx.ev("(f.setReadOnly(true),true)")
    await until(ctx, "document.querySelectorAll('.cm-md-diagram-card.selected').length===0", "outline gone")
    assert.equal(await toolbarBox(ctx), null)
    assert.ok(await panel(ctx), "panel stays")
    await answer(ctx, FLOW2)
    await resultShown(ctx, FLOW2)
  }))
})

test("DSA-B15: 评论输入框打开时点图表", () => scenario(built, { mount: mount({ commentsTarget: TARGET }) }, async ctx => {
  const p = await ctx.ev<{ x: number; y: number }>("(()=>{const v=f.lv(),l=v.state.doc.line(1),a=v.coordsAtPos(l.from,1);return {x:a.left+40,y:(a.top+a.bottom)/2}})()")
  await ctx.page.mouse.move(p.x, p.y); await ctx.frames()
  await until(ctx, "!!document.querySelector('.desktop-markdown-editor [data-testid=\"text-comment-block-add\"]')", "block comment button")
  await ctx.page.locator('.desktop-markdown-editor [data-testid="text-comment-block-add"]').click()
  await until(ctx, "!!document.querySelector('[data-comment-composer]')", "comment composer")
  assert.ok(await ctx.ev("document.querySelectorAll('[data-comment-composer]').length > 0"), "composer opened")
  await clickDiagram(ctx)
  assert.deepEqual(await selected(ctx), [])
  assert.equal(await toolbarBox(ctx), null)
}))

test("DSA-B38: 未选中时点「编辑××」", () => scenario(built, { mount: mount() }, async ctx => {
  await until(ctx, "!!document.querySelector('.cm-content .cm-md-diagram:not(.preview) .cm-md-diagram-canvas > svg')", "diagram drawn")
  await ctx.page.locator(".cm-content .cm-md-diagram:not(.preview)").hover()
  await ctx.page.locator(".cm-content .cm-md-diagram-edit").click()
  await ctx.frames(); await ctx.frames()
  await until(ctx, "!!document.querySelector('.cm-md-diagram.preview')", "preview opened")
  assert.deepEqual(await selected(ctx), [])
  assert.equal(await toolbarBox(ctx), null)
}))

test("DSA-B39: 销毁另一张图不影响当前选中", () => scenario(built, { mount: mount({ value: DOC2 }) }, async ctx => {
  await clickDiagram(ctx)
  await requireSelectedToolbar(ctx)
  await ctx.ev("f.setValue(" + JSON.stringify(DOC) + ")")
  await until(ctx, "f.lv().state.sliceDoc()===" + JSON.stringify(DOC), "document updated")
  await ctx.frames()
  assert.deepEqual(await selected(ctx), ["widget"])
  assert.ok(await toolbarBox(ctx), "toolbar stays")
}))

test("DSA-B40: 未聚焦、光标在块内时点卡片", () => scenario(built, { mount: mount() }, async ctx => {
  const bf = await bodyFrom(ctx)
  assert.ok(bf > 0, "bodyFrom found")
  await ctx.ev(`(f.lv().dispatch({selection:{anchor:${bf + 5}}}),true)`)
  await ctx.ev("(document.activeElement?.blur?.(),true)")
  await ctx.frames()
  assert.equal(await ctx.ev("!!document.querySelector('.cm-md-diagram:not(.preview)')"), true, "precondition: widget not preview")
  assert.equal(await ctx.ev("document.querySelectorAll('.cm-md-diagram.preview').length"), 0, "precondition: no preview")
  await clickDiagram(ctx)
  assert.deepEqual(await selected(ctx), ["widget"])
  await until(ctx, "!!document.querySelector('.selection-ai-float.selection-ai-toolbar')", "toolbar")
  assert.ok(await toolbarBox(ctx))
  const head = await ctx.ev<number>("f.lv().state.selection.main.head")
  const from = DOC.indexOf(block(FLOW)), to = from + block(FLOW).length
  assert.ok(head < from || head > to, `cursor outside block (${head} vs ${from}–${to})`)
  assert.equal(await ctx.ev("document.querySelectorAll('.cm-md-diagram.preview').length"), 0, "card stays a widget")
}))

/* ---------------- §3.3 控件销毁与视图切换 ---------------- */

test("DSA-B16: 打开源码", async t => {
  for (const how of ["双击", "编辑按钮"] as const) for (const phase of ["工具栏", "输入框", "处理中"] as const) {
    await t.test(`${how} · ${phase}`, () => scenario(built, { mount: mount() }, async ctx => {
      await clickDiagram(ctx)
      await requireSelectedToolbar(ctx)
      if (phase === "输入框") {
        await clickCard(ctx, "按要求修改")
        await until(ctx, "!!document.querySelector('.selection-ai-request')", "request box")
      }
      if (phase === "处理中") {
        await clickCard(ctx, "润色文字")
        await waitRequest(ctx)
      }
      if (how === "双击") await dblClickCard(ctx)
      else await clickEditButton(ctx)
      await until(ctx, "!!document.querySelector('.cm-md-diagram.preview')", "source open")
      assert.deepEqual(await selected(ctx), [])
      assert.equal(await toolbarBox(ctx), null, "toolbar gone")
      assert.equal(await ctx.ev("!!document.querySelector('.selection-ai-request')"), false, "request box gone")
      if (phase === "处理中") {
        assert.ok(await panel(ctx), "panel stays")
        await answer(ctx, FLOW2)
        await resultShown(ctx, FLOW2)
      }
    }))
  }
})

test("DSA-B17: 块被删掉 / 图表类型变化", async t => {
  const mutations = [
    { name: "块被删掉", value: "前文一段。\n\n后文一段。" },
    { name: "图表类型变化", value: DOC.replace("```mermaid", "```text") },
  ]
  for (const m of mutations) for (const phase of ["工具栏", "输入框", "处理中"] as const) {
    await t.test(`${m.name} · ${phase}`, () => scenario(built, { mount: mount() }, async ctx => {
      await clickDiagram(ctx)
      await requireSelectedToolbar(ctx)
      if (phase === "输入框") {
        await clickCard(ctx, "按要求修改")
        await until(ctx, "!!document.querySelector('.selection-ai-request')", "request box")
      }
      if (phase === "处理中") {
        await clickCard(ctx, "润色文字")
        await waitRequest(ctx)
      }
      await ctx.ev("f.setValue(" + JSON.stringify(m.value) + ")")
      await until(ctx, "f.lv().state.sliceDoc()===" + JSON.stringify(m.value), "document updated")
      await ctx.frames()
      if (phase !== "处理中") {
        await until(ctx, CLEARED, "cleared after mutation")
        assert.deepEqual(await selected(ctx), [])
        assert.equal(await toolbarBox(ctx), null)
        assert.equal(await askVisible(ctx), false)
      } else {
        await until(ctx, "document.querySelectorAll('.cm-md-diagram-card.selected').length===0", "outline gone")
        assert.equal(await toolbarBox(ctx), null)
        assert.ok(await panel(ctx), "panel stays")
        await answer(ctx, FLOW2)
        await resultShown(ctx, FLOW2)
      }
    }))
  }
})

test("DSA-B18: 切换视图（输入框 / 处理中）", async t => {
  await t.test("输入框阶段", () => scenario(built, { mount: mount() }, async ctx => {
    await clickDiagram(ctx)
    await requireSelectedToolbar(ctx)
    await clickCard(ctx, "按要求修改")
    await until(ctx, "!!document.querySelector('.selection-ai-request')", "request box")
    await ctx.page.locator(".md-modes [aria-label=\"代码\"]").click()
    await until(ctx, CLEARED, "request box gone and deselected")
    assert.deepEqual(await selected(ctx), [])
    assert.equal(await askVisible(ctx), false)
    await ctx.page.locator(".md-modes [aria-label=\"预览\"]").click()
    await until(ctx, "document.querySelector('.md-modes [aria-label=\"预览\"]')?.getAttribute('aria-pressed')==='true'", "back to preview")
    await ctx.frames()
    assert.deepEqual(await selected(ctx), [])
    assert.equal(await toolbarBox(ctx), null)
  }))
  await t.test("处理中", () => scenario(built, { mount: mount() }, async ctx => {
    await clickDiagram(ctx)
    await requireSelectedToolbar(ctx)
    await clickCard(ctx, "润色文字")
    await waitRequest(ctx)
    await ctx.page.locator(".md-modes [aria-label=\"代码\"]").click()
    await until(ctx, "document.querySelectorAll('.cm-md-diagram-card.selected').length===0", "outline gone in code view")
    assert.equal(await toolbarBox(ctx), null)
    assert.ok(await panel(ctx), "panel stays")
    await answer(ctx, FLOW2)
    await resultShown(ctx, FLOW2)
    await ctx.page.locator(".md-modes [aria-label=\"预览\"]").click()
    await until(ctx, "document.querySelector('.md-modes [aria-label=\"预览\"]')?.getAttribute('aria-pressed')==='true'", "back to preview")
    await ctx.frames()
    assert.deepEqual(await selected(ctx), [])
    assert.equal(await toolbarBox(ctx), null)
  }))
})

/* ---------------- §3.4 处理中 ---------------- */

test("DSA-B19: 处理中：别的图、按键、点正文、停止、继续、放弃", () => scenario(built, { mount: mount({ value: DOC2 }) }, async ctx => {
  await clickDiagram(ctx, 0)
  await requireSelectedToolbar(ctx)
  await clickCard(ctx, "润色文字")
  await waitRequest(ctx)
  const onlyFirst = async (when: string) => {
    const idx = await ctx.ev<number[]>("[...document.querySelectorAll('.cm-content .cm-md-diagram')].map((d,i)=>d.querySelector('.cm-md-diagram-card.selected')?i:-1).filter(i=>i>=0)")
    assert.deepEqual(idx, [0], when)
    assert.deepEqual(await selected(ctx), ["widget"], when)
    assert.equal(await toolbarBox(ctx), null, when + ": no toolbar")
  }
  await onlyFirst("before interactions")
  await clickDiagram(ctx, 1)
  await onlyFirst("after clicking the other diagram")
  await ctx.key("ArrowRight")
  await ctx.page.waitForTimeout(350)
  await onlyFirst("after ArrowRight")
  await clickAt(ctx.page, 2)
  await ctx.frames()
  await onlyFirst("after clicking the body")
  await clickPanel(ctx, "停止")
  await until(ctx, "document.querySelector('.selection-ai-panel .selection-ai-state')?.textContent.includes('已停止')", "stopped")
  await onlyFirst("after stop")
  await clickPanel(ctx, "继续")
  await until(ctx, "f.streams.length===2", "resumed")
  await onlyFirst("after resume")
  await answer(ctx, FLOW2)
  await onlyFirst("after finishing")
  await resultShown(ctx, FLOW2)
  await clickPanel(ctx, "放弃")
  await until(ctx, "!document.querySelector('.selection-ai-panel')", "panel gone")
  await ctx.frames()
  assert.deepEqual(await selected(ctx), [])
}))

/* ---------------- §3.5 各种编辑器与文档 ---------------- */

test("DSA-B20: 预览控件（光标在块内）", () => scenario(built, { mount: mount() }, async ctx => {
  await until(ctx, "!!document.querySelector('.cm-content .cm-md-diagram:not(.preview) .cm-md-diagram-canvas > svg')", "diagram drawn")
  await dblClickCard(ctx)
  await until(ctx, "!!document.querySelector('.cm-md-diagram.preview')", "source opened")
  await clickDiagram(ctx, 0, true)
  assert.deepEqual(await selected(ctx), ["preview"])
  await until(ctx, "!!document.querySelector('.selection-ai-float.selection-ai-toolbar')", "toolbar")
  assert.ok(await toolbarBox(ctx), "toolbar visible")
  await clickCard(ctx, "润色文字")
  await waitRequest(ctx)
  assert.equal((await lastRequest(ctx)).body.quote, FLOW)
  await answer(ctx, FLOW2)
  await until(ctx, READY, "precheck passed")
  await clickPanel(ctx, "替换")
  const want = DOC.replace(FLOW, FLOW2)
  assert.equal(await doc(ctx), want)
  assert.equal(blockBody(want), FLOW2)
  await until(ctx, "document.querySelectorAll('.cm-md-diagram.preview').length===0&&!!document.querySelector('.cm-content .cm-md-diagram:not(.preview) .cm-md-diagram-canvas > svg')", "drawn as the card again")
  const head = await ctx.ev<number>("f.lv().state.selection.main.head")
  const from = want.indexOf(block(FLOW2)), to = from + block(FLOW2).length
  assert.ok(head < from || head > to, `cursor left the block (${head} vs ${from}–${to})`)
}))

test("DSA-B21: 与文字选区不并存", () => scenario(built, { mount: mount() }, async ctx => {
  await drag(ctx, 0, 5)
  assert.ok(await ctx.ev("!!document.querySelector('.selection-ai-card')"), "text card open")
  await clickDiagram(ctx)
  assert.equal(await ctx.ev("document.querySelectorAll('.selection-ai-card').length"), 0, "text card gone")
  const sel = await ctx.ev<{ from: number; to: number }>("({from:f.sel().from,to:f.sel().to})")
  assert.equal(sel.from, sel.to, "editor selection empty")
  await until(ctx, "!!document.querySelector('.selection-ai-float.selection-ai-toolbar')", "single-row toolbar")
  assert.ok(await toolbarBox(ctx), "single-row toolbar")
  await clickCard(ctx, "润色文字")
  await waitRequest(ctx)
  assert.equal((await lastRequest(ctx)).body.shape, "diagram")
}))

test("DSA-B22: CRLF 文档", () => scenario(built, { mount: mount({ value: DOC.replace(/\n/g, "\r\n") }) }, async ctx => {
  const crlf = DOC.replace(/\n/g, "\r\n")
  const crlfFlow = FLOW.replace(/\n/g, "\r\n")
  const crlfFlow2 = FLOW2.replace(/\n/g, "\r\n")
  await clickDiagram(ctx)
  await clickCard(ctx, "润色文字")
  await waitRequest(ctx)
  const quote = (await lastRequest(ctx)).body.quote ?? ""
  assert.equal(quote, crlfFlow)
  assert.ok(quote.includes("\r\n"), "quote keeps CRLF")
  await answer(ctx, FLOW2)
  await until(ctx, READY, "precheck passed")
  await clickPanel(ctx, "替换")
  const want = crlf.replace(crlfFlow, crlfFlow2)
  await until(ctx, "f.current===" + JSON.stringify(want), "CRLF replacement")
  const current = await ctx.ev<string>("f.current")
  assert.equal(current, want)
  assert.equal(current.split("\r\n").filter(l => l.startsWith("```")).join("|"), "```mermaid|```", "fence lines unchanged")
  const m = /```mermaid\r\n([\s\S]*?)\r\n```/.exec(current)
  assert.ok(m, "block present")
  assert.equal(m![1], crlfFlow2, "block body uses CRLF")
}))

test("DSA-B23: 分屏", () => scenario(built, { mount: mount({ defaultMode: "split" }) }, async ctx => {
  await clickDiagram(ctx, 0)
  assert.ok(await toolbarBox(ctx), "toolbar appears")
  await clickCard(ctx, "润色文字")
  await waitRequest(ctx)
  await answer(ctx, FLOW2)
  await until(ctx, READY, "precheck passed")
  await clickPanel(ctx, "替换")
  const want = DOC.replace(FLOW, FLOW2)
  await until(ctx, "!!f.monaco()&&f.monaco().getModel().getValue()===" + JSON.stringify(want), "Monaco has new source")
  const value = await ctx.ev<string>("f.monaco().getModel().getValue()")
  assert.equal(blockBody(value), FLOW2)
  await until(ctx, "(()=>{const s=[...document.querySelectorAll('.md-live-preview .cm-md-diagram-canvas > svg')];return s.length>0&&s.some(x=>x.textContent.includes('丙'))})()", "right preview redrawn")
  await clickPanel(ctx, "撤销")
  await until(ctx, "!!f.monaco()&&f.monaco().getModel().getValue()===" + JSON.stringify(DOC), "Monaco back to original")
  assert.equal(await ctx.ev("f.monaco().getModel().getValue()"), DOC)
}))

test("DSA-B24: 只读编辑器（带正向对照）", async t => {
  await t.test("只读", () => scenario(built, { mount: mount({ readOnly: true }) }, async ctx => {
    await clickDiagram(ctx)
    assert.deepEqual(await selected(ctx), [])
    assert.equal(await toolbarBox(ctx), null)
    await dblClickCard(ctx)
    assert.equal(await ctx.ev("document.querySelectorAll('.cm-md-diagram.preview').length"), 0, "double click does not open source")
    assert.deepEqual(await selected(ctx), [])
    assert.equal(await toolbarBox(ctx), null)
  }))
  await t.test("可写（对照）", () => scenario(built, { mount: mount() }, async ctx => {
    await clickDiagram(ctx)
    await requireSelectedToolbar(ctx)
    await dblClickCard(ctx)
    await until(ctx, "!!document.querySelector('.cm-md-diagram.preview')", "source opened")
  }))
})

test("DSA-B25: 未启用 live.ai（带正向对照）", async t => {
  await t.test("live: {}", () => scenario(built, { mount: mount({ live: {} }) }, async ctx => {
    await clickDiagram(ctx)
    assert.deepEqual(await selected(ctx), [])
    assert.equal(await toolbarBox(ctx), null)
    await dblClickCard(ctx)
    await until(ctx, "!!document.querySelector('.cm-md-diagram.preview')", "double click still opens source")
  }))
  await t.test("live: AI（对照）", () => scenario(built, { mount: mount({ live: AI }) }, async ctx => {
    await clickDiagram(ctx)
    await requireSelectedToolbar(ctx)
    await dblClickCard(ctx)
    await until(ctx, "!!document.querySelector('.cm-md-diagram.preview')", "source opened")
  }))
})

test("DSA-B26: 选中后文档被外部改动", async t => {
  await t.test("① 图前插入一段仍作用当前图", () => scenario(built, { mount: mount() }, async ctx => {
    await clickDiagram(ctx)
    await requireSelectedToolbar(ctx)
    const next = "新插入一段。\n\n" + DOC
    await ctx.ev("f.setValue(" + JSON.stringify(next) + ")")
    await until(ctx, "f.lv().state.sliceDoc()===" + JSON.stringify(next), "document updated")
    await ctx.frames()
    assert.deepEqual(await selected(ctx), ["widget"])
    assert.ok(await toolbarBox(ctx), "toolbar stays")
    await clickCard(ctx, "润色文字")
    await waitRequest(ctx)
    const b = (await lastRequest(ctx)).body
    assert.equal(b.quote, FLOW)
    assert.ok(b.before?.includes("新插入一段。"), `before has inserted text (${b.before})`)
    assert.equal(await toasts(ctx), "")
  }))
  await t.test("② 源码被替换仍保留选中并作用当前源码", () => scenario(built, { mount: mount() }, async ctx => {
    await clickDiagram(ctx)
    await requireSelectedToolbar(ctx)
    const next = DOC.replace(FLOW, FLOW2)
    await ctx.ev("f.setValue(" + JSON.stringify(next) + ")")
    await until(ctx, "f.lv().state.sliceDoc()===" + JSON.stringify(next), "document updated")
    await ctx.frames()
    assert.ok(await toolbarBox(ctx), "toolbar stays")
    assert.deepEqual(await selected(ctx), ["widget"])
    await clickCard(ctx, "润色文字")
    await waitRequest(ctx)
    const b = (await lastRequest(ctx)).body
    assert.equal(b.quote, FLOW2)
    assert.equal(await toasts(ctx), "")
  }))
})

test("DSA-B27: 围栏变体与空块", async t => {
  const fences = [
    { name: "未闭合围栏", value: "前文一段。\n\n```mermaid\n" + FLOW },
    { name: "缩进两个空格的围栏", value: "前文一段。\n\n  ```mermaid\n" + FLOW + "\n  ```" },
    { name: "~~~ 围栏", value: "前文一段。\n\n~~~mermaid\n" + FLOW + "\n~~~" },
  ]
  for (const f of fences) {
    await t.test(f.name, () => scenario(built, { mount: mount({ value: f.value }) }, async ctx => {
      await clickDiagram(ctx)
      assert.deepEqual(await selected(ctx), ["widget"])
      await until(ctx, "!!document.querySelector('.selection-ai-float.selection-ai-toolbar')", "toolbar")
      assert.ok(await toolbarBox(ctx), "toolbar")
      await clickCard(ctx, "润色文字")
      await waitRequest(ctx)
      assert.equal((await lastRequest(ctx)).body.quote, FLOW)
    }))
  }
  await t.test("空块", () => scenario(built, { mount: mount({ value: "前文一段。\n\n```mermaid\n```" }) }, async ctx => {
    await until(ctx, "!!document.querySelector('.cm-content .cm-md-diagram:not(.preview)')", "empty diagram card")
    await clickDiagram(ctx, 0, false, { drawn: false })
    assert.deepEqual(await selected(ctx), [])
    assert.equal(await toolbarBox(ctx), null)
  }))
})

test("DSA-B28: 整篇文档只有一个块", async t => {
  await t.test("无末尾换行", () => scenario(built, { mount: mount({ value: block(FLOW) }) }, async ctx => {
    await clickDiagram(ctx)
    await until(ctx, "!!document.querySelector('.cm-md-diagram.preview')", "source + preview opened")
    assert.equal(await toolbarBox(ctx), null)
    assert.deepEqual(await selected(ctx), [])
    await clickDiagram(ctx, 0, true)
    assert.deepEqual(await selected(ctx), ["preview"])
    await until(ctx, "!!document.querySelector('.selection-ai-float.selection-ai-toolbar')", "toolbar")
    assert.ok(await toolbarBox(ctx))
    await clickCard(ctx, "润色文字")
    await waitRequest(ctx)
    assert.equal((await lastRequest(ctx)).body.quote, FLOW)
  }))
  await t.test("有末尾换行", () => scenario(built, { mount: mount({ value: block(FLOW) + "\n" }) }, async ctx => {
    await clickDiagram(ctx)
    assert.deepEqual(await selected(ctx), ["widget"])
    await until(ctx, "!!document.querySelector('.selection-ai-float.selection-ai-toolbar')", "toolbar")
    assert.ok(await toolbarBox(ctx))
    await clickCard(ctx, "润色文字")
    await waitRequest(ctx)
    assert.equal((await lastRequest(ctx)).body.quote, FLOW)
  }))
})

test("DSA-B29: 有评论目标时也没有「添加评论」", () => scenario(built, { mount: mount({ commentsTarget: TARGET }) }, async ctx => {
  await clickDiagram(ctx)
  assert.deepEqual(await selected(ctx), ["widget"])
  await until(ctx, "!!document.querySelector('.selection-ai-float.selection-ai-toolbar')", "toolbar")
  const tb = await toolbarBox(ctx)
  assert.ok(tb, "toolbar")
  assert.ok(!tb!.labels.includes("添加评论"), "no 添加评论")
  assert.deepEqual(tb!.labels, ["按要求修改", "扩展图表", "精简图表", "润色文字", "更多图表功能"])
}))

test("DSA-B30: 主题切换保留选中", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  assert.deepEqual(await selected(ctx), ["widget"])
  await ctx.ev("(window.__svg0=document.querySelector('.cm-content .cm-md-diagram:not(.preview) .cm-md-diagram-canvas > svg'),true)")
  await ctx.ev("f.setTheme('ink')")
  await until(ctx, "document.documentElement.classList.contains('ink')", "ink theme")
  await until(ctx, "(()=>{const s=document.querySelector('.cm-content .cm-md-diagram:not(.preview) .cm-md-diagram-canvas > svg');return !!s&&s!==window.__svg0})()", "redrawn for ink")
  assert.deepEqual(await selected(ctx), ["widget"])
  await until(ctx, "!!document.querySelector('.selection-ai-float.selection-ai-toolbar')", "toolbar")
  assert.ok(await toolbarBox(ctx), "toolbar stays")
}))

test("DSA-B42: 选中样式（宣纸与玄墨）", async t => {
  const measure = (ctx: Ctx) => ctx.ev<{
    selected: { outlineStyle: string; outlineWidth: string; boxShadow: string; borderTopColor: string } | null
    otherBorder: string | null; primary: string
  }>(`(()=>{
    const cards=[...document.querySelectorAll('.cm-content .cm-md-diagram:not(.preview) .cm-md-diagram-card')];
    const sel=cards.find(c=>c.classList.contains('selected')), other=cards.find(c=>!c.classList.contains('selected'));
    const probe=document.createElement('div');probe.style.border='1px solid var(--primary)';document.body.appendChild(probe);
    const primary=getComputedStyle(probe).borderTopColor;probe.remove();
    const read=c=>{const s=getComputedStyle(c);return {outlineStyle:s.outlineStyle,outlineWidth:s.outlineWidth,boxShadow:s.boxShadow,borderTopColor:s.borderTopColor}};
    return {selected:sel?read(sel):null,otherBorder:other?getComputedStyle(other).borderTopColor:null,primary};
  })()`)
  for (const theme of ["paper", "ink"] as const) {
    await t.test(theme === "paper" ? "默认宣纸" : "玄墨", () => scenario(built, { mount: mount({ value: DOC2 }) }, async ctx => {
      if (theme === "ink") {
        await ctx.ev("f.setTheme('ink')")
        await until(ctx, "document.documentElement.classList.contains('ink')", "ink theme")
      }
      await clickDiagram(ctx)
      const m = await measure(ctx)
      assert.ok(m.selected, "selected card")
      assert.equal(m.selected!.outlineStyle, "solid")
      assert.equal(m.selected!.outlineWidth, "2px")
      assert.equal(m.selected!.boxShadow, "none")
      assert.equal(m.selected!.borderTopColor, m.primary, "border-top-color equals var(--primary)")
      assert.ok(m.otherBorder, "another unselected card exists")
      assert.notEqual(m.otherBorder, m.selected!.borderTopColor, "unselected card border differs")
      assert.notEqual(m.otherBorder, m.primary, "unselected card border differs from primary")
    }))
  }
})

/* ---------------- §3.6 预检与校验细节 ---------------- */

test("DSA-B31: 「正在检查结果…」", () => scenario(built, { setup: SLOW, mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await clickCard(ctx, "润色文字")
  await waitRequest(ctx)
  await ctx.ev("(f.answer(" + JSON.stringify(FLOW2) + "),true)")
  await until(ctx, "document.querySelector('.selection-ai-panel .selection-ai-state')?.textContent.includes('正在检查结果…')", "checking")
  const p = (await panel(ctx))!
  assert.equal(p.replace, false, "replace disabled while checking")
  await until(ctx, READY, "ready after check")
  const done = (await panel(ctx))!
  assert.equal(done.status.includes("正在检查结果…"), false)
}))

test("DSA-B32: 结论作废", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await clickCard(ctx, "润色文字")
  await waitRequest(ctx)
  await answer(ctx, INVALID)
  await until(ctx, "document.querySelector('.selection-ai-panel .selection-ai-state')?.textContent.includes('不是合法的图表源码')", "invalid status")
  await clickPanel(ctx, "重试")
  await until(ctx, "f.streams.length===2", "retry request")
  await ctx.ev("(f.answer(" + JSON.stringify(FLOW2) + "),true)")
  await until(ctx, READY, "ready after retry")
  const p = (await panel(ctx))!
  assert.equal(p.status.includes("不是合法的图表源码"), false)
  await resultShown(ctx, FLOW2)
}))

test("DSA-B33: Mermaid 加载失败时放行", () => scenario(built, { setup: LOAD_FAIL, mount: mount() }, async ctx => {
  await until(ctx, "document.querySelector('.cm-content .cm-md-diagram:not(.preview) .cm-md-diagram-canvas')?.textContent.includes('图表组件加载失败')", "load failure card")
  await clickDiagram(ctx)
  await clickCard(ctx, "润色文字")
  await waitRequest(ctx)
  await answer(ctx, FLOW2)
  await until(ctx, READY, "ready when Mermaid unavailable")
  const p = (await panel(ctx))!
  assert.equal(p.status.includes("不是合法的图表源码"), false)
  await clickPanel(ctx, "替换")
  const want = DOC.replace(FLOW, FLOW2)
  await until(ctx, "f.current===" + JSON.stringify(want), "replaced")
  assert.equal(blockBody(await ctx.ev<string>("f.current")), FLOW2)
}))

test("DSA-B34: 校验失败不留临时节点", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await clickCard(ctx, "润色文字")
  await waitRequest(ctx)
  await answer(ctx, INVALID)
  await until(ctx, "document.querySelector('.selection-ai-panel .selection-ai-state')?.textContent.includes('不是合法的图表源码')", "invalid status")
  assert.deepEqual(await leftovers(ctx), [0, 0])
}))

test("DSA-B35: snapshot 缓存", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  assert.deepEqual(await selected(ctx), ["widget"], "precondition: selected widget")
  const n0 = await ctx.ev<number>("f.lookups()")
  for (let i = 0; i < 3; i++) {
    await ctx.ev("(window.dispatchEvent(new Event('resize')),true)")
    await ctx.frames()
  }
  assert.equal(await ctx.ev<number>("f.lookups()"), n0, "resize does not trigger a lookup")
  const next = "新插入一段。\n\n" + DOC
  await ctx.ev("f.setValue(" + JSON.stringify(next) + ")")
  await until(ctx, "f.lv().state.sliceDoc()===" + JSON.stringify(next), "document updated")
  await ctx.frames(); await ctx.frames()
  assert.equal(await ctx.ev<number>("f.lookups()"), n0 + 1, "one lookup after document change")
}))

test("DSA-B41: 卡片画完后工具栏跟随", () => scenario(built, { setup: SLOW, mount: mount() }, async ctx => {
  await clickDiagram(ctx, 0, false, { drawn: false })
  assert.ok(await toolbarBox(ctx), "toolbar present")
  await until(ctx, "!!document.querySelector('.cm-content .cm-md-diagram:not(.preview) .cm-md-diagram-canvas > svg')", "svg drawn")
  await settled(ctx)
  const before = await cardRect(ctx)
  const vh = await ctx.ev<number>("innerHeight")
  assert.ok(before && before.bottom + 8 + 34 <= vh - 8, `precondition: card fits below (${before?.bottom} vs ${vh})`)
  await until(ctx, "(()=>{const t=document.querySelector('.selection-ai-float.selection-ai-toolbar'),c=document.querySelector('.cm-content .cm-md-diagram:not(.preview) .cm-md-diagram-card');if(!t||!c)return false;return Math.abs(t.getBoundingClientRect().top-c.getBoundingClientRect().bottom-8)<=1})()", "toolbar follows card")
  assert.ok(await toolbarBox(ctx), "toolbar still present")
  const card = await cardRect(ctx)
  const tb = await toolbarBox(ctx)
  assert.ok(card && tb)
  assert.ok(Math.abs(tb!.box.top - card!.bottom - 8) <= 1)
}))

/* ---------------- §3.7 位置 ---------------- */

test("DSA-B36: 位置随窗口与滚动", async t => {
  const appBottom = "(()=>{const a=document.getElementById('app');a.style.position='fixed';a.style.left='0';a.style.bottom='0';const s=document.createElement('style');s.textContent='.cm-editor.cm-live .cm-content{padding-bottom:0!important}';document.head.appendChild(s);return 0})()"
  const longEnd = paragraphs + "\n\n" + block(FLOW)
  await t.test("① 底部翻转", () => scenario(built, { setup: appBottom, mount: mount({ value: longEnd, width: 900, height: 300 }) }, async ctx => {
    await ctx.ev("(f.lv().scrollDOM.scrollTop=f.lv().scrollDOM.scrollHeight,true)")
    await ctx.frames(); await ctx.frames()
    await until(ctx, "!!document.querySelector('.cm-content .cm-md-diagram:not(.preview) .cm-md-diagram-canvas > svg')", "diagram drawn")
    await ctx.ev("(f.lv().scrollDOM.scrollTop=f.lv().scrollDOM.scrollHeight,true)")
    await ctx.frames(); await ctx.frames()
    await clickDiagram(ctx)
    await settled(ctx)
    const g = await ctx.ev<{ cardTop: number; cardBottom: number; toolbar: Box | null; vw: number; vh: number }>(`(()=>{const c=document.querySelector('.cm-content .cm-md-diagram:not(.preview) .cm-md-diagram-card');const cr=c?.getBoundingClientRect();const t=document.querySelector('.selection-ai-float.selection-ai-toolbar');const tr=t?.getBoundingClientRect();
      return {cardTop:cr?.top??0,cardBottom:cr?.bottom??0,toolbar:tr?{left:tr.left,right:tr.right,top:tr.top,bottom:tr.bottom,width:tr.width,height:tr.height}:null,vw:innerWidth,vh:innerHeight}})()`)
    assert.ok(g.cardBottom + 8 + 34 > g.vh - 8, `precondition: below does not fit (${g.cardBottom})`)
    assert.ok(g.cardTop - 8 - 34 >= 8, `precondition: above fits (${g.cardTop})`)
    assert.ok(g.toolbar, "toolbar present")
    assert.ok(g.toolbar!.bottom <= g.cardTop + 0.5, `toolbar flips above (${g.toolbar!.bottom} vs ${g.cardTop})`)
    assert.ok(g.toolbar!.left >= 0 && g.toolbar!.right <= g.vw && g.toolbar!.top >= 0 && g.toolbar!.bottom <= g.vh, "toolbar inside viewport")
  }))
  await t.test("② 滚出隐藏", () => scenario(built, { mount: mount({ value: LONG }) }, async ctx => {
    await clickDiagram(ctx)
    assert.ok(await toolbarBox(ctx), "toolbar present")
    await ctx.ev("(f.lv().scrollDOM.scrollTop=f.lv().scrollDOM.scrollHeight,true)")
    await until(ctx, "(()=>{const t=document.querySelector('.selection-ai-float.selection-ai-toolbar');return !!t&&getComputedStyle(t).visibility==='hidden'})()", "toolbar hidden after scroll")
    assert.equal(await ctx.ev("!!document.querySelector('.selection-ai-float.selection-ai-toolbar')"), true, "toolbar still in DOM")
    assert.equal(await ctx.ev("getComputedStyle(document.querySelector('.selection-ai-float.selection-ai-toolbar')).visibility"), "hidden")
  }))
})

test("DSA-B43: 滚出再滚回：选中仍在", () => scenario(built, { mount: mount({ value: LONG }) }, async ctx => {
  await clickDiagram(ctx)
  assert.deepEqual(await selected(ctx), ["widget"])
  await ctx.ev("(f.lv().scrollDOM.scrollTop=f.lv().scrollDOM.scrollHeight,true)")
  await until(ctx, "getComputedStyle(document.querySelector('.selection-ai-float.selection-ai-toolbar')).visibility==='hidden'", "hidden while out of view")
  await ctx.ev("(f.lv().scrollDOM.scrollTop=0,true)")
  await until(ctx, "document.querySelectorAll('.cm-md-diagram-card.selected').length===1&&getComputedStyle(document.querySelector('.selection-ai-float.selection-ai-toolbar')).visibility==='visible'", "selected again")
  await clickCard(ctx, "润色文字")
  await waitRequest(ctx)
  const b = (await lastRequest(ctx)).body
  assert.equal(b.shape, "diagram"); assert.equal(b.quote, FLOW)
}))

test("DSA-B44: 相邻的块不连带展开（两张图之间、图与表格之间没有空行）", async t => {
  const drawn = "document.querySelectorAll('.cm-content .cm-md-diagram:not(.preview) .cm-md-diagram-canvas > svg').length"
  await t.test("① 两张图之间没有空行", () => scenario(built, { mount: mount({ value: block(FLOW) + "\n" + block(SEQ) + "\n\n后文一段。" }) }, async ctx => {
    await until(ctx, `${drawn}===2`, "both drawn")
    await clickDiagram(ctx, 1)
    assert.deepEqual(await selected(ctx), ["widget"])
    await until(ctx, "!!document.querySelector('.selection-ai-float.selection-ai-toolbar')", "toolbar")
    assert.equal(await ctx.ev("document.querySelectorAll('.cm-md-diagram.preview').length"), 0, "the first diagram stays drawn")
    assert.equal(await ctx.ev("document.querySelectorAll('.cm-md-diagram:not(.preview)').length"), 2)
  }))
  await t.test("② 图后面紧跟表格", () => scenario(built, { mount: mount({ value: block(FLOW) + "\n" + TABLE + "\n\n后文一段。" }) }, async ctx => {
    await until(ctx, `${drawn}===1`, "drawn")
    await clickDiagram(ctx, 0)
    assert.deepEqual(await selected(ctx), ["widget"])
    await until(ctx, "!!document.querySelector('.selection-ai-float.selection-ai-toolbar')", "toolbar")
    assert.equal(await ctx.ev("document.querySelectorAll('.cm-md-diagram.preview').length"), 0)
    assert.equal(await ctx.ev("!!document.querySelector('.cm-md-table-wrap')"), true, "the table stays rendered")
  }))
})

test("DSA-B45: 按键后 300ms 内点卡片：待发的文本发布不会关掉工具栏", () => scenario(built, { mount: mount() }, async ctx => {
  await clickDiagram(ctx)
  await ctx.key("Shift") // any key schedules the text publisher's run in 300 ms
  await clickDiagram(ctx, 0, false, { drawn: false })
  await ctx.page.waitForTimeout(500)
  assert.deepEqual(await selected(ctx), ["widget"])
  assert.ok(await toolbarBox(ctx), "toolbar still there")
}))
