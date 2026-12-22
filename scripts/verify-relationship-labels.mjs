// Node 24, built Electron app and an existing loopback Ollama with qwen2.5:0.5b.
// --save-flow tests sync, new relationships and restart. --manual tests the
// two-step send. Add --risk=cancel or --risk=continue for five affected chapters.
// --manual --fixture-chat uses a controlled provider with the production tools.
// Add --interrupt-after-commit there for a hard close just after the receipt.
// The only work and settings touched by the app belong to this disposable fixture.
import { execFileSync } from "node:child_process"
import { createServer } from "node:http"
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { _electron as electron } from "playwright"
import { expect } from "@playwright/test"

const endpoint = process.argv.find(s => s.startsWith("--endpoint="))?.slice(11) ?? "http://127.0.0.1:11434/v1"
if (!/^http:\/\/127\.0\.0\.1:\d{1,5}\/v1\/?$/.test(endpoint)) throw Error("仅允许本机 Ollama 的 /v1 端点")
const center = "伊莱娜·索尔维希"
const peers = ["艾伦·洛维尔", "伊芙琳·奥斯汀", "MarianaWestbrook", "叶清秋", "顾江陵", "阿尔文·海因里希", "江月", "程青"]
const descriptions = ["两人是同班同学，一起在书院读了三年书。", "两人是同一个办公室上班的同事。"]
const saveFlow = process.argv.includes("--save-flow")
const manual = process.argv.includes("--manual")
const fixtureChat = process.argv.includes("--fixture-chat")
const interrupt = process.argv.includes("--interrupt-after-commit")
const risk = process.argv.find(arg => arg.startsWith("--risk="))?.slice(7)
if (risk && (!["cancel", "continue"].includes(risk) || !manual || fixtureChat || interrupt))
  throw Error("高风险交互只用于 --manual 的真实模型验收")
if (fixtureChat && !manual) throw Error("受控模型仅供 --manual 测试，关系同步必须使用本机模型")
const tmp = await realpath(await mkdtemp(join(tmpdir(), "shakeink-relationship-labels-")))
const evidence = process.argv.includes("--temporary-evidence") ? join(tmp, "evidence")
  : resolve(saveFlow || manual ? "docs/677-relationship-save-evidence" : process.argv.includes("--canvas")
  ? "docs/676-relationship-canvas-evidence/sync"
  : "docs/675-relationship-sync-evidence")
const root = join(tmp, "data")
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(SHAKEINK_|ELECTRON_RUN_AS_NODE|NODE_OPTIONS|DEBUG|PWDEBUG)/.test(key)))
let app, page, server, stage = "隔离数据", pageErrors = 0

async function ready() {
  const dismiss = page.getByRole("button", { name: "暂不配置", exact: true })
  const account = page.getByRole("button", { name: "账号菜单", includeHidden: true })
  await dismiss.or(account).first().waitFor()
  if (await dismiss.isVisible()) await dismiss.click()
  await account.waitFor()
  expect(page.url()).toBe("shakeink://app/")
  expect(await page.evaluate(async () => (await window.desktop.bootstrap()).dataRoot)).toBe(root)
}
async function launch() {
  app = await electron.launch({ args: [resolve(".")], env: { ...env, SHAKEINK_TEST_ROOT: root }, timeout: 60000 })
  page = await app.firstWindow({ timeout: 60000 })
  await page.emulateMedia({ reducedMotion: "no-preference" })
  page.setDefaultTimeout(45000)
  page.on("pageerror", () => pageErrors++)
  await ready()
}
async function close() {
  if (!app) return
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(w => w.destroy())).catch(() => {})
  await app.close()
  app = undefined
}
async function afterRestore() {
  // A restored workspace can briefly show its generic draft-recovery toast.
  // Wait for it and the opening transition before capturing evidence.
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
  await page.getByText(/已保留 \d+ 项待核对草稿/).waitFor({ state: "hidden", timeout: 15000 })
  await page.evaluate(async () => {
    const finite = document.getAnimations().filter(a => a.playState === "running" && a.effect?.getComputedTiming().endTime < 1800)
    await Promise.allSettled(finite.map(a => a.finished))
  })
}
async function observe(path, modelId) {
  // Observe model dispatch and direct writes separately. Do not alter responses.
  await page.evaluate(({ path, modelId }) => {
    const send = window.fetch.bind(window)
    window.assistCalls = []
    window.relationshipWrites = []
    window.fetch = async (...args) => {
      if (args[0] !== path + "/assist") return send(...args)
      const body = JSON.parse(args[1].body)
      const call = { kind: body.kind, selected: body.modelId === modelId, count: body.peers?.length }
      const list = body.kind === "relationshipCommit" ? window.relationshipWrites : window.assistCalls
      list.push(call)
      const response = await send(...args)
      call.status = response.status
      return response
    }
  }, { path, modelId })
}
async function openGraph(name = center, size = peers.length) {
  const nav = page.locator(".sidebar-navigation")
  const active = page.locator(".content-tabs-caption").getByRole("tab", { name, exact: true, includeHidden: true, selected: true })
  // The workspace may have restored the character and opened its modal before
  // navigation becomes actionable. Do not try to click through an open dialog.
  if (!await active.isVisible()) {
    await nav.getByRole("tab", { name: "角色", exact: true }).click()
    for (const button of await nav.locator(".nav-group-toggle[aria-expanded=false]").all()) await button.press("Enter")
    await nav.getByText(name, { exact: true }).click()
  }
  const tab = page.locator(".character-panel:visible").getByRole("tab", { name: "人物关系", includeHidden: true })
  if (await tab.getAttribute("aria-selected") !== "true") await tab.click()
  await expect(page.locator(".character-panel:visible [data-graph-node]")).toHaveCount(size)
}
async function checkNames() {
  await expect.poll(() => page.locator(".character-panel:visible [data-graph-canvas]").evaluate((canvas, expected) => {
    const box = canvas.getBoundingClientRect()
    const names = [...canvas.querySelectorAll(".crg-node b")]
    return names.length === expected.length && expected.every(name => names.some(node => {
      const r = node.getBoundingClientRect()
      return node.textContent === name && getComputedStyle(node).textOverflow !== "ellipsis" &&
        node.scrollWidth <= node.clientWidth + 1 && node.scrollHeight <= node.clientHeight + 1 &&
        r.width > 0 && r.height > 0 && r.left >= box.left && r.right <= box.right && r.top >= box.top && r.bottom <= box.bottom
    }))
  }, [center, ...peers])).toBe(true)
}

