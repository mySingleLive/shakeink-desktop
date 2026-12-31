import test from "node:test"
import assert from "node:assert/strict"
import { expect } from "@playwright/test"
import { bundle, clickAt, scenario, useBrowser, type Ctx } from "../helpers/markdown-live-fixture"
import { AI_PAGE, card, clickCard, clickPanel, panel, until } from "../helpers/markdown-live-ai"

// docs/686: both foreshadow fields share the multi-field Markdown layout used by writing style.
// Real ForeshadowPanel in Chromium with the shared live-preview fixture; the selection AI endpoint is the SSE
// stand-in of markdown-live-ai. Browser-simulation evidence only.
const built = bundle("foreshadow-grow", AI_PAGE + String.raw`
import {ForeshadowPanel} from './src/components/content/ForeshadowPanel';
import {useStagedChangesStore} from './src/stores/staged-changes';
f.staged=()=>Object.values(useStagedChangesStore.getState().batches).flatMap(b=>b.changes.map(c=>c.request));
const now='2026-12-12T00:00:00.000Z';
f.LONG=Array.from({length:40},(_,i)=>'第'+(i+1)+'段'+'文字'.repeat(30)+'。').join('\n\n');
f.db={foreshadows:[{id:'f1',novelId:'n1',title:'伏笔一',content:'伏笔内容一句。',note:'伏笔备注一句。',expectation:'',plannedChapter:null,status:'PLANNED',touches:[],mentionCount:0,createdAt:now,updatedAt:now}]};
f.saves=[];
f.routes.push(async(method,path,body)=>{
 if(path==='/api/novels/n1/foreshadows'&&method==='GET')return Response.json({foreshadows:f.db.foreshadows});
 if(path==='/api/novels/n1/foreshadows/f1'&&method==='PATCH'){f.saves.push({method,path,body});Object.assign(f.db.foreshadows[0],body);return Response.json({foreshadow:f.db.foreshadows[0]})}
 if(path==='/api/novels/n1/outline')return Response.json({volumes:f.volumes??[]});
 if(path==='/api/novels/n1/foreshadows/f1/touches'&&method==='POST'){f.saves.push({method,path,body});return Response.json({})}
 if(path==='/api/novels/n1')return Response.json({novel:{id:'n1',title:'测试作品',volumes:[],characters:[],settings:[],theme:null},jobs:[]});
});
f.mount=(content,note,height=700)=>{f.db.foreshadows[0].content=content;f.db.foreshadows[0].note=note;
 f.render(<div style={{height:'100%',display:'flex',flexDirection:'column',minHeight:0}}><ForeshadowPanel novelId='n1'/></div>,{width:1100,height})};
`)
useBrowser()

test("707 伏笔挂接选择原书层级和连续正文，普通作品章节格式不变", () => scenario(built, { mount: `
  f.volumes=[
    {id:"v1",index:1,title:"存储卷",parents:[],chapters:[{id:"plain",index:1,title:"未分章正文"}]},
    {id:"v2",index:2,title:"内部名",parents:[{title:"第二部",start:120},{title:"第一篇 春",start:130}],chapters:[{id:"leaf",index:1,title:"第一回 初见"}]},
    {id:"v3",index:3,title:"手工卷",chapters:[{id:"manual",index:1,title:"出发"}]}
  ]; f.mount("伏笔内容。","伏笔备注。")` }, async ctx => {
  const { page } = ctx
  await page.getByRole("button", { name: "新增触点" }).click()
  const dialog = page.getByRole("dialog", { name: "新增触点" })
  await dialog.getByRole("combobox").click()
  await expect(page.getByRole("option", { name: "正文", exact: true })).toBeVisible()
  await expect(page.getByRole("option", { name: "第 3 卷第 1 章《出发》", exact: true })).toBeVisible()
  await page.getByRole("option", { name: "第二部 · 第一篇 春 · 第一回 初见", exact: true }).click()
  await dialog.getByRole("textbox").fill("伏笔提示")
  await dialog.getByRole("button", { name: "挂上触点" }).click()
  await expect(dialog).toHaveCount(0)
  assert.deepEqual(await ctx.ev("f.saves[0].body"), { kind: "MENTION", summary: "伏笔提示", chapterId: "leaf" })
}))

