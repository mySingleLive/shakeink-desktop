import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mkdir, mkdtemp, realpath, rm, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { test } from "node:test"
import { _electron as electron, type ElectronApplication, type Page } from "playwright-core"
import type { ZhuqueAction } from "../../desktop/shared/zhuque"
import { defaultState, stateSchema } from "../../desktop/core/settings"
import { VersionedStore } from "../../desktop/core/versioned-store"
import { Workspaces } from "../../desktop/service/workspaces"
import { prisma } from "../../src/lib/db"

const privateText = "不应进入检测的私有备注"
const prose = (name: string) => `${name}里传来桨声。心中涌起一股难以言喻的恐惧。天黑了。`

async function seed(base: string, root: string, withModel: boolean) {
  const path = join(base, "work")
  await mkdir(path)
  const info = await stat(path, { bigint: true })
  const works = new Workspaces(root, resolve("prisma/migrations"))
  try {
    await works.initialize()
    const store = new VersionedStore(join(root, "state.json"), defaultState, stateSchema.parse)
    const state = await store.read()
    state.value.settings.appearance.theme = "ink"
    state.value.onboarding = { version: 1, completed: true, step: "welcome", textModelId: null, imageModelId: null, receipt: null }
    if (withModel) {
      const id = randomUUID()
      state.value.models = [{
        id, name: "隔离测试模型", provider: "openai", protocol: "openai", modelId: "offline",
        endpoint: "https://example.invalid/v1", kind: "TEXT", contextWindow: 0, enabled: true,
        authRevision: 1, encryptedKey: "unusable-fixture", keyMask: "••••", thinkingLevels: [], defaultThinking: "default",
      }]
      state.value.settings.agent.textModelId = id
      state.value.onboarding.textModelId = id
    }
    await store.update(state.revision, state.value)
    const work = await works.create({ path, device: String(info.dev), inode: String(info.ino) }, {
      title: "AI 味面板验收", requestId: "ai-flavor-panels",
    })
    const { novelId } = work
    await works.run(work.id, async () => {
      const volume = await prisma.volume.create({ data: { novelId, title: "春汛", index: 1, summary: "" } })
      await prisma.chapter.create({ data: {
        volumeId: volume.id, index: 1, title: "夜航", outline: "", content: prose("江雾"), status: "WRITTEN",
      } })
      await prisma.character.create({ data: {
        novelId, name: "沈帆", roleType: "PROTAGONIST", bio: prose("河湾"), occupation: privateText,
        age: "", personality: "", appearance: "", clothing: "", catchphrase: "", growthArc: "", relationships: [], extra: {},
      } })
      await prisma.item.create({ data: {
        novelId, name: "旧船票", effects: [{ name: privateText, description: prose("风声") }],
      } })
      await prisma.scene.create({ data: {
        novelId, name: "渡头", coordinates: privateText, interiorDescription: prose("棚屋"),
      } })
      await prisma.world.create({ data: { novelId, name: "海隅", description: prose("海潮") } })
      await prisma.setting.create({ data: {
        novelId, type: "GOLD_FINGER", name: "听风", content: { ability: prose("风铃"), trigger: privateText, limitation: "" },
      } })
      await prisma.foreshadow.create({ data: {
        novelId, title: "失落的舵", note: privateText, content: prose("木箱"), plannedChapter: 7,
      } })
    })
  } finally {
    await works.close()
  }
}

/** 只在隔离的主进程代替朱雀服务。配置查询不计入检测次数。 */
async function installZhuqueResponses(app: ElectronApplication) {
  await app.evaluate(({ ipcMain }) => {
    const status = { gateway: "fixture.example", revision: "test-revision", state: "available" }
    const calls: string[] = []
    Object.assign(globalThis, { zhuqueCalls: calls })
    ipcMain.removeHandler("desktop:zhuque")
    ipcMain.handle("desktop:zhuque", (_event, input: ZhuqueAction) => {
      if (input.type === "status") return { ok: true, status }
      if (input.type !== "detect" || input.revision !== status.revision) return { ok: false, error: "请求无效" }
      calls.push(input.text)
      return { ok: true, status, segments: [{ start: 0, end: input.text.length, label: 2, confidence: 62 }] }
    })
  })
}

