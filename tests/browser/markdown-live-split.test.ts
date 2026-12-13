import test from "node:test"
import assert from "node:assert/strict"
import { bundle, HARNESS, scenario, useBrowser, type Ctx } from "../helpers/markdown-live-fixture"
import { AI_PAGE, card, clickCard, clickPanel, until } from "../helpers/markdown-live-ai"

// docs/630 test cases §3.10 (WB-180–WB-189, phase 5): split view, left Monaco source, right the same CodeMirror live
// view read-only, scrolled together by source position (WYS-18, design v15). Real MarkdownEditor (live) + Monaco in
// Chromium; local API and Electron bridge stubbed. Browser-simulation evidence only.
const built = bundle("markdown-live-split", HARNESS + AI_PAGE + String.raw`
/* Both panes' top edges: Monaco's top line (binary search over getTopForLineNumber) and the live line block at the
   top, with the relative position k of each side inside the live block's source-line range. */
f.split=()=>{
 const e=f.monaco(),v=f.view(),m=e.getModel(),n=m.getLineCount(),s=v.scrollDOM,doc=v.state.doc;
 const mTop=e.getScrollTop(),mMax=e.getScrollHeight()-e.getLayoutInfo().height;
 const top=l=>e.getTopForLineNumber(l),bottom=l=>l<n?top(l+1):e.getBottomForLineNumber(l);
 let lo=1,hi=n;while(lo<hi){const mid=(lo+hi+1)>>1;if(top(mid)<=mTop+0.5)lo=mid;else hi=mid-1}
 const docTop=v.documentTop-s.getBoundingClientRect().top+s.scrollTop,h=s.scrollTop-docTop;
 const b=v.lineBlockAtHeight(Math.max(0,h)),lf=doc.lineAt(b.from).number,lt=doc.lineAt(b.to).number;
 return {mTop,mMax,lTop:s.scrollTop,lMax:s.scrollHeight-s.clientHeight,mLine:lo,lf,lt,lines:[n,doc.lines],
  kL:b.height?(h-b.top)/b.height:0,kM:(mTop-top(lf))/(bottom(lt)-top(lf)),gapTop:Math.abs(mTop-top(lf)),gapBottom:Math.abs(mTop-bottom(lt))};
};
/* Scroll the live pane so its top edge is at fraction k of the line block holding source line n. */
f.liveTo=(n,k=0.4)=>{const v=f.view(),s=v.scrollDOM,a=v.lineBlockAt(v.state.doc.line(n).from),docTop=v.documentTop-s.getBoundingClientRect().top+s.scrollTop;s.scrollTop=Math.round(docTop+a.top+k*a.height)};
f.liveSpanTo=(n1,n2,k=0.5)=>{const v=f.view(),s=v.scrollDOM,d=v.state.doc,a=v.lineBlockAt(d.line(n1).from),b=v.lineBlockAt(d.line(n2).from),docTop=v.documentTop-s.getBoundingClientRect().top+s.scrollTop;s.scrollTop=Math.round(docTop+a.top+k*(b.bottom-a.top))};
`)
useBrowser()

const para = (n: number, len = 50) => `第${n}段` + "文字".repeat(len) + "。"
const SMALL = "| 名称 | 说明 |\n| --- | --- |\n| 甲 | 一 |\n| 乙 | 二 |"
const LONG_TABLE = ["| 一 | 二 | 三 | 四 |", "| --- | --- | --- | --- |", ...Array.from({ length: 12 }, (_, i) => `| 行${i + 1} | 甲 | 乙 | 丙 |`)].join("\n")
const DIAGRAM = "```mermaid\nflowchart TD\n  A[开始] --> B[过程]\n  B --> C[结束]\n```"
/** Long document with two tables and one diagram (test cases §3.10). */
const DOC = ["# 分屏测试", ...[1, 2, 3, 4].map(n => para(n)), SMALL, ...[5, 6, 7].map(n => para(n, 20)), LONG_TABLE, ...[8, 9].map(n => para(n)), DIAGRAM,
  ...Array.from({ length: 14 }, (_, i) => para(10 + i, i % 2 ? 15 : 60))].join("\n\n")
const lineOf = (doc: string, needle: string) => doc.slice(0, doc.indexOf(needle)).split(/\r\n|\n/).length
const blockLines = (doc: string, block: string) => { const a = lineOf(doc, block); return [a, a + block.split("\n").length - 1] as const }

