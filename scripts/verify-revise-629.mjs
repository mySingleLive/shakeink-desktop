// docs/629 real-target driver (「告诉 AI 怎么改」): the built app in Electron on an isolated root (model state copied from
// position-616, DeepSeek, no real works). Only dialog.showOpenDialog is replaced in the main process. Renderer, IPC,
// service, model and disk writes run for real. Every key goes through webContents.sendInputEvent (memory 598).
// Usage: npm run build && node scripts/verify-revise-629.mjs <label>   (Node 24)   RV_TURNS / RV_TURN_MS tune the AI part.
// Cases: docs/629-revise-current-version-test-cases.md §4 (RE-01–RE-06).
import { _electron as electron } from "playwright"
import { createHash } from "node:crypto"
import { cp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"

const label = process.argv[2]; if (!label) throw Error("usage: <label>")
const TR = `${homedir()}/shakeink-test-roots`
const ROOT = `${TR}/revise-629`, BOOT = `${ROOT}-bootstrap`, FOLDER = `${TR}/revise-629-folders/${label}`
const DIR = `${process.cwd()}/docs/629-revise-current-version-evidence/${label}`
const APP = process.env.SHAKEINK_APP || process.cwd()
const RUNTIME = `${TR}/runtime/LotmVerification.app/Contents/MacOS/Electron`
const MAX_TURNS = Number(process.env.RV_TURNS || 16), TURN_MS = Number(process.env.RV_TURN_MS || 1200000)
const MARK = "赤霄律"
const out = { label, startedAt: new Date().toISOString(), checks: [], notExecuted: [], turns: [], simulated: [] }
const t0 = Date.now(), log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1), ...a)
const check = (id, name, cond, data = {}) => { out.checks.push({ id, name, pass: !!cond, ...data }); log(cond ? "PASS" : "FAIL", id, name, JSON.stringify(data).slice(0, 400)) }
const hash = v => createHash("sha256").update(JSON.stringify(v ?? null)).digest("hex").slice(0, 16)
const PROMPT = "我想创作一部新小说《玄梁旧事》，请带我一步步完成它。\n故事：玄梁王朝以「顺律」划分九等人，底层少女沈砚在律司当抄录吏，偶然发现顺律的原本被人篡改。她借抄录之便追查篡改者，卷入朝堂与宗门的暗斗。男频架空权谋，中篇。"

await rm(ROOT, { recursive: true, force: true }); await rm(BOOT, { recursive: true, force: true }); await mkdir(ROOT, { recursive: true }); await mkdir(BOOT, { recursive: true })
for (const f of ["state.json", "model-catalogs.json", "shakeink-app.json"]) await cp(`${TR}/position-616/${f}`, `${ROOT}/${f}`)
await writeFile(`${ROOT}/catalog.json`, JSON.stringify({ schemaVersion: 1, revision: 1, value: [] }))
{ const marker = JSON.parse(await readFile(`${ROOT}/shakeink-app.json`, "utf8")), s = await stat(ROOT, { bigint: true })
  await writeFile(`${BOOT}/data-root.json`, JSON.stringify({ schemaVersion: 1, revision: 1, rootId: marker.id, migrationId: null, root: { path: ROOT, device: String(s.dev), inode: String(s.ino) } })) }
await rm(FOLDER, { recursive: true, force: true }); await mkdir(FOLDER, { recursive: true }); await mkdir(DIR, { recursive: true })

