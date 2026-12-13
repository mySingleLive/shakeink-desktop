import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { bundle, frames, HARNESS, scenario, useBrowser, type Ctx } from "../helpers/markdown-live-fixture"

/* docs/640 MSC-B01–MSC-B05：真实 Chromium + 真实 globals/desktop/live CSS + 真实 CodeMirror 的选区级联。
   浏览器模拟证据（非 Electron）；Electron 证据见 scripts/verify-markdown-selection-contrast.mjs。 */

const built = bundle("markdown-selection-contrast", HARNESS)
useBrowser()

const VALUE = "玄墨主题下框选文字应当清晰可读，这一段用于真实鼠标拖选验证。"
const mount = (p: Record<string, unknown>) => `window.f.harness(${JSON.stringify(p)})`

const globalsCss = readFileSync("src/app/globals.css", "utf8")
const desktopCss = readFileSync("src/app/desktop.css", "utf8")
const token = (block: string, name: string) => { const m = block.match(new RegExp(`--${name}:\\s*([^;]+)`)); assert(m, `--${name} not found`); return m![1].trim() }
const hex = (value: string) => { const m = /^#([0-9a-f]{6})$/i.exec(value.trim()); assert(m, `hex expected: ${value}`); return [0, 2, 4].map(i => parseInt(m![1].slice(i, i + 2), 16)) }
const paperBlock = globalsCss.match(/:root,\s*\n\.paper \{([\s\S]*?)\n\}/)![1]
const inkBlock = globalsCss.match(/\n\.ink \{([\s\S]*?)\n\}/)![1]
const paperContainer = desktopCss.match(/\.paper \.workspace-content \{[^}]*--workspace-content-bg:\s*([^;]+)/)![1]
const THEMES = {
  paper: { primary: hex(token(paperBlock, "primary")), foreground: hex(token(paperBlock, "foreground")), container: hex(paperContainer) },
  ink: { primary: hex(token(inkBlock, "primary")), foreground: hex(token(inkBlock, "foreground")), container: hex(token(inkBlock, "editor-bg")) },
} as const
const CM_BASE = [[215, 212, 240], [217, 217, 217]]

const luminance = ([r, g, b]: number[]) => { const f = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
const contrast = (a: number[], b: number[]) => { const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05) }
const near = (a: number[], b: number[], tolerance: number) => a.every((value, index) => Math.abs(value - b[index]) <= tolerance)

/** 页面内读取：canvas 归一化颜色（支持 rgb()/color()/oklab()），容器底色取首个不透明祖先。 */
const READ = String.raw`(() => {
  const editor = document.querySelector('.cm-editor.cm-live')
  const bg = document.querySelector('.cm-editor.cm-live .cm-selectionBackground')
  const content = document.querySelector('.cm-editor.cm-live .cm-content')
  if (!editor || !bg || !content) return null
  const canvas = document.createElement('canvas'); canvas.width = 1; canvas.height = 1
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const norm = value => {
    if (!CSS.supports('color', value)) return null
    ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = value; ctx.fillRect(0, 0, 1, 1)
    const d = ctx.getImageData(0, 0, 1, 1).data
    return { r: d[0], g: d[1], b: d[2], a: d[3] / 255 }
  }
  let node = editor, container = null, containerLabel = null
  while (node) {
    const value = getComputedStyle(node).backgroundColor, parsed = norm(value)
    if (parsed && parsed.a === 1) { container = parsed; containerLabel = node.className || node.tagName; break }
    node = node.parentElement
  }
  const rect = bg.getBoundingClientRect()
  return {
    focused: editor.classList.contains('cm-focused'),
    theme: document.documentElement.className,
    selectionRaw: getComputedStyle(bg).backgroundColor,
    selection: norm(getComputedStyle(bg).backgroundColor),
    container, containerLabel,
    text: norm(getComputedStyle(content).color),
    rect: { width: rect.width, height: rect.height },
  }
})()`

const DRAG = String.raw`(() => {
  const v = f.view(0), a = v.coordsAtPos(2), b = v.coordsAtPos(14)
  return { ax: a.left + 1, ay: (a.top + a.bottom) / 2, bx: b.right, by: (b.top + b.bottom) / 2 }
})()`

async function dragSelect(ctx: Ctx) {
  const point = await ctx.ev<{ ax: number; ay: number; bx: number; by: number }>(DRAG)
  await ctx.page.mouse.move(point.ax, point.ay)
  await ctx.page.mouse.down()
  await ctx.page.mouse.move(point.bx, point.by, { steps: 8 })
  await ctx.page.mouse.up()
  await frames(ctx.page)
}

async function assertSelection(ctx: Ctx, id: string, theme: "paper" | "ink", percentage: number, focused: boolean) {
  const raw = await ctx.ev<any>(READ)
  assert.ok(raw, `${id}: 选区元素必须存在`)
  assert.equal(raw.focused, focused, `${id}: 聚焦状态`)
  assert.ok(raw.rect.width > 0 && raw.rect.height > 0, `${id}: 选区矩形必须可见`)
  assert.ok(raw.selection, `${id}: 选区颜色必须可解析（${raw.selectionRaw}）`)
  assert.ok(raw.container, `${id}: 必须找到不透明容器底色`)
  assert.ok(raw.text, `${id}: 正文颜色必须可解析`)
  assert.ok(raw.selection.a >= 0.1, `${id}: 选区 alpha ${raw.selection.a} 必须 ≥ 0.1（防空转）`)
  const expected = THEMES[theme]
  assert.ok(near([raw.container.r, raw.container.g, raw.container.b], expected.container, 3), `${id}: 容器底色应为 --editor-bg，实际 ${raw.containerLabel} rgb(${raw.container.r},${raw.container.g},${raw.container.b})`)
  const composited = [raw.selection.r, raw.selection.g, raw.selection.b].map((channel: number, index: number) => channel * raw.selection.a + expected.container[index] * (1 - raw.selection.a))
  const wanted = expected.primary.map((channel, index) => channel * percentage / 100 + expected.container[index] * (1 - percentage / 100))
  assert.ok(near(composited, wanted, 3), `${id}: 合成选区色 rgb(${composited.map(Math.round)}) 应为 --primary ${percentage}% 淡洗 rgb(${wanted.map(Math.round)})`)
  for (const base of CM_BASE) assert.equal(near([raw.selection.r, raw.selection.g, raw.selection.b], base, 3), false, `${id}: 选区不得是 CodeMirror 基础主题色 rgb(${base})`)
  const ratio = contrast(composited, [raw.text.r, raw.text.g, raw.text.b])
  assert.ok(ratio >= 4.5, `${id}: 合成选区对正文色对比度 ${ratio.toFixed(2)} 必须 ≥ 4.5`)
  return { raw, composited: composited.map(Math.round), ratio: Number(ratio.toFixed(2)) }
}

test("MSC-B01 / MSC-B02: 宣纸聚焦与未聚焦选区均为产品主色淡洗，且对正文可读", () => scenario(built, { mount: mount({ value: VALUE }) }, async ctx => {
  await dragSelect(ctx)
  const focused = await assertSelection(ctx, "MSC-B01", "paper", 24, true)
  await ctx.ev("document.activeElement && document.activeElement.blur(), 0")
  await frames(ctx.page)
  const blurred = await assertSelection(ctx, "MSC-B02", "paper", 18, false)
  console.log("# MSC-B01", JSON.stringify(focused.composited), focused.ratio, "| MSC-B02", JSON.stringify(blurred.composited), blurred.ratio)
}))

test("MSC-B03 / MSC-B04: 玄墨聚焦与未聚焦选区均为产品主色淡洗，且对正文可读", () => scenario(built, { mount: mount({ value: VALUE }) }, async ctx => {
  await ctx.ev("f.setTheme('ink'), 0")
  await frames(ctx.page)
  assert.match(await ctx.ev<string>("document.documentElement.className"), /ink/)
  await dragSelect(ctx)
  const focused = await assertSelection(ctx, "MSC-B03", "ink", 24, true)
  await ctx.ev("document.activeElement && document.activeElement.blur(), 0")
  await frames(ctx.page)
  const blurred = await assertSelection(ctx, "MSC-B04", "ink", 18, false)
  console.log("# MSC-B03", JSON.stringify(focused.composited), focused.ratio, "| MSC-B04", JSON.stringify(blurred.composited), blurred.ratio)
}))

test("MSC-B05: 只读实时视图的选区颜色、对比度与可编辑一致", () => scenario(built, { mount: mount({ value: VALUE, readOnly: true }) }, async ctx => {
  await ctx.ev("f.setTheme('ink'), 0")
  await frames(ctx.page)
  assert.equal(await ctx.ev<boolean>("document.querySelector('.cm-editor.cm-live').classList.contains('cm-live-readonly')"), true, "MSC-B05: 必须是只读实时视图")
  assert.equal(await ctx.ev<string>("document.querySelector('.cm-editor.cm-live .cm-content').getAttribute('contenteditable')"), "false", "MSC-B05: 只读视图不可编辑")
  await dragSelect(ctx)
  const raw = await ctx.ev<any>(READ)
  assert.ok(raw && raw.selection, "MSC-B05: 只读视图必须能框选")
  const percentage = raw.selection.a > 0.21 ? 24 : 18
  const measured = await assertSelection(ctx, "MSC-B05", "ink", percentage, raw.focused)
  console.log("# MSC-B05", JSON.stringify(measured.composited), measured.ratio)
}))
