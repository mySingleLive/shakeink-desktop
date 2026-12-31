import assert from "node:assert/strict"
import { test as nodeTest } from "node:test"
import { randomUUID } from "node:crypto"
import { execFileSync, spawn } from "node:child_process"
import { createRequire } from "node:module"
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { _electron as electron, type ElectronApplication, type Page } from "playwright-core"
import { PGlite } from "@electric-sql/pglite"
import { PrismaClient } from "../../src/generated/prisma/client"
import { LocalPGliteAdapter } from "../../desktop/service/database/pglite-adapter"

// 645 · 用户消息撤回 / 编辑 · 真实目标系统验证（真实 Electron 主进程 + 真实渲染层）。
// 数据根、userData、单实例锁、日志目录全部隔离在临时目录；仅使用合成数据，默认无模型，
// 不访问外网，不引入 HTTP 监听服务。运行：
//   node --import tsx --test tests/electron/user-message-actions.test.ts
const test = (name: string, run: () => Promise<void>) => nodeTest(name, { timeout: 300_000 }, run)

const EVIDENCE = resolve("docs/645-user-message-actions-evidence")
const ERROR_PAGE = "This page couldn't load"

async function launchAt(root: string, extraEnv: Record<string, string> = {}) {
  return electron.launch({
    args: [resolve(".")],
    cwd: process.cwd(),
    env: { ...process.env, SHAKEINK_TEST_ROOT: root, ...extraEnv },
    timeout: 150_000,
  })
}

async function newRoot(prefix: string) {
  // macOS tmpdir 是符号链接；应用要求数据根等于其真实路径。
  return await realpath(await mkdtemp(join(tmpdir(), prefix)))
}

async function closeAndClean(app: ElectronApplication | null, root: string) {
  await app?.close().catch(() => {})
  await rm(root, { recursive: true, force: true }).catch(() => {})
  await rm(root + "-bootstrap", { recursive: true, force: true }).catch(() => {})
}

const bodyText = (page: Page) => page.evaluate(() => document.body?.innerText ?? "")

async function waitForDocument(page: Page, expected: string): Promise<void> {
  await page.waitForFunction(
    text => {
      const body = document.body?.innerText ?? ""
      return body.length > 0 && !body.includes("This page couldn't load") && (text === "any" || body.includes(text))
    },
    expected,
    { timeout: 120_000 },
  )
}

async function screenshot(page: Page, name: string) {
  await mkdir(EVIDENCE, { recursive: true })
  await page.screenshot({ path: join(EVIDENCE, name) })
}

/** 首次空根启动只用于让真实应用初始化数据根（品牌标记、catalog.json、inbox 数据库与迁移）；随后关闭并预置合成数据。 */
async function initializeRoot(root: string) {
  const app = await launchAt(root)
  try {
    const page = await app.firstWindow({ timeout: 150_000 })
    await waitForDocument(page, "选择主题")
  } finally {
    await app.close().catch(() => {})
  }
}

async function writeIsolatedState(root: string, options: { model?: boolean } = {}) {
  const modelId = options.model ? randomUUID() : null
  const state = {
    schemaVersion: 1,
    revision: 0,
    value: {
      settings: {
        general: { defaultParent: "", restoreSession: true },
        user: { penName: "合成作者", email: "", avatarAssetId: null },
        agent: { textModelId: modelId, mode: "standard", thinking: "default", reviewModelId: null, imageModelId: null },
        appearance: { theme: "paper", uiFont: "system", uiFontSize: 14, zoom: 1, bodyFont: "serif", bodyFontSize: 16, lineHeight: 1.8, lineNumbers: false, wordWrap: false },
        shortcuts: { darwin: {}, win32: {}, linux: {} },
      },
      models: modelId === null ? [] : [{
        id: modelId,
        name: "合成测试模型（离线）",
        provider: "custom",
        protocol: "openai",
        modelId: "synthetic-test-model",
        endpoint: "http://127.0.0.1:9/v1",
        kind: "TEXT",
        contextWindow: 0,
        enabled: true,
        authRevision: 1,
        encryptedKey: "",
        keyMask: "••••••••",
        thinkingLevels: [],
        defaultThinking: "default",
      }],
      onboarding: { version: 1, completed: true, step: "welcome", textModelId: null, imageModelId: null, receipt: null },
    },
  }
  await writeFile(join(root, "state.json"), JSON.stringify(state) + "\n", "utf8")
  return modelId
}

