// docs/628 real-target driver (创作向导自定义标签): the built app in Electron on an isolated root.
// Only dialog.showOpenDialog / showSaveDialog are replaced in the main process; renderer, IPC, service and
// disk writes run for real. Usage: node scripts/verify-custom-tags-628.mjs <label>   (Node 24; `npm run build` first)
import { _electron as electron } from "playwright"
import { chmod, cp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"

const label = process.argv[2]; if (!label) throw Error("usage: <label>")
const TR = `${homedir()}/shakeink-test-roots`
const ROOT = `${TR}/custom-tags-628`, BOOT = `${ROOT}-bootstrap`, FOLDERS = `${TR}/custom-tags-628-folders/${label}`
const DIR = process.env.CT_EVIDENCE || `${process.cwd()}/docs/628-custom-wizard-tags-evidence/${label}`
const APP = process.env.SHAKEINK_APP || process.cwd()
const RUNTIME = `${TR}/runtime/LotmVerification.app/Contents/MacOS/Electron`
const out = { label, startedAt: new Date().toISOString(), checks: [], notExecuted: [], dialogCalls: [] }
const t0 = Date.now(), log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1), ...a)
const check = (id, name, cond, data = {}) => { out.checks.push({ id, name, pass: !!cond, ...data }); log(cond ? "PASS" : "FAIL", id, name, JSON.stringify(data).slice(0, 300)) }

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
  const mk = async name => { const d = join(FOLDERS, name); await mkdir(d, { recursive: true }); return d }
  return { first: await mk("自定义标签验证"), second: await mk("自定义题材建书") }
}

await prepareRoot(); const F = await prepareFolders(); await mkdir(DIR, { recursive: true })

async function launch() {
  const app = await electron.launch({ executablePath: RUNTIME, args: [APP], cwd: APP, env: { ...process.env, SHAKEINK_TEST_ROOT: ROOT }, timeout: 90000 })
  const page = await app.firstWindow({ timeout: 90000 }); page.setDefaultTimeout(30000)
  const errors = []; page.on("pageerror", e => errors.push(e.message))
  await app.evaluate(({ BrowserWindow, dialog }) => {
    const w = BrowserWindow.getAllWindows()[0]; w.unmaximize(); w.setSize(1600, 1100)
    globalThis.__ctQueue = []; globalThis.__ctLog = []
    dialog.showOpenDialog = async (_w, options) => { const o = options ?? _w; const path = globalThis.__ctQueue.shift(); globalThis.__ctLog.push({ kind: "open", title: o?.title }); return path ? { canceled: false, filePaths: [path] } : { canceled: true, filePaths: [] } }
    dialog.showSaveDialog = async (_w, options) => { const o = options ?? _w; globalThis.__ctLog.push({ kind: "save", title: o?.title }); return { canceled: false, filePath: globalThis.__ctSavePath } }
  })
  await page.waitForTimeout(4000)
  for (const name of ["暂不配置", "跳过"]) { const b = page.getByRole("button", { name, exact: true }); if (await b.count()) await b.first().click() }
  await page.locator(".create-actions").waitFor({ timeout: 60000 })
  return { app, page, errors }
}

const entryOf = page => page.locator(".we-dialog")
const wizardOf = page => page.getByRole("dialog", { name: "创作向导", exact: true })
async function openWizard(page, folder, name) {
  await page.locator(".create-actions").getByRole("button", { name: "创建作品" }).click()
  const entry = entryOf(page); await entry.waitFor()
  await session.app.evaluate((_, p) => { globalThis.__ctQueue.push(p) }, folder)
  await entry.getByRole("button", { name: /^(打开|更换)$/ }).click()
  await page.waitForFunction(() => !document.querySelector(".we-dialog .we-spin")); await page.waitForTimeout(200)
  await entry.getByLabel("作品名称").fill(name)
  await entry.locator("[data-create-button]").click(); await entry.waitFor({ state: "hidden" })
  const wizard = wizardOf(page); await wizard.waitFor()
  // 等本地模板加载完成，否则模板列表基线会只读到空白卡
  await page.getByText("正在读取本地模板…").waitFor({ state: "detached", timeout: 20000 }).catch(() => {})
  await wizard.getByTestId("wizard-templates").locator("button").nth(1).waitFor({ timeout: 20000 }).catch(() => {})
  return wizard
}
const addButton = (page, name) => page.getByRole("button", { name: `添加自定义${name}`, exact: true })
const popupOf = (page, name) => page.getByRole("dialog", { name: `添加自定义${name}`, exact: true })
const chipOf = (page, name) => page.getByRole("button", { name, exact: true })
const removeOf = (page, name) => page.getByRole("button", { name: `删除自定义标签「${name}」`, exact: true })
async function addTag(page, group, name) {
  await addButton(page, group).click()
  const popup = popupOf(page, group); await popup.waitFor()
  await page.getByPlaceholder(`${group}名称`).fill(name)
  await page.getByRole("button", { name: "添加", exact: true }).click()
  await popup.waitFor({ state: "detached" })
}
const readState = async () => JSON.parse(await readFile(join(ROOT, "state.json"), "utf8"))
const customTags = async () => (await readState()).value.settings.creationWizard?.customTags ?? null
const templateTitles = wizard => wizard.getByTestId("wizard-templates").locator("button").allInnerTexts()

