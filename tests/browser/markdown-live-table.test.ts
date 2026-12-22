import test from "node:test"
import assert from "node:assert/strict"
import { bundle, HARNESS, scenario, useBrowser, type Ctx } from "../helpers/markdown-live-fixture"
import { AI_PAGE, card as selectionCard, clickCard, until } from "../helpers/markdown-live-ai"
import { active, card, cellPoint, cellSel, clickCell, clickTool, doc, dragCells, LONG_TABLE, menuCommand, rangeCells, rect, SMALL, SMALL_DOC, tableSel, toolButton } from "../helpers/markdown-live-table"

// docs/630 test cases §3.5 (WB-80–WB-90), §3.6 (WB-100–WB-111), §3.8 placement (WB-148–WB-155); phase 3. Real
// MarkdownEditor (live) + DesktopCommandController in Chromium; keys are CDP key events (docs/598), menus are
// `desktop:command`. The AI row of the card is phase 7 (two-row width/height checks wait for it). WB-91/92 (创作要求)
// are in markdown-live-panels.test.ts; WB-140–WB-147 (cell text card) are phase 7. Browser-simulation evidence only.
const built = bundle("markdown-live-table", HARNESS + AI_PAGE + String.raw`
import {cellHtml} from './src/components/editor/live/table/model';f.cellHtml=cellHtml;
import {tableApiAt} from './src/components/editor/live/table/widget';f.tableApiAt=tableApiAt;
/* Viewport point of rendered character i of a cell (side: left or right edge). */
f.charPoint=(el,i,side)=>{let left=i;for(const n of (function*w(e){for(const c of e.childNodes){if(c.nodeType===3)yield c;else yield* w(c)}})(el)){if(left<n.data.length||(side==='right'&&left===n.data.length)){const r=document.createRange();const k=side==='right'?Math.max(0,left-1):left;r.setStart(n,k);r.setEnd(n,k+1);const b=r.getBoundingClientRect();return {x:side==='right'?b.right-1:b.left+1,y:b.top+b.height/2}}left-=n.data.length}return null};
`)
useBrowser()
const harness = (p: Record<string, unknown>) => `window.f.harness(${JSON.stringify(p)})`
const small = (p: Record<string, unknown> = {}) => harness({ value: SMALL_DOC, ...p })
const withSmall = (source: string) => SMALL_DOC.replace(SMALL, source)
const undoKey = (ctx: Ctx) => ctx.key("z", ["Meta"])

test("WB-80: 点击单元格仍为渲染表格，该格获得焦点可编辑", () => scenario(built, { mount: small() }, async ctx => {
  assert.equal(await ctx.ev(`${tableSel()}.rows.length`), 3)
  await clickCell(ctx, 0, 1)
  assert.deepEqual(await active(ctx), [0, 1])
  assert.equal(await ctx.ev("document.activeElement.isContentEditable"), true)
  assert.equal(await ctx.ev("document.querySelectorAll('.cm-md-table').length"), 1, "still rendered")
  assert.doesNotMatch(await ctx.ev<string>("document.querySelector('.cm-content').innerText"), /\|/, "no source pipes shown")
  assert.equal(await ctx.ev(`${cellSel(0, 0)}.innerHTML`), "<strong>粗</strong>")
  assert.equal(await doc(ctx), SMALL_DOC)
  assert.equal(await ctx.ev("f.changes.length"), 0)
}))

test("WB-81: 表格卡片在表格上方 6 px，表格工具顺序（AI 行为第 7 期）", () => scenario(built, { mount: small() }, async ctx => {
  assert.equal((await card(ctx)).shown, false, "hidden until a cell has focus")
  await clickCell(ctx, 0, 1)
  const c = await card(ctx), top = await ctx.ev<number>(`${tableSel()}.getBoundingClientRect().top`)
  assert.equal(c.shown, true); assert.equal(c.mode, "table"); assert.equal(c.label, "表格工具栏")
  assert.ok(Math.abs(top - c.bottom - 6) <= 1.5, `gap ${top - c.bottom}`)
  assert.deepEqual(c.tools, ["align-left", "align-center", "align-right", "row-above", "row-below", "col-left", "col-right", "transpose", "delete-row", "delete-col", "delete-table"])
  assert.equal(Math.round(c.rowHeight), 34)
  const labels = await ctx.ev<string[]>(`[...document.querySelectorAll('.cm-md-table-tools > button')].map(b=>b.getAttribute('aria-label'))`)
  assert.deepEqual(labels, ["左对齐", "居中", "右对齐", "上方插入行", "下方插入行", "左侧插入列", "右侧插入列", "行列互换", "删除行", "删除列", "删除表格"])
  // phase 7: the selection AI row under the tools, same width / 34 px / ends aligned.
}))

test("WB-82: 格内键入写回源码、DOM 不重建；IME 组合期间不提交、结束后一次提交", () => scenario(built, { mount: small() }, async ctx => {
  await clickCell(ctx, 0, 1, { end: true })
  await ctx.ev("document.activeElement.__probe=1")
  await ctx.insert("加")
  assert.equal(await doc(ctx), withSmall(SMALL.replace("| 二 |", "| 二加 |")))
  assert.equal(await ctx.ev("document.activeElement.__probe"), 1, "same cell element (DOM kept)")
  assert.equal(await ctx.ev("getSelection().anchorNode.textContent.length===getSelection().anchorOffset"), true, "caret stays at the end")
  await ctx.ev("f.dispatches.length=0")
  await ctx.cdp.send("Input.imeSetComposition", { text: "jia", selectionStart: 3, selectionEnd: 3 }); await ctx.frames()
  assert.equal(await doc(ctx), withSmall(SMALL.replace("| 二 |", "| 二加 |")), "nothing committed during composition")
  await ctx.cdp.send("Input.imeSetComposition", { text: "jiaz", selectionStart: 4, selectionEnd: 4 }); await ctx.frames()
  assert.equal(await ctx.ev("f.dispatches.filter(d=>d.doc).length"), 0)
  await ctx.insert("家"); await ctx.frames()
  assert.equal(await doc(ctx), withSmall(SMALL.replace("| 二 |", "| 二加家 |")))
  assert.equal(await ctx.ev("f.dispatches.filter(d=>d.doc).length"), 1, "one commit at compositionend")
  assert.equal(await ctx.ev("document.activeElement.__probe"), 1)
  assert.equal(await ctx.ev("f.current"), withSmall(SMALL.replace("| 二 |", "| 二加家 |")), "onChange carries the cell edit")
}))

test("689: 表格换行和中文加粗可见，换行后编辑、删除换行及撤销均保留源码归属", () => {
  const source = SMALL_DOC.replace("**粗**", "**甲。**乙<BR />**她细心。**听").replace("| 二 |", "| 前<br/>后来 |")
  return scenario(built, { mount: harness({ value: source }) }, async ctx => {
    const first = cellSel(0, 0), second = cellSel(0, 1)
    assert.equal(await ctx.ev(`${first}.innerHTML`), "<strong>甲。</strong>乙<br><strong>她细心。</strong>听")
    assert.ok(await ctx.ev(`(() => {
      const [a,b] = ${first}.querySelectorAll('strong')
      return b.getBoundingClientRect().top > a.getBoundingClientRect().top
    })()`))
    assert.equal(await doc(ctx), source)
    assert.equal(await ctx.ev("f.changes.length"), 0)
    await clickCell(ctx, 0, 1)
    const caret = (index: number) => ctx.ev(`getSelection().collapse(${second}.lastChild, ${index})`)
    await caret(1)
    await ctx.insert("才")
    assert.equal(await doc(ctx), source.replace("后来", "后才来"))
    await undoKey(ctx); await ctx.frames()
    assert.equal(await doc(ctx), source)
    await caret(0)
    await ctx.key("Backspace")
    assert.equal(await doc(ctx), source.replace("前<br/>后来", "前后来"))
    await undoKey(ctx); await ctx.frames()
    assert.equal(await doc(ctx), source)
  })
})