const app = await electron.launch({ executablePath: RUNTIME, args: [APP], cwd: APP, env: { ...process.env, SHAKEINK_TEST_ROOT: ROOT }, timeout: 90000 })
const page = await app.firstWindow({ timeout: 90000 }); page.setDefaultTimeout(30000)
const errors = []; page.on("pageerror", e => errors.push(e.message))
const shot = name => page.screenshot({ path: `${DIR}/${name}.png` }).catch(() => {})
const api = path => page.evaluate(async p => (await fetch(p)).json(), path)
const novels = async () => (await api("/api/novels")).novels
const entryDialog = () => page.locator(".we-dialog")
const composer = () => page.getByTestId("composer-editor")
const nav = () => page.getByTestId("story-task-navigation")
const ask = () => page.getByTestId("ask-user-panel")
const revEntry = () => page.locator("[data-revision-entry]")
const revEditor = () => page.getByRole("textbox", { name: "修改意见" })
const popup = () => page.locator('[role="listbox"]')
/** Real keyboard through the window. Text goes in with webContents.insertText (an IME-free commit). */
const key = async (keyCode, modifiers = []) => { await app.evaluate(({ BrowserWindow }, [k, m]) => { const w = BrowserWindow.getAllWindows()[0].webContents; w.sendInputEvent({ type: "keyDown", keyCode: k, modifiers: m }); if (k === "Return" && !m.length) w.sendInputEvent({ type: "char", keyCode: "\r", modifiers: m }); w.sendInputEvent({ type: "keyUp", keyCode: k, modifiers: m }) }, [keyCode, modifiers]); await page.waitForTimeout(250) }
const typeText = async text => { await app.evaluate(({ BrowserWindow }, t) => BrowserWindow.getAllWindows()[0].webContents.insertText(t), text); await page.waitForTimeout(300) }
const editorText = () => revEditor().evaluate(el => el.innerText)
const focused = () => page.evaluate(() => { const a = document.activeElement; return a ? (a.getAttribute("aria-label") || (a.hasAttribute("data-revision-entry") ? "entry" : a.tagName)) : null })
/** Content of an artifact by key, without timestamps (for an unchanged/changed comparison). */
async function content(novelId, key) {
  const kind = key.split(":")[0], id = key.split(":").at(-1), strip = v => { if (!v) return v; const { updatedAt, createdAt, version, ...rest } = v; void updatedAt; void createdAt; void version; return rest }
  if (kind === "setting") {
    // The list only returns settings of one world (worldId=null means unattached), so look in every world too.
    const worlds = (await api(`/api/novels/${novelId}/worlds`)).worlds ?? []
    for (const q of ["", ...worlds.map(w => `?worldId=${w.id}`)]) { const hit = (await api(`/api/novels/${novelId}/settings${q}`)).settings?.find(s => s.id === id); if (hit) return strip(hit) }
    return null
  }
  if (kind === "world") return strip((await api(`/api/novels/${novelId}/worlds`)).worlds?.find(w => w.id === id))
  if (kind === "theme") return strip((await api(`/api/novels/${novelId}/theme`)).theme)
  if (kind === "character") return strip((await api(`/api/novels/${novelId}/characters`)).characters?.find(c => c.id === id))
  return (await api(`/api/novels/${novelId}/story-workflow`)).workflow?.artifacts?.find(a => a.key === key)?.evidenceHash ?? null
}
const workflow = async novelId => (await api(`/api/novels/${novelId}/story-workflow`)).workflow
const generating = () => page.getByRole("button", { name: /^停止/ }).count()
async function waitTurn(limit = TURN_MS) {
  const end = Date.now() + limit
  while (Date.now() < end) {
    if (await nav().count() && await nav().isVisible()) return "nav"
    if (await ask().count() && await ask().isVisible()) return "ask"
    if (!(await generating())) { await page.waitForTimeout(3000); if (!(await generating()) && !(await nav().count()) && !(await ask().count())) return "idle" }
    await page.waitForTimeout(2000)
  }
  return "timeout"
}
async function answerAsk() {
  const panel = ask(), questions = Math.max(1, await panel.locator('[data-testid^="ask-option-"][data-testid$="-0"]').count())
  for (let qi = 0; qi < questions; qi++) { const o = panel.locator(`[data-testid="ask-option-${qi}-0"]`); if (await o.count()) await o.click() }
  await page.waitForTimeout(800)
  const submit = panel.getByTestId("ask-submit"); if (await panel.count() && await submit.count() && await submit.isVisible() && await submit.isEnabled()) await submit.click()
}
/** Panel targets as titles (the 当前内容 line) and the revision scope chips. */
const navTitle = () => nav().locator("strong").first().innerText().catch(() => "")
async function chipTitles() { await revEntry().click(); await revEditor().waitFor(); const t = await page.locator("[data-revision-target]").allInnerTexts(); await key("Escape"); return t.map(s => s.replace(/^✓\s*/, "").trim()) }