// The optional local chat fixture supplies model choices only. The Electron
// worker runs both real tools and their normal validation against the test DB.
async function chatFixture() {
  const steps = ["analyzeStagedImpact", "commitStagedChanges"]
  let next = 0
  server = createServer(async (req, res) => {
    try {
      if (req.url !== "/v1/chat/completions" || req.method !== "POST") throw Error()
      const parts = []
      for await (const part of req) parts.push(part)
      const body = JSON.parse(Buffer.concat(parts).toString())
      const head = { id: "chatcmpl-relationship-fixture", created: 1, model: "local-fixture-text" }
      if (!body.stream) {
        res.writeHead(200, { "content-type": "application/json" })
        return res.end(JSON.stringify({ ...head, object: "chat.completion",
          choices: [{ index: 0, message: { role: "assistant", content: "关系修改验收" }, finish_reason: "stop" }] }))
      }
      const tool = steps[next]
      if (tool && !body.tools?.some(t => t.function?.name === tool)) throw Error()
      res.writeHead(200, { "content-type": "text/event-stream" })
      const send = (delta, finish_reason = null) => res.write("data: " + JSON.stringify({
        ...head, object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason }],
      }) + "\n\n")
      send({ role: "assistant", content: "" })
      if (tool) send({ tool_calls: [{ index: 0, id: "relationship-" + ++next, type: "function",
        function: { name: tool, arguments: "{}" } }] })
      else send({ content: "已核对本次关系修改，请查看工具回执。" })
      send({}, tool ? "tool_calls" : "stop")
      res.end("data: [DONE]\n\n")
    } catch {
      res.writeHead(500)
      res.end()
    }
  })
  await new Promise((ok, reject) => server.once("error", reject).listen(0, "127.0.0.1", ok))
  return "http://127.0.0.1:" + server.address().port + "/v1"
}

// The outline projection is read-only. Arrange this precondition exactly like
// seed-electron-fixture.ts before the isolated app acquires its work directory.
async function seedRisk(novelId) {
  stage = "预置五章引用以触发高风险确认"
  const { createRequire } = await import("node:module")
  const require = createRequire(import.meta.url)
  const unregister = require("tsx/cjs/api").register()
  const { Workspaces } = require("../desktop/service/workspaces.ts")
  const { prisma } = require("../src/lib/db.ts")
  const works = new Workspaces(root, resolve("prisma/migrations"))
  try {
    await works.initialize()
    const [work] = await works.list()
    expect(work.novelId).toBe(novelId)
    await works.run(work.id, async () => {
      const volume = await prisma.volume.findFirstOrThrow({ where: { novelId } })
      for (let i = 2; i <= 6; i++) {
        await prisma.chapter.create({ data: {
          volumeId: volume.id, index: i, title: "渡口来信 " + i,
          outline: "沈听澜找到第 " + i + " 封来信。", content: "", status: "OUTLINE",
        } })
      }
    })
  } finally {
    await works.close()
    unregister()
  }
}

