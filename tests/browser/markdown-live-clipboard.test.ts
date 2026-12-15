import test from "node:test"
import assert from "node:assert/strict"
import { bundle, clickAt, HARNESS, scenario, useBrowser, type Ctx } from "../helpers/markdown-live-fixture"
import { active, cellPoint, cellSel, clickCell, doc, dragCells, menuCommand, rangeCells, rect, SMALL, SMALL_DOC, tableSel } from "../helpers/markdown-live-table"

// docs/630 test cases §3.7 (WB-120–WB-136; phase 3 + 8). Every case runs through the three paths: the CDP key
// (DesktopCommandController's real key handling), the menu command (`desktop:command`, the renderer half of the native
// menu) and the right-click self-drawn text menu (real right click -> click the menu item / DOM state). WB-130 (text
// inside comment bubbles / diagram buttons) waits for those widgets (phases 4, 6). Browser-simulation evidence only.
const built = bundle("markdown-live-clipboard", HARNESS + String.raw`
import {registerTextQuoteTarget,formatTextQuote} from './src/lib/desktop/text-quote-target';
f.quotes=[];f.formatTextQuote=formatTextQuote;
registerTextQuoteTarget({identity:()=>'chat',available:()=>true,append:(text)=>{f.quotes.push(text)}});
// 文本菜单宿主由共享夹具随控制器一起挂载。
`)
useBrowser()
const harness = (p: Record<string, unknown>) => `window.f.harness(${JSON.stringify(p)})`
const small = (p: Record<string, unknown> = {}) => harness({ value: SMALL_DOC, ...p })
const withSmall = (source: string) => SMALL_DOC.replace(SMALL, source)

type Path = "key" | "menu" | "context"
const PATHS: Path[] = ["key", "menu", "context"]
const KEYS: Record<string, [string, string[]]> = { "text.copy": ["c", ["Meta"]], "text.cut": ["x", ["Meta"]], "text.paste": ["v", ["Meta"]], "text.pastePlain": ["v", ["Meta", "Shift"]], "text.undo": ["z", ["Meta"]], "text.redo": ["z", ["Meta", "Shift"]], "text.selectAll": ["a", ["Meta"]] }
interface MenuRequest { kind: string; commands: Record<string, boolean> }
const MENU_LABELS: Record<string, string> = { "text.quote": "引用到对话", "text.undo": "撤销", "text.redo": "重做", "text.cut": "剪切", "text.copy": "复制", "text.paste": "粘贴", "text.pastePlain": "粘贴为纯文本", "text.delete": "删除", "text.selectAll": "全选" }
const LABEL_COMMANDS = new Map(Object.entries(MENU_LABELS).map(([id, label]) => [label, id]))
const menuPanel = (ctx: Ctx) => ctx.page.locator('[data-text-context-menu="true"]:not([data-submenu="true"])')
const menuItem = (ctx: Ctx, label: string) => menuPanel(ctx).locator(".ui-menu-item", { has: ctx.page.locator(".ui-menu-text", { hasText: new RegExp("^" + label + "$") }) }).first()
/** Reads kind and per-command availability from the open self-drawn menu DOM. */
async function readMenu(ctx: Ctx): Promise<MenuRequest> {
  const panel = menuPanel(ctx); await panel.waitFor(); await ctx.frames()
  const commands: Record<string, boolean> = Object.fromEntries(Object.keys(MENU_LABELS).map(id => [id, false]))
  let history = false
  for (const item of await panel.locator(".ui-menu-item").all()) {
    const label = ((await item.locator(".ui-menu-text").first().textContent()) ?? "").trim()
    if (label === "撤销" || label === "重做") history = true
    const id = LABEL_COMMANDS.get(label); if (id) commands[id] = (await item.getAttribute("data-disabled")) === null
  }
  return { kind: history ? "editor" : "preview", commands }
}
/** Right click at a point; returns the open self-drawn menu state (the menu stays open until `choose`). */
async function rightClick(ctx: Ctx, at: { x: number; y: number }) {
  await ctx.page.mouse.click(at.x, at.y, { button: "right" }); await ctx.frames()
  return readMenu(ctx)
}
const choose = async (ctx: Ctx, id: string | null) => {
  const panel = menuPanel(ctx)
  if (id === null) { if (await panel.count()) { await ctx.page.keyboard.press("Escape"); await panel.waitFor({ state: "detached" }); await ctx.page.waitForTimeout(30); await ctx.frames() } return }
  const item = menuItem(ctx, MENU_LABELS[id] ?? id)
  assert.equal(await item.getAttribute("data-disabled"), null, "menu item must be enabled: " + id)
  await item.click(); await panel.waitFor({ state: "detached" }); await ctx.page.waitForTimeout(30); await ctx.frames()
}
/** Runs a text command through one path. `at`: right-click point (inside the selection / range). */
async function via(ctx: Ctx, path: Path, id: string, at?: () => Promise<{ x: number; y: number }>) {
  if (path === "key") { const [k, mods] = KEYS[id]; await ctx.key(k, mods); await ctx.page.waitForTimeout(30); await ctx.frames(); return null }
  if (path === "menu") { await menuCommand(ctx, id); return null }
  const request = await rightClick(ctx, await at!())
  await choose(ctx, id)
  return request
}
const cellCenter = (ctx: Ctx, r: number, c: number) => () => cellPoint(ctx, r, c)
const lastWrite = (ctx: Ctx) => ctx.ev<{ text: string; html?: string } | string>("f.clipboardWrites.at(-1)")
const docEnd = (ctx: Ctx) => ctx.ev<number>("f.view().state.doc.length")
const tables = (ctx: Ctx) => ctx.ev<number>("document.querySelectorAll('.cm-md-table').length")
const textAt = (ctx: Ctx, pos: number) => ctx.ev<{ x: number; y: number }>(`(()=>{const r=f.view().coordsAtPos(${pos});return {x:r.left+1,y:(r.top+r.bottom)/2}})()`)