interface MessageSeed {
  role: "USER" | "ASSISTANT"
  content: string
  createdAt: Date
}

interface TurnSeed {
  userMessageId: string
  assistantMessageId: string
  status: string
  createdAt: Date
  interaction?: unknown
  messages: MessageSeed[]
}

async function seedConversation(root: string, input: {
  title: string
  modelId: string | null
  turns: TurnSeed[]
}) {
  const engine = await PGlite.create({ dataDir: join(root, "inbox", "database") })
  const client = new PrismaClient({ adapter: new LocalPGliteAdapter(engine) })
  try {
    await client.user.upsert({
      where: { id: "local-author" },
      update: {},
      create: { id: "local-author", email: "uma-fixture@fixture.invalid", passwordHash: "fixture-hash", name: "合成作者" },
    })
    const conversationId = randomUUID()
    await client.conversation.create({
      data: { id: conversationId, userId: "local-author", novelId: null, title: input.title, modelId: input.modelId, createdAt: input.turns[0].createdAt, updatedAt: input.turns[input.turns.length - 1].createdAt },
    })
    for (const [index, turn] of input.turns.entries()) {
      const turnId = randomUUID()
      const attemptId = randomUUID()
      await client.chatTurn.create({
        data: {
          id: turnId,
          userId: "local-author",
          conversationId,
          userMessageId: turn.userMessageId,
          clientRequestId: "uma-fixture-request-" + randomUUID(),
          status: turn.status,
          createdAt: turn.createdAt,
          updatedAt: turn.createdAt,
          ...(turn.interaction === undefined ? {} : { interaction: turn.interaction as never }),
        },
      })
      const assistantSeed = turn.messages.find(message => message.role === "ASSISTANT")
      const assistantTime = assistantSeed?.createdAt ?? new Date(turn.createdAt.getTime() + 1000)
      await client.chatAttempt.create({
        data: {
          id: attemptId,
          turnId,
          attemptNo: 1,
          assistantMessageId: turn.assistantMessageId,
          executionEpoch: index + 1,
          status: "succeeded",
          stage: "completed",
          createdAt: new Date(turn.createdAt.getTime() + 500),
          endedAt: new Date(assistantTime.getTime() + 500),
          lastEventAt: new Date(assistantTime.getTime() + 500),
          lastProgressAt: new Date(assistantTime.getTime() + 500),
        },
      })
      await client.chatTurn.update({ where: { id: turnId }, data: { latestAttemptId: attemptId } })
      for (const message of turn.messages) {
        await client.message.create({
          data: {
            id: message.role === "USER" ? turn.userMessageId : turn.assistantMessageId,
            conversationId,
            role: message.role,
            content: message.content,
            createdAt: message.createdAt,
            turnId,
            ...(message.role === "ASSISTANT" ? { attemptId } : {}),
          },
        })
      }
    }
    return conversationId
  } finally {
    await client.$disconnect().catch(() => {})
    await engine.close().catch(() => {})
  }
}

function processTree(rootPid: number) {
  const ps = execFileSync("/bin/ps", ["-axo", "pid=,ppid=,command="], { encoding: "utf8" })
  const entries: Array<{ pid: number; ppid: number; command: string }> = []
  const children = new Map<number, number[]>()
  for (const line of ps.split("\n")) {
    const match = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line)
    if (!match) continue
    const pid = Number(match[1]), ppid = Number(match[2])
    entries.push({ pid, ppid, command: match[3] })
    const list = children.get(ppid) ?? []
    list.push(pid)
    children.set(ppid, list)
  }
  const pids = new Set<number>([rootPid])
  const queue = [rootPid]
  while (queue.length) for (const child of children.get(queue.shift()!) ?? []) if (!pids.has(child)) { pids.add(child); queue.push(child) }
  return { pids: [...pids], entries: entries.filter(entry => pids.has(entry.pid)) }
}

