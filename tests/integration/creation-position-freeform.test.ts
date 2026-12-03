import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { DirectoryAuthority } from "../../desktop/main/directory-authority"
import { Workspaces } from "../../desktop/service/workspaces"
import { prisma } from "../../src/lib/db"
import { upsertTheme } from "../../src/lib/services/theme"
import { positionFromDraft } from "../../src/lib/creation-wizard/position"
import { requestHash } from "../../src/lib/services/content-commit"
import { buildNovelSections } from "../../src/lib/ai/context"

const grants = new DirectoryAuthority()
async function selected(path: string) { const grant = await grants.issue(path, "create-work", "test-frame"); return grants.consume(grant.id, "create-work", "test-frame") }
const migrations = join(process.cwd(), "prisma/migrations")
let root: string; let works: Workspaces; let seq = 0
before(async () => { root = await mkdtemp(join(tmpdir(), "xuanxiang-position-616-")); works = new Workspaces(join(root, "app"), migrations); await works.initialize() })
after(async () => { await works?.close(); if (root) await rm(root, { recursive: true, force: true }) })

const draft = (...lines: string[]) => ["我想创作一部新小说，请带我一步步完成它。", "", "我的作品定位：", ...lines].join("\n")
async function create(position: unknown, title = "自由定位") {
  const dir = join(root, `w${++seq}`); await mkdir(dir)
  const requestId = `position-616-${seq}`
  const work = await works.create(await selected(dir), { title, requestId, position })
  return { work, dir, requestId }
}
const readTheme = (id: string) => works.run(id, () => prisma.theme.findFirstOrThrow())
const base = { title: "自由定位", synopsis: "简介", referenceCases: "", sellingPoints: "", targetAudience: "" }

test("CPF-I01 free-form wizard position creates the work through the desktop registry and stores pending only in authorPosition", async () => {
  const position = positionFromDraft(draft("・频道：全频", "・篇幅：随便写", "・题材：赛博修仙", "・题材子类：科技修仙", "・风格：甜宠"))
  const { work, dir } = await create(position)
  const t = await readTheme(work.id)
  assert.deepEqual({ channel: t.channel, genre: t.genre, length: t.length, tags: t.tags }, { channel: "不限", genre: "赛博修仙", length: "", tags: ["科技修仙", "甜宠"] })
  assert.deepEqual((t.authorPosition as { pending: unknown }).pending, [{ field: "channel", raw: "全频" }, { field: "length", raw: "随便写" }, { field: "genre", raw: "赛博修仙" }])
  const manifest = JSON.parse(await readFile(join(dir, "shakeink-work.json"), "utf8"))
  assert.equal(manifest.novelId, work.novelId)
})

test("CPF-I02 retrying the same draft is idempotent; a plain position keeps the legacy hash shape", async () => {
  const position = positionFromDraft(draft("・频道：男频", "・篇幅：长篇", "・题材：玄幻"))
  assert.equal(Object.hasOwn(position, "pending"), false)
  assert.equal(requestHash({ title: "t", position }), requestHash({ title: "t", position: { channel: "男频", genre: "玄幻", length: "长篇", tags: [] } }))
  const { work, dir, requestId } = await create(positionFromDraft(draft("・频道：全频", "・篇幅：随便", "・题材：玄幻")), "重试")
  const again = await works.create(await selected(dir), { title: "重试", requestId, position: positionFromDraft(draft("・频道：全频", "・篇幅：随便", "・题材：玄幻")) })
  assert.equal(again.id, work.id)
})