test("689: 夹有换行时首次全选保留换行，第二次全选整表", () => {
  const source = SMALL_DOC.replace("| 二 |", "| 甲<br/>乙 |")
  return scenario(built, { mount: harness({ value: source }) }, async ctx => {
    const api = `f.tableApiAt(${cellSel(0, 1)})`
    await clickCell(ctx, 0, 1)
    await ctx.key("a", ["Meta"])
    assert.equal(await ctx.ev(`${api}.content()?.text`), "甲<br/>乙")
    await ctx.key("a", ["Meta"])
    assert.equal(await ctx.ev(`${api}.ranging()`), true)
    assert.equal(await doc(ctx), source)
  })
})

test("689: 表格选区复制和剪切只包含选中的换行，保留首尾换行及跨行加粗", async () => {
  const source = SMALL_DOC.replace("**粗**", "<BR />甲<br/>").replace("| 二 |", "| 甲<br/>乙 |").replace("| 三 |", "| **前<br>后** |")
  for (const readOnly of [false, true]) await scenario(built, { mount: harness({ value: source, readOnly }) }, async ctx => {
    const selection = (col: number, select: string) => ctx.ev(`(() => {
      const el=${cellSel(0, col)}, s=getSelection(), r=document.createRange()
      ${select}
      s.removeAllRanges();s.addRange(r)
      return f.tableApiAt(el).content()?.text
    })()`)
    if (!readOnly) {
      await clickCell(ctx, 0, 0)
      await ctx.key("a", ["Meta"])
      assert.equal(await ctx.ev(`f.tableApiAt(${cellSel(0, 0)}).content()?.text`), "<BR />甲<br/>")
    }
    assert.equal(await selection(0, "r.selectNodeContents(el)"), "<BR />甲<br/>")
    assert.equal(await selection(0, "r.selectNodeContents(el.childNodes[1])"), "甲")
    assert.equal(await selection(0, "r.setStart(el,0);r.setEnd(el,2)"), "<BR />甲")
    assert.equal(await selection(0, "r.setStart(el,1);r.setEnd(el,3)"), "甲<br/>")
    assert.equal(await selection(1, "r.selectNode(el.querySelector('br'))"), "<br/>")
    assert.equal(await selection(1, "r.setStart(el.firstChild,1);r.setEnd(el.lastChild,0)"), "<br/>")
    assert.equal(await selection(2, "r.selectNodeContents(el)"), "**前<br>后**")
    assert.equal(await selection(2, "r.selectNodeContents(el.querySelector('strong').lastChild)"), "**后**")
    assert.equal(await doc(ctx), source)
    if (!readOnly) {
      await clickCell(ctx, 0, 1)
      assert.equal(await selection(1, "r.selectNode(el.querySelector('br'))"), "<br/>")
      await ctx.ev(`f.tableApiAt(${cellSel(0, 1)}).remove()`)
      await ctx.frames()
      assert.equal(await doc(ctx), source.replace("甲<br/>乙", "甲乙"))
    }
  })
})

test("WB-83: 居中写入 :---:、按钮高亮、该列居中", () => scenario(built, { mount: small() }, async ctx => {
  await clickCell(ctx, 0, 1)
  await clickTool(ctx, "align-center")
  assert.equal(await doc(ctx), withSmall(SMALL.replace("| --- | --- | --- |", "| --- | :---: | --- |")))
  assert.deepEqual(await active(ctx), [0, 1], "focus restored after the rebuild")
  assert.equal(await ctx.ev(`${toolButton("align-center")}.classList.contains('on')`), true)
  assert.equal(await ctx.ev(`${cellSel(1, 1)}.style.textAlign`), "center")
}))

test("WB-84: 下方插入行、右侧插入列、删除列、删除行；焦点落到预期格", () => scenario(built, { mount: small() }, async ctx => {
  await clickCell(ctx, 0, 1)
  await clickTool(ctx, "row-below")
  assert.equal(await doc(ctx), withSmall("| 甲 | 乙 | 丙 |\n| --- | --- | --- |\n| **粗** | 二 | 三 |\n|  |  |  |\n| 四 | 五 | 六 |"))
  assert.deepEqual(await active(ctx), [1, 1])
  await clickTool(ctx, "col-right")
  assert.equal(await doc(ctx), withSmall("| 甲 | 乙 |  | 丙 |\n| --- | --- | --- | --- |\n| **粗** | 二 |  | 三 |\n|  |  |  |  |\n| 四 | 五 |  | 六 |"))
  assert.deepEqual(await active(ctx), [1, 2])
  await clickTool(ctx, "delete-col")
  assert.equal(await doc(ctx), withSmall("| 甲 | 乙 | 丙 |\n| --- | --- | --- |\n| **粗** | 二 | 三 |\n|  |  |  |\n| 四 | 五 | 六 |"))
  assert.deepEqual(await active(ctx), [1, 2])
  await clickTool(ctx, "delete-row")
  assert.equal(await doc(ctx), SMALL_DOC)
  assert.deepEqual(await active(ctx), [1, 2])
}))

test("WB-85: 表头格「删除行」「上方插入行」禁用", () => scenario(built, { mount: small() }, async ctx => {
  await clickCell(ctx, -1, 1)
  assert.equal(await ctx.ev(`${toolButton("delete-row")}.disabled`), true)
  assert.equal(await ctx.ev(`${toolButton("row-above")}.disabled`), true)
  assert.equal(await ctx.ev(`${toolButton("row-below")}.disabled`), false)
  await clickCell(ctx, 0, 1)
  assert.equal(await ctx.ev(`${toolButton("delete-row")}.disabled`), false)
}))

test("WB-86: Tab / Shift+Tab / 末格 Tab / Enter / 末行 Enter / ↑ 首行 / ↓ 末行 / Esc", () => scenario(built, { mount: small() }, async ctx => {
  await clickCell(ctx, 0, 0)
  await ctx.key("Tab"); assert.deepEqual(await active(ctx), [0, 1])
  await ctx.key("Tab", ["Shift"]); assert.deepEqual(await active(ctx), [0, 0])
  await ctx.key("Enter"); assert.deepEqual(await active(ctx), [1, 0])
  await clickCell(ctx, 1, 2)
  await ctx.key("Tab"); await ctx.frames()
  assert.deepEqual(await active(ctx), [2, 0], "Tab in the last cell adds a row")
  assert.equal(await doc(ctx), withSmall(SMALL + "\n|  |  |  |"))
  await ctx.key("Enter"); await ctx.frames()
  assert.deepEqual(await active(ctx), [3, 0], "Enter in the last row adds a row")
  assert.equal(await doc(ctx), withSmall(SMALL + "\n|  |  |  |\n|  |  |  |"))
  const from = SMALL_DOC.indexOf("|"), end = from + SMALL.length + 2 * "\n|  |  |  |".length
  await clickCell(ctx, -1, 1); await ctx.key("ArrowUp")
  assert.equal(await active(ctx), null); assert.equal(await ctx.ev("f.view().hasFocus"), true)
  assert.equal(await ctx.ev("f.view().state.selection.main.head"), from - 1, "↑ in the header leaves to the line above")
  await clickCell(ctx, 3, 1); await ctx.key("ArrowDown")
  assert.equal(await ctx.ev("f.view().hasFocus"), true)
  assert.equal(await ctx.ev("f.view().state.selection.main.head"), end + 1, "↓ in the last row leaves to the line below")
  await clickCell(ctx, 0, 1); await ctx.key("Escape")
  assert.equal(await active(ctx), null); assert.equal(await ctx.ev("f.view().hasFocus"), true, "Esc goes back to the text")
  assert.equal(await ctx.ev("f.view().state.selection.main.head"), end + 1)
}))