let session = await launch()
// openWizard 读取当前会话；重开应用后 session 会重新赋值
try {
  // CTE-07 基线：未选任何条件时的模板列表
  let wizard = await openWizard(session.page, F.first, "自定义标签验证")
  const baselineTitles = await templateTitles(wizard)

  // CTE-01 添加五类自定义标签并落盘
  await addTag(session.page, "题材", "赛博修仙")
  await addTag(session.page, "题材子类", "机甲修真")
  await addTag(session.page, "背景", "废土")
  await addTag(session.page, "风格", "赛博")
  await addTag(session.page, "情节", "第四天灾")
  const saved = await customTags()
  check("CTE-01", "五类自定义标签写入 state.json", !!saved && saved.genres.includes("赛博修仙") && saved.sub["赛博修仙"]?.includes("机甲修真") && saved.bg.includes("废土") && saved.style.includes("赛博") && saved.flow.includes("第四天灾"), { saved })
  await session.page.screenshot({ path: `${DIR}/01-added.png` }).catch(() => {})

  // CTE-07 自定义值不改变模板列表
  const afterCustom = await templateTitles(wizard)
  check("CTE-07", "选中自定义题材与标签后模板列表不变", JSON.stringify(afterCustom) === JSON.stringify(baselineTitles), { before: baselineTitles.length, after: afterCustom.length })

  // CTE-03 删除一个自定义标签（背景），随后重开验证
  await chipOf(session.page, "废土").hover(); await session.page.waitForTimeout(300)
  await removeOf(session.page, "废土").click()
  await chipOf(session.page, "废土").waitFor({ state: "detached" })
  await session.page.waitForTimeout(500)
  const afterRemove = await customTags()
  check("CTE-03a", "删除后 state.json 中该标签消失", !!afterRemove && !afterRemove.bg.includes("废土") && afterRemove.genres.includes("赛博修仙"), { afterRemove })

  await wizard.getByRole("button", { name: "取消", exact: true }).click()
  await wizard.waitFor({ state: "hidden" })
  await session.app.close()

  // CTE-02 / CTE-03 / CTE-04 重开应用后仍在
  session = await launch()
  wizard = await openWizard(session.page, F.first, "自定义标签验证")
  const genres = await wizard.getByRole("button", { name: "赛博修仙", exact: true }).count()
  const removed = await wizard.getByRole("button", { name: "废土", exact: true }).count()
  check("CTE-02", "重开应用后自定义题材仍在", genres === 1, { genres })
  check("CTE-03b", "重开后已删除的标签不再出现", removed === 0, { removed })
  await chipOf(session.page, "赛博修仙").click()
  const sub = await wizard.getByRole("button", { name: "机甲修真", exact: true }).count()
  check("CTE-04", "重开后自定义子类仍在且归属该题材", sub === 1, { sub })
  await session.page.screenshot({ path: `${DIR}/02-reopened.png` }).catch(() => {})
  await wizard.getByRole("button", { name: "取消", exact: true }).click()
  await wizard.waitFor({ state: "hidden" })

  // CTE-05 用自定义题材建书并发送，定位不再待确认
  wizard = await openWizard(session.page, F.second, "自定义题材建书")
  await chipOf(session.page, "赛博修仙").click()
  await wizard.getByRole("button", { name: "确定", exact: true }).click()
  const replace = wizard.getByRole("button", { name: "仍要替换" }); if (await replace.count()) await replace.click()
  await wizard.waitFor({ state: "hidden" }); await session.page.waitForTimeout(800)
  const before = (await session.page.evaluate(async () => (await (await fetch("/api/novels")).json()).novels)).map(n => n.id)
  await session.page.getByRole("button", { name: "发送", exact: true }).click()
  let created = null
  for (let i = 0; i < 60 && !created; i++) {
    created = (await session.page.evaluate(async () => (await (await fetch("/api/novels")).json()).novels)).find(n => !before.includes(n.id)) ?? null
    if (!created) await session.page.waitForTimeout(500)
  }
  const stop = session.page.getByRole("button", { name: /^停止/ })
  for (let i = 0; i < 20 && await stop.count(); i++) { await stop.first().click().catch(() => {}); await session.page.waitForTimeout(500) }
  let authorPosition = null
  if (created) {
    const theme = await session.page.evaluate(async id => (await (await fetch(`/api/novels/${id}/theme`)).json()).theme, created.id)
    authorPosition = theme?.authorPosition ?? null
  }
  check("CTE-05", "建书后 authorPosition.genre 为自定义题材且无题材待确认", !!authorPosition && authorPosition.genre === "赛博修仙" && !(authorPosition.pending ?? []).some(p => p.field === "genre"), { authorPosition })

  // CTE-06 真实写入失败：隔离根不可写 → 界面提示并回滚；随后仍可关窗、配置导出仍可用
  wizard = await openWizard(session.page, F.first, "写入失败验证")
  await chmod(ROOT, 0o500)
  let failed = false, errorText = ""
  try {
    await addButton(session.page, "背景").click()
    await session.page.getByPlaceholder("背景名称").fill("只读失败")
    await session.page.getByRole("button", { name: "添加", exact: true }).click()
    await popupOf(session.page, "背景").getByRole("alert").waitFor({ timeout: 15000 })
    errorText = (await popupOf(session.page, "背景").getByRole("alert").textContent()) ?? ""
    failed = true
  } catch (cause) { log("CTE-06 add failed as expected?", String(cause).slice(0, 200)) }
  const rolledBack = (await chipOf(session.page, "只读失败").count()) === 0
  await chmod(ROOT, 0o700)
  check("CTE-06a", "真实写入失败时界面提示且标签回滚", failed && rolledBack && errorText.length > 0, { errorText, rolledBack })

  const savePath = join(DIR, "exported-config.json")
  await session.app.evaluate((_, p) => { globalThis.__ctSavePath = p }, savePath)
  let exportedOk = false
  try {
    exportedOk = await session.page.evaluate(async () => (await window.desktop.configuration({ type: "export", sessionId: crypto.randomUUID() })) === true)
  } catch (cause) { log("CTE-06b export error", String(cause).slice(0, 200)) }
  const exportedText = await readFile(savePath, "utf8").catch(() => null)
  check("CTE-06b", "失败后配置导出仍可用且不含自定义标签", exportedOk && !!exportedText && !exportedText.includes("赛博修仙") && !exportedText.includes("creationWizard"), { exportedOk, bytes: exportedText ? exportedText.length : null })

  // 先关掉浮框与向导，避免模态层挡住关窗流程；关窗判据是窗口被销毁（macOS 上关窗不等于退出应用）
  try {
    await session.page.keyboard.press("Escape").catch(() => {})
    await wizard.getByRole("button", { name: "取消", exact: true }).first().click()
    await wizard.waitFor({ state: "hidden" })
  } catch (cause) { log("CTE-06c wizard close", String(cause).slice(0, 160)) }
  let closed = false
  try {
    await session.app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0]?.close() })
    for (let i = 0; i < 60 && !closed; i++) {
      try {
        closed = await session.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().every(w => w.isDestroyed()))
      } catch { closed = true }
      if (!closed) await new Promise(resolve => setTimeout(resolve, 500))
    }
  } catch (cause) { log("CTE-06c close error", String(cause).slice(0, 200)) }
  check("CTE-06c", "失败后窗口仍能真正关闭", closed)
  check("PAGE", "全程无页面脚本错误", session.errors.length === 0, { errors: session.errors })
} catch (cause) {
  log("DRIVER ERROR", String(cause))
  out.driverError = String(cause)
} finally {
  try { await session.app.close() } catch { /* 已关闭 */ }
  out.finishedAt = new Date().toISOString()
  await writeFile(join(DIR, "result.json"), JSON.stringify(out, null, 2) + "\n")
  const failed = out.checks.filter(c => !c.pass)
  log(`SUMMARY ${out.checks.length - failed.length}/${out.checks.length} passed`)
  if (failed.length) process.exitCode = 1
}