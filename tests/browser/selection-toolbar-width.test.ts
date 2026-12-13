import test from "node:test"
import assert from "node:assert/strict"
import { bundle, HARNESS, scenario, useBrowser, type Ctx } from "../helpers/markdown-live-fixture"
import { AI_PAGE, card, clickCard, doc, drag, until } from "../helpers/markdown-live-ai"

// docs/641 (STW-B01–B04, B06, B07, B10–B14): the selection toolbar keeps one width whatever the editor's width and
// leaves a narrow editor instead of being squeezed. Real MarkdownEditor (live, ai) + Monaco in Chromium; only the
// local API and the Electron bridge are stubbed. Browser-simulation evidence only.
const built = bundle("selection-toolbar-width", HARNESS + AI_PAGE + String.raw`
import {floatingOwner} from './src/lib/desktop/floating-layers';
import {liveLayerEditor} from './src/lib/desktop/live-escape';
f.floatingOwner=floatingOwner; f.liveLayerEditor=liveLayerEditor;
`)
useBrowser()

const AI = { ai: { novelId: "novel-1", kind: "world" } }
const BODY = "# 标题\n\n第一段前文**粗体**与普通文字混排。\n\n第二段戊己庚辛文字。\n\n第三段末尾文字。"
const harness = (p: Record<string, unknown>) => "window.f.harness(" + JSON.stringify({ width: 900, height: 600, live: AI, value: BODY, ...p }) + ")"
const at = (text: string, needle: string) => text.indexOf(needle)
const FMT = ["粗体", "斜体", "下划线", "删除线", "行内代码", "高亮", "标题", "引用", "无序列表", "有序列表", "待办事项", "链接", "行内公式", "清除格式"]
const NO_FOLD = "!!document.querySelector('.selection-ai-card [data-fmt=\"more\"],.selection-ai-card .selection-ai-fmenu')"
const NOT_COMPACT = "document.querySelector('.selection-ai-card').classList.contains('compact')||document.querySelector('.selection-ai-card .selection-ai-toolbar').classList.contains('compact')"
const ASK_WIDTH = "document.querySelector('.selection-ai-card .selection-ai-ask').getBoundingClientRect().width"
/** Eight points 10 px inside the card (more than its 8 px radius): each must hit the card or one of its descendants. */
const VISIBLE = "(()=>{const c=document.querySelector('.selection-ai-card');if(!c)return false;const r=c.getBoundingClientRect();const pts=[[r.left+10,r.top+10],[r.right-10,r.top+10],[r.left+10,r.bottom-10],[r.right-10,r.bottom-10],[r.left+r.width/2,r.top+10],[r.left+r.width/2,r.bottom-10],[r.left+10,r.top+r.height/2],[r.right-10,r.top+r.height/2]];return pts.every(function(p){const e=document.elementFromPoint(p[0],p[1]);return !!e&&(e===c||c.contains(e))})})()"
const rootBox = (ctx: Ctx) => ctx.ev<{ left: number; right: number; width: number }>("(()=>{const r=document.querySelector('.desktop-markdown-editor').getBoundingClientRect();return {left:r.left,right:r.right,width:r.width}})()")
const innerWidth = (ctx: Ctx) => ctx.ev<number>("innerWidth")

async function open(ctx: Ctx, needle = "戊己庚辛") {
  const a = at(BODY, needle)
  await drag(ctx, a, a + needle.length)
  return (await card(ctx))!
}

test("STW-B01: 宽编辑器（900）：14 个工具全在、无「更多格式」、输入修改要求为文字、卡片在编辑器内", () => scenario(built, { mount: harness({}) }, async ctx => {
  const c = await open(ctx)
  assert.deepEqual(c.fmt!.labels, FMT)
  assert.equal(await ctx.ev(NO_FOLD), false, "无「更多格式」")
  assert.equal(await ctx.ev(NOT_COMPACT), false, "不紧凑")
  assert.ok(await ctx.ev<number>("document.querySelector('.selection-ai-card').scrollWidth") <= await ctx.ev<number>("document.querySelector('.selection-ai-card').clientWidth") + 1, "未被挤压")
  const ask = await ctx.ev<number>(ASK_WIDTH)
  assert.ok(ask >= 148, "输入修改要求 keeps its text (" + ask + ")")
  assert.ok(Math.abs(c.fmt!.box.width - c.ai.box.width) <= 1, "两层同宽")
  const root = await rootBox(ctx)
  assert.ok(c.box.left >= root.left - 0.5 && c.box.right <= root.right + 0.5, "卡片在编辑器内")
}))

