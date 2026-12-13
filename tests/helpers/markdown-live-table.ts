// docs/630 test cases §3.5–§3.8: page helpers for rendered tables (real MarkdownEditor live preview, real mouse and
// CDP keys). Rows are table rows (-1 = header), as in table/model.ts.
import assert from "node:assert/strict"
import type { Ctx } from "./markdown-live-fixture"

export const SMALL = "| 甲 | 乙 | 丙 |\n| --- | --- | --- |\n| **粗** | 二 | 三 |\n| 四 | 五 | 六 |"
export const SMALL_DOC = "前文一段。\n\n" + SMALL + "\n\n后文一段。"
export const LONG_TABLE = ["| 名称 | 类别 | 所在 | 备注 |", "| --- | --- | --- | --- |", ...Array.from({ length: 12 }, (_, i) => `| 名${i + 1} | 类${i + 1} | 地${i + 1} | 注${i + 1} |`)].join("\n")

export const tableSel = (t = 0) => `document.querySelectorAll('.cm-md-table')[${t}]`
export const cellSel = (r: number, c: number, t = 0) => `${tableSel(t)}.rows[${r + 1}].cells[${c}]`
export const doc = (ctx: Ctx) => ctx.ev<string>("f.view().state.sliceDoc()")

export async function cellPoint(ctx: Ctx, r: number, c: number, t = 0, where: "center" | "end" = "center") {
  await ctx.ev(`${cellSel(r, c, t)}.scrollIntoView({block:'nearest'})`)
  const p = await ctx.ev<{ x: number; y: number } | null>(`(()=>{const e=${cellSel(r, c, t)};if(!e)return null;const b=e.getBoundingClientRect();return {x:${where === "end" ? "b.right-4" : "b.left+b.width/2"},y:b.top+b.height/2}})()`)
  assert.ok(p, `cell ${r},${c}`)
  return p!
}
/** Real mouse click into a cell; `end` puts the caret at the end of its text (End key). */
export async function clickCell(ctx: Ctx, r: number, c: number, o: { t?: number; shift?: boolean; end?: boolean } = {}) {
  const p = await cellPoint(ctx, r, c, o.t ?? 0)
  if (o.shift) await ctx.page.keyboard.down("Shift")
  await ctx.page.mouse.click(p.x, p.y)
  if (o.shift) await ctx.page.keyboard.up("Shift")
  await ctx.frames()
  if (o.end) await ctx.key("End")
}
/** Real mouse drag from one cell to another (or to a viewport point). */
export async function dragCells(ctx: Ctx, from: [number, number], to: [number, number] | { x: number; y: number }, back?: [number, number], t = 0) {
  const a = await cellPoint(ctx, from[0], from[1], t)
  const b = Array.isArray(to) ? await cellPoint(ctx, to[0], to[1], t) : to
  await ctx.page.mouse.move(a.x, a.y); await ctx.page.mouse.down()
  await ctx.page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 }); await ctx.page.mouse.move(b.x, b.y, { steps: 4 })
  if (back) { const c = await cellPoint(ctx, back[0], back[1], t); await ctx.page.mouse.move(c.x, c.y, { steps: 6 }) }
  await ctx.page.mouse.up(); await ctx.frames()
}
/** The focused cell as [row, col], or null. */
export const active = (ctx: Ctx) => ctx.ev<[number, number] | null>("(()=>{const e=document.activeElement?.closest?.('th,td');return e?[+e.dataset.row,+e.dataset.col]:null})()")
/** Range-selected cells as "r,c" (table t). */
export const rangeCells = (ctx: Ctx, t = 0) => ctx.ev<string[]>(`[...${tableSel(t)}.querySelectorAll('.in-range')].map(e=>e.dataset.row+','+e.dataset.col)`)
export function rect(r0: number, c0: number, r1: number, c1: number) { const out: string[] = []; for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) out.push(`${r},${c}`); return out }
/** The card of table t: visibility, placement, the top row's tools (shown ones) and the ⋯ menu's tools. */
export const card = (ctx: Ctx, t = 0) => ctx.ev<{ shown: boolean; mode: string | null; top: number; bottom: number; left: number; right: number; rowHeight: number; tools: string[]; folded: string[]; label: string | null }>(`(()=>{
 const w=document.querySelectorAll('.cm-md-table-wrap')[${t}],b=w?.querySelector('.cm-md-table-bar');if(!b)return {shown:false,mode:null,top:0,bottom:0,left:0,right:0,rowHeight:0,tools:[],folded:[],label:null};
 const r=b.getBoundingClientRect(),row=b.firstElementChild;
 return {shown:getComputedStyle(b).display!=='none',mode:b.dataset.placement??null,top:r.top,bottom:r.bottom,left:r.left,right:r.right,rowHeight:row.getBoundingClientRect().height,label:row.getAttribute('aria-label'),
  tools:[...row.querySelectorAll(':scope > button[data-tool]')].map(x=>x.dataset.tool),folded:[...b.querySelectorAll('.cm-md-table-menu button')].map(x=>x.dataset.tool)}})()`)
export const toolButton = (tool: string, t = 0) => `document.querySelectorAll('.cm-md-table-wrap')[${t}].querySelector('.cm-md-table-bar [data-tool="${tool}"]')`
/** Real mouse click on a card tool (opening ⋯ first when the tool is folded). */
export async function clickTool(ctx: Ctx, tool: string, t = 0) {
  const folded = await ctx.ev<boolean>(`!!${toolButton(tool, t)}?.closest('.cm-md-table-menu')`)
  if (folded) {
    const m = await ctx.ev<{ x: number; y: number }>(`(()=>{const b=document.querySelectorAll('.cm-md-table-wrap')[${t}].querySelector('.cm-md-table-more').getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2}})()`)
    await ctx.page.mouse.click(m.x, m.y); await ctx.frames()
  }
  const p = await ctx.ev<{ x: number; y: number } | null>(`(()=>{const e=${toolButton(tool, t)};if(!e)return null;const b=e.getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2}})()`)
  assert.ok(p, `tool ${tool}`)
  await ctx.page.mouse.click(p!.x, p!.y); await ctx.frames(); await ctx.frames()
}
export const menuCommand = async (ctx: Ctx, id: string) => { await ctx.ev(`window.dispatchEvent(new CustomEvent('desktop:command',{detail:'${id}'}))`); await ctx.page.waitForTimeout(30); await ctx.frames() }