const SHAPES: { name: string; from: [number, number]; to: [number, number]; back?: [number, number]; copied: string }[] = [
  { name: "含表头 2×2", from: [-1, 0], to: [0, 1], copied: "| 甲 | 乙 |\n| --- | --- |\n| **粗** | 二 |" },
  { name: "不含表头中间区", from: [0, 1], to: [1, 2], copied: "| 二 | 三 |\n| --- | --- |\n| 五 | 六 |" },
  { name: "单行", from: [0, 0], to: [0, 2], copied: "| **粗** | 二 | 三 |\n| --- | --- | --- |" },
  { name: "单列", from: [-1, 1], to: [1, 1], copied: "| 乙 |\n| --- |\n| 二 |\n| 五 |" },
  { name: "单格", from: [1, 1], to: [1, 2], back: [1, 1], copied: "| 五 |\n| --- |" },
]

test("WB-120: 框选五种形状复制（三条路径）：独立 Markdown 表格 + HTML；粘贴到段落末尾成第二张表；⌘Z 恢复", () => scenario(built, { mount: small() }, async ctx => {
  for (const shape of SHAPES) {
    for (const path of PATHS) {
      await dragCells(ctx, shape.from, shape.to, shape.back)
      const range = await rangeCells(ctx)
      const request = await via(ctx, path, "text.copy", cellCenter(ctx, shape.from[0], shape.from[1]))
      if (request) {
        assert.equal(request.kind, "editor"); assert.equal(request.commands["text.copy"], true)
        assert.deepEqual(await rangeCells(ctx), range, "the range stays while the menu is open")
      }
      const w = await lastWrite(ctx)
      assert.equal(typeof w, "object", `${shape.name} ${path}: writeClipboardContent`)
      assert.equal((w as { text: string }).text, shape.copied, `${shape.name} ${path}`)
      assert.match((w as { html: string }).html, /^<table><thead><tr><th>/)
    }
    // Paste at the end of the last paragraph: a second rendered table whose source is the copy; the first row is its header.
    await clickAt(ctx.page, await docEnd(ctx), 0, "right")
    await ctx.key("v", ["Meta"]); await ctx.page.waitForTimeout(30); await ctx.frames()
    assert.equal(await doc(ctx), SMALL_DOC + "\n\n" + shape.copied + "\n", shape.name)
    assert.equal(await tables(ctx), 2)
    assert.equal(await ctx.ev(`${tableSel(1)}.rows[0].cells[0].tagName`), "TH")
    await ctx.key("z", ["Meta"]); await ctx.frames()
    assert.equal(await doc(ctx), SMALL_DOC, `${shape.name}: ⌘Z`)
  }
}))

test("WB-121: 整表复制（含居中列）粘贴：第二张表逐格一致，居中列也居中；⌘Z 后只剩原表", () => scenario(built, { mount: small({ value: withSmall(SMALL.replace("| --- | --- | --- |", "| --- | :---: | --- |")) }) }, async ctx => {
  const original = await doc(ctx)
  await clickCell(ctx, 0, 0); await ctx.key("a", ["Meta"]); await ctx.key("a", ["Meta"])
  assert.deepEqual(await rangeCells(ctx), rect(-1, 0, 1, 2))
  await ctx.key("c", ["Meta"]); await ctx.page.waitForTimeout(30)
  await clickAt(ctx.page, await docEnd(ctx), 0, "right"); await ctx.key("v", ["Meta"]); await ctx.page.waitForTimeout(30); await ctx.frames()
  assert.equal(await tables(ctx), 2)
  const cells = (t: number) => ctx.ev<string[]>(`[...${tableSel(t)}.querySelectorAll('th,td')].map(c=>c.innerHTML+'@'+c.style.textAlign)`)
  assert.deepEqual(await cells(1), await cells(0))
  assert.equal(await ctx.ev(`${tableSel(1)}.rows[1].cells[1].style.textAlign`), "center")
  await ctx.key("z", ["Meta"]); await ctx.frames()
  assert.equal(await doc(ctx), original); assert.equal(await tables(ctx), 1)
}))