test("STW-B02 / STW-B03: 窄编辑器（340 / 380 / 480 / 500）：宽度恒定、全部工具常显；放不下时超出编辑器但完整可见", async () => {
  let reference = 0, overflowed = 0
  for (const width of [340, 380, 480, 500]) {
    await scenario(built, { mount: harness({ width }) }, async ctx => {
      const c = await open(ctx), label = width + "px"
      assert.deepEqual(c.fmt!.labels, FMT, label + ": 全部工具")
      assert.equal(await ctx.ev(NO_FOLD), false, label + ": 无「更多格式」")
      assert.equal(await ctx.ev(NOT_COMPACT), false, label + ": 不紧凑")
      const ask = await ctx.ev<number>(ASK_WIDTH)
      assert.ok(ask >= 148, label + ": 输入修改要求为文字 (" + ask + ")")
      if (!reference) reference = c.box.width
      assert.ok(Math.abs(c.box.width - reference) <= 1, label + ": 宽度恒定 (" + c.box.width + " / " + reference + ")")
      const root = await rootBox(ctx)
      if (root.width < c.box.width + 16) {
        overflowed++
        assert.ok(c.box.left < root.left - 0.5 || c.box.right > root.right + 0.5, label + ": 超出编辑器")
        assert.ok(c.box.left >= 8 && c.box.right <= (await innerWidth(ctx)) - 8, label + ": 在 App 视口内")
        assert.ok(await ctx.ev<boolean>(VISIBLE), label + ": 完整可见")
        await clickCard(ctx, "行内公式")
        assert.ok((await doc(ctx)).includes("$戊己庚辛$"), label + ": 溢出侧工具可点")
      } else {
        assert.ok(c.box.left >= root.left - 0.5 && c.box.right <= root.right + 0.5, label + ": 放得下时仍在编辑器内")
      }
    })
  }
  assert.ok(overflowed >= 2, "至少两个宽度走了超出分支 (" + overflowed + ")")
})

test("STW-B04: 编辑器贴 App 右缘：卡片不越 App 右边界，改为向左突出", () => scenario(built, {
  setup: "document.getElementById('app').style.cssText='display:flex;justify-content:flex-end'",
  mount: harness({ width: 380 }),
}, async ctx => {
  const c = await open(ctx)
  const root = await rootBox(ctx)
  assert.ok(root.width < c.box.width + 16, "前提：面板比卡片窄")
  assert.ok(c.box.right <= (await innerWidth(ctx)) - 8, "不越 App 右边界")
  assert.ok(c.box.left < root.left - 0.5, "向左突出")
  assert.ok(await ctx.ev<boolean>(VISIBLE), "完整可见")
}))

test("STW-B06: 点击卡片按钮不关闭卡片；点击编辑器文字关闭", () => scenario(built, { mount: harness({ width: 380 }) }, async ctx => {
  await open(ctx)
  assert.equal(await ctx.ev("!!document.querySelector('.selection-ai-card[data-selection-ai-layer]')"), true, "data-selection-ai-layer 仍在卡片上")
  await clickCard(ctx, "粗体")
  await until(ctx, "!!f.card()", "点击卡片按钮后卡片仍在")
  await ctx.page.mouse.click(4, 4)
  await until(ctx, "!f.card()", "点击外部关闭")
}))

test("STW-B07: 编辑器被隐藏（未激活的内容标签页）时浮层不残留，恢复后重现", () => scenario(built, { mount: harness({ width: 380 }) }, async ctx => {
  await open(ctx)
  await ctx.ev("(document.querySelector('.desktop-markdown-editor').hidden=true,true)")
  await until(ctx, "[...document.querySelectorAll('.selection-ai-card')].length>0&&[...document.querySelectorAll('.selection-ai-card')].every(c=>c.getClientRects().length===0)", "浮层随编辑器隐藏")
  await ctx.ev("(document.querySelector('.desktop-markdown-editor').hidden=false,true)")
  await until(ctx, "[...document.querySelectorAll('.selection-ai-card')].some(c=>c.getClientRects().length>0)", "恢复显示")
}))