test("WB-87: 行列互换、删除表格；⌘Z 恢复", () => scenario(built, { mount: small() }, async ctx => {
  await clickCell(ctx, 0, 1)
  await clickTool(ctx, "transpose")
  assert.equal(await doc(ctx), withSmall("| 甲 | **粗** | 四 |\n| --- | --- | --- |\n| 乙 | 二 | 五 |\n| 丙 | 三 | 六 |"))
  assert.deepEqual(await active(ctx), [0, 1], "focus follows the cell (row ↔ column)")
  await undoKey(ctx)
  assert.equal(await doc(ctx), SMALL_DOC)
  await clickCell(ctx, 0, 1)
  await clickTool(ctx, "delete-table")
  assert.equal(await doc(ctx), "前文一段。\n\n\n后文一段。")
  assert.equal(await ctx.ev("document.querySelectorAll('.cm-md-table').length"), 0)
  assert.equal(await ctx.ev("f.view().hasFocus"), true)
  await undoKey(ctx)
  assert.equal(await doc(ctx), SMALL_DOC)
  assert.equal(await ctx.ev("document.querySelectorAll('.cm-md-table').length"), 1)
}))

test("WB-88: ⌘Z 连续撤销逐步恢复到原表格", () => scenario(built, { mount: small() }, async ctx => {
  await clickCell(ctx, 0, 1, { end: true }); await ctx.insert("x"); await ctx.page.waitForTimeout(600)
  const s1 = await doc(ctx)
  await clickTool(ctx, "align-center"); const s2 = await doc(ctx)
  await clickTool(ctx, "row-below"); const s3 = await doc(ctx)
  assert.notEqual(s1, s2); assert.notEqual(s2, s3)
  await undoKey(ctx); assert.equal(await doc(ctx), s2)
  await undoKey(ctx); assert.equal(await doc(ctx), s1)
  await undoKey(ctx); assert.equal(await doc(ctx), SMALL_DOC)
  assert.equal(await ctx.ev("f.current"), SMALL_DOC)
}))

test("WB-89: 窄编辑器卡片不超出编辑器，按规定顺序收进 ⋯，⋯ 中的工具可用", () => scenario(built, { mount: small({ width: 330 }) }, async ctx => {
  await clickCell(ctx, 0, 0)
  const c = await card(ctx), ed = await ctx.ev<{ left: number; right: number }>("(()=>{const r=f.view().dom.getBoundingClientRect();return {left:r.left,right:r.right}})()")
  assert.ok(c.left >= ed.left - 0.5 && c.right <= ed.right + 0.5, JSON.stringify({ c, ed }))
  const order = ["transpose", "delete-col", "delete-row", "col-left", "col-right", "row-above", "row-below"]
  assert.ok(c.folded.length > 0, "something folds at 330 px")
  assert.deepEqual([...c.folded].sort(), order.slice(0, c.folded.length).sort(), "folded in the fixed order")
  const toolbarOrder = ["row-above", "row-below", "col-left", "col-right", "transpose", "delete-row", "delete-col"]
  assert.deepEqual(c.folded, toolbarOrder.filter(t => c.folded.includes(t)), "the menu lists them in toolbar order")
  assert.ok(await ctx.ev("!!document.querySelector('.cm-md-table-more')"))
  const foldStyle = await ctx.ev<{ ui: boolean; radius: string; itemRadius: string; destructive: string[]; separated: boolean; itemClass: boolean }>("(()=>{const menu=document.querySelector('.cm-md-table-menu'),s=getComputedStyle(menu),items=[...menu.querySelectorAll('.ui-menu-item')],del=menu.querySelector('.ui-menu-item[data-variant=\"destructive\"]'),sep=menu.querySelector('.ui-menu-separator');return {ui:menu.classList.contains('ui-menu'),radius:s.borderRadius,itemRadius:getComputedStyle(items[0]).borderRadius,itemClass:items.every(i=>i.classList.contains('ui-menu-item')),destructive:[...menu.querySelectorAll('[data-variant=\"destructive\"]')].map(e=>e.getAttribute('data-tool')),separated:!!(sep&&del&&(sep.compareDocumentPosition(del)&Node.DOCUMENT_POSITION_FOLLOWING))}})()")
  assert.equal(foldStyle.ui, true); assert.equal(foldStyle.radius, "6px"); assert.equal(foldStyle.itemRadius, "4px"); assert.equal(foldStyle.itemClass, true)
  assert.ok(foldStyle.destructive.length > 0 && foldStyle.destructive.every(id => id.startsWith("delete-")), JSON.stringify(foldStyle)); assert.equal(foldStyle.separated, true)
  await clickTool(ctx, "transpose")
  assert.equal(await doc(ctx), withSmall("| 甲 | **粗** | 四 |\n| --- | --- | --- |\n| 乙 | 二 | 五 |\n| 丙 | 三 | 六 |"), "a folded tool works")
}))

test("WB-90: 只读编辑器与分屏右侧：单元格不可编辑、无卡片", async () => {
  await scenario(built, { mount: small({ readOnly: true }) }, async ctx => {
    assert.equal(await ctx.ev(`${cellSel(0, 1)}.isContentEditable`), false)
    assert.equal(await ctx.ev("document.querySelectorAll('.cm-md-table-bar').length"), 0)
  })
  await scenario(built, { mount: small({ defaultMode: "split" }), ready: "!!document.querySelector('.cm-md-table')" }, async ctx => {
    assert.equal(await ctx.ev(`${cellSel(0, 1)}.isContentEditable`), false)
    assert.equal(await ctx.ev("document.querySelectorAll('.cm-md-table-bar').length"), 0)
    // Back to the preview: the same table becomes editable again (read-only is part of the widget identity).
    await ctx.page.locator(".desktop-markdown-editor").getByRole("button", { name: "预览", exact: true }).click(); await ctx.frames()
    assert.equal(await ctx.ev(`${cellSel(0, 1)}.isContentEditable`), true)
  })
})

/* ---------- §3.6 cell range ---------- */

