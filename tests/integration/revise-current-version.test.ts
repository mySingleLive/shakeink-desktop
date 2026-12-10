import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { randomUUID } from "node:crypto"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { PrismaClient } from "../../src/generated/prisma/client"
import { LocalPGliteAdapter } from "../../desktop/service/database/pglite-adapter"
import { runInDatabaseContext } from "../../desktop/service/context"
import { loadMigrations, migrateDatabase } from "../../desktop/service/database/migrations"
import { prisma } from "../../src/lib/db"
import { prepareStoryTask, validateTaskScope } from "../../src/lib/services/story-task"
import { beginChatRequest } from "../../src/lib/services/chat-turn"
import { chatActionNote, hasActionReceipt } from "../../src/lib/services/chat-action"
import { checkStoryMaterialStructure, storyStepContext, updateStoryWorkflow } from "../../src/lib/services/story-workflow"
import { readStoryArtifacts, storyEvidenceHash, storyJson, type StoryScope } from "../../src/lib/services/story-artifacts"
import { navigationEntities } from "../../src/lib/story-navigation"
import { storyTaskFocusKeys } from "../../src/lib/planning-adjustment"
import { runInChatExecution } from "../../src/lib/chat-execution"
import { createItem, updateItem } from "../../src/lib/services/item"
import type { ChatAction } from "../../src/lib/chat-parts"

// docs/629 测试用例 §2（RI）。PGlite 隔离库，无模型、无 Key。
// 运行：node --import tsx --test tests/integration/revise-current-version.test.ts

let root: string, engine: PGlite, client: PrismaClient
before(async () => {
  root = await mkdtemp(join(tmpdir(), "revise-629-"))
  engine = await PGlite.create({ dataDir: join(root, "pg") })
  await migrateDatabase(engine, await loadMigrations(join(process.cwd(), "prisma/migrations")))
  client = new PrismaClient({ adapter: new LocalPGliteAdapter(engine) })
})
after(async () => {
  await client?.$disconnect(); await engine?.close()
  if (root) await rm(root, { recursive: true, force: true })
})
const run = <T>(fn: () => T): T => runInDatabaseContext({ workspaceId: "revise-629", database: client }, fn)

/** 两个已过结构检查的物品作为同一版的两个产物，面板挂在等待回答的回合上。 */
async function seed() {
  return run(async () => {
    const suffix = randomUUID()
    const user = await prisma.user.create({ data: { email: `author-${suffix}@fixture.invalid`, passwordHash: "fixture-hash", name: "夹具作者" } })
    const novel = await prisma.novel.create({ data: { userId: user.id, title: "修改意见夹具作品" } })
    const scope: StoryScope = { userId: user.id, novelId: novel.id }
    await updateStoryWorkflow(scope, { expectedVersion: 0, brief: "夹具创作简报：主角带着旧罗盘寻找青钢剑的来历。" })
    const itemA = await createItem(novel.id, { name: "青钢剑", description: "一柄有来历的剑，剑身刻有古纹。", attributes: [] })
    const itemB = await createItem(novel.id, { name: "旧罗盘", description: "指针始终指向秘境方向的罗盘。", attributes: [] })
    const A = `item:${itemA.id}`, B = `item:${itemB.id}`
    await checkStoryMaterialStructure(scope, A); await checkStoryMaterialStructure(scope, B)
    const prepared = await prepareStoryTask(scope, [A, B], false)
    assert.ok(prepared.question, "种子面板必须存在问答")
    const conversation = await prisma.conversation.create({ data: { userId: user.id, novelId: novel.id, title: "面板会话", activeAttemptId: null } })
    const interactionId = randomUUID()
    const turn = await prisma.chatTurn.create({ data: { userId: user.id, conversationId: conversation.id, userMessageId: randomUUID(), clientRequestId: `seed-${suffix}`, status: "waiting_user",
      interaction: storyJson({ id: interactionId, kind: "question", revision: 1, state: "pending", payload: prepared.question }) } })
    return { scope, user, itemA, itemB, A, B, conversation, turn, interactionId, question: prepared.question }
  })
}
type Seed = Awaited<ReturnType<typeof seed>>
const answer = (s: Seed, targetKeys: string[], requirements: string, task: "revise" | "arc" | "custom" = "revise") => beginChatRequest(s.scope.userId, {
  clientRequestId: `answer-${randomUUID()}`, conversationId: s.conversation.id,
  interaction: { turnId: s.turn.id, id: s.interactionId, revision: 1, action: "answer" },
  storySelection: { kind: "catalog", taskId: task, scope: { targetKeys, sourceKeys: [] }, requirements },
  message: `按意见修改\n${requirements}`,
})
const code = (error: unknown) => (error as { code?: string }).code