test("STW-B10: Monaco 代码视图：同样宽度恒定，窄窗格下超出窗格但完整可见", () => scenario(built, {
  mount: harness({ defaultMode: "edit", width: 380 }),
  ready: "!!window.f.monaco()&&!!document.querySelector('.monaco-editor .view-lines')",
}, async ctx => {
  const a = at(BODY, "戊己庚辛")
  await ctx.ev("(()=>{const e=f.monaco(),m=e.getModel(),p=m.getPositionAt(" + a + "),q=m.getPositionAt(" + (a + 4) + ");e.focus();e.setSelection({startLineNumber:p.lineNumber,startColumn:p.column,endLineNumber:q.lineNumber,endColumn:q.column});return true})()")
  await until(ctx, "!!f.card()", "Monaco 选区卡片")
  const c = (await card(ctx))!
  assert.deepEqual(c.fmt!.labels, FMT)
  assert.equal(await ctx.ev(NO_FOLD), false)
  const root = await rootBox(ctx)
  assert.ok(root.width < c.box.width + 16, "前提：窗格比卡片窄")
  assert.ok(c.box.left < root.left - 0.5 || c.box.right > root.right + 0.5, "超出窗格")
  assert.ok(await ctx.ev<boolean>(VISIBLE), "完整可见")
}))

test("STW-B11: 窗格滚动与视口变化后卡片跟随选区", () => scenario(built, { mount: harness({}) }, async ctx => {
  await open(ctx)
  const gap = "(()=>{const v=f.lv(),r=v.coordsAtPos(v.state.selection.main.to,-1),c=document.querySelector('.selection-ai-card').getBoundingClientRect();return c.top-r.bottom})()"
  const before = await ctx.ev<number>(gap)
  await ctx.ev("(f.lv().scrollDOM.scrollTop+=60,true)")
  await until(ctx, "(()=>{const v=f.lv(),r=v.coordsAtPos(v.state.selection.main.to,-1),c=document.querySelector('.selection-ai-card').getBoundingClientRect();return Math.abs((c.top-r.bottom)-(" + before + "))<=2})()", "滚动后仍贴在选区下方")
  await ctx.page.setViewportSize({ width: 1000, height: 700 })
  await until(ctx, "(()=>{const c=document.querySelector('.selection-ai-card');if(!c)return false;const r=c.getBoundingClientRect();return r.left>=8&&r.right<=innerWidth-8})()", "视口变化后仍在 App 边界内")
}))

test("STW-B12: 卡片浮在兄弟面板之上（R5）", () => scenario(built, { mount: harness({ width: 380 }) }, async ctx => {
  await open(ctx)
  const hit = await ctx.ev<boolean>("(()=>{const c=document.querySelector('.selection-ai-card'),r=c.getBoundingClientRect();const s=document.createElement('div');s.id='sibling';s.style.cssText='position:absolute;z-index:40;left:'+r.left+'px;top:'+r.top+'px;width:'+r.width+'px;height:'+r.height+'px;background:#345';document.body.append(s);const list=document.elementsFromPoint(r.left+r.width/2,r.top+r.height/2);return list.includes(c)&&list.indexOf(c)<list.indexOf(s)})()")
  assert.ok(hit, "卡片在 z-40 的兄弟面板之上")
}))

test("STW-B13: R4：视口比卡片窄时宽度不变、左缘贴 8、右端溢出", () => scenario(built, { mount: harness({ width: 380 }), viewport: { width: 380, height: 900 } }, async ctx => {
  const c = await open(ctx)
  const w = await innerWidth(ctx)
  assert.ok(c.box.width > w - 16, "卡片比视口宽")
  assert.equal(c.box.left, 8, "左缘贴 App 左边界")
  assert.ok(c.box.right > w, "右端溢出（已知限制）")
}))

test("STW-B14: 双编辑器：浮层只归属打开它的编辑器（归属不串）", () => scenario(built, { mount: harness({ pair: BODY, width: 380 }) }, async ctx => {
  const c = await open(ctx)
  assert.equal(await ctx.ev("document.querySelectorAll('.selection-ai-card').length"), 1)
  const owner = await ctx.ev<number>("(()=>{const o=f.floatingOwner(document.querySelector('.selection-ai-card'));return [...document.querySelectorAll('.desktop-markdown-editor')].indexOf(o)})()")
  assert.equal(owner, 0, "卡片归属第一个编辑器")
  assert.equal(await ctx.ev<boolean>("f.liveLayerEditor(document.querySelector('.selection-ai-card'))===document.querySelectorAll('.desktop-markdown-editor')[0]"), true)
  assert.equal(await ctx.ev<number>("(()=>{const t=document.querySelectorAll('.desktop-markdown-editor')[1].querySelector('.cm-content');return f.floatingOwner(t)?1:0})()"), 0, "另一个编辑器不认这个浮层")
  assert.ok(c.box.width > 0)
}))
