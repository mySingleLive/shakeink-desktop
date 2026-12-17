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
import { modelFailureNotice } from "../../desktop/main/model-guidance"
import { configureModelTransport, localModelFetch } from "../../desktop/service/models"
import { prisma } from "../../src/lib/db"
import { beginChatRequest, scopeFor } from "../../src/lib/services/chat-turn"
import { registerAttemptAbort } from "../../src/lib/local-chat-cancellation"
import { createAgentTools } from "../../src/lib/ai/tools"
import { bindChatTools } from "../../src/lib/services/chat-tool-execution"
import { getModelByIdForUser } from "../../src/lib/ai/provider"
import { generateChapterContent } from "../../src/lib/services/chapter"
import { resetLocalRuntimeCache } from "../../src/lib/ai/local-runtime"
import { overrideTaskDefaults } from "../../desktop/shared/task-defaults"
import { seedDrawReadyChapter } from "../helpers/chapter-draw-fixture"

const USER = "local-author"

/** 夹具供应商：只替代供应商 HTTP 响应；模型服务、网关、SDK、数据库与工具链路全部真实。 */
function createFixtureProvider() {
  const requests: { url: string; method: string; body: string }[] = []
  let show: "ollama-small" | "unknown" = "unknown"
  return {
    requests,
    setShow(value: "ollama-small" | "unknown") { show = value },
    reset() { requests.length = 0 },
    get chatRequests() { return requests.filter(request => request.url.includes("/chat/completions")) },
    get probeRequests() { return requests.filter(request => request.url.includes("/api/show")) },
    async fetch(url: string | URL | Request, init?: RequestInit) {
      const target = String(url)
      requests.push({ url: target, method: String(init?.method ?? "GET"), body: String(init?.body ?? "") })
      if (target.endsWith("/api/show")) {
        if (show === "ollama-small") return Response.json({ model_info: { "qwen2.5.context_length": 2048 }, capabilities: ["completion"] })
        return Response.json({ error: "not an ollama endpoint" }, { status: 404 })
      }
      const model = (JSON.parse(String(init?.body ?? "{}")) as { model?: string }).model ?? "fixture"
      const chunks = [
        { id: "fixture", created: 1, model, choices: [{ index: 0, delta: { role: "assistant", content: "矿洞深处，灯火摇晃，石壁后传来敲击声。" }, finish_reason: null }] },
        { id: "fixture", created: 1, model, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 } },
      ]
      return new Response(chunks.map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join("") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } })
    },
  }
}