const LIVE = `[...document.querySelectorAll('.desktop-markdown-editor[data-live-editor]')].filter(r=>r.getClientRects().length>0)`
const MIN = 320
const NAMES = ["内容", "备注"]
const rootHeight = (ctx: Ctx, i: number) => ctx.ev<number>(`${LIVE}[${i}].getBoundingClientRect().height`)
const viewIndex = (ctx: Ctx, i: number) => ctx.ev<number>(`[...document.querySelectorAll('.cm-editor')].indexOf(${LIVE}[${i}].querySelector('.cm-editor'))`)
/** The panel column that scrolls: the first overflow-y auto/scroll ancestor of editor i. */
const column = (ctx: Ctx, i = 0) => ctx.ev<{ top: number; bottom: number; left: number; right: number; scrollHeight: number; clientHeight: number; scrollTop: number }>(`(()=>{for(let e=${LIVE}[${i}].parentElement;e;e=e.parentElement){const y=getComputedStyle(e).overflowY;if(y==='auto'||y==='scroll'){const r=e.getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,scrollHeight:e.scrollHeight,clientHeight:e.clientHeight,scrollTop:e.scrollTop}}}return null})()`)
const scroller = (ctx: Ctx, i: number) => ctx.ev<{ scroll: number; client: number; overflowY: string }>(`(()=>{const s=${LIVE}[${i}].querySelector('.cm-scroller');return {scroll:s.scrollHeight,client:s.clientHeight,overflowY:getComputedStyle(s).overflowY}})()`)
const checkLayout = async (ctx: Ctx, i: number, long: boolean) => {
  const shell = ctx.page.locator(".md-live-shell").nth(i)
  assert.equal(await shell.evaluate(el => getComputedStyle(el).minHeight), MIN + "px")
  assert.equal(await shell.evaluate(el => el.matches(".md-live-auto, .md-live-grow")), false)
  assert.equal(await shell.locator("[data-live-editor]").getAttribute("data-live-ai"), i ? "foreshadow-note" : "foreshadow-content")
  const height = await rootHeight(ctx, i)
  const s = await scroller(ctx, i)
  assert.equal(s.overflowY, "auto")
  if (long) {
    const col = await column(ctx, i)
    assert.ok(height >= MIN)
    assert.ok(s.scroll > s.client || col.scrollHeight > col.clientHeight, "long content can scroll")
  } else {
    assert.equal(height, MIN)
    assert.ok(s.scroll <= s.client + 1)
  }
}
/** Real mouse click on a floating tool of editor i (the tools are hidden until the pointer is over the editor). */
const clickTool = async (ctx: Ctx, i: number, label: string) => {
  const box = await ctx.ev<{ x: number; y: number }>(`(()=>{const r=${LIVE}[${i}].getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+12}})()`)
  await ctx.page.mouse.move(box.x, box.y); await ctx.frames()
  const p = await ctx.ev<{ x: number; y: number } | null>(`(()=>{const b=[...${LIVE}[${i}].querySelectorAll('.md-float-tools button')].find(b=>b.getAttribute('aria-label')===${JSON.stringify(label)});if(!b)return null;const r=b.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`)
  assert.ok(p, `tool ${label} of editor ${i}`)
  await ctx.page.mouse.click(p!.x, p!.y); await ctx.frames()
}
/** Focus editor i and put the cursor at the end of its document (scrolled into view first). */
const focusEnd = async (ctx: Ctx, i: number) => {
  const v = await viewIndex(ctx, i)
  await ctx.ev(`${LIVE}[${i}].scrollIntoView({block:'end'})`); await ctx.frames()
  const len = await ctx.ev<number>(`f.view(${v}).state.doc.length`)
  await clickAt(ctx.page, len, v, "right")
  return v
}
const within = (box: { top: number; bottom: number; left: number; right: number }, col: { top: number; bottom: number; left: number; right: number }) =>
  box.top >= col.top - 1 && box.bottom <= col.bottom + 1 && box.left >= col.left - 1 && box.right <= col.right + 1
