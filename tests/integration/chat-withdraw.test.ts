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
import { withdrawChatMessages } from "../../src/lib/services/chat-withdraw"
import { ContentError } from "../../src/lib/content-errors"
import { navigationContextHash } from "../../src/lib/services/story-task"
import { readStoryArtifacts } from "../../src/lib/services/story-artifacts"

// 用例：docs/645-user-message-actions-test-cases.md（WD-S）。
// 仅允许单文件运行：node --import tsx --test tests/integration/chat-withdraw.test.ts

let root: string
let engine: PGlite
let client: PrismaClient

before(async () => {
  root = await mkdtemp(join(tmpdir(), "chat-withdraw-"))
  engine = await PGlite.create({ dataDir: join(root, "pg") })
  await migrateDatabase(engine, await loadMigrations(join(process.cwd(), "prisma/migrations")))
  client = new PrismaClient({ adapter: new LocalPGliteAdapter(engine) })
})
after(async () => {
  await client?.$disconnect()
  await engine?.close()
  if (root) await rm(root, { recursive: true, force: true })
})

function run<T>(fn: () => T): T {
  return runInDatabaseContext({ workspaceId: "chat-withdraw", database: client }, fn)
}

const BASE_TIME = new Date("2026-03-04T05:06:07.000Z")
const at = (offsetMs: number) => new Date(BASE_TIME.getTime() + offsetMs)
const uid = (prefix: string) => prefix + "-" + randomUUID().slice(0, 8)

async function seedOwner(conversationData: Record<string, unknown> = {}) {
  const suffix = randomUUID()
  const user = await prisma.user.create({ data: { email: "wd-" + suffix + "@fixture.invalid", passwordHash: "fixture-hash", name: "撤回夹具作者" } })
  const novel = await prisma.novel.create({ data: { userId: user.id, title: "撤回夹具作品" } })
  const conversation = await prisma.conversation.create({ data: { userId: user.id, novelId: novel.id, title: "撤回夹具会话", ...conversationData } })
  return { user, novel, conversation }
}

async function addMessage(conversationId: string, input: { id?: string; role?: "USER" | "ASSISTANT"; createdAt?: Date; content?: string; turnId?: string; attemptId?: string } = {}) {
  const id = input.id ?? uid("msg")
  await prisma.message.create({
    data: {
      id, conversationId, role: input.role ?? "USER", content: input.content ?? "合成消息", createdAt: input.createdAt ?? BASE_TIME,
      ...(input.turnId ? { turnId: input.turnId } : {}),
      ...(input.attemptId ? { attemptId: input.attemptId } : {}),
    },
  })
  return id
}

async function addTurn(userId: string, conversationId: string, input: { id?: string; userMessageId?: string; clientRequestId?: string; status?: string; createdAt?: Date; interaction?: unknown; latestAttemptId?: string } = {}) {
  const id = input.id ?? uid("turn")
  await prisma.chatTurn.create({
    data: {
      id, userId, conversationId,
      userMessageId: input.userMessageId ?? uid("turn-user-msg"),
      clientRequestId: input.clientRequestId ?? uid("turn-client-req"),
      status: input.status ?? "succeeded",
      createdAt: input.createdAt ?? BASE_TIME,
      ...(input.interaction !== undefined ? { interaction: input.interaction as never } : {}),
      ...(input.latestAttemptId !== undefined ? { latestAttemptId: input.latestAttemptId } : {}),
    },
  })
  return id
}

async function addFullTurn(input: { userId: string; conversationId: string; novelId: string; tag: string; userMessageId: string; createdAt?: Date; status?: string; interaction?: unknown; turnId?: string }) {
  const turnId = input.turnId ?? uid("turn-" + input.tag)
  const attemptId = uid("attempt-" + input.tag)
  const assistantMessageId = uid("assistant-" + input.tag)
  const requestId = uid("request-" + input.tag)
  const clientRequestId = uid("client-" + input.tag)
  const toolId = uid("tool-" + input.tag)
  const effectId = uid("effect-" + input.tag)
  const createdAt = input.createdAt ?? BASE_TIME
  await addMessage(input.conversationId, { id: assistantMessageId, role: "ASSISTANT", createdAt: new Date(createdAt.getTime() + 1000), turnId, attemptId })
  await addTurn(input.userId, input.conversationId, { id: turnId, userMessageId: input.userMessageId, clientRequestId, status: input.status ?? "succeeded", createdAt, interaction: input.interaction, latestAttemptId: attemptId })
  await prisma.chatAttempt.create({ data: { id: attemptId, turnId, attemptNo: 1, assistantMessageId, executionEpoch: 1, status: "succeeded" } })
  await prisma.chatRequest.create({ data: { id: requestId, userId: input.userId, clientRequestId, requestHash: "fixture-request-hash", turnId, entryAttemptId: attemptId } })
  await prisma.chatToolExecution.create({ data: { id: toolId, turnId, attemptId, toolCallId: uid("tool-call-" + input.tag), toolName: "fixtureTool", operationId: uid("operation-" + input.tag), requestHash: "fixture-request-hash", input: { marker: "合成输入" }, status: "succeeded" } })
  await prisma.chatWriteEffect.create({ data: { id: effectId, toolExecutionId: toolId, targetModel: "Novel", targetId: input.novelId, operation: "fixture-write", receipt: { marker: "合成回执" } } })
  await prisma.attemptObservation.create({ data: { attemptId, turnId, modelId: "fixture-model", provider: "fixture", data: { marker: "合成观测" } } })
  return { turnId, attemptId, assistantMessageId, requestId, clientRequestId, toolId, effectId }
}

