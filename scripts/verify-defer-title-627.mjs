// docs/627 real-target driver (暂不起名 + list hover): the built app in Electron on an isolated root (model state copied
// from position-616, DeepSeek, no real works). Only dialog.showOpenDialog is replaced in the main process. Renderer, IPC,
// service, model and disk writes run for real. Usage: node scripts/verify-defer-title-627.mjs <label>  (Node 24; build first)
// Rules for the AI part (docs/627-defer-title-test-cases.md §G R-B5): one turn = one author submission; panels get their
// first option, except a question about the book name, which is recorded (DT-64) and answered with its first candidate
// (DT-65). DT-62 passes when the first theme exists and the work still has its placeholder title.
import { _electron as electron } from "playwright"
import { cp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"

const label = process.argv[2]; if (!label) throw Error("usage: <label>")
const TR = `${homedir()}/shakeink-test-roots`
const ROOT = `${TR}/defer-title-627`, BOOT = `${ROOT}-bootstrap`, FOLDERS = `${TR}/defer-title-627-folders/${label}`
const DIR = `${process.cwd()}/docs/627-defer-title-evidence/${label}`
const APP = process.env.SHAKEINK_APP || process.cwd()
const RUNTIME = `${TR}/runtime/LotmVerification.app/Contents/MacOS/Electron`
const MAX_TURNS = Number(process.env.DT_TURNS || 14)
const out = { label, startedAt: new Date().toISOString(), checks: [], observed: [], notExecuted: [], turns: [], dialogCalls: [] }
const t0 = Date.now(), log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1), ...a)
const check = (id, name, cond, data = {}) => { out.checks.push({ id, name, pass: !!cond, ...data }); log(cond ? "PASS" : "FAIL", id, name, JSON.stringify(data).slice(0, 400)) }
const DEFER_HINT = "创作中由 AI 根据主题、设定和剧情起名"
const DEFERRED_LINE = "我想创作一部新小说，书名暂不确定，等主题、设定和剧情成形后请帮我起名。请带我一步步完成它。"
const PREMISE = "故事：雾港小城的邮差林照，每晚收到一封寄给三十年前死者的信，信里写着第二天会发生的命案。他一边送信一边阻止命案，逐渐发现寄信人就是年轻时的自己。女频悬疑，中篇。"
const PLACEHOLDER = /^未命名作品(?: \d+)?$/

await rm(ROOT, { recursive: true, force: true }); await rm(BOOT, { recursive: true, force: true }); await mkdir(ROOT, { recursive: true }); await mkdir(BOOT, { recursive: true })
for (const f of ["state.json", "model-catalogs.json", "shakeink-app.json"]) await cp(`${TR}/position-616/${f}`, `${ROOT}/${f}`)
await writeFile(`${ROOT}/catalog.json`, JSON.stringify({ schemaVersion: 1, revision: 1, value: [] }))
{ const marker = JSON.parse(await readFile(`${ROOT}/shakeink-app.json`, "utf8")), s = await stat(ROOT, { bigint: true })
  await writeFile(`${BOOT}/data-root.json`, JSON.stringify({ schemaVersion: 1, revision: 1, rootId: marker.id, migrationId: null, root: { path: ROOT, device: String(s.dev), inode: String(s.ino) } })) }
await rm(FOLDERS, { recursive: true, force: true })
const F = {}; for (const name of ["ui", "wizard", "chat"]) { F[name] = join(FOLDERS, name); await mkdir(F[name], { recursive: true }) }
await mkdir(DIR, { recursive: true })