const elementBox = (ctx: Ctx, selector: string) => ctx.ev<{ top: number; bottom: number; left: number; right: number } | null>(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)return null;const r=e.getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right}})()`)
const visible = (ctx: Ctx, selector: string) => ctx.ev<boolean>(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)return false;const s=getComputedStyle(e);if(s.display==='none'||s.visibility==='hidden')return false;const r=e.getBoundingClientRect();return r.width>0&&r.height>0})()`)
/** Scroll the panel column so that the middle of editor i is in view. */
const scrollColumnToMiddle = (ctx: Ctx, i: number) => ctx.ev<boolean>(`(()=>{for(let e=${LIVE}[${i}].parentElement;e;e=e.parentElement){const y=getComputedStyle(e).overflowY;if(y==='auto'||y==='scroll'){const r=${LIVE}[${i}].getBoundingClientRect(),c=e.getBoundingClientRect();e.scrollTop+=(r.top-c.top)+r.height/2-c.height/2;return true}}return false})()`)
const scrollColumnToTop = (ctx: Ctx, i: number) => ctx.ev<boolean>(`(()=>{for(let e=${LIVE}[${i}].parentElement;e;e=e.parentElement){const y=getComputedStyle(e).overflowY;if(y==='auto'||y==='scroll'){e.scrollTop=0;return true}}return false})()`)
/** A source range of the content editor that is fully visible in the panel column (room for the card below it). */
const pickVisible = (ctx: Ctx, margin = 150) => ctx.ev<{ a: number; b: number } | null>(`(()=>{const v=f.lv();let c=null;for(let e=v.dom.parentElement;e;e=e.parentElement){const y=getComputedStyle(e).overflowY;if(y==='auto'||y==='scroll'){c=e;break}}
 const box=c.getBoundingClientRect(),d=v.state.doc;let best=null;
 for(let n=1;n<=d.lines;n++){const l=d.line(n);if(l.length<12)continue;const a=v.coordsAtPos(l.from+1,1),b=v.coordsAtPos(l.to-1,-1);if(!a||!b)continue;
  if(a.top>box.top+24&&b.bottom<box.bottom-${margin})best={a:l.from+1,b:l.to-1}}
 return best})()`)
/** Real mouse drag over a source range of the visible live view. */
const dragRange = async (ctx: Ctx, a: number, b: number) => {
  const p = await ctx.ev<{ ax: number; ay: number; bx: number; by: number }>(`(()=>{const v=f.lv(),a=v.coordsAtPos(${a},1),b=v.coordsAtPos(${b},-1);return {ax:a.left+1,ay:(a.top+a.bottom)/2,bx:b.right-1,by:(b.top+b.bottom)/2}})()`)
  await ctx.page.mouse.move(p.ax, p.ay); await ctx.page.mouse.down(); await ctx.page.mouse.move(p.bx, p.by, { steps: 6 }); await ctx.page.mouse.up(); await ctx.frames()
}

test("FG-01: 预览 · 短内容保持最小高度，框内空白区可点击聚焦，浮动工具条仍在", () => scenario(built, { mount: "window.f.mount('伏笔内容一句。','伏笔备注一句。')" }, async ctx => {
  await ctx.page.waitForFunction(`${LIVE}.length===2`)
  for (const i of [0, 1]) {
    await checkLayout(ctx, i, false)
    assert.equal(await ctx.ev(`${LIVE}[${i}].querySelector('.md-live-grid').dataset.view`), "preview")
  }
  // The blank area under the text still focuses the editor.
  const pt = await ctx.ev<{ x: number; y: number }>(`(()=>{const r=${LIVE}[0].getBoundingClientRect(),c=${LIVE}[0].querySelector('.cm-content').getBoundingClientRect();return {x:r.left+r.width/2,y:Math.min(r.bottom-10,c.bottom+40)}})()`)
  await ctx.page.mouse.click(pt.x, pt.y); await ctx.frames()
  assert.equal(await ctx.ev(`document.activeElement===${LIVE}[0].querySelector('.cm-content')`), true, "clicking the blank area focuses the content editor")
  // The floating tools stay (hidden until the pointer is over the editor).
  await ctx.page.mouse.move(pt.x, pt.y)
  await ctx.page.waitForFunction(`getComputedStyle(${LIVE}[0].querySelector('.md-float-tools')).opacity==='1'`)
  const tools = await ctx.ev<{ display: string; labels: string[] }>(`(()=>{const t=${LIVE}[0].querySelector('.md-float-tools');return {display:getComputedStyle(t).display,labels:[...t.querySelectorAll('.md-mode')].map(b=>b.getAttribute('aria-label'))}})()`)
  assert.notEqual(tools.display, "none"); assert.deepEqual(tools.labels, ["代码", "分屏", "预览"])
}))