test("RI-01: 多对象 revise 经真实提交成功，不写认可", async () => {
  const s = await seed()
  await run(async () => {
    const binding = await answer(s, [s.A, s.B], "把古纹改成星图，@[物品/旧罗盘](x) 保持不变")
    const action = binding.turn.action as ChatAction & { scope?: { targetKeys: string[] }; requirements?: string; targetKey?: string }
    assert.equal(action.kind, "storyTask")
    assert.equal((action as { task?: string }).task, "revise")
    assert.deepEqual(action.scope?.targetKeys, [s.A, s.B])
    assert.equal(action.targetKey, s.A)
    assert.equal((action as { sourceKey?: string }).sourceKey, s.A)
    assert.equal(action.requirements, "把古纹改成星图，@[物品/旧罗盘](x) 保持不变")
    const workflow = await prisma.storyWorkflow.findUniqueOrThrow({ where: { novelId: s.scope.novelId } })
    assert.deepEqual(Object.keys(workflow.approvals as Record<string, unknown>).filter(k => k === s.A || k === s.B), [])
  })
})

test("RI-02/RI-03: 范围校验", async () => {
  const s = await seed()
  await run(async () => {
    const graph = await readStoryArtifacts(s.scope)
    const entities = navigationEntities(graph.artifacts, graph.edges)
    const bad = (task: string, targetKeys: string[]) => assert.throws(() => validateTaskScope(task, { targetKeys, sourceKeys: [] }, entities), (e: unknown) => code(e) === "STORY_SCOPE_INVALID", `${task} ${targetKeys.length}`)
    validateTaskScope("revise", { targetKeys: [s.A], sourceKeys: [] }, entities)
    validateTaskScope("revise", { targetKeys: [s.A, s.B], sourceKeys: [] }, entities)
    bad("revise", [])
    bad("revise", [s.A, s.A])
    bad("revise", Array.from({ length: 21 }, (_, i) => i % 2 ? s.A : s.B))
    bad("revise", [s.A, "item:missing"])
    bad("arc", [s.A, s.B])
    bad("custom", [s.A, s.B])
  })
})

test("RI-04: 只有模板行的修改意见被拒绝", async () => {
  const s = await seed()
  await run(async () => {
    await assert.rejects(answer(s, [s.A], "希望改进：\n需要保留：\n其他要求："), (e: unknown) => code(e) === "STORY_REQUIREMENTS_REQUIRED")
  })
})

test("RI-05: 面板生成后内容变化，提交按既有自愈刷新后仍受理为 revise", async () => {
  const s = await seed()
  await run(async () => {
    await updateItem(s.itemA.id, { name: s.itemA.name, description: "另一段描述：剑身古纹其实是一幅地图。", attributes: [] })
    const binding = await answer(s, [s.A, s.B], "改得更神秘")
    assert.equal((binding.turn.action as { task?: string }).task, "revise")
  })
})

const receipt = (key: string) => ({ toolName: "updateItem", input: {}, output: { ok: true, storyFocus: { key, kind: "item" }, storyWorkflow: { changedKeys: [key] } } })
const reviseAction = (keys: string[], task: "revise" | "improve" = "revise") => ({ kind: "storyTask", task, scope: { targetKeys: keys, sourceKeys: [] }, requirements: "改", targetKey: keys[0], sourceKey: keys[0] }) as unknown as ChatAction

test("RI-06/RI-07/RI-08: 回执口径", () => {
  assert.equal(hasActionReceipt(reviseAction(["item:a", "item:b"]), [receipt("item:a")], false), true)
  assert.equal(hasActionReceipt(reviseAction(["item:a", "item:b"]), [], false), false)
  assert.equal(hasActionReceipt(reviseAction(["item:a", "item:b"]), [receipt("item:c")], false), false)
  assert.equal(hasActionReceipt(reviseAction(["item:a", "item:b"], "improve"), [receipt("item:a")], false), false)
  assert.equal(hasActionReceipt(reviseAction(["item:a", "item:b"], "improve"), [receipt("item:a"), receipt("item:b")], false), true)
})

