import assert from "node:assert/strict"
import { test } from "node:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createHash, randomUUID } from "node:crypto"
import { localTemplateLibrary } from "../../desktop/service/template-library"
import { longTaskQueue } from "../../src/lib/long-task"
import { Workspaces } from "../../desktop/service/workspaces"
import { ModelRepository, type ModelDraft } from "../../desktop/main/model-repository"
import { ModelService } from "../../desktop/main/model-service"
import { ModelGateway } from "../../desktop/core/model-authorization"
import { modelFailureNotice } from "../../desktop/main/model-guidance"
import { configureModelTransport, localModelFetch } from "../../desktop/service/models"
import { globalPrisma, prisma } from "../../src/lib/db"
import { invalidatePromptCache, renderPrompt } from "../../src/lib/prompts/render"
import { beginChatRequest, scopeFor } from "../../src/lib/services/chat-turn"
import { runInChatExecution } from "../../src/lib/chat-execution"
import { registerAttemptAbort } from "../../src/lib/local-chat-cancellation"
import { createAgentTools } from "../../src/lib/ai/tools"
import { bindChatTools } from "../../src/lib/services/chat-tool-execution"
import { getModelByIdForUser } from "../../src/lib/ai/provider"
import { createNetworkRetryFetch } from "../../src/lib/ai/network-retry"
import { generateChapterContent } from "../../src/lib/services/chapter"
import { drawChapterCandidates, FRESH_VARIANTS } from "../../src/lib/services/chapter-draw"
import { resetLocalRuntimeCache } from "../../src/lib/ai/local-runtime"
import { overrideTaskDefaults } from "../../desktop/shared/task-defaults"
import { seedFirstDrawScenario } from "../helpers/first-draw-scenarios"
import { seedDrawReadyChapter } from "../helpers/chapter-draw-fixture"

const USER = "local-author"
function planText(prompt: string) {
  type Slot = { card: number; telling: number; refs: { index: number; blankOnly: boolean }[] }
  const slots = JSON.parse(prompt.split("讲述清单\n").at(-1)!) as Slot[]
  return JSON.stringify(slots.flatMap(s => s.refs.map(r => [s.card, s.telling, r.index, r.blankOnly ? 0 : 1])))
}
const bodyText = "矿洞深处，灯火摇晃，石壁后传来敲击声。"

/** 夹具供应商：只替代供应商 HTTP 响应；模型服务、网关、SDK、数据库与工具链路全部真实。 */
function createFixtureProvider() {
  const requests: { url: string; method: string; body: string }[] = []
  let show: "ollama-small" | "ollama" | "unknown" = "unknown"
  let onPlan: (prompt: string) => Promise<string | Response> = async prompt => planText(prompt)
  return {
    requests,
    setShow(value: "ollama-small" | "ollama" | "unknown") { show = value },
    reset() { requests.length = 0; onPlan = async prompt => planText(prompt) },
    planWith(handler: typeof onPlan) { onPlan = handler },
    get chatRequests() { return requests.filter(request => request.url.includes("/chat/completions") || request.url.endsWith("/api/chat")) },
    get systems() {
      return this.chatRequests.flatMap(({ body }) => {
        const { messages } = JSON.parse(body) as { messages: { role: string; content: string }[] }
        return messages.filter(message => message.role === "system").map(message => message.content)
      })
    },
    get prompts() {
      return this.chatRequests.map(({ body }) => {
        const { messages } = JSON.parse(body) as { messages: { role: string; content: string }[] }
        return messages.filter(message => message.role === "user").map(message => message.content).join("\n")
      })
    },
    get probeRequests() { return requests.filter(request => request.url.includes("/api/show")) },
    async fetch(url: string | URL | Request, init?: RequestInit) {
      const target = String(url)
      requests.push({ url: target, method: String(init?.method ?? "GET"), body: String(init?.body ?? "") })
      if (target.endsWith("/api/show")) {
        if (show !== "unknown") return Response.json({ model_info: { "qwen2.5.context_length": show === "ollama" ? 8192 : 2048 }, capabilities: ["completion"] })
        return Response.json({ error: "not an ollama endpoint" }, { status: 404 })
      }
      const { model = "fixture", messages } = JSON.parse(String(init?.body)) as { model?: string; messages: { role: string; content: string }[] }
      const prompt = messages.filter(message => message.role === "user").at(-1)!.content
      const content = prompt.startsWith("【批次取材】") ? await onPlan(prompt) : bodyText
      if (content instanceof Response) return content
      if (target.endsWith("/api/chat")) {
        const chunk = { model, message: { role: "assistant", content }, done: true, done_reason: "stop", prompt_eval_count: prompt.length, eval_count: content.length }
        return new Response(JSON.stringify(chunk) + "\n", { headers: { "content-type": "application/x-ndjson" } })
      }
      const chunks = [
        { id: "fixture", created: 1, model, choices: [{ index: 0, delta: { role: "assistant", content }, finish_reason: null }] },
        { id: "fixture", created: 1, model, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: prompt.length, completion_tokens: content.length, total_tokens: prompt.length + content.length } },
      ]
      return new Response(chunks.map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join("") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } })
    },
  }
}