async function inspect(app: ElectronApplication, page: Page, source: string) {
  const calls = () => app.evaluate(() => Reflect.get(globalThis, "zhuqueCalls") as string[])
  const before = await calls()
  const button = page.getByRole("button", { name: "AI 味", exact: true })
  const panel = page.locator(".af-panel:visible")
  await button.waitFor()
  assert.equal(await panel.count(), 0)
  await button.hover()
  assert.equal(await page.getByRole("menu").count(), 0)
  await button.click()
  await panel.getByText("AI 率待测", { exact: true }).waitFor()
  const methods = panel.getByRole("radiogroup", { name: "检测方式" })
  const start = panel.getByRole("button", { name: "开始检测", exact: true })
  assert.equal(await methods.getByRole("radio").count(), 2)
  assert.ok(await methods.getByRole("radio", { name: /上下文精读/ }).isChecked())
  assert.ok(await start.isDisabled(), "未配置检测模型时不能启动精读")
  await methods.getByRole("radio", { name: /腾讯朱雀/ }).click()
  await panel.getByText("fixture.example", { exact: true }).waitFor()
  assert.deepEqual(await calls(), before, "切换检测方式不提交文字")
  await start.click()
  await panel.locator(".af-issue").first().waitFor()
  assert.deepEqual(await calls(), [...before, prose(source)], "只发送当前对象的可检测正文")
  const reading = await page.locator(".af-reading:visible").boundingBox()
  const report = await panel.boundingBox()
  assert.ok(reading && report && reading.height > 0 && reading.width > 0 && report.height > 0 && report.width > 0)
  assert.ok(reading.y + reading.height <= report.y + 1 || reading.x + reading.width <= report.x + 1,
    "窄屏上下对照，宽屏左右对照，报告不遮挡原文")
  const marks = page.locator(".af-mark:visible")
  const text = (await marks.allTextContents()).join("")
  assert.ok(text.includes(source), `${source} 应来自当前对象`)
  assert.ok(!text.includes(privateText), "受保护字段不进入标注")
  assert.match(await panel.locator(".af-rate").innerText(), /\d+%/)
  await button.click()
  await panel.waitFor({ state: "hidden" })
  assert.equal(await marks.count(), 0)
}

const original = "心中涌起一股难以言喻的恐惧。"
const replacement = "他的指头扣紧了船舷。"

/** 仅代替模型应答，保留应用内的请求组装、校验、表单更新和暂存。 */
async function installModelResponses(page: Page) {
  await page.evaluate(({ original, replacement, privateText }) => {
    const send = window.fetch.bind(window)
    const calls: string[] = []
    Object.assign(window, { flavorCalls: calls })
    window.fetch = async (url, init) => {
      if (typeof url !== "string" || !url.endsWith("/ai-flavor")) return send(url, init)
      const raw = String(init?.body)
      const { authRevision, task, kind, items, fields } = JSON.parse(raw)
      calls.push(`${kind}.${task}`)
      if (authRevision !== 1 || raw.includes(privateText)) throw Error("未绑定模型，或请求包含受保护字段")
      if (task === "read") {
        if (fields.length !== 1 || !fields[0].text.includes(original)) throw Error("检测范围异常")
        return Response.json({ authRevision, issues: [{
          field: fields[0].field, quote: original, title: "旁白解释", reason: "情绪词重复", hint: "改成动作",
        }] })
      }
      if (task !== "rewrite" || items.length !== 1 || items[0].quote !== original) throw Error("改稿范围异常")
      return Response.json({ authRevision, items: [{ id: items[0].id, text: replacement }] })
    }
  }, { original, replacement, privateText })
}

async function checkEditor(page: Page, expected: string) {
  await page.waitForFunction(text => {
    const editors = document.querySelectorAll<HTMLElement>(".ai-flavor-layout > :first-child")
    return [...editors].some(editor => editor.getClientRects().length && (
      editor.innerText.includes(text) ||
      [...editor.querySelectorAll("textarea")].some(el => el.value.includes(text))
    ))
  }, expected)
}

