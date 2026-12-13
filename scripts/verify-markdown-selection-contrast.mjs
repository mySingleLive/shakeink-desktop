// docs/640 测试用例 C（MSC-E01–MSC-E08）：真实 Electron 验证 Markdown 实时预览的框选可读性。
// 真实应用（npm run build:ui 生成的 out/ + 既有 dist/main）、真实主进程与渲染层、真实鼠标拖选；数据根、userData 与日志
// 全部隔离在临时目录，不触碰用户数据，不使用真实模型与 Key。
// 证据：docs/640-markdown-selection-contrast-evidence/<label>/report.json + PNG。
// 用法：node scripts/verify-markdown-selection-contrast.mjs <label>
import { _electron as electron } from "playwright-core"
import { execFileSync } from "node:child_process"
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import sharp from "sharp"

const label = process.argv[2]
if (!label || !/^[\w.-]+$/.test(label)) { console.error("usage: node scripts/verify-markdown-selection-contrast.mjs <label>"); process.exit(2) }
const DIR = join("docs/640-markdown-selection-contrast-evidence", label)
await mkdir(DIR, { recursive: true })

// ---------- 期望色（来自真实 CSS 令牌） ----------
const globalsCss = await readFile("src/app/globals.css", "utf8")
const desktopCss = await readFile("src/app/desktop.css", "utf8")
const token = (block, name) => { const m = block.match(new RegExp(`--${name}:\\s*([^;]+)`)); if (!m) throw new Error(`--${name} not found`); return m[1].trim() }
const hex = value => { const m = /^#([0-9a-f]{6})$/i.exec(value.trim()); if (!m) throw new Error(`hex expected: ${value}`); return [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)) }
const paperBlock = globalsCss.match(/:root,\s*\n\.paper \{([\s\S]*?)\n\}/)[1]
const inkBlock = globalsCss.match(/\n\.ink \{([\s\S]*?)\n\}/)[1]
const paperContainer = desktopCss.match(/\.paper \.workspace-content \{[^}]*--workspace-content-bg:\s*([^;]+)/)[1]
const THEMES = {
  paper: { primary: hex(token(paperBlock, "primary")), foreground: hex(token(paperBlock, "foreground")), container: hex(paperContainer) },
  ink: { primary: hex(token(inkBlock, "primary")), foreground: hex(token(inkBlock, "foreground")), container: hex(token(inkBlock, "editor-bg")) },
}
const CM_BASE = [[215, 212, 240], [217, 217, 217]]
const luminance = ([r, g, b]) => { const f = c => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05) }
const near = (a, b, tolerance) => a.every((value, index) => Math.abs(value - b[index]) <= tolerance)

const report = { label, scope: "真实 Electron（开发构建 out/ + dist/）；隔离数据根；真实鼠标拖选；不含 Windows 与安装包", startedAt: new Date().toISOString(), cases: {}, diagnostics: {}, pageErrors: [], notes: [] }
const t0 = Date.now(), log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1).padStart(6), ...a)
const C = id => (report.cases[id] ??= { id, status: "NOT_EXECUTED", checks: [], data: {} })
const check = (id, name, pass, data) => { C(id).checks.push({ name, pass: !!pass, ...(data === undefined ? {} : { data }) }); C(id).status = C(id).checks.every(c => c.pass) ? "PASS" : "FAIL"; log(pass ? "PASS" : "FAIL", id, name, data === undefined ? "" : JSON.stringify(data).slice(0, 260)); return !!pass }

// ---------- 页面内只读探针：canvas 归一化颜色 + 首个不透明祖先底色 + 选区矩形 ----------
const READ = `(() => {
  const editor = document.querySelector('.cm-editor.cm-live')
  const bg = document.querySelector('.cm-editor.cm-live .cm-selectionBackground')
  const content = document.querySelector('.cm-editor.cm-live .cm-content')
  if (!editor || !content) return { missing: 'editor' }
  const view = content.cmTile && content.cmTile.root && content.cmTile.root.view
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
    const parsed = norm(getComputedStyle(node).backgroundColor)
    if (parsed && parsed.a === 1) { container = parsed; containerLabel = (node.className || node.tagName).toString().slice(0, 60); break }
    node = node.parentElement
  }
  const card = document.querySelector('.selection-ai-card')
  const cardRect = card ? card.getBoundingClientRect() : null
  const rect = bg ? bg.getBoundingClientRect() : null
  return {
    theme: document.documentElement.className,
    focused: editor.classList.contains('cm-focused'),
    selectionEmpty: view ? view.state.selection.main.empty : null,
    selectionRaw: bg ? getComputedStyle(bg).backgroundColor : null,
    selection: bg ? norm(getComputedStyle(bg).backgroundColor) : null,
    container, containerLabel,
    text: norm(getComputedStyle(content).color),
    rect: rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null,
    card: cardRect ? { x: cardRect.x, y: cardRect.y, width: cardRect.width, height: cardRect.height } : null,
  }
})()`
const POINTS = `(() => {
  const content = document.querySelector('.cm-editor.cm-live .cm-content')
  const view = content && content.cmTile && content.cmTile.root && content.cmTile.root.view
  if (!view) return null
  const a = view.coordsAtPos(2), b = view.coordsAtPos(16)
  if (!a || !b) return null
  return { ax: a.left + 1, ay: (a.top + a.bottom) / 2, bx: b.right, by: (b.top + b.bottom) / 2 }
})()`