const harness = (p: Record<string, unknown>) => `window.f.harness(${JSON.stringify({ width: 1100, height: 600, defaultMode: "split", ...p })})`
const READY = "!!document.querySelector('.monaco-editor .view-lines')&&!!window.f.monaco()"
type Split = { mTop: number; mMax: number; lTop: number; lMax: number; mLine: number; lf: number; lt: number; lines: [number, number]; kL: number; kM: number; gapTop: number; gapBottom: number }
const split = (ctx: Ctx) => ctx.ev<Split>("f.split()")
const settle = async (ctx: Ctx, ms = 160) => { await ctx.page.waitForTimeout(ms); await ctx.frames() }
/**
 * The top edges are in the same source block at the same relative position (k within 0.05; a block boundary within
 * 2 px). Near the end the follower may be unable to bring the block to its top edge (its last screen): it is then
 * pinned at its maximum, behind the leader's block — the only accepted exception. Returns false for that case.
 */
function aligned(s: Split, what: string, follower: "monaco" | "live" = "live") {
  const pinned = follower === "monaco" ? s.mTop >= s.mMax - 1 && s.mLine <= s.lt : s.lTop >= s.lMax - 1 && s.lf <= s.mLine
  const inside = s.mLine >= s.lf && s.mLine <= s.lt
  const behind = follower === "monaco" ? s.kM <= s.kL : s.kL <= s.kM
  if (pinned && (!inside || behind)) return false
  assert.ok(inside || s.gapTop <= 2 || s.gapBottom <= 2, `${what}: Monaco top line ${s.mLine} in live block ${s.lf}–${s.lt} (${JSON.stringify(s)})`)
  if (inside) assert.ok(Math.abs(s.kL - s.kM) <= 0.05, `${what}: k ${s.kL.toFixed(3)} vs ${s.kM.toFixed(3)} (${JSON.stringify(s)})`)
  return true
}
const monacoPoint = async (ctx: Ctx) => { const r = await ctx.ev<{ x: number; y: number }>("(()=>{const r=document.querySelector('.monaco-editor').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()"); return r }
const livePoint = async (ctx: Ctx) => ctx.ev<{ x: number; y: number }>("(()=>{const r=f.view().scrollDOM.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()")

test("WB-180: 进入分屏：左 Monaco 源码、右只读实时预览，右侧是同一个 CodeMirror 实例", () => scenario(built, { mount: harness({ value: DOC, defaultMode: "preview" }) }, async ctx => {
  await ctx.ev("(window.__cm=document.querySelector('.cm-editor'),window.__content=document.querySelector('.cm-content'),true)")
  await ctx.page.locator(".desktop-markdown-editor").getByRole("button", { name: "分屏", exact: true }).click()
  await ctx.page.waitForFunction(READY)
  assert.equal(await ctx.ev("document.querySelector('.cm-editor')===window.__cm&&document.querySelector('.cm-content')===window.__content"), true, "same CodeMirror DOM nodes")
  assert.equal(await ctx.ev("document.querySelectorAll('.cm-editor').length"), 1)
  assert.equal(await ctx.ev("f.view().state.readOnly&&document.querySelector('.cm-content').getAttribute('contenteditable')==='false'"), true, "right side read-only")
  const sides = await ctx.ev<{ monaco: number; live: number }>("(()=>({monaco:document.querySelector('.monaco-editor').getBoundingClientRect().left,live:f.view().dom.getBoundingClientRect().left}))()")
  assert.ok(sides.monaco < sides.live, "Monaco on the left")
  assert.equal(await ctx.ev("f.monaco().getModel().getValue()"), DOC)
}))

test("WB-181/WB-182: 左侧滚轮逐步下滚，两侧顶边同一源码块；滚到底时右侧也到底", () => scenario(built, { mount: harness({ value: DOC }), ready: READY }, async ctx => {
  const p = await monacoPoint(ctx)
  await ctx.page.mouse.move(p.x, p.y)
  const seen = new Set<number>()
  for (let i = 0; i < 12; i++) {
    await ctx.page.mouse.wheel(0, 170); await settle(ctx)
    const s = await split(ctx)
    if (s.mTop >= s.mMax - 1) break
    if (aligned(s, `left wheel step ${i + 1}`)) seen.add(s.lf)
  }
  assert.ok(seen.size >= 5, "several blocks passed")
  for (let i = 0; i < 40; i++) { await ctx.page.mouse.wheel(0, 1200); await ctx.page.waitForTimeout(30) }
  await settle(ctx, 250)
  const end = await split(ctx)
  assert.ok(end.mTop >= end.mMax - 1, "left at the bottom")
  assert.ok(Math.abs(end.lTop - end.lMax) <= 2, `right at the bottom too (${end.lTop} / ${end.lMax})`)
}))