/** 以真实回合、尝试与工具回执模拟「AI 只改了 A」后收尾。 */
async function finishTurn(s: Seed, action: ChatAction, changed: string[], keys?: string[], output?: object) {
  const turn = await prisma.chatTurn.create({ data: { userId: s.user.id, conversationId: s.conversation.id, userMessageId: randomUUID(), clientRequestId: `turn-${randomUUID()}`, status: "running", action: storyJson(action) } })
  const attempt = await prisma.chatAttempt.create({ data: { turnId: turn.id, attemptNo: 1, assistantMessageId: randomUUID(), executionEpoch: 1, status: "running" } })
  // 执行权：会话指向本次尝试且租约有效，否则写入检查点会被 assertChatExecution 拒绝。
  await prisma.conversation.update({ where: { id: s.conversation.id }, data: { activeAttemptId: attempt.id, executionEpoch: 1, leaseExpiresAt: new Date(Date.now() + 60_000) } })
  for (const key of changed) await prisma.chatToolExecution.create({ data: { turnId: turn.id, attemptId: attempt.id, toolCallId: randomUUID(), toolName: "updateItem", operationId: randomUUID(), requestHash: randomUUID(), input: {}, output: output ?? receipt(key).output, status: "succeeded" } })
  return runInChatExecution({ userId: s.user.id, conversationId: s.conversation.id, turnId: turn.id, attemptId: attempt.id, epoch: 1 }, () => prepareStoryTask(s.scope, keys ?? changed, true))
}
/** 回执与模型传入的 keys 分开指定。 */
const finishTurnKeys = (s: Seed, action: ChatAction, changed: string[], keys: string[], output?: object) => finishTurn(s, action, changed, keys, output)

test("RI-09: revise 只改一项时面板仍列出整个范围，未改项不重检", async () => {
  const s = await seed()
  await run(async () => {
    await updateItem(s.itemA.id, { name: s.itemA.name, description: "古纹改成了星图，夜里会发光。", attributes: [] })
    const before = (await prisma.storyWorkflow.findUniqueOrThrow({ where: { novelId: s.scope.novelId } })).checkpoints as Record<string, unknown>
    const prepared = await finishTurn(s, reviseAction([s.A, s.B]), [s.A])
    assert.deepEqual(prepared.targets.map(t => t.key), [s.A, s.B])
    const afterCheckpoints = (await prisma.storyWorkflow.findUniqueOrThrow({ where: { novelId: s.scope.novelId } })).checkpoints as Record<string, unknown>
    assert.deepEqual(afterCheckpoints[s.B], before[s.B])
    assert.notDeepEqual(afterCheckpoints[s.A], before[s.A])
  })
})

test("RI-09b: 范围外对象：只改它不算完成；连同范围内对象一起改时排在范围之后", async () => {
  const s = await seed()
  await run(async () => {
    const itemC = await createItem(s.scope.novelId, { name: "铜铃", description: "摇响时能唤醒沉睡的器灵。", attributes: [] })
    const C = `item:${itemC.id}`
    await assert.rejects(finishTurn(s, reviseAction([s.A, s.B]), [C]), (e: unknown) => code(e) === "STORY_TASK_INCOMPLETE")
    await updateItem(s.itemA.id, { name: s.itemA.name, description: "古纹改成了星图。", attributes: [] })
    const prepared = await finishTurn(s, reviseAction([s.A, s.B]), [C, s.A])
    assert.deepEqual(prepared.targets.map(t => t.key), [s.A, s.B, C])
  })
})

test("RI-09c: 回执没有 changedKeys（如规划提案）时用模型传入的 keys，与范围合并", async () => {
  const s = await seed()
  await run(async () => {
    const prepared = await finishTurnKeys(s, reviseAction([s.A, s.B]), [s.A], [s.B], { ok: true, storyFocus: { key: s.A, kind: "item" } })
    assert.deepEqual(prepared.targets.map(t => t.key), [s.A, s.B])
  })
})

test("RI-09d: 未改对象的检查点过期时一并重检，整版仍可认可", async () => {
  const s = await seed()
  await run(async () => {
    await updateItem(s.itemA.id, { name: s.itemA.name, description: "古纹改成了星图。", attributes: [] })
    await updateItem(s.itemB.id, { name: s.itemB.name, description: "罗盘指针换成了一枚骨针。", attributes: [] })
    const prepared = await finishTurn(s, reviseAction([s.A, s.B]), [s.A])
    assert.deepEqual(prepared.targets.map(t => t.key), [s.A, s.B])
    const wf = (await prisma.storyWorkflow.findUniqueOrThrow({ where: { novelId: s.scope.novelId } })).checkpoints as Record<string, { hash: string; passed: boolean }>
    const graph = await readStoryArtifacts(s.scope)
    for (const key of [s.A, s.B]) assert.equal(wf[key]?.hash, storyEvidenceHash(key, graph), key)
    assert.ok(prepared.question?.storyNavigation.shortcuts.some(c => c.id === "accept-only"), "整版可认可")
  })
})

