import assert from "node:assert/strict"
import { test } from "node:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { randomUUID } from "node:crypto"
import { Workspaces } from "../../desktop/service/workspaces"
import { ModelRepository, type ModelDraft } from "../../desktop/main/model-repository"
import { ModelService } from "../../desktop/main/model-service"
import { ModelGateway } from "../../desktop/core/model-authorization"
import { configureModelTransport, localModelFetch } from "../../desktop/service/models"
import { prisma } from "../../src/lib/db"
import { beginChatRequest, scopeFor } from "../../src/lib/services/chat-turn"
import { registerAttemptAbort } from "../../src/lib/local-chat-cancellation"
import { createAgentTools } from "../../src/lib/ai/tools"
import { bindChatTools } from "../../src/lib/services/chat-tool-execution"
import { getModelByIdForUser } from "../../src/lib/ai/provider"
import { writingDrawGate, WRITING_INTERACTION_TOOLS, WRITING_DRAW_ALLOWED_WRITE_TOOLS } from "../../src/lib/services/writing-draw-gate"
import { WRITE_TOOL_NAMES } from "../../src/lib/ai/tool-names"
import { seedDrawReadyChapter } from "../helpers/chapter-draw-fixture"
import type { ChatAction } from "../../src/lib/chat-parts"
import type { Prisma } from "../../src/generated/prisma/client"

const USER = "local-author"
const READ_TOOLS = ["getOutline", "getChapterContent", "checkChapterNarrative", "getChapterCandidates", "getNovelPlanning", "loadCreationTools"]
const TOOL_NAMES = [...new Set([...WRITE_TOOL_NAMES, ...WRITING_INTERACTION_TOOLS, ...READ_TOOLS])]
const writingAction = (chapterId: string): ChatAction => ({ kind: "storyTask", task: "writing", targetKey: `chapter-outline:${chapterId}`, wordCount: 800 })

/** 夹具供应商：只替代供应商 HTTP 响应；模型服务、网关、SDK、数据库与工具链路全部真实。 */
function createFixtureProvider() {
  return {
    async fetch(url: string | URL | Request, init?: RequestInit) {
      const model = (JSON.parse(String(init?.body ?? "{}")) as { model?: string }).model ?? "fixture"
      const chunks = [
        { id: "fixture", created: 1, model, choices: [{ index: 0, delta: { role: "assistant", content: "矿洞深处，灯火摇晃，石壁后传来敲击声。" }, finish_reason: null }] },
        { id: "fixture", created: 1, model, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 } },
      ]
      return new Response(chunks.map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join("") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } })
    },
  }
}