test("WB-183/WB-186: 右侧逐步上滚时左侧跟随同一源码块；滚回顶部两侧都为 0", () => scenario(built, { mount: harness({ value: DOC }), ready: READY }, async ctx => {
  await ctx.ev("(f.view().scrollDOM.scrollTop=1e6,true)"); await settle(ctx, 300)
  const bottom = await split(ctx)
  assert.ok(Math.abs(bottom.mTop - bottom.mMax) <= 2, "left follows the right to the bottom")
  const p = await livePoint(ctx)
  await ctx.page.mouse.move(p.x, p.y)
  const seen = new Set<number>()
  for (let i = 0; i < 12; i++) {
    await ctx.page.mouse.wheel(0, -170); await settle(ctx)
    const s = await split(ctx)
    if (s.lTop <= 0) break
    if (aligned(s, `right wheel step ${i + 1}`, "monaco")) seen.add(s.lf)
  }
  assert.ok(seen.size >= 5, "several blocks passed")
  // WB-186: back to the top from the right, then from the left.
  await ctx.ev("(f.view().scrollDOM.scrollTop=0,true)"); await settle(ctx, 250)
  let s = await split(ctx)
  assert.ok(s.lTop <= 2 && s.mTop <= 2, `both at 0 (right led): ${s.lTop} / ${s.mTop}`)
  await ctx.ev("(f.monaco().setScrollTop(500),true)"); await settle(ctx, 250)
  assert.ok((await split(ctx)).lTop > 50, "right followed the left down")
  await ctx.ev("(f.monaco().setScrollTop(0),true)"); await settle(ctx, 250)
  s = await split(ctx)
  assert.ok(s.lTop <= 2 && s.mTop <= 2, `both at 0 (left led): ${s.lTop} / ${s.mTop}`)
}))

test("WB-184/WB-185: 右侧停在表格内、图表处时，左侧顶边行落在该表格/图表的源码行区间（另跑 CRLF 文档）", async () => {
  for (const eol of ["\n", "\r\n"]) {
    const doc = DOC.replace(/\n/g, eol)
    await scenario(built, { mount: harness({ value: doc }), ready: READY }, async ctx => {
      const counts = (await split(ctx)).lines
      assert.equal(counts[0], counts[1], `both sides count the same lines (${JSON.stringify(eol)})`)
      const [t1, t2] = blockLines(DOC, LONG_TABLE)
      for (const k of [0.2, 0.5, 0.8]) {
        await ctx.ev(`(f.liveTo(${t1},${k}),true)`); await settle(ctx, 250)
        const s = await split(ctx)
        assert.deepEqual([s.lf, s.lt], [t1, t2], "the live top is the table block")
        assert.ok(s.mLine >= t1 && s.mLine <= t2, `left top line ${s.mLine} within table lines ${t1}–${t2} (k ${k}, ${JSON.stringify(eol)})`)
        aligned(s, `table k ${k}`, "monaco")
      }
      // The diagram: wait for its rendering (phase 4) to settle, then stop the right pane inside it.
      const [d1, d2] = blockLines(DOC, DIAGRAM)
      await ctx.ev(`(f.liveSpanTo(${d1},${d2},0.5),true)`); await settle(ctx, 1200)
      await ctx.ev(`(f.liveSpanTo(${d1},${d2},0.5),true)`); await settle(ctx, 300)
      const s = await split(ctx)
      assert.ok(s.lf >= d1 && s.lt <= d2, `the live top block ${s.lf}–${s.lt} is inside the diagram source ${d1}–${d2}`)
      assert.ok(s.mLine >= d1 && s.mLine <= d2, `left top line ${s.mLine} within diagram lines ${d1}–${d2} (${JSON.stringify(eol)})`)
    })
  }
})