/** 应用进程及其全部子进程的 LISTEN TCP 套接字（macOS lsof；-a 同时满足 pid 与 TCP 条件）。 */
function listeningTcpSockets(rootPid: number) {
  const tree = processTree(rootPid)
  let output = ""
  try {
    output = execFileSync("/usr/sbin/lsof", ["-nP", "-a", "-p", tree.pids.join(","), "-iTCP", "-sTCP:LISTEN", "-Fn"], { encoding: "utf8" })
  } catch (error) {
    const status = (error as { status?: number }).status
    if (status !== 1) throw error // lsof 退出码 1 仅表示“没有匹配项”
  }
  return { ...tree, listeners: output.split("\n").filter(line => line.startsWith("n")) }
}

const delay = (ms: number) => new Promise(done => setTimeout(done, ms))

/** 不经过 Playwright 调试壳，直接启动真实 Electron 可执行文件（生产启动形态）。 */
function spawnNativeElectron(root: string) {
  const electronBinary = createRequire(import.meta.url)("electron") as unknown as string
  return spawn(electronBinary, [resolve(".")], {
    cwd: process.cwd(),
    env: { ...process.env, SHAKEINK_TEST_ROOT: root },
    detached: true,
    stdio: ["ignore", "ignore", "pipe"],
  })
}

async function waitForRootReady(root: string, child: ReturnType<typeof spawnNativeElectron>) {
  const deadline = performance.now() + 120_000
  assert.ok(child.pid && child.pid > 0, "应取得原生 Electron 主进程 pid")
  while (performance.now() < deadline) {
    assert.equal(child.exitCode, null, "原生 Electron 应持续运行")
    assert.equal(child.signalCode, null, "原生 Electron 不应被信号终止")
    // 复用上次启动的数据根时，标记和数据库在启动前就已存在。必须同时看到本次进程的渲染器。
    const { entries, listeners } = listeningTcpSockets(child.pid)
    assert.deepEqual(listeners, [], "启动期间应用进程树不得监听任何 TCP 端口：" + listeners.join(","))
    const renderer = entries.some(entry => entry.command.includes("--type=renderer"))
    try {
      const markerFile = (await readdir(root)).find(name => name.endsWith("-app.json"))
      if (markerFile) {
        const marker = JSON.parse(await readFile(join(root, markerFile), "utf8")) as { phase?: string; inboxReady?: boolean }
        const database = await stat(join(root, "inbox", "database", "PG_VERSION"))
        if (renderer && marker.phase === "ready" && marker.inboxReady === true && database.isFile()) return marker
      }
    } catch { /* 尚未就绪 */ }
    await delay(Math.min(500, Math.max(0, deadline - performance.now())))
  }
  throw new Error("隔离数据根与本次渲染器未在预期时间内就绪")
}