test("CD-I01..I06: 正文抽卡/正文生成的模型探测不得要求再次配置模型", async t => {
  const root = await mkdtemp(join(tmpdir(), "chapter-draw-model-"))
  const works = new Workspaces(join(root, "app"), join(process.cwd(), "prisma/migrations"))
  const protection = { isEncryptionAvailable: () => true, encryptString: (value: string) => Buffer.from(value), decryptString: (value: Buffer) => value.toString() }
  const provider = createFixtureProvider()
  let repo!: ModelRepository
  const gateway = new ModelGateway({ keyFor: (id, revision) => repo.keyFor(id, revision), fetch: (url, init) => provider.fetch(url, init) })
  repo = new ModelRepository(join(root, "state.json"), protection, gateway)
  const service = new ModelService(repo, gateway)

  const notices: unknown[] = []
  const resolves: { role?: unknown; intent?: unknown; id?: unknown }[] = []
  configureModelTransport(async (method, value) => {
    if (method === "model.defaults") return service.defaults() as never
    if (method === "model.resolve") {
      // 与 desktop/main/index.ts:406-408 同款：解析失败即向渲染端发送 model-required 引导
      resolves.push({ role: (value as { role?: unknown })?.role, intent: (value as { intent?: unknown })?.intent, id: (value as { id?: unknown })?.id })
      try { return await service.resolve(value) as never }
      catch (error) { const notice = modelFailureNotice(error, value); if (notice) notices.push(notice); throw error }
    }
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
    const custom: ModelDraft = { name: "本地模型", provider: "custom", protocol: "openai", modelId: "fixture-local", endpoint: "https://fixture.invalid/v1", kind: "TEXT", contextWindow: 0, enabled: true, thinkingLevels: [], defaultThinking: "default", apiKey: "" }
    const preset: ModelDraft = { name: "预设模型", provider: "deepseek", protocol: "openai", modelId: "fixture-chat", endpoint: "https://fixture.invalid/v1", kind: "TEXT", contextWindow: 128000, enabled: true, thinkingLevels: [], defaultThinking: "default", apiKey: "fixture-main-only-key" }
    let state = await repo.saveModel(0, custom)
    const customId = state.models[0]!.id
    state = await repo.saveModel(state.revision, preset)
    const presetId = state.models[1]!.id
    const select = async (textModelId: string | null) => {
      const current = await repo.read()
      current.settings.agent.textModelId = textModelId
      current.settings.agent.reviewModelId = textModelId
      return repo.updateSettings(current.revision, current.settings)
    }
    const beginCase = () => { resetLocalRuntimeCache(); provider.reset(); notices.length = 0; resolves.length = 0 }

    await works.runWithGlobal("inbox", async () => {
      await t.test("CD-I01: 已配置并选中模型时抽卡成功，零引导、无 id=null 解析", async () => {
        beginCase()
        await select(customId)
        const ready = await seedDrawReadyChapter({ title: "CD-I01" })
        const binding = await beginChatRequest(USER, { clientRequestId: randomUUID(), novelId: ready.novelId, message: "正文抽卡（第二章）", modelId: customId })
        const execution = { ...scopeFor(binding.conversation, binding.turn, binding.attempt), progress: () => {} }
        const resolved = await getModelByIdForUser(USER, execution.taskDefaults!.textModelId!, { conversationId: binding.conversation.id })
        execution.resolvedModel = { model: resolved.model, modelRecord: resolved.modelRecord, providerOptions: resolved.providerOptions }
        resolves.length = 0
        const unregister = registerAttemptAbort(execution.attemptId, new AbortController())
        try {
          const tools = bindChatTools(createAgentTools({ userId: USER, novelId: ready.novelId, conversationId: binding.conversation.id }), () => execution)
          const draw = tools.drawChapterCandidates as unknown as { execute: (input: unknown, options: { toolCallId: string }) => Promise<Record<string, unknown>> }
          const output = await draw.execute({ chapterId: ready.chapterId, expectedVersion: ready.expectedVersion }, { toolCallId: randomUUID() })
          assert.equal(output.ok, true, String(output.message))
          const result = output.draw as { drawId: string; candidates: { wordCount: number }[]; failures?: unknown[] }
          assert.equal(result.candidates.length, 3, "默认一次抽 3 份候选")
          assert.ok(result.candidates.every(candidate => candidate.wordCount > 0), "每份候选都必须有实际正文（空候选不算正常抽卡）")
          assert.deepEqual(result.failures ?? [], [], "不得有生成失败的角度")
          assert.equal(output.committed, false, "候选不得自动采用")
          assert.deepEqual(notices, [], "不得弹出任何要求配置模型的引导")
          assert.equal(resolves.filter(call => call.id === null).length, 0, "不得以显式 null 请求模型解析")
          assert.equal(await prisma.contentCandidate.count({ where: { userId: USER, novelId: ready.novelId, chapterId: ready.chapterId, drawId: result.drawId } }), 3, "三份候选必须真实落库")
          const run = await prisma.subAgentRun.findFirstOrThrow({ where: { novelId: ready.novelId, agentKind: "writer" }, orderBy: { createdAt: "desc" }, select: { status: true } })
          assert.equal(run.status, "done", "写手子代理运行必须完成")
          const audit = await prisma.chatToolExecution.findFirstOrThrow({ where: { turnId: binding.turn.id, toolName: "drawChapterCandidates" }, select: { status: true } })
          assert.equal(audit.status, "succeeded", "工具执行审计必须成功")
          const chapter = await prisma.chapter.findUniqueOrThrow({ where: { id: ready.chapterId }, select: { content: true } })
          assert.equal(chapter.content, "", "抽卡不得写入正文")
        } finally { unregister() }
      })

      await t.test("CD-I02: 回合已解析模型时探测不得向主进程要模型（函数级守卫）", async () => {
        beginCase()
        await select(customId)
        const ready = await seedDrawReadyChapter({ title: "CD-I02" })
        const binding = await beginChatRequest(USER, { clientRequestId: randomUUID(), novelId: ready.novelId, message: "正文抽卡（第二章）", modelId: customId })
        const execution = { ...scopeFor(binding.conversation, binding.turn, binding.attempt), progress: () => {} }
        const resolved = await getModelByIdForUser(USER, customId, { conversationId: binding.conversation.id })
        execution.resolvedModel = { model: resolved.model, modelRecord: resolved.modelRecord, providerOptions: resolved.providerOptions }
        execution.taskDefaults = overrideTaskDefaults(execution.taskDefaults!, { modelId: null })
        resolves.length = 0
        const unregister = registerAttemptAbort(execution.attemptId, new AbortController())
        try {
          const tools = bindChatTools(createAgentTools({ userId: USER, novelId: ready.novelId, conversationId: binding.conversation.id }), () => execution)
          const draw = tools.drawChapterCandidates as unknown as { execute: (input: unknown, options: { toolCallId: string }) => Promise<Record<string, unknown>> }
          const output = await draw.execute({ chapterId: ready.chapterId, expectedVersion: ready.expectedVersion }, { toolCallId: randomUUID() })
          assert.equal(output.ok, true, String(output.message))
          assert.deepEqual(notices, [], "不得弹出任何要求配置模型的引导")
          assert.equal(resolves.length, 0, "回合已解析模型时探测不得再向主进程解析模型")
        } finally { unregister() }
      })

      await t.test("CD-I03: 回合外未选择模型时只留一次真实引导，探测零解析", async () => {
        beginCase()
        await select(null)
        const ready = await seedDrawReadyChapter({ title: "CD-I03" })
        await assert.rejects(
          generateChapterContent(ready.chapterId, USER, { expectedVersion: ready.expectedVersion, operationId: randomUUID() }),
          (error: unknown) => (error as { code?: string }).code === "MODEL_NOT_SELECTED",
        )
        assert.equal(resolves.length, 1, "只有真实生成链路解析一次模型")
        assert.equal(resolves[0]!.intent, "invoke")
        assert.equal(notices.length, 1, "恰好一次真实引导，不得由探测额外产生")
        assert.equal(provider.chatRequests.length, 0, "未选模型时不得发起正文请求")
      })

      await t.test("CD-I04: 回合外（面板直连生成）已配置模型时成功且零引导", async () => {
        beginCase()
        await select(customId)
        const ready = await seedDrawReadyChapter({ title: "CD-I04" })
        const generated = await generateChapterContent(ready.chapterId, USER, { expectedVersion: ready.expectedVersion, operationId: randomUUID() })
        assert.ok(generated.candidate.id, "候选必须落库")
        assert.deepEqual(notices, [], "不得弹出任何要求配置模型的引导")
        const probes = resolves.filter(call => call.intent === "selection")
        assert.equal(probes.length, 1, "探测只解析一次")
        assert.equal(probes[0]!.id, customId, "探测必须带具体模型 id")
        assert.equal(resolves.filter(call => call.intent === "invoke").length, 1, "真实生成只解析一次")
        assert.equal(resolves.filter(call => call.id === null).length, 0)
      })

      await t.test("CD-I05: 本地小窗口收缩仍生效（收缩后仍超限即明确报错）", async () => {
        beginCase()
        provider.setShow("ollama-small")
        await select(customId)
        const ready = await seedDrawReadyChapter({ title: "CD-I05", style: Array.from({ length: 600 }, (_, index) => `第${index}条：短句、克制、少铺陈，以动作与对话推进。`).join("\n") })
        await assert.rejects(
          generateChapterContent(ready.chapterId, USER, { expectedVersion: ready.expectedVersion, operationId: randomUUID() }),
          // 必须钉住 chapter.ts 的「收缩后仍超限」分支，而不是 generate.ts 的通用超限（后者在探测被关闭时也会抛同码错误）
          (error: unknown) => (error as { code?: string }).code === "MODEL_CONTEXT_OVERFLOW" && /收缩后仍超过/.test((error as Error).message),
        )
        assert.equal(provider.chatRequests.length, 0, "收缩超限必须在任何供应商正文请求之前抛出")
        assert.deepEqual(notices, [], "收缩报错不得弹出模型引导")
      })

      await t.test("CD-I06: 预设供应商模型不触发任何本地端点探测", async () => {
        beginCase()
        provider.setShow("ollama-small")
        await select(presetId)
        const ready = await seedDrawReadyChapter({ title: "CD-I06" })
        const generated = await generateChapterContent(ready.chapterId, USER, { expectedVersion: ready.expectedVersion, operationId: randomUUID() })
        assert.ok(generated.candidate.id)
        assert.equal(provider.probeRequests.length, 0, "预设供应商不得发起 /api/show 探测")
        assert.equal(provider.chatRequests.length, 1, "正文请求恰好一次")
        assert.deepEqual(notices, [])
      })
    })
  } finally {
    globalThis.fetch = originalFetch
    await service.close().catch(() => undefined)
    await works.close().catch(() => undefined)
    await rm(root, { recursive: true, force: true }).catch(() => undefined)
  }
})