test("WB-100: 从表头左上拖到第 1 行第 2 列：框选 2×2、淡主色底、一个外框、无原生选区高亮", () => scenario(built, { mount: small() }, async ctx => {
  await dragCells(ctx, [-1, 0], [0, 1])
  assert.deepEqual(await rangeCells(ctx), rect(-1, 0, 0, 1))
  assert.equal(await ctx.ev(`${tableSel()}.classList.contains('ranging')`), true)
  const bg = await ctx.ev<string>(`getComputedStyle(${cellSel(0, 1)}).backgroundColor`)
  assert.notEqual(bg, "rgba(0, 0, 0, 0)")
  const box = await ctx.ev<{ n: number; w: number; h: number }>(`(()=>{const b=document.querySelectorAll('.cm-md-range-box'),a=${cellSel(-1, 0)}.getBoundingClientRect(),z=${cellSel(0, 1)}.getBoundingClientRect();return {n:b.length,w:Math.abs(b[0].getBoundingClientRect().width-(z.right-a.left)),h:Math.abs(b[0].getBoundingClientRect().height-(z.bottom-a.top))}})()`)
  assert.deepEqual({ n: box.n, ok: box.w < 1 && box.h < 1 }, { n: 1, ok: true })
  // The anchor cell keeps an invisible text selection (v12): with and without it the pixels are the same.
  assert.equal(await ctx.ev("getSelection().isCollapsed"), false)
  const clip = await ctx.ev<{ x: number; y: number; width: number; height: number }>(`(()=>{const b=${cellSel(-1, 0)}.getBoundingClientRect();return {x:b.left+2,y:b.top+2,width:b.width-4,height:b.height-4}})()`)
  const withSel = await ctx.page.screenshot({ clip })
  await ctx.ev("(()=>{const s=getSelection(),r=s.getRangeAt(0);f.saved=r;s.removeAllRanges()})()"); await ctx.frames()
  const without = await ctx.page.screenshot({ clip })
  assert.ok(withSel.equals(without), "hidden selection is invisible")
}))

test("WB-101: 从右下往左上拖、拖出表格边缘、拖出再拖回原格", () => scenario(built, { mount: small() }, async ctx => {
  await dragCells(ctx, [1, 2], [-1, 0])
  assert.deepEqual(await rangeCells(ctx), rect(-1, 0, 1, 2))
  await clickCell(ctx, 0, 0)
  assert.deepEqual(await rangeCells(ctx), [], "a click ends the range")
  const far = await ctx.ev<{ x: number; y: number }>(`(()=>{const b=${tableSel()}.getBoundingClientRect();return {x:b.right+60,y:b.bottom+40}})()`)
  await dragCells(ctx, [0, 1], far)
  assert.deepEqual(await rangeCells(ctx), rect(0, 1, 1, 2), "stops at the outer row and column")
  await dragCells(ctx, [0, 0], [1, 1], [0, 0])
  assert.deepEqual(await rangeCells(ctx), ["0,0"], "dragging back gives a one-cell range")
}))

test("WB-102: 单元格工具：顺序、含表头时删除所选行禁用", () => scenario(built, { mount: small() }, async ctx => {
  await dragCells(ctx, [-1, 0], [0, 1])
  const c = await card(ctx)
  assert.equal(c.label, "单元格工具栏"); assert.equal(Math.round(c.rowHeight), 34)
  assert.deepEqual(c.tools, ["fmt-bold", "fmt-italic", "fmt-underline", "fmt-strike", "fmt-code", "fmt-highlight", "fmt-math", "fmt-clear", "align-left", "align-center", "align-right", "delete-row", "delete-col", "delete-table"])
  assert.equal(await ctx.ev(`${toolButton("delete-row")}.disabled`), true, "header in range")
  assert.equal(await ctx.ev(`${toolButton("delete-col")}.disabled`), false)
  await dragCells(ctx, [0, 0], [1, 2])
  assert.equal(await ctx.ev(`${toolButton("delete-row")}.disabled`), false)
  assert.equal(await ctx.ev(`${toolButton("delete-col")}.disabled`), true, "all columns selected")
  // phase 7: the AI row under the cell tools (same width and height).
}))

test("WB-103: 整体加粗 / 再点取消；原有加粗格不重复包裹；框选保留", () => scenario(built, { mount: small() }, async ctx => {
  await dragCells(ctx, [0, 0], [1, 1])
  await clickTool(ctx, "fmt-bold")
  assert.equal(await doc(ctx), withSmall("| 甲 | 乙 | 丙 |\n| --- | --- | --- |\n| **粗** | **二** | 三 |\n| **四** | **五** | 六 |"))
  assert.deepEqual(await rangeCells(ctx), rect(0, 0, 1, 1), "range kept")
  assert.equal(await ctx.ev(`${toolButton("fmt-bold")}.getAttribute('aria-pressed')`), "true")
  await clickTool(ctx, "fmt-bold")
  assert.equal(await doc(ctx), withSmall("| 甲 | 乙 | 丙 |\n| --- | --- | --- |\n| 粗 | 二 | 三 |\n| 四 | 五 | 六 |"))
  assert.equal(await ctx.ev(`${toolButton("fmt-bold")}.getAttribute('aria-pressed')`), "false")
  assert.deepEqual(await rangeCells(ctx), rect(0, 0, 1, 1))
}))

test("WB-104: 所选列居中（多列）；⌘Z 撤销", () => scenario(built, { mount: small() }, async ctx => {
  await dragCells(ctx, [0, 1], [1, 2])
  await clickTool(ctx, "align-center")
  assert.equal(await doc(ctx), withSmall(SMALL.replace("| --- | --- | --- |", "| --- | :---: | :---: |")))
  assert.equal(await ctx.ev(`${toolButton("align-center")}.classList.contains('on')`), true)
  await undoKey(ctx)
  assert.equal(await doc(ctx), SMALL_DOC)
}))

test("WB-105: Shift+点击、Shift+方向键扩展或收缩", () => scenario(built, { mount: small() }, async ctx => {
  await clickCell(ctx, 0, 0)
  await clickCell(ctx, 1, 2, { shift: true })
  assert.deepEqual(await rangeCells(ctx), rect(0, 0, 1, 2))
  await ctx.key("ArrowLeft", ["Shift"]); assert.deepEqual(await rangeCells(ctx), rect(0, 0, 1, 1))
  await ctx.key("ArrowUp", ["Shift"]); assert.deepEqual(await rangeCells(ctx), rect(0, 0, 0, 1))
  await ctx.key("ArrowUp", ["Shift"]); assert.deepEqual(await rangeCells(ctx), rect(-1, 0, 0, 1))
}))

test("WB-106: 退格 / Delete 清空所选格；⌘Z 恢复", () => scenario(built, { mount: small() }, async ctx => {
  for (const key of ["Backspace", "Delete"]) {
    await dragCells(ctx, [0, 1], [1, 2])
    await ctx.key(key)
    assert.equal(await doc(ctx), withSmall("| 甲 | 乙 | 丙 |\n| --- | --- | --- |\n| **粗** |  |  |\n| 四 |  |  |"), key)
    await undoKey(ctx)
    assert.equal(await doc(ctx), SMALL_DOC, key)
  }
}))

test("WB-107: Esc 取消框选，回到锚点格编辑，光标在格末", () => scenario(built, { mount: small() }, async ctx => {
  await dragCells(ctx, [0, 1], [1, 2])
  await ctx.key("Escape")
  assert.deepEqual(await rangeCells(ctx), [])
  assert.deepEqual(await active(ctx), [0, 1])
  assert.equal(await ctx.ev("getSelection().isCollapsed&&getSelection().anchorOffset===(getSelection().anchorNode.nodeType===3?getSelection().anchorNode.length:getSelection().anchorNode.childNodes.length)"), true)
  assert.equal(await doc(ctx), SMALL_DOC)
}))

