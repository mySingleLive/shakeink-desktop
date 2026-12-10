// docs/624 real-target driver: new work via the creation wizard → AI chat builds a worldline with a real model
// (DeepSeek in the isolated root position-616) → author adopts the proposal → read back planning via the app API:
// every event positioned, starts pairwise distinct (parent/child excepted), and a worldline panel screenshot.
// Usage: node wl-624.mjs <label>
import { _electron as electron } from "playwright"
import { mkdir, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { quit } from "./common.mjs"
const [label] = process.argv.slice(2); if (!label) throw Error("usage: <label>")
const ROOT = `${homedir()}/shakeink-test-roots/position-616`
const WORK = `${homedir()}/shakeink-test-roots/position-616-works/${label}`
const DIR = `${homedir()}/shakeink-test-roots/position-616-evidence/wl-624-${label}`
const APP = process.env.SHAKEINK_APP || "/Users/dt_flys/Projects/shakeink-desktop"
const RUNTIME = `${homedir()}/shakeink-test-roots/runtime/LotmVerification.app/Contents/MacOS/Electron`
await mkdir(DIR, { recursive: true }); await mkdir(WORK, { recursive: false })
const out = { label, startedAt: new Date().toISOString(), checks: [], timeline: [], turns: [] }; let ok = true
const t0 = Date.now(); const mark = what => { out.timeline.push({ at: Date.now() - t0, what }); console.log(Date.now() - t0, what) }
const check = (name, cond, data = {}) => { out.checks.push({ name, pass: !!cond, ...data }); console.log(name, !!cond, JSON.stringify(data).slice(0, 600)); if (!cond) ok = false }
const DRAFT = ["我想创作一部新小说，请带我一步步完成它。", "", "我的作品定位：", "・频道：男频", "・篇幅：中篇", "・题材：玄幻", "", "主角是山村少年，跌入上古修士的古冢，被困在体内的元婴想夺舍他；五年前他父亲猎得一块残玉后被灭口，八百年前寒渊宗一夜覆灭。"]
const BUILD = "现在请直接搭建世界线：至少 10 个世界事件，既要有主角出生前的前史（八百年前、五年前等），也要有故事期间的事件（跌入古冢、逃出古冢、外门考核、秘境等，含父子事件）。其他资料先不做，提交世界线提案后请我确认。"
const app = await electron.launch({ executablePath: RUNTIME, args: [APP], cwd: APP, env: { ...process.env, SHAKEINK_TEST_ROOT: ROOT }, timeout: 90000 })
const page = await app.firstWindow({ timeout: 90000 }); page.setDefaultTimeout(30000)
const errors = []; page.on("pageerror", e => errors.push(e.message))
const shot = name => page.screenshot({ path: `${DIR}/${name}.png` }).catch(() => {})
const api = (path) => page.evaluate(async p => (await fetch(p)).json(), path)
try {
  await app.evaluate(({ BrowserWindow, dialog }, dir) => {
    const w = BrowserWindow.getAllWindows()[0]; w.unmaximize(); w.setSize(1600, 1100)
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
  }, WORK)
  await page.waitForTimeout(4000)
  for (const name of ["暂不配置", "跳过"]) { const b = page.getByRole("button", { name, exact: true }); if (await b.count()) await b.first().click() }
  const welcome = page.getByTestId("chat-empty-state"); await welcome.waitFor({ timeout: 60000 })
  await welcome.getByRole("button", { name: /^玄幻|^科幻/ }).first().click()
  const dialog = page.getByRole("dialog"); await dialog.waitFor()
  await dialog.getByRole("button", { name: "确定", exact: true }).click(); await dialog.waitFor({ state: "hidden" })
  const editor = page.getByTestId("composer-editor")
  const send = async lines => {
    await editor.click(); await page.keyboard.press("Meta+A"); await page.keyboard.press("Backspace")
    for (let i = 0; i < lines.length; i++) { if (lines[i]) await page.keyboard.insertText(lines[i]); if (i < lines.length - 1) await page.keyboard.press("Shift+Enter") }
    await page.getByRole("button", { name: "发送", exact: true }).click()
  }
  const before = (await api("/api/novels")).novels.map(n => n.id)
  await send(DRAFT); mark("draft sent")
  let novel = null
  for (let i = 0; i < 40 && !novel; i++) { novel = (await api("/api/novels")).novels.find(n => !before.includes(n.id)) ?? null; if (!novel) await page.waitForTimeout(500) }
  check("work created", !!novel); out.novelId = novel.id
  const planning = async () => (await api(`/api/novels/${novel.id}/planning`))
  const panel = page.getByTestId("ask-user-panel")
  const generating = () => page.getByRole("button", { name: /^停止/ }).count()
  const waitTurn = async (limit = 900000) => {
    const end = Date.now() + limit
    while (Date.now() < end) { if (await panel.count() && await panel.isVisible()) return "panel"; if (!(await generating())) { await page.waitForTimeout(3000); if (!(await generating()) && !(await panel.count())) return "idle" } await page.waitForTimeout(2000) }
    return "timeout"
  }
  // Answer panels: prefer 采用/同意/继续, otherwise the first option. Send BUILD once the model is idle without a worldline.
  let sentBuild = false, events = []
  for (let turn = 0; turn < 14; turn++) {
    const state = await waitTurn(); mark(`turn ${turn}: ${state}`); await shot(`t${String(turn).padStart(2, "0")}-${state}`)
    const p = await planning(); events = p.data?.events ?? []
    out.turns.push({ turn, state, events: events.length, version: p.version, panel: state === "panel" ? (await panel.innerText()).slice(0, 600) : null })
    if (events.length >= 8 && state !== "panel") break
    if (state === "timeout") break
    const nav = page.getByTestId("story-task-navigation")
    if (state === "idle" && await nav.count() && await nav.isVisible()) {
      // Creation-flow step panel: take the worldline step (or adopt/continue) like an author would.
      const options = nav.locator("button")
      const texts = await options.allInnerTexts()
      let at = texts.findIndex(t => /搭建世界线|世界线/.test(t))
      if (at < 0) at = texts.findIndex(t => /采用|继续|叙事线/.test(t))
      out.turns.at(-1).nav = texts.slice(0, 12).map(t => t.slice(0, 80))
      if (at >= 0) { await options.nth(at).click(); mark(`nav: ${texts[at].slice(0, 30)}`); sentBuild = true; await page.waitForTimeout(3000); continue }
    }
    if (state === "idle") { if (sentBuild) { if (events.length >= 8) break; await send(["请继续：提交世界线提案并请我确认。"]); continue } await send([BUILD]); sentBuild = true; mark("build sent"); continue }
    const questions = Math.max(1, await panel.locator('[data-testid^="ask-option-"][data-testid$="-0"]').count())
    for (let qi = 0; qi < questions; qi++) {
      const opts = panel.locator(`[data-testid^="ask-option-${qi}-"]`), n = await opts.count(); let picked = false
      for (const want of [/采用|同意|确认|继续/, /中篇/]) {
        for (let oi = 0; oi < n && !picked; oi++) { const o = opts.nth(oi); if (want.test(await o.innerText())) { await o.click(); picked = true } }
        if (picked) break
      }
      if (!picked && n) await opts.first().click()
    }
    await page.waitForTimeout(800)
    const submit = panel.getByTestId("ask-submit")
    if (await panel.count() && await submit.count() && await submit.isVisible() && await submit.isEnabled()) await submit.click()
    mark("answered")
    if (!sentBuild && (await planning()).data?.events?.length === 0) { /* keep going; BUILD is sent at the next idle */ }
    await page.waitForTimeout(3000)
  }
  const p = await planning(); const data = p.data
  out.planning = { version: p.version, worlds: data.worlds.map(w => ({ id: w.id, name: w.name, calendar: w.calendar })), events: data.events.map(e => ({ id: e.id, line: e.line, parent: e.parent, title: e.title, time: e.time, duration: e.duration })) }
  // Resolve times like domain.resolveTime (anchor chain + boundary).
  const byId = new Map(data.events.map(e => [e.id, e]))
  const resolve = (e, seen = new Set()) => {
    if (seen.has(e.id)) return null; seen.add(e.id)
    let base = 0
    if (e.time.anchor) { const a = byId.get(e.time.anchor); if (!a) return null; const r = resolve(a, seen); if (!r || a.time.kind === "window") return null; base = e.time.boundary === "end" ? r.start + (a.duration ?? 0) : r.start }
    if (e.time.kind === "unknown") return null
    return { start: base + e.time.value }
  }
  const starts = data.events.map(e => ({ e, t: resolve(e)?.start ?? null }))
  out.resolved = starts.map(({ e, t }) => ({ id: e.id, title: e.title, start: t })).sort((a, b) => (a.start ?? Infinity) - (b.start ?? Infinity))
  const ancestor = (a, b) => { let c = a; const seen = new Set(); while (c?.parent && !seen.has(c.id)) { seen.add(c.id); if (c.parent === b.id) return true; c = byId.get(c.parent) } return false }
  const same = []
  for (let i = 0; i < starts.length; i++) for (let j = i + 1; j < starts.length; j++) { const a = starts[i], b = starts[j]; if (a.t !== null && b.t !== null && a.e.line === b.e.line && Math.abs(a.t - b.t) < 1 - 1e-9 && !ancestor(a.e, b.e) && !ancestor(b.e, a.e)) same.push([a.e.title, b.e.title]) }
  check("at least 8 events adopted", data.events.length >= 8, { events: data.events.length })
  check("every event positioned", starts.every(s => s.t !== null), { unpositioned: starts.filter(s => s.t === null).map(s => s.e.title) })
  check("no two non-parent events at the same moment", same.length === 0, { same })
  check("not all at one moment", new Set(starts.map(s => s.t)).size > 1, {})
  // Rejections visible in the chat (tool results) count how often the model was refused before succeeding.
  out.chatTail = (await page.locator("body").innerText().catch(() => "")).slice(-4000)
  out.rejections = (await page.locator("body").innerText().catch(() => "")).split("世界事件时间未排出先后").length - 1
  // Open the worldline panel for the screenshot.
  const tree = page.getByRole("treeitem", { name: /世界线/ }).first()
  if (await tree.count()) { await tree.click().catch(() => {}); await page.waitForTimeout(1500) }
  const open = page.getByText(/世界线/).first(); if (!(await page.locator('[data-testid="event-table"]').count())) { await open.click().catch(() => {}); await page.waitForTimeout(2000) }
  await shot("90-worldline")
  check("no page errors", errors.length === 0, { errors: errors.slice(0, 5) })
} catch (e) { ok = false; out.error = String(e?.stack ?? e).slice(0, 2000); console.error(e); await shot("99-error") }
finally {
  out.pass = ok; out.finishedAt = new Date().toISOString()
  await writeFile(`${DIR}/report.json`, JSON.stringify(out, null, 2))
  await quit(app).catch(() => {})
  console.log("PASS", ok)
}