async function snapshot(conversationId: string) {
  const conversation = await prisma.conversation.findUniqueOrThrow({ where: { id: conversationId } })
  const messages = await prisma.message.findMany({ where: { conversationId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] })
  const turns = await prisma.chatTurn.findMany({ where: { conversationId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] })
  const attempts = await prisma.chatAttempt.findMany({ where: { turn: { conversationId } }, orderBy: { id: "asc" } })
  const requests = await prisma.chatRequest.findMany({ where: { turn: { conversationId } }, orderBy: { id: "asc" } })
  const tools = await prisma.chatToolExecution.findMany({ where: { attempt: { turn: { conversationId } } }, orderBy: { id: "asc" } })
  const effects = await prisma.chatWriteEffect.findMany({ where: { toolExecution: { attempt: { turn: { conversationId } } } }, orderBy: { id: "asc" } })
  const observations = await prisma.attemptObservation.findMany({ where: { attempt: { turn: { conversationId } } }, orderBy: { attemptId: "asc" } })
  return { conversation, messages, turns, attempts, requests, tools, effects, observations }
}

async function expectError(promise: Promise<unknown>, status: number, code?: string, message?: string) {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof ContentError, "应抛出 ContentError")
    assert.equal(error.status, status)
    if (code !== undefined) assert.equal(error.code, code)
    if (message !== undefined) assert.equal(error.message, message)
    return true
  })
}

const baseQuestion = { markerStyle: "letters", questions: [{ question: "合成问题？", options: ["合成选项甲", "合成选项乙"] }] }

type InteractionCtx = { t1: string; t2: string; u0: string; u2: string; user: { id: string }; novel: { id: string }; conversation: { id: string } }

function answeredQuestion(payload: Record<string, unknown>, ctx: { t2: string; u2: string }) {
  return { kind: "question", id: uid("interaction"), revision: 1, state: "answered", payload, responseTurnId: ctx.t2, responseMessageId: ctx.u2, responseHash: "fixture-response-hash" }
}

async function seedInteractionFixture(input: { interaction: (ctx: InteractionCtx) => unknown | Promise<unknown>; conversationData?: Record<string, unknown> }) {
  const { user, novel, conversation } = await seedOwner(input.conversationData ?? {})
  const t1 = uid("turn-kept-t1")
  const t2 = uid("turn-deleted-t2")
  const u0 = uid("u0")
  const u2 = uid("u2")
  await addMessage(conversation.id, { id: u0, role: "USER", createdAt: at(-3000) })
  const kept = await addFullTurn({ userId: user.id, conversationId: conversation.id, novelId: novel.id, tag: "kept", userMessageId: u0, createdAt: at(-2500), turnId: t1, interaction: await input.interaction({ t1, t2, u0, u2, user, novel, conversation }) })
  await addMessage(conversation.id, { id: u2, role: "USER", createdAt: BASE_TIME })
  const deleted = await addFullTurn({ userId: user.id, conversationId: conversation.id, novelId: novel.id, tag: "deleted", userMessageId: u2, createdAt: BASE_TIME, turnId: t2 })
  return { user, novel, conversation, kept, deleted, t1, t2, u0, u2: u2 as string, target: u2 }
}

test("WD-S01 目标消息不存在返回 404 且数据不变", async () => {
  await run(async () => {
    const { user, conversation } = await seedOwner()
    await addMessage(conversation.id, { role: "USER", createdAt: BASE_TIME })
    const before = await snapshot(conversation.id)
    await expectError(withdrawChatMessages(user.id, conversation.id, uid("missing-message")), 404)
    assert.deepEqual(await snapshot(conversation.id), before)
  })
})

test("WD-S02 目标消息不属于该会话返回 404 且数据不变", async () => {
  await run(async () => {
    const { user, conversation } = await seedOwner()
    const otherConversation = await prisma.conversation.create({ data: { userId: user.id, title: "另一合成会话" } })
    const foreign = await addMessage(otherConversation.id, { role: "USER", createdAt: BASE_TIME })
    const before = await snapshot(conversation.id)
    const beforeOther = await snapshot(otherConversation.id)
    await expectError(withdrawChatMessages(user.id, conversation.id, foreign), 404)
    assert.deepEqual(await snapshot(conversation.id), before)
    assert.deepEqual(await snapshot(otherConversation.id), beforeOther)
  })
})

