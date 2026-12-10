import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { mkdtemp, mkdir, rm } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { DirectoryAuthority } from "../../desktop/main/directory-authority"
import { Workspaces } from "../../desktop/service/workspaces"
import { prisma } from "../../src/lib/db"
import { renderTitlePendingNotice } from "../../src/lib/ai/context"

// docs/627: AI side of 暂不起名 against a real PGlite work (no mocked prisma).
const grants = new DirectoryAuthority()
async function selected(path: string) { const grant = await grants.issue(path, "create-work", "test-frame"); return grants.consume(grant.id, "create-work", "test-frame") }
let root: string; let works: Workspaces; let seq = 0
before(async () => { root = await mkdtemp(join(tmpdir(), "xuanxiang-defer-627-")); works = new Workspaces(join(root, "app"), join(process.cwd(), "prisma/migrations")); await works.initialize() })
after(async () => { await works?.close(); if (root) await rm(root, { recursive: true, force: true }) })

async function inWork<T>(title: string, run: (novelId: string, userId: string) => Promise<T>) {
  const dir = join(root, `w${++seq}`); await mkdir(dir)
  const work = await works.create(await selected(dir), { title, requestId: `defer-627-${seq}` })
  const { getDatabaseContext, runInDatabaseContext } = await import("../../desktop/service/context")
  const { currentPromptCache } = await import("../../src/lib/prompts/cache")
  return works.run(work.id, () => runInDatabaseContext({ ...getDatabaseContext(), globalDatabase: getDatabaseContext().database }, async () => {
    currentPromptCache().set("chat.system", { content: "{{novelContext}}", cachedAt: Date.now() })
    currentPromptCache().set("chat.system.compact", { content: "{{novelContext}}", cachedAt: Date.now() })
    const novel = await prisma.novel.findFirstOrThrow()
    return run(novel.id, novel.userId)
  }))
}
const themeInput = { synopsis: "雾港小城的来信", referenceCases: "", channel: "女频", genre: "悬疑", length: "中篇", tags: ["悬疑"], sellingPoints: "信件解谜", targetAudience: "悬疑读者" }
async function upsertThemeTool(novelId: string, userId: string, input: Record<string, unknown>) {
  const { createAgentTools } = await import("../../src/lib/ai/tools")
  const tools = createAgentTools({ userId, novelId })
  const execute = tools.upsertTheme.execute as unknown as (input: unknown, options: { toolCallId: string; messages: never[] }) => Promise<unknown>
  return execute(input, { toolCallId: `t-${++seq}`, messages: [] })
}
const titles = async () => ({ novel: (await prisma.novel.findFirstOrThrow()).title, theme: (await prisma.theme.findFirst())?.title ?? null })

test("DT-07 the title-pending notice names the placeholder and the exact rules", () => {
  const notice = renderTitlePendingNotice("未命名作品 2")
  for (const text of ["作品还没有正式书名（当前为占位名「未命名作品 2」）", "3 个书名候选", "不要在刚开始时", "自由输入框", "不要另加", "只改 title", "titleConfirmed: true", "模板里的主题标题不是书名", "不要重复询问"])
    assert.ok(notice.includes(text), text)
  assert.ok(!notice.includes("作者选择了暂不起名"))
  for (const title of ["雾港来信", "未命名作品·12月10日", ""]) assert.equal(renderTitlePendingNotice(title), "", title)
})

