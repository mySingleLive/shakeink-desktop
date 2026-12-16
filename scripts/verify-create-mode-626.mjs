// docs/626 real-target driver (创作向导 / 对话创建 menu on the 创建作品 button): the built app in Electron on an isolated
// root (model state copied from position-616, no real works). Only dialog.showOpenDialog is replaced in the main
// process: it returns the prepared test folder and records each call's title/properties. Renderer, IPC, service and
// disk writes run for real. Usage: node scripts/verify-create-mode-626.mjs <label>   (Node 24; `npm run build` first)
import { _electron as electron } from "playwright"
import { cp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"

const label = process.argv[2]; if (!label) throw Error("usage: <label>")
const TR = `${homedir()}/shakeink-test-roots`
const ROOT = `${TR}/create-mode-626`, BOOT = `${ROOT}-bootstrap`, FOLDERS = `${TR}/create-mode-626-folders/${label}`
const DIR = process.env.CM_EVIDENCE || `${process.cwd()}/docs/626-create-mode-menu-evidence/${label}`
const APP = process.env.SHAKEINK_APP || process.cwd()
const RUNTIME = `${TR}/runtime/LotmVerification.app/Contents/MacOS/Electron`
const out = { label, startedAt: new Date().toISOString(), checks: [], notExecuted: [], dialogCalls: [] }
const t0 = Date.now(), log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1), ...a)
const check = (id, name, cond, data = {}) => { out.checks.push({ id, name, pass: !!cond, ...data }); log(cond ? "PASS" : "FAIL", id, name, JSON.stringify(data).slice(0, 300)) }
const CHAT_LINE = t => `我想创作一部新小说，书名是《${t}》，请带我一步步完成它。`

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
  return { chat: await mk("雾港来信"), wizard: await mk("长灯照雪"), replace: await mk("替换确认"), narrow: await mk("窄窗口"), genre: await mk("青崖问剑"), novel: await mk("青崖剑录", { "正文/第001章.txt": "第一章 山门\n沈砚下山。" }) }
}

await prepareRoot(); const F = await prepareFolders(); await mkdir(DIR, { recursive: true })
const app = await electron.launch({ executablePath: RUNTIME, args: [APP], cwd: APP, env: { ...process.env, SHAKEINK_TEST_ROOT: ROOT }, timeout: 90000 })
const page = await app.firstWindow({ timeout: 90000 }); page.setDefaultTimeout(30000)
const errors = []; page.on("pageerror", e => errors.push(e.message))
const shot = name => page.screenshot({ path: `${DIR}/${name}.png` }).catch(() => {})
const nextFolder = path => app.evaluate((_, p) => { globalThis.__cmQueue.push(p) }, path)
const dialogLog = () => app.evaluate(() => globalThis.__cmLog.slice())
const resetLog = () => app.evaluate(() => { globalThis.__cmLog.length = 0 })
const novels = () => page.evaluate(async () => (await (await fetch("/api/novels")).json()).novels)
const entry = () => page.locator(".we-dialog")
const goButton = () => entry().locator("[data-create-button]")
const editor = () => page.getByTestId("composer-editor")
const source = () => editor().evaluate(el => el.innerText.replace(/\n$/, ""))
const readManifest = dir => readFile(join(dir, "shakeink-work.json"), "utf8").then(JSON.parse).catch(() => null)
async function openFromSidebar() { await page.locator(".create-actions").getByRole("button", { name: "创建作品" }).click(); await entry().waitFor() }
async function chooseFolder(path) { await nextFolder(path); await entry().getByRole("button", { name: /^(打开|更换)$/ }).click(); await page.waitForFunction(() => !document.querySelector(".we-dialog .we-spin")); await page.waitForTimeout(200) }
async function closeEntry() { if (await entry().count()) { await entry().getByRole("button", { name: "取消" }).click(); await entry().waitFor({ state: "hidden" }) } }
async function stopGeneration() { const stop = page.getByRole("button", { name: /^停止/ }); for (let i = 0; i < 20; i++) { if (await stop.count()) { await stop.first().click().catch(() => {}); return } await page.waitForTimeout(500) } }
async function chooseChat() { await goButton().hover(); await page.getByRole("menuitem", { name: /对话创建/ }).click() }
/** Focus on the composer with a collapsed selection whose text before it is the whole draft. */
const caretAtEnd = () => page.evaluate(() => {
  const ed = document.querySelector('[data-testid="composer-editor"]'), sel = window.getSelection()
  if (document.activeElement !== ed || !sel?.rangeCount || !ed.contains(sel.focusNode) || !sel.isCollapsed) return false
  const r = document.createRange(); r.selectNodeContents(ed); r.setEnd(sel.focusNode, sel.focusOffset)
  return r.toString() === ed.textContent
})
async function waitCaret() { for (let i = 0; i < 30; i++) { if (await caretAtEnd()) return true; await page.waitForTimeout(100) } return false }
const workspaceNav = () => page.getByRole("navigation", { name: "创作工作区" })
/** The sidebar's 新建对话; in a narrow window the sidebar pane is shown first, then the chat pane again. */
async function newConversation() {
  const narrow = await workspaceNav().isVisible()
  if (narrow) { await workspaceNav().getByRole("button", { name: "作品目录" }).click(); await page.waitForTimeout(600) }
  await page.locator(".create-actions").getByRole("button", { name: "新建对话" }).click(); await page.waitForTimeout(600)
  if (narrow && await workspaceNav().getByRole("button", { name: "返回对话" }).getAttribute("aria-pressed") !== "true") { await workspaceNav().getByRole("button", { name: "返回对话" }).click(); await page.waitForTimeout(600) }
}

