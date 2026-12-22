// Paid opt-in. Run after the desktop build with Node 24:
// node scripts/verify-character-creation.mjs --live
// Only the configured official text model is available in the disposable work.
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { chmod, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { homedir, tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { marked } from "marked"
import { _electron } from "playwright-core"

const cast = [
  ["PROTAGONIST", "主角", "温檐", "替渔户修理潮钟的学徒，发现亡母的报时记录比官方潮表早一刻钟，想阻止下一次海难。"],
  ["SUPPORTING", "配角", "闻屿", "熟知暗礁的引航员，因一次错判遭停职，暗中帮温檐寻找旧航标，又害怕让她知道自己曾签过假报告。"],
  ["ANTAGONIST", "反派", "罗荫", "掌管潮表发布的港务官，靠延迟闭港保住船厂订单，坚信牺牲几条小船能养活一座城。"],
]
const check = (ok, code) => { if (!ok) throw new Error(code) }
const report = data => console.log(JSON.stringify(data))
let stage = "arguments"

async function seed(directory, root) {
  stage = "fixture"
  const output = execFileSync(process.execPath, ["--import", "tsx", "scripts/seed-electron-fixture.ts", directory], {
    encoding: "utf8", stdio: "pipe",
  })
  const { novelId } = JSON.parse(output.trim().split("\n").at(-1))
  check(novelId, "fixture")
  stage = "text-model"
  const state = join(root, "state.json")
  const isolated = JSON.parse(await readFile(state, "utf8"))
  const { models, settings } = JSON.parse(await readFile(join(homedir(), ".shakeink", "state.json"), "utf8")).value
  const model = models.find(m => m.id === settings.agent.textModelId)
  check(model?.enabled && model.kind === "TEXT" && model.encryptedKey && model.id === settings.agent.reviewModelId, "model")
  check(model.modelId === "deepseek-flash" && new URL(model.endpoint).origin === "https://api.deepseek.com", "endpoint")
  isolated.value.models = [model]
  Object.assign(isolated.value.settings.agent, { textModelId: model.id, reviewModelId: model.id, imageModelId: null })
  await chmod(state, 0o600)
  await writeFile(state, JSON.stringify(isolated))
  return novelId
}

async function characters(page, novelId) {
  return page.evaluate(async id => {
    const response = await fetch("/api/novels/" + id + "/characters")
    if (!response.ok) throw Error("read")
    return (await response.json()).characters.map(({ id, name, roleType, bio, personality }) =>
      ({ id, name, roleType, bio, personality }))
  }, novelId)
}

// One conversation per commission. A follow-up question in the first conversation
// must never count as consent to anything in a later one.
async function create(page, novelId, [role, label, name, premise]) {
  const method = role === "PROTAGONIST" ? "请召唤剧作家设计并保存" : "请直接用 createCharacter 创建并保存"
  const message = "这是虚构的悬疑故事，背景是靠潮钟决定开闭港的海岛。本次只做一项角色创作。" +
    method + label + "「" + name + "」的完整人物档案。" + premise +
    "姓名和定位已确定，其他细节由你合理补全。只建这一个角色，不生成图片，不写正文或其他设定。"
  const result = await page.evaluate(async body => {
    const response = await fetch("/api/chat", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
      signal: AbortSignal.timeout(600000),
    })
    if (!response.ok) return { http: response.status, status: "rejected" }
    const calls = new Map()
    let status = "incomplete"
    for (const line of (await response.text()).split("\n")) {
      if (!line.startsWith("data: ") || line.trim() === "data: [DONE]") continue
      const event = JSON.parse(line.slice(6))
      if (["tool-input-start", "tool-input-available", "tool-input-error"].includes(event.type)) {
        const tool = ["createCharacter", "updateCharacter", "summonPlaywright", "generateCharacterImage",
          "generateNovelCover", "askUserQuestion", "requestStoryApproval", "completeStoryTask",
          "reviewStoryCheckpoint", "loadCreationTools", "listCreationTools", "getCharacter",
          "getStoryWorkflow", "listCharacters"].includes(event.toolName) ? event.toolName : "other"
        calls.set(event.toolCallId, { tool, ok: false, ...(event.type === "tool-input-error" ? { invalidInput: true } : {}) })
      }
      if (event.type === "tool-output-available" && calls.has(event.toolCallId)) {
        const call = calls.get(event.toolCallId)
        call.ok = event.output?.ok !== false
        if (call.tool === "summonPlaywright" && call.ok) {
          const { finalScore, iterations, converged } = event.output ?? {}
          if (Number.isFinite(finalScore) && Number.isSafeInteger(iterations) && typeof converged === "boolean")
            Object.assign(call, { finalScore, iterations, converged })
        }
      }
      if (event.type === "finish" && ["succeeded", "waiting_user", "failed"].includes(event.messageMetadata?.status))
        status = event.messageMetadata.status
      if (event.type === "data-chat-error" || event.type === "error") status = "error"
    }
    return { http: response.status, status, calls: [...calls.values()] }
  }, { clientRequestId: randomUUID(), novelId, message, mode: "standard" })
  report({ role, ...result })
  return result
}

function inspect(row) {
  const { bio, personality } = row
  const counts = { heading: 0, strong: 0, list: 0, table: 0, blockquote: 0, em: 0 }
  marked.walkTokens(marked.lexer(personality), token => {
    if (Object.hasOwn(counts, token.type)) counts[token.type]++
  })
  const brief = [...bio].length
  const detail = [...personality].length
  const blocks = marked.lexer(bio)
  const plain = bio.trim() === bio && !/[\r\n\u2028\u2029]/u.test(bio) &&
    blocks.length === 1 && blocks[0].type === "paragraph" && blocks[0].tokens.every(token => token.type === "text")
  const valid = plain && brief > 0 && brief <= 80 && detail > brief && personality.length <= 2000 &&
    counts.heading > 0 && counts.strong > 0 && counts.list + counts.table + counts.blockquote > 0
  return { brief, detail, units: personality.length, plain, ...counts, valid }
}

async function main() {
  check(process.argv.length === 3 && process.argv[2] === "--live", "arguments")
  stage = "isolation"
  const directory = await realpath(await mkdtemp(join(tmpdir(), "shakeink-character-creation-")))
  const root = join(directory, "data")
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^(?:SHAKEINK_|ELECTRON_RUN_AS_NODE|PWDEBUG|DEBUG|NODE_OPTIONS)/.test(key)))
  env.SHAKEINK_TEST_ROOT = root
  let app
  const prelude = join(directory, "native-keychain.cjs")
  async function close() {
    if (!app) return
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(w => w.destroy())).catch(() => {})
    await app.close()
    app = undefined
  }
  async function boot() {
    app = await _electron.launch({ args: ["--require", prelude, resolve(".")], env, timeout: 90000 })
    const page = await app.firstWindow({ timeout: 90000 })
    check(await app.evaluate(({ app }, root) => process.env.SHAKEINK_TEST_ROOT === root &&
      app.getPath("userData") === root + "-bootstrap" && !app.commandLine.hasSwitch("use-mock-keychain"), root), "isolation")
    stage = "ready"
    await page.waitForFunction(() => window.desktop && document.readyState === "complete", undefined, { timeout: 45000 })
    await page.getByRole("button", { name: "账号菜单" }).first().waitFor({ timeout: 45000 })
    check(page.url() === "shakeink://app/" && await page.evaluate(async () => (await window.desktop.bootstrap()).dataRoot) === root, "root")
    return page
  }
  try {
    const novelId = await seed(directory, root)
    // The test launcher adds temporary keychain switches by default.
    await writeFile(prelude, "const {app}=require('electron');app.commandLine.removeSwitch('use-mock-keychain');app.commandLine.removeSwitch('password-store')", { flag: "wx", mode: 0o600 })
    stage = "launch"
    const page = await boot()
    stage = "check-work"
    check((await characters(page, novelId)).length === 0, "empty")
    let receipts = 0
    for (const target of cast) {
      stage = "chat"
      report({ stage, role: target[0] })
      const result = await create(page, novelId, target)
      if (!["succeeded", "waiting_user"].includes(result.status)) break
      if (result.calls.some(c => c.tool === "generateCharacterImage" || c.tool === "generateNovelCover")) break
      if (result.calls.some(c => c.ok && ["createCharacter", "summonPlaywright"].includes(c.tool))) receipts++
      const rows = await characters(page, novelId)
      if (!rows.some(c => c.name === target[2] && c.roleType === target[0])) break
    }
    stage = "restart"
    const saved = await characters(page, novelId)
    await close()
    const reopened = await characters(await boot(), novelId)
    stage = "verification"
    const results = cast.map(([role, , name]) => {
      const before = saved.find(c => c.name === name && c.roleType === role)
      const row = reopened.find(c => c.name === name && c.roleType === role)
      return { role, same: !!before && !!row && row.id === before.id && row.bio === before.bio &&
        row.personality === before.personality, ...(row ? inspect(row) : { valid: false }) }
    })
    const passed = receipts === cast.length && saved.length === cast.length && reopened.length === cast.length &&
      results.every(r => r.same && r.valid)
    report({ passed, receipts, saved: saved.length, reopened: reopened.length, results })
    if (!passed) process.exitCode = 1
  } finally {
    try { await close() } finally { await rm(directory, { recursive: true, force: true }) }
  }
}
main().catch(() => { report({ passed: false, failedAt: stage }); process.exitCode = 1 })
