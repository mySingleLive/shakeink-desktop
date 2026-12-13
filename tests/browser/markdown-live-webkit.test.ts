import test from "node:test"
import assert from "node:assert/strict"
import { bundle, HARNESS, scenario, useBrowser, type Ctx } from "../helpers/markdown-live-fixture"
import { clickCell, doc, dragCells, rangeCells, rect, SMALL, SMALL_DOC } from "../helpers/markdown-live-table"

// docs/630 test cases §3.16 WB-301 (phase 3): the plain-browser fallback of table copy / cut / paste. No
// `window.desktop` and no desktop bootstrap, so DesktopCommandController leaves keys to the page; CDP key events carry
// `commands` to run the browser's own copy / cut / paste (native ClipboardEvents), and a ⌘C without a copy event takes
// the Clipboard API path (`navigator.clipboard.write`). Runs in Chromium; WB-300 (WebKit) is the separate reference file.
const built = bundle("markdown-live-webkit", HARNESS + String.raw`
f.plainBrowser=()=>{delete window.desktop;useDesktopStore.setState({bootstrap:null})};
f.readClipboard=async()=>{const out={};for(const item of await navigator.clipboard.read())for(const type of item.types)out[type]=await (await item.getType(type)).text();return out};
`)
useBrowser()
const withSmall = (source: string) => SMALL_DOC.replace(SMALL, source)
const native = (ctx: Ctx, command: "copy" | "cut" | "paste", key: string) =>
  ctx.cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key, code: `Key${key.toUpperCase()}`, windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0), modifiers: 4, commands: [command] })
    .then(() => ctx.cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key, code: `Key${key.toUpperCase()}`, windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0), modifiers: 4 })).then(() => ctx.frames())
const clipboard = (ctx: Ctx) => ctx.page.evaluate(() => (window as any).f.readClipboard()) as Promise<Record<string, string>>

test("WB-301: 无 window.desktop：原生 copy / cut / paste 事件与 navigator.clipboard.write 路径", () => scenario(built, { setup: "window.f.plainBrowser()", mount: `window.f.harness(${JSON.stringify({ value: SMALL_DOC })})` }, async ctx => {
  await ctx.page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: "http://127.0.0.1:1" })
  assert.equal(await ctx.ev("typeof window.desktop"), "undefined")
  const copied = "| 二 | 三 |\n| --- | --- |\n| 五 | 六 |"
  // Native copy event (the browser's copy command; the anchor cell keeps an invisible selection, v12).
  await dragCells(ctx, [0, 1], [1, 2])
  await native(ctx, "copy", "c"); await ctx.page.waitForTimeout(50)
  let c = await clipboard(ctx)
  assert.equal(c["text/plain"], copied)
  assert.match(c["text/html"], /<table><thead><tr><th>二<\/th><th>三<\/th><\/tr><\/thead><tbody><tr><td>五<\/td><td>六<\/td><\/tr><\/tbody><\/table>/)
  // Native paste event: fills cells from the focused cell, extending the table; the area stays range-selected.
  await clickCell(ctx, 1, 2)
  await native(ctx, "paste", "v"); await ctx.page.waitForTimeout(50); await ctx.frames()
  assert.equal(await doc(ctx), withSmall("| 甲 | 乙 | 丙 |  |\n| --- | --- | --- | --- |\n| **粗** | 二 | 三 |  |\n| 四 | 五 | 二 | 三 |\n|  |  | 五 | 六 |"))
  assert.deepEqual(await rangeCells(ctx), rect(1, 2, 2, 3))
  await ctx.key("z", ["Meta"]); await ctx.frames()
  assert.equal(await doc(ctx), SMALL_DOC, "⌘Z in the plain browser (the table's own key handling)")
  // Native cut event.
  await dragCells(ctx, [0, 0], [0, 1])
  await native(ctx, "cut", "x"); await ctx.page.waitForTimeout(50); await ctx.frames()
  assert.equal((await clipboard(ctx))["text/plain"], "| **粗** | 二 |\n| --- | --- |")
  assert.equal(await doc(ctx), withSmall(SMALL.replace("| **粗** | 二 | 三 |", "|  |  | 三 |")))
  await ctx.key("z", ["Meta"]); await ctx.frames()
  // ⌘C with no copy event: the Clipboard API writes text and HTML.
  await ctx.page.evaluate(() => navigator.clipboard.writeText("旧内容"))
  await ctx.ev("(()=>{const w=navigator.clipboard.write.bind(navigator.clipboard);f.apiWrites=0;navigator.clipboard.write=(...a)=>{f.apiWrites++;return w(...a)}})()")
  await dragCells(ctx, [-1, 0], [0, 0])
  await ctx.key("c", ["Meta"]); await ctx.page.waitForTimeout(150)
  c = await clipboard(ctx)
  assert.equal(c["text/plain"], "| 甲 |\n| --- |\n| **粗** |")
  assert.match(c["text/html"], /<td><strong>粗<\/strong><\/td>/)
  assert.equal(await ctx.ev("f.apiWrites"), 1, "written through navigator.clipboard.write")
}))