test("WB-187: 跟随不反向：跟随侧的滚动不触发主导侧再滚动", () => scenario(built, { mount: harness({ value: DOC }), ready: READY }, async ctx => {
  // Measure every line once (scroll through), so later scrolling meets no unmeasured heights.
  await ctx.ev("(f.view().scrollDOM.scrollTop=1e6,true)"); await settle(ctx, 300)
  await ctx.ev("(f.view().scrollDOM.scrollTop=0,true)"); await settle(ctx, 300)
  await ctx.ev(String.raw`(()=>{const e=f.monaco(),s=f.view().scrollDOM;f.sets={monaco:0,live:0};
    const set=e.setScrollTop.bind(e);e.setScrollTop=(...a)=>{f.sets.monaco++;return set(...a)};
    const d=Object.getOwnPropertyDescriptor(Element.prototype,'scrollTop');
    Object.defineProperty(s,'scrollTop',{configurable:true,get(){return d.get.call(this)},set(v){f.sets.live++;d.set.call(this,v)}});return true})()`)
  // Left leads: the live pane is set, Monaco never.
  const m = await monacoPoint(ctx)
  await ctx.page.mouse.move(m.x, m.y)
  for (let i = 0; i < 4; i++) { await ctx.page.mouse.wheel(0, 200); await settle(ctx) }
  await settle(ctx, 300)
  const left = await ctx.ev<{ monaco: number; live: number }>("f.sets")
  assert.ok(left.live >= 1, "the follower (live) was scrolled")
  assert.equal(left.monaco, 0, "the leader (Monaco) was never scrolled back")
  const monacoTop = (await split(ctx)).mTop
  await settle(ctx, 300)
  assert.equal((await split(ctx)).mTop, monacoTop, "the leader stays where the wheel left it")
  // Right leads: Monaco is set, the live pane never by us.
  await ctx.ev("(f.sets={monaco:0,live:0},true)")
  const l = await livePoint(ctx)
  await ctx.page.mouse.move(l.x, l.y)
  for (let i = 0; i < 4; i++) { await ctx.page.mouse.wheel(0, 200); await settle(ctx) }
  await settle(ctx, 300)
  const right = await ctx.ev<{ monaco: number; live: number }>("f.sets")
  assert.ok(right.monaco >= 1, "the follower (Monaco) was scrolled")
  assert.equal(right.live, 0, "the leader (live) was never scrolled back")
  aligned(await split(ctx), "after the right-led wheel", "monaco")
}))

const AI = { ai: { novelId: "novel-1", kind: "world" } }
const selectMonaco = (ctx: Ctx, a: number, b: number) => ctx.ev(`(()=>{const e=f.monaco(),m=e.getModel(),p=m.getPositionAt(${a}),q=m.getPositionAt(${b});e.focus();e.setSelection({startLineNumber:p.lineNumber,startColumn:p.column,endLineNumber:q.lineNumber,endColumn:q.column});return true})()`)
test("WB-188: 左侧（Monaco，可编辑侧）框选弹出两层卡片", () => scenario(built, { mount: harness({ value: DOC, live: AI }), ready: READY }, async ctx => {
  const a = DOC.indexOf("第2段") + 1
  await selectMonaco(ctx, a, a + 6)
  await until(ctx, "!!f.card()", "card on the left selection")
  const c = (await card(ctx))!
  assert.ok(c.fmt && c.fmt.labels.length === 14, "format row on the editable side")
  assert.ok(Math.abs(c.fmt!.box.width - c.ai.box.width) <= 1, "two rows, same width")
  const left = await ctx.ev<{ left: number; right: number }>("(()=>{const r=document.querySelector('.monaco-editor').getBoundingClientRect();return {left:r.left,right:r.right}})()")
  assert.ok(c.box.left >= left.left - 1 && c.box.left < left.right, "under the Monaco selection")
}))