test("WB-108: 格内 ⌘A 一次选格内文字、两次整表（快捷键与菜单各一次）", () => scenario(built, { mount: small() }, async ctx => {
  await clickCell(ctx, 0, 1)
  await ctx.key("a", ["Meta"])
  assert.equal(await ctx.ev("getSelection().toString()"), "二"); assert.deepEqual(await rangeCells(ctx), [])
  await ctx.key("a", ["Meta"])
  assert.deepEqual(await rangeCells(ctx), rect(-1, 0, 1, 2)); assert.equal(await ctx.ev(`${tableSel()}.classList.contains('whole')`), true)
  await clickCell(ctx, 1, 0)
  await menuCommand(ctx, "text.selectAll")
  assert.equal(await ctx.ev("getSelection().toString()"), "四"); assert.deepEqual(await rangeCells(ctx), [])
  await menuCommand(ctx, "text.selectAll")
  assert.deepEqual(await rangeCells(ctx), rect(-1, 0, 1, 2))
}))

test("WB-109: 框选态 ⌘Z 先取消框选再撤销", () => scenario(built, { mount: small() }, async ctx => {
  await clickCell(ctx, 0, 1, { end: true }); await ctx.insert("x"); await ctx.page.waitForTimeout(600)
  await dragCells(ctx, [0, 0], [1, 1])
  await undoKey(ctx)
  assert.deepEqual(await rangeCells(ctx), [])
  assert.equal(await doc(ctx), SMALL_DOC, "the undo ran too")
}))

test("WB-110: 窄编辑器单元格工具按顺序收进 ⋯，⋯ 中可用", () => scenario(built, { mount: small({ width: 330 }) }, async ctx => {
  await dragCells(ctx, [0, 0], [1, 1])
  const c = await card(ctx), order = ["fmt-math", "fmt-code", "fmt-underline", "fmt-highlight", "delete-col", "delete-row", "align-right", "align-center", "align-left"]
  assert.ok(c.folded.length > 0)
  assert.deepEqual([...c.folded].sort(), order.slice(0, c.folded.length).sort())
  const ed = await ctx.ev<{ left: number; right: number }>("(()=>{const r=f.view().dom.getBoundingClientRect();return {left:r.left,right:r.right}})()")
  assert.ok(c.left >= ed.left - 0.5 && c.right <= ed.right + 0.5)
  await clickTool(ctx, "fmt-code")
  // The bold cell keeps its bold: code goes inside it (code review phase 7 must-fix 3; before, `**粗**` became literal text).
  assert.equal(await doc(ctx), withSmall("| 甲 | 乙 | 丙 |\n| --- | --- | --- |\n| **`粗`** | `二` | 三 |\n| `四` | `五` | 六 |"))
  assert.deepEqual(await rangeCells(ctx), rect(0, 0, 1, 1))
}))

test("WB-111: 框选加粗、所选列居中、清空、粘贴后逐步 ⌘Z 恢复原文", () => scenario(built, { mount: small() }, async ctx => {
  await dragCells(ctx, [0, 1], [1, 2])
  await clickTool(ctx, "fmt-bold"); await clickTool(ctx, "align-center")
  await ctx.key("Backspace")
  await ctx.ev("f.clipboard='| 新甲 | 新乙 |\\n| --- | --- |'")
  await menuCommand(ctx, "text.paste"); await ctx.page.waitForTimeout(50); await ctx.frames()
  assert.match(await doc(ctx), /\| \*\*粗\*\* \| 新甲 \| 新乙 \|/)
  for (let i = 0; i < 4; i++) await undoKey(ctx)
  assert.equal(await doc(ctx), SMALL_DOC)
}))

/* ---------- §3.8 card placement (v23) ---------- */

const LONG_DOC = Array.from({ length: 6 }, (_, i) => `第${i + 1}段` + "文字".repeat(40)).join("\n\n") + "\n\n" + LONG_TABLE + "\n\n" + Array.from({ length: 8 }, (_, i) => `后${i + 1}段` + "文字".repeat(40)).join("\n\n")
const long = (p: Record<string, unknown> = {}) => harness({ value: LONG_DOC, height: 560, ...p })
const cellBox = (ctx: Ctx, r: number, c: number) => ctx.ev<{ top: number; bottom: number; left: number }>(`(()=>{const b=${cellSel(r, c)}.getBoundingClientRect();return {top:b.top,bottom:b.bottom,left:b.left}})()`)
const visible = (ctx: Ctx) => ctx.ev<{ top: number; bottom: number }>("(()=>{const b=f.view().scrollDOM.getBoundingClientRect();return {top:b.top,bottom:b.bottom}})()")
const scrollTo = async (ctx: Ctx, expr: string) => { await ctx.ev(`f.view().scrollDOM.scrollTop=${expr}`); await ctx.frames(); await ctx.frames() }
/** Scroll so the header is at `y` px below the visible top (negative: above it). */
const headerAt = (ctx: Ctx, y: number) => scrollTo(ctx, `f.view().scrollDOM.scrollTop+(${tableSel()}.rows[0].getBoundingClientRect().top-f.view().scrollDOM.getBoundingClientRect().top)-(${y})`)
async function focusCellNoScroll(ctx: Ctx, r: number, c: number) {
  const p = await ctx.ev<{ x: number; y: number }>(`(()=>{const b=${cellSel(r, c)}.getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2}})()`)
  await ctx.page.mouse.click(p.x, p.y); await ctx.frames(); await ctx.frames()
}

test("WB-148: 表头可见时选第 1、第 4 行：卡片在表格上方 6 px", () => scenario(built, { mount: long() }, async ctx => {
  await headerAt(ctx, 70)
  for (const r of [0, 3]) {
    await focusCellNoScroll(ctx, r, 1)
    const c = await card(ctx), top = await ctx.ev<number>(`${tableSel()}.getBoundingClientRect().top`)
    assert.equal(c.mode, "table", `row ${r}`); assert.ok(Math.abs(top - c.bottom - 6) <= 1.5, `row ${r} gap ${top - c.bottom}`)
  }
}))

test("WB-149 / WB-150: 选第 5 行卡片贴该格上方 6 px、左对齐、完全可见；↓ 换格随之移动", () => scenario(built, { mount: long() }, async ctx => {
  await headerAt(ctx, 70)
  await focusCellNoScroll(ctx, 4, 1)
  let c = await card(ctx), cell = await cellBox(ctx, 4, 1), v = await visible(ctx)
  assert.equal(c.mode, "above-cell")
  assert.ok(Math.abs(cell.top - c.bottom - 6) <= 1.5, `gap ${cell.top - c.bottom}`); assert.ok(Math.abs(c.left - cell.left) <= 1)
  assert.ok(c.top >= v.top && c.bottom <= v.bottom, "fully visible")
  await ctx.key("ArrowDown"); await ctx.frames()
  assert.deepEqual(await active(ctx), [5, 1])
  c = await card(ctx); cell = await cellBox(ctx, 5, 1)
  assert.ok(Math.abs(cell.top - c.bottom - 6) <= 1.5, `after ↓ gap ${cell.top - c.bottom}`)
}))