test("WD-S03 目标消息是助手消息返回 404 且数据不变", async () => {
  await run(async () => {
    const { user, conversation } = await seedOwner()
    const assistant = await addMessage(conversation.id, { role: "ASSISTANT", content: "合成助手回复" })
    await addMessage(conversation.id, { role: "USER", createdAt: at(500) })
    const before = await snapshot(conversation.id)
    await expectError(withdrawChatMessages(user.id, conversation.id, assistant), 404)
    assert.deepEqual(await snapshot(conversation.id), before)
  })
})

test("WD-S04 忙：activeAttemptId 非空返回 409 CONVERSATION_BUSY 且数据不变", async () => {
  await run(async () => {
    const { user, conversation } = await seedOwner()
    const target = await addMessage(conversation.id, { role: "USER" })
    await prisma.conversation.update({ where: { id: conversation.id }, data: { activeAttemptId: uid("active-attempt") } })
    const before = await snapshot(conversation.id)
    await expectError(withdrawChatMessages(user.id, conversation.id, target), 409, "CONVERSATION_BUSY", "请先停止当前任务")
    assert.deepEqual(await snapshot(conversation.id), before)
  })
})

test("WD-S05 忙：本会话存在 queued 或 running 的 ChatAttempt 返回 409 且数据不变", async () => {
  for (const status of ["queued", "running"]) {
    await run(async () => {
      const { user, conversation } = await seedOwner()
      const target = await addMessage(conversation.id, { role: "USER" })
      const busyTurn = await addTurn(user.id, conversation.id, { status: "queued", createdAt: at(-5000) })
      await prisma.chatAttempt.create({ data: { turnId: busyTurn, attemptNo: 1, assistantMessageId: uid("busy-assistant"), executionEpoch: 1, status } })
      const before = await snapshot(conversation.id)
      await expectError(withdrawChatMessages(user.id, conversation.id, target), 409, "CONVERSATION_BUSY", "请先停止当前任务")
      assert.deepEqual(await snapshot(conversation.id), before)
    })
  }
})

test("WD-S06 忙：存在 running 的 SubAgentRun 返回 409 且数据不变", async () => {
  await run(async () => {
    const { user, novel, conversation } = await seedOwner()
    const target = await addMessage(conversation.id, { role: "USER" })
    const agent = await prisma.subAgentRun.create({ data: { novelId: novel.id, conversationId: conversation.id, agentKind: "writer", task: "合成子代理任务", status: "running" } })
    const before = await snapshot(conversation.id)
    await expectError(withdrawChatMessages(user.id, conversation.id, target), 409, "CONVERSATION_BUSY", "请先停止当前任务")
    assert.deepEqual(await snapshot(conversation.id), before)
    assert.deepEqual(await prisma.subAgentRun.findUniqueOrThrow({ where: { id: agent.id } }), agent)
  })
})

test("WD-S07 删除集合边界：同毫秒按 id 排序，目标及其后全部删除", async () => {
  await run(async () => {
    const { user, conversation } = await seedOwner()
    const suffix = randomUUID().slice(0, 8)
    const early = "boundary-" + suffix + "-0"
    const sameA = "boundary-" + suffix + "-a"
    const target = "boundary-" + suffix + "-b"
    const sameC = "boundary-" + suffix + "-c"
    const late = "boundary-" + suffix + "-d"
    await addMessage(conversation.id, { id: early, role: "USER", createdAt: at(-1000) })
    await addMessage(conversation.id, { id: sameA, role: "USER", createdAt: BASE_TIME })
    await addMessage(conversation.id, { id: target, role: "USER", createdAt: BASE_TIME })
    await addMessage(conversation.id, { id: sameC, role: "ASSISTANT", createdAt: BASE_TIME })
    await addMessage(conversation.id, { id: late, role: "USER", createdAt: at(1000) })
    const result = await withdrawChatMessages(user.id, conversation.id, target)
    assert.equal(result.removed, 3)
    const remaining = await prisma.message.findMany({ where: { conversationId: conversation.id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true } })
    assert.deepEqual(remaining.map(message => message.id), [early, sameA])
  })
})

test("WD-S08 被删回合的级联子表一并删除", async () => {
  await run(async () => {
    const { user, novel, conversation } = await seedOwner()
    const target = await addMessage(conversation.id, { role: "USER", createdAt: BASE_TIME })
    const full = await addFullTurn({ userId: user.id, conversationId: conversation.id, novelId: novel.id, tag: "cascade", userMessageId: target, createdAt: BASE_TIME })
    const result = await withdrawChatMessages(user.id, conversation.id, target)
    assert.equal(result.removed, 2)
    assert.equal(await prisma.chatTurn.count({ where: { id: full.turnId } }), 0)
    assert.equal(await prisma.chatAttempt.count({ where: { turnId: full.turnId } }), 0)
    assert.equal(await prisma.chatRequest.count({ where: { turnId: full.turnId } }), 0)
    assert.equal(await prisma.chatToolExecution.count({ where: { turnId: full.turnId } }), 0)
    assert.equal(await prisma.chatWriteEffect.count({ where: { toolExecutionId: full.toolId } }), 0)
    assert.equal(await prisma.attemptObservation.count({ where: { turnId: full.turnId } }), 0)
  })
})