async function verifyManual(path, novelId) {
  const prefix = risk ? "risk-" + risk + "-" : fixtureChat ? "fixture-" : "ollama-"
  const shot = name => page.screenshot({ scale: "css", path: join(evidence, prefix + name + ".png") })
  const idle = async () => {
    await expect(page.getByTestId("staged-exit-button")).toHaveCount(0)
    await expect(page.getByTestId("staged-chip")).toHaveCount(0)
    await expect(page.getByRole("dialog")).toHaveCount(0)
  }
  stage = "手动改名预置"
  const id = await page.evaluate(async path => {
    async function create(body) {
      const response = await fetch(path, { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ roleType: "SUPPORTING", ...body }) })
      if (!response.ok) throw Error("测试角色创建失败")
      return (await response.json()).character.id
    }
    const characterId = await create({ name: "陆怀舟" })
    return create({ name: "沈听澜", relationships: [{ characterId, target: "陆怀舟", description: "**旧友** 两人从小一起长大。" }] })
  }, path)
  const read = () => page.evaluate(async ({ path, id }) => {
    const { characters } = await (await fetch(path)).json()
    const { relationships, version } = characters.find(c => c.id === id)
    return { relationships, version }
  }, { path, id })
  await page.reload()
  await ready()
  await openGraph("沈听澜", 1)
  await idle()
  const unrelatedState = () => page.evaluate(async novelId => {
    const path = "/api/novels/" + novelId
    const worlds = await fetch(path + "/worlds")
    const progress = await fetch(path + "/story-workflow")
    if (!worlds.ok || !progress.ok) throw Error("无法读取隔离作品的世界或创作进度")
    return { worlds: (await worlds.json()).worlds.length, progress: (await progress.json()).workflow }
  }, novelId)
  const pristine = { worlds: 0, progress: null }
  expect(await unrelatedState()).toEqual(pristine)
  const before = await read()
  stage = "聊天选模"
  await page.getByRole("button", { name: "选择模型与思考强度", exact: true }).click()
  await page.getByRole("menuitem", { name: /本机模型|受控模型/ }).click()
  stage = "展开图谱手动只改名称"
  await page.getByRole("button", { name: "展开画布" }).click()
  await page.locator('[data-graph-tag="旧友"]').click()
  const details = page.getByRole("dialog", { name: "关系详情", exact: true })
  await expect(details).toBeVisible()
  await expect(details.locator(".rel-detail h3").first()).toHaveText("陆怀舟")
  await expect(details.locator('.rel-record[data-selected="true"] .rel-author')).toContainText("旧友")
  await details.getByRole("button", { name: "编辑", exact: true }).first().click()
  const edit = page.getByRole("dialog", { name: "编辑关系" })
  await edit.getByLabel("关系名称", { exact: true }).fill("青梅竹马")
  await edit.getByRole("button", { name: "保存修改" }).click()
  await expect(edit).toHaveCount(0)
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog")).toHaveCount(0)
  const tag = () => page.locator('[data-graph-tag="青梅竹马"]')
  await expect(tag()).toHaveCount(1)
  stage = "仅修改名称出现顶部修改按钮"
  await expect(page.getByTestId("staged-edit-button")).toBeVisible()
  if (!risk && !interrupt) await shot("manual")
  stage = "修改进入对话，草稿尚未提交"
  await page.getByTestId("staged-edit-button").click()
  await expect(page.locator(".dashboard-shell[data-canvas-expanded]")).toHaveCount(0)
  await expect(page.getByTestId("staged-chip")).toContainText("沈听澜")
  await expect(page.getByTestId("staged-send-button")).toBeEnabled()
  expect(await read()).toEqual(before)
  if (!risk && !interrupt) await shot("ready")
  // Ensure the initial chipped draft makes it to a checkpoint first.
  if (interrupt) await page.waitForTimeout(1800)
  stage = "不输入文字点击发送"
  await page.evaluate(({ id, novelId }) => {
    const send = window.fetch.bind(window)
    window.stagedRequests = []
    window.fetch = async (...args) => {
      if (args[0] === "/api/chat" && args[1]?.body) {
        const body = JSON.parse(args[1].body)
        const changes = body.stagedChanges?.flatMap(b => b.changes)
        if (changes?.length) window.stagedRequests.push({
          correctWork: body.novelId === novelId, correctTarget: changes[0].targetId === id,
          hasLabel: JSON.stringify(changes[0].items).includes("青梅竹马"), count: changes.length,
        })
      }
      return send(...args)
    }
  }, { id, novelId })
  await page.getByTestId("staged-send-button").click()
  const expected = [{ correctWork: true, correctTarget: true, hasLabel: true, count: 1 }]
  if (interrupt) {
    stage = "回执清除暂存后立即强制关窗"
    await page.waitForFunction(() => window.stagedRequests.length === 1 && !document.querySelector('[data-testid="staged-exit-button"]'), undefined, { timeout: 60000 })
    stage = "强制关闭测试窗口"
    await close()
    stage = "重启后快速加载应用"
    await launch()
    stage = "重启后恢复角色关系页面"
    await openGraph("沈听澜", 1)
    stage = "重启后检验强制关窗的关系草稿"
    await expect(tag()).toHaveCount(1)
    expect(await read()).toEqual({ ...before, version: before.version + 1 })
    expect(await unrelatedState()).toEqual(pristine)
    await idle()
    expect(pageErrors).toBe(0)
    await shot("interrupted-reopen")
    console.log("通过清除暂存后立即关窗及重启核对")
    return
  }
  await expect.poll(() => page.evaluate(() => window.stagedRequests), { timeout: 15000 }).toEqual(expected)
  await expect(page.getByTestId("staged-history-chips")).toContainText("沈听澜")
  if (!risk) await shot("sending")
  stage = "聊天回执与真实落库"
  const outcome = () => page.evaluate(async novelId => {
    const { conversations } = await (await fetch("/api/chat/conversations")).json()
    const chat = conversations.find(item => item.novelId === novelId)
    if (!chat) return {}
    const { turnState, messages } = await (await fetch("/api/chat/conversations/" + chat.id)).json()
    const calls = messages?.flatMap(m => Array.isArray(m.toolCalls) ? m.toolCalls : []) ?? []
    return { status: turnState?.turn?.status, tools: calls.map(c => c.toolName),
      savedText: messages?.some(m => m.role === "ASSISTANT" && m.content.includes("已保存 1 位人物的关系修改。")),
      committed: calls.some(c => c.toolName === "commitStagedChanges" && c.output?.committed?.length === 1) }
  }, novelId)
  await expect.poll(async () => (await outcome()).status, { timeout: 150000, intervals: [500, 1000, 2000] })
    .toMatch(/^(succeeded|failed|cancelled|waiting_user)$/)
  let result = await outcome()
  if (risk) {
    stage = "五章关联必须先询问，回答前无提交"
    expect(result.status).toBe("waiting_user")
    expect(result.tools).toEqual(["analyzeStagedImpact"])
    expect(result.committed).toBe(false)
    expect(await read()).toEqual(before)
    const ask = page.getByTestId("ask-user-panel")
    await expect(ask).toContainText(/涉及\s*5\s*章/)
    await expect(ask).toContainText("取消本次提交")
    await expect(ask).toContainText("强制继续")
    await shot("question")
    stage = "回答五章关联确认 " + risk
    await ask.locator('[data-testid^="ask-option-0-"]').filter({ hasText: risk === "cancel" ? "取消本次提交" : "强制继续" }).click()
    await expect(ask).toHaveCount(0, { timeout: 30000 })
    if (risk === "cancel") {
      await expect(page.getByTestId("staged-send-button")).toBeEnabled()
      expect(await read()).toEqual(before)
      expect(await unrelatedState()).toEqual(pristine)
      expect((await outcome()).committed).toBe(false)
      expect(await page.evaluate(() => window.stagedRequests)).toEqual(expected)
      await shot("retained")
      expect(pageErrors).toBe(0)
      console.log("高风险取消后原文、版本不变，手动修改保留")
      return
    }
    expected.push({ ...expected[0] })
    await expect.poll(async () => (await outcome()).status, { timeout: 150000, intervals: [500, 1000, 2000] })
      .toMatch(/^(succeeded|failed|cancelled)$/)
    result = await outcome()
  } else if (result.status === "waiting_user") {
    stage = "本机模型要求补充确认"
    await shot("question")
    console.log("等待用户确认", {
      question: await page.getByTestId("ask-user-panel").isVisible(),
      pendingChip: await page.getByTestId("staged-chip").count(),
      staged: await page.getByTestId("staged-exit-button").count(),
    })
  }
  console.log(fixtureChat ? "受控聊天供应商" : "本机 Ollama 聊天", result)
  stage = "仅修改关系，未创建无关世界或修改创作进度"
  expect(await unrelatedState()).toEqual(pristine)
  stage = "聊天回执与请求次数"
  expect(await page.evaluate(() => window.stagedRequests)).toEqual(expected)
  if (!result.committed) {
    stage = "模型未执行提交工具，保留待发送修改"
    await expect(page.getByTestId("staged-chip")).toContainText("沈听澜")
    await expect(page.getByTestId("staged-send-button")).toBeEnabled()
    expect(await read()).toEqual(before)
    await shot("uncommitted")
    throw Error("本次未完成模型提交，已确认草稿保留")
  }
  const tools = risk ? ["analyzeStagedImpact", "analyzeStagedImpact", "commitStagedChanges"] : ["analyzeStagedImpact", "commitStagedChanges"]
  expect(result).toEqual({ status: "succeeded", tools, committed: true, savedText: true })
  await expect(page.getByText(/已保存 1 位人物的关系修改。/).first()).toBeVisible()
  stage = "提交后顶部提示与芯片已清除"
  await idle()
  stage = "提交后只提升一次版本且原文未变化"
  const after = await read()
  expect(after.relationships).toEqual(before.relationships)
  expect(after.version).toBe(before.version + 1)
  stage = "提交后图谱仍在并显示改名"
  await expect(tag()).toHaveCount(1)
  await shot("sent")
  stage = "手动改名落库后关窗重启"
  await close()
  await launch()
  await openGraph("沈听澜", 1)
  stage = "重启后手动改名仍在"
  await expect(tag()).toHaveCount(1)
  stage = "重启后没有残留暂存或弹窗"
  await idle()
  stage = "重启后的角色版本和关联数据"
  expect(await read()).toEqual(after)
  expect((await outcome()).savedText).toBe(true)
  expect(await unrelatedState()).toEqual(pristine)
  await afterRestore()
  await shot("manual-reopen")
  expect(pageErrors).toBe(0)
}