test("WB-151 / WB-152 / WB-153: 表头离开视野时贴所选格（上方无空间则下方）；回到表头可见回表格上方", () => scenario(built, { mount: long() }, async ctx => {
  await headerAt(ctx, -60)
  await focusCellNoScroll(ctx, 1, 1)
  let c = await card(ctx), cell = await cellBox(ctx, 1, 1)
  assert.notEqual(c.mode, "table")
  if (c.mode === "above-cell") assert.ok(Math.abs(cell.top - c.bottom - 6) <= 1.5)
  else assert.ok(Math.abs(c.top - cell.bottom - 6) <= 1.5)
  // Card above the table, then the header scrolls out: the card moves to the cell (below it when there is no room above).
  await headerAt(ctx, 70); await focusCellNoScroll(ctx, 0, 1)
  assert.equal((await card(ctx)).mode, "table")
  await headerAt(ctx, -40); await ctx.page.waitForTimeout(50); await ctx.frames()
  c = await card(ctx); cell = await cellBox(ctx, 0, 1)
  assert.equal(c.mode, "below-cell", "row 0 right under the edge: no room above")
  assert.ok(Math.abs(c.top - cell.bottom - 6) <= 1.5, `gap ${c.top - cell.bottom}`)
  await headerAt(ctx, 70); await ctx.page.waitForTimeout(50); await ctx.frames()
  assert.equal((await card(ctx)).mode, "table", "back above the table")
}))

test("WB-154: 框选第 6–8 行：单元格卡片在第 6 行正上方", () => scenario(built, { mount: long() }, async ctx => {
  await headerAt(ctx, 70)
  const a = await ctx.ev<{ x: number; y: number }>(`(()=>{const b=${cellSel(5, 0)}.getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2}})()`)
  const b = await ctx.ev<{ x: number; y: number }>(`(()=>{const b=${cellSel(7, 1)}.getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2}})()`)
  await ctx.page.mouse.move(a.x, a.y); await ctx.page.mouse.down(); await ctx.page.mouse.move(b.x, b.y, { steps: 6 }); await ctx.page.mouse.up(); await ctx.frames(); await ctx.frames()
  assert.deepEqual(await rangeCells(ctx), rect(5, 0, 7, 1))
  const c = await card(ctx), cell = await cellBox(ctx, 5, 0)
  assert.equal(c.label, "单元格工具栏"); assert.equal(c.mode, "above-cell")
  assert.ok(Math.abs(cell.top - c.bottom - 6) <= 1.5); assert.ok(Math.abs(c.left - cell.left) <= 1)
}))

test("WB-155: 窄编辑器、选最右列格：卡片不超出编辑器", () => scenario(built, { mount: long({ width: 360 }) }, async ctx => {
  await headerAt(ctx, 70)
  await ctx.ev(`${cellSel(5, 3)}.scrollIntoView({block:'nearest',inline:'nearest'})`)
  await focusCellNoScroll(ctx, 5, 3)
  const c = await card(ctx), ed = await ctx.ev<{ left: number; right: number }>("(()=>{const r=f.view().dom.getBoundingClientRect();return {left:r.left,right:r.right}})()")
  assert.ok(c.shown)
  assert.ok(c.left >= ed.left + 2.5 && c.right <= ed.right - 2.5, JSON.stringify({ c, ed }))
}))

/* ---------- code review 8+3: cell source fidelity, undo focus, paste step, refit on resize ---------- */

/** Cells the old DOM → Markdown rewrite changed (review 8+3 M1 table and probe4). */
const M1_CELLS = ["\\*注\\*", "``a`b``", "`` `a` ``", "[x](<a b>)", "[x](./a.md)", "[x](mailto:a@b.c)", "&lt;u&gt;x&lt;/u&gt;", "<b>粗</b>", "<https://a.b>", "a_b_c", "**粗**和*斜*", "1\\. 不是列表", "$x$", "a\\|b"]
const M1_TABLE = ["| 源 | 尾 |", "| --- | --- |", ...M1_CELLS.map((md, i) => `| ${md} | 尾${i} |`)].join("\n")
const M1_DOC = "前文。\n\n" + M1_TABLE + "\n\n后文。"
const cellSource = (source: string, row: number) => source.split("\n")[row + 4].replace(/^\| /, "").replace(/ \| 尾\d+ \|$/, "")

test("WB-82b（代码审核 8+3 M1）：转义、代码、链接、实体格内键入，源码只多出键入的字；退格后恢复原文", () => scenario(built, { mount: harness({ value: M1_DOC, height: 900 }) }, async ctx => {
  for (let i = 0; i < M1_CELLS.length; i++) {
    await clickCell(ctx, i, 0, { end: true })
    await ctx.ev("document.activeElement.__probe=1")
    await ctx.insert("甲"); await ctx.insert("乙")
    const typed = cellSource(await doc(ctx), i)
    assert.ok(typed.includes("甲乙"), `${M1_CELLS[i]} → ${typed}`)
    assert.equal(typed.replace("甲乙", ""), M1_CELLS[i], `only the typed characters are added: ${typed}`)
    assert.equal(await ctx.ev("document.activeElement.__probe"), 1, "same cell element (DOM kept)")
    await ctx.key("Backspace"); await ctx.key("Backspace")
    assert.equal(await doc(ctx), M1_DOC, `backspace restores ${M1_CELLS[i]}`)
  }
  // Typed Markdown characters stay text (probe P3): the cell source renders without emphasis.
  await clickCell(ctx, 0, 1, { end: true }); for (const ch of "2*3*4") await ctx.insert(ch)
  const cell = (await doc(ctx)).split("\n")[4].split(" | ")[1].replace(/ \|$/, "")
  assert.equal(await ctx.ev(`f.cellHtml(${JSON.stringify(cell)})`), "尾02*3*4", cell)
  // Deleting all text of a formatted cell leaves it empty (no `****`).
  await clickCell(ctx, 10, 0); await ctx.key("a", ["Meta"]); await ctx.key("Backspace")
  assert.equal(cellSource(await doc(ctx), 10), "", "the marks go with the text")
}))

test("WB-88b（代码审核 8+3 建议 4）：撤销末行「下方插入行」后焦点回到原格；格内撤销后光标在撤销处", () => scenario(built, { mount: small() }, async ctx => {
  await clickCell(ctx, 1, 1)
  await clickTool(ctx, "row-below")
  assert.deepEqual(await active(ctx), [2, 1])
  await undoKey(ctx); await ctx.frames()
  assert.equal(await doc(ctx), SMALL_DOC)
  assert.deepEqual(await active(ctx), [1, 1], "the removed row's cell is clamped to the nearest existing one (probe P7)")
  await clickCell(ctx, 1, 0); await ctx.key("Home"); await ctx.insert("x")
  assert.match(await doc(ctx), /\| x四 \|/)
  await undoKey(ctx); await ctx.frames()
  assert.equal(await doc(ctx), SMALL_DOC)
  assert.deepEqual(await active(ctx), [1, 0])
  const caret = await ctx.ev<number>("(()=>{const s=getSelection(),r=document.createRange();r.selectNodeContents(document.activeElement);r.setEnd(s.anchorNode,s.anchorOffset);return r.toString().length})()")
  assert.equal(caret, 0, "caret where the undone text was, not at the cell end (probe P9)")
}))