for (const i of [0, 1]) test(`FG-02${i}: 预览 · ${NAMES[i]}滚动可见末段，撤销保留原文`, () => scenario(built, { mount: "window.f.mount('伏笔内容一句。','伏笔备注一句。')" }, async ctx => {
  await ctx.page.waitForFunction(`${LIVE}.length===2`)
  const v = await focusEnd(ctx, i)
  const original = await ctx.ev<string>(`f.view(${v}).state.sliceDoc()`)
  const extra = "\n\n" + await ctx.ev<string>("f.LONG")
  await ctx.insert(extra)
  await checkLayout(ctx, i, true)
  assert.equal(await ctx.ev(`f.view(${v}).state.sliceDoc()`), original + extra)
  await ctx.ev(`(()=>{const view=f.view(${v});view.dispatch({effects:f.EditorView.scrollIntoView(view.state.doc.length,{y:"center"})});return true})()`)
  const last = ctx.page.locator(".cm-content").nth(i).getByText("第40段")
  await last.scrollIntoViewIfNeeded()
  const box = await last.boundingBox()
  const col = await column(ctx, i)
  assert.ok(box && box.y >= col.top - 1 && box.y + box.height <= col.bottom + 1, "last paragraph in view")
  assert.equal(await ctx.ev(`f.undo(f.view(${v}))`), true)
  await ctx.frames()
  assert.equal(await ctx.ev(`f.view(${v}).state.sliceDoc()`), original)
  await checkLayout(ctx, i, false)
}))

test("FG-03: 预览 · 删减内容后回到通用最小高度", () => scenario(built, { mount: "window.f.mount(f.LONG,'伏笔备注一句。')" }, async ctx => {
  await ctx.page.waitForFunction(`${LIVE}.length===2`)
  await checkLayout(ctx, 0, true)
  await clickAt(ctx.page, 2)
  await ctx.key("a", ["Meta"]); await ctx.key("Backspace")
  await until(ctx, "f.lv().state.doc.length === 0", "content cleared")
  await checkLayout(ctx, 0, false)
  await ctx.insert("一行")
  assert.equal(await ctx.ev("f.lv().state.sliceDoc()"), "一行")
  await checkLayout(ctx, 0, false)
}))

test("FG-04: 代码 · Monaco 内部滚动，编辑后切回预览保留完整原文和新增内容", () => scenario(built, { mount: "window.f.mount(f.LONG,'伏笔备注一句。')" }, async ctx => {
  await ctx.page.waitForFunction(`${LIVE}.length===2`)
  await clickTool(ctx, 0, "代码")
  await until(ctx, "f.monaco()?.getValue() === f.LONG", "Monaco has the full source")
  const extra = "\n" + Array.from({length:30}, () => "新增一行文字。").join("\n")
  await ctx.ev(`(window.monacoType(f.LONG.length, ${JSON.stringify(extra)}),true)`)
  await until(ctx, "f.monaco().getScrollHeight() > f.monaco().getLayoutInfo().height", "Monaco can scroll")
  assert.equal(await rootHeight(ctx, 0), MIN)
  await clickTool(ctx, 0, "预览")
  await checkLayout(ctx, 0, true)
  assert.equal(await ctx.ev("f.lv().state.sliceDoc()"), await ctx.ev<string>("f.LONG") + extra)
}))