async function revise(page: Page, source: string, kind: string) {
  const toggle = page.getByRole("button", { name: "AI 味", exact: true })
  const panel = page.locator(".af-panel:visible")
  const save = page.getByRole("button", { name: "保存", exact: true })
  const action = (name: RegExp) => panel.getByRole("button", { name })
  const calls = () => page.evaluate(() => (window as unknown as { flavorCalls: string[] }).flavorCalls)
  const before = await calls()
  if (kind === "foreshadow") assert.ok(await save.isDisabled())
  await toggle.click()
  await panel.getByText("上下文精读", { exact: true }).click()
  await action(/^开始检测$/).click()
  await action(/去除 AI 味/).click()
  await action(/^生成改稿$/).click()
  const pair = page.locator(".af-pair:visible")
  await pair.waitFor()
  assert.ok((await pair.innerText()).includes(original))
  assert.ok((await pair.innerText()).includes(replacement))
  if (kind === "foreshadow") assert.ok(await save.isDisabled())
  await action(/采用改稿/).click()
  const undo = action(/^撤销$/)
  await undo.waitFor()
  await checkEditor(page, prose(source).replace(original, replacement))
  if (kind === "foreshadow") {
    assert.ok(await save.isEnabled())
    await checkEditor(page, privateText)
  }
  await undo.click()
  await undo.waitFor({ state: "hidden" })
  await checkEditor(page, prose(source))
  if (kind === "foreshadow") assert.ok(await save.isDisabled())
  assert.deepEqual(await calls(), [...before, kind + ".read", kind + ".rewrite"])
  await toggle.click()
  await panel.waitFor({ state: "hidden" })
}

for (const [title, withModel] of [
  ["F01/F08 七类真实编辑器无模型时可选朱雀检测当前文字，关闭后回到原表单（朱雀响应夹具）", false],
  ["F06/F08 七类真实编辑器均能采用和撤销，伏笔维持手动保存（模型响应夹具）", true],
] as const) test(title, { timeout: 240000 }, async t => {
  const base = await realpath(await mkdtemp(join(tmpdir(), "shakeink-flavor-panels-")))
  const root = join(base, "data")
  t.after(async () => { await rm(base, { recursive: true, force: true }) })
  await seed(base, root, withModel)
  const app = await electron.launch({ args: [resolve(".")], env: { ...process.env, SHAKEINK_TEST_ROOT: root }, timeout: 60000 })
  try {
    const page = await app.firstWindow({ timeout: 60000 })
    const sidebar = page.locator(".workspace-sidebar").first()
    page.setDefaultTimeout(15000)
    await sidebar.waitFor({ timeout: 60000 })
    await page.waitForFunction(() => document.documentElement.classList.contains("ink"))
    for (const name of ["暂不配置", "跳过"]) {
      const skip = page.getByRole("button", { name, exact: true }).first()
      if (await skip.isVisible()) await skip.click()
    }
    const category = async (name: string) => {
      await sidebar.getByRole("tab", { name, exact: true }).click()
      for (const group of await sidebar.locator('.nav-group-toggle[aria-expanded="false"]').all()) await group.press("Enter")
    }
    const open = (name: string) => sidebar.getByRole("button", { name, exact: true }).click()
    if (withModel) await installModelResponses(page)
    else await installZhuqueResponses(app)
    const verify = async (source: string, kind: string) => {
      // 场景离开前会先提交自动保存。等新表单真正可用，再点击同名入口。
      await checkEditor(page, prose(source))
      await (withModel ? revise(page, source, kind) : inspect(app, page, source))
      t.diagnostic(`${kind} 验证通过`)
    }
    await category("正文")
    await sidebar.getByText(/夜航/).first().click()
    await verify("江雾", "chapter")
    await category("角色")
    await sidebar.getByText("沈帆", { exact: true }).click()
    await verify("河湾", "character")
    await page.getByRole("textbox", { name: "姓名", exact: true }).waitFor()
    await category("设定")
    await open("物品")
    await page.getByText("旧船票", { exact: true }).first().click()
    await verify("风声", "item")
    await open("场景")
    await page.locator(".scene-overview").getByText("渡头", { exact: true }).first().click()
    await verify("棚屋", "scene")
    await sidebar.getByText("海隅", { exact: true }).click()
    await verify("海潮", "world")
    await open("金手指")
    await verify("风铃", "setting")
    await open("伏笔")
    await verify("木箱", "foreshadow")
    assert.equal(await page.getByRole("button", { name: "保存", exact: true }).isDisabled(), true)
  } finally {
    await app.close()
  }
})