test("WB-122: 段落中间粘贴表格（三条路径）：单独成块、前后文字保留、立即渲染", () => scenario(built, { mount: small() }, async ctx => {
  const table = "| 新 | 表 |\n| --- | --- |\n| 1 | 2 |"
  for (const path of PATHS) {
    await ctx.ev(`f.clipboard=${JSON.stringify(table)}`)
    await clickAt(ctx.page, 2, 0, "left")
    await via(ctx, path, "text.paste", () => textAt(ctx, 2))
    assert.equal(await doc(ctx), "前文\n\n" + table + "\n\n一段。\n\n" + SMALL + "\n\n后文一段。", path)
    assert.equal(await tables(ctx), 2)
    assert.equal(await ctx.ev(`${tableSel(0)}.rows[1].cells[1].textContent`), "2", "rendered at once")
    await ctx.key("z", ["Meta"]); await ctx.frames()
    assert.equal(await doc(ctx), SMALL_DOC, `${path}: ⌘Z`)
  }
}))

test("WB-123: 粘贴到单元格（三条路径）：从该格/框选左上角逐格填入、行列不足扩展、保持框选、不嵌套；⌘Z 恢复", () => scenario(built, { mount: small() }, async ctx => {
  const pasted = "| x1 | x2 |\n| --- | --- |\n| y1 | y2 |"
  for (const path of PATHS) {
    await ctx.ev(`f.clipboard=${JSON.stringify(pasted)}`)
    await clickCell(ctx, 1, 2)
    await via(ctx, path, "text.paste", cellCenter(ctx, 1, 2))
    assert.equal(await doc(ctx), withSmall("| 甲 | 乙 | 丙 |  |\n| --- | --- | --- | --- |\n| **粗** | 二 | 三 |  |\n| 四 | 五 | x1 | x2 |\n|  |  | y1 | y2 |"), `${path}: extends rows and columns`)
    assert.deepEqual(await rangeCells(ctx), rect(1, 2, 2, 3), `${path}: the pasted area is range-selected`)
    assert.equal(await tables(ctx), 1, "no nested table")
    await ctx.key("z", ["Meta"]); await ctx.frames()
    assert.equal(await doc(ctx), SMALL_DOC, `${path}: ⌘Z`)
  }
  // Into a range: from its top-left cell.
  await ctx.ev(`f.clipboard=${JSON.stringify(pasted)}`)
  await dragCells(ctx, [0, 0], [1, 1])
  await via(ctx, "menu", "text.paste")
  assert.equal(await doc(ctx), withSmall("| 甲 | 乙 | 丙 |\n| --- | --- | --- |\n| x1 | x2 | 三 |\n| y1 | y2 | 六 |"))
  assert.deepEqual(await rangeCells(ctx), rect(0, 0, 1, 1))
}))

test("WB-124: 普通多行文字粘贴到单元格合并为一行（三条路径）", () => scenario(built, { mount: small() }, async ctx => {
  for (const path of PATHS) {
    await ctx.ev("f.clipboard='第一行\\n第二行\\r\\n第三行'")
    await clickCell(ctx, 0, 1, { end: true })
    await via(ctx, path, "text.paste", cellCenter(ctx, 0, 1))
    assert.equal(await doc(ctx), withSmall(SMALL.replace("| 二 |", "| 二第一行 第二行 第三行 |")), path)
    assert.deepEqual(await active(ctx), [0, 1])
    await ctx.key("z", ["Meta"]); await ctx.frames()
    assert.equal(await doc(ctx), SMALL_DOC, `${path}: ⌘Z`)
  }
}))

test("WB-125: 剪切框选（三条路径）：剪贴板为独立表格，所选格清空", () => scenario(built, { mount: small() }, async ctx => {
  for (const path of PATHS) {
    await dragCells(ctx, [0, 1], [1, 2])
    await via(ctx, path, "text.cut", cellCenter(ctx, 1, 2))
    assert.equal(((await lastWrite(ctx)) as { text: string }).text, "| 二 | 三 |\n| --- | --- |\n| 五 | 六 |", path)
    assert.equal(await doc(ctx), withSmall("| 甲 | 乙 | 丙 |\n| --- | --- | --- |\n| **粗** |  |  |\n| 四 |  |  |"), path)
    await ctx.key("z", ["Meta"]); await ctx.frames()
    assert.equal(await doc(ctx), SMALL_DOC, `${path}: ⌘Z`)
  }
}))

test("WB-126: 正文选区复制为 Markdown 源码（含隐藏标记，三条路径）", () => scenario(built, { mount: harness({ value: "前**粗**与[链](https://a.b)后" }) }, async ctx => {
  for (const path of PATHS) {
    await clickAt(ctx.page, 3, 0, "right"); await ctx.key("a", ["Meta"])
    const request = await via(ctx, path, "text.copy", () => textAt(ctx, 3))
    if (request) assert.equal(request.kind, "editor")
    assert.equal(await lastWrite(ctx), "前**粗**与[链](https://a.b)后", path)
  }
}))

test("WB-127: 正文粘贴纯文本、含 Markdown 的文本（三条路径）：插入源码并立即渲染", () => scenario(built, { mount: harness({ value: "开头" }) }, async ctx => {
  for (const path of PATHS) {
    await ctx.ev("f.clipboard='**新**字'")
    await clickAt(ctx.page, 2, 0, "right")
    // Right click: the cursor goes to the clicked point first (here the end of the text).
    await via(ctx, path, "text.paste", () => ctx.ev<{ x: number; y: number }>("(()=>{const r=f.view().coordsAtPos(2,-1);return {x:r.right-1,y:(r.top+r.bottom)/2}})()"))
    assert.equal(await doc(ctx), "开头**新**字", path)
    assert.equal(await ctx.ev("document.querySelector('.cm-md-strong')?.textContent"), "新")
    await ctx.key("z", ["Meta"]); await ctx.frames()
    assert.equal(await doc(ctx), "开头", `${path}: ⌘Z`)
  }
}))