test("WD-S09 删除后数据一致性：无孤儿回合、子表无残留、前序回合保持原样", async () => {
  await run(async () => {
    const { user, novel, conversation } = await seedOwner()
    const keptUser = await addMessage(conversation.id, { role: "USER", createdAt: at(-3000) })
    const kept = await addFullTurn({ userId: user.id, conversationId: conversation.id, novelId: novel.id, tag: "consistency-kept", userMessageId: keptUser, createdAt: at(-2500) })
    const target = await addMessage(conversation.id, { role: "USER", createdAt: BASE_TIME })
    const deleted = await addFullTurn({ userId: user.id, conversationId: conversation.id, novelId: novel.id, tag: "consistency-deleted", userMessageId: target, createdAt: BASE_TIME })
    const before = await snapshot(conversation.id)
    const removedIds = [target, deleted.assistantMessageId]
    const deletedTurnIds = [deleted.turnId]
    await withdrawChatMessages(user.id, conversation.id, target)
    assert.equal(await prisma.chatTurn.count({ where: { conversationId: conversation.id, OR: [{ userMessageId: { in: removedIds } }, { attempts: { some: { assistantMessageId: { in: removedIds } } } }] } }), 0)
    assert.equal(await prisma.chatAttempt.count({ where: { OR: [{ assistantMessageId: { in: removedIds } }, { turnId: { in: deletedTurnIds } }] } }), 0)
    assert.equal(await prisma.chatRequest.count({ where: { turnId: { in: deletedTurnIds } } }), 0)
    assert.equal(await prisma.chatToolExecution.count({ where: { turnId: { in: deletedTurnIds } } }), 0)
    assert.equal(await prisma.chatWriteEffect.count({ where: { toolExecution: { turnId: { in: deletedTurnIds } } } }), 0)
    assert.equal(await prisma.attemptObservation.count({ where: { turnId: { in: deletedTurnIds } } }), 0)
    const after = await snapshot(conversation.id)
    assert.deepEqual(after.turns, before.turns.filter(turn => turn.id === kept.turnId))
    assert.deepEqual(after.messages, before.messages.filter(message => message.id === keptUser || message.id === kept.assistantMessageId))
    assert.deepEqual(after.attempts, before.attempts.filter(row => row.id === kept.attemptId))
    assert.deepEqual(after.requests, before.requests.filter(row => row.id === kept.requestId))
    assert.deepEqual(after.tools, before.tools.filter(row => row.id === kept.toolId))
    assert.deepEqual(after.effects, before.effects.filter(row => row.id === kept.effectId))
    assert.deepEqual(after.observations, before.observations.filter(row => row.attemptId === kept.attemptId))
  })
})

test("WD-S10 摘要游标命中被删消息：清空 summary 与 summarizedThroughId，保留 compactionCount", async () => {
  for (const cursorKind of ["target", "assistant"]) {
    await run(async () => {
      const { user, novel, conversation } = await seedOwner()
      const keptUser = await addMessage(conversation.id, { role: "USER", createdAt: at(-3000) })
      await addFullTurn({ userId: user.id, conversationId: conversation.id, novelId: novel.id, tag: "summary-kept", userMessageId: keptUser, createdAt: at(-2500) })
      const target = await addMessage(conversation.id, { role: "USER", createdAt: BASE_TIME })
      const deleted = await addFullTurn({ userId: user.id, conversationId: conversation.id, novelId: novel.id, tag: "summary-deleted", userMessageId: target, createdAt: BASE_TIME })
      const cursor = cursorKind === "target" ? target : deleted.assistantMessageId
      await prisma.conversation.update({ where: { id: conversation.id }, data: { summary: "合成前情摘要", summarizedThroughId: cursor, compactionCount: 3 } })
      await withdrawChatMessages(user.id, conversation.id, target)
      const updated = await prisma.conversation.findUniqueOrThrow({ where: { id: conversation.id } })
      assert.equal(updated.summary, "")
      assert.equal(updated.summarizedThroughId, null)
      assert.equal(updated.compactionCount, 3)
    })
  }
})

test("WD-S11 摘要游标未命中：摘要、游标与 compactionCount 均不变", async () => {
  for (const cursorKind of ["kept", "null"]) {
    await run(async () => {
      const { user, novel, conversation } = await seedOwner()
      const keptUser = await addMessage(conversation.id, { role: "USER", createdAt: at(-3000) })
      await addFullTurn({ userId: user.id, conversationId: conversation.id, novelId: novel.id, tag: "summary-keep", userMessageId: keptUser, createdAt: at(-2500) })
      const target = await addMessage(conversation.id, { role: "USER", createdAt: BASE_TIME })
      await addFullTurn({ userId: user.id, conversationId: conversation.id, novelId: novel.id, tag: "summary-drop", userMessageId: target, createdAt: BASE_TIME })
      await prisma.conversation.update({ where: { id: conversation.id }, data: { summary: "合成前情摘要", summarizedThroughId: cursorKind === "kept" ? keptUser : null, compactionCount: 2 } })
      const before = await prisma.conversation.findUniqueOrThrow({ where: { id: conversation.id } })
      await withdrawChatMessages(user.id, conversation.id, target)
      const after = await prisma.conversation.findUniqueOrThrow({ where: { id: conversation.id } })
      assert.deepEqual(after, before)
    })
  }
})

