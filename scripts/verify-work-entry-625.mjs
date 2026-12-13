// docs/625 real-target driver: the built app in Electron on an isolated root (DeepSeek model copied from position-616,
// no real works). Only dialog.showOpenDialog is replaced in the main process: it returns the prepared test folder and
// records every call's title/properties. Renderer, IPC, service and disk writes run for real.
// Usage: node scripts/verify-work-entry-625.mjs <label>   (Node 24; run `npm run build` first)
import { _electron as electron } from "playwright"
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises"
import { execFileSync } from "node:child_process"
import { homedir } from "node:os"
import { join } from "node:path"

const label = process.argv[2]; if (!label) throw Error("usage: <label>")
const TR = `${homedir()}/shakeink-test-roots`
const ROOT = `${TR}/work-entry-625`, BOOT = `${ROOT}-bootstrap`, FOLDERS = `${TR}/work-entry-625-folders/${label}`
const DIR = process.env.WE_EVIDENCE || `${process.cwd()}/docs/625-unified-work-entry-evidence/${label}`
const APP = process.env.SHAKEINK_APP || process.cwd()
const RUNTIME = `${TR}/runtime/LotmVerification.app/Contents/MacOS/Electron`
const out = { label, startedAt: new Date().toISOString(), checks: [], notExecuted: [], dialogCalls: [] }
const t0 = Date.now(), log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1), ...a)
const check = (id, name, cond, data = {}) => { out.checks.push({ id, name, pass: !!cond, ...data }); log(cond ? "PASS" : "FAIL", id, name, JSON.stringify(data).slice(0, 300)) }

// ---- isolated root: model state + app marker from position-616, empty work catalog, fresh bootstrap ----
async function prepareRoot() {
  await rm(ROOT, { recursive: true, force: true }); await rm(BOOT, { recursive: true, force: true })
  await mkdir(ROOT, { recursive: true }); await mkdir(BOOT, { recursive: true })
  for (const f of ["state.json", "model-catalogs.json", "shakeink-app.json"]) await cp(`${TR}/position-616/${f}`, `${ROOT}/${f}`)
  await writeFile(`${ROOT}/catalog.json`, JSON.stringify({ schemaVersion: 1, revision: 1, value: [] }))
  const marker = JSON.parse(await readFile(`${ROOT}/shakeink-app.json`, "utf8")), s = await stat(ROOT, { bigint: true })
  await writeFile(`${BOOT}/data-root.json`, JSON.stringify({ schemaVersion: 1, revision: 1, rootId: marker.id, migrationId: null, root: { path: ROOT, device: String(s.dev), inode: String(s.ino) } }))
}
async function prepareFolders() {
  await rm(FOLDERS, { recursive: true, force: true })
  const mk = async (name, files = {}) => { const d = join(FOLDERS, name); await mkdir(d, { recursive: true }); for (const [f, c] of Object.entries(files)) { await mkdir(join(d, f, ".."), { recursive: true }); await writeFile(join(d, f), c) } return d }
  return {
    empty: await mk("雾港来信"),
    empty2: await mk("第二本空书"),
    emptyChanged: await mk("会变化的空文件夹"),
    novel: await mk("青崖剑录", { "正文/第001章.txt": "第一章 山门\n沈砚十七岁，背着断剑下山。", "正文/第002章.txt": "第二章 雾港\n雾港的灯一夜未灭。", "人物设定.md": "# 沈砚\n剑修。", "书.mobi": "x" }),
    images: await mk("截图", { "a.png": "x", "b.jpg": "y" }),
    unsupported: await mk("电子书", { "a.mobi": "x", "b.azw": "y" }),
  }
}