test("CPF-I03 AI writes only confirmed pending fields; unconfirmed pending and locked fields keep author values", async () => {
  const { work } = await create(positionFromDraft(draft("・频道：男频", "・篇幅：随便", "・题材：赛博修仙", "・风格：甜宠")))
  await works.run(work.id, async () => {
    const novelId = (await prisma.novel.findFirstOrThrow()).id
    let t = await upsertTheme(novelId, { ...base, channel: "女频", genre: "仙侠", length: "中篇", tags: ["新标签"] })
    assert.deepEqual({ channel: t.channel, genre: t.genre, length: t.length, tags: t.tags }, { channel: "男频", genre: "赛博修仙", length: "", tags: ["甜宠"] }, "no confirmPending → author values")
    t = await upsertTheme(novelId, { ...base, channel: "女频", genre: "仙侠", length: "中篇", tags: [], confirmPending: ["length"] })
    assert.deepEqual({ channel: t.channel, genre: t.genre, length: t.length }, { channel: "男频", genre: "赛博修仙", length: "中篇" })
    const ap = t.authorPosition as { length: string; pending?: { field: string }[] }
    assert.equal(ap.length, "中篇"); assert.deepEqual(ap.pending?.map(p => p.field), ["genre"])
    t = await upsertTheme(novelId, { ...base, channel: "男频", genre: "赛博修仙", length: "长篇", tags: [], confirmPending: ["length", "genre"] })
    assert.equal(t.length, "中篇", "confirmed length is locked"); assert.equal(t.genre, "赛博修仙")
    assert.equal(Object.hasOwn(t.authorPosition as object, "pending"), false)
  })
})

test("CPF-I04 confirming 不限 resolves the field; invalid confirmed values are rejected in Chinese", async () => {
  const { work } = await create(positionFromDraft(draft("・频道：全频", "・篇幅：随便", "・题材：玄幻")))
  await works.run(work.id, async () => {
    const novelId = (await prisma.novel.findFirstOrThrow()).id
    await assert.rejects(upsertTheme(novelId, { ...base, channel: "全频", genre: "玄幻", length: "", tags: [], confirmPending: ["channel"] }), (e: Error) => /频道/.test(e.message))
    await assert.rejects(upsertTheme(novelId, { ...base, channel: "不限", genre: "玄幻", length: "随便", tags: [], confirmPending: ["length"] }), (e: Error) => /篇幅/.test(e.message))
    await assert.rejects(upsertTheme(novelId, { ...base, channel: "不限", genre: "玄幻", tags: [], confirmPending: ["length"] }), (e: Error) => /length/.test(e.message))
    const t = await upsertTheme(novelId, { ...base, channel: "不限", genre: "玄幻", length: "", tags: [], confirmPending: ["channel", "length"] })
    assert.equal(Object.hasOwn(t.authorPosition as object, "pending"), false)
  })
})

test("CPF-I04b confirming length with the option text from the notice is accepted", async () => {
  const { work } = await create(positionFromDraft(draft("・频道：男频", "・篇幅：随便", "・题材：玄幻")))
  await works.run(work.id, async () => {
    const novelId = (await prisma.novel.findFirstOrThrow()).id
    const t = await upsertTheme(novelId, { ...base, channel: "男频", genre: "玄幻", length: "长篇（30 万字以上）", tags: [], confirmPending: ["length"] })
    assert.equal(t.length, "长篇")
  })
})

test("CPF-I05 resolving a pending channel is not blocked by author tags accepted at creation", async () => {
  const { work } = await create(positionFromDraft(draft("・频道：全频", "・篇幅：长篇", "・题材：玄幻", "・题材子类：东方玄幻", "・风格：甜宠")))
  await works.run(work.id, async () => {
    const novelId = (await prisma.novel.findFirstOrThrow()).id
    const t = await upsertTheme(novelId, { ...base, channel: "男频", genre: "玄幻", length: "长篇", tags: [], confirmPending: ["channel"] })
    assert.equal(t.channel, "男频"); assert.deepEqual(t.tags, ["东方玄幻", "甜宠"])
  })
})

test("CPF-I06 pending tags merge AI tags after author tags within limits", async () => {
  const { work } = await create(positionFromDraft(draft("・频道：男频", "・篇幅：长篇", "・题材：玄幻", `・情节：升级流、${"长".repeat(31)}`)))
  await works.run(work.id, async () => {
    const novelId = (await prisma.novel.findFirstOrThrow()).id
    const t = await upsertTheme(novelId, { ...base, channel: "男频", genre: "玄幻", length: "长篇", tags: ["长线成长", "升级流"], confirmPending: ["tags"] })
    assert.deepEqual(t.tags, ["升级流", "长线成长"]); assert.equal(Object.hasOwn(t.authorPosition as object, "pending"), false)
  })
})