test("WD-S12 D15①：普通已回答问题仍可消费时恢复 pending、waiting_user 并清空 response 引用", async () => {
  await run(async () => {
    const f = await seedInteractionFixture({ interaction: ctx => answeredQuestion(baseQuestion, ctx) })
    const result = await withdrawChatMessages(f.user.id, f.conversation.id, f.target, "withdraw")
    assert.equal(result.removed, 2)
    const t1 = await prisma.chatTurn.findUniqueOrThrow({ where: { id: f.t1 } })
    assert.equal(t1.status, "waiting_user")
    const interaction = t1.interaction as Record<string, unknown>
    assert.equal(interaction.kind, "question")
    assert.equal(interaction.revision, 1)
    assert.equal(interaction.state, "pending")
    assert.equal(interaction.responseTurnId, undefined)
    assert.equal(interaction.responseMessageId, undefined)
    assert.equal(interaction.responseHash, undefined)
    assert.deepEqual(interaction.payload, baseQuestion)
  })
})

test("WD-S13 D15②：含 storyApproval 或 contentApproval 的问题置 skipped 且 status 与 response 引用不变", async () => {
  const variants: Array<[string, Record<string, unknown>]> = [
    ["storyApproval", { ...baseQuestion, storyApproval: { key: "policy:fixture-chapter", hash: "fixture-approval-hash", version: 1 } }],
    ["contentApproval", { ...baseQuestion, contentApproval: { kind: "finalize", chapterId: "fixture-chapter", expectedVersion: 1, expectedHash: "f".repeat(64), checklistHash: "c".repeat(64) } }],
  ]
  for (const [, payload] of variants) {
    await run(async () => {
      const f = await seedInteractionFixture({ interaction: ctx => answeredQuestion(payload, ctx) })
      await withdrawChatMessages(f.user.id, f.conversation.id, f.target)
      const t1 = await prisma.chatTurn.findUniqueOrThrow({ where: { id: f.t1 } })
      assert.equal(t1.status, "succeeded")
      const interaction = t1.interaction as Record<string, unknown>
      assert.equal(interaction.state, "skipped")
      assert.equal(interaction.responseTurnId, f.t2)
      assert.equal(interaction.responseMessageId, f.u2)
      assert.equal(interaction.responseHash, "fixture-response-hash")
    })
  }
})

test("WD-S14 D15②：planApproval approved 置 skipped 且 status 与 response 引用不变", async () => {
  await run(async () => {
    const f = await seedInteractionFixture({
      interaction: ctx => ({ kind: "planApproval", id: uid("interaction"), revision: 1, state: "approved", payload: { title: "合成计划提案", summary: "合成摘要", steps: [] }, responseTurnId: ctx.t2, responseMessageId: ctx.u2, responseHash: "fixture-response-hash" }),
    })
    await withdrawChatMessages(f.user.id, f.conversation.id, f.target)
    const t1 = await prisma.chatTurn.findUniqueOrThrow({ where: { id: f.t1 } })
    assert.equal(t1.status, "succeeded")
    const interaction = t1.interaction as Record<string, unknown>
    assert.equal(interaction.state, "skipped")
    assert.equal(interaction.responseTurnId, f.t2)
    assert.equal(interaction.responseMessageId, f.u2)
    assert.equal(interaction.responseHash, "fixture-response-hash")
  })
})

test("WD-S15 D15②：storyNavigation 过期置 skipped 且 status 与 response 引用不变", async () => {
  await run(async () => {
    const f = await seedInteractionFixture({
      interaction: async ctx => {
        const realHash = navigationContextHash(await readStoryArtifacts({ userId: ctx.user.id, novelId: ctx.novel.id }))
        const staleHash = realHash === "fixture-stale-navigation-hash" ? "fixture-stale-navigation-hash-2" : "fixture-stale-navigation-hash"
        const navigation = {
          schemaVersion: 2, contextHash: staleHash,
          targets: [{ key: "policy:fixture-chapter", hash: "fixture-approval-hash", version: 1 }],
          choices: [], shortcuts: [], title: "合成导航", score: null, threshold: 80,
        }
        return answeredQuestion({ ...baseQuestion, storyNavigation: navigation }, ctx)
      },
    })
    await withdrawChatMessages(f.user.id, f.conversation.id, f.target)
    const t1 = await prisma.chatTurn.findUniqueOrThrow({ where: { id: f.t1 } })
    assert.equal(t1.status, "succeeded")
    const interaction = t1.interaction as Record<string, unknown>
    assert.equal(interaction.state, "skipped")
    assert.equal(interaction.responseTurnId, f.t2)
    assert.equal(interaction.responseMessageId, f.u2)
    assert.equal(interaction.responseHash, "fixture-response-hash")
  })
})