test("RI-09e: revise 回合里的显式单产物认可不扩大为整批", async () => {
  const s = await seed()
  await run(async () => {
    const turn = await prisma.chatTurn.create({ data: { userId: s.user.id, conversationId: s.conversation.id, userMessageId: randomUUID(), clientRequestId: `turn-${randomUUID()}`, status: "running", action: storyJson(reviseAction([s.A, s.B])) } })
    const attempt = await prisma.chatAttempt.create({ data: { turnId: turn.id, attemptNo: 1, assistantMessageId: randomUUID(), executionEpoch: 1, status: "running" } })
    await prisma.conversation.update({ where: { id: s.conversation.id }, data: { activeAttemptId: attempt.id, executionEpoch: 1, leaseExpiresAt: new Date(Date.now() + 60_000) } })
    await prisma.chatToolExecution.create({ data: { turnId: turn.id, attemptId: attempt.id, toolCallId: randomUUID(), toolName: "updateItem", operationId: randomUUID(), requestHash: randomUUID(), input: {}, output: receipt(s.A).output, status: "succeeded" } })
    const prepared = await runInChatExecution({ userId: s.user.id, conversationId: s.conversation.id, turnId: turn.id, attemptId: attempt.id, epoch: 1 }, () => prepareStoryTask(s.scope, [s.A], true, [], false))
    assert.deepEqual(prepared.targets.map(t => t.key), [s.A])
  })
})

test("RI-10: 非 revise 回合收尾仍只列实际产物", async () => {
  const s = await seed()
  await run(async () => {
    await updateItem(s.itemA.id, { name: s.itemA.name, description: "物品回合改后的描述，剑柄缠着红绳。", attributes: [] })
    const action = { kind: "storyTask", task: "item", scope: { targetKeys: [], sourceKeys: [] }, sourceKey: s.A } as unknown as ChatAction
    const prepared = await finishTurn(s, action, [s.A])
    assert.deepEqual(prepared.targets.map(t => t.key), [s.A])
  })
})

const contextJson = (text: string) => JSON.parse(text.split("\n")[2]) as { target?: { key: string }; targets?: { artifact: { key: string }; review?: unknown }[] }

test("RI-11/RI-12: 多对象上下文", async () => {
  const s = await seed()
  await run(async () => {
    const many = contextJson(await storyStepContext(s.scope, reviseAction([s.A, s.B])))
    assert.equal(many.target?.key, s.A)
    assert.deepEqual(many.targets?.map(t => t.artifact.key), [s.A, s.B])
    assert.ok(many.targets?.every(t => t.review))
    const improve = contextJson(await storyStepContext(s.scope, reviseAction([s.A, s.B], "improve")))
    assert.deepEqual(improve.targets?.map(t => t.artifact.key), [s.A, s.B])
    const one = contextJson(await storyStepContext(s.scope, reviseAction([s.A])))
    assert.equal(one.target?.key, s.A)
    assert.equal(one.targets, undefined)
  })
})

test("RI-13: 执行提示词说明范围与引用", () => {
  const note = chatActionNote(reviseAction(["item:a", "item:b"]))
  assert.match(note, /只修改requirements实际涉及的对象/)
  assert.match(note, /@\[类型\/名称\]\(标识\)/)
})

test("RI-14: planning-adjustment focusKeys", () => {
  assert.deepEqual(storyTaskFocusKeys({ kind: "storyTask", task: "revise", targetKey: "a", scope: { targetKeys: ["a", "b"], sourceKeys: [] } }), ["a", "b"])
  assert.deepEqual(storyTaskFocusKeys({ kind: "storyTask", task: "improve", targetKey: "a", scope: { targetKeys: ["a", "b"], sourceKeys: [] } }), ["a"])
  assert.deepEqual(storyTaskFocusKeys({ kind: "storyTask", targetKey: "a" }), ["a"])
  assert.equal(storyTaskFocusKeys({ kind: "other" }), undefined)
})