try {
  const seed = execFileSync(process.execPath, ["--import", "tsx", "scripts/seed-electron-fixture.ts", tmp], { encoding: "utf8", stdio: "pipe" })
  const { novelId } = JSON.parse(seed.trim().split("\n").at(-1))
  if (risk) await seedRisk(novelId)
  await launch()
  stage = "本地模型配置"
  const modelId = await page.evaluate(async ({ endpoint, fixtureChat }) => {
    const boot = await window.desktop.bootstrap()
    if (boot.models.length) throw Error("测试目录应为空")
    const { models, settings } = await window.desktop.settings({
      type: "save-model", revision: boot.revision,
      model: {
        name: fixtureChat ? "受控模型" : "本机模型", provider: "custom", protocol: "openai",
        modelId: fixtureChat ? "local-fixture-text" : "qwen2.5:0.5b",
        endpoint, kind: "TEXT", contextWindow: fixtureChat ? 1000000 : 0, enabled: true,
        thinkingLevels: [], defaultThinking: "default", apiKey: fixtureChat ? "local-fixture" : "",
      },
    })
    if (settings.agent.textModelId) throw Error("测试不使用全局默认模型")
    return models[0].id
  }, { endpoint: fixtureChat ? await chatFixture() : endpoint, fixtureChat })
  stage = "合成人物"
  const path = "/api/novels/" + novelId + "/characters"
  await mkdir(evidence, { recursive: true })
  if (manual) await verifyManual(path, novelId)
  else await verifySync(path, modelId)
} catch (error) {
  console.error("验收未通过，阶段为" + stage)
  if (stage.startsWith("预置五章")) console.error(error.message.split("\n")[0])
  if (page && !page.isClosed()) {
    console.error("隔离界面检查", {
      error: error.name, syncDialog: await page.getByRole("dialog", { name: "同步人物关系？", exact: true }).count(),
      visibleGraphs: await page.locator(".character-panel:visible .crg").count(),
      staged: await page.getByTestId("staged-exit-button").count(),
      pageErrors,
    })
    if (manual && stage.startsWith("重启后")) {
      const action = page.locator('[data-testid="staged-edit-button"],[data-testid="staged-send-button"]').first()
      if (await action.isVisible()) {
        await action.hover()
        await page.waitForTimeout(260)
        console.error("隔离作品恢复的修改内容", await page.locator('[role="tooltip"]').filter({ hasText: "本面板修改" }).allTextContents())
      }
      console.error("重启后的标签", await page.locator("[data-graph-tag]").evaluateAll(tags => tags.map(t => t.dataset.graphTag)))
      await page.screenshot({ scale: "css", path: join(evidence, "manual-red-reopen.png") })
    }
  }
  process.exitCode = 1
} finally {
  server?.close()
  try { await close() } finally { await rm(tmp, { recursive: true, force: true }) }
}

