import assert from "node:assert/strict"
import { mkdir, stat, realpath, mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { _electron, type Locator, type Page } from "playwright"
import { expect } from "@playwright/test"
import { Workspaces } from "../desktop/service/workspaces"
import { prisma } from "../src/lib/db"
import { VersionedStore } from "../desktop/core/versioned-store"
import { defaultState, stateSchema } from "../desktop/core/settings"
import { planningSchema } from "../src/lib/planning/domain"

async function seed(root: string, path: string) {
  await mkdir(path)
  const info = await stat(path, { bigint: true })
  const works = new Workspaces(root, resolve("prisma/migrations"))
  try {
    await works.initialize()
    const state = new VersionedStore(join(root, "state.json"), defaultState, stateSchema.parse)
    const snapshot = await state.read()
    snapshot.value.onboarding = { version: 1, completed: true, step: "welcome", textModelId: null, imageModelId: null, receipt: null }
    await state.update(snapshot.revision, snapshot.value)
    const work = await works.create({ path, device: String(info.dev), inode: String(info.ino) }, { title: "编辑器验证", requestId: "shared-markdown-686" })
    await works.run(work.id, async () => {
      const novelId = work.novelId
      const world = await prisma.world.create({ data: { novelId, name: "北岸", description: "## 北岸\n\n天光微明。" } })
      await prisma.setting.create({ data: { novelId, worldId: world.id, type: "CONCEPT", name: "术语表", content: { concepts: [{ term: "潮汐", explanation: "## 潮汐\n\n海水定时涨落。" }] } } })
      await prisma.setting.create({ data: { novelId, worldId: world.id, type: "LEVEL_SYSTEM", name: "等级表", content: { scope: "CHARACTER", form: "SINGLE", description: "## 体系\n\n以航程计。", rules: "## 规则\n\n完成一次远航。", levels: [], pathways: [] } } })
      await prisma.foreshadow.create({ data: { novelId, title: "湖上灯火", content: "## 湖上灯火\n\n一盏白灯。", note: "## 备注\n\n天明之前。" } })
      const data = JSON.parse(JSON.stringify(planningSchema.parse({
        worlds: [{ id: "w", name: "主世界线" }], lines: [{ id: "l", name: "主叙事线", primary: true }],
        events: [{ id: "e1", line: "w", title: "渡口相遇", category: "关系", importance: 2, time: { kind: "exact", value: 24 }, duration: 6, fact: "## 雾夜\n\n渡口有一盏白灯。" }],
        cards: [{ id: "c", line: "l", title: "夜航", tellings: [{ id: "t", narrator: "旁白", intent: "## 讲述意图\n\n埋下伏笔。" }] }],
      })))
      await prisma.planningDocument.upsert({ where: { novelId }, create: { novelId, version: 1, data }, update: { data } })
    })
  } finally {
    await works.close()
  }
}

async function verify(page: Page) {
  const nav = page.locator(".sidebar-navigation")
  await nav.getByRole("tab", { name: "设定", exact: true }).click()
  await nav.getByText("编辑器验证", { exact: true }).first().waitFor()
  for (const toggle of await nav.locator(".nav-group-toggle").all()) {
    if (await toggle.getAttribute("aria-expanded") === "false") await toggle.press("Enter")
  }
  const open = (name: string) => nav.getByRole("button", { name, exact: true }).click()
  const field = (kind: string) => page.locator('[data-live-editor][data-live-ai="' + kind + '"]:visible')
  const check = async (name: string, editor: Locator) => {
    await expect(editor.locator(".cm-content")).toHaveAttribute("contenteditable", "true")
    const button = (name: string) => editor.getByRole("button", { name, exact: true })
    await expect(button("预览")).toHaveAttribute("aria-pressed", "true")
    const box = (await editor.boundingBox())!
    console.log(name, Math.round(box.width), Math.round(box.height))
    assert.ok(box.height >= 320)
    if (process.env.SI_EDITOR_EVIDENCE) {
      await editor.screenshot({ path: join(process.env.SI_EDITOR_EVIDENCE, name + ".png"), scale: "css", animations: "disabled" })
    }
    for (const name of ["代码", "分屏", "预览"]) {
      await button(name).click()
      await expect(button(name)).toHaveAttribute("aria-pressed", "true")
      if (name !== "预览") await expect(editor.locator(".monaco-editor").first()).toBeVisible()
      if (name !== "代码") await expect(editor.locator(".cm-content")).toBeVisible()
    }
  }
  await open("世界线")
  await page.getByRole("tab", { name: "事件表" }).click()
  const card = page.locator('[data-event-table] [data-event-card][data-event-id="e1"]')
  const title = card.locator("[data-card-title]")
  if (await card.getAttribute("aria-expanded") !== "true") await title.click()
  await expect(card).toHaveAttribute("aria-expanded", "true")
  await title.dblclick()
  const fact = card.locator("[data-live-editor]")
  await check("事实正文", fact)
  const cm = fact.locator(".cm-content")
  await cm.click()
  await page.keyboard.press("Meta+End")
  await page.keyboard.insertText("船已靠岸。")
  await expect(cm).toContainText("船已靠岸。")
  await card.getByRole("button", { name: "保存", exact: true }).click()
  await expect(card.locator("[data-markdown-preview]")).toContainText("船已靠岸。")
  await title.dblclick()
  await expect(cm).toContainText("船已靠岸。")
  await card.getByRole("button", { name: "取消", exact: true }).click()
  await open("北岸")
  await page.getByRole("button", { name: /术语表 v1/ }).click()
  await check("概念解释", field("concept").first())
  await page.getByRole("button", { name: /等级表 v1/ }).click()
  await check("体系介绍", field("setting").first())
  await check("等级规则", field("setting").nth(1))
  await open("伏笔")
  await check("伏笔内容", field("foreshadow-content").first())
  await check("伏笔备注", field("foreshadow-note").first())
  await open("叙事线")
  await page.getByRole("button", { name: "夜航更多操作" }).click()
  await page.getByRole("menuitem", { name: "编辑", exact: true }).click()
  await check("讲述意图", field("planning-intent").first())
}

async function run() {
  const tmp = await realpath(await mkdtemp(join(tmpdir(), "shakeink-686-")))
  const root = join(tmp, "data")
  try {
    await seed(root, join(tmp, "work"))
    const env: Record<string, string> = {}
    for (const [key, value] of Object.entries(process.env)) {
      if (value !== undefined && key !== "ELECTRON_RUN_AS_NODE") env[key] = value
    }
    env.SHAKEINK_TEST_ROOT = root
    const app = await _electron.launch({ args: [resolve(".")], env, timeout: 90000 })
    const errors: string[] = []
    try {
      const page = await app.firstWindow()
      page.on("pageerror", error => errors.push(error.message))
      await page.locator(".sidebar-navigation").waitFor({ timeout: 60000 })
      assert.equal(page.url(), "shakeink://app/")
      const bootstrap = await page.evaluate(() => window.desktop!.bootstrap())
      assert.equal(bootstrap.dataRoot, root)
      assert.equal(bootstrap.models.length, 0)
      await page.context().setOffline(true)
      console.log(await app.evaluate(() => ({ platform: process.platform, electron: process.versions.electron, chromium: process.versions.chrome })))
      const dismiss = page.getByRole("button", { name: "暂不配置" })
      if (await dismiss.count()) await dismiss.click()
      await page.getByRole("button", { name: /账号菜单/ }).waitFor()
      page.setDefaultTimeout(6000)
      await verify(page)
      assert.deepEqual(errors, [])
    } finally {
      console.log("Renderer errors", errors)
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(w => w.destroy())).catch(() => {})
      await app.close()
    }
  } finally {
    await rm(tmp, { recursive: true, force: true, maxRetries: 3 })
  }
}

run().catch(error => { console.error(error); process.exitCode = 1 })