test("WB-128: 正文撤销、重做、全选（快捷键、菜单、右键）作用于 CodeMirror 历史与全文", () => scenario(built, { mount: harness({ value: "开头" }) }, async ctx => {
  for (const path of PATHS) {
    await clickAt(ctx.page, 2, 0, "right"); await ctx.insert("甲"); await ctx.page.waitForTimeout(600)
    assert.equal(await doc(ctx), "开头甲")
    const depth = await ctx.ev<number>("f.undoDepth(f.view().state)")
    await via(ctx, path, "text.undo", () => textAt(ctx, 1))
    assert.equal(await doc(ctx), "开头", `${path} undo`); assert.ok(await ctx.ev<number>("f.undoDepth(f.view().state)") < depth)
    await via(ctx, path, "text.redo", () => textAt(ctx, 1))
    assert.equal(await doc(ctx), "开头甲", `${path} redo`)
    await via(ctx, path, "text.selectAll", () => textAt(ctx, 1))
    assert.deepEqual(await ctx.ev("(()=>{const s=f.view().state.selection.main;return [s.from,s.to]})()"), [0, 3], `${path} selectAll`)
    await clickAt(ctx.page, 3, 0, "right"); await ctx.key("Backspace")
    assert.equal(await doc(ctx), "开头")
    await ctx.page.waitForTimeout(600) // a new history event for the next round (CodeMirror joins adjacent edits within 500 ms)
  }
}))

test("WB-129: 只读实时预览复制（快捷键与右键）写入源码子串；右键为 preview 能力", () => scenario(built, { mount: harness({ value: "简报**重点**内容", readOnly: true }) }, async ctx => {
  await ctx.page.locator(".cm-content").click()
  await ctx.key("a", ["Meta"])
  assert.deepEqual(await ctx.ev("(()=>{const s=f.view().state.selection.main;return [s.from,s.to]})()"), [0, 10])
  await ctx.key("c", ["Meta"]); await ctx.page.waitForTimeout(30)
  assert.equal(await lastWrite(ctx), "简报**重点**内容")
  await ctx.ev("f.view().dispatch({selection:{anchor:2,head:8}})")
  const request = await rightClick(ctx, await textAt(ctx, 5))
  assert.equal(request.kind, "preview")
  assert.deepEqual(Object.entries(request.commands).filter(([, v]) => v).map(([k]) => k).sort(), ["text.copy", "text.quote", "text.selectAll"])
  await choose(ctx, "text.copy")
  assert.equal(await lastWrite(ctx), "**重点**")
  assert.equal(await ctx.ev("f.changes.length"), 0)
}))

test("WB-131: 读剪贴板失败：提示「文本操作未完成…」，内容不变（三条路径）", () => scenario(built, { mount: harness({ value: "开头" }) }, async ctx => {
  await ctx.ev("window.desktop.readClipboardText=async()=>{throw new Error('denied')}")
  for (const path of PATHS) {
    await clickAt(ctx.page, 2, 0, "right")
    await via(ctx, path, "text.paste", () => textAt(ctx, 1))
    await ctx.page.waitForTimeout(80)
    assert.equal(await doc(ctx), "开头", path)
    assert.match(await ctx.ev<string>("[...document.querySelectorAll('[data-sonner-toast]')].map(t=>t.textContent).join('|')"), /文本操作未完成|文本菜单操作未完成/, path)
  }
}))

test("WB-132: text.pastePlain：正文插入纯文本不识别表格；单元格内合并为一行", () => scenario(built, { mount: small() }, async ctx => {
  const table = "| 新 | 表 |\n| --- | --- |"
  for (const path of PATHS) {
    await ctx.ev(`f.clipboard=${JSON.stringify(table)}`)
    await clickAt(ctx.page, 2, 0, "left")
    await via(ctx, path, "text.pastePlain", () => textAt(ctx, 2))
    assert.equal(await doc(ctx), SMALL_DOC.replace("前文一段。", "前文" + table + "一段。"), path)
    assert.equal(await tables(ctx), 1)
    await ctx.key("z", ["Meta"]); await ctx.frames()
    await clickCell(ctx, 0, 1, { end: true })
    await via(ctx, path, "text.pastePlain", cellCenter(ctx, 0, 1))
    assert.equal(await doc(ctx), withSmall(SMALL.replace("| 二 |", "| 二\\| 新 \\| 表 \\| \\| --- \\| --- \\| |")), `${path}: one line in the cell`)
    await ctx.key("z", ["Meta"]); await ctx.frames()
    assert.equal(await doc(ctx), SMALL_DOC)
  }
}))

// One page per command: the toast library shows one toast per message at a time.
for (const id of ["md.image", "md.escapeMarkup", "md.reference"]) test(`WB-133: ${id}：「此命令在当前视图不可用」，文档不变`, () => scenario(built, { mount: harness({ value: "正文" }) }, async ctx => {
  await clickAt(ctx.page, 1)
  await menuCommand(ctx, id); await ctx.page.waitForTimeout(60)
  assert.match(await ctx.ev<string>("[...document.querySelectorAll('[data-sonner-toast]')].map(t=>t.textContent).join('|')"), /此命令在当前视图不可用/, id)
  assert.equal(await doc(ctx), "正文"); assert.equal(await ctx.ev("f.changes.length"), 0)
}))