test("WD-S16 D15③：残留回合无相关引用时全字段不变", async () => {
  await run(async () => {
    const f = await seedInteractionFixture({ interaction: () => null })
    const before = await prisma.chatTurn.findUniqueOrThrow({ where: { id: f.t1 } })
    await withdrawChatMessages(f.user.id, f.conversation.id, f.target)
    const after = await prisma.chatTurn.findUniqueOrThrow({ where: { id: f.t1 } })
    assert.deepEqual(after, before)
  })
  await run(async () => {
    const f = await seedInteractionFixture({
      interaction: ctx => ({ kind: "question", id: uid("interaction"), revision: 1, state: "answered", payload: baseQuestion, responseTurnId: "turn-kept-other-" + randomUUID().slice(0, 8), responseMessageId: ctx.u0, responseHash: "fixture-response-hash" }),
    })
    const before = await prisma.chatTurn.findUniqueOrThrow({ where: { id: f.t1 } })
    await withdrawChatMessages(f.user.id, f.conversation.id, f.target)
    const after = await prisma.chatTurn.findUniqueOrThrow({ where: { id: f.t1 } })
    assert.deepEqual(after, before)
  })
})

test("WD-S17 D16：mode 为 edit 时满足①条件仍置 skipped 且不恢复待答", async () => {
  await run(async () => {
    const f = await seedInteractionFixture({ interaction: ctx => answeredQuestion(baseQuestion, ctx) })
    await withdrawChatMessages(f.user.id, f.conversation.id, f.target, "edit")
    const t1 = await prisma.chatTurn.findUniqueOrThrow({ where: { id: f.t1 } })
    assert.equal(t1.status, "succeeded")
    const interaction = t1.interaction as Record<string, unknown>
    assert.equal(interaction.state, "skipped")
    assert.equal(interaction.responseTurnId, f.t2)
    assert.equal(interaction.responseMessageId, f.u2)
    assert.equal(interaction.responseHash, "fixture-response-hash")
  })
})

test("WD-S18 mode 省略时按 withdraw 处理，与显式 withdraw 结果一致", async () => {
  await run(async () => {
    const omitted = await seedInteractionFixture({ interaction: ctx => answeredQuestion(baseQuestion, ctx) })
    await withdrawChatMessages(omitted.user.id, omitted.conversation.id, omitted.target)
    const t1 = await prisma.chatTurn.findUniqueOrThrow({ where: { id: omitted.t1 } })
    assert.equal(t1.status, "waiting_user")
    const interaction = t1.interaction as Record<string, unknown>
    assert.equal(interaction.state, "pending")
    assert.equal(interaction.responseTurnId, undefined)
    assert.equal(interaction.responseMessageId, undefined)
    assert.equal(interaction.responseHash, undefined)
  })
  await run(async () => {
    const explicit = await seedInteractionFixture({ interaction: ctx => answeredQuestion(baseQuestion, ctx) })
    await withdrawChatMessages(explicit.user.id, explicit.conversation.id, explicit.target, "withdraw")
    const t1 = await prisma.chatTurn.findUniqueOrThrow({ where: { id: explicit.t1 } })
    assert.equal(t1.status, "waiting_user")
    assert.equal((t1.interaction as Record<string, unknown>).state, "pending")
  })
})

test("WD-S19 返回值与剩余最新回合：无剩余为 null，同毫秒按 createdAt asc, id asc 取最后一条", async () => {
  await run(async () => {
    const { user, novel, conversation } = await seedOwner()
    const target = await addMessage(conversation.id, { role: "USER", createdAt: BASE_TIME })
    await addFullTurn({ userId: user.id, conversationId: conversation.id, novelId: novel.id, tag: "only-turn", userMessageId: target, createdAt: BASE_TIME })
    const result = await withdrawChatMessages(user.id, conversation.id, target)
    assert.deepEqual(result, { removed: 2, latestRemainingTurnId: null })
  })
  await run(async () => {
    const { user, novel, conversation } = await seedOwner()
    const suffix = randomUUID().slice(0, 8)
    const uA = await addMessage(conversation.id, { role: "USER", createdAt: at(-6000) })
    const uB = await addMessage(conversation.id, { role: "USER", createdAt: at(-5000) })
    const turnA = "turn-rem-a-" + suffix
    const turnB = "turn-rem-b-" + suffix
    await addFullTurn({ userId: user.id, conversationId: conversation.id, novelId: novel.id, tag: "rem-a", turnId: turnA, userMessageId: uA, createdAt: at(-5000) })
    await addFullTurn({ userId: user.id, conversationId: conversation.id, novelId: novel.id, tag: "rem-b", turnId: turnB, userMessageId: uB, createdAt: at(-5000) })
    const target = await addMessage(conversation.id, { role: "USER", createdAt: BASE_TIME })
    await addFullTurn({ userId: user.id, conversationId: conversation.id, novelId: novel.id, tag: "rem-deleted", userMessageId: target, createdAt: BASE_TIME })
    const result = await withdrawChatMessages(user.id, conversation.id, target)
    assert.equal(result.removed, 2)
    assert.equal(result.latestRemainingTurnId, turnB)
  })
})