test("WB-124b（代码审核 8+3 建议 5）：格内粘贴普通文字是单独的撤销步骤，不与前后键入合并", () => scenario(built, { mount: small() }, async ctx => {
  await clickCell(ctx, 0, 1, { end: true }); await ctx.insert("x")
  await ctx.ev("f.clipboard='贴'"); await menuCommand(ctx, "text.paste"); await ctx.page.waitForTimeout(30)
  assert.equal(await doc(ctx), withSmall(SMALL.replace("| 二 |", "| 二x贴 |")))
  await undoKey(ctx); await ctx.frames()
  assert.equal(await doc(ctx), withSmall(SMALL.replace("| 二 |", "| 二x |")), "the paste alone is undone")
  await undoKey(ctx); await ctx.frames()
  assert.equal(await doc(ctx), SMALL_DOC)
}))

test("WB-89b（代码审核 8+3 建议 7）：编辑器变窄、变宽时卡片重新收纳", () => scenario(built, { mount: small() }, async ctx => {
  await clickCell(ctx, 0, 0)
  assert.equal((await card(ctx)).folded.length, 0, "wide: nothing folded")
  await ctx.ev("document.getElementById('panel').style.width='330px'"); await ctx.page.waitForTimeout(50); await ctx.frames(); await ctx.frames()
  let c = await card(ctx)
  const ed = await ctx.ev<{ left: number; right: number }>("(()=>{const r=f.view().dom.getBoundingClientRect();return {left:r.left,right:r.right}})()")
  assert.ok(c.folded.length > 0, "narrowed: tools fold into ⋯")
  assert.ok(c.left >= ed.left - 0.5 && c.right <= ed.right + 0.5, JSON.stringify({ c, ed }))
  await ctx.ev("document.getElementById('panel').style.width='900px'"); await ctx.page.waitForTimeout(50); await ctx.frames(); await ctx.frames()
  c = await card(ctx)
  assert.equal(c.folded.length, 0, "widened again: unfolded")
}))

/* ---------- phase 7: the AI row of the table card, the cell text card (WB-140–WB-146) ---------- */
const AI = { ai: { novelId: "novel-1", kind: "world" } }
const NAMES = "| 名称 | 说明 |\n| --- | --- |\n| 天衡宗门 | 北境雪原之地 |\n| 玄水阁 | 中州 |"
const NAMES_DOC = "前文。\n\n" + NAMES + "\n\n后文。"
/** Real mouse drag inside a cell from rendered character i to j (exclusive). */
async function dragText(ctx: Ctx, r: number, c: number, i: number, j: number) {
  const pts = await ctx.ev<{ a: { x: number; y: number }; b: { x: number; y: number } }>(`(()=>{const e=${cellSel(r, c)};return {a:f.charPoint(e,${i},'left'),b:f.charPoint(e,${j},'right')}})()`)
  await ctx.page.mouse.move(pts.a.x, pts.a.y); await ctx.page.mouse.down()
  await ctx.page.mouse.move(pts.b.x, pts.b.y, { steps: 5 }); await ctx.page.mouse.up(); await ctx.frames()
  await until(ctx, "f.card()?.variant==='cell'", "cell text card")
}
const cellLine = async (ctx: Ctx, needle: string) => (await doc(ctx)).split("\n").find(l => l.includes(needle)) ?? ""

test("WB-81b: 表格卡片下行为 AI 工具栏：两层同宽、同高 34 px、首尾对齐", () => scenario(built, { mount: harness({ value: SMALL_DOC, live: AI }) }, async ctx => {
  await clickCell(ctx, 0, 1)
  const g = await ctx.ev<{ tools: DOMRect; ai: DOMRect; first: [number, number]; last: [number, number]; labels: string[] }>(`(()=>{const b=document.querySelector('.cm-md-table-bar'),t=b.querySelector('.cm-md-table-tools'),a=b.querySelector('.sai-toolbar');
    const tb=[...t.children].filter(e=>e.matches('button')&&e.getClientRects().length),ab=[...a.querySelectorAll('button')].filter(e=>e.getClientRects().length);
    return {tools:t.getBoundingClientRect().toJSON(),ai:a.getBoundingClientRect().toJSON(),first:[tb[0].getBoundingClientRect().left,ab[0].getBoundingClientRect().left],last:[tb.at(-1).getBoundingClientRect().right,ab.at(-1).getBoundingClientRect().right],labels:ab.map(x=>(x.getAttribute('aria-label')||x.textContent).trim())}})()`)
  assert.deepEqual(g.labels, ["输入修改要求", "润色", "扩写", "续写", "更多 AI 修改"])
  assert.ok(Math.abs(g.tools.width - g.ai.width) <= 1, `same width ${g.tools.width} / ${g.ai.width}`)
  assert.ok(Math.abs(g.tools.height - 34) <= 0.5 && Math.abs(g.ai.height - 34) <= 0.5)
  assert.ok(Math.abs(g.first[0] - g.first[1]) <= 1.5 && Math.abs(g.last[0] - g.last[1]) <= 1.5, JSON.stringify(g))
}))

test("WB-140: 格内拖选 / 双击 / 一次 ⌘A 选中文字：文字下方弹出两层卡片（9 个行内工具）；表格卡片隐藏", () => scenario(built, { mount: harness({ value: NAMES_DOC, live: AI }) }, async ctx => {
  await clickCell(ctx, 0, 1)
  await dragText(ctx, 0, 1, 2, 4)
  const c = (await selectionCard(ctx))!
  assert.deepEqual(c.fmt!.labels, ["粗体", "斜体", "下划线", "删除线", "行内代码", "高亮", "链接", "行内公式", "清除格式"])
  assert.ok(Math.abs(c.fmt!.box.width - c.ai.box.width) <= 1 && Math.abs(c.fmt!.box.height - 34) <= 0.5)
  assert.ok(Math.abs(c.fmt!.last.right - c.ai.last.right) <= 1.5, "清除格式 right-aligned with ⋯")
  assert.ok(Math.max(...c.fmt!.gaps.slice(0, -1)) <= 6, `compact spacing (${c.fmt!.gaps}; 清除格式 is pushed right)`)
  const text = await ctx.ev<{ left: number; bottom: number }>(`(()=>{const r=getSelection().getRangeAt(0).getClientRects()[0];return {left:r.left,bottom:r.bottom}})()`)
  assert.ok(c.box.top - text.bottom >= 0 && c.box.top - text.bottom < 12, `under the text (${c.box.top - text.bottom})`)
  assert.ok(Math.abs(c.box.left - text.left) <= 12, "left-aligned with the text")
  assert.equal((await card(ctx)).shown, false, "table card hidden")
  // Double-click and ⌘A once also show it.
  await clickCell(ctx, 1, 0)
  await until(ctx, "!f.card()", "closed by the click")
  const p = await cellPoint(ctx, 1, 0)
  await ctx.page.mouse.dblclick(p.x, p.y)
  await until(ctx, "f.card()?.variant==='cell'", "double-click")
  await clickCell(ctx, 0, 0)
  await until(ctx, "!f.card()", "closed")
  await ctx.key("a", ["Meta"])
  await until(ctx, "f.card()?.variant==='cell'", "first ⌘A")
  assert.equal(await ctx.ev("getSelection().toString()"), "天衡宗门")
}))

