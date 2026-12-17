import test from "node:test"
import assert from "node:assert/strict"
import { bundle, clickAt, scenario, useBrowser, type Ctx } from "../helpers/markdown-live-fixture"
import { AI_PAGE, card, clickCard, clickPanel, panel, until } from "../helpers/markdown-live-ai"

// docs/648: the foreshadow panel's two Markdown editors grow with their content (MarkdownEditor live.grow).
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
 if(path==='/api/novels/n1/outline')return Response.json({volumes:[]});
 if(path==='/api/novels/n1')return Response.json({novel:{id:'n1',title:'测试作品',volumes:[],characters:[],settings:[],theme:null},jobs:[]});
});
f.mount=(content,note,height=700)=>{f.db.foreshadows[0].content=content;f.db.foreshadows[0].note=note;
 f.render(<div style={{height:'100%',display:'flex',flexDirection:'column',minHeight:0}}><ForeshadowPanel novelId='n1'/></div>,{width:1100,height})};
`)
useBrowser()

const LIVE = `[...document.querySelectorAll('.desktop-markdown-editor[data-live-editor]')].filter(r=>r.getClientRects().length>0)`
/** Minimum heights of the two editors (px): 内容 256, 备注 160. */
const MIN = [256, 160]
const NAMES = ["内容", "备注"]
const rootHeight = (ctx: Ctx, i: number) => ctx.ev<number>(`${LIVE}[${i}].getBoundingClientRect().height`)
const viewIndex = (ctx: Ctx, i: number) => ctx.ev<number>(`[...document.querySelectorAll('.cm-editor')].indexOf(${LIVE}[${i}].querySelector('.cm-editor'))`)
/** The panel column that scrolls: the first overflow-y auto/scroll ancestor of editor i. */
const column = (ctx: Ctx, i = 0) => ctx.ev<{ top: number; bottom: number; left: number; right: number; scrollHeight: number; clientHeight: number; scrollTop: number }>(`(()=>{for(let e=${LIVE}[${i}].parentElement;e;e=e.parentElement){const y=getComputedStyle(e).overflowY;if(y==='auto'||y==='scroll'){const r=e.getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,scrollHeight:e.scrollHeight,clientHeight:e.clientHeight,scrollTop:e.scrollTop}}}return null})()`)
const scroller = (ctx: Ctx, i: number) => ctx.ev<{ scroll: number; client: number; overflowY: string }>(`(()=>{const s=${LIVE}[${i}].querySelector('.cm-scroller');return {scroll:s.scrollHeight,client:s.clientHeight,overflowY:getComputedStyle(s).overflowY}})()`)
const shell = (ctx: Ctx, i: number) => ctx.ev<{ grow: boolean; min: string; outside: string | null; fit: string | null; h: string; sbw: string }>(`(()=>{const s=${LIVE}[${i}].closest('.md-live-shell');return {grow:s.classList.contains('md-live-auto'),min:s.style.getPropertyValue('--md-live-min'),outside:s.getAttribute('data-outside'),fit:s.getAttribute('data-fit'),h:s.style.getPropertyValue('--md-live-h'),sbw:s.querySelector('.desktop-markdown-editor').style.getPropertyValue('--md-sbw')}})()`)
const noInnerScroll = async (ctx: Ctx, i: number) => {
  const s = await scroller(ctx, i)
  assert.ok(s.scroll <= s.client + 1, `editor ${i}: no inner scrollbar (${s.scroll} > ${s.client})`)
  assert.equal(s.overflowY, "visible", `editor ${i}: the scroller does not clip`)
}
const noPinning = async (ctx: Ctx, i: number) => {
  const s = await shell(ctx, i)
  assert.equal(s.grow, true, "shell is in grow mode")
  assert.equal(s.outside, null); assert.equal(s.fit, null); assert.equal(s.h, "", "no data-outside / data-fit / --md-live-h pinning")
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
    await noPinning(ctx, i)
    assert.equal((await shell(ctx, i)).min, `${MIN[i]}px`, `editor ${i}: --md-live-min`)
    const h = await rootHeight(ctx, i)
    assert.ok(Math.abs(h - MIN[i]) <= 1, `editor ${i}: minimum height (${h})`)
    await noInnerScroll(ctx, i)
    assert.equal((await shell(ctx, i)).sbw, "0px", "no scrollbar width to keep clear of")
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

for (const i of [0, 1]) test(`FG-02${i}: 预览 · ${NAMES[i]} 随内容撑开，全文可见`, () => scenario(built, { mount: "window.f.mount('伏笔内容一句。','伏笔备注一句。')" }, async ctx => {
  await ctx.page.waitForFunction(`${LIVE}.length===2`)
  const before = await rootHeight(ctx, i)
  await focusEnd(ctx, i)
  await ctx.insert("\n\n" + await ctx.ev<string>("f.LONG"))
  await until(ctx, `${LIVE}[${i}].getBoundingClientRect().height > ${MIN[i] + 200}`, `editor ${i} grows`)
  const after = await rootHeight(ctx, i)
  assert.ok(after > before + 200, `editor ${i}: grew from ${before} to ${after}`)
  const content = await ctx.ev<number>(`${LIVE}[${i}].querySelector('.cm-content').getBoundingClientRect().height`)
  assert.ok(Math.abs(after - 2 - content) <= 2, `editor ${i}: the box hugs the content (${after} vs ${content})`)
  await noInnerScroll(ctx, i)
  // CodeMirror draws the part of the document near the window; scrolling the column to its end draws the last paragraph.
  await ctx.ev(`(()=>{for(let e=${LIVE}[${i}].parentElement;e;e=e.parentElement){const y=getComputedStyle(e).overflowY;if(y==='auto'||y==='scroll'){e.scrollTop=e.scrollHeight;return true}}return false})()`)
  await ctx.frames(); await ctx.frames()
  const drawn = await ctx.ev<string>(`${LIVE}[${i}].querySelector('.cm-content').textContent`)
  assert.ok(drawn.includes("第40段"), "the last paragraph is drawn at the end of the box")
  const col = await column(ctx, i)
  assert.ok(col.scrollHeight > col.clientHeight, "the panel column scrolls instead of the editor")
}))

test("FG-03: 预览 · 删减内容后回落到最小高度", () => scenario(built, { mount: "window.f.mount(f.LONG,'伏笔备注一句。')" }, async ctx => {
  await ctx.page.waitForFunction(`${LIVE}.length===2`)
  assert.ok((await rootHeight(ctx, 0)) > MIN[0] + 200, "starts tall")
  await focusEnd(ctx, 0)
  await ctx.key("a", ["Meta"]); await ctx.key("Backspace")
  await until(ctx, `Math.abs(${LIVE}[0].getBoundingClientRect().height-${MIN[0]})<=1`, "back to the minimum height")
  await noInnerScroll(ctx, 0)
  await ctx.insert("一行")
  await ctx.frames()
  assert.ok(Math.abs((await rootHeight(ctx, 0)) - MIN[0]) <= 1, "one line stays at the minimum")
}))

test("FG-04: 代码 · Monaco 高度等于内容高度，无内部纵向滚动条", () => scenario(built, { mount: "window.f.mount(f.LONG,'伏笔备注一句。')" }, async ctx => {
  await ctx.page.waitForFunction(`${LIVE}.length===2`)
  await clickTool(ctx, 0, "代码")
  await ctx.page.waitForFunction(`!!${LIVE}[0].querySelector('.monaco-editor')`)
  const facts = () => ctx.ev<{ content: number; scroll: number; layout: number; container: number; cell: number }>(`(()=>{const e=f.monaco(),c=${LIVE}[0].querySelector('.md-live-code > div');return {content:e.getContentHeight(),scroll:e.getScrollHeight(),layout:e.getLayoutInfo().height,container:c.getBoundingClientRect().height,cell:${LIVE}[0].querySelector('.md-live-code').getBoundingClientRect().height}})()`)
  await until(ctx, `f.monaco().getContentHeight() > ${MIN[0]} && Math.abs(${LIVE}[0].querySelector('.md-live-code > div').getBoundingClientRect().height - f.monaco().getContentHeight()) <= 1`, "Monaco sized to its content")
  await until(ctx, "f.monaco().getScrollHeight() <= f.monaco().getLayoutInfo().height + 1", "no inner vertical scrollbar")
  const f0 = await facts()
  assert.ok(Math.abs(f0.container - f0.content) <= 1, `container ${f0.container} vs content ${f0.content}`)
  assert.ok(f0.scroll <= f0.layout + 1, "no inner vertical scrollbar")
  const len = await ctx.ev<number>(`f.monaco().getModel().getValue().length`)
  await ctx.ev(`(window.monacoType(${len},'\\n'+Array.from({length:30},()=>'新增一行文字。').join('\\n')),true)`)
  await until(ctx, `f.monaco().getContentHeight() > ${f0.content + 100}`, "Monaco content grew")
  await ctx.page.waitForFunction(`Math.abs(${LIVE}[0].querySelector('.md-live-code > div').getBoundingClientRect().height - f.monaco().getContentHeight()) <= 1`)
  await until(ctx, "f.monaco().getScrollHeight() <= f.monaco().getLayoutInfo().height + 1", "no inner vertical scrollbar after typing")
  const f1 = await facts()
  assert.ok(Math.abs(f1.container - f1.content) <= 1); assert.ok(f1.scroll <= f1.layout + 1)
  await clickTool(ctx, 0, "预览")
  const v = await viewIndex(ctx, 0)
  await until(ctx, `f.view(${v}).state.sliceDoc().includes('新增一行文字。')`, "text kept after switching views")
}))

test("FG-04b: 代码 · 短内容时 Monaco 填满最小高度，空白区可聚焦", () => scenario(built, { mount: "window.f.mount('伏笔内容一句。','伏笔备注一句。')" }, async ctx => {
  await ctx.page.waitForFunction(`${LIVE}.length===2`)
  await clickTool(ctx, 0, "代码")
  await ctx.page.waitForFunction(`!!${LIVE}[0].querySelector('.monaco-editor')`)
  const f = await ctx.ev<{ content: number; container: number; cell: number }>(`(()=>{const e=f.monaco(),c=${LIVE}[0].querySelector('.md-live-code > div');return {content:e.getContentHeight(),container:c.getBoundingClientRect().height,cell:${LIVE}[0].querySelector('.md-live-code').getBoundingClientRect().height}})()`)
  assert.ok(f.content - 1 <= f.container && f.container <= f.cell + 1, `container ${f.container} between content ${f.content} and cell ${f.cell}`)
  assert.ok(Math.abs(f.container - f.cell) <= 1, `the container fills the cell (${f.container} vs ${f.cell})`)
  assert.ok(Math.abs(f.cell - (MIN[0] - 2)) <= 2, `the cell keeps the minimum height (${f.cell})`)
  const pt = await ctx.ev<{ x: number; y: number }>(`(()=>{const r=${LIVE}[0].getBoundingClientRect(),t=${LIVE}[0].querySelector('.monaco-editor .view-lines').getBoundingClientRect();return {x:r.left+r.width/2,y:Math.min(r.bottom-10,t.bottom+40)}})()`)
  await ctx.page.mouse.click(pt.x, pt.y); await ctx.frames()
  assert.equal(await ctx.ev(`f.monaco().hasTextFocus()`), true, "clicking the blank area focuses Monaco")
}))

test("FG-05: 分屏 · 两栏都随内容撑开，无内部滚动条", () => scenario(built, { mount: "window.f.mount(f.LONG,'伏笔备注一句。')" }, async ctx => {
  await ctx.page.waitForFunction(`${LIVE}.length===2`)
  await clickTool(ctx, 0, "分屏")
  await ctx.page.waitForFunction(`!!${LIVE}[0].querySelector('.monaco-editor')`)
  const f = await ctx.ev<{ code: number; preview: number; monaco: number; live: number; root: number }>(`(()=>{const r=${LIVE}[0],code=r.querySelector('.md-live-code').getBoundingClientRect().height,preview=r.querySelector('.md-live-preview').getBoundingClientRect().height;return {code,preview,monaco:f.monaco().getContentHeight(),live:r.querySelector('.cm-content').getBoundingClientRect().height,root:r.getBoundingClientRect().height}})()`)
  assert.ok(Math.abs(f.code - f.preview) <= 1, `both panes share the row height (${f.code} / ${f.preview})`)
  assert.ok(Math.abs(f.root - 2 - Math.max(f.monaco, f.live)) <= 3, `root ${f.root} vs max pane ${Math.max(f.monaco, f.live)}`)
  assert.equal(await ctx.ev(`f.monaco().getScrollHeight() <= f.monaco().getLayoutInfo().height + 1`), true, "Monaco has no inner vertical scrollbar")
  await noInnerScroll(ctx, 0)
}))

test("FG-06: 选区 AI · 工具条与请求框落在详情列可视区内，选区滚出后隐藏", () => scenario(built, { mount: "window.f.mount(f.LONG,'伏笔备注一句。')" }, async ctx => {
  await ctx.page.waitForFunction(`${LIVE}.length===2`)
  const col0 = await column(ctx, 0)
  assert.ok((await rootHeight(ctx, 0)) > col0.clientHeight, "the editor is taller than the column")
  await scrollColumnToMiddle(ctx, 0); await ctx.frames()
  const range = await pickVisible(ctx)
  assert.ok(range, "a visible paragraph")
  await dragRange(ctx, range!.a, range!.b)
  await until(ctx, "!!f.card()", "selection card")
  const c1 = (await card(ctx))!
  assert.ok(within(c1.box, await column(ctx, 0)), `card inside the column (${JSON.stringify(c1.box)})`)
  await scrollColumnToTop(ctx, 0); await ctx.frames(); await ctx.frames()
  assert.equal(await visible(ctx, ".selection-ai-card"), false, "card hidden while the selection is out of view")
  await scrollColumnToMiddle(ctx, 0); await ctx.frames(); await ctx.frames()
  assert.equal(await visible(ctx, ".selection-ai-card"), true, "card back in view")
  await clickCard(ctx, "输入修改要求")
  await until(ctx, "!!document.querySelector('.selection-ai-request')", "request box")
  await ctx.page.waitForTimeout(200); await ctx.frames()
  const box = await elementBox(ctx, ".selection-ai-request")
  assert.ok(box && within(box, await column(ctx, 0)), `request box inside the column (${JSON.stringify(box)})`)
}))

test("FG-07: AI 处理面板 · 位于 outside slot，打开期间编辑器高度不变", () => scenario(built, { mount: "window.f.mount(f.LONG,'伏笔备注一句。')" }, async ctx => {
  await ctx.page.waitForFunction(`${LIVE}.length===2`)
  const range = await pickVisible(ctx, 150)
  assert.ok(range, "a visible paragraph")
  await dragRange(ctx, range!.a, range!.b)
  await until(ctx, "!!f.card()", "selection card")
  await clickCard(ctx, "润色")
  await until(ctx, "f.streams.length>0&&!!document.querySelector('.selection-ai-panel')", "request + panel")
  const hugsContent = async () => Math.abs((await rootHeight(ctx, 0)) - 2 - (await ctx.ev<number>(`${LIVE}[0].querySelector('.cm-content').getBoundingClientRect().height`))) <= 2
  await noPinning(ctx, 0)
  assert.equal(await ctx.ev(`!!document.querySelector('.selection-ai-panel').closest('.md-live-outside')`), true, "panel in the outside slot")
  // The panel takes no room from the editor: the box still follows its content height while it is open.
  assert.ok(await hugsContent(), "the box still hugs its content while the panel is open")
  await ctx.page.waitForFunction(`(()=>{const p=document.querySelector('.selection-ai-panel');if(!p)return false;let c=null;for(let e=p.parentElement;e;e=e.parentElement){const y=getComputedStyle(e).overflowY;if(y==='auto'||y==='scroll'){c=e;break}}if(!c)return false;
    const b=p.getBoundingClientRect(),r=c.getBoundingClientRect();return b.top>=r.top-1&&b.bottom<=r.bottom+1})()`, undefined, { timeout: 8000 })
  assert.ok((await panel(ctx))!.buttons.length > 0)
  // While running the only action is 停止; 放弃 appears once it has stopped.
  await clickPanel(ctx, "停止")
  await until(ctx, "[...document.querySelectorAll('.selection-ai-panel button')].some(b=>(b.getAttribute('aria-label')||b.textContent).trim()==='放弃')", "discard button")
  await clickPanel(ctx, "放弃")
  await until(ctx, "!document.querySelector('.selection-ai-panel')", "panel closed")
  await noPinning(ctx, 0)
  assert.ok(await hugsContent(), "the box still hugs its content after the panel closes")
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