test("FG-04b: 代码 · 短内容时 Monaco 填满最小高度，空白区可聚焦", () => scenario(built, { mount: "window.f.mount('伏笔内容一句。','伏笔备注一句。')" }, async ctx => {
  await ctx.page.waitForFunction(`${LIVE}.length===2`)
  await clickTool(ctx, 0, "代码")
  await ctx.page.waitForFunction(`!!${LIVE}[0].querySelector('.monaco-editor')`)
  const f = await ctx.ev<{ content: number; container: number; cell: number }>(`(()=>{const e=f.monaco(),c=${LIVE}[0].querySelector('.md-live-code > div');return {content:e.getContentHeight(),container:c.getBoundingClientRect().height,cell:${LIVE}[0].querySelector('.md-live-code').getBoundingClientRect().height}})()`)
  assert.ok(f.content - 1 <= f.container && f.container <= f.cell + 1, `container ${f.container} between content ${f.content} and cell ${f.cell}`)
  assert.ok(Math.abs(f.container - f.cell) <= 1, `the container fills the cell (${f.container} vs ${f.cell})`)
  assert.ok(Math.abs(f.cell - (MIN - 2)) <= 2, `the cell keeps the minimum height (${f.cell})`)
  const pt = await ctx.ev<{ x: number; y: number }>(`(()=>{const r=${LIVE}[0].getBoundingClientRect(),t=${LIVE}[0].querySelector('.monaco-editor .view-lines').getBoundingClientRect();return {x:r.left+r.width/2,y:Math.min(r.bottom-10,t.bottom+40)}})()`)
  await ctx.page.mouse.click(pt.x, pt.y); await ctx.frames()
  assert.equal(await ctx.ev(`f.monaco().hasTextFocus()`), true, "clicking the blank area focuses Monaco")
}))

test("FG-05: 分屏 · 两栏等高，长文可滚动，内容保持一致", () => scenario(built, { mount: "window.f.mount(f.LONG,'伏笔备注一句。')" }, async ctx => {
  await ctx.page.waitForFunction(`${LIVE}.length===2`)
  await clickTool(ctx, 0, "分屏")
  await until(ctx, "f.monaco()?.getValue() === f.LONG", "Monaco has the full source")
  await checkLayout(ctx, 0, true)
  assert.equal(await ctx.ev("f.monaco().getValue()===f.LONG && f.lv().state.sliceDoc()===f.LONG"), true)
  const panes = await ctx.page.locator(".md-live-grid[data-view=split] .md-live-cell").evaluateAll(cells => cells.map(e => e.clientHeight))
  assert.equal(panes.length, 2)
  assert.equal(panes[0], panes[1])
  assert.ok(panes[0] >= MIN - 2)
}))

test("FG-06: 选区 AI · 卡片在选区下方且在 App 视口内，选区滚出后隐藏；请求框仍在详情列内", () => scenario(built, { mount: "window.f.mount(f.LONG,'伏笔备注一句。')" }, async ctx => {
  await ctx.page.waitForFunction(`${LIVE}.length===2`)
  await checkLayout(ctx, 0, true)
  await scrollColumnToMiddle(ctx, 0); await ctx.frames()
  const range = await pickVisible(ctx)
  assert.ok(range, "a visible paragraph")
  await dragRange(ctx, range!.a, range!.b)
  await until(ctx, "!!f.card()", "selection card")
  // The card pops in 3 px higher (selection-ai-pop): wait until it has settled under the selection.
  await until(ctx, `(()=>{const c=document.querySelector('.selection-ai-card'),v=f.lv(),b=v.coordsAtPos(v.state.selection.main.to,-1);return !!c&&!!b&&Math.abs(c.getBoundingClientRect().top-b.bottom-8)<=1})()`, "card settled 8 px below the selection")
  const c1 = (await card(ctx))!
  // docs/698: the card is no longer kept inside the column — it stays 8 px under the selection and only the app
  // viewport bounds it. (pickVisible's 150 px margin keeps it inside the column here as well: non-regression only.)
  const sel = await ctx.ev<{ top: number; bottom: number }>(`(()=>{const v=f.lv(),s=v.state.selection.main,a=v.coordsAtPos(s.from,1),b=v.coordsAtPos(s.to,-1);return {top:a.top,bottom:b.bottom}})()`)
  assert.ok(Math.abs(c1.box.top - sel.bottom - 8) <= 1, `card 8 px below the selection (${c1.box.top} / ${sel.bottom})`)
  assert.ok(c1.box.top >= sel.bottom - 0.5, "the card does not cover the selection")
  assert.ok(c1.box.top >= 0 && c1.box.bottom <= (await ctx.ev<number>("innerHeight")), "card inside the app viewport")
  await scrollColumnToTop(ctx, 0); await ctx.frames(); await ctx.frames()
  assert.equal(await visible(ctx, ".selection-ai-card"), false, "card hidden while the selection is out of view")
  await scrollColumnToMiddle(ctx, 0); await ctx.frames(); await ctx.frames()
  assert.equal(await visible(ctx, ".selection-ai-card"), true, "card back in view")
  await expect(ctx.page.locator(".selection-ai-card")).toBeInViewport()
  await clickCard(ctx, "输入修改要求")
  await until(ctx, "!!document.querySelector('.selection-ai-request')", "request box")
  await ctx.page.waitForTimeout(200); await ctx.frames()
  const box = await elementBox(ctx, ".selection-ai-request")
  assert.ok(box && within(box, await column(ctx, 0)), `request box inside the column (${JSON.stringify(box)})`)
}))

