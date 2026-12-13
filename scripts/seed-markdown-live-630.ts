// docs/630 test cases §0 「真实测试根」/「种子数据」: synthetic real-Electron root for WE-01–WE-20.
// Only accepts ~/shakeink-test-roots/markdown-630* (the root, its -bootstrap and -works siblings are rebuilt).
// Order: ① Workspaces builds the root (marker, catalog, inbox) and prisma writes the synthetic work;
// ② model configuration (state.json, model-catalogs.json) is copied from ~/shakeink-test-roots/position-616, and the
// marker keeps position-616's rootId because state.json is bound to it (memory position-616-driver);
// ③ <root>-bootstrap/data-root.json gets the rootId and the new root's device/inode; ④ a fresh Workspaces reads the
// seed back and compares every field. catalog.json is the one Workspaces wrote: it lists the seeded work (an empty
// catalog would hide it). Never prints or copies keys; state.json is only copied byte for byte.
// Usage: node --import tsx scripts/seed-markdown-live-630.ts [root]   (Node 24)
import assert from "node:assert/strict"
import { createHash, randomUUID } from "node:crypto"
import { copyFile, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { basename, dirname, join, resolve } from "node:path"
import { Workspaces } from "../desktop/service/workspaces"
import { directoryIdentity } from "../desktop/core/root-ownership"
import { prisma } from "../src/lib/db"
import { createComment, listThreads, replyToComment } from "../src/lib/services/text-comment"
import { planningSchema } from "../src/lib/planning/domain"
import { pendingQuestionSchema } from "../src/lib/chat-protocol"

const TR = join(homedir(), "shakeink-test-roots")
const SOURCE = join(TR, "position-616")
const USER = "local-author"
const sha = (v: string) => createHash("sha256").update(v).digest("hex")

/** Path guard (as scripts/seed-selection-ai.ts): only ~/shakeink-test-roots/markdown-630*. */
function guarded(arg: string | undefined) {
  const root = resolve(arg ?? join(TR, "markdown-630"))
  if (dirname(root) !== TR || !basename(root).startsWith("markdown-630") || /-(bootstrap|works|fixture)/.test(basename(root))) {
    console.error(`Refusing ${root}: only ${TR}/markdown-630* is accepted`); process.exit(2)
  }
  return root
}

// ---- synthetic content: generic placeholder text only ----
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
const LONG_ROWS = Array.from({ length: 12 }, (_, i) => `| ${i + 1} | 名称${i + 1} | 类别${(i % 3) + 1} | 备注${i + 1} |`)
export const WORLD_TEXT = [
  "# 世界概述",
  "",
  "这是一段测试用的世界观介绍文字，用于检查实时预览的渲染效果。",
  "",
  "## 基本信息",
  "",
  "- 第一条列表内容",
  "- 第二条列表内容",
  "- 第三条列表内容",
  "",
  "> 这是一段测试用的引用文字。",
  "",
  "| 名称 | 类别 | 说明 |",
  "| --- | --- | --- |",
  "| 条目甲 | 类别一 | 第一行说明 |",
  "| 条目乙 | 类别二 | 第二行说明 |",
  "",
  "## 长表",
  "",
  "| 编号 | 名称 | 类别 | 备注 |",
  "| --- | --- | --- | --- |",
  ...LONG_ROWS,
  "",
  "## 流程",
  "",
  "```mermaid",
  "flowchart TD",
  "  A[开始] --> B{条件判断}",
  "  B -->|是| C[步骤一]",
  "  B -->|否| D[步骤二]",
  "```",
  "",
  "公式示例：$a^2 + b^2 = c^2$，用于检查公式渲染。",
  "",
  `![内嵌图片](${PNG})`,
  "",
  "![外链图片](https://example.com/placeholder.png)",
  "",
  "最后一段测试文字，用于评论与输入检查。",
].join("\n")
export const WORLD_QUOTE = "测试用的世界观介绍文字"
export const ORPHAN_QUOTE = "这句文字已经不在正文中"
export const SETTING_TEXT = ["第一段设定文字，用于测试换行符。", "", "第二段设定文字，带有评论线程。", "", "- 设定列表一", "- 设定列表二"].join("\r\n")
export const SETTING_QUOTE = "带有评论线程"
export const CONCEPT = { term: "术语一", explanation: "术语一的解释文字，用于测试概念解释编辑器。" }
// Round 5 (WE-04 sub-step): an editor whose document starts with a table, and an editor holding only a table.
export const CONCEPT_TABLE_START = { term: "术语二", explanation: "| 列甲 | 列乙 |\n| --- | --- |\n| 值一 | 值二 |\n\n表后文字。" }
export const CONCEPT_TABLE_ONLY = { term: "术语三", explanation: "| 甲列 | 乙列 |\n| --- | --- |\n| 一 | 二 |" }
const CONCEPTS = [CONCEPT, CONCEPT_TABLE_START, CONCEPT_TABLE_ONLY]
export const FORESHADOW = { title: "测试伏笔", content: "伏笔内容的测试文字，描述一条线索。\n\n第二段伏笔内容。", note: "伏笔备注的测试文字。" }
export const INTENT = "这是一段视角讲述意图的测试文字。"
// WE-10 needs a directly saved editor with a table (world/setting edits go through the three-stage save).
export const PROSE = "这是试验场样文的第一段测试文字。\n\n| 角色 | 动作 |\n| --- | --- |\n| 角色甲 | 走进房间 |\n| 角色乙 | 看向窗外 |\n\n这是样文的第二段测试文字。"
export const BRIEF = "# 创作简报\n\n这是一段测试用的创作简报，带有 **粗体** 与 `代码` 标记。\n\n- 简报要点一\n- 简报要点二"
export const CHAPTER = { title: "第一章 测试章节", content: "第一段正文测试文字。\n\n第二段正文测试文字，带有 **强调**。\n\n第三段正文测试文字。", old: "第一段正文测试文字（旧版）。\n\n第二段旧版文字。" }
export const CANDIDATE = "第一段候选稿测试文字。\n\n第二段候选稿测试文字。\n\n第三段候选稿测试文字。"

async function main() {
  const root = guarded(process.argv[2]), BOOT = `${root}-bootstrap`, WORKS = `${root}-works`, FIXTURE = `${root}-fixture.json`
  for (const f of ["state.json", "model-catalogs.json", "shakeink-app.json"]) await stat(join(SOURCE, f)).catch(() => { throw Error(`missing ${SOURCE}/${f}`) })
  const sourceMarker = JSON.parse(await readFile(join(SOURCE, "shakeink-app.json"), "utf8")) as { app: string; id: string }
  // Only the default text model's id (not a key): a conversation created in the app records it (chat-turn.ts), and the
  // chat's model choice and the selection AI read it from there.
  const textModelId = (JSON.parse(await readFile(join(SOURCE, "state.json"), "utf8")) as { value?: { settings?: { agent?: { textModelId?: string | null } } } }).value?.settings?.agent?.textModelId ?? null
  for (const p of [root, BOOT, WORKS]) await rm(p, { recursive: true, force: true })
  await rm(FIXTURE, { force: true })
  await mkdir(root, { recursive: true }); await mkdir(BOOT, { recursive: true })
  const workPath = join(WORKS, "测试作品"); await mkdir(workPath, { recursive: true })
  // ① The marker carries position-616's rootId from the start; Workspaces finishes initialization (catalog, inbox).
  await writeFile(join(root, "shakeink-app.json"), JSON.stringify({ schemaVersion: 1, app: sourceMarker.app, id: sourceMarker.id, phase: "initializing", inboxReady: false }), { mode: 0o600 })
  const works = new Workspaces(root, resolve("prisma/migrations"))
  let fixture: Record<string, unknown>
  try {
    await works.initialize()
    await works.run("inbox", async () => { await prisma.conversation.count() })
    const work = await works.create(await directoryIdentity(workPath), { title: "测试作品", requestId: randomUUID() })
    const ids = await works.run(work.id, async () => {
      const novelId = work.novelId
      const world = await prisma.world.create({ data: { novelId, name: "测试世界", description: WORLD_TEXT } })
      const setting = await prisma.setting.create({ data: { novelId, worldId: world.id, type: "POWER_SYSTEM", name: "测试设定", content: { text: SETTING_TEXT } } })
      const concept = await prisma.setting.create({ data: { novelId, worldId: world.id, type: "CONCEPT", name: "测试概念", content: { concepts: CONCEPTS } } })
      const foreshadow = await prisma.foreshadow.create({ data: { novelId, ...FORESHADOW } })
      const planning = planningSchema.parse({
        worlds: [{ id: "world-a", name: "主世界" }], lines: [{ id: "line-a", name: "主叙事线", primary: true }],
        cards: [{ id: "card-a", line: "line-a", title: "测试卡片", tellings: [{ id: "telling-a", narrator: "旁白", intent: INTENT }] }],
      })
      await prisma.planningDocument.upsert({ where: { novelId }, create: { novelId, version: 1, data: JSON.parse(JSON.stringify(planning)) }, update: { data: JSON.parse(JSON.stringify(planning)) } })
      const lab = await prisma.scenarioLab.create({ data: { novelId, title: "测试试验场", prose: PROSE, status: "active" } })
      await prisma.storyWorkflow.upsert({ where: { novelId }, create: { novelId, brief: BRIEF }, update: { brief: BRIEF } })
      // WE-15: a chapter with one older version and one ready candidate.
      const volume = await prisma.volume.create({ data: { novelId, title: "第一卷 测试卷", index: 1, summary: "" } })
      const chapter = await prisma.chapter.create({ data: { volumeId: volume.id, index: 1, title: CHAPTER.title, outline: "测试章纲。", content: CHAPTER.content, status: "WRITTEN", version: 2 } })
      await prisma.contentVersion.create({ data: { targetType: "Chapter", targetId: chapter.id, version: 1, snapshot: { ...JSON.parse(JSON.stringify(chapter)), version: 1, content: CHAPTER.old }, reason: "正文更新" } })
      const candidate = await prisma.contentCandidate.create({ data: { novelId, userId: USER, chapterId: chapter.id, operationId: randomUUID(), baseVersion: 2, baseHash: sha(CHAPTER.content), baseContent: CHAPTER.content, content: CANDIDATE, contentHash: sha(CANDIDATE), source: "writer", status: "ready", checks: [] } })
      // Comments: one thread with a reply on the world intro, one orphan (quote no longer in the text), one on the CRLF setting.
      const start = WORLD_TEXT.indexOf(WORLD_QUOTE)
      const thread = await createComment({ novelId, targetType: "WORLD", targetId: world.id, quote: WORLD_QUOTE, startOffset: start, endOffset: start + WORLD_QUOTE.length, content: "这是一条测试评论。", authorType: "USER", authorId: USER, authorName: "测试作者" })
      await replyToComment({ novelId, parentId: thread.id, content: "这是一条测试回复。", authorType: "USER", authorId: USER, authorName: "测试作者" })
      const orphan = await prisma.textComment.create({ data: { novelId, targetType: "WORLD", targetId: world.id, quote: ORPHAN_QUOTE, prefix: "", suffix: "", startOffset: 5, endOffset: 5 + ORPHAN_QUOTE.length, authorType: "USER", authorId: USER, authorName: "测试作者", content: "这是一条孤儿评论。" } })
      const sStart = SETTING_TEXT.indexOf(SETTING_QUOTE)
      const settingThread = await createComment({ novelId, targetType: "SETTING", targetId: setting.id, quote: SETTING_QUOTE, startOffset: sStart, endOffset: sStart + SETTING_QUOTE.length, content: "这是一条设定评论。", authorType: "USER", authorId: USER, authorName: "测试作者" })
      // WE-13: a conversation waiting on a story navigation question (as scripts/seed-workspace-surfaces.ts).
      const conversation = await prisma.conversation.create({ data: { novelId, userId: USER, title: "测试会话", modelId: textModelId } })
      const turnId = randomUUID(), attemptId = randomUUID(), userMessageId = randomUUID(), assistantMessageId = randomUUID()
      await prisma.message.createMany({ data: [
        { id: userMessageId, conversationId: conversation.id, turnId, role: "USER", content: "请推荐下一步任务。" },
        { id: assistantMessageId, conversationId: conversation.id, turnId, attemptId, role: "ASSISTANT", content: "请选择下一项任务。", parts: [{ type: "text", text: "请选择下一项任务。" }] },
      ] })
      const payload = pendingQuestionSchema.parse({ markerStyle: "letters", questions: [{ question: "这一版如何继续？", options: ["选择任务"] }], storyNavigation: { schemaVersion: 2, accepted: true, title: "测试作品", score: null, threshold: 80, targets: [{ key: `theme:${novelId}`, hash: "seed-precondition", version: 1 }], choices: [], shortcuts: [], entities: [] } })
      await prisma.chatTurn.create({ data: { id: turnId, userId: USER, conversationId: conversation.id, userMessageId, clientRequestId: randomUUID(), status: "waiting_user", latestAttemptId: attemptId, interaction: { kind: "question", id: randomUUID(), revision: 1, payload, state: "pending" } } })
      await prisma.chatAttempt.create({ data: { id: attemptId, turnId, attemptNo: 1, assistantMessageId, executionEpoch: 0, status: "waiting_user", stage: "waiting_user", endedAt: new Date() } })
      return { novelId, worldId: world.id, settingId: setting.id, conceptId: concept.id, foreshadowId: foreshadow.id, labId: lab.id, volumeId: volume.id, chapterId: chapter.id, candidateId: candidate.id, threadId: thread.id, orphanId: orphan.id, settingThreadId: settingThread.id, conversationId: conversation.id }
    })
    fixture = { root, workId: work.id, workPath, title: "测试作品", worldName: "测试世界", settingName: "测试设定", conceptName: "测试概念", foreshadowTitle: FORESHADOW.title, cardTitle: "测试卡片", labTitle: "测试试验场", volumeTitle: "第一卷 测试卷", chapterTitle: CHAPTER.title, conversationTitle: "测试会话", ...ids }
  } finally { await works.close() }

  // ② Model configuration only (never read or printed here).
  for (const f of ["state.json", "model-catalogs.json"]) await copyFile(join(SOURCE, f), join(root, f))
  // ③ Bootstrap pointer with the new root's identity.
  const marker = JSON.parse(await readFile(join(root, "shakeink-app.json"), "utf8")) as { id: string; phase: string; inboxReady: boolean }
  const s = await stat(root, { bigint: true })
  await writeFile(join(BOOT, "data-root.json"), JSON.stringify({ schemaVersion: 1, revision: 1, rootId: marker.id, migrationId: null, root: { path: root, device: String(s.dev), inode: String(s.ino) } }))

  // ④ Read back with a fresh Workspaces instance.
  assert.equal(marker.id, sourceMarker.id, "rootId kept from position-616"); assert.equal(marker.phase, "ready"); assert.equal(marker.inboxReady, true)
  for (const f of ["state.json", "model-catalogs.json"]) assert.equal(sha(await readFile(join(root, f), "utf8")), sha(await readFile(join(SOURCE, f), "utf8")), `${f} copied`)
  const boot = JSON.parse(await readFile(join(BOOT, "data-root.json"), "utf8"))
  assert.deepEqual(boot.root, { path: root, device: String(s.dev), inode: String(s.ino) })
  const again = new Workspaces(root, resolve("prisma/migrations"))
  try {
    await again.initialize()
    const listed = await again.list(); assert.equal(listed.length, 1); assert.equal(listed[0].id, fixture.workId)
    await again.run(String(fixture.workId), async () => {
      const novelId = String(fixture.novelId)
      assert.equal((await prisma.novel.findUniqueOrThrow({ where: { id: novelId } })).title, "测试作品")
      assert.equal((await prisma.world.findUniqueOrThrow({ where: { id: String(fixture.worldId) } })).description, WORLD_TEXT)
      const setting = await prisma.setting.findUniqueOrThrow({ where: { id: String(fixture.settingId) } })
      assert.deepEqual(setting.content, { text: SETTING_TEXT }); assert.ok((setting.content as { text: string }).text.includes("\r\n"), "CRLF kept")
      assert.deepEqual((await prisma.setting.findUniqueOrThrow({ where: { id: String(fixture.conceptId) } })).content, { concepts: CONCEPTS })
      const fs = await prisma.foreshadow.findUniqueOrThrow({ where: { id: String(fixture.foreshadowId) } }); assert.equal(fs.content, FORESHADOW.content); assert.equal(fs.note, FORESHADOW.note)
      const plan = planningSchema.parse((await prisma.planningDocument.findUniqueOrThrow({ where: { novelId } })).data)
      assert.equal(plan.cards[0].tellings[0].intent, INTENT)
      assert.equal((await prisma.scenarioLab.findUniqueOrThrow({ where: { id: String(fixture.labId) } })).prose, PROSE)
      assert.equal((await prisma.storyWorkflow.findUniqueOrThrow({ where: { novelId } })).brief, BRIEF)
      assert.equal((await prisma.chapter.findUniqueOrThrow({ where: { id: String(fixture.chapterId) } })).content, CHAPTER.content)
      assert.equal(await prisma.contentVersion.count({ where: { targetType: "Chapter", targetId: String(fixture.chapterId) } }), 1)
      assert.equal((await prisma.contentCandidate.findUniqueOrThrow({ where: { id: String(fixture.candidateId) } })).content, CANDIDATE)
      const threads = await listThreads("WORLD", String(fixture.worldId))
      const main = threads.find(t => t.id === fixture.threadId)!
      assert.equal(threads.length, 2); assert.equal(main.quote, WORLD_QUOTE); assert.equal(main.replies.length, 1)
      assert.equal(WORLD_TEXT.slice(main.startOffset!, main.endOffset!), WORLD_QUOTE, "thread offsets are source offsets")
      assert.ok(!WORLD_TEXT.includes(ORPHAN_QUOTE), "orphan quote is not in the text")
      const st = await listThreads("SETTING", String(fixture.settingId))
      assert.equal(st.length, 1); assert.equal(SETTING_TEXT.slice(st[0].startOffset!, st[0].endOffset!), SETTING_QUOTE)
      assert.equal((await prisma.chatTurn.findFirstOrThrow({ where: { conversationId: String(fixture.conversationId) } })).status, "waiting_user")
    })
  } finally { await again.close() }
  await writeFile(FIXTURE, JSON.stringify({ ...fixture, sources: { world: WORLD_TEXT, setting: SETTING_TEXT, concept: CONCEPT.explanation, conceptTableStart: CONCEPT_TABLE_START.explanation, conceptTableOnly: CONCEPT_TABLE_ONLY.explanation, foreshadowContent: FORESHADOW.content, foreshadowNote: FORESHADOW.note, intent: INTENT, prose: PROSE, brief: BRIEF, chapter: CHAPTER.content, candidate: CANDIDATE, worldQuote: WORLD_QUOTE, orphanQuote: ORPHAN_QUOTE, settingQuote: SETTING_QUOTE } }, null, 2) + "\n")
  console.log(`Seeded ${root}: 1 synthetic work, world/setting/concept/foreshadow/planning/lab/brief/chapter/candidate/version, 3 comments, 1 waiting conversation; model config copied; read back OK.`)
}
void main().catch(error => { console.error(error); process.exitCode = 1 })