try {
  await app.evaluate(({ BrowserWindow, dialog }) => {
    const w = BrowserWindow.getAllWindows()[0]; w.unmaximize(); w.setSize(1600, 1100)
    globalThis.__cmQueue = []; globalThis.__cmLog = []
    dialog.showOpenDialog = async (_w, options) => { const o = options ?? _w; const path = globalThis.__cmQueue.shift(); globalThis.__cmLog.push({ title: o?.title, properties: o?.properties }); return path ? { canceled: false, filePaths: [path] } : { canceled: true, filePaths: [] } }
  })
  await page.waitForTimeout(4000)
  for (const name of ["暂不配置", "跳过"]) { const b = page.getByRole("button", { name, exact: true }); if (await b.count()) await b.first().click() }
  await page.locator(".create-actions").waitFor({ timeout: 60000 })

  // CM-40/41 sidebar → empty folder → hover menu → 对话创建
  await resetLog(); await openFromSidebar(); await chooseFolder(F.chat)
  await entry().getByLabel("作品名称").fill("雾港来信·626")
  check("CM-11", "empty folder + name: button has the menu", await goButton().getAttribute("aria-haspopup") === "menu" && !!(await entry().locator(".we-chev").count()))
  await goButton().hover(); await page.getByRole("menuitem", { name: /对话创建/ }).waitFor(); await page.waitForTimeout(300)
  check("CM-40", "hover shows 创作向导 / 对话创建", (await page.getByRole("menuitem").allTextContents()).join("|") === "创作向导选择题材和模板，逐步生成提示词|对话创建直接在对话中和 AI 商量")
  await shot("01-menu")
  await page.getByRole("menuitem", { name: /对话创建/ }).click(); await entry().waitFor({ state: "hidden" })
  await page.waitForFunction(t => document.querySelector('[data-testid="composer-editor"]')?.innerText.trim() === t, CHAT_LINE("雾港来信·626"), { timeout: 10000 }).catch(() => {})
  check("CM-41", "composer holds the prompt", await source() === CHAT_LINE("雾港来信·626"), { text: await source() })
  check("CM-41", "composer focused, caret at the end", await waitCaret())
  check("CM-41", "work menu shows the pending title", !!(await page.getByText("《雾港来信·626》（待创建）").count()))
  check("CM-41", "no work created yet", (await readManifest(F.chat)) === null && !(await novels()).some(n => n.title === "雾港来信·626"))
  check("CM-41", "no wizard opened", !(await page.getByRole("dialog", { name: "创作向导" }).count()))
  await shot("02-chat-filled")

  // CM-42/48 send: the work is created in the chosen folder without another folder dialog
  const before = (await novels()).map(n => n.id)
  await page.getByRole("button", { name: "发送", exact: true }).click()
  let created = null; for (let i = 0; i < 60 && !created; i++) { created = (await novels()).find(n => !before.includes(n.id)) ?? null; if (!created) await page.waitForTimeout(500) }
  await stopGeneration()
  const calls = await dialogLog(); out.dialogCalls.push({ case: "CM-42", calls })
  const manifest = await readManifest(F.chat)
  check("CM-42", "one native dialog for the whole flow", calls.length === 1, { calls })
  check("CM-48", "manifest in the chosen folder has the title", !!created && manifest?.title === "雾港来信·626" && manifest?.phase === "ready" && created.title === "雾港来信·626", { manifest: manifest && { title: manifest.title, phase: manifest.phase } })
  await page.waitForTimeout(800)
  check("CM-48", "sidebar shows the new work", !!(await page.locator(".sidebar-navigation").getByText("雾港来信·626").count()))
  await shot("03-created")

  // CM-43 a click on the button is the wizard; its prompt names the book
  await newConversation()
  await openFromSidebar(); await chooseFolder(F.wizard); await entry().getByLabel("作品名称").fill("长灯照雪")
  await goButton().click(); await entry().waitFor({ state: "hidden" })
  const wizard = page.getByRole("dialog", { name: "创作向导" }); await wizard.waitFor()
  await wizard.getByRole("button", { name: "确定", exact: true }).click()
  const replaceWizard = wizard.getByRole("button", { name: "仍要替换" }); if (await replaceWizard.count()) await replaceWizard.click()
  await wizard.waitFor({ state: "hidden" }); await page.waitForTimeout(500)
  check("CM-43", "wizard prompt first line names the book", (await source()).split("\n")[0] === "我想创作一部新小说《长灯照雪》，请带我一步步完成它。", { first: (await source()).split("\n")[0] })
  await shot("04-wizard-draft")

  // CM-45 the composer now holds the wizard draft: 对话创建 asks first
  await openFromSidebar(); await chooseFolder(F.replace); await entry().getByLabel("作品名称").fill("替换确认")
  await chooseChat()
  const asked = !!(await entry().getByText("将替换输入框已有内容，确认？", { exact: true }).count())
  check("CM-45", "replace question shown, focus on 仍要替换", asked && await page.evaluate(() => document.activeElement?.textContent) === "仍要替换")
  await shot("05-replace-ask")
  await entry().getByRole("button", { name: "仍要替换" }).click(); await entry().waitFor({ state: "hidden" }); await page.waitForTimeout(500)
  check("CM-45", "draft replaced by the chat prompt", await source() === CHAT_LINE("替换确认"))

  // CM-44 narrow window, chat pane hidden behind 作品目录, started from the sidebar
  await newConversation()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(800, 700)); await page.waitForTimeout(1200)
  await workspaceNav().getByRole("button", { name: "作品目录" }).click(); await page.waitForTimeout(800)
  const chatHidden = await page.evaluate(() => document.querySelector(".dashboard-shell")?.getAttribute("data-narrow-pane"))
  await openFromSidebar(); await chooseFolder(F.narrow); await entry().getByLabel("作品名称").fill("窄窗口")
  await chooseChat(); await entry().waitFor({ state: "hidden" })
  check("CM-44", "chat pane shown again with the prompt, caret at the end", chatHidden === "sidebar" && await waitCaret() && await source() === CHAT_LINE("窄窗口"), { chatHidden, pane: await page.evaluate(() => document.querySelector(".dashboard-shell")?.getAttribute("data-narrow-pane")) })
  check("CM-44", "sidebar wizard not opened", !(await page.getByRole("dialog", { name: "创作向导" }).count()))
  await shot("06-narrow-chat")

  // CM-47 genre card 仙侠 at 800×700 → 对话创建
  await newConversation()
  const card = page.getByTestId("chat-empty-state").getByRole("button", { name: /^仙侠/ })
  if (await card.count()) {
    await card.click(); await entry().waitFor(); await chooseFolder(F.genre); await entry().getByLabel("作品名称").fill("青崖问剑")
    await chooseChat(); await entry().waitFor({ state: "hidden" })
    check("CM-47", "genre card prompt adds 题材：仙侠, caret at the end", await waitCaret() && await source() === CHAT_LINE("青崖问剑") + "\n题材：仙侠", { text: await source() })
    await shot("07-genre-chat")
  } else out.notExecuted.push({ id: "CM-47", reason: "新会话首屏未出现题材卡" })

  // CM-46 regression: import and open folders keep a plain button
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1600, 1100)); await page.waitForTimeout(1000)
  await openFromSidebar(); await chooseFolder(F.novel)
  check("CM-46", "novel folder: 导入作品 without menu", (await entry().locator(".we-footer").getByRole("button", { name: "导入作品", exact: true }).count()) === 1 && !(await goButton().count()))
  await chooseFolder(F.chat)
  check("CM-46", "work folder: 打开作品 without menu", (await entry().locator(".we-footer").getByRole("button", { name: "打开作品", exact: true }).count()) === 1 && !(await goButton().count()))
  await closeEntry()
  await page.evaluate(() => document.documentElement.classList.replace("paper", "ink"))
  await openFromSidebar(); await chooseFolder(F.replace)
  await entry().getByLabel("作品名称").fill("玄墨截图"); await goButton().hover(); await page.getByRole("menuitem").first().waitFor(); await page.waitForTimeout(300); await shot("08-ink-menu")
  // 644: menus use the unified menu surface (--menu-shadow); the 按要求起名 popup keeps only the 1px ring.
  const shadow = sel => page.evaluate(s => document.querySelector(s) && getComputedStyle(document.querySelector(s)).boxShadow, sel)
  const ring = value => !!value && !/,/.test(value.replace(/\([^)]*\)/g, "")) && !/\b(10|14)px\b/.test(value)
  const menuShadow = await page.evaluate(() => { const probe = document.createElement("div"); probe.style.boxShadow = "var(--menu-shadow)"; document.body.append(probe); const out = getComputedStyle(probe).boxShadow; probe.remove(); return out })
  const upShadow = await shadow("#we-go-menu")
  check("CM-60", "创建作品 menu uses the unified --menu-shadow", upShadow === menuShadow, { boxShadow: upShadow })
  await entry().getByLabel("作品名称").click(); await entry().locator(".we-ai-button").hover(); await page.getByRole("menuitem", { name: /按要求起名/ }).waitFor(); await page.waitForTimeout(300)
  const aiShadow = await shadow("#we-ai-menu")
  check("CM-60", "AI naming menu uses the unified --menu-shadow", aiShadow === menuShadow, { boxShadow: aiShadow }); await shot("09-ink-ai-menu")
  await page.getByRole("menuitem", { name: /按要求起名/ }).click(); await entry().locator(".we-pop").waitFor(); await page.waitForTimeout(300)
  const popShadow = await shadow(".we-pop")
  check("CM-60", "按要求起名 popup has no outer glow", ring(popShadow), { boxShadow: popShadow }); await shot("10-ink-ai-pop")
  await entry().locator(".we-pop").getByRole("button", { name: "取消" }).click(); await closeEntry()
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