test("CPF-I07 author saves clear pending only for fields whose value changed", async () => {
  const { work } = await create(positionFromDraft(draft("・频道：全频", "・篇幅：随便", "・题材：赛博修仙")))
  await works.run(work.id, async () => {
    const novelId = (await prisma.novel.findFirstOrThrow()).id
    const options = { source: "author" as const, userId: "local-author" }
    let t = await upsertTheme(novelId, { ...base, synopsis: "只改简介", channel: "不限", genre: "赛博修仙", length: "", tags: [] }, options)
    assert.deepEqual((t.authorPosition as { pending?: { field: string }[] }).pending?.map(p => p.field), ["channel", "length", "genre"])
    t = await upsertTheme(novelId, { ...base, channel: "不限", genre: "赛博修仙", length: "长篇", tags: [] }, { ...options, expectedVersion: t.version })
    assert.deepEqual((t.authorPosition as { pending?: { field: string }[] }).pending?.map(p => p.field), ["channel", "genre"])
    assert.equal(t.length, "长篇")
  })
})

test("CPF-I08 non-chat prompt sections show pending facts but no tool instructions", async () => {
  const { work } = await create(positionFromDraft(draft("・频道：男频", "・篇幅：随便", "・题材：玄幻")))
  await works.run(work.id, async () => {
    const novelId = (await prisma.novel.findFirstOrThrow()).id
    const sections = await buildNovelSections(novelId)
    assert.match(sections.theme, /篇幅：待确认/); assert.doesNotMatch(sections.theme, /askUserQuestion|confirmPending/)
  })
})

test("CPF-I09 legacy books: no authorPosition keeps positionError; authorPosition without pending stays locked", async () => {
  const { work } = await create(undefined, "旧书")
  await works.run(work.id, async () => {
    const novelId = (await prisma.novel.findFirstOrThrow()).id
    await assert.rejects(upsertTheme(novelId, { ...base, channel: "女频", genre: "玄幻", length: "", tags: [] }), (e: Error) => /题材/.test(e.message))
    await prisma.theme.update({ where: { novelId }, data: { channel: "男频", genre: "玄幻", length: "长篇", tags: [], authorPosition: { channel: "男频", genre: "玄幻", length: "长篇", tags: [] } } })
    const t = await upsertTheme(novelId, { ...base, channel: "女频", genre: "纯爱", length: "短篇", tags: [], confirmPending: ["length"] })
    assert.deepEqual({ channel: t.channel, genre: t.genre, length: t.length }, { channel: "男频", genre: "玄幻", length: "长篇" })
  })
})

test("CPF-I10 chat system prompt carries the pending notice on both default and task-context paths", async () => {
  const { buildChatSystemPrompt } = await import("../../src/lib/ai/chat")
  const { work } = await create(positionFromDraft(draft("・频道：男频", "・篇幅：随便", "・题材：玄幻")))
  const { getDatabaseContext, runInDatabaseContext } = await import("../../desktop/service/context")
  const { currentPromptCache } = await import("../../src/lib/prompts/cache")
  await works.run(work.id, () => runInDatabaseContext({ ...getDatabaseContext(), globalDatabase: getDatabaseContext().database }, async () => {
    currentPromptCache().set("chat.system", { content: "{{novelContext}}", cachedAt: Date.now() })
    const novelId = (await prisma.novel.findFirstOrThrow()).id
    for (const prompt of [await buildChatSystemPrompt(novelId), await buildChatSystemPrompt(novelId, "standard", "", "【任务上下文】")]) {
      assert.match(prompt, /作者定位待确认/); assert.match(prompt, /无法确认篇幅/)
    }
    await upsertTheme(novelId, { ...base, channel: "男频", genre: "玄幻", length: "中篇", tags: [], confirmPending: ["length"] })
    assert.doesNotMatch(await buildChatSystemPrompt(novelId), /作者定位待确认/)
  }))
})