test("WD-E03 启动形态：离线可启动、窗口正常加载、未监听任何 HTTP 端口", async () => {
  const root = await newRoot("shakeink-uma-e03-")
  try {
    // 1) 真实窗口加载：Playwright 的 Electron 驱动会为自动化注入本机调试端口，
    //    因此这里只断言窗口真实加载与首屏内容。
    let app: ElectronApplication | null = await launchAt(root)
    try {
      const page = await app.firstWindow({ timeout: 150_000 })
      await waitForDocument(page, "选择主题")
      assert.equal((await bodyText(page)).includes(ERROR_PAGE), false)
      assert.match(await bodyText(page), /欢迎使用玄印写作/)
      await screenshot(page, "wd-e03-startup.png")
    } finally {
      await app.close().catch(() => {})
      app = null
    }

    // 2) 生产启动形态：直接启动 Electron 可执行文件（不经 Playwright 调试壳），
    //    断言数据根离线就绪、渲染进程存在，且应用进程树没有任何 TCP LISTEN 套接字。
    const child = spawnNativeElectron(root)
    try {
      const marker = await waitForRootReady(root, child)
      assert.equal(marker.phase, "ready")
      await delay(3000)
      assert.equal(child.exitCode, null, "原生 Electron 应持续运行")
      assert.ok(child.pid && child.pid > 0, "应取得原生 Electron 主进程 pid")
      const { pids, entries, listeners } = listeningTcpSockets(child.pid)
      assert.ok(pids.length >= 2, "进程树应包含 Electron 主进程与子进程")
      assert.equal(entries.some(entry => entry.command.includes("--type=renderer")), true, "应存在真实渲染进程")
      assert.deepEqual(listeners, [], "应用进程树不得监听任何 TCP 端口：" + listeners.join(","))
    } finally {
      try { if (child.pid) process.kill(-child.pid, "SIGTERM") } catch { /* 已退出 */ }
      for (let attempt = 0; attempt < 50 && child.exitCode === null; attempt += 1) await delay(100)
      try { if (child.pid && child.exitCode === null) process.kill(-child.pid, "SIGKILL") } catch { /* 已退出 */ }
      child.stderr?.destroy()
    }
  } finally {
    await closeAndClean(null, root)
  }
})

