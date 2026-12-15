// docs/641 测试用例 §3（STW-E01–E06）：真实 Electron 验证选区工具栏宽度恒定、放不下时超出编辑器且完整可见。
// 真实应用（npm run build:ui 生成的 out/ + 既有 dist/main）、真实主进程与渲染层、真实鼠标拖选；数据根、userData 与日志
// 全部隔离在临时目录，不触碰用户数据，不使用真实模型与 Key。
// 证据：docs/641-selection-toolbar-fixed-width-evidence/<label>/report.json + PNG。
// 用法：node scripts/verify-selection-toolbar-width.mjs <label>
import { _electron as electron } from "playwright-core"
import { chooseSelectField } from '../tests/helpers/select-field.ts'
import { execFileSync } from "node:child_process"
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

const label = process.argv[2]
if (!label || !/^[\w.-]+$/.test(label)) { console.error("usage: node scripts/verify-selection-toolbar-width.mjs <label>"); process.exit(2) }
const DIR = join("docs/641-selection-toolbar-fixed-width-evidence", label)
await mkdir(DIR, { recursive: true })

const report = { label, scope: "真实 Electron（开发构建 out/ + dist/）；隔离数据根；真实鼠标拖选；不含 Windows 与安装包", startedAt: new Date().toISOString(), cases: {}, pageErrors: [], notes: [] }
const t0 = Date.now(), log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1).padStart(6), ...a)
const C = id => (report.cases[id] ??= { id, status: "NOT_EXECUTED", checks: [], data: {} })
const check = (id, name, pass, data) => { C(id).checks.push({ name, pass: !!pass, ...(data === undefined ? {} : { data }) }); C(id).status = C(id).checks.every(c => c.pass) ? "PASS" : "FAIL"; log(pass ? "PASS" : "FAIL", id, name, data === undefined ? "" : JSON.stringify(data).slice(0, 300)); return !!pass }
const sleep = ms => new Promise(r => setTimeout(r, ms))

/** Live-preview drag points over source offsets [from, to). */
const POINTS = (from, to) => `(() => {
  const el = document.querySelector('.cm-editor.cm-live .cm-content')
  const view = el && el.cmTile && el.cmTile.root && el.cmTile.root.view
  if (!view) return null
  const a = view.coordsAtPos(${from}, 1), b = view.coordsAtPos(${to}, -1)
  if (!a || !b) return null
  return { ax: a.left + 1, ay: (a.top + a.bottom) / 2, bx: b.right, by: (b.top + b.bottom) / 2 }
})()`

/** The selection toolbar (two-row card or the single chapter row) and the editor root it belongs to. */
const CARD = rootSel => `(() => {
  // 只取可见的编辑器根：隐藏的内容标签页里的编辑器宽高为 0，会让「超出编辑器」判定空过。
  const root = [...document.querySelectorAll(${JSON.stringify(rootSel)})].find(e => e.getClientRects().length)
  const c = document.querySelector('.selection-ai-card') ?? document.querySelector('.selection-ai-float.selection-ai-toolbar')
  if (!root || !c) return null
  const r = c.getBoundingClientRect(), rr = root.getBoundingClientRect()
  const fmt = c.querySelector('.selection-ai-fmt')
  const ai = c.classList.contains('selection-ai-toolbar') ? c : c.querySelector('.selection-ai-toolbar')
  const shown = el => el ? [...el.querySelectorAll('button')].filter(b => b.getClientRects().length) : []
  const ask = c.querySelector('.selection-ai-ask')
  const pts = [[r.left + 10, r.top + 10], [r.right - 10, r.top + 10], [r.left + 10, r.bottom - 10], [r.right - 10, r.bottom - 10],
    [r.left + r.width / 2, r.top + 10], [r.left + r.width / 2, r.bottom - 10], [r.left + 10, r.top + r.height / 2], [r.right - 10, r.top + r.height / 2]]
  return {
    card: { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height },
    root: { left: rr.left, right: rr.right, width: rr.width },
    formatLabels: shown(fmt).map(b => (b.getAttribute('aria-label') || b.textContent || '').trim()),
    aiLabels: shown(ai).map(b => (b.getAttribute('aria-label') || b.textContent || '').trim()),
    hasMore: !!c.querySelector('[data-fmt="more"], .selection-ai-fmenu'),
    compact: c.classList.contains('compact') || !!c.querySelector('.selection-ai-toolbar.compact'),
    askWidth: ask ? ask.getBoundingClientRect().width : null,
    position: getComputedStyle(c).position, zIndex: getComputedStyle(c).zIndex,
    visible: pts.every(p => { const e = document.elementFromPoint(p[0], p[1]); return !!e && (e === c || c.contains(e)) }),
    inner: { w: innerWidth, h: innerHeight },
  }
})()`