function assertPlannedBatch(provider: ReturnType<typeof createFixtureProvider>, count: number) {
  const [plan, ...drafts] = provider.prompts
  assert.equal(drafts.length, count, "每批一次取材，每稿一次成文")
  assert.match(plan, /^【批次取材】/)
  assert.equal(Number(/共\s*(\d+)\s*份取材/.exec(plan)?.[1]), count, "取材数量应与本批份数一致")
  assert.doesNotMatch(plan, /【本稿写作角度】|【取材记录】/)
  const angles = ["沉浸氛围", "情节推进", "人物张力"]
  for (let i = 0; i < count; i++) {
    const angle = angles[i % angles.length]
    assert.ok(plan.includes(angle), `取材应提供方向名：${angle}`)
    const matches = drafts.filter(prompt =>
      prompt.includes(`写作角度「${angle}」`) && prompt.includes("第 2 份候选") === (i >= angles.length))
    assert.equal(matches.length, 1, `按角度和轮次定位第 ${i + 1} 份候选`)
    const [draft] = matches
    assert.doesNotMatch(draft, /^【批次取材】/)
    assert.match(draft, /【取材记录】\n1\.1 引用1·贯穿\n2\.1 引用1·贯穿\n(?:3\.1 引用1·贯穿\n)?【使用约定】/)
    assert.match(draft, /【讲述1\.1】[\s\S]*〔1[^〕]*〕[\s\S]*〔2[^〕]*〕[\s\S]*【讲述2\.1】[\s\S]*〔1[^〕]*〕[\s\S]*〔2[^〕]*〕/)
    assert.match(draft, /【本稿写作角度】/)
    assert.ok(draft.includes("中间几个动作连着写，不强按拍换段"))
    assert.ok(!draft.includes(planText(plan)))
  }
  assert.equal(new Set(provider.chatRequests.map(r => JSON.parse(r.body).model)).size, 1)
  return drafts
}