test("WD-E01 真实撤回：悬停出现操作行，撤回后消息与回复消失、文本回填输入框并出现 toast", async () => {
  const root = await newRoot("shakeink-uma-e01-")
  let app: ElectronApplication | null = null
  try {
    await initializeRoot(root)
    await writeIsolatedState(root, { model: false })
    const title = "合成会话·撤回验证"
    const base = new Date(Date.now() - 5 * 60_000)
    await seedConversation(root, {
      title,
      modelId: null,
      turns: [{
        userMessageId: randomUUID(),
        assistantMessageId: randomUUID(),
        status: "succeeded",
        createdAt: base,
        messages: [
          { role: "USER", content: "合成的第一条用户消息，用于验证真实撤回。", createdAt: base },
          { role: "ASSISTANT", content: "合成的助手回复，撤回后应当一并消失。", createdAt: new Date(base.getTime() + 1000) },
        ],
      }],
    })
    app = await launchAt(root)
    const page = await app.firstWindow({ timeout: 150_000 })
    await waitForDocument(page, "尚未配置文本模型")
    // 默认无模型：跳过模型引导，进入本地工作台
    await page.getByRole("button", { name: "暂不配置" }).click()
    await page.locator('[role="button"][aria-label="' + title + '"]').waitFor({ state: "visible", timeout: 120_000 })
    await page.locator('[role="button"][aria-label="' + title + '"]').click()
    const userBubble = page.locator("[data-mid]").first()
    await userBubble.waitFor({ state: "visible", timeout: 120_000 })
    assert.match(await bodyText(page), /合成的第一条用户消息，用于验证真实撤回。/)
    assert.match(await bodyText(page), /合成的助手回复，撤回后应当一并消失。/)

    // 悬停前操作行隐藏，悬停后出现
    const actions = userBubble.locator("[data-message-actions]")
    const initialOpacity = await actions.evaluate(el => getComputedStyle(el).opacity)
    assert.equal(initialOpacity, "0")
    await userBubble.hover()
    await page.waitForFunction(el => getComputedStyle(el).opacity === "1", await actions.elementHandle(), { timeout: 5000 })
    await screenshot(page, "wd-e01-hover-actions.png")

    // 操作行：时间 · 撤回 · 编辑 · 复制，且右对齐
    const layout = await userBubble.evaluate(el => {
      const actionsEl = el.querySelector("[data-message-actions]") as HTMLElement
      const bubble = el.querySelector(".chat-user-bubble") as HTMLElement
      const bubbleRect = bubble.getBoundingClientRect()
      const actionsRect = actionsEl.getBoundingClientRect()
      const time = actionsEl.querySelector("[data-message-time]")
      const withdraw = actionsEl.querySelector('[data-action="withdraw"]')
      const edit = actionsEl.querySelector('[data-action="edit"]')
      const copy = actionsEl.querySelector('[data-action="copy"]')
      const timeRect = time ? time.getBoundingClientRect() : null
      const withdrawRect = withdraw ? withdraw.getBoundingClientRect() : null
      const editRect = edit ? edit.getBoundingClientRect() : null
      const copyRect = copy ? copy.getBoundingClientRect() : null
      return {
        bubble: { left: bubbleRect.left, right: bubbleRect.right, top: bubbleRect.top, width: bubbleRect.width },
        actions: { left: actionsRect.left, right: actionsRect.right, top: actionsRect.top, width: actionsRect.width },
        order: [timeRect ? timeRect.left : null, withdrawRect ? withdrawRect.left : null, editRect ? editRect.left : null, copyRect ? copyRect.left : null],
        labels: {
          time: time ? time.textContent : null,
          withdraw: withdraw ? withdraw.getAttribute("aria-label") : null,
          edit: edit ? edit.getAttribute("aria-label") : null,
          copy: copy ? copy.getAttribute("aria-label") : null,
        },
        hasTimeTitle: !!(time && time.getAttribute("title")),
      }
    })
    assert.ok(layout.bubble && layout.actions)
    assert.deepEqual(layout.order.every(value => typeof value === "number"), true, "时间/撤回/编辑/复制都应渲染")
    assert.ok(layout.order[0]! < layout.order[1]! && layout.order[1]! < layout.order[2]! && layout.order[2]! < layout.order[3]!, "操作行顺序应为 时间·撤回·编辑·复制")
    assert.ok(Math.abs((layout.actions!.right) - (layout.bubble!.right)) <= 2, "操作行应与气泡右对齐")
    assert.equal(layout.labels.withdraw, "撤回这条消息")
    assert.equal(layout.labels.edit, "编辑这条消息")
    assert.equal(layout.labels.copy, "复制消息")
    assert.match(layout.labels.time ?? "", /^\d{2}:\d{2}$/)
    assert.equal(layout.hasTimeTitle, true)

    // 真实复制：点击操作行复制钮后，在页面内读回剪贴板内容应严格等于该消息的 displayContent
    // 主进程 desktop:clipboard-write/read 要求窗口已聚焦；先确保测试窗口处于聚焦状态
    await app.evaluate(({ app: electronApp, BrowserWindow }) => {
      electronApp.focus({ steal: true })
      const win = BrowserWindow.getAllWindows()[0]
      win?.show()
      win?.focus()
    })
    const previousClipboard = await page.evaluate(async () => {
      try { return await window.desktop?.readClipboardText() ?? null } catch { return null }
    })
    await userBubble.locator('[data-action="copy"]').click()
    await page.waitForFunction(() => document.querySelector('[data-action="copy"]')?.getAttribute("data-copied") === "true", undefined, { timeout: 30_000 })
    const copied = await page.evaluate(async () => {
      if (window.desktop?.readClipboardText) {
        try { return { via: "desktop", text: await window.desktop.readClipboardText() } } catch { /* 桥接读取不可用，尝试浏览器剪贴板 API */ }
      }
      if (typeof navigator.clipboard?.readText === "function") {
        try { return { via: "navigator", text: await navigator.clipboard.readText() } } catch { /* 不可用 */ }
      }
      return { via: "unavailable", text: null }
    })
    assert.notEqual(copied.via, "unavailable", "应能通过桌面桥或浏览器剪贴板 API 读回剪贴板内容以验证真实复制")
    assert.equal(copied.via, "desktop", "真实桌面应用中应通过 window.desktop.readClipboardText 读回剪贴板")
    assert.equal(copied.text, "合成的第一条用户消息，用于验证真实撤回。", "点击复制后剪贴板内容应严格等于该消息的 displayContent")
    if (previousClipboard !== null) await page.evaluate(text => window.desktop?.writeClipboardText(text), previousClipboard).catch(() => {})

    await userBubble.locator('[data-action="withdraw"]').click()
    await page.waitForSelector("[data-sonner-toast]", { timeout: 30_000 })
    const toastText = await page.locator("[data-sonner-toast]").first().innerText()
    assert.match(toastText, /已撤回 2 条消息/)
    await page.waitForFunction(() => document.querySelectorAll("[data-mid]").length === 0, undefined, { timeout: 30_000 })
    const composer = page.locator('[data-testid="composer-editor"]')
    await page.waitForFunction(el => (el?.textContent ?? "").includes("合成的第一条用户消息，用于验证真实撤回。"), await composer.elementHandle(), { timeout: 30_000 })
    const afterText = await bodyText(page)
    assert.equal(afterText.includes("合成的助手回复，撤回后应当一并消失。"), false)
    await screenshot(page, "wd-e01-after-withdraw.png")
  } finally {
    await closeAndClean(app, root)
  }
})