const temporary = await realpath(await mkdtemp(join(tmpdir(), "shakeink-selection-")))
const root = join(temporary, "data")
let app, page
try {
  execFileSync(process.execPath, ["--import", "tsx", "scripts/seed-electron-fixture.ts", temporary], { encoding: "utf8" })
  app = await electron.launch({ args: [resolve(".")], env: { ...process.env, SHAKEINK_TEST_ROOT: root }, timeout: 120_000 })
  page = await app.firstWindow({ timeout: 120_000 })
  page.on("pageerror", error => report.pageErrors.push(error.message))
  await page.getByRole("button", { name: "暂不配置", exact: true }).click({ timeout: 60_000 })
  await app.evaluate(({ app, BrowserWindow }) => { app.focus({ steal: true }); BrowserWindow.getAllWindows()[0].focus() })

  // ---------- MSC-E01 ----------
  await page.getByRole("button", { name: "创建世界", exact: true }).click({ timeout: 30_000 })
  const dialog = page.getByRole("dialog")
  await dialog.locator("input").first().fill("选区可读性夹具世界")
  await dialog.getByRole("button", { name: "创建", exact: true }).click({ timeout: 30_000 })
  const live = page.locator(".cm-editor.cm-live")
  await live.first().waitFor({ timeout: 60_000 })
  const content = live.first().locator(".cm-content")
  await content.click({ timeout: 30_000 })
  await page.keyboard.insertText("玄墨主题下框选文字应当清晰可读，这一段用于真实鼠标拖选验证。")
  await page.waitForTimeout(500)
  const text = await content.innerText()
  check("MSC-E01", "实时预览可达且正文非空", (await live.count()) === 1 && text.includes("框选文字应当清晰可读"), { liveCount: await live.count(), text: text.slice(0, 40) })
  await page.screenshot({ path: join(DIR, "01-live-editor.png") })

  const dragSelect = async () => {
    const points = await page.evaluate(POINTS)
    if (!points) return false
    const cdp = await page.context().newCDPSession(page)
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: points.ax, y: points.ay })
    await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: points.ax, y: points.ay, button: "left", clickCount: 1 })
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: points.bx, y: points.by, button: "left", buttons: 1 })
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: points.bx, y: points.by, button: "left", clickCount: 1 })
    await cdp.detach().catch(() => {})
    await page.waitForTimeout(500)
    return true
  }
  const measure = async (id, theme, percentage, focused) => {
    const raw = await page.evaluate(READ)
    if (raw.missing || !raw.rect || !raw.selection) return check(id, "选区元素存在且可解析", false, raw)
    const expected = THEMES[theme]
    const composited = [raw.selection.r, raw.selection.g, raw.selection.b].map((channel, index) => channel * raw.selection.a + expected.container[index] * (1 - raw.selection.a))
    const wanted = expected.primary.map((channel, index) => channel * percentage / 100 + expected.container[index] * (1 - percentage / 100))
    const ratio = contrast(composited, [raw.text.r, raw.text.g, raw.text.b])
    C(id).data = { theme: raw.theme, focused: raw.focused, selectionRaw: raw.selectionRaw, alpha: Number(raw.selection.a.toFixed(3)), composited: composited.map(Math.round), expected: wanted.map(Math.round), container: raw.container, containerLabel: raw.containerLabel, text: raw.text, rect: raw.rect, card: raw.card, contrast: Number(ratio.toFixed(2)) }
    check(id, "选区真实存在（非空选区、宽高 > 0）", raw.selectionEmpty === false && raw.rect.width > 0 && raw.rect.height > 0, { selectionEmpty: raw.selectionEmpty, rect: raw.rect })
    check(id, "聚焦状态符合用例", raw.focused === focused, { focused: raw.focused })
    check(id, "选区 alpha ≥ 0.1（防空转）", raw.selection.a >= 0.1, { alpha: raw.selection.a })
    check(id, "容器底色为 --editor-bg", !!raw.container && near([raw.container.r, raw.container.g, raw.container.b], expected.container, 3), { container: raw.container, label: raw.containerLabel })
    check(id, `合成选区色为 --primary ${percentage}% 淡洗`, near(composited, wanted, 3), { composited: composited.map(Math.round), expected: wanted.map(Math.round) })
    check(id, "选区不是 CodeMirror 基础主题色", !CM_BASE.some(base => near([raw.selection.r, raw.selection.g, raw.selection.b], base, 3)), { selectionRaw: raw.selectionRaw })
    check(id, "合成后对正文色对比度 ≥ 4.5:1", ratio >= 4.5, { contrast: Number(ratio.toFixed(2)), text: raw.text })
    return { raw, composited, wanted, ratio }
  }
  const pixelCheck = async (id, measured, file) => {
    // 整屏截图像素证据：产品选区色确实被画出来，且其上有正文色的字形像素。
    // 容差 12/通道：应用在 body::before 上叠了纸纹颗粒（宣纸 multiply、玄墨 overlay），实际像素比计算合成色最多暗约 9 级。
    const now = await page.evaluate(READ)
    const buffer = await page.screenshot({ path: join(DIR, file) })
    const { data, info } = await sharp(buffer).raw().toBuffer({ resolveWithObject: true })
    const dpr = info.width / (await page.evaluate(() => window.innerWidth))
    const expected = measured.wanted.map(Math.round), text = [now.text.r, now.text.g, now.text.b]
    const within = (i, target) => Math.abs(data[i] - target[0]) <= 12 && Math.abs(data[i + 1] - target[1]) <= 12 && Math.abs(data[i + 2] - target[2]) <= 12
    // 只在选区矩形内统计：整屏里其它界面元素也会出现相近色，全屏统计无法证明选区本身。
    const rect = now.rect
    const x0 = Math.max(0, Math.floor(rect.x * dpr)), y0 = Math.max(0, Math.floor(rect.y * dpr))
    const x1 = Math.min(info.width - 1, Math.ceil((rect.x + rect.width) * dpr)), y1 = Math.min(info.height - 1, Math.ceil((rect.y + rect.height) * dpr))
    let selectionPixels = 0, textPixels = 0
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const i = (y * info.width + x) * info.channels
        if (within(i, expected)) selectionPixels += 1
        else if (within(i, text)) textPixels += 1
      }
    }
    const rectArea = Math.round(rect.width * dpr * rect.height * dpr)
    const card = now.card
    const intersects = card && !(card.x > rect.x + rect.width || card.x + card.width < rect.x || card.y > rect.y + rect.height || card.y + card.height < rect.y)
    C(id).data.pixels = { dpr: Number(dpr.toFixed(2)), expected, text, rect, rectArea, selectionPixels, share: Number((selectionPixels / rectArea).toFixed(3)), textPixels, card }
    check(id, "选区矩形内确有产品选区色像素（占比 ≥ 30%）", selectionPixels / rectArea >= 0.3, { selectionPixels, rectArea, expected })
    check(id, "选区矩形内有正文色字形像素（≥ 200）", textPixels >= 200, { textPixels, text })
    check(id, "选区矩形与选区 AI 卡片不相交", !intersects, { rect, card })
  }
  const setTheme = async name => {
    await page.getByRole("button", { name: /账号菜单/ }).first().click({ timeout: 30_000 })
    await page.getByRole("menuitem", { name: "设置", exact: true }).click({ timeout: 30_000 })
    await page.getByRole("button", { name: "外观", exact: true }).click({ timeout: 30_000 })
    await page.getByRole("button", { name: name, exact: true }).click({ timeout: 30_000 })
    await page.getByRole("button", { name: "关闭设置", exact: true }).click({ timeout: 30_000 })
    await page.waitForTimeout(700)
    return page.evaluate(() => document.documentElement.className)
  }
  const blur = async () => { await page.evaluate(() => { document.activeElement && document.activeElement.blur() }); await page.waitForTimeout(400) }

  // ---------- 宣纸 ----------
  await content.click({ timeout: 30_000 })
  await dragSelect()
  const paperFocused = await measure("MSC-E02", "paper", 24, true)
  if (paperFocused) { await page.screenshot({ path: join(DIR, "02-paper-focused.png") }); await pixelCheck("MSC-E02", paperFocused, "02b-paper-focused-selection.png") }
  await blur()
  const paperBlurred = await measure("MSC-E03", "paper", 18, false)
  if (paperBlurred) await page.screenshot({ path: join(DIR, "03-paper-unfocused.png") })

  // ---------- 玄墨 ----------
  const themeClass = await setTheme("玄墨")
  check("MSC-E04", "主题已切换为玄墨", /ink/.test(themeClass), { htmlClass: themeClass })
  await content.click({ timeout: 30_000 })
  await dragSelect()
  const inkFocused = await measure("MSC-E04", "ink", 24, true)
  if (inkFocused) { await page.screenshot({ path: join(DIR, "04-ink-focused.png") }); await pixelCheck("MSC-E06", inkFocused, "04b-ink-focused-selection.png") }
  await blur()
  const inkBlurred = await measure("MSC-E05", "ink", 18, false)
  if (inkBlurred) await page.screenshot({ path: join(DIR, "05-ink-unfocused.png") })

  // ---------- MSC-E07 原生选区诊断（表格单元格，只记录） ----------
  try {
    await content.click({ timeout: 30_000 })
    await page.evaluate(() => {
      const el = document.querySelector('.cm-editor.cm-live .cm-content')
      const view = el && el.cmTile && el.cmTile.root && el.cmTile.root.view
      if (view) view.dispatch({ selection: { anchor: view.state.doc.length } })
    })
    await page.keyboard.insertText("\n\n| 列一 | 列二 |\n| --- | --- |\n| 甲 | 乙 |")
    await page.waitForTimeout(800)
    // 光标移出表格，让表格整块渲染成 widget
    await page.evaluate(() => {
      const el = document.querySelector('.cm-editor.cm-live .cm-content')
      const view = el && el.cmTile && el.cmTile.root && el.cmTile.root.view
      if (view) view.dispatch({ selection: { anchor: 0 } })
    })
    await page.waitForTimeout(1200)
    const tableCount = await page.locator(".cm-editor.cm-live .cm-md-table").count()
    const cell = page.locator(".cm-editor.cm-live .cm-md-table td, .cm-editor.cm-live .cm-md-table th").first()
    report.diagnostics.tableCells = { tableCount, td: await page.locator(".cm-editor.cm-live .cm-md-table td").count(), th: await page.locator(".cm-editor.cm-live .cm-md-table th").count() }
    await page.screenshot({ path: join(DIR, "06-ink-table.png") })
    if (tableCount && await cell.count()) {
      // 真实点进单元格并用 Shift+→ 在格内选中文字（焦点留在单元格内，覆盖 CodeMirror 的 :focus ::selection 分支）
      await cell.click({ timeout: 30_000 })
      await page.keyboard.press("Home")
      for (let i = 0; i < 2; i += 1) await page.keyboard.press("Shift+ArrowRight")
      await page.waitForTimeout(500)
      report.diagnostics.tableCellSelection = await page.evaluate(() => {
        const el = document.querySelector('.cm-editor.cm-live .cm-md-table td') || document.querySelector('.cm-editor.cm-live .cm-md-table th')
        if (!el) return null
        const style = getComputedStyle(el, '::selection')
        return {
          pseudoSelectionBackground: style.backgroundColor || null,
          pseudoSelectionColor: style.color || null,
          cellColor: getComputedStyle(el).color,
          focused: document.activeElement === el,
          selectedText: String(window.getSelection?.() ?? ""),
        }
      })
      await page.screenshot({ path: join(DIR, "06-ink-table-cell.png") })
    } else report.diagnostics.tableCellSelection = { notExecuted: `未渲染出表格（.cm-md-table=${tableCount}）` }
  } catch (error) { report.diagnostics.tableCellSelection = { notExecuted: String(error?.message ?? error) } }

  // ---------- MSC-E08 ----------
  check("MSC-E08", "运行期无脚本错误", report.pageErrors.length === 0, { pageErrors: report.pageErrors })
} catch (error) {
  report.notes.push("fatal: " + String(error?.stack ?? error))
  console.error(error)
} finally {
  await app?.close().catch(() => {})
  await rm(temporary, { recursive: true, force: true }).catch(() => {})
  report.completedAt = new Date().toISOString()
  report.summary = Object.values(report.cases).map(c => ({ id: c.id, status: c.status }))
  await writeFile(join(DIR, "report.json"), JSON.stringify(report, null, 2) + "\n")
  const required = ["MSC-E01", "MSC-E02", "MSC-E03", "MSC-E04", "MSC-E05", "MSC-E06", "MSC-E08"]
  const missing = required.filter(id => !report.cases[id] || report.cases[id].status !== "PASS")
  const failed = report.summary.filter(s => s.status === "FAIL").length
  report.requiredCases = { required, missing }
  await writeFile(join(DIR, "report.json"), JSON.stringify(report, null, 2) + "\n")
  console.log(JSON.stringify({ summary: report.summary, failed, missing, diagnostics: report.diagnostics, notes: report.notes }, null, 1))
  process.exitCode = failed || missing.length ? 1 : 0
}