const FMT = ["粗体", "斜体", "下划线", "删除线", "行内代码", "高亮", "标题", "引用", "无序列表", "有序列表", "待办事项", "链接", "行内公式", "清除格式"]
const ROOT = ".desktop-markdown-editor"

const temporary = await realpath(await mkdtemp(join(tmpdir(), "shakeink-toolbar-")))
const root = join(temporary, "data")
let app, page
try {
  execFileSync(process.execPath, ["--import", "tsx", "scripts/seed-electron-fixture.ts", temporary], { encoding: "utf8" })
  app = await electron.launch({ args: [resolve(".")], env: { ...process.env, SHAKEINK_TEST_ROOT: root }, timeout: 120_000 })
  page = await app.firstWindow({ timeout: 120_000 })
  page.on("pageerror", error => report.pageErrors.push(error.message))
  for (let i = 0; i < 60; i++) {
    if (await page.locator(".workspace-sidebar").first().isVisible().catch(() => false)) break
    for (const name of ["暂不配置", "跳过"]) { const b = page.getByRole("button", { name, exact: true }); if (await b.count().catch(() => 0)) await b.first().click().catch(() => {}) }
    await sleep(1000)
  }
  await page.locator(".workspace-sidebar").first().waitFor({ timeout: 60_000 })
  // The first-run guide can still be open on top of the workspace: dismiss it before clicking anything behind it.
  for (let i = 0; i < 20; i++) {
    const dialog = page.getByRole("dialog")
    if (!(await dialog.count().catch(() => 0))) break
    for (const name of ["暂不配置", "跳过"]) { const b = dialog.getByRole("button", { name, exact: true }); if (await b.count().catch(() => 0)) await b.first().click({ timeout: 5000 }).catch(() => {}) }
    await sleep(800)
  }
  await app.evaluate(({ app, BrowserWindow }) => { app.focus({ steal: true }); BrowserWindow.getAllWindows()[0].focus() })
  const setWindow = (w, h) => app.evaluate(({ BrowserWindow }, size) => { BrowserWindow.getAllWindows()[0].setSize(size[0], size[1]) }, [w, h])
  const windowSize = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getSize())
  const click = async (x, y) => { const cdp = await page.context().newCDPSession(page); await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y }); await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 }); await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 }); await cdp.detach().catch(() => {}); await sleep(400) }
  const drag = async points => {
    if (!points) return false
    const cdp = await page.context().newCDPSession(page)
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: points.ax, y: points.ay })
    await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: points.ax, y: points.ay, button: "left", clickCount: 1 })
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: points.bx, y: points.by, button: "left", buttons: 1 })
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: points.bx, y: points.by, button: "left", clickCount: 1 })
    await cdp.detach().catch(() => {})
    await sleep(700)
    return true
  }
  const fullscreen = async on => {
    const b = page.locator(`button[aria-label="${on ? "进入全屏" : "退出全屏"}"]`).first()
    if (await b.count().catch(() => 0)) { await b.click({ timeout: 8000 }).catch(() => {}); await sleep(1500); return true }
    return false
  }
  const closeCard = async () => { await click(4, 4); await sleep(500) }
  const measure = async () => page.evaluate(CARD(ROOT))

  // ---------- 世界观实时预览编辑器 ----------
  await page.getByRole("button", { name: "创建世界", exact: true }).click({ timeout: 30_000 })
  const dialog = page.getByRole("dialog")
  await dialog.locator("input").first().fill("工具栏宽度夹具世界")
  await dialog.getByRole("button", { name: "创建", exact: true }).click({ timeout: 30_000 })
  const live = page.locator(".cm-editor.cm-live")
  await live.first().waitFor({ timeout: 60_000 })
  // 宽面板：内容区全屏（隐藏中间 AI 对话面板），编辑器吃满宽度
  await fullscreen(true)
  const content = live.first().locator(".cm-content")
  await content.click({ timeout: 30_000 })
  await page.keyboard.insertText("选区工具栏宽度验证文字，这一段用于真实鼠标拖选。")
  await sleep(800)
  const from = 2, to = 12

  // ---------- STW-E01 宽面板（内容区全屏） ----------
  await drag(await page.evaluate(POINTS(from, to)))
  const wide = await measure()
  if (!wide) check("STW-E01", "工具栏已弹出", false, {})
  else {
    C("STW-E01").data = wide
    check("STW-E01", "14 个格式工具全在", JSON.stringify(wide.formatLabels) === JSON.stringify(FMT), { labels: wide.formatLabels })
    check("STW-E01", "无「更多格式」", wide.hasMore === false, { hasMore: wide.hasMore })
    check("STW-E01", "不紧凑且「输入修改要求」为文字（≥148px）", wide.compact === false && wide.askWidth >= 148, { compact: wide.compact, askWidth: wide.askWidth })
    check("STW-E01", "前提：编辑器放得下工具栏", wide.root.width >= wide.card.width + 16, { root: wide.root.width, card: wide.card.width })
    check("STW-E01", "卡片在编辑器内", wide.card.left >= wide.root.left - 0.5 && wide.card.right <= wide.root.right + 0.5, { card: wide.card, root: wide.root })
    check("STW-E01", "浮层定位为 fixed", wide.position === "fixed", { position: wide.position, zIndex: wide.zIndex })
    const caret = await page.evaluate(`(()=>{const c=document.querySelector('.selection-ai-card .selection-ai-hcaret');if(!c)return null;const s=getComputedStyle(c);return {animation:s.animationName,background:s.backgroundColor,w:s.width,h:s.height}})()`)
    check("STW-E01", "标题工具箭头为静态图标（无闪烁动画、无主色底）", !!caret && caret.animation === "none" && caret.background === "rgba(0, 0, 0, 0)", caret ?? {})
    // docs/642: the heading menu opens under its own tool (it used to hang off the format row's left edge).
    const heading = await page.evaluate(`(()=>{const b=document.querySelector('.selection-ai-card [data-fmt="heading"]');if(!b)return null;const r=b.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`)
    if (heading) {
      await click(heading.x, heading.y); await sleep(700)
      const align = await page.evaluate(`(()=>{const b=document.querySelector('.selection-ai-card [data-fmt="heading"]')?.getBoundingClientRect(),m=document.querySelector('.selection-ai-card .selection-ai-hmenu')?.getBoundingClientRect(),r=document.querySelector('.selection-ai-card .selection-ai-fmt')?.getBoundingClientRect();if(!b||!m||!r)return null;return {btn:b.left,btnRight:b.right,btnBottom:b.bottom,menu:m.left,menuRight:m.right,menuTop:m.top,rowRight:r.right}})()`)
      check("STW-E01", "标题菜单与标题工具对齐（左缘或右缘）且位于工具下方", !!align && (Math.abs(align.btn - align.menu) <= 1 || Math.abs(align.btnRight - align.menuRight) <= 1) && align.menuTop >= align.btnBottom, align ?? {})
      await click(4, 4); await sleep(500)
    }
    await page.screenshot({ path: join(DIR, "01-wide.png") })
  }
  const reference = wide?.card.width ?? 0
  await closeCard()

  // ---------- STW-E02 / STW-E03 窄面板（退出全屏） ----------
  await fullscreen(false)
  await drag(await page.evaluate(POINTS(from, to)))
  const narrow = await measure()
  if (!narrow) check("STW-E02", "工具栏已弹出", false, {})
  else {
    C("STW-E02").data = narrow
    check("STW-E02", "前提：编辑器比工具栏窄", narrow.root.width < narrow.card.width, { root: narrow.root.width, card: narrow.card.width })
    check("STW-E02", "宽度与宽面板一致（±1px）", Math.abs(narrow.card.width - reference) <= 1, { narrow: narrow.card.width, reference })
    check("STW-E02", "14 个格式工具全在", JSON.stringify(narrow.formatLabels) === JSON.stringify(FMT), { labels: narrow.formatLabels })
    check("STW-E02", "超出编辑器", narrow.card.left < narrow.root.left - 0.5 || narrow.card.right > narrow.root.right + 0.5, { card: narrow.card, root: narrow.root })
    check("STW-E02", "完整可见（8 点命中）", narrow.visible === true, { visible: narrow.visible })
    C("STW-E03").data = narrow
    check("STW-E03", "不越 App 边界", narrow.card.left >= 8 && narrow.card.right <= narrow.inner.w - 8, { card: narrow.card, inner: narrow.inner })
    await page.screenshot({ path: join(DIR, "02-narrow.png") })
  }
  await closeCard()

  // ---------- STW-E04 200% 缩放 + 最小窗口（R4） ----------
  const setZoom = async value => {
    await page.getByRole("button", { name: /账号菜单/ }).first().click({ timeout: 30_000 })
    await page.getByRole("menuitem", { name: "设置", exact: true }).click({ timeout: 30_000 })
    await page.getByRole("button", { name: "外观", exact: true }).click({ timeout: 30_000 })
    await chooseSelectField(page, page.getByLabel("界面缩放"), `${value * 100}%`)
    await sleep(900)
    await page.getByRole("button", { name: "关闭设置", exact: true }).click({ timeout: 30_000 })
    await sleep(900)
  }
  await setZoom(2)
  await setWindow(760, 900); await sleep(2000)
  await drag(await page.evaluate(POINTS(from, to)))
  const zoomed = await measure()
  if (!zoomed) check("STW-E04", "工具栏已弹出", false, {})
  else {
    C("STW-E04").data = zoomed
    const overflow = Math.round(zoomed.card.right - zoomed.inner.w)
    check("STW-E04", "宽度与宽面板一致（±1px）", Math.abs(zoomed.card.width - reference) <= 1, { zoomed: zoomed.card.width, reference })
    check("STW-E04", "左缘贴 App 左边界（8px）", Math.abs(zoomed.card.left - 8) <= 0.5, { left: zoomed.card.left })
    check("STW-E04", "右端超出视口（已知限制，记录像素数）", zoomed.card.right > zoomed.inner.w, { overflowPx: overflow, inner: zoomed.inner.w })
    report.notes.push(`STW-E04：200% 缩放 + 最小窗口下卡片右端超出视口 ${overflow}px（宽度恒定优先，不做 max-width）。`)
    await page.screenshot({ path: join(DIR, "03-zoom200.png") })
  }
  await closeCard()
  await setWindow(1440, 900); await sleep(1500)
  // 还原缩放走应用命令（窄窗口下账号菜单可能已收起）；必要时把左侧导航栏重新打开。
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("desktop:command", { detail: "view.zoomReset" })))
  await sleep(1200)
  const showSidebar = page.locator('button[aria-label="显示左侧导航栏"]').first()
  if (await showSidebar.count().catch(() => 0)) { await showSidebar.click().catch(() => {}); await sleep(1200) }

  // ---------- STW-E05 作品正文（章节）单行工具栏 ----------
  try {
    const side = page.locator(".workspace-sidebar").first()
    const row = side.getByText("外观测试章", { exact: false }).first()
    if (!(await row.isVisible().catch(() => false))) { await side.getByText("桌面验收夹具", { exact: false }).first().click().catch(() => {}); await sleep(900) }
    await row.scrollIntoViewIfNeeded().catch(() => {})
    await row.click({ timeout: 20_000 }); await sleep(2500)
    const paragraph = page.locator(".desktop-markdown-editor .markdown-body p").first()
    await paragraph.waitFor({ timeout: 30_000 })
    const pbox = await paragraph.boundingBox()
    // 段落可能比可见区高：从段落顶部（首行）拖选，否则按下点落在可见区之外。
    await drag({ ax: pbox.x + 6, ay: pbox.y + 14, bx: pbox.x + Math.min(160, pbox.width - 6), by: pbox.y + 14 })
    const chapter = await measure()
    if (!chapter) check("STW-E05", "章节工具栏已弹出", false, {})
    else {
      C("STW-E05").data = chapter
      check("STW-E05", "单行工具栏：不紧凑、「输入修改要求」为文字", chapter.compact === false && chapter.askWidth >= 148, { compact: chapter.compact, askWidth: chapter.askWidth })
      check("STW-E05", "无格式行（章节工具栏只有 AI 行）", chapter.formatLabels.length === 0, { formatLabels: chapter.formatLabels })
      report.notes.push(`STW-E05：章节单行工具栏实测宽度 ${Math.round(chapter.card.width)}px，编辑器宽 ${Math.round(chapter.root.width)}px。`)
      if (chapter.root.width < chapter.card.width) {
        check("STW-E05", "编辑器更窄时超出编辑器且完整可见", (chapter.card.left < chapter.root.left - 0.5 || chapter.card.right > chapter.root.right + 0.5) && chapter.visible === true, { card: chapter.card, root: chapter.root })
      } else report.notes.push("STW-E05：当前面板宽度下章节工具栏放得进编辑器，未走超出分支（窄面板场景见 STW-B08 浏览器证据）。")
      await page.screenshot({ path: join(DIR, "04-chapter.png") })
    }
  } catch (error) {
    check("STW-E05", "章节编辑器可达", false, { error: String(error).split("\n")[0] })
  }

  check("STW-E06", "无 pageerror", report.pageErrors.length === 0, { pageErrors: report.pageErrors })
  report.windowSize = await windowSize()
} catch (error) {
  report.fatal = String(error?.stack ?? error).slice(0, 1500)
  log("FATAL", report.fatal)
} finally {
  await writeFile(join(DIR, "report.json"), JSON.stringify(report, null, 2))
  await app?.close().catch(() => {})
  await rm(temporary, { recursive: true, force: true }).catch(() => {})
  const failed = Object.values(report.cases).filter(c => c.status !== "PASS")
  if (report.fatal) console.log("FATAL:", report.fatal.split("\n")[0])
  console.log(failed.length || report.fatal ? `FAILED: ${[...failed.map(c => c.id), ...(report.fatal ? ["fatal"] : [])].join(", ")}` : "ALL PASS")
}