async function withChapterTemplate(edit: (content: string) => string, run: () => Promise<void>) {
  const key = "chapter.generate"
  const template = await globalPrisma.promptTemplate.findFirstOrThrow({ where: { key, enabled: true } })
  const setTemplate = async (content: string) => {
    await globalPrisma.promptTemplate.update({ where: { id: template.id }, data: { content } })
    invalidatePromptCache(key)
  }
  await setTemplate(edit(template.content))
  try { await run() } finally { await setTemplate(template.content) }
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
    const batchInput = async (count = 1) => {
      const { novelId, chapterId, expectedVersion } = await seedDrawReadyChapter()
      return { scope: { userId: USER, novelId, chapterId }, expectedVersion, operationId: randomUUID(), count }
    }
    const pausePlan = () => {
      const started = Promise.withResolvers<void>()
      const release = Promise.withResolvers<void>()
      provider.planWith(async prompt => {
        started.resolve()
        await release.promise
        return planText(prompt)
      })
      return {
        reached: (draw: Promise<unknown>) => Promise.race([
          started.promise,
          draw.then(() => assert.fail("取材尚未返回时不得完成抽卡")),
        ]),
        release: () => release.resolve(),
      }
    }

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
          const stored = await prisma.contentCandidate.findMany({ where: { novelId: ready.novelId, drawId: result.drawId } })
          assert.deepEqual(stored.map(row => row.content), [bodyText, bodyText, bodyText])
          const prompts = assertPlannedBatch(provider, 3)
          assert.match(provider.prompts[0], /矿洞潮湿幽深/)
          assert.match(provider.prompts[0], /事件与所知/)
          assert.match(provider.prompts[0], /\[卡号,讲述号,引用号,建议\][\s\S]*讲述清单/)
          assert.doesNotMatch(provider.prompts[0], /暂不披露|世界线|短从句/)
          assert.ok(result.candidates.every(c => c.wordCount === bodyText.length))
          assert.deepEqual(provider.systems, [], "755 D9 · 不叠加首稿系统消息")
          assert.equal(prompts.length, 3, "每份首稿只发一次请求")
          for (const angle of ["沉浸氛围", "情节推进", "人物张力"]) {
            const matches = prompts.filter(prompt => prompt.includes(`写作角度「${angle}」`))
            assert.equal(matches.length, 1, angle)
            const [prompt] = matches
            assert.equal(prompt.match(/写作角度「/g)?.length, 1)
            assert.match(prompt, /本章字数范围：300—800 字/)
            assert.match(prompt, /冷峻克制/)
            assert.match(prompt, /前一章.*尚无正文/)
            assert.match(prompt, /主角独自下到矿洞[\s\S]*矿洞潮湿幽深[\s\S]*规律的敲击声[\s\S]*压下恐惧[\s\S]*主角作答/)
            assert.match(prompt, /暂不披露/)
            assert.match(prompt, /第1卡共约275字。第2卡共约275字/)
            assert.match(prompt, /本章目标字数约 550 字/)
            assert.match(prompt, /同一次观察/)
            assert.match(prompt, /少于300字或超过800字/)
            assert.match(prompt, /主语.*时点.*出处/)
            assert.match(prompt, /参考案例/)
            assert.match(prompt, /能力/)
            assert.doesNotMatch(prompt, /每段平均|每拍一段|卡片明确分配|全卡参考|每拍约250～400字|宁多勿少/)
            assert.match(prompt, /主角作答[\s\S]*旧纪元传承在石壁上显形/)
          }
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

      await t.test("756 · 会话模型已绑定网络重试时，规划 503 只发一次且不消耗共享重试额度", async () => {
        beginCase()
        await select(presetId)
        const input = await batchInput(3)
        const binding = await beginChatRequest(USER, {
          clientRequestId: randomUUID(), novelId: input.scope.novelId, message: "正文抽卡", modelId: presetId,
        })
        const execution = scopeFor(binding.conversation, binding.turn, binding.attempt)
        let used = 0
        const canRetry = () => used < 1
        const notify = () => { used++ }
        const retryFetch = createNetworkRetryFetch({ fetch: localModelFetch, canRetry, onRetry: notify, nextDelayMs: () => 0 })
        execution.networkRetry = { maxRetries: 1, canRetry, notify, fetch: retryFetch }
        execution.resolvedModel = await getModelByIdForUser(USER, presetId, { conversationId: execution.conversationId, fetch: retryFetch })
        resolves.length = 0
        provider.planWith(async () => Response.json({ error: { message: "fixture unavailable" } }, { status: 503 }))
        const unregister = registerAttemptAbort(execution.attemptId, new AbortController())
        try {
          await assert.rejects(runInChatExecution(execution, () => drawChapterCandidates(input)), { statusCode: 503 })
          assert.match(provider.prompts[0], /^【批次取材】/)
          assert.deepEqual({ requests: provider.chatRequests.length, used }, { requests: 1, used: 0 })
          assert.equal(resolves.length, 0, "规划必须复用会话已授权的模型")
          assert.equal(await prisma.contentCandidate.count({ where: { drawId: input.operationId } }), 0)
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
        assert.equal(provider.prompts.length, 1)
        assert.deepEqual(provider.systems, [])
        assert.match(provider.prompts[0], /百万均订的网络小说作家/)
        assert.match(provider.prompts[0], /本章目标字数约 800 字/)
        assert.match(provider.prompts[0], /每拍约250～400字/)
        assert.doesNotMatch(provider.prompts[0], /【叙述声音】|【本稿写作角度】/)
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

      await t.test("757 · 作者模板、临时档与五稿轮转，完整回放零请求，部分回放只补缺", async () => {
        beginCase()
        await select(presetId)
        const { novelId, chapterId, expectedVersion } = await seedDrawReadyChapter()
        const scope = { userId: USER, novelId, chapterId }
        const input = {
          scope, expectedVersion, operationId: randomUUID(), count: 5,
          feedback: "保留作者指定称谓，取景庭院", wordMin: 900, wordBudget: 1200,
        }
        await prisma.scene.createMany({ data: [
          { novelId, name: "未出场的花园", backstory: "未引用场景的隐藏资料" },
          { novelId, name: "庭院", backstory: "作者要求带入的场景资料" },
        ] })
        const planning = await prisma.planningDocument.findUniqueOrThrow({ where: { novelId } })
        await withChapterTemplate(content => `作者模板约定：对白用全角引号。\n${content}`, async () => {
          const draw = await drawChapterCandidates(input)
          assert.ok(draw.ready)
          const candidates = draw.result.candidates
          assert.deepEqual(candidates.map(c => c.variant), ["immersive", "plot", "character", "immersive", "plot"])
          const prompts = provider.prompts
          assert.equal(prompts.length, 5)
          const repeats = prompts.filter(prompt => prompt.includes("第 2 份候选"))
          assert.equal(repeats.length, 2)
          assert.ok(repeats.some(prompt => prompt.includes("写作角度「沉浸氛围」")))
          assert.ok(repeats.some(prompt => prompt.includes("写作角度「情节推进」")))
          for (const prompt of prompts) {
            assert.match(prompt, /作者模板约定：对白用全角引号。/)
            assert.doesNotMatch(prompt,/同一次观察/)
            assert.match(prompt,/每拍一段/)
            assert.match(prompt, /保留作者指定称谓/)
            assert.match(prompt, /作者要求带入的场景资料/)
            assert.doesNotMatch(prompt, /未引用场景的隐藏资料|【批次取材】|【取材记录】/)
            assert.match(prompt, /本章字数范围：900—1200 字/)
            assert.match(prompt, /少于900字或超过1200字/)
            assert.equal(prompt.match(/最多600字/g)?.length, 2)
            assert.doesNotMatch(prompt, /300—800|最多400字/)
          }
          const row = await prisma.contentCandidate.findUniqueOrThrow({ where: { id: candidates[0].id } })
          assert.deepEqual(row.wordRequirement, { kind: "range", min: 900, max: 1200 })
          assert.equal(row.status, "needs_review")
          provider.reset()
          assert.deepEqual(await drawChapterCandidates(input), draw)
          assert.equal(provider.chatRequests.length, 0)
          await prisma.contentCandidate.delete({ where: { id: candidates[4].id } })
          const resumed = await drawChapterCandidates(input)
          assert.ok(resumed.ready)
          assert.deepEqual(resumed.result.candidates.slice(0, 4), candidates.slice(0, 4))
          assert.notEqual(resumed.result.candidates[4].id, candidates[4].id)
          assert.equal(provider.prompts.length, 1)
          assert.match(provider.prompts[0], /写作角度「情节推进」[\s\S]*第 2 份候选/)
        })
        provider.reset()
        const shrink = await drawChapterCandidates({
          scope, expectedVersion, operationId: randomUUID(), count: 1, wordMin: 10, wordBudget: 40,
        })
        assert.ok(shrink.ready)
        assertPlannedBatch(provider,1)
        assert.match(provider.prompts[1], /本章字数范围：10—40 字/)
        assert.equal(provider.prompts[1].match(/最多20字/g)?.length, 2)
        assert.doesNotMatch(provider.prompts[1], /作者模板约定|300—800|最多400字/)
        assert.deepEqual(shrink.result.candidates[0].hardChecks, [])
        assert.deepEqual(await prisma.planningDocument.findUniqueOrThrow({ where: { novelId } }), planning)
      })

      await t.test("757 · 首章伏笔只给线索，有前文时保留原文和限知边界", async () => {
        await select(presetId)
        for (const group of ["B", "C"] as const) {
          beginCase()
          const { novelId, chapterId, expectedVersion } = await seedFirstDrawScenario(group)
          const draw = await drawChapterCandidates({
            scope: { userId: USER, novelId, chapterId }, expectedVersion, operationId: randomUUID(), count: 1,
          })
          assert.ok(draw.ready)
          const [prompt] = assertPlannedBatch(provider, 1)
          if (group === "B") {
            assert.doesNotMatch(provider.prompts[0], /嫁衣/)
            assert.match(prompt, /本章为开篇/)
            assert.match(prompt, /女儿第一人称/)
            assert.match(prompt, /写着我小名的旧收据/)
            assert.doesNotMatch(prompt, /嫁衣/)
          } else {
            assert.doesNotMatch(provider.prompts[0], /她把耳机往耳朵上按了按|小贺的诊断结果和摔伤原因/)
            assert.match(prompt, /她把耳机往耳朵上按了按/)
            assert.match(prompt, /许宁.*角色有限事实/)
            assert.match(prompt, /暂不披露.*小贺的诊断结果和摔伤原因/)
          }
        }
      })

      await t.test("756 · 内置与一字修改的模板均保留，九项变量原样插值，不污染缓存", async () => {
        beginCase()
        await select(presetId)
        const vars = {
          theme: "书中提到百万均订的网络小说作家", settings: "测试设定", characters: "测试角色", style: "测试文风",
          foreshadows: "测试线索", chapterOutline: "按原样保留{{theme}}", previousSummary: "测试前文", wordCount: "1278", feedback: "测试意见",
        }
        const direct = await renderPrompt("chapter.generate", vars)
        assert.match(direct, /^你是一位百万均订的网络小说作家/)
        for (const value of Object.values(vars)) {
          assert.ok(direct.includes(value))
        }
        assert.equal(await renderPrompt("chapter.generate", vars), direct)
        await assert.rejects(renderPrompt("chapter.generate", {}), /缺少变量.*chapterOutline/)
        await withChapterTemplate(content => content.replace("百万均订", "千万均订"), async () => {
          const edited = direct.replace("百万均订", "千万均订")
          assert.equal(await renderPrompt("chapter.generate", vars), edited)
          const draw = await drawChapterCandidates(await batchInput())
          assert.ok(draw.ready)
          assert.equal(provider.prompts.length,1)
          for (const prompt of provider.prompts) assert.match(prompt, /你是一位千万均订的网络小说作家/)
        })
        assert.equal(await renderPrompt("chapter.generate", vars), direct)
      })

      await t.test("764 · 第 181 版三组首抽，取材与九份正式写作请求逐一比对", async () => {
        await select(presetId)
        // 归档 batches.csv 的三份摘要按字典序排列。A 未附建议，以全零表重放同一结果。
        const digest = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 16)
        for (const [group, table, planHash, hashes] of [
          ["A", "[[1,1,1,0],[2,1,1,0]]", "f2e0a463a4714993", ["24097905671c8aa3", "975f0e045029df1f", "b758a14b3fbef106"]],
          ["B", "[[1,1,1,0],[2,1,1,3]]", "bbff0294aa57e470", ["0612b7a5a33ef8b1", "64d845cb553fb4c3", "ae58a5385f196148"]],
          ["C", "[[1,1,1,2],[2,1,1,1],[3,1,1,1]]", "07fc0624b0ded239", ["13801cde889a3895", "58eb6fd988074a4f", "6f7ab33412bb7abf"]],
        ] as const) {
          beginCase()
          provider.planWith(async () => table)
          const { novelId, chapterId, expectedVersion } = group === "A" ? await seedDrawReadyChapter() : await seedFirstDrawScenario(group)
          const draw = await drawChapterCandidates({
            scope: { userId: USER, novelId, chapterId }, expectedVersion, operationId: randomUUID(),
          })
          assert.ok(draw.ready)
          assert.equal(draw.result.candidates.length, 3)
          const [plan, ...drafts] = provider.prompts
          assert.equal(drafts.length, 3)
          assert.match(plan, /^【批次取材】/)
          assert.equal(digest(plan), planHash, group)
          assert.deepEqual(drafts.map(digest).sort(), hashes, group)
          const expected = { A: "", B: "2.1 引用1·指定动作", C: "1.1 引用1·新发现\n2.1 引用1·贯穿\n3.1 引用1·贯穿" }
          for (const prompt of drafts) {
            assert.equal(prompt.match(/^【取材记录】\n([\s\S]*?)\n【使用约定】/)?.[1] ?? "", expected[group])
          }
          assert.deepEqual(provider.systems, [])
          assert.equal(new Set(provider.chatRequests.map(r => JSON.parse(r.body).model)).size, 1)
        }
      })

      await t.test("764 · 同一编号在前置版本检查失败后仍可正常取材", async () => {
        beginCase()
        await select(presetId)
        const input = await batchInput()
        await assert.rejects(drawChapterCandidates({ ...input, expectedVersion: input.expectedVersion + 1 }))
        assert.equal(provider.chatRequests.length, 0)
        assert.ok((await drawChapterCandidates(input)).ready)
        assertPlannedBatch(provider, 1)
      })

      await t.test("756 · 同操作并发只规划一次，拒绝参数冲突与无效档位，切换默认模型不改变进行中的批次", async () => {
        beginCase()
        await select(presetId)
        const input = await batchInput(3)
        const gate = pausePlan()
        const pending = Promise.all([drawChapterCandidates(input), drawChapterCandidates({ ...input })])
        let rejections: Promise<void>[]
        try {
          await gate.reached(pending)
          await select(customId)
          assert.equal(provider.prompts.length, 1)
          assert.match(provider.prompts[0], /^【批次取材】/)
          assert.equal(await prisma.contentCandidate.count({ where: { drawId: input.operationId } }), 0)
          rejections = [
            assert.rejects(drawChapterCandidates({ ...input, feedback: "另一条作者要求" }), { code: "OPERATION_CONFLICT" }),
            assert.rejects(drawChapterCandidates({ ...input, wordMin: 900, wordBudget: 300 }), { code: "INVALID_INPUT" }),
          ]
        } finally {
          gate.release()
        }
        const [[a, b]] = await Promise.all([pending, ...rejections])
        assert.ok(a.ready && b.ready)
        assert.deepEqual(a, b)
        assertPlannedBatch(provider, 3)
        assert.equal(JSON.parse(provider.chatRequests[0].body).model, "fixture-chat")
        const rows = await prisma.contentCandidate.findMany({ where: { drawId: input.operationId } })
        assert.equal(rows.length, 3)
        assert.ok(rows.every(row => row.content === bodyText))
        provider.reset()
        await select(presetId)
        const another = await drawChapterCandidates({ ...input, operationId: randomUUID() })
        assert.ok(another.ready)
        assertPlannedBatch(provider, 3)
      })

      await t.test("756 · 取材缺号或超长时整批丢弃素材，每份正文仍只写一次", async () => {
        await select(presetId)
        for (const [count, invalid] of [
          [3, "【先后】不完整取材\n【人声1】第一份专属\n【人声3】第三份专属"],
          [1, "【先后】不完整取材\n【人声1】" + "过长".repeat(10001)],
        ] as const) {
          beginCase()
          provider.planWith(async () => invalid)
          const draw = await drawChapterCandidates(await batchInput(count))
          assert.ok(draw.ready)
          assert.equal(draw.result.candidates.length, count)
          assert.equal(provider.prompts.length, count + 1)
          assert.match(provider.prompts[0], /^【批次取材】/)
          for (const draft of provider.prompts.slice(1)) {
            assert.doesNotMatch(draft, /【取材记录】|不完整取材|第一份专属|第三份专属/)
            assert.match(draft, /矿洞潮湿幽深/)
            assert.match(draft, /第1卡共约275字/)
            assert.match(draft, /同一次观察/)
          }
        }
      })

      await t.test("764 · 三稿共用逐条建议，即便误标贯穿也保留指定复验、原拍和披露次序", async () => {
        await select(presetId)
        const feedback = "第一次听见敲击后必须再核实一次，按先后分别写出两次听辨。"
        for (const [response, expected] of [
          ["[[1,1,1,1],[2,1,1,3]]", "1.1 引用1·贯穿\n2.1 引用1·指定动作"],
          ["[[1,1,1,0],[2,1,1,2]]", "2.1 引用1·新发现"],
          ["[[1,1,1,0],[2,1,1,0]]", ""],
          ["[[1,1,1,1],[1,1,1,2]]", ""],
          ["[[2,1,1,1],[1,1,1,2]]", ""],
          ["[[1,1,1,1]]", ""],
          ['[[1,1,1,1],[2,1,1,"伪造文字"]]', ""],
        ] as const) {
          beginCase()
          const input = { ...await batchInput(3), feedback }
          provider.planWith(async () => response)
          const draw = await drawChapterCandidates(input)
          assert.ok(draw.ready)
          assert.equal(draw.result.candidates.length, 3)
          const [plan, ...drafts] = provider.prompts
          assert.equal(drafts.length, 3)
          assert.match(plan, /^【批次取材】[\s\S]*先辨别原文有没有明确要求一场动作或对话。[\s\S]*\[卡号,讲述号,引用号,建议\]/)
          assert.doesNotMatch(plan, /暂不披露|withheld|第一次听见敲击|【本稿写作角度】/)
          assert.equal(new Set(provider.chatRequests.map(r => JSON.parse(r.body).model)).size, 1)
          for (const { label } of FRESH_VARIANTS) assert.equal(drafts.filter(d => d.includes("写作角度「" + label + "」")).length, 1)
          for (const draft of drafts) {
            if (expected) {
              assert.ok(draft.startsWith("【取材记录】\n" + expected + "\n【使用约定】"))
              assert.match(draft, /复验/)
            } else assert.doesNotMatch(draft, /【取材记录】|【使用约定】/)
            assert.doesNotMatch(draft, /【批次取材】|伪造文字|先辨别原文有没有明确要求一场动作或对话/)
            assert.ok(!draft.includes(response))
            assert.match(draft, /【讲述1\.1】[\s\S]*矿洞潮湿幽深[\s\S]*规律的敲击声[\s\S]*石壁后有东西在回应他的呼吸。[\s\S]*【讲述2\.1】[\s\S]*压下恐惧[\s\S]*主角作答[\s\S]*旧纪元传承在石壁上显形/)
            for (const cue of ["同一次观察", "作者指定的复查", "【本稿写作角度】", "中间几个动作连着写，不强按拍换段", feedback, "少于300字或超过800字"]) assert.ok(draft.includes(cue), cue)
          }
          assert.deepEqual(await drawChapterCandidates(input), draw)
          assert.equal(provider.prompts.length, 4)
        }
        beginCase()
        const scenario = await seedFirstDrawScenario("C")
        const { novelId, chapterId, expectedVersion } = scenario
        provider.planWith(async () => "[[1,1,1,0],[2,1,1,1],[3,1,1,0]]")
        const input = { scope: { userId: USER, novelId, chapterId }, expectedVersion, operationId: randomUUID() }
        assert.ok((await drawChapterCandidates(input)).ready)
        assert.equal(provider.prompts.length, 4)
        assert.doesNotMatch(provider.prompts[0], /小贺的诊断结果和摔伤原因|她把耳机往耳朵上按了按/)
        for (const draft of provider.prompts.slice(1)) {
          assert.match(draft, /^【取材记录】\n2\.1 引用1·贯穿\n【使用约定】/)
          assert.match(draft, /暂不披露.*小贺的诊断结果和摔伤原因/)
        }
        beginCase()
        await withChapterTemplate(content => "保留我的模板。\n" + content, async () => {
          assert.ok((await drawChapterCandidates(await batchInput(3))).ready)
          assert.equal(provider.prompts.length, 3)
          for (const draft of provider.prompts) {
            assert.match(draft, /^保留我的模板。/)
            assert.doesNotMatch(draft, /【批次取材】|【取材记录】|【使用约定】/)
          }
        })
        beginCase()
        const gate = pausePlan()
        const abort = new AbortController()
        const pending = drawChapterCandidates({ ...await batchInput(3), abortSignal: abort.signal })
        try {
          await gate.reached(pending)
          abort.abort()
        } finally { gate.release() }
        await assert.rejects(pending, { name: "AbortError" })
        assert.equal(provider.prompts.length, 1)
        assert.match(provider.prompts[0], /^【批次取材】/)
      })

      await t.test("763 · 共享取材五稿保留轮次和临时预算，补缺不重复取材", async () => {
        beginCase()
        await select(presetId)
        const input={...await batchInput(5),feedback:"保留原有称谓",wordMin:600,wordBudget:910}
        const draw=await drawChapterCandidates(input)
        assert.ok(draw.ready)
        const prompts=assertPlannedBatch(provider,5)
        for(const text of prompts) {
          assert.match(text,/少于600字或超过910字/)
          assert.match(text,/保留原有称谓/)
        }
        await prisma.contentCandidate.delete({where:{id:draw.result.candidates[1].id}})
        provider.reset()
        const again=await drawChapterCandidates(input)
        assert.ok(again.ready)
        assert.equal(provider.prompts.length,1)
        assert.doesNotMatch(provider.prompts[0], /【取材记录】|【批次取材】/)
      })

      await t.test("756 · 规划服务失败不自动重试、不发正文，显式重试同编号不再取材", async () => {
        beginCase()
        await select(presetId)
        const input = await batchInput(3)
        provider.planWith(async () => Response.json({ error: { message: "fixture unavailable" } }, { status: 503 }))
        await assert.rejects(drawChapterCandidates(input), { statusCode: 503 })
        assert.equal(provider.prompts.length, 1)
        assert.match(provider.prompts[0], /^【批次取材】/)
        assert.equal(await prisma.contentCandidate.count({ where: { drawId: input.operationId } }), 0)
        provider.reset()
        assert.ok((await drawChapterCandidates(input)).ready)
        assert.equal(provider.prompts.length,3)
        assert.ok(provider.prompts.every(p=>!p.includes("【批次取材】")))
      })

      await t.test("761 · 已取消的请求零外发，跟随者取消不打断首个取材", async () => {
        beginCase()
        await select(presetId)
        const input = await batchInput()
        await assert.rejects(drawChapterCandidates({...input,abortSignal:AbortSignal.abort()}), { name:"AbortError" })
        assert.equal(provider.prompts.length, 0)
        assert.equal(await prisma.contentCandidate.count({ where: { drawId: input.operationId } }), 0)
        assert.equal((await prisma.chapter.findUniqueOrThrow({ where: { id: input.scope.chapterId } })).content, "")
        const wait = pausePlan()
        const first = drawChapterCandidates(input)
        try {
          await wait.reached(first)
          const ac = new AbortController()
          const follower = drawChapterCandidates({...input, abortSignal:ac.signal})
          ac.abort()
          await assert.rejects(Promise.race([follower,new Promise(resolve=>setTimeout(resolve,100))]), { name:"AbortError" })
        } finally { wait.release(); await first }
        assert.equal(provider.prompts.length, 2)
      })

      for (const reason of ["取消", "撤销认可", "正文版本变化", "规划版本变化"] as const) {
        await t.test(`756 · 规划期间${reason}，不再调用写手或落库`, async () => {
          beginCase()
          await select(presetId)
          const input = await batchInput(3)
          const { chapterId, novelId } = input.scope
          const abort = new AbortController()
          const gate = pausePlan()
          const pending = drawChapterCandidates({ ...input, abortSignal: abort.signal })
          try {
            await gate.reached(pending)
            if (reason === "取消") abort.abort()
            if (reason === "撤销认可") await prisma.storyWorkflow.update({ where: { novelId }, data: { approvals: {} } })
            if (reason === "正文版本变化") await prisma.chapter.update({ where: { id: chapterId }, data: { version: { increment: 1 } } })
            if (reason === "规划版本变化") await prisma.planningDocument.update({ where: { novelId }, data: { version: { increment: 1 } } })
          } finally {
            gate.release()
          }
          const expected = reason === "取消" ? { name: "AbortError" }
            : { code: reason === "撤销认可" ? "STORY_OUTLINE_APPROVAL_REQUIRED" : "VERSION_CONFLICT" }
          await assert.rejects(pending, expected)
          assert.equal(provider.prompts.length, 1)
          assert.match(provider.prompts[0], /^【批次取材】/)
          assert.equal(await prisma.contentCandidate.count({ where: { drawId: input.operationId } }), 0)
        })
      }

      await t.test("757 · 以候选或当前正文为底的改进抽卡沿用原约束", async () => {
        beginCase()
        await select(presetId)
        const ready = await seedDrawReadyChapter({ title: "底稿改进" })
        const scope = { userId: USER, novelId: ready.novelId, chapterId: ready.chapterId }
        const current = "他按住了灯罩，等那声音再响。"
        await prisma.chapter.update({ where: { id: ready.chapterId }, data: { content: current } })
        const input = { scope, expectedVersion: ready.expectedVersion, count: 1 }
        const draw = await drawChapterCandidates({ ...input, operationId: randomUUID() })
        assert.ok(draw.ready)
        const base = draw.result.candidates[0]
        for (const choice of [{ baseCandidateId: base.id }, { baseOnCurrent: true }]) {
          provider.reset()
          const improved = await drawChapterCandidates({ ...input, ...choice, operationId: randomUUID(), feedback: "沿用底稿称呼" })
          assert.ok(improved.ready)
          assert.equal(improved.result.candidates[0].variant, "polish")
          assert.equal(provider.prompts.length, 1)
          const [prompt] = provider.prompts
          assert.deepEqual(provider.systems, [])
          assert.match(prompt, /百万均订的网络小说作家/)
          assert.match(prompt, /写作角度「忠实润色」/)
          assert.match(prompt, /本章目标字数约 800 字/)
          assert.match(prompt, /每拍约250～400字/)
          assert.match(prompt, /300～800字/)
          assert.match(prompt, /【作者改进意见】\n沿用底稿称呼/)
          assert.ok(prompt.includes("】\n" + (choice.baseOnCurrent ? current : base.excerpt) + "\n\n【作者改进意见】"))
          assert.doesNotMatch(prompt, /【叙述声音】/)
        }
      })

      await t.test("764 · 完整正文超出本地模型窗口时不先取材", async () => {
        beginCase()
        provider.setShow("unknown")
        await select(customId)
        const input = await batchInput()
        await assert.rejects(drawChapterCandidates({ ...input, feedback: "作者要求".repeat(12000) }), { code: "MODEL_CONTEXT_OVERFLOW" })
        assert.equal(provider.prompts.length, 0)
      })

      await t.test("764 · 已绑定会话模型的取材和正文都保留原生窗口及授权", async () => {
        beginCase()
        provider.setShow("ollama")
        await select(customId)
        const input = await batchInput()
        const binding = await beginChatRequest(USER, {
          clientRequestId: randomUUID(), novelId: input.scope.novelId, message: "正文抽卡", modelId: customId,
        })
        const execution = scopeFor(binding.conversation, binding.turn, binding.attempt)
        const canRetry = () => false
        const notify = () => assert.fail("不应额外重试")
        const fetch = createNetworkRetryFetch({ fetch: localModelFetch, canRetry, onRetry: notify, nextDelayMs: () => 0 })
        execution.networkRetry = { maxRetries: 1, canRetry, notify, fetch }
        const { model, modelRecord, providerOptions } = await getModelByIdForUser(USER, customId, { fetch })
        execution.resolvedModel = { model, modelRecord, providerOptions }
        resolves.length = 0
        const unregister = registerAttemptAbort(execution.attemptId, new AbortController())
        try {
          const draw = await runInChatExecution(execution, () => drawChapterCandidates(input))
          assert.ok(draw.ready)
          assert.equal(resolves.length, 0)
          assertPlannedBatch(provider, 1)
          for (const request of provider.chatRequests) {
            assert.match(request.url, /\/api\/chat$/)
            assert.equal(JSON.parse(request.body).options.num_ctx, 8192)
          }
        } finally {
          provider.setShow("unknown")
          unregister()
        }
      })

      await t.test("764 · 排队时取消没有发出请求，同号重试仍可取材", async () => {
        beginCase()
        await select(presetId)
        const input = await batchInput()
        const controller = new AbortController()
        const releases = []
        const limit = longTaskQueue.limit
        longTaskQueue.setLimit(8)
        for (let i = 0; i < 8; i++) releases.push(await longTaskQueue.acquire())
        try {
          const pending = drawChapterCandidates({ ...input, abortSignal: controller.signal })
          const rejected = assert.rejects(pending, { name: "AbortError" })
          const deadline = Date.now() + 15000
          while (!longTaskQueue.waiting && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10))
          const waiting = longTaskQueue.waiting
          controller.abort()
          await rejected
          assert.equal(waiting, 1)
          assert.equal(provider.prompts.length, 0)
        } finally {
          for (const release of releases) release()
          longTaskQueue.setLimit(limit)
        }
        assert.ok((await drawChapterCandidates(input)).ready)
        assertPlannedBatch(provider, 1)
      })

      await t.test("764 · 库中已自定义且正文模板内容与内置一致，仍沿用作者模板", async () => {
        beginCase()
        await select(presetId)
        const item = (await localTemplateLibrary.list()).prompts.find(t => t.key === "chapter.generate")!
        const edited = await localTemplateLibrary.updatePrompt(item.id, item.version, { name: "我在用的正文模板" })
        assert.equal(edited.source, "customized")
        assert.equal(edited.content, item.content)
        assert.ok((await drawChapterCandidates(await batchInput())).ready)
        assert.equal(provider.chatRequests.length, 1)
        assert.match(provider.prompts[0], /^你是一位百万均订的网络小说作家/)
      })
    })
  } finally {
    globalThis.fetch = originalFetch
    await service.close().catch(() => undefined)
    await works.close().catch(() => undefined)
    await rm(root, { recursive: true, force: true }).catch(() => undefined)
  }
})