const enabled = (r: MenuRequest) => Object.entries(r.commands).filter(([, v]) => v).map(([k]) => k).sort()
test("WB-134: 右键菜单能力（可编辑正文、只读、单元格编辑态、单元格框选态 × 有/无选中）", async () => {
  await scenario(built, { mount: small() }, async ctx => {
    await clickAt(ctx.page, 2, 0, "right")
    let r = await rightClick(ctx, await textAt(ctx, 2)); await choose(ctx, null)
    assert.equal(r.kind, "editor")
    assert.deepEqual(enabled(r), ["text.paste", "text.pastePlain", "text.selectAll"], "body, no selection (nothing to undo yet)")
    await ctx.ev("f.view().focus();f.view().dispatch({selection:{anchor:0,head:2}})")
    await ctx.insert("前文"); await ctx.ev("f.view().dispatch({selection:{anchor:0,head:2}})")
    r = await rightClick(ctx, await textAt(ctx, 1)); await choose(ctx, null)
    assert.deepEqual(enabled(r), ["text.copy", "text.cut", "text.delete", "text.paste", "text.pastePlain", "text.quote", "text.selectAll", "text.undo"], "body with a selection")
    await clickCell(ctx, 0, 1)
    r = await rightClick(ctx, await cellPoint(ctx, 0, 1)); await choose(ctx, null)
    assert.equal(r.kind, "editor")
    assert.deepEqual(enabled(r), ["text.paste", "text.pastePlain", "text.selectAll", "text.undo"], "cell, no selection")
    await clickCell(ctx, 0, 1); await ctx.key("a", ["Meta"])
    r = await rightClick(ctx, await cellPoint(ctx, 0, 1)); await choose(ctx, null)
    assert.deepEqual(enabled(r), ["text.copy", "text.cut", "text.delete", "text.paste", "text.pastePlain", "text.quote", "text.selectAll", "text.undo"], "cell with selected text")
    await dragCells(ctx, [0, 0], [1, 1])
    r = await rightClick(ctx, await cellPoint(ctx, 1, 1)); await choose(ctx, null)
    assert.deepEqual(enabled(r), ["text.copy", "text.cut", "text.delete", "text.paste", "text.pastePlain", "text.quote", "text.selectAll", "text.undo"], "cell range")
  })
  await scenario(built, { mount: harness({ value: "只读正文", readOnly: true }) }, async ctx => {
    await ctx.page.locator(".cm-content").click()
    let r = await rightClick(ctx, await textAt(ctx, 1)); await choose(ctx, null)
    assert.equal(r.kind, "preview"); assert.deepEqual(enabled(r), ["text.selectAll"], "read-only, no selection")
    await ctx.ev("f.view().dispatch({selection:{anchor:0,head:2}})")
    r = await rightClick(ctx, await textAt(ctx, 1)); await choose(ctx, null)
    assert.deepEqual(enabled(r), ["text.copy", "text.quote", "text.selectAll"], "read-only with a selection")
  })
})

test("WB-135: 「引用到对话」：正文为所选 Markdown 源码，框选态为独立表格源码", () => scenario(built, { mount: small({ value: "前**粗**后\n\n" + SMALL }) }, async ctx => {
  await clickAt(ctx.page, 1, 0, "right"); await ctx.ev("f.view().dispatch({selection:{anchor:0,head:7}})")
  await rightClick(ctx, await textAt(ctx, 2)); await choose(ctx, "text.quote")
  assert.equal(await ctx.ev("f.quotes.at(-1)"), await ctx.ev("f.formatTextQuote('前**粗**后')"))
  await dragCells(ctx, [0, 1], [1, 2])
  await rightClick(ctx, await cellPoint(ctx, 1, 2)); await choose(ctx, "text.quote")
  assert.equal(await ctx.ev("f.quotes.at(-1)"), await ctx.ev(`f.formatTextQuote(${JSON.stringify("| 二 | 三 |\n| --- | --- |\n| 五 | 六 |")})`))
}))

test("WB-136: 「删除」：正文选区、格内选中文字、框选态；⌘Z 恢复", () => scenario(built, { mount: small() }, async ctx => {
  await clickAt(ctx.page, 1, 0, "right"); await ctx.ev("f.view().dispatch({selection:{anchor:0,head:2}})")
  await rightClick(ctx, await textAt(ctx, 1)); await choose(ctx, "text.delete")
  assert.equal(await doc(ctx), SMALL_DOC.slice(2))
  await ctx.key("z", ["Meta"]); await ctx.frames(); assert.equal(await doc(ctx), SMALL_DOC)
  await clickCell(ctx, 0, 1); await ctx.key("a", ["Meta"])
  await rightClick(ctx, await cellPoint(ctx, 0, 1)); await choose(ctx, "text.delete")
  assert.equal(await doc(ctx), withSmall(SMALL.replace("| 二 |", "|  |")))
  await ctx.key("z", ["Meta"]); await ctx.frames(); assert.equal(await doc(ctx), SMALL_DOC)
  await dragCells(ctx, [0, 1], [1, 2])
  await rightClick(ctx, await cellPoint(ctx, 1, 1)); await choose(ctx, "text.delete")
  assert.equal(await doc(ctx), withSmall("| 甲 | 乙 | 丙 |\n| --- | --- | --- |\n| **粗** |  |  |\n| 四 |  |  |"))
  await ctx.key("z", ["Meta"]); await ctx.frames(); assert.equal(await doc(ctx), SMALL_DOC)
}))