test("WB-141 / WB-143 / WB-146: 粗体 → 高亮 → 再点粗体只作用于所选文字、可叠加、卡片与选区保留；清除格式；⌘Z 逐步撤销", () => scenario(built, { mount: harness({ value: NAMES_DOC, live: AI }) }, async ctx => {
  await clickCell(ctx, 0, 1)
  await dragText(ctx, 0, 1, 2, 4)
  await clickCard(ctx, "粗体")
  assert.equal(await cellLine(ctx, "北境"), "| 天衡宗门 | 北境**雪原**之地 |")
  assert.equal(await ctx.ev("getSelection().toString()"), "雪原", "selection kept")
  assert.ok((await selectionCard(ctx))!.fmt!.pressed.includes("bold"))
  await clickCard(ctx, "高亮")
  const stacked = await cellLine(ctx, "北境")
  assert.ok(/\*\*/.test(stacked) && /==/.test(stacked), stacked)
  assert.deepEqual(((await selectionCard(ctx))!.fmt!.pressed).sort(), ["bold", "highlight"])
  await clickCard(ctx, "粗体")
  assert.equal(await cellLine(ctx, "北境"), "| 天衡宗门 | 北境==雪原==之地 |", "bold off, highlight kept")
  assert.equal(await ctx.ev(`${cellSel(0, 1)}.innerHTML`), "北境<mark>雪原</mark>之地")
  await clickCard(ctx, "斜体")
  await clickCard(ctx, "清除格式")
  assert.equal(await cellLine(ctx, "北境"), "| 天衡宗门 | 北境雪原之地 |")
  assert.ok(await selectionCard(ctx), "card stays")
  await ctx.key("z", ["Meta"])
  assert.ok((await cellLine(ctx, "北境")).includes("=="), "⌘Z: the formats come back step by step")
  for (let i = 0; i < 6; i++) await ctx.key("z", ["Meta"])
  assert.equal(await doc(ctx), NAMES_DOC)
}))

test("WB-142: 格内链接：同宽地址行；写入 [文字](url) 并在格内渲染为链接；按下", () => scenario(built, { mount: harness({ value: NAMES_DOC, live: AI }) }, async ctx => {
  await clickCell(ctx, 0, 1)
  await dragText(ctx, 0, 1, 2, 4)
  const width = (await selectionCard(ctx))!.box.width
  await clickCard(ctx, "链接")
  assert.ok(Math.abs((await ctx.ev<number>("document.querySelector('.selection-ai-linkbox').getBoundingClientRect().width")) - width) <= 1)
  await ctx.insert("https://example.com"); await ctx.key("Enter")
  await until(ctx, "f.card()?.variant==='cell'", "card back")
  assert.equal(await cellLine(ctx, "北境"), "| 天衡宗门 | 北境[雪原](https://example.com)之地 |")
  assert.equal(await ctx.ev(`${cellSel(0, 1)}.querySelector('a')?.getAttribute('href')`), "https://example.com")
  assert.ok((await selectionCard(ctx))!.fmt!.pressed.includes("link"))
}))

test("WB-144 / WB-145: 点击其他格文字卡片收起、表格卡片回来；第二次 ⌘A 整表框选、单元格工具出现", () => scenario(built, { mount: harness({ value: NAMES_DOC, live: AI }) }, async ctx => {
  await clickCell(ctx, 0, 1)
  await dragText(ctx, 0, 1, 2, 4)
  await clickCell(ctx, 1, 0)
  await until(ctx, "!f.card()", "text card closed")
  assert.equal((await card(ctx)).shown, true, "table card back")
  await ctx.key("a", ["Meta"])
  await until(ctx, "f.card()?.variant==='cell'", "first ⌘A")
  await ctx.key("a", ["Meta"])
  await until(ctx, "!f.card()", "second ⌘A closes the text card")
  assert.deepEqual(await rangeCells(ctx), rect(-1, 0, 1, 1), "whole table range")
  const c = await card(ctx)
  assert.equal(c.shown, true); assert.equal(c.label, "单元格工具栏")
}))

// Review S6 (P03c): one insertText "格甲\n格乙" in a cell came out as 「格乙 格甲」 (the browser split the cell's DOM).
// A cell holds one line (README v11: other pasted text goes into the cell as one line): line breaks become a space, as
// for paste and drop, both for a cancelable insertText and for an input method composition.
test("WB-82d（审核 S6）: 单元格内一次提交多行文字（insertText / 输入法组合）：顺序不变，换行变为空格，一次撤销", () => scenario(built, { mount: small() }, async ctx => {
  await clickCell(ctx, 1, 0, { end: true })
  await ctx.insert("格甲\n格乙"); await ctx.frames()
  assert.equal(await ctx.ev(`${cellSel(1, 0)}.textContent`), "四格甲 格乙")
  assert.equal(await doc(ctx), withSmall(SMALL.replace("| 四 |", "| 四格甲 格乙 |")))
  assert.deepEqual(await active(ctx), [1, 0], "focus stays in the cell")
  await undoKey(ctx)
  assert.equal(await doc(ctx), SMALL_DOC, "one undo step")
  await clickCell(ctx, 1, 1, { end: true })
  await ctx.cdp.send("Input.imeSetComposition", { text: "ge", selectionStart: 2, selectionEnd: 2 }); await ctx.frames()
  await ctx.insert("组一\n组二"); await ctx.page.waitForTimeout(100)
  assert.equal(await ctx.ev(`${cellSel(1, 1)}.textContent`), "五组一 组二")
  assert.equal(await doc(ctx), withSmall(SMALL.replace("| 五 |", "| 五组一 组二 |")))
  assert.deepEqual(await active(ctx), [1, 1])
}))

// docs/641 (STW-B09): the cell text card keeps one width and leaves a narrow editor instead of being squeezed.
test("STW-B09: 窄编辑器里的格内文字卡片：9 个工具全在、宽度恒定、放不下时超出编辑器但完整可见", async () => {
  let reference = 0
  for (const width of [340, 900]) {
    await scenario(built, { mount: harness({ value: NAMES_DOC, live: AI, width }) }, async ctx => {
      await clickCell(ctx, 0, 1)
      await dragText(ctx, 0, 1, 2, 4)
      const c = (await selectionCard(ctx))!
      assert.deepEqual(c.fmt!.labels, ["粗体", "斜体", "下划线", "删除线", "行内代码", "高亮", "链接", "行内公式", "清除格式"], width + "px")
      if (!reference) reference = c.box.width
      assert.ok(Math.abs(c.box.width - reference) <= 1, width + "px: 宽度恒定 (" + c.box.width + " / " + reference + ")")
      const root = await ctx.ev<{ left: number; right: number; width: number }>("(()=>{const r=document.querySelector('.desktop-markdown-editor').getBoundingClientRect();return {left:r.left,right:r.right,width:r.width}})()")
      if (root.width < c.box.width + 16) {
        assert.ok(c.box.left < root.left - 0.5 || c.box.right > root.right + 0.5, width + "px: 超出编辑器")
        assert.ok(c.box.left >= 8 && c.box.right <= (await ctx.ev<number>("innerWidth")) - 8, width + "px: 在 App 视口内")
        const visible = await ctx.ev<boolean>("(()=>{const c=document.querySelector('.selection-ai-card'),r=c.getBoundingClientRect();const pts=[[r.left+10,r.top+10],[r.right-10,r.top+10],[r.left+10,r.bottom-10],[r.right-10,r.bottom-10],[r.left+r.width/2,r.top+10],[r.left+r.width/2,r.bottom-10],[r.left+10,r.top+r.height/2],[r.right-10,r.top+r.height/2]];return pts.every(function(p){const e=document.elementFromPoint(p[0],p[1]);return !!e&&(e===c||c.contains(e))})})()")
        assert.ok(visible, width + "px: 完整可见")
      }
    })
  }
})