test("WB-189（分屏与选区部分）: 右侧只读面板可框选，选区换算成源码偏移与 Monaco 一致（LF 与 CRLF）", async () => {
  for (const eol of ["\n", "\r\n"]) {
    const doc = DOC.replace(/\n/g, eol)
    await scenario(built, { mount: harness({ value: doc }), ready: READY }, async ctx => {
      // A real mouse drag across two paragraphs in the read-only right pane.
      const from = DOC.indexOf("第2段") + 1, to = DOC.indexOf("第3段") + 4
      await ctx.ev(`(f.view().dispatch({effects:f.EditorView.scrollIntoView(${from},{y:'start'})}),true)`); await settle(ctx, 250)
      const pts = await ctx.ev<{ a: { x: number; y: number }; b: { x: number; y: number } }>(`(()=>{const v=f.view(),a=v.coordsAtPos(${from}),b=v.coordsAtPos(${to});return {a:{x:a.left+1,y:(a.top+a.bottom)/2},b:{x:b.left+1,y:(b.top+b.bottom)/2}}})()`)
      await ctx.page.mouse.move(pts.a.x, pts.a.y); await ctx.page.mouse.down()
      await ctx.page.mouse.move(pts.b.x, pts.b.y, { steps: 6 }); await ctx.page.mouse.up(); await ctx.frames()
      const sel = await ctx.ev<{ from: number; to: number; text: string; lines: number[] }>("(()=>{const v=f.view(),s=v.state.selection.main;return {from:s.from,to:s.to,text:v.state.sliceDoc(s.from,s.to),lines:[v.state.doc.lineAt(s.from).number,v.state.doc.lineAt(s.to).number]}})()")
      assert.equal(sel.from, from); assert.equal(sel.to, to)
      // CodeMirror counts a line break as one character; the source (and Monaco) as \r\n in a CRLF document.
      const a = from + (eol === "\r\n" ? sel.lines[0] - 1 : 0), b = to + (eol === "\r\n" ? sel.lines[1] - 1 : 0)
      assert.equal(sel.text, doc.slice(a, b), "sliceDoc speaks the source line separator")
      assert.equal(await ctx.ev(`f.monaco().getModel().getValue().slice(${a},${b})`), doc.slice(a, b), "the same source range in Monaco")
      assert.equal(await ctx.ev("f.current"), doc, "selecting never rewrites the document")
    })
  }
})
test("WB-189（替换部分）: 右侧框选后润色并替换写入左侧 Monaco（LF 与 CRLF），焦点到替换结果末尾，撤销恢复", async () => {
  for (const eol of ["\n", "\r\n"]) {
    const doc = DOC.replace(/\n/g, eol)
    await scenario(built, { mount: harness({ value: doc, live: AI }), ready: READY }, async ctx => {
      const from = DOC.indexOf("第3段"), to = from + 3
      await ctx.ev(`(f.view().dispatch({effects:f.EditorView.scrollIntoView(${from},{y:'center'})}),true)`); await settle(ctx, 250)
      const pts = await ctx.ev<{ a: { x: number; y: number }; b: { x: number; y: number } }>(`(()=>{const v=f.view(),a=v.coordsAtPos(${from},1),b=v.coordsAtPos(${to},-1);return {a:{x:a.left+1,y:(a.top+a.bottom)/2},b:{x:b.right-1,y:(b.top+b.bottom)/2}}})()`)
      await ctx.page.mouse.move(pts.a.x, pts.a.y); await ctx.page.mouse.down()
      await ctx.page.mouse.move(pts.b.x, pts.b.y, { steps: 6 }); await ctx.page.mouse.up(); await ctx.frames()
      await until(ctx, "!!f.card()", "card on the read-only right pane")
      assert.equal((await card(ctx))!.fmt, null, "AI row only")
      await clickCard(ctx, "润色")
      await until(ctx, "f.streams.length===1", "request")
      const src = doc.indexOf("第3段")
      assert.equal((await ctx.ev<{ quote: string }>("f.streams[0].request")).quote, "第3段")
      await ctx.ev("(f.answer('丙段'),true)")
      await until(ctx, "!!document.querySelector('.selection-ai-panel.done')", "done")
      await clickPanel(ctx, "替换")
      const want = doc.slice(0, src) + "丙段" + doc.slice(src + 3)
      assert.equal(await ctx.ev("f.monaco().getModel().getValue()"), want, `written into Monaco at the source offset (${JSON.stringify(eol)})`)
      assert.equal(await ctx.ev("f.current"), want)
      const focus = await ctx.ev<{ monaco: boolean; offset: number }>("(()=>{const e=f.monaco();return {monaco:e.hasTextFocus(),offset:e.getModel().getOffsetAt(e.getPosition())}})()")
      assert.deepEqual(focus, { monaco: true, offset: src + 2 }, "focus at the end of the replacement in Monaco")
      await ctx.ev("(window.dispatchEvent(new CustomEvent('desktop:command',{detail:'text.undo'})),true)")
      await until(ctx, "f.monaco().getModel().getValue()===" + JSON.stringify(doc), "undo restores the source")
    })
  }
})