test("WD-S20 removed 计数等于被删消息条数", async () => {
  await run(async () => {
    const { user, novel, conversation } = await seedOwner()
    const kept = await addMessage(conversation.id, { role: "USER", createdAt: at(-2000) })
    const target = await addMessage(conversation.id, { role: "USER", createdAt: BASE_TIME })
    await addFullTurn({ userId: user.id, conversationId: conversation.id, novelId: novel.id, tag: "count-deleted", userMessageId: target, createdAt: BASE_TIME })
    await addMessage(conversation.id, { role: "USER", content: "合成后续用户消息", createdAt: at(2000) })
    await addMessage(conversation.id, { role: "ASSISTANT", content: "合成后续助手消息", createdAt: at(3000) })
    const beforeCount = await prisma.message.count({ where: { conversationId: conversation.id } })
    const result = await withdrawChatMessages(user.id, conversation.id, target)
    assert.equal(result.removed, 4)
    const afterCount = await prisma.message.count({ where: { conversationId: conversation.id } })
    assert.equal(beforeCount - afterCount, 4)
    const remaining = await prisma.message.findMany({ where: { conversationId: conversation.id }, select: { id: true } })
    assert.deepEqual(remaining.map(message => message.id), [kept])
  })
})

test("WD-S21 事务中途失败整体回滚（删除 Message 触发器失败注入）", async () => {
  await run(async () => {
    const { user, novel, conversation } = await seedOwner()
    const targetId = uid("rollback-target")
    const deletedTurnId = uid("rollback-turn")
    const interaction = { kind: "question", id: uid("interaction"), revision: 1, state: "answered", payload: baseQuestion, responseTurnId: deletedTurnId, responseMessageId: targetId, responseHash: "fixture-response-hash" }
    const u0 = await addMessage(conversation.id, { role: "USER", createdAt: at(-3000) })
    await addFullTurn({ userId: user.id, conversationId: conversation.id, novelId: novel.id, tag: "rollback-kept", userMessageId: u0, createdAt: at(-2500), interaction })
    const target = await addMessage(conversation.id, { id: targetId, role: "USER", createdAt: BASE_TIME })
    await addFullTurn({ userId: user.id, conversationId: conversation.id, novelId: novel.id, tag: "rollback-deleted", turnId: deletedTurnId, userMessageId: target, createdAt: BASE_TIME })
    await prisma.conversation.update({ where: { id: conversation.id }, data: { summary: "合成前情摘要", summarizedThroughId: target, compactionCount: 4 } })
    const before = await snapshot(conversation.id)
    await prisma.$executeRawUnsafe("CREATE OR REPLACE FUNCTION fixture_fail_message_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture delete failure'; END; $$")
    await prisma.$executeRawUnsafe("CREATE TRIGGER fixture_fail_message_delete BEFORE DELETE ON \"Message\" FOR EACH ROW EXECUTE FUNCTION fixture_fail_message_delete()")
    try {
      await assert.rejects(withdrawChatMessages(user.id, conversation.id, target))
      assert.deepEqual(await snapshot(conversation.id), before)
    } finally {
      await prisma.$executeRawUnsafe("DROP TRIGGER IF EXISTS fixture_fail_message_delete ON \"Message\"")
      await prisma.$executeRawUnsafe("DROP FUNCTION IF EXISTS fixture_fail_message_delete()")
    }
  })
})

