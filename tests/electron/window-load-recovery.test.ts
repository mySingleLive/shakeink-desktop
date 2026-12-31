import assert from "node:assert/strict"
import { test as nodeTest } from "node:test"
import { once } from "node:events"
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { _electron as electron, type ElectronApplication, type Page } from "playwright-core"

// 真实 Electron + 真实主进程与渲染层；数据根、userData、单实例锁与日志目录全部隔离在临时目录。
// 不触碰用户数据，不使用真实模型与 Key。
const test = (name: string, run: () => Promise<void>) => nodeTest(name, { timeout: 300_000 }, run)

interface LogEntry { at: string; event: string; role?: string; kind?: string; code?: number; description?: string; pathShape?: string; reason?: string; exitCode?: number }

const ERROR_PAGE = "This page couldn't load"

async function launch(extraEnv: Record<string, string> = {}) {
  // macOS tmpdir 是符号链接；应用要求数据根等于其真实路径，否则会被判为「配置数据无法自动修复」
  const root = await realpath(await mkdtemp(join(tmpdir(), "shakeink-window-load-")))
  const app = await electron.launch({
    args: [resolve(".")],
    cwd: process.cwd(),
    env: { ...process.env, SHAKEINK_TEST_ROOT: root, ...extraEnv },
    timeout: 150_000,
  })
  return { app, root, logFile: join(root, "logs", "window-load.log") }
}

async function readLog(file: string): Promise<LogEntry[]> {
  for (let attempt = 0; attempt < 90; attempt += 1) {
    try {
      const entries = (await readFile(file, "utf8")).split("\n").filter(Boolean).map(line => JSON.parse(line) as LogEntry)
      if (entries.length) return entries
    } catch { /* 尚未写入 */ }
    await new Promise(done => setTimeout(done, 500))
  }
  return []
}

const bodyText = (page: Page) => page.evaluate(() => document.body?.innerText ?? "")

/** 等待文档加载完成且不是 Chromium 错误页；expected 为 "any" 或必须出现的文案。 */
async function waitForDocument(page: Page, expected: string): Promise<void> {
  await page.waitForFunction(
    text => { const body = document.body?.innerText ?? ""; return body.length > 0 && !body.includes("This page couldn't load") && (text === "any" || body.includes(text)) },
    expected,
    { timeout: 120_000 },
  )
}

async function close(app: ElectronApplication, root: string, expectUserQuit = false): Promise<void> {
  const child = app.process()
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const ended = child.exitCode !== null || child.signalCode !== null
    const exit = ended ? Promise.resolve([child.exitCode, child.signalCode]) : once(child, "exit")
    // A quit chosen in the failure dialog must finish without help from Playwright.
    const request = expectUserQuit || ended ? Promise.resolve() : app.close()
    const [result] = await Promise.race([
      Promise.all([exit, request]),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(Error("Electron did not exit normally after window load")), 35_000) }),
    ])
    assert.deepEqual(result, [0, null], "Electron must exit normally")
  } finally {
    clearTimeout(timer)
    if (child.exitCode === null && child.signalCode === null) {
      const exit = once(child, "exit")
      child.kill("SIGKILL")
      await exit
    }
    if (!expectUserQuit) await rm(root, { recursive: true, force: true })
  }
}

test("E-01 正常启动：文档加载成功且无失败记录", async () => {
  const { app, root, logFile } = await launch()
  try {
    const page = await app.firstWindow({ timeout: 150_000 })
    await waitForDocument(page, "any")
    assert.equal((await bodyText(page)).includes(ERROR_PAGE), false)
    const entries = await readLog(logFile)
    assert.deepEqual(entries.filter(entry => ["load-failure", "handler-error", "dialog-asked"].includes(entry.event)), [])
  } finally { await close(app, root) }
})

test("E-02 主框架真实失败一次：记录 + 只询问一次 + 用户选择后恢复，且日志脱敏", async () => {
  const { app, root, logFile } = await launch({ SHAKEINK_TEST_WINDOW_LOAD_FAILURE: "once", SHAKEINK_TEST_LOAD_FAILURE_CHOICE: "reopen" })
  try {
    const page = await app.firstWindow({ timeout: 150_000 })
    await waitForDocument(page, "any")
    const entries = await readLog(logFile)
    const events = entries.map(entry => entry.event)
    assert.equal(events.includes("load-failure"), true)
    assert.equal(events.filter(event => event === "dialog-asked").length, 1, "同一次失败只询问一次")
    assert.equal(events.includes("reopen"), true)
    assert.equal(events.includes("quit"), false)
    assert.equal((await bodyText(page)).includes(ERROR_PAGE), false)
    const raw = JSON.stringify(entries)
    for (const forbidden of ["novels", "scenes", "?", "#", "作品"]) assert.equal(raw.includes(forbidden), false, "日志不得包含原始路径或用户内容：" + forbidden)
    for (const entry of entries) {
      assert.equal(typeof entry.at, "string")
      assert.equal(typeof entry.event, "string")
    }
  } finally { await close(app, root) }
})

test("E-03 处理器内部抛出：主文档显示中文说明页，无 Chromium 错误页", async () => {
  const { app, root, logFile } = await launch({ SHAKEINK_TEST_WINDOW_LOAD_FAILURE: "guarded", SHAKEINK_TEST_LOAD_FAILURE_CHOICE: "quit" })
  try {
    const page = await app.firstWindow({ timeout: 150_000 })
    await waitForDocument(page, "工作台页面未能读取")
    const entries = await readLog(logFile)
    assert.equal(entries.some(entry => entry.event === "handler-error"), true)
    assert.equal(entries.some(entry => entry.event === "load-failure"), false)
  } finally { await close(app, root) }
})

test("E-04 持续失败：只询问一次并按用户选择退出", async () => {
  const { app, root, logFile } = await launch({ SHAKEINK_TEST_WINDOW_LOAD_FAILURE: "always", SHAKEINK_TEST_LOAD_FAILURE_CHOICE: "quit" })
  try {
    try {
      const page = await app.firstWindow({ timeout: 150_000 })
      await page.waitForLoadState("domcontentloaded").catch(() => {})
    } finally { await close(app, root, true) }
    // Diagnostics append asynchronously. Inspect the final log after the real
    // process has exited, so a partial first write cannot hide later decisions.
    const entries = await readLog(logFile)
    const events = entries.map(entry => entry.event)
    assert.equal(events.includes("load-failure"), true)
    assert.equal(events.filter(event => event === "dialog-asked").length, 1)
    assert.equal(events.filter(event => event === "quit").length, 1)
    assert.equal(events.includes("reopen"), false)
  } finally { await rm(root, { recursive: true, force: true }) }
})