const app = await electron.launch({ executablePath: RUNTIME, args: [APP], cwd: APP, env: { ...process.env, SHAKEINK_TEST_ROOT: ROOT }, timeout: 90000 })
const page = await app.firstWindow({ timeout: 90000 }); page.setDefaultTimeout(30000)
const errors = []; page.on("pageerror", e => errors.push(e.message))
const shot = name => page.screenshot({ path: `${DIR}/${name}.png` }).catch(() => {})
const api = path => page.evaluate(async p => (await fetch(p)).json(), path)
const novels = async () => (await api("/api/novels")).novels
const entry = () => page.locator(".we-dialog")
const goButton = () => entry().locator("[data-create-button]")
const editor = () => page.getByTestId("composer-editor")
const source = () => editor().evaluate(el => el.innerText.replace(/\n$/, ""))
const readManifest = dir => readFile(join(dir, "shakeink-work.json"), "utf8").then(JSON.parse).catch(() => null)
const setTheme = name => page.evaluate(n => { document.documentElement.classList.remove("paper", "ink"); document.documentElement.classList.add(n) }, name)
async function openFromSidebar() { await page.locator(".create-actions").getByRole("button", { name: "创建作品" }).click(); await entry().waitFor() }
async function chooseFolder(path) { await app.evaluate((_, p) => { globalThis.__dtQueue.push(p) }, path); await entry().getByRole("button", { name: /^(打开|更换)$/ }).click(); await page.waitForFunction(() => !document.querySelector(".we-dialog .we-spin")); await page.waitForTimeout(200) }
async function aiMenu() { await entry().locator(".we-ai-button").hover(); await entry().locator(".we-ai .we-menu").getByRole("menuitem").first().waitFor(); await page.waitForTimeout(250) }
async function defer() { await aiMenu(); await entry().getByRole("menuitem", { name: /暂不起名/ }).click(); await entry().locator(".we-deferred").waitFor() }
async function closeEntry() { if (await entry().count()) { await entry().locator(".we-footer").getByRole("button", { name: "取消", exact: true }).click(); await entry().waitFor({ state: "hidden" }) } }
async function newConversation() { await page.locator(".create-actions").getByRole("button", { name: "新对话" }).click(); await page.waitForTimeout(800) }
/** Hovered item vs its menu: computed backgrounds (DT-66). */
const hoverLook = selector => page.evaluate(sel => {
  const item = document.querySelector(sel), menu = item?.closest(".we-menu"); if (!item || !menu) return null
  return { item: getComputedStyle(item).backgroundColor, menu: getComputedStyle(menu).backgroundColor }
}, selector)