await prepareRoot(); const F = await prepareFolders(); await mkdir(DIR, { recursive: true })
const app = await electron.launch({ executablePath: RUNTIME, args: [APP], cwd: APP, env: { ...process.env, SHAKEINK_TEST_ROOT: ROOT }, timeout: 90000 })
const page = await app.firstWindow({ timeout: 90000 }); page.setDefaultTimeout(30000)
const errors = []; page.on("pageerror", e => errors.push(e.message))
const shot = name => page.screenshot({ path: `${DIR}/${name}.png` }).catch(() => {})
const nextFolder = path => app.evaluate((_, p) => { globalThis.__weQueue.push(p) }, path)
const dialogLog = () => app.evaluate(() => globalThis.__weLog.slice())
const resetLog = () => app.evaluate(() => { globalThis.__weLog.length = 0 })
const novels = () => page.evaluate(async () => (await (await fetch("/api/novels")).json()).novels)
const entry = () => page.locator(".we-dialog")
const title = () => entry().locator("[data-slot=dialog-title]").textContent()
const primary = name => entry().locator(".we-footer").getByRole("button", { name, exact: true })
async function openFromSidebar() { await page.locator(".create-actions").getByRole("button", { name: "创建作品" }).click(); await entry().waitFor() }
async function chooseFolder(path) { await nextFolder(path); await entry().getByRole("button", { name: /^(打开|更换)$/ }).click(); await page.waitForFunction(() => !document.querySelector(".we-dialog .we-spin")); await page.waitForTimeout(200) }
async function closeEntry() { if (await entry().count()) { await entry().getByRole("button", { name: "取消" }).click(); await entry().waitFor({ state: "hidden" }) } }
async function stopGeneration() { const stop = page.getByRole("button", { name: /^停止/ }); for (let i = 0; i < 20; i++) { if (await stop.count()) { await stop.first().click().catch(() => {}); return } await page.waitForTimeout(500) } }