test("WD-I01..I12: 写作子任务闸门（抽卡前 / 选稿 / 缺认可 / 重试 / 执行层兜底）", async t => {
  const root = await mkdtemp(join(tmpdir(), "writing-draw-gate-"))
  const works = new Workspaces(join(root, "app"), join(process.cwd(), "prisma/migrations"))
  const protection = { isEncryptionAvailable: () => true, encryptString: (value: string) => Buffer.from(value), decryptString: (value: Buffer) => value.toString() }
  const provider = createFixtureProvider()
  let repo!: ModelRepository
  const gateway = new ModelGateway({ keyFor: (id, revision) => repo.keyFor(id, revision), fetch: (url, init) => provider.fetch(url, init) })
  repo = new ModelRepository(join(root, "state.json"), protection, gateway)
  const service = new ModelService(repo, gateway)
  configureModelTransport(async (method, value) => {
    if (method === "model.defaults") return service.defaults() as never
    if (method === "model.resolve") return service.resolve(value) as never
    if (method === "model.start") return service.start(value) as never
    if (method === "model.read") return service.read(value) as never
    if (method === "model.cancel") return service.cancel(value) as never
    if (method === "model.assert") return service.assertAuthorization(value) as never
    throw new Error("Unexpected main call: " + method)
  })

  const originalFetch = globalThis.fetch
  try {
    globalThis.fetch = localModelFetch
    await works.initialize()
    const draft: ModelDraft = { name: "本地模型", provider: "custom", protocol: "openai", modelId: "fixture-local", endpoint: "https://fixture.invalid/v1", kind: "TEXT", contextWindow: 0, enabled: true, thinkingLevels: [], defaultThinking: "default", apiKey: "" }
    let state = await repo.saveModel(0, draft)
    const modelId = state.models[0]!.id
    state.settings.agent.textModelId = modelId
    state.settings.agent.reviewModelId = modelId
    state = await repo.updateSettings(state.revision, state.settings)

    await works.runWithGlobal("inbox", async () => {
      const begin = async (novelId: string, chapterId: string, action: ChatAction | null = writingAction(chapterId)) => {
        const binding = await beginChatRequest(USER, { clientRequestId: randomUUID(), novelId, message: "正文抽卡", modelId, ...(action ? { action } : {}) })
        const execution = { ...scopeFor(binding.conversation, binding.turn, binding.attempt), progress: () => {} }
        const resolved = await getModelByIdForUser(USER, modelId, { conversationId: binding.conversation.id })
        execution.resolvedModel = { model: resolved.model, modelRecord: resolved.modelRecord, providerOptions: resolved.providerOptions }
        return { binding, execution, action: binding.turn.action as ChatAction | null }
      }
      const gateOf = (novelId: string, chapterId: string, turn: { binding: { turn: { id: string }; attempt: { id: string } }; action: ChatAction | null }) =>
        writingDrawGate({ userId: USER, novelId, action: turn.action, turnId: turn.binding.turn.id, attemptId: turn.binding.attempt.id, toolNames: TOOL_NAMES })
      const runTool = async (execution: Parameters<typeof bindChatTools>[1] extends () => infer S ? S : never, novelId: string, conversationId: string, name: string, input: unknown) => {
        const tools = bindChatTools(createAgentTools({ userId: USER, novelId, conversationId }), () => execution)
        const tool = tools[name] as unknown as { execute: (input: unknown, options: { toolCallId: string }) => Promise<Record<string, unknown>> }
        return tool.execute(input, { toolCallId: randomUUID() })
      }

      await t.test("WD-I01: 可抽卡（已评审）且未开抽 → 抽卡前闸门，只放行读工具与 approveOutline/drawChapterCandidates", async () => {
        const ready = await seedDrawReadyChapter({ title: "WD-I01" })
        const turn = await begin(ready.novelId, ready.chapterId)
        const gate = await gateOf(ready.novelId, ready.chapterId, turn)
        assert.equal(gate?.phase, "pre-draw")
        if (gate?.phase !== "pre-draw") return
        assert.equal(gate.next.tool, "drawChapterCandidates")
        assert.deepEqual(gate.next.args, { chapterId: ready.chapterId, expectedVersion: ready.expectedVersion })
        assert.ok(gate.note.includes(ready.chapterId) && gate.note.includes(String(ready.expectedVersion)))
        for (const name of WRITING_INTERACTION_TOOLS) assert.ok(gate.blocked.includes(name), `交互工具必须被拦：${name}`)
        for (const name of WRITE_TOOL_NAMES) {
          const allowed = (WRITING_DRAW_ALLOWED_WRITE_TOOLS as readonly string[]).includes(name)
          assert.equal(gate.blocked.includes(name), !allowed, `写工具拦截不符：${name}`)
        }
        for (const name of READ_TOOLS) assert.equal(gate.blocked.includes(name), false, `读工具不应被拦：${name}`)
      })

      await t.test("WD-I02: 章仍为「大纲」状态 → 闸门仍生效，本步唯一动作是 approveOutline 并给出精确参数", async () => {
        const ready = await seedDrawReadyChapter({ title: "WD-I02", status: "OUTLINE" })
        const turn = await begin(ready.novelId, ready.chapterId)
        const gate = await gateOf(ready.novelId, ready.chapterId, turn)
        assert.equal(gate?.phase, "pre-draw")
        if (gate?.phase !== "pre-draw") return
        assert.equal(gate.next.tool, "approveOutline")
        assert.deepEqual(gate.next.args, { targetType: "CHAPTER_OUTLINE", targetId: ready.chapterId })
        assert.equal(gate.blocked.includes("approveOutline"), false)
        assert.ok(gate.note.includes("approveOutline"))
      })

      await t.test("WD-I04: 叙事卡未就绪 → 闸门不生效（仍可补卡、提案、提问）", async () => {
        const ready = await seedDrawReadyChapter({ title: "WD-I04", withCards: false })
        const turn = await begin(ready.novelId, ready.chapterId)
        assert.equal(await gateOf(ready.novelId, ready.chapterId, turn), null)
      })

      await t.test("WD-I05: 非写作动作 / 无动作 → 闸门不生效", async () => {
        const ready = await seedDrawReadyChapter({ title: "WD-I05" })
        const improve = await begin(ready.novelId, ready.chapterId, { kind: "storyTask", task: "improve", targetKey: `chapter-outline:${ready.chapterId}` })
        assert.equal(await gateOf(ready.novelId, ready.chapterId, improve), null)
        const plain = await begin(ready.novelId, ready.chapterId, null)
        assert.equal(await gateOf(ready.novelId, ready.chapterId, plain), null)
      })

      await t.test("WD-I06: 已真正开抽但未产出候选 → 闸门放行（让模型如实汇报）", async () => {
        const ready = await seedDrawReadyChapter({ title: "WD-I06" })
        const turn = await begin(ready.novelId, ready.chapterId)
        await prisma.subAgentRun.create({ data: { novelId: ready.novelId, attemptId: turn.binding.attempt.id, agentKind: "writer", task: "第 2 章正文抽卡", status: "running" } })
        assert.equal(await gateOf(ready.novelId, ready.chapterId, turn), null)
      })

      await t.test("WD-I09: 章纲缺作者正式认可 → 不拦截，但明确要求先 requestStoryApproval", async () => {
        const ready = await seedDrawReadyChapter({ title: "WD-I09" })
        const row = await prisma.storyWorkflow.findUniqueOrThrow({ where: { novelId: ready.novelId } })
        const approvals = { ...(row.approvals as Record<string, unknown>) }
        delete approvals[`chapter-outline:${ready.chapterId}`]
        await prisma.storyWorkflow.update({ where: { novelId: ready.novelId }, data: { approvals: approvals as Prisma.InputJsonValue } })
        const turn = await begin(ready.novelId, ready.chapterId)
        const gate = await gateOf(ready.novelId, ready.chapterId, turn)
        assert.equal(gate?.phase, "approval")
        if (gate?.phase !== "approval") return
        assert.deepEqual(gate.blocked, [])
        assert.ok(gate.note.includes("requestStoryApproval"))
      })

      await t.test("WD-I07/I11/I12: 执行层兜底、approveOutline 后参数刷新、抽卡后进入选稿阶段", async () => {
        const ready = await seedDrawReadyChapter({ title: "WD-I07", status: "OUTLINE" })
        const turn = await begin(ready.novelId, ready.chapterId)
        const unregister = registerAttemptAbort(turn.execution.attemptId, new AbortController())
        try {
          // 抽卡前：被拦工具返回带错误码的工具结果，且不产生工具审计行
          const blocked = await runTool(turn.execution, ready.novelId, turn.binding.conversation.id, "askUserQuestion", { questions: [{ question: "接下来怎么走？", options: ["甲", "乙"] }] })
          assert.equal(blocked.ok, false)
          assert.equal(blocked.code, "WRITING_DRAW_REQUIRED")
          assert.equal(await prisma.chatToolExecution.count({ where: { turnId: turn.binding.turn.id, toolName: "askUserQuestion" } }), 0)

          // 大纲状态：闸门本步唯一动作是 approveOutline；执行后 note 的 version 刷新
          const approved = await runTool(turn.execution, ready.novelId, turn.binding.conversation.id, "approveOutline", { targetType: "CHAPTER_OUTLINE", targetId: ready.chapterId })
          assert.equal(approved.ok, true)
          const refreshed = await gateOf(ready.novelId, ready.chapterId, turn)
          assert.equal(refreshed?.phase, "pre-draw")
          if (refreshed?.phase === "pre-draw") {
            assert.equal(refreshed.next.tool, "drawChapterCandidates")
            assert.equal(refreshed.next.args.expectedVersion, approved.version)
          }

          // 抽卡：真实执行并产出候选
          const drawn = await runTool(turn.execution, ready.novelId, turn.binding.conversation.id, "drawChapterCandidates", { chapterId: ready.chapterId, expectedVersion: approved.version })
          assert.equal(drawn.ok, true, String(drawn.message))
          assert.equal((drawn.draw as { candidates: unknown[] }).candidates.length, 3)

          // 抽卡后：进入选稿阶段，只放行读工具与 askUserQuestion；completeStoryTask 被拦
          const selecting = await gateOf(ready.novelId, ready.chapterId, turn)
          assert.equal(selecting?.phase, "select")
          if (selecting?.phase === "select") {
            assert.equal(selecting.blocked.includes("askUserQuestion"), false)
            assert.equal(selecting.blocked.includes("completeStoryTask"), true)
            assert.equal(selecting.blocked.includes("drawChapterCandidates"), true)
            for (const name of READ_TOOLS) assert.equal(selecting.blocked.includes(name), false)
          }
          const complete = await runTool(turn.execution, ready.novelId, turn.binding.conversation.id, "completeStoryTask", { keys: [`chapter-content:${ready.chapterId}`] })
          assert.equal(complete.code, "WRITING_DRAW_REQUIRED")
        } finally { unregister() }
      })

      await t.test("WD-I10: 同回合更早的 attempt 已成功抽卡 → 闸门按回合放行（不重新锁死）", async () => {
        const ready = await seedDrawReadyChapter({ title: "WD-I10" })
        const turn = await begin(ready.novelId, ready.chapterId)
        // 同回合的另一个 attempt（模拟重试/续跑前的旧 attempt）已成功抽卡
        const priorAttemptId = randomUUID()
        await prisma.chatAttempt.create({ data: { id: priorAttemptId, turnId: turn.binding.turn.id, attemptNo: 2, assistantMessageId: randomUUID(), executionEpoch: turn.binding.attempt.executionEpoch, status: "succeeded" } })
        await prisma.chatToolExecution.create({ data: { turnId: turn.binding.turn.id, attemptId: priorAttemptId, toolCallId: randomUUID(), toolName: "drawChapterCandidates", operationId: randomUUID(), requestHash: "fixture", input: { chapterId: ready.chapterId }, status: "succeeded", output: { ok: true, draw: { chapterId: ready.chapterId, candidates: [{ id: "c1" }] } } } })
        const gate = await gateOf(ready.novelId, ready.chapterId, turn)
        assert.equal(gate?.phase, "select", "同回合已有成功抽卡时不得回到抽卡前闸门")
      })
    })
  } finally {
    globalThis.fetch = originalFetch
    await service.close().catch(() => undefined)
    await works.close().catch(() => undefined)
    await rm(root, { recursive: true, force: true }).catch(() => undefined)
  }
})