const writtenText = async (ctx: Ctx) => { const w = await lastWrite(ctx); return typeof w === "string" ? w : w?.text }
/** Real mouse drag inside a table (native text selection), from cell a's left edge to cell b's right edge. */
async function dragText(ctx: Ctx, a: [number, number], b: [number, number]) {
  const box = (r: number, c: number) => ctx.ev<{ l: number; r: number; y: number }>(`(()=>{const e=${cellSel(r, c)}.getBoundingClientRect();return {l:e.left,r:e.right,y:e.top+e.height/2}})()`)
  const p = await box(...a), q = await box(...b)
  await ctx.page.mouse.move(p.l + 3, p.y); await ctx.page.mouse.down(); await ctx.page.mouse.move(q.r - 3, q.y, { steps: 6 }); await ctx.page.mouse.up(); await ctx.frames()
}

test("WB-129b（代码审核 8+3 M2）：只读视图与分屏右侧的表格可拖选文字，⌘C、菜单、右键复制所选范围的源码", async () => {
  const check = async (ctx: Ctx) => {
    await dragText(ctx, [0, 0], [0, 0])
    assert.equal(await ctx.ev("getSelection().toString()"), "粗", "native selection inside the cell")
    await ctx.ev("f.clipboard='OLD'"); await ctx.key("c", ["Meta"]); await ctx.page.waitForTimeout(30)
    assert.equal(await writtenText(ctx), "**粗**", "⌘C writes the cell source")
    await dragText(ctx, [0, 0], [0, 1])
    await menuCommand(ctx, "text.copy"); await ctx.page.waitForTimeout(30)
    assert.equal(await writtenText(ctx), "**粗** | 二", "menu: the table source between the two ends")
    await dragText(ctx, [1, 1], [1, 1])
    const request = await rightClick(ctx, await cellPoint(ctx, 1, 1))
    assert.equal(request.kind, "preview")
    assert.deepEqual(Object.entries(request.commands).filter(([, v]) => v).map(([k]) => k).sort(), ["text.copy", "text.quote", "text.selectAll"])
    await choose(ctx, "text.copy")
    assert.equal(await writtenText(ctx), "五")
    assert.equal(await ctx.ev("f.changes.length"), 0)
  }
  await scenario(built, { mount: small({ readOnly: true }) }, check)
  await scenario(built, { mount: small({ defaultMode: "split" }), ready: "!!document.querySelector('.cm-md-table')" }, check)
})

test("WB-126b（代码审核 8+3 M1 / 建议 6）：格内复制得到源码（转义保留）；部分选中带格式文字时带上格式", () => scenario(built, { mount: small({ value: "前\n\n| \\*注\\* | **粗体** |\n| --- | --- |\n| x | y |" }) }, async ctx => {
  await clickCell(ctx, -1, 0); await ctx.key("a", ["Meta"])
  await ctx.key("c", ["Meta"]); await ctx.page.waitForTimeout(30)
  assert.equal(await writtenText(ctx), "\\*注\\*", "escapes kept")
  await clickCell(ctx, -1, 1)
  await ctx.ev(`(()=>{const t=${cellSel(-1, 1)}.querySelector('strong').firstChild,r=document.createRange();r.setStart(t,0);r.setEnd(t,1);getSelection().removeAllRanges();getSelection().addRange(r)})()`)
  await ctx.key("x", ["Meta"]); await ctx.page.waitForTimeout(30); await ctx.frames()
  assert.equal(await writtenText(ctx), "**粗**", "probe P8: the fragment keeps its bold")
  assert.equal(await doc(ctx), "前\n\n| \\*注\\* | **体** |\n| --- | --- |\n| x | y |")
}))