try {
  await app.evaluate(({ BrowserWindow, dialog }) => {
    const w = BrowserWindow.getAllWindows()[0]; w.unmaximize(); w.setSize(1600, 1100)
    globalThis.__weQueue = []; globalThis.__weLog = []
    dialog.showOpenDialog = async (_w, options) => { const o = options ?? _w; const path = globalThis.__weQueue.shift(); globalThis.__weLog.push({ title: o?.title, properties: o?.properties, filters: o?.filters }); return path ? { canceled: false, filePaths: [path] } : { canceled: true, filePaths: [] } }
  })
  await page.waitForTimeout(4000)
  for (const name of ["暂不配置", "跳过"]) { const b = page.getByRole("button", { name, exact: true }); if (await b.count()) await b.first().click() }
  await page.locator(".create-actions").waitFor({ timeout: 60000 })
  await shot("00-workbench")

  // WE-99a native menu 文件 → 创建作品, and the bound shortcut through real key events
  await app.evaluate(({ Menu }) => { const file = Menu.getApplicationMenu().items.find(i => i.label === "文件"); file.submenu.items.find(i => i.label === "创建作品").click() })
  await entry().waitFor({ timeout: 5000 }).catch(() => {})
  check("WE-99a", "menu 文件→创建作品 opens the dialog, not the wizard", await entry().count() && await title() === "创建作品" && !(await page.getByText("创作向导").count()))
  await shot("01-initial"); await closeEntry()
  await page.locator("body").click({ position: { x: 800, y: 500 } }).catch(() => {})
  await app.evaluate(({ BrowserWindow }) => { const wc = BrowserWindow.getAllWindows()[0].webContents; wc.sendInputEvent({ type: "keyDown", keyCode: "N", modifiers: ["meta"] }); wc.sendInputEvent({ type: "keyUp", keyCode: "N", modifiers: ["meta"] }) })
  await entry().waitFor({ timeout: 5000 }).catch(() => {})
  check("WE-99a", "Cmd+N opens the dialog", !!(await entry().count()))
  await closeEntry()

  // WE-93 empty folder → wizard → first message: a single native dialog, manifest title, sidebar row
  await resetLog(); await openFromSidebar()
  await chooseFolder(F.empty)
  check("WE-71", "empty folder: no tag/explanation, title 创建作品", (await entry().locator(".we-detect").count()) === 0 && await title() === "创建作品")
  await entry().getByLabel("作品名称").fill("雾港来信·验证")
  await shot("02-empty")
  await primary("创建作品").click(); await entry().waitFor({ state: "hidden" })
  const wizard = page.getByRole("dialog"); await wizard.getByText("创作向导").waitFor()
  await wizard.getByRole("button", { name: "确定", exact: true }).click(); await wizard.waitFor({ state: "hidden" })
  const editor = page.getByTestId("composer-editor"); await editor.click(); await page.keyboard.press("End"); await page.keyboard.insertText("（验证）")
  const before = (await novels()).map(n => n.id)
  await page.getByRole("button", { name: "发送", exact: true }).click()
  let created = null; for (let i = 0; i < 40 && !created; i++) { created = (await novels()).find(n => !before.includes(n.id)) ?? null; if (!created) await page.waitForTimeout(500) }
  await stopGeneration()
  const calls93 = await dialogLog()
  out.dialogCalls.push({ case: "WE-93", calls: calls93 })
  const manifest93 = JSON.parse(await readFile(join(F.empty, "shakeink-work.json"), "utf8").catch(() => "null"))
  check("WE-93", "one native dialog for the whole flow", calls93.length === 1 && calls93[0].title === "选择文件夹或作品文件" && calls93[0].properties.includes("openFile") && calls93[0].properties.includes("multiSelections"), { calls93 })
  check("WE-93", "work created in the chosen folder with the typed title", !!created && manifest93?.title === "雾港来信·验证" && manifest93?.phase === "ready", { title: manifest93?.title, phase: manifest93?.phase })
  await page.waitForTimeout(800)
  check("WE-93", "sidebar shows the new title", !!(await page.locator(".sidebar-navigation").getByText("雾港来信·验证").count()))
  await shot("03-created")

  // WE-95 the same folder again: 打开作品, no duplicate, sidebar focus
  await openFromSidebar(); await chooseFolder(F.empty)
  check("WE-73/95", "listed work: title 打开作品, name filled, AI hidden, listed text", await title() === "打开作品" && await entry().getByLabel("作品名称").inputValue() === "雾港来信·验证" && !(await entry().locator(".we-ai").count()) && !!(await entry().getByText("《雾港来信·验证》已在作品列表中，打开后在侧栏定位到它。").count()))
  await shot("04-work-listed")
  const tabsBefore = await page.locator("[role=tab]").count()
  await primary("打开作品").click(); await entry().waitFor({ state: "hidden" }); await page.waitForTimeout(1000)
  const focusedRow = await page.evaluate(() => document.activeElement?.closest("[data-work-row]")?.textContent ?? "")
  check("WE-95/122", "no duplicate, row focused, no extra tab", (await novels()).filter(n => n.title === "雾港来信·验证").length === 1 && focusedRow.includes("雾港来信·验证") && (await page.locator("[role=tab]").count()) === tabsBefore, { focusedRow: focusedRow.slice(0, 60) })

  // WE-94 remove from the list (keep files), then open from the folder again
  out.removeResponse = await page.evaluate(async novelId => { const where = await (await fetch(`/api/works/location?novelId=${encodeURIComponent(novelId)}`)).json(); const id = where.workId; const res = await fetch(`/api/works/${id}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ deleteFiles: false }) }); return { status: res.status, body: await res.text() } }, created.id)
  log("remove", JSON.stringify(out.removeResponse))
  // The raw API call skips the app's own list refresh; ask the app to refresh like its menus do.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send("desktop:event", { type: "command", id: "works.refresh" }))
  await page.waitForTimeout(1200)
  await openFromSidebar(); await chooseFolder(F.empty)
  check("WE-94", "unlisted work folder: 这是玄印写作的作品", await title() === "打开作品" && !!(await entry().getByText("这是玄印写作的作品《雾港来信·验证》。").count()))
  await shot("05-work-unlisted")
  await primary("打开作品").click(); await entry().waitFor({ state: "hidden" }); await page.waitForTimeout(1200)
  check("WE-94", "work is back in the list", (await novels()).some(n => n.title === "雾港来信·验证"))

  // WE-96 novel folder → import wizard at 核对来源 with the dialog title
  await openFromSidebar(); await chooseFolder(F.novel); await resetLog()
  check("WE-76", "novel folder: 导入作品, suggested title, counts and the MOBI/AZW note", await title() === "导入作品" && await entry().getByLabel("作品名称").inputValue() === "青崖剑录" && !!(await entry().getByText("找到 3 个可导入的文件，将作为《青崖剑录》导入。").count()) && !!(await entry().getByText("⚠ 另有 1 个 MOBI/AZW 暂不支持，不会导入。").count()))
  await shot("06-novel")
  await entry().getByLabel("作品名称").fill("青崖剑录·导入验证")
  await primary("导入作品").click(); await entry().waitFor({ state: "hidden" })
  const ni = page.locator(".ni-dialog"); await ni.waitFor({ timeout: 30000 })
  await page.waitForTimeout(1500)
  const niText = await ni.innerText()
  // The wizard shows the title on later steps; read the session title the import holds.
  out.importTitle = (await page.evaluate(async () => (await window.desktop.novelImport({ type: "current" })).view?.title))
  check("WE-96", "import wizard opened without a source picker, at its first source step (确认文件), titled from the dialog", (await dialogLog()).length === 0 && /确认文件/.test(niText) && /第001章/.test(niText) && out.importTitle === "青崖剑录·导入验证", { dialogCalls: await dialogLog(), importTitle: out.importTitle })
  await shot("07-import-wizard")
  // Remove this import so later ordinary-import checks start clean.
  await ni.getByRole("button", { name: /关闭导入窗口|收起导入窗口/ }).click().catch(() => {})
  const confirmDelete = page.getByRole("button", { name: /确认关闭并删除|停止并删除/ }); if (await confirmDelete.count()) await confirmDelete.first().click()
  await page.waitForTimeout(1500)

  // WE-97 unusable folders
  await openFromSidebar(); await entry().getByLabel("作品名称").fill("任意")
  await chooseFolder(F.images)
  check("WE-97", "image folder: disabled, 不能使用", await primary("创建作品").isDisabled() && !!(await entry().getByText("文件夹里有其他内容，但没有可导入的小说文件。创建新作品请选择空文件夹。").count()))
  await shot("08-other")
  await chooseFolder(F.unsupported)
  check("WE-97", "MOBI/AZW-only folder: disabled, 暂不支持", await primary("创建作品").isDisabled() && !!(await entry().getByText("文件夹中只有 MOBI、AZW 文件，暂不支持导入。请先转换为 TXT 或 DOCX，或选择其他文件夹。").count()))
  await shot("09-epub")
  await closeEntry()

  // WE-98 AI naming with the root's default model (DeepSeek-V4.1-Flash)
  await openFromSidebar(); await chooseFolder(F.empty2)
  const given = []
  for (let i = 0; i < 3; i++) {
    const t = Date.now(); await entry().locator(".we-ai-button").click()
    await page.waitForFunction(() => document.querySelector(".we-ai-button")?.getAttribute("aria-label") === "AI 起名", null, { timeout: 90000 })
    given.push({ title: await entry().getByLabel("作品名称").inputValue(), ms: Date.now() - t, error: await entry().locator(".we-help").textContent().catch(() => null) })
  }
  await page.mouse.move(10, 10); await page.waitForTimeout(300)
  await entry().locator(".we-ai-button").hover(); await entry().getByRole("menuitem", { name: /按要求起名/ }).click()
  await shot("10-ai-brief")
  await entry().getByLabel("起名要求").fill("东方玄幻，主角是被逐出宗门的剑修\n四个字，带点古意")
  await page.keyboard.press("Meta+Enter")
  await page.waitForFunction(() => document.querySelector(".we-ai-button")?.getAttribute("aria-label") === "AI 起名", null, { timeout: 90000 })
  given.push({ title: await entry().getByLabel("作品名称").inputValue(), brief: true })
  out.aiNames = given
  const lens = given.map(g => [...g.title].length)
  check("WE-98", "AI names non-empty, 2–20 chars, quick ones distinct (model: DeepSeek-V4.1-Flash)", given.every(g => g.title && !g.error) && lens.every(n => n >= 2 && n <= 20) && new Set(given.slice(0, 3).map(g => g.title)).size === 3, { given })
  await page.mouse.move(10, 10); await page.waitForTimeout(300)
  await entry().locator(".we-ai-button").hover(); await shot("11-ai-menu")
  await closeEntry()

  // WE-107b folder becomes non-empty after confirming: server error first, then a re-pick dialog
  await resetLog(); await openFromSidebar(); await chooseFolder(F.emptyChanged); await entry().getByLabel("作品名称").fill("变化验证")
  await primary("创建作品").click(); await entry().waitFor({ state: "hidden" })
  await page.getByRole("dialog").getByRole("button", { name: "确定", exact: true }).click()
  // The composer still holds the earlier draft: the wizard's own replace confirmation.
  const replace = page.getByRole("button", { name: "仍要替换", exact: true }); await replace.waitFor({ timeout: 3000 }).then(() => replace.click()).catch(() => {})
  await page.getByRole("dialog", { name: "创作向导" }).waitFor({ state: "hidden" })
  await writeFile(join(F.emptyChanged, "后放入.txt"), "x")
  await page.getByTestId("composer-editor").click(); await page.keyboard.insertText("（验证）")
  await page.getByRole("button", { name: "发送", exact: true }).click(); await page.waitForTimeout(2500)
  const toasts1 = await page.locator("[data-sonner-toast]").allInnerTexts()
  await page.getByRole("button", { name: "发送", exact: true }).click(); await page.waitForTimeout(2500)
  const calls107 = await dialogLog()
  check("WE-107b", "first send: empty-folder error, draft kept; retry: re-pick dialog with the invalidated title", toasts1.some(t => /创建作品需要空目录/.test(t)) && !toasts1.some(t => /Error invoking/.test(t)) && calls107.some(c => c.title === "原来选择的文件夹已失效，请为《变化验证》重新选择独立的空目录"), { toasts1, calls107 })
  await page.keyboard.press("Escape").catch(() => {})

  // Regressions: ⌘O, sidebar 导入作品, hero 新建作品
  await resetLog()
  await app.evaluate(({ Menu }) => { const file = Menu.getApplicationMenu().items.find(i => i.label === "文件"); file.submenu.items.find(i => i.label === "打开作品").click() })
  await page.waitForTimeout(1500)
  let calls = await dialogLog()
  check("WE-99c", "打开作品 menu: original native dialog, no WorkEntryDialog", calls.length === 1 && calls[0].title === "打开作品目录" && !(await entry().count()), { calls })
  await resetLog(); await page.locator(".create-actions").getByRole("button", { name: "导入作品" }).click(); await page.waitForTimeout(1500)
  calls = await dialogLog()
  check("WE-99d", "sidebar 导入作品: original multi-select native dialog", calls.length === 1 && calls[0].title === "选择小说文本文件或文件夹" && calls[0].properties.includes("multiSelections") && !(await entry().count()), { calls })
  out.notExecuted.push({ id: "WE-99e", reason: "AI 自主发起建书依赖模型决策，本轮未执行" }, { id: "WE-99f", reason: "首屏「新建作品」需要空会话首屏，本轮未单独执行" })

  // WE-100 no listening port. Playwright itself launches Electron with --remote-debugging-port=0, so its CDP ports are
  // excluded here; the plain launch without Playwright is checked separately (docs/625 verification §WE-100).
  const pid = await app.evaluate(({ app }) => process.pid)
  let listen = ""; try { listen = execFileSync("lsof", ["-nP", "-iTCP", "-sTCP:LISTEN", "-a", "-p", String(pid)], { encoding: "utf8" }) } catch (e) { listen = e.stdout ?? "" }
  const cdp = await app.evaluate(({ app }) => app.commandLine.hasSwitch("remote-debugging-port"))
  const ports = listen.trim().split("\n").slice(1).filter(Boolean)
  check("WE-100", "listening ports are only Playwright's debugging ports", cdp && ports.length <= 2 && ports.every(line => /127\.0\.0\.1:\d+ \(LISTEN\)/.test(line)), { cdp, ports })

  // WE-91b ink theme screenshots
  await page.evaluate(() => document.documentElement.classList.replace("paper", "ink"))
  await openFromSidebar(); await shot("12-ink-initial"); await chooseFolder(F.novel); await shot("13-ink-novel"); await closeEntry()
  check("console", "no page errors", errors.length === 0, { errors })
} catch (error) {
  out.error = String(error?.stack ?? error); console.error(error); await shot("zz-error")
} finally {
  out.finishedAt = new Date().toISOString(); out.passed = out.checks.filter(c => c.pass).length; out.failed = out.checks.filter(c => !c.pass).length
  // Evidence holds folder names and titles only; no keys, no model ids.
  await writeFile(`${DIR}/report.json`, JSON.stringify(out, null, 2))
  await app.evaluate(({ app }) => app.quit()).catch(() => {}); await new Promise(r => setTimeout(r, 3000)); try { app.process().kill() } catch {}
  log("done", out.passed, "passed", out.failed, "failed", out.error ? "ERROR" : "")
}