async function verifySync(path, modelId) {
  const { id, targets } = await page.evaluate(async ({ path, center, peers, descriptions }) => {
    const create = async body => {
      const response = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
      if (!response.ok) throw Error("创建失败")
      return (await response.json()).character
    }
    const relationships = []
    for (const [i, name] of peers.entries()) {
      const peer = await create({ name, roleType: "SUPPORTING" })
      relationships.push({
        target: name, characterId: peer.id,
        description: descriptions[i] ?? "**旧邻** 从前住在同一条街上。",
      })
    }
    const me = await create({ name: center, roleType: "PROTAGONIST", relationships })
    return { id: me.id, targets: relationships.map(r => r.characterId) }
  }, { path, center, peers, descriptions })
  await page.reload()
  await ready()
  await observe(path, modelId)
  stage = "首次询问"
  await openGraph()
  const dialog = () => page.getByRole("dialog", { name: "同步人物关系？", exact: true })
  const model = () => dialog().getByRole("button", { name: "选择模型与思考强度", exact: true })
  await expect(dialog()).toBeVisible()
  await expect(dialog()).toContainText(/消耗.*Token/i)
  await expect(model()).toBeEnabled()
  await dialog().getByRole("button", { name: "暂不同步" }).click()
  await expect(dialog()).toHaveCount(0)
  stage = "取消后不调用"
  await page.waitForTimeout(1100) // Longer than the previous 800 ms automatic trigger.
  await expect(dialog()).toHaveCount(0)
  expect(await page.evaluate(() => window.assistCalls.length)).toBe(0)
  await checkNames()
  const tag = target => page.locator(".character-panel:visible .crg-pair").filter({ has: page.locator('[data-graph-node="' + target + '"]') }).locator("[data-graph-tag]")
  async function checkTags(first, second) {
    await expect(page.locator(".character-panel:visible [data-graph-tag]")).toHaveCount(targets.length)
    for (const [index, target] of targets.entries()) {
      await expect(tag(target)).toHaveAttribute("data-graph-tag", [first, second][index] ?? "旧邻")
    }
  }
  await checkTags("本方记录", "本方记录")
  if (saveFlow) {
    stage = "取消后重启，同一批缺名不再询问"
    await close()
    await launch()
    await observe(path, modelId)
    await openGraph()
    await checkTags("本方记录", "本方记录")
    await afterRestore()
    await expect(dialog()).toHaveCount(0)
    await expect(page.getByRole("button", { name: "同步关系", exact: true })).toBeEnabled()
    expect(await page.evaluate(() => window.assistCalls.length)).toBe(0)
    await page.screenshot({ scale: "css", path: join(evidence, "declined-reopen.png") })
  }
  stage = "展开画布选模"
  await page.getByRole("button", { name: "展开画布" }).click()
  const graph = page.locator(".character-panel:visible .crg[data-expanded]")
  await expect(graph).toBeVisible()
  const sync = graph.getByRole("button", { name: "同步关系", exact: true })
  await sync.click()
  await expect(dialog()).toBeVisible()
  await dialog().evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)))
  await page.screenshot({ scale: "css", path: join(evidence, "confirm.png") })
  await model().click()
  const choice = page.getByRole("menuitem", { name: /本机模型/ })
  await expect(choice).toBeVisible()
  await expect(page.getByRole("menuitem", { name: "管理模型" })).toBeVisible()
  await page.getByRole("menu").evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)))
  await page.screenshot({ scale: "css", path: join(evidence, "picker.png") })
  await choice.click()
  await expect(choice).toHaveCount(0)
  await expect(model()).toContainText("本机模型")
  expect(await page.evaluate(() => window.assistCalls.length)).toBe(0)
  stage = "逐条同步动效"
  // A batch of unchanged neighbours may finish before the next Playwright poll.
  // Observe the real UI transitions without modifying the transport or its timing.
  await graph.evaluate((el, targets) => {
    window.busyGroups = []
    const observer = new MutationObserver(() => {
      const busy = el.querySelectorAll('[data-graph-tag] .rel-tag[aria-busy="true"]')
      if (busy.length !== 4) return
      const group = [...busy].map(tag => targets.indexOf(
        tag.closest(".crg-pair").querySelector("[data-graph-node]").dataset.graphNode
      )).sort().join(",")
      if (group !== window.busyGroups.at(-1)) window.busyGroups.push(group)
      if (window.busyGroups.length === 2) observer.disconnect()
    })
    observer.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-busy"] })
  }, targets)
  await dialog().getByRole("button", { name: "开始同步" }).click()
  const busy = graph.locator('[data-graph-tag] .rel-tag[aria-busy="true"]')
  await expect(busy).toHaveCount(4)
  await expect(graph.getByRole("progressbar", { name: "关系核对进度" })).toHaveAttribute("max", "8")
  await expect(sync).toHaveCount(0)
  const [animating] = await Promise.all([
    busy.evaluateAll(tags => tags.length === 4 && tags.every(tag => {
      const icons = tag.querySelectorAll("svg")
      const box = tag.getBoundingClientRect()
      const visible = [...icons].every(icon => {
        const bounds = icon.getBoundingClientRect()
        return bounds.left >= box.left - 0.5 && bounds.right <= box.right + 0.5
      })
      return visible && tag.textContent.includes("同步中") && icons.length === 2 &&
        icons[0].getAnimations().some(a => a.playState === "running" &&
          a.effect.getKeyframes().some(frame => frame.rotate || frame.transform?.includes("rotate")))
    })),
    page.screenshot({ scale: "css", path: join(evidence, "syncing.png") }),
  ])
  expect(animating).toBe(true)
  stage = "本地模型调用"
  await page.waitForFunction(() => window.assistCalls[0]?.status, undefined, { timeout: 180000 })
  expect(await page.evaluate(() => window.assistCalls[0].status)).toBe(200)
  stage = "第二批动效"
  await page.waitForFunction(() => window.assistCalls.length >= 2)
  await expect.poll(() => page.evaluate(() => window.busyGroups)).toEqual(["0,1,2,3", "4,5,6,7"])
  stage = "第二批模型调用"
  await page.waitForFunction(() => window.assistCalls[1]?.status, undefined, { timeout: 180000 })
  const calls = await page.evaluate(() => window.assistCalls)
  stage = "角色辅助接口返回 " + calls.map(c => c.status).join(",")
  expect(calls).toEqual(Array(2).fill({ kind: "relationshipSync", selected: true, count: 4, status: 200 }))
  await expect(busy).toHaveCount(0)
  expect(await page.evaluate(async () => (await window.desktop.bootstrap()).settings.agent.textModelId)).toBeNull()
  stage = "同步结果"
  console.log("本机补名核对", await graph.locator("[data-graph-tag]").evaluateAll(tags => tags.map(t => t.dataset.graphTag)))
  await expect(graph).toContainText(/已核对\s*8\s*位人物/)
  await expect(sync).toBeEnabled()
  const firstName = await tag(targets[0]).getAttribute("data-graph-tag")
  expect(["同学", "同班同学"]).toContain(firstName)
  await checkTags(firstName, "同事")
  stage = "图谱全名"
  await checkNames()
  await graph.screenshot({ scale: "css", path: join(evidence, "expanded.png") })
  stage = "同步变更清单"
  await graph.getByRole("button", { name: /查看变更/ }).click()
  const changes = page.getByRole("dialog", { name: "同步变更", exact: true })
  await expect(changes).toBeVisible()
  for (const text of [peers[0], peers[1], firstName, "同事"]) await expect(changes).toContainText(text)
  const undo = changes.getByRole("button", { name: /^(?!.*全部).*撤销/ })
  const restore = changes.getByRole("button", { name: /^(?!.*全部).*恢复/ })
  await expect(undo).toHaveCount(2)
  await changes.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)))
  await page.screenshot({ scale: "css", path: join(evidence, "changes.png") })
  stage = "逐条撤销"
  await undo.first().click()
  await expect(restore).toHaveCount(1)
  await expect(graph.locator('[data-graph-tag="本方记录"]')).toHaveCount(1)
  const firstUndone = await tag(targets[0]).getAttribute("data-graph-tag") === "本方记录"
  await checkTags(firstUndone ? "本方记录" : firstName, firstUndone ? "同事" : "本方记录")
  stage = "逐条恢复"
  await restore.click()
  await expect(undo).toHaveCount(2)
  await checkTags(firstName, "同事")
  await page.keyboard.press("Escape")
  await expect(changes).toHaveCount(0)
  await expect(page.getByTestId("staged-exit-button")).toHaveCount(0)
  expect(await page.evaluate(() => window.assistCalls.length)).toBe(2)
  if (saveFlow || process.argv.includes("--discovery")) {
    stage = "已命名与新关系资料"
    await page.evaluate(async path => {
      async function create(body) {
        const response = await fetch(path, { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ roleType: "SUPPORTING", ...body }) })
        if (!response.ok) throw Error("创建失败")
        return (await response.json()).character
      }
      const other = await create({ name: "沈青", bio: "林晚和沈青如今是盟友。" })
      await create({ name: "谢安", bio: "谢安是林晚的师父。" })
      await create({ name: "林晚", relationships: [
        { characterId: other.id, target: "沈青", description: "**对手** 曾争夺名额。" },
      ] })
    }, path)
    await page.reload()
    await ready()
    await openGraph("林晚", 1)
    const panel = page.locator(".character-panel:visible .crg")
    await expect(dialog()).toHaveCount(0)
    await expect(panel.locator('[data-graph-tag="对手"]')).toHaveCount(1)
    if (saveFlow) {
      stage = "已命名关系的介绍变化，触发一次询问"
      await page.evaluate(async path => {
        const { characters } = await (await fetch(path)).json()
        const row = characters.find(c => c.name === "林晚")
        const relationships = [{ ...row.relationships[0], description: "**对手** 两人曾争夺名额。" }]
        const reply = await fetch(path + "/" + row.id, { method: "PATCH", headers: { "content-type": "application/json" },
          body: JSON.stringify({ relationships, expectedVersion: row.version }) })
        if (!reply.ok) throw Error("未能预置外部变更")
      }, path)
      await page.reload()
      await ready()
      await observe(path, modelId)
      await openGraph("林晚", 1)
      await expect(dialog()).toBeVisible()
      await expect(dialog()).toContainText("沈青")
      await expect(dialog()).toContainText("直接保存")
      await afterRestore()
      await page.screenshot({ scale: "css", path: join(evidence, "changed.png") })
      await dialog().getByRole("button", { name: "暂不同步" }).click()
      await expect(dialog()).toHaveCount(0)
      expect(await page.evaluate(() => window.assistCalls.length)).toBe(0)
    }
    const linked = async () => page.evaluate(async path => {
      const { characters } = await (await fetch(path)).json()
      const person = name => characters.find(c => c.name === name)
      const edge = (from, to) => person(from).relationships.find(r => r.characterId === person(to).id)?.description
      return { old: edge("林晚", "沈青"), discovered: edge("谢安", "林晚") ?? null }
    }, path)
    const before = await linked()
    await panel.getByRole("button", { name: "同步关系", exact: true }).click()
    await dialog().getByRole("button", { name: "开始同步" }).click()
    stage = "实机核对已有关系与新关系"
    await expect(panel).toContainText("已核对", { timeout: 180000 })
    console.log("本机新增与更新核对", await panel.getByRole("status").first().innerText(),
      await panel.locator("[data-graph-tag]").evaluateAll(tags => tags.map(t => t.dataset.graphTag)))
    await expect(panel.locator("[data-graph-node]")).toHaveCount(2)
    const checkUpdated = async () => {
      await expect(panel.locator('[data-graph-tag="盟友"]')).toHaveAttribute("aria-label", "林晚 → 沈青，盟友")
      await expect(panel.locator('[data-graph-tag="师父"]')).toHaveAttribute("aria-label", "谢安 → 林晚，师父")
      await expect(panel.locator("[data-graph-tag]")).toHaveCount(2)
    }
    await checkUpdated()
    const saved = await linked()
    if (saveFlow) {
      stage = "双方已提交，无顶部修改提示"
      await expect(panel).toContainText("已同步并保存 2 处")
      await expect(page.getByTestId("staged-exit-button")).toHaveCount(0)
      expect(saved.old).toContain("林晚和沈青如今是盟友。")
      expect(saved.discovered).toContain("谢安是林晚的师父。")
      const writes = await page.evaluate(() => window.relationshipWrites.map(w => w.status))
      expect(writes.length).toBeGreaterThan(0)
      expect(writes.every(status => status === 200)).toBe(true)
      await page.screenshot({ scale: "css", path: join(evidence, "saved.png") })
    }
    await panel.screenshot({ scale: "css", path: join(evidence, "discovery.png") })
    await panel.getByRole("button", { name: /查看变更/ }).click()
    await expect(changes).toContainText("谢安是林晚的师父。")
    await expect(changes).toContainText("林晚和沈青如今是盟友。")
    await expect(changes).toContainText("曾争夺名额。")
    await changes.getByRole("button", { name: "全部撤销" }).click()
    await expect(panel.locator("[data-graph-node]")).toHaveCount(1)
    await expect(panel.locator('[data-graph-tag="对手"]')).toHaveCount(1)
    if (saveFlow) {
      stage = "整批撤销后数据库已还原"
      expect(await linked()).toEqual(before)
      await expect(page.getByTestId("staged-exit-button")).toHaveCount(0)
    }
    await changes.getByRole("button", { name: "全部恢复" }).click()
    await checkUpdated()
    if (saveFlow) expect(await linked()).toEqual(saved)
    await changes.getByRole("button", { name: "全部撤销" }).click()
    await expect(panel.locator("[data-graph-node]")).toHaveCount(1)
    if (saveFlow) {
      stage = "整批恢复后数据库已保存"
      await changes.getByRole("button", { name: "全部恢复" }).click()
      await checkUpdated()
      expect(await linked()).toEqual(saved)
    }
    await page.keyboard.press("Escape")
    if (saveFlow) {
      stage = "合成无名称且无可用介绍的人物"
      await expect(page.getByTestId("staged-exit-button")).toHaveCount(0)
      await expect(changes).toHaveCount(0)
      await page.evaluate(async path => {
        const response = await fetch(path, { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ roleType: "SUPPORTING", name: "秦之远",
            relationships: [{ target: "未见面的来客", description: "" }] }) })
        if (!response.ok) throw Error("创建测试角色失败")
      }, path)
      await page.reload()
      await ready()
      await openGraph("秦之远", 1)
      stage = "缺名无可补内容，确认后直接完成"
      if (!await dialog().isVisible()) await panel.getByRole("button", { name: "同步关系", exact: true }).click()
      await dialog().getByRole("button", { name: "开始同步" }).click()
      await expect(panel).toContainText("已核对", { timeout: 120000 })
      await expect(panel.locator('[data-graph-tag="本方记录"]')).toHaveCount(1)
      await expect(page.getByTestId("staged-exit-button")).toHaveCount(0)
    }
  }
  // Remove the fixture model before restarting so a second generation cannot mask a lost label.
  stage = "离线重开"
  await page.evaluate(async () => {
    const { revision, models } = await window.desktop.bootstrap()
    await window.desktop.settings({ type: "remove-model", revision, id: models[0].id })
  })
  await close()
  await launch()
  expect(await page.evaluate(async () => (await window.desktop.bootstrap()).models.length)).toBe(0)
  if (saveFlow) {
    stage = "无变化的缺名人物重启后不再询问"
    await openGraph("秦之远", 1)
    const panel = page.locator(".character-panel:visible .crg")
    await afterRestore()
    await expect(panel.locator('[data-graph-tag="本方记录"]')).toHaveCount(1)
    await expect(dialog()).toHaveCount(0)
    await page.screenshot({ scale: "css", path: join(evidence, "unchanged.png") })
    stage = "关窗重启核对双方关系与标签"
    await openGraph("林晚", 2)
    await expect(panel.locator('[data-graph-tag="盟友"]')).toHaveCount(1)
    await expect(panel.locator('[data-graph-tag="师父"]')).toHaveCount(1)
    await expect(dialog()).toHaveCount(0)
    await expect(page.getByTestId("staged-exit-button")).toHaveCount(0)
    await page.screenshot({ scale: "css", path: join(evidence, "saved-reopen.png") })
    await openGraph("谢安", 1)
    await expect(panel.locator('[data-graph-tag="师父"]')).toHaveCount(1)
    await expect(dialog()).toHaveCount(0)
    await expect(page.getByTestId("staged-exit-button")).toHaveCount(0)
    console.log("通过直接保存、双方记录、介绍变化、新连线、撤销恢复、无结果重开与无重复提示")
  }
  stage = "离线重开初始人物"
  await openGraph()
  await expect(dialog()).toHaveCount(0)
  await expect(page.locator(".character-panel:visible .crg").getByRole("button", { name: "同步关系", exact: true })).toBeVisible()
  await checkTags(firstName, "同事")
  await checkNames()
  await page.locator(".character-panel:visible .crg").screenshot({ scale: "css", path: join(evidence, "reopened.png") })
  const intact = await page.evaluate(async ({ path, id, targets, descriptions }) => {
    const { characters } = await (await fetch(path)).json()
    const links = characters.find(c => c.id === id).relationships
    return links.length === targets.length && targets.every((target, i) =>
      links.find(r => r.characterId === target)?.description === (descriptions[i] ?? "**旧邻** 从前住在同一条街上。") &&
      !characters.find(c => c.id === target).relationships?.length)
  }, { path, id, targets, descriptions })
  expect(intact && !pageErrors).toBe(true)
  console.log("通过询问与取消、聊天同款选模、两批各四人、图谱全名、两处补名与六处保留、逐条撤销恢复、离线重开与介绍核对")
}