// Fifth review N3: while the table is split (the cursor in its body rows or at its end; decorations.ts, the table's
// last lines) a right click on a cell moved focus to BODY: the widget was rebuilt after the menu request, and paste /
// plain paste / select all failed with 「文本菜单操作未完成」. Each command must give the same result as on a table that
// is not split, with no error toast.
const SPLIT_DOC = "开头\n\n| 名 | 值 |\n| --- | --- |\n| 甲1 | 乙1 |\n| 甲2 | 乙2 |\n| 甲3 | 乙3 |"
const cellByText = (ctx: Ctx, text: string) => ctx.ev<{ x: number; y: number }>(`(()=>{const c=[...document.querySelectorAll('.cm-md-table td, .cm-md-table th')].find(e=>e.textContent.trim()===${JSON.stringify(text)});const r=c.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`)
const toastText = (ctx: Ctx) => ctx.ev<string>("[...document.querySelectorAll('[data-sonner-toast]')].map(t=>t.textContent).join('|')")
for (const id of ["text.paste", "text.pastePlain", "text.selectAll", "text.copy"] as const) test(`WB-137（第五轮 N3）: 切分状态下右键单元格「甲1」选「${id}」：结果与不切分时相同，无错误提示`, async () => {
  const results: { doc: string; active: string | null; sel: string; clip: string; kind: string; toast: string }[] = []
  for (const split of [false, true]) await scenario(built, { mount: harness({ value: SPLIT_DOC }) }, async ctx => {
    await ctx.ev("(f.clipboard='Z',0)")
    if (split) { await clickAt(ctx.page, 1); await ctx.key("ArrowDown", ["Meta"]); assert.ok((await ctx.ev<number>("document.querySelectorAll('.cm-md-table tr').length")) < 4, "split") }
    else await clickAt(ctx.page, 1)
    // copy needs a selection in the cell: select its text first (both cases) with a double click
    if (id === "text.copy") { const p = await cellByText(ctx, "甲1"); await ctx.page.mouse.dblclick(p.x, p.y); await ctx.page.waitForTimeout(80); await ctx.frames() }
    const request = await rightClick(ctx, await cellByText(ctx, "甲1"))
    await ctx.page.waitForTimeout(40)
    await choose(ctx, id)
    results.push({ doc: await doc(ctx), active: await ctx.ev("(()=>{const e=document.activeElement;return e&&/^T[HD]$/.test(e.tagName)?e.textContent.trim():e?.tagName??null})()"), sel: await ctx.ev("getSelection().toString()"),
      clip: await ctx.ev("f.clipboard"), kind: request!.kind, toast: await toastText(ctx) })
  })
  const [plain, split] = results
  assert.equal(split.toast, "", "no error toast while split")
  assert.deepEqual(split, plain, "split table: same result as a whole table")
  assert.notEqual(plain.active, "BODY")
})
// Sixth review S-d: with an input method composition in the text, the handoff falls back to blurring; a right click
// then opened the menu on the old cell and the restore's focusin cancelled it ~45 ms later. The menu must stay and act
// on the rebuilt cell like the control (composition in 开头, whole table).
test("WB-137b（第六轮 S-d）: 正文组合进行中右键切分表格的单元格「甲1」选「粘贴」：菜单不被撤销，结果与不切分时相同", async () => {
  const results: { row: string; active: string | null; toast: string; cancelled: boolean }[] = []
  for (const split of [false, true]) await scenario(built, { mount: harness({ value: SPLIT_DOC }) }, async ctx => {
    await ctx.ev("(f.clipboard='Z',0)")
    await clickAt(ctx.page, 1)
    if (split) await ctx.key("ArrowDown", ["Meta"])
    for (const t of ["n", "ni"]) { await ctx.cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Process", code: "KeyN", windowsVirtualKeyCode: 229 }); await ctx.cdp.send("Input.imeSetComposition", { text: t, selectionStart: t.length, selectionEnd: t.length }); await ctx.frames() }
    await rightClick(ctx, await cellByText(ctx, "甲1"))
    await ctx.page.waitForTimeout(150) // past the restore (next frame) and CodeMirror's focus report
    const cancelled = (await menuPanel(ctx).count()) === 0
    if (!cancelled) await choose(ctx, "text.paste")
    results.push({ row: (await doc(ctx)).split("\n").find(l => l.includes("甲") && l.includes("1")) ?? "", active: await ctx.ev("document.activeElement?.textContent?.trim()??null"), toast: await toastText(ctx), cancelled })
  })
  assert.deepEqual(results[0], { row: "| 甲Z1 | 乙1 |", active: "甲Z1", toast: "", cancelled: false }, "control")
  assert.deepEqual(results[1], results[0], "split table during a composition: same result")
})

// Seventh review S-e: the context menu held back during a composition was swallowed without a trace when nothing
// restored the cell (here the widget is disconnected before the table renders again). A menu request must still
// arrive, and the next right click must work too (no listener left behind).
test("WB-137c（第七轮 S-e）: 正文组合进行中右键切分表格的单元格，控件在恢复前断开：仍有右键菜单请求，不静默吞掉", async () => {
  await scenario(built, { mount: harness({ value: SPLIT_DOC }) }, async ctx => {
    await ctx.ev("(f.clipboard='Z',0)")
    await clickAt(ctx.page, 1)
    await ctx.key("ArrowDown", ["Meta"])
    for (const t of ["n", "ni"]) { await ctx.cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Process", code: "KeyN", windowsVirtualKeyCode: 229 }); await ctx.cdp.send("Input.imeSetComposition", { text: t, selectionStart: t.length, selectionEnd: t.length }); await ctx.frames() }
    const p = await cellByText(ctx, "甲1")
    const t0 = Date.now()
    await ctx.page.mouse.click(p.x, p.y, { button: "right" })
    await ctx.ev("(()=>{document.querySelector('.cm-md-table-wrap')?.remove();return 0})()")
    let open = false
    for (let i = 0; i < 40 && !open; i++) { await ctx.page.waitForTimeout(25); open = (await menuPanel(ctx).count()) > 0 }
    const waited = Date.now() - t0
    assert.equal(open, true, "the held-back right click still opens a menu")
    // Eighth review, suggestion 2: the fallback must not wait out the whole 1 s listener window.
    assert.ok(waited < 500, `the menu opens promptly (${waited} ms)`)
    await choose(ctx, null)
    const q = await textAt(ctx, 1)
    await ctx.page.mouse.click(q.x, q.y, { button: "right" })
    await menuPanel(ctx).waitFor(); await ctx.frames()
    assert.equal(await menuPanel(ctx).isVisible(), true, "the next right click still opens a menu")
  })
})

// Eighth review, suggestion 1: the fallback element must be one the text context menu adapter accepts (it captures
// by target, not by coordinates). With nothing under the recorded point the menu still opens on the editor text.
test("WB-137d（第八轮建议 1）: 正文组合进行中右键切分表格的单元格，控件断开且坐标处已无元素：菜单在编辑器正文上打开", async () => {
  await scenario(built, { mount: harness({ value: SPLIT_DOC }) }, async ctx => {
    await ctx.ev("(f.clipboard='Z',0)")
    await clickAt(ctx.page, 1)
    await ctx.key("ArrowDown", ["Meta"])
    for (const t of ["n", "ni"]) { await ctx.cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Process", code: "KeyN", windowsVirtualKeyCode: 229 }); await ctx.cdp.send("Input.imeSetComposition", { text: t, selectionStart: t.length, selectionEnd: t.length }); await ctx.frames() }
    const p = await cellByText(ctx, "甲1")
    await ctx.page.mouse.click(p.x, p.y, { button: "right" })
    await ctx.ev("(()=>{document.querySelector('.cm-md-table-wrap')?.remove();document.elementFromPoint=()=>null;return 0})()")
    let open = false
    for (let i = 0; i < 40 && !open; i++) { await ctx.page.waitForTimeout(25); open = (await menuPanel(ctx).count()) > 0 }
    assert.equal(open, true, "the held-back right click still opens a menu")
    assert.equal((await readMenu(ctx)).kind, "editor", "the fallback menu belongs to the editor text")
  })
})

// Ninth review S-h: the short fallback must not pre-empt a restore that is merely slow. With frames delayed past the
// grace period the menu must come from the restore (on the rebuilt cell), stay open, and its commands must work.
test("WB-137e（第九轮 S-h）: 帧被推迟（restore 晚于宽限期）时，菜单由 restore 在重建后的单元格上打开并保持有效", async () => {
  await scenario(built, { setup: "(()=>{window.requestAnimationFrame=cb=>setTimeout(()=>cb(performance.now()),400);return 1})()", mount: harness({ value: SPLIT_DOC }) }, async ctx => {
    await ctx.ev("(f.clipboard='Z',0)")
    await clickAt(ctx.page, 1)
    await ctx.key("ArrowDown", ["Meta"])
    for (const t of ["n", "ni"]) { await ctx.cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Process", code: "KeyN", windowsVirtualKeyCode: 229 }); await ctx.cdp.send("Input.imeSetComposition", { text: t, selectionStart: t.length, selectionEnd: t.length }); await ctx.frames() }
    const p = await cellByText(ctx, "甲1")
    await ctx.page.mouse.click(p.x, p.y, { button: "right" })
    let open = false
    for (let i = 0; i < 60 && !open; i++) { await ctx.page.waitForTimeout(50); open = (await menuPanel(ctx).count()) > 0 }
    assert.equal(open, true, "a menu request was made")
    await ctx.page.waitForTimeout(600) // past the delayed restore and its focus
    assert.equal(await menuPanel(ctx).count(), 1, "the menu is not cancelled by the restore")
    await choose(ctx, "text.paste")
    const row = (await doc(ctx)).split("\n").find(l => l.includes("甲") && l.includes("1")) ?? ""
    assert.equal(row, "| 甲Z1 | 乙1 |", "the menu command acted on the rebuilt cell")
    assert.equal(await toastText(ctx), "", "no error toast")
  })
})

// Ninth review S-i: the fallback must also be used when the point hits an element outside the editor (the adapter
// captures by target, so such a hit opens no menu at all).
test("WB-137f（第九轮 S-i）: 坐标处命中编辑器之外的元素时，菜单仍在编辑器正文上打开", async () => {
  await scenario(built, { mount: harness({ value: SPLIT_DOC }) }, async ctx => {
    await ctx.ev("(f.clipboard='Z',0)")
    await clickAt(ctx.page, 1)
    await ctx.key("ArrowDown", ["Meta"])
    for (const t of ["n", "ni"]) { await ctx.cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Process", code: "KeyN", windowsVirtualKeyCode: 229 }); await ctx.cdp.send("Input.imeSetComposition", { text: t, selectionStart: t.length, selectionEnd: t.length }); await ctx.frames() }
    const p = await cellByText(ctx, "甲1")
    await ctx.page.mouse.click(p.x, p.y, { button: "right" })
    await ctx.ev("(()=>{document.querySelector('.cm-md-table-wrap')?.remove();document.elementFromPoint=()=>document.body;return 0})()")
    let open = false
    for (let i = 0; i < 40 && !open; i++) { await ctx.page.waitForTimeout(25); open = (await menuPanel(ctx).count()) > 0 }
    assert.equal(open, true, "the held-back right click still opens a menu")
    assert.equal((await readMenu(ctx)).kind, "editor", "the fallback menu belongs to the editor text")
  })
})