try {
  await app.evaluate(({ BrowserWindow, dialog }) => {
    const w = BrowserWindow.getAllWindows()[0]; w.unmaximize(); w.setSize(1500, 1050)
    globalThis.__rvQueue = []
    dialog.showOpenDialog = async () => { const path = globalThis.__rvQueue.shift(); return path ? { canceled: false, filePaths: [path] } : { canceled: true, filePaths: [] } }
  })
  out.simulated.push("dialog.showOpenDialog replaced to pick the work folder")
  // The headless session cannot activate the window; native edit keys need it focused (memory 598). Emulate focus only.
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.prototype.isFocused = function () { return true } })
  { const cdp = await page.context().newCDPSession(page); await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true }) }
  out.simulated.push("window focus emulated (BrowserWindow.isFocused + CDP Emulation.setFocusEmulationEnabled); keys are real sendInputEvent")
  await page.waitForTimeout(4000)
  for (const name of ["暂不配置", "跳过"]) { const b = page.getByRole("button", { name, exact: true }); if (await b.count()) await b.first().click() }
  await page.locator(".create-actions").waitFor({ timeout: 60000 })

  // Create a work through the real entry dialog (对话创建) and send the premise.
  await page.locator(".create-actions").getByRole("button", { name: "创建作品" }).click(); await entryDialog().waitFor()
  await entryDialog().getByLabel("作品名称").fill("玄梁旧事")
  await app.evaluate((_, p) => { globalThis.__rvQueue.push(p) }, FOLDER); await entryDialog().getByRole("button", { name: /^(打开|更换)$/ }).click()
  await page.waitForFunction(() => !document.querySelector(".we-dialog .we-spin")); await page.waitForTimeout(300)
  await entryDialog().locator("[data-create-button]").hover(); await entryDialog().getByRole("menuitem", { name: /对话创建/ }).click(); await entryDialog().waitFor({ state: "hidden" })
  await composer().click(); await page.keyboard.press("Meta+A"); await page.keyboard.press("Backspace"); await page.keyboard.insertText(PROMPT)
  const before = (await novels()).map(n => n.id)
  await page.getByRole("button", { name: "发送", exact: true }).click()
  let novel = null; for (let i = 0; i < 60 && !novel; i++) { novel = (await novels()).find(n => !before.includes(n.id)) ?? null; if (!novel) await page.waitForTimeout(500) }
  if (!novel) throw Error("work was not created")
  out.novelId = novel.id

  // Drive the creation flow until a 「这一版如何继续？」panel holds at least two world/setting products.
  let target = null, worldAsked = false
  for (let turn = 0; turn < MAX_TURNS && !target; turn++) {
    const state = await waitTurn(); await shot(`t${String(turn).padStart(2, "0")}-${state}`)
    const noModel = page.getByRole("dialog").filter({ hasText: "当前任务没有可用模型" })
    if (await noModel.count()) { await noModel.getByRole("button", { name: "取消", exact: true }).click(); out.turns.push({ turn, note: "dismissed 当前任务没有可用模型" }) }
    const record = { turn, state }; out.turns.push(record); log("turn", turn, state)
    if (state === "timeout") break
    if (state === "ask") { record.panel = (await ask().innerText()).slice(0, 600); await answerAsk(); continue }
    if (state === "nav") {
      const title = await navTitle(); record.title = title
      const wf = await workflow(novel.id), byTitle = t => wf?.artifacts?.find(a => a.title === t)
      if (await revEntry().count()) {
        const chips = await chipTitles(), keys = chips.map(t => byTitle(t)?.key).filter(Boolean)
        record.chips = chips
        if (keys.filter(k => /^(world|setting):/.test(k)).length >= 1 && keys.length >= 2) { target = { chips, keys }; break }
      }
      // Ask for two world settings in one task, so the next panel holds ≥2 products (catalog 补充其他世界设定).
      if (!worldAsked) {
        worldAsked = true
        await nav().getByRole("button", { name: "其他任务 +" }).click()
        await nav().getByRole("button", { name: "补充其他世界设定" }).click()
        await nav().locator(".monaco-editor .view-lines").first().click(); await page.keyboard.press("Meta+A"); await page.keyboard.press("Backspace")
        await page.keyboard.insertText("一次补充两项世界设定：「顺律」（玄梁的九等身份律法）与「律司」（掌管律法原本的衙署）。两项都写好后一起交给我确认。")
        await nav().getByRole("button", { name: /开始任务/ }).click(); await page.waitForTimeout(2000); continue
      }
      // Never pick prose writing (the isolated root has no writing model).
      const options = nav().locator('[aria-label="推荐任务"] button'), texts = await options.allInnerTexts(); record.choices = texts.map(t => t.slice(0, 40))
      let at = texts.findIndex(t => /世界|设定/.test(t) && !/正文|抽卡/.test(t)); if (at < 0) at = texts.findIndex(t => !/正文|抽卡|写作/.test(t))
      if (at >= 0) { await options.nth(at).click(); await page.waitForTimeout(2000); continue }
      await nav().getByRole("button", { name: "暂存并换任务" }).click(); await page.waitForTimeout(2000); continue
    }
    await composer().click(); await page.keyboard.insertText(worldAsked ? "请继续推进。" : "请先为这部作品搭建世界观与主要设定。"); await page.getByRole("button", { name: "发送", exact: true }).click()
    worldAsked = true
  }
  if (!target) { out.notExecuted.push({ id: "RE-01..06", reason: `no navigation panel with ≥2 world/setting products within ${MAX_TURNS} turns` }); throw Error("no target panel") }
  const titles = target.chips, keys = target.keys
  const named = titles[keys.findIndex(k => k.startsWith("setting:"))] ?? titles[keys.findIndex(k => k.startsWith("world:"))]
  const namedKey = keys[titles.indexOf(named)]
  out.target = { titles, kinds: keys.map(k => k.split(":")[0]), named }

  // RE-01
  check("RE-01", "entry visible under the recommended tasks", await revEntry().isVisible() && /^告诉 AI 怎么改…/.test((await revEntry().innerText()).trim()))
  await shot("re01-entry")

  // RE-02: Esc layers with real keys
  await revEntry().click(); await revEditor().waitFor()
  check("RE-02", "click expands and focuses the editor", (await focused()) === "修改意见")
  await typeText(`参考 @${named.slice(0, 1)}`); await popup().waitFor({ timeout: 5000 }).catch(() => {})
  const popupOpen = await popup().isVisible().catch(() => false)
  await shot("re02-mention")
  await key("Escape")
  check("RE-02", "Esc closes the mention popup only", popupOpen && !(await popup().isVisible().catch(() => false)) && await revEditor().count() === 1, { popupOpen })
  await key("Escape")
  check("RE-02", "Esc collapses the box, keeps the draft, focus back on the entry", await revEditor().count() === 0 && await nav().isVisible() && (await focused()) === "entry" && (await revEntry().innerText()).includes("参考"))

  // RE-05: Cmd+L
  await key("L", ["meta"]); await page.waitForTimeout(400)
  check("RE-05", "Cmd+L expands and focuses the revision box", await revEditor().count() === 1 && (await focused()) === "修改意见")
  await key("L", ["meta"]); await page.waitForTimeout(300)
  check("RE-05", "Cmd+L again keeps focus in the box", (await focused()) === "修改意见")

  // RE-04: editing keys
  await key("A", ["meta"]); await key("Backspace")
  await typeText("第一行"); await key("Return", ["shift"]); await typeText("第二行")
  check("RE-04", "Shift+Enter inserts a line break without submitting", (await editorText()).includes("第一行\n第二行") && await nav().isVisible())
  await key("M", ["meta", "shift"]); await page.waitForTimeout(500)
  const pickerOpen = await page.locator('[role="menu"],[role="listbox"]').first().isVisible().catch(() => false)
  check("RE-04", "Cmd+Shift+M opens the model picker", pickerOpen)
  await page.keyboard.press("Escape").catch(() => {}); await page.waitForTimeout(300)
  if (await revEditor().count() === 0) await revEntry().click()
  await revEditor().click(); await key("A", ["meta"]); await key("Backspace")
  await typeText(`@${named.slice(0, 1)}`); await popup().waitFor({ timeout: 5000 }).catch(() => {}); await key("Tab")
  const chips = () => revEditor().locator('[contenteditable="false"]').count()
  const chipIn = await chips()
  await key("A", ["meta"]); await key("C", ["meta"])
  const copied = await app.evaluate(({ clipboard }) => clipboard.readText())
  await key("X", ["meta"]); const afterCut = (await editorText()).trim()
  await key("V", ["meta"]); const afterPaste = await chips()
  await key("Z", ["meta"]); const afterUndo = await chips()
  check("RE-04", "copy/cut/paste keep the chip whole; undo works", chipIn === 1 && /@\[[^\]]+\]/.test(copied) && afterCut === "" && afterPaste === 1 && afterUndo === 0, { chipIn, copied: copied.replace(/\(.*?\)/g, "(…)").slice(0, 80), afterCut, afterPaste, afterUndo })
  await shot("re04-keys")

  // RE-06: drag a sidebar character row (the only draggable sidebar rows, SidebarTree dragChip) into the empty box
  await key("A", ["meta"]); await key("Backspace")
  let chars = (await page.evaluate(async id => (await (await fetch(`/api/novels/${id}/characters`)).json()).characters ?? [], novel.id)).map(c => c.name)
  if (!chars.length) {
    // Test setup only: a draggable sidebar row needs a character. Created through the real local API; not one of the scoped products.
    const created = await page.evaluate(async id => (await fetch(`/api/novels/${id}/characters`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "试拖人", roleType: "SUPPORTING" }) })).status, novel.id)
    out.simulated.push(`RE-06 setup: character 试拖人 created via POST /api/novels/:id/characters (status ${created})`)
    await page.waitForTimeout(1500)
    chars = ["试拖人"]
  }
  const rowOf = text => page.locator('[draggable="true"]').filter({ hasText: text }).first()
  let dragName = null
  for (const name of chars) if (await rowOf(name).isVisible().catch(() => false)) { dragName = name; break }
  if (!dragName && chars.length) {
    for (const group of ["角色", "主角", "配角", "反派"]) { const g = page.getByText(new RegExp(`^${group}`)).first(); if (await g.isVisible().catch(() => false)) { await g.click(); await page.waitForTimeout(500) } }
    for (const name of chars) if (await rowOf(name).isVisible().catch(() => false)) { dragName = name; break }
  }
  if (await revEditor().count() === 0) { await revEntry().click(); await revEditor().waitFor() }
  if (dragName) {
    await rowOf(dragName).dragTo(revEditor()); await page.waitForTimeout(600)
    check("RE-06", "dragging a sidebar character into the empty box keeps it open and inserts a chip", await revEditor().count() === 1 && (await chips()) >= 1, { dragName, text: await revEditor().count() ? (await editorText()).slice(0, 60) : null })
  } else out.notExecuted.push({ id: "RE-06", reason: chars.length ? "no draggable character row visible" : "this run created no characters before the target panel" })
  if (await revEditor().count() === 0) { await revEntry().click(); await revEditor().waitFor() }

  // RE-03: submit a real revision naming one product
  await revEditor().click(); await key("A", ["meta"]); await key("Backspace")
  for (const t of titles) { const c = page.locator("[data-revision-target]").filter({ hasText: t }).first(); if ((await c.getAttribute("aria-pressed")) !== "true") await c.click() }
  const beforeRaw = {}; for (const k of keys) beforeRaw[k] = await content(novel.id, k)
  check("RE-03", "every scoped product is readable before the revision", keys.every(k => beforeRaw[k] != null), { unreadable: keys.filter(k => beforeRaw[k] == null) })
  const beforeContent = {}; for (const k of keys) beforeContent[k] = hash(beforeRaw[k])
  const requirement = `只修改「${named}」：在其中加入一条名为「${MARK}」的新条目并说明来历；其他内容和其他对象都保持不变。`
  await typeText(requirement); await shot("re03-before-submit")
  await key("Return")
  await page.getByText(`按意见修改（${titles.join("、")}）`).first().waitFor({ timeout: 20000 }).catch(() => {})
  check("RE-03", "the wrapped user message is sent", await page.getByText(`按意见修改（${titles.join("、")}）`).count() > 0)
  const state = await waitTurn(); await shot("re03-after")
  const wf = await workflow(novel.id)
  const after = {}; for (const k of keys) after[k] = hash(await content(novel.id, k))
  const namedText = JSON.stringify(await content(novel.id, namedKey) ?? null)
  check("RE-03", `named product contains「${MARK}」`, namedText.includes(MARK), { state })
  const others = keys.filter(k => k !== namedKey)
  check("RE-03", "other products unchanged", others.every(k => after[k] === beforeContent[k]), { changed: others.filter(k => after[k] !== beforeContent[k]).map(k => titles[keys.indexOf(k)]) })
  const approved = keys.filter(k => { const a = wf?.artifacts?.find(x => x.key === k); return a && wf.approvals?.[k]?.hash === a.evidenceHash })
  check("RE-03", "no product approved by the revision", approved.length === 0, { approved: approved.map(k => titles[keys.indexOf(k)]) })
  if (state === "nav" && await revEntry().count()) {
    const next = await chipTitles()
    check("RE-03", "the next panel still lists the whole scope", titles.every(t => next.includes(t)), { next })
    // RE-04b: Alt+↑ brings back the submitted requirement (own history)
    await revEntry().click(); await revEditor().waitFor(); await key("Up", ["alt"])
    check("RE-04", "Alt+↑ recalls the last requirement text", (await editorText()).trim() === requirement, { got: (await editorText()).slice(0, 80) })
    await key("A", ["meta"]); await key("Backspace")
    await key("Escape"); await key("Escape"); await page.waitForTimeout(800)
    check("RE-02", "Esc on the collapsed entry closes the panel", !(await nav().isVisible().catch(() => false)) && await composer().isVisible().catch(() => false))
    await shot("re02-closed")
  } else out.notExecuted.push({ id: "RE-03 next panel / RE-04 history / RE-02 close", reason: `turn ended in state ${state}` })
  check("console", "no page errors", errors.length === 0, { errors: errors.slice(0, 5) })
} catch (error) {
  out.error = String(error?.stack ?? error).slice(0, 3000); console.error(error); await shot("zz-error")
} finally {
  out.finishedAt = new Date().toISOString(); out.passed = out.checks.filter(c => c.pass).length; out.failed = out.checks.filter(c => !c.pass).length
  // Evidence: titles, panel text and content hashes only; no keys, no model ids, no state.json.
  await writeFile(`${DIR}/report.json`, JSON.stringify(out, null, 2))
  await app.evaluate(({ app }) => app.quit()).catch(() => {}); await new Promise(r => setTimeout(r, 3000)); try { app.process().kill() } catch {}
  log("done", out.passed, "passed", out.failed, "failed", out.error ? "ERROR" : "")
}