try {
  await app.evaluate(({ BrowserWindow, dialog }) => {
    const w = BrowserWindow.getAllWindows()[0]; w.unmaximize(); w.setSize(1600, 1100)
    globalThis.__dtQueue = []; globalThis.__dtLog = []
    dialog.showOpenDialog = async (_w, options) => { const o = options ?? _w; const path = globalThis.__dtQueue.shift(); globalThis.__dtLog.push({ title: o?.title, properties: o?.properties }); return path ? { canceled: false, filePaths: [path] } : { canceled: true, filePaths: [] } }
  })
  await page.waitForTimeout(4000)
  for (const name of ["暂不配置", "跳过"]) { const b = page.getByRole("button", { name, exact: true }); if (await b.count()) await b.first().click() }
  await page.locator(".create-actions").waitFor({ timeout: 60000 })

  // DT-60 / DT-66: the dialog in both themes.
  for (const theme of ["paper", "ink"]) {
    await setTheme(theme); await openFromSidebar(); await chooseFolder(F.ui)
    await aiMenu()
    check("DT-30", `${theme}: menu has 暂不起名`, (await entry().locator(".we-ai .we-menu").getByRole("menuitem").allInnerTexts()).some(t => t.startsWith("暂不起名")))
    await entry().locator(".we-ai .we-menu button:nth-child(3)").hover(); await page.waitForTimeout(250)
    const ai = await hoverLook(".we-ai .we-menu button:nth-child(3)")
    check("DT-66", `${theme}: hovered AI naming item differs from the menu`, !!ai && ai.item !== ai.menu && ai.item !== "rgba(0, 0, 0, 0)", ai ?? {})
    await shot(`${theme}-01-ai-menu-hover`)
    await entry().getByRole("menuitem", { name: /暂不起名/ }).click(); await entry().locator(".we-deferred").waitFor(); await page.waitForTimeout(300)
    const box = entry().locator(".we-name input")
    const shape = { readonly: await box.getAttribute("readonly"), label: await box.getAttribute("aria-label"), value: await box.inputValue(), overlay: await entry().locator(".we-deferred").innerText(), focused: await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), go: await goButton().isEnabled() }
    check("DT-60", `${theme}: read-only 暂不起名 with hint and ×, 创建作品 usable`, shape.readonly === "" && shape.label === "作品名称：暂不起名" && shape.value === "" && shape.overlay.includes("暂不起名") && shape.overlay.includes(DEFER_HINT) && shape.focused === "取消暂不起名" && shape.go, shape)
    await shot(`${theme}-02-deferred`)
    await goButton().hover(); await entry().getByRole("menuitem", { name: /对话创建/ }).waitFor()
    await entry().locator(".we-menu-up button:nth-child(2)").hover(); await page.waitForTimeout(250)
    const up = await hoverLook(".we-menu-up button:nth-child(2)")
    check("DT-66", `${theme}: hovered create-mode item differs from the menu`, !!up && up.item !== up.menu && up.item !== "rgba(0, 0, 0, 0)", up ?? {})
    await shot(`${theme}-03-create-menu-hover`)
    await page.mouse.move(5, 5); await page.waitForTimeout(300); await closeEntry()
  }
  await setTheme("paper")

  // DT-63: sidebar → 暂不起名 → 创作向导 → 确定.
  await openFromSidebar(); await chooseFolder(F.wizard); await defer(); await goButton().click(); await entry().waitFor({ state: "hidden" })
  const wizard = page.getByRole("dialog", { name: "创作向导" }); await wizard.waitFor()
  await wizard.getByRole("button", { name: "确定", exact: true }).click(); await wizard.waitFor({ state: "hidden" })
  await page.waitForFunction(() => document.querySelector('[data-testid="composer-editor"]')?.innerText.trim().length > 0, null, { timeout: 15000 }).catch(() => {})
  const wizardFirst = (await source()).split("\n")[0]
  check("DT-63", "wizard prompt has no title on its first line", wizardFirst === "我想创作一部新小说，请带我一步步完成它。", { first: wizardFirst })
  await page.getByText("《未命名作品》（待创建）").first().waitFor({ timeout: 5000 }).then(() => check("DT-63", "composer shows the pending placeholder", true)).catch(() => check("DT-63", "composer shows the pending placeholder", false))
  await newConversation()

  // DT-61: 暂不起名 → 对话创建 → send.
  await app.evaluate(() => { globalThis.__dtLog.length = 0 })
  await openFromSidebar(); await chooseFolder(F.chat); await defer()
  await goButton().hover(); await entry().getByRole("menuitem", { name: /对话创建/ }).click(); await entry().waitFor({ state: "hidden" })
  await page.waitForFunction(t => document.querySelector('[data-testid="composer-editor"]')?.innerText.trim() === t, DEFERRED_LINE, { timeout: 10000 }).catch(() => {})
  check("DT-50", "composer holds the deferred prompt", (await source()) === DEFERRED_LINE, { text: await source() })
  // The author adds the story before sending, as they would.
  await editor().click(); await page.keyboard.press("Meta+ArrowDown"); await page.keyboard.press("Shift+Enter"); await page.keyboard.insertText(PREMISE)
  const before = (await novels()).map(n => n.id)
  await page.getByRole("button", { name: "发送", exact: true }).click()
  let novel = null
  for (let i = 0; i < 60 && !novel; i++) { novel = (await novels()).find(n => !before.includes(n.id)) ?? null; if (!novel) await page.waitForTimeout(500) }
  const manifest = await readManifest(F.chat)
  check("DT-61", "work created in the chosen folder as 未命名作品", !!novel && novel.title === "未命名作品" && manifest?.title === "未命名作品", { title: novel?.title, manifest: manifest && { title: manifest.title, phase: manifest.phase } })
  check("DT-61", "one native dialog for the flow", (await app.evaluate(() => globalThis.__dtLog.slice())).length === 1)
  await page.waitForTimeout(1500)
  // The sidebar rows are buttons, not treeitems; the badge would be a 暂定 label anywhere on the page.
  const rows = await page.getByText("未命名作品", { exact: true }).count(), badges = await page.getByText("暂定", { exact: true }).count()
  check("DT-61", "sidebar shows the work without a 暂定 badge", rows > 0 && badges === 0, { rows, badges })
  out.novelId = novel?.id

  // DT-62 / DT-64 / DT-65: let the AI work through the theme and beyond.
  const panel = page.getByTestId("ask-user-panel")
  const generating = () => page.getByRole("button", { name: /^停止/ }).count()
  const waitTurn = async (limit = Number(process.env.DT_TURN_MS || 1200000)) => {
    const end = Date.now() + limit
    while (Date.now() < end) { if (await panel.count() && await panel.isVisible()) return "panel"; if (!(await generating())) { await page.waitForTimeout(3000); if (!(await generating()) && !(await panel.count())) return "idle" } await page.waitForTimeout(2000) }
    return "timeout"
  }
  const send = async text => { await editor().click(); await page.keyboard.press("Meta+A"); await page.keyboard.press("Backspace"); await page.keyboard.insertText(text); await page.getByRole("button", { name: "发送", exact: true }).click() }
  let themeSeen = false, named = null, nudges = 0
  for (let turn = 0; turn < MAX_TURNS && novel; turn++) {
    const state = await waitTurn(); await shot(`t${String(turn).padStart(2, "0")}-${state}`)
    const title = (await novels()).find(n => n.id === novel.id)?.title
    const theme = (await api(`/api/novels/${novel.id}/theme`)).theme
    const record = { turn, state, title, theme: theme ? { title: theme.title, synopsis: theme.synopsis, channel: theme.channel, genre: theme.genre, length: theme.length, tags: theme.tags, sellingPoints: theme.sellingPoints, targetAudience: theme.targetAudience } : null }
    out.turns.push(record); log("turn", turn, state, title, theme ? "theme" : "no theme")
    if (theme && !themeSeen) {
      themeSeen = true
      const cards = (await page.locator("body").innerText()).match(/书名待作者选定，已保留「[^」]+」/g) ?? []
      check("DT-62", "first theme keeps the placeholder title", PLACEHOLDER.test(title ?? "") && PLACEHOLDER.test(theme.title), { turn, title, themeTitle: theme.title, guardNotes: cards.length })
    }
    if (!PLACEHOLDER.test(title ?? "") && !named) { check("DT-62", "no rename before the author chose", false, { turn, title }); break }
    if (state === "timeout") break
    if (state === "panel") {
      const text = await panel.innerText(); record.panel = text.slice(0, 1200)
      // A panel can hold several questions; the book-name one is the question whose options are titles in 《》.
      const questionCount = Math.max(1, await panel.locator('[data-testid^="ask-option-"][data-testid$="-0"]').count())
      let nameQuestion = -1; const optionTexts = []
      for (let qi = 0; qi < questionCount; qi++) {
        const o = panel.locator(`[data-testid^="ask-option-${qi}-"]:not([data-testid$="-other"])`), texts = []
        for (let oi = 0; oi < await o.count(); oi++) texts.push((await o.nth(oi).innerText()).trim())
        optionTexts.push(texts); if (nameQuestion < 0 && texts.filter(t => /《[^》]+》/.test(t)).length >= 2) nameQuestion = qi
      }
      if (nameQuestion >= 0) {
        const options = optionTexts[nameQuestion]
        out.observed.push({ id: "DT-64", turn, question: text.slice(0, 600), options })
        const pick = /《([^》]+)》/.exec(options[0])?.[1] ?? null
        const themeBefore = record.theme
        for (let qi = 0; qi < questionCount; qi++) await panel.locator(`[data-testid="ask-option-${qi}-0"]`).click()
        await page.waitForTimeout(800)
        const submit = panel.getByTestId("ask-submit"); if (await submit.count() && await submit.isVisible() && await submit.isEnabled()) await submit.click()
        await waitTurn()
        let after = null; for (let i = 0; i < 30; i++) { after = (await novels()).find(n => n.id === novel.id)?.title; if (after && !PLACEHOLDER.test(after)) break; await page.waitForTimeout(1000) }
        const themeAfter = (await api(`/api/novels/${novel.id}/theme`)).theme
        named = after
        check("DT-65", "the chosen candidate becomes the title", !!after && !PLACEHOLDER.test(after) && (!pick || after.replace(/[《》\s]/g, "") === pick.replace(/\s/g, "")), { pick, after, themeTitle: themeAfter?.title })
        if (themeBefore && themeAfter) {
          const keys = ["synopsis", "channel", "genre", "length", "tags", "sellingPoints", "targetAudience"], changed = keys.filter(k => JSON.stringify(themeBefore[k]) !== JSON.stringify(themeAfter[k]))
          check("DT-65", "other theme fields unchanged by the rename", changed.length === 0, { changed })
        }
        await shot("90-named"); break
      }
      for (let qi = 0; qi < Math.max(1, await panel.locator('[data-testid^="ask-option-"][data-testid$="-0"]').count()); qi++) { const o = panel.locator(`[data-testid^="ask-option-${qi}-"]`); if (await o.count()) await o.first().click() }
      await page.waitForTimeout(800)
      const submit = panel.getByTestId("ask-submit"); if (await panel.count() && await submit.count() && await submit.isVisible() && await submit.isEnabled()) await submit.click()
      continue
    }
    const nav = page.getByTestId("story-task-navigation")
    if (await nav.count() && await nav.isVisible()) {
      const options = nav.locator("button"), texts = await options.allInnerTexts(); record.nav = texts.slice(0, 10).map(t => t.slice(0, 60))
      let at = texts.findIndex(t => /主题/.test(t)); if (at < 0) at = texts.findIndex(t => /采用|继续|角色|世界|剧情/.test(t)); if (at < 0) at = 0
      if (texts.length) { await options.nth(at).click(); await page.waitForTimeout(2000); continue }
    }
    if (nudges++ < 6) await send(themeSeen ? "请继续推进：完善主要角色、世界观和主线剧情。" : "请先把主题定下来。")
  }
  if (!themeSeen) out.notExecuted.push({ id: "DT-62", reason: `no theme within ${MAX_TURNS} turns` })
  if (!out.observed.length) out.notExecuted.push({ id: "DT-64", reason: `no book-name question within ${MAX_TURNS} turns (未观察到)` })
  check("console", "no page errors", errors.length === 0, { errors: errors.slice(0, 5) })
} catch (error) {
  out.error = String(error?.stack ?? error).slice(0, 3000); console.error(error); await shot("zz-error")
} finally {
  out.finishedAt = new Date().toISOString(); out.passed = out.checks.filter(c => c.pass).length; out.failed = out.checks.filter(c => !c.pass).length
  // Evidence holds titles, theme text and panel text only; no keys, no model ids.
  await writeFile(`${DIR}/report.json`, JSON.stringify(out, null, 2))
  await app.evaluate(({ app }) => app.quit()).catch(() => {}); await new Promise(r => setTimeout(r, 3000)); try { app.process().kill() } catch {}
  log("done", out.passed, "passed", out.failed, "failed", out.error ? "ERROR" : "")
}