test("WD-S22 边界数据保留：正文、设定、UsageRecord、SubAgentRun、SopPlan、SopNodeRun 与观测字段不变", async () => {
  await run(async () => {
    const { user, novel, conversation } = await seedOwner()
    const world = await prisma.world.create({ data: { novelId: novel.id, name: "合成世界" } })
    const setting = await prisma.setting.create({ data: { novelId: novel.id, worldId: world.id, type: "STYLE", name: "合成设定", content: { summary: "合成设定内容" } } })
    const volume = await prisma.volume.create({ data: { novelId: novel.id, index: 1, title: "合成第一卷", summary: "合成卷摘要" } })
    const chapter = await prisma.chapter.create({ data: { volumeId: volume.id, index: 1, title: "合成第一章", outline: "合成章纲", content: "合成正文内容", wordCount: 6, status: "WRITTEN" } })
    const model = await prisma.aIModel.create({ data: { name: "合成模型", provider: "fixture", modelId: "fixture-text", apiKeyEncrypted: "fixture-encrypted", inputCostPer1k: 0.1, outputCostPer1k: 0.2 } })
    const keptUser = await addMessage(conversation.id, { role: "USER", createdAt: at(-3000) })
    await addFullTurn({ userId: user.id, conversationId: conversation.id, novelId: novel.id, tag: "retain-kept", userMessageId: keptUser, createdAt: at(-2500) })
    const target = await addMessage(conversation.id, { role: "USER", createdAt: BASE_TIME })
    const deleted = await addFullTurn({ userId: user.id, conversationId: conversation.id, novelId: novel.id, tag: "retain-deleted", userMessageId: target, createdAt: BASE_TIME })
    const usage = await prisma.usageRecord.create({ data: { userId: user.id, novelId: novel.id, modelId: model.id, action: "chat", promptTokens: 10, completionTokens: 20, cost: 0.5, turnId: deleted.turnId, attemptId: deleted.attemptId } })
    const subAgent = await prisma.subAgentRun.create({ data: { novelId: novel.id, conversationId: conversation.id, agentKind: "writer", task: "合成保留子代理任务", status: "done", attemptId: deleted.attemptId } })
    const nodeRun = await prisma.sopNodeRun.create({ data: { novelId: novel.id, nodeId: "theme", status: "done" } })
    const plan = await prisma.sopPlan.create({ data: { novelId: novel.id, conversationId: conversation.id, title: "合成计划", entryIntent: "合成入口意图", items: [{ id: "item-1", label: "合成步骤", nodeId: "theme", status: "active" }], status: "active" } })
    await prisma.conversation.update({ where: { id: conversation.id }, data: { summary: "合成前情摘要", summarizedThroughId: keptUser, compactionCount: 5, lastInputTokens: 1234, lastMaxStepInputTokens: 2345, lastFirstStepInputTokens: 345, lastPromptEstimate: 456 } })
    const before = {
      novel: await prisma.novel.findUniqueOrThrow({ where: { id: novel.id } }),
      world: await prisma.world.findUniqueOrThrow({ where: { id: world.id } }),
      setting: await prisma.setting.findUniqueOrThrow({ where: { id: setting.id } }),
      volume: await prisma.volume.findUniqueOrThrow({ where: { id: volume.id } }),
      chapter: await prisma.chapter.findUniqueOrThrow({ where: { id: chapter.id } }),
      model: await prisma.aIModel.findUniqueOrThrow({ where: { id: model.id } }),
      usage: await prisma.usageRecord.findUniqueOrThrow({ where: { id: usage.id } }),
      subAgent: await prisma.subAgentRun.findUniqueOrThrow({ where: { id: subAgent.id } }),
      nodeRun: await prisma.sopNodeRun.findUniqueOrThrow({ where: { id: nodeRun.id } }),
      plan: await prisma.sopPlan.findUniqueOrThrow({ where: { id: plan.id } }),
      conversation: await prisma.conversation.findUniqueOrThrow({ where: { id: conversation.id } }),
    }
    const result = await withdrawChatMessages(user.id, conversation.id, target)
    assert.equal(result.removed, 2)
    assert.deepEqual(await prisma.novel.findUniqueOrThrow({ where: { id: novel.id } }), before.novel)
    assert.deepEqual(await prisma.world.findUniqueOrThrow({ where: { id: world.id } }), before.world)
    assert.deepEqual(await prisma.setting.findUniqueOrThrow({ where: { id: setting.id } }), before.setting)
    assert.deepEqual(await prisma.volume.findUniqueOrThrow({ where: { id: volume.id } }), before.volume)
    assert.deepEqual(await prisma.chapter.findUniqueOrThrow({ where: { id: chapter.id } }), before.chapter)
    assert.deepEqual(await prisma.aIModel.findUniqueOrThrow({ where: { id: model.id } }), before.model)
    assert.deepEqual(await prisma.usageRecord.findUniqueOrThrow({ where: { id: usage.id } }), before.usage)
    assert.deepEqual(await prisma.subAgentRun.findUniqueOrThrow({ where: { id: subAgent.id } }), before.subAgent)
    assert.deepEqual(await prisma.sopNodeRun.findUniqueOrThrow({ where: { id: nodeRun.id } }), before.nodeRun)
    assert.deepEqual(await prisma.sopPlan.findUniqueOrThrow({ where: { id: plan.id } }), before.plan)
    assert.equal(before.plan.status, "active")
    assert.deepEqual(await prisma.conversation.findUniqueOrThrow({ where: { id: conversation.id } }), before.conversation)
  })
})

test("WD-S25 D15①：仅 responseTurnId 命中被删回合时仍恢复待答并清空 response 引用", async () => {
  await run(async () => {
    const f = await seedInteractionFixture({
      interaction: ctx => ({ kind: "question", id: uid("interaction"), revision: 1, state: "answered", payload: baseQuestion, responseTurnId: ctx.t2, responseMessageId: ctx.u0, responseHash: "fixture-response-hash" }),
    })
    await withdrawChatMessages(f.user.id, f.conversation.id, f.target)
    const t1 = await prisma.chatTurn.findUniqueOrThrow({ where: { id: f.t1 } })
    assert.equal(t1.status, "waiting_user")
    const interaction = t1.interaction as Record<string, unknown>
    assert.equal(interaction.state, "pending")
    assert.equal(interaction.responseTurnId, undefined)
    assert.equal(interaction.responseMessageId, undefined)
    assert.equal(interaction.responseHash, undefined)
  })
})