test("FG-07: AI 处理面板 · 长文自动显示处理面板，可停止与放弃，内容保持不变", () => scenario(built, { mount: "window.f.mount(f.LONG,'伏笔备注一句。')" }, async ctx => {
  await ctx.page.waitForFunction(`${LIVE}.length===2`)
  const range = await pickVisible(ctx)
  assert.ok(range, "a visible paragraph")
  await dragRange(ctx, range.a, range.b)
  await until(ctx, "!!f.card()", "selection card")
  const before = await rootHeight(ctx, 0)
  await clickCard(ctx, "润色")
  await until(ctx, "f.streams.length>0&&!!document.querySelector('.selection-ai-panel')", "request + panel")
  await checkLayout(ctx, 0, true)
  await expect(ctx.page.locator(".md-live-outside .selection-ai-panel")).toBeInViewport({ ratio: .99 })
  assert.ok(Math.abs(await rootHeight(ctx, 0) - before) <= 1, "the processing panel does not shrink the editor")
  assert.ok((await panel(ctx))!.buttons.length > 0)
  // While running the only action is 停止; 放弃 appears once it has stopped.
  await clickPanel(ctx, "停止")
  await until(ctx, "[...document.querySelectorAll('.selection-ai-panel button')].some(b=>(b.getAttribute('aria-label')||b.textContent).trim()==='放弃')", "discard button")
  await clickPanel(ctx, "放弃")
  await until(ctx, "!document.querySelector('.selection-ai-panel')", "panel closed")
  await checkLayout(ctx, 0, true)
  // Scrolling to the panel refines CodeMirror's off-screen line heights. Closing releases the temporary height.
  await until(ctx, `!${LIVE}[0].parentElement.style.getPropertyValue('--md-live-h')`, "editor height released")
  const content = await ctx.ev<number>(`${LIVE}[0].querySelector('.cm-content').getBoundingClientRect().height`)
  assert.ok(Math.abs(await rootHeight(ctx, 0) - 2 - content) <= 2)
  assert.equal(await ctx.ev("f.lv().state.sliceDoc() === f.LONG"), true)
}))

test("FG-08: 保存请求体不变（回归 WB-270c）", () => scenario(built, { mount: "window.f.mount('伏笔内容一句。','伏笔备注一句。')" }, async ctx => {
  await ctx.page.waitForFunction(`${LIVE}.length===2`)
  await focusEnd(ctx, 0); await ctx.insert("甲")
  await focusEnd(ctx, 1); await ctx.insert("乙")
  await ctx.page.getByRole("button", { name: "保存", exact: true }).click()
  await until(ctx, "f.saves.length+f.staged().length>0", "foreshadow save")
  const saves = await ctx.ev<{ method: string; path: string; body: Record<string, unknown> }[]>(`[...f.saves,...f.staged().map(r=>({method:r.method,path:r.url,body:r.body}))]`)
  const [s] = saves
  assert.equal(s.method, "PATCH"); assert.equal(s.path, "/api/novels/n1/foreshadows/f1")
  assert.deepEqual(s.body, { content: "伏笔内容一句。甲", note: "伏笔备注一句。乙" })
}))