test("WD-E02 真实编辑发送的失败保护：撤回后发送被拒，编辑文本保留在主输入框草稿并出现说明 toast", async () => {
  const root = await newRoot("shakeink-uma-e02-")
  let app: ElectronApplication | null = null
  try {
    await initializeRoot(root)
    // 合成自定义文本模型（虚构 provider/modelId、空 Key、端点指向不可达的 127.0.0.1:9，不启动任何监听服务）：
    // 仅用于让编辑态「发送」按钮可用。实测只靠不可达端点时 /api/chat 会先受理（HTTP 200 SSE，新回合落库），
    // 5 次网络重试后显示「网络异常」错误卡，不会进入「拒收 → 草稿回填」分支；因此额外预置一个较早的待答回合
    // （interaction.state=pending，payload 客户端不可解析所以请求不携带 interaction），使撤回后 /api/chat 命中
    // 服务端既有 QUESTION_PENDING 守卫返回 409，真实覆盖发送被拒时的失败保护路径。
    const modelId = await writeIsolatedState(root, { model: true })
    const title = "合成会话·编辑发送验证"
    const base = new Date(Date.now() - 5 * 60_000)
    const oldUser = "合成的待编辑用户消息。"
    const oldAssistant = "合成的待编辑助手回复。"
    const edited = "合成编辑后的用户消息（编辑发送验证）。"
    const conversationId = await seedConversation(root, {
      title,
      modelId,
      turns: [
        {
          userMessageId: randomUUID(),
          assistantMessageId: randomUUID(),
          status: "waiting_user",
          interaction: { kind: "question", id: "synthetic-pending-question", revision: 1, state: "pending", payload: { questions: [] } },
          createdAt: base,
          messages: [
            { role: "USER", content: "合成的较早用户消息。", createdAt: base },
            { role: "ASSISTANT", content: "合成的较早助手回复。", createdAt: new Date(base.getTime() + 1000) },
          ],
        },
        {
          userMessageId: randomUUID(),
          assistantMessageId: randomUUID(),
          status: "succeeded",
          createdAt: new Date(base.getTime() + 10_000),
          messages: [
            { role: "USER", content: oldUser, createdAt: new Date(base.getTime() + 10_000) },
            { role: "ASSISTANT", content: oldAssistant, createdAt: new Date(base.getTime() + 11_000) },
          ],
        },
      ],
    })
    app = await launchAt(root)
    const page = await app.firstWindow({ timeout: 150_000 })
    await waitForDocument(page, title)
    const conv = page.locator('[role="button"][aria-label="' + title + '"]')
    await conv.waitFor({ state: "visible", timeout: 120_000 })
    await conv.click()
    await page.locator("[data-mid]").first().waitFor({ state: "visible", timeout: 120_000 })
    await page.waitForFunction(() => document.body?.innerText.includes("合成的待编辑助手回复。"), undefined, { timeout: 60_000 })
    assert.match(await bodyText(page), /合成测试模型（离线）/)

    // 编辑态：点击最后一条用户消息的「编辑」，修改文本，发送按钮可用
    const targetBubble = page.locator("[data-mid]", { hasText: oldUser })
    await targetBubble.hover()
    await targetBubble.locator('[data-action="edit"]').click()
    const editor = page.locator("[data-message-editor]")
    await editor.waitFor({ state: "visible", timeout: 30_000 })
    await editor.click()
    await page.keyboard.press("Meta+A")
    await page.keyboard.type(edited)
    await page.waitForFunction(el => (el?.textContent ?? "").trim() === "合成编辑后的用户消息（编辑发送验证）。", await editor.elementHandle(), { timeout: 10_000 })
    const sendButton = page.locator('[data-editor-action="send"]')
    assert.equal(await sendButton.isDisabled(), false, "配置合成自定义模型后编辑态发送按钮应可用")
    assert.equal(await sendButton.getAttribute("aria-disabled"), null)
    await screenshot(page, "wd-e02-edit-mode.png")

    // 点击发送：先真实撤回目标消息及回复，再发送编辑文本；服务端 409 拒绝后回填主输入框并 toast
    await sendButton.click()
    await page.locator("[data-sonner-toast]").first().waitFor({ state: "visible", timeout: 30_000 })
    const toastText = await page.locator("[data-sonner-toast]").first().innerText()
    assert.match(toastText, /原消息已撤回，编辑内容已放回输入框/)
    const composer = page.locator('[data-testid="composer-editor"]')
    await page.waitForFunction(el => (el?.textContent ?? "").trim() === "合成编辑后的用户消息（编辑发送验证）。", await composer.elementHandle(), { timeout: 30_000 })
    await page.waitForFunction(() => !document.querySelector("[data-message-editor]"), undefined, { timeout: 30_000 })
    await screenshot(page, "wd-e02-after-rejected-send.png")
    const composerText = await composer.textContent()
    assert.equal(composerText, edited, "主输入框草稿应为编辑后的文本")
    assert.equal(composerText!.split(edited).length - 1, 1, "编辑文本在草稿中只出现一次（无重复）")
    // 撤回确实发生：被编辑的用户消息及其助手回复从界面消失，更早回合保留
    const visible = await bodyText(page)
    assert.equal(visible.includes(oldUser), false, "被编辑的用户气泡应从界面消失")
    assert.equal(visible.includes(oldAssistant), false, "被撤回用户消息后的助手回复应从界面消失")
    assert.equal(visible.includes("合成的较早用户消息。"), true)
    // 被拒的发送不产生新的助手回复：显示服务端 409 拒绝说明，未进入模型调用（无网络异常错误）
    await page.waitForFunction(() => document.body?.innerText.includes("请先回答或跳过当前问题"), undefined, { timeout: 30_000 })
    const afterReject = await bodyText(page)
    assert.equal(afterReject.includes("生成中断"), true)
    assert.equal(afterReject.includes("请先回答或跳过当前问题"), true)
    assert.equal(afterReject.includes("网络异常"), false, "不得进入模型请求（无模型网络错误）")

    // 关闭应用后核对隔离数据库：撤回已落库，被拒发送未建立新回合、未写入任何消息
    await app.close().catch(() => {})
    app = null
    const engine = await PGlite.create({ dataDir: join(root, "inbox", "database") })
    const client = new PrismaClient({ adapter: new LocalPGliteAdapter(engine) })
    try {
      const messages = await client.message.findMany({ where: { conversationId }, select: { role: true, content: true } })
      const turns = await client.chatTurn.findMany({ where: { conversationId }, select: { id: true, status: true } })
      assert.deepEqual(turns.map(t => t.status), ["waiting_user"], "被拒发送不得建立新回合")
      assert.deepEqual(messages.map(m => m.role).sort(), ["ASSISTANT", "USER"])
      assert.equal(messages.some(m => m.content === oldUser || m.content === oldAssistant), false, "撤回应在数据库移除目标用户消息及其后回复")
      assert.equal(messages.some(m => m.content === edited), false, "被拒的编辑文本不得落库")
      assert.equal(messages.some(m => m.content === "合成的较早用户消息。"), true)
    } finally {
      await client.$disconnect().catch(() => {})
      await engine.close().catch(() => {})
    }
  } finally {
    await closeAndClean(app, root)
  }
})