test("DT-08/16/18 chat system prompts carry the notice only while the title is a plain placeholder", async () => {
  const { buildChatSystemPrompt } = await import("../../src/lib/ai/chat")
  const prompts = (novelId: string) => Promise.all([
    buildChatSystemPrompt(novelId), buildChatSystemPrompt(novelId, "standard", "", "【任务上下文】"),
    buildChatSystemPrompt(novelId, "standard", "", undefined, "", { profile: "compact" }), buildChatSystemPrompt(novelId, "standard", "", "【任务上下文】", "", { profile: "compact", taskMode: true }),
  ])
  // DT-18: a work whose wizard title was left blank is also called 未命名作品 and is treated the same way.
  await inWork("未命名作品", async novelId => {
    for (const prompt of await prompts(novelId)) assert.match(prompt, /## 书名待定[\s\S]*当前为占位名「未命名作品」/)
    const { renameNovelTitle } = await import("../../src/lib/services/theme")
    await renameNovelTitle(novelId, "雾港来信")
    for (const prompt of await prompts(novelId)) assert.doesNotMatch(prompt, /书名待定/, "DT-16 the notice goes away after a real title")
  })
  for (const title of ["雾港来信", "未命名作品·12月10日"]) await inWork(title, async novelId => {
    for (const prompt of await prompts(novelId)) assert.doesNotMatch(prompt, /书名待定/, title)
  })
})

test("DT-09/16 the theme-step directive keeps the placeholder title", async () => {
  const { nextStepDirective } = await import("../../src/lib/ai/next-step-directive")
  const { updateStoryWorkflow } = await import("../../src/lib/services/story-workflow")
  const run = async (title: string) => inWork(title, async (novelId, userId) => {
    await prisma.theme.deleteMany()
    await updateStoryWorkflow({ userId, novelId }, { expectedVersion: 0, brief: "雾港小城的来信" })
    return (await nextStepDirective({ userId, novelId }))?.text ?? ""
  })
  const deferred = await run("未命名作品 3")
  assert.match(deferred, /title 原样填当前书名「未命名作品 3」，作者选定书名前不要改/)
  assert.doesNotMatch(deferred, /title 必须非空/)
  assert.match(await run("雾港来信"), /硬性约束：title 必须非空；/)
})

test("DT-10/11/15 upsertTheme keeps a placeholder title until the author's choice is confirmed (theme missing or present)", async () => {
  for (const themeExists of [false, true]) {
    await inWork("未命名作品", async (novelId, userId) => {
      if (!themeExists) await prisma.theme.deleteMany()
      else await upsertThemeTool(novelId, userId, { ...themeInput, title: "未命名作品" })
      const kept = await upsertThemeTool(novelId, userId, { ...themeInput, title: "长灯照雪" })
      assert.deepEqual(await titles(), { novel: "未命名作品", theme: "未命名作品" }, `DT-10 theme ${themeExists ? "present" : "missing"}`)
      assert.match(JSON.stringify(kept), /书名待作者选定，已保留「未命名作品」/)
      await upsertThemeTool(novelId, userId, { ...themeInput, title: "  ", titleConfirmed: true })
      assert.deepEqual(await titles(), { novel: "未命名作品", theme: "未命名作品" }, "DT-15 an empty confirmed title changes nothing")
      await upsertThemeTool(novelId, userId, { ...themeInput, title: "长灯照雪", titleConfirmed: true })
      assert.deepEqual(await titles(), { novel: "长灯照雪", theme: "长灯照雪" }, "DT-11")
    })
  }
})

test("DT-12/13/14 an empty title keeps a numbered placeholder; real and dated titles behave as before", async () => {
  await inWork("未命名作品 2", async (novelId, userId) => {
    await upsertThemeTool(novelId, userId, { ...themeInput, title: "" })
    assert.deepEqual(await titles(), { novel: "未命名作品 2", theme: "未命名作品 2" })
  })
  for (const title of ["雾港来信", "未命名作品·12月10日"]) await inWork(title, async (novelId, userId) => {
    await upsertThemeTool(novelId, userId, { ...themeInput, title: "长灯照雪" })
    assert.equal((await titles()).novel, "长灯照雪", title)
  })
})

test("DT-17 renaming outside the AI tool is not guarded", async () => {
  await inWork("未命名作品", async novelId => {
    const { renameNovelTitle } = await import("../../src/lib/services/theme")
    await renameNovelTitle(novelId, "作者亲自起的名")
    assert.equal((await titles()).novel, "作者亲自起的名")
  })
})

test("DT-19 a placeholder title keeps upsertTheme among the primed tools in every phase (r3: outline phase had none)", async () => {
  const { storyToolHints, updateStoryWorkflow } = await import("../../src/lib/services/story-workflow")
  for (const [title, expected] of [["未命名作品", true], ["雾港来信", false]] as const) await inWork(title, async (novelId, userId) => {
    await updateStoryWorkflow({ userId, novelId }, { expectedVersion: 0, brief: "雾港小城的来信" })
    await prisma.storyWorkflow.updateMany({ data: { phase: "outline" } })
    const hints = await storyToolHints({ userId, novelId })
    assert.equal(hints.includes("getNovelPlanning"), true, "outline hints")
    assert.equal(hints.includes("upsertTheme"), expected, title)
  })
  assert.match(renderTitlePendingNotice("未命名作品"), /upsertTheme 不在当前可用工具中时，先按工具加载说明启用它/)
})
