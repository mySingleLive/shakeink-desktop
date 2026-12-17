/**
 * 正文抽卡模型解析 E2E（真实目标系统验证）。
 *
 * 真实 Workspaces(PGlite) + 真实 ModelRepository/ModelService/ModelGateway + 真实本地 ollama 模型
 * + 真实对话回合作用域（beginChatRequest/scopeFor/route 同款 resolvedModel）
 * + 真实 drawChapterCandidates 工具（写入围栏 / 子代理运行 / 候选落库）。
 *
 * 断言：模型已配置并被选中时，正文抽卡能正常产出候选；全程不产生任何
 * model-required（要求用户再次配置模型）引导，也不以显式 null 请求模型解析。
 *
 * 隔离临时数据根；不读取真实用户数据与密钥。
 * 运行：node --import tsx scripts/verify-chapter-draw-model.ts
 */
import assert from "node:assert/strict"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { randomUUID } from "node:crypto"
import { Workspaces } from "../desktop/service/workspaces"
import { ModelRepository, type ModelDraft } from "../desktop/main/model-repository"
import { ModelService } from "../desktop/main/model-service"
import { ModelGateway } from "../desktop/core/model-authorization"
import { modelFailureNotice } from "../desktop/main/model-guidance"
import { configureModelTransport, localModelFetch } from "../desktop/service/models"
import { prisma, controlPrisma } from "../src/lib/db"
import { beginChatRequest, scopeFor } from "../src/lib/services/chat-turn"
import { registerAttemptAbort } from "../src/lib/local-chat-cancellation"
import { CHAT_LEASE_MS } from "../src/lib/chat-protocol"
import { createAgentTools } from "../src/lib/ai/tools"
import { bindChatTools } from "../src/lib/services/chat-tool-execution"
import { getModelByIdForUser } from "../src/lib/ai/provider"
import { seedDrawReadyChapter } from "../tests/helpers/chapter-draw-fixture"

const USER = "local-author"
const MODEL_NAME = process.env.E2E_MODEL ?? "qwen2.5:0.5b"
const ENDPOINT = process.env.E2E_ENDPOINT ?? "http://127.0.0.1:11434/v1"

const draft: ModelDraft = { name: "本地模型", provider: "custom", protocol: "openai", modelId: MODEL_NAME, endpoint: ENDPOINT, kind: "TEXT", contextWindow: 0, enabled: true, thinkingLevels: [], defaultThinking: "default", apiKey: "" }

const report: Record<string, unknown> = {
  startedAt: new Date().toISOString(),
  node: process.version,
  model: { name: MODEL_NAME, endpoint: ENDPOINT },
  status: "running",
}

async function main() {
  const root = await mkdtemp(join(tmpdir(), "chapter-draw-model-"))
  const works = new Workspaces(join(root, "app"), join(process.cwd(), "prisma/migrations"))
  const protection = { isEncryptionAvailable: () => true, encryptString: (value: string) => Buffer.from(value), decryptString: (value: Buffer) => value.toString() }
  const realFetch = globalThis.fetch
  let repo!: ModelRepository
  const gateway = new ModelGateway({ keyFor: (id, revision) => repo.keyFor(id, revision), fetch: (url, init) => realFetch(url, init) })
  repo = new ModelRepository(join(root, "state.json"), protection, gateway)
  const service = new ModelService(repo, gateway)

  const notices: unknown[] = []
  const resolves: { role?: unknown; intent?: unknown; id?: unknown; ok: boolean }[] = []
  configureModelTransport(async (method, value) => {
    if (method === "model.defaults") return service.defaults() as never
    if (method === "model.resolve") {
      // 与 desktop/main/index.ts:406-408 完全一致：解析失败即向渲染端发送 model-required 引导
      try {
        const model = await service.resolve(value)
        resolves.push({ role: (value as { role?: unknown })?.role, intent: (value as { intent?: unknown })?.intent, id: (value as { id?: unknown })?.id, ok: true })
        return model as never
      } catch (error) {
        const notice = modelFailureNotice(error, value)
        if (notice) notices.push(notice)
        resolves.push({ role: (value as { role?: unknown })?.role, intent: (value as { intent?: unknown })?.intent, id: (value as { id?: unknown })?.id, ok: false })
        throw error
      }
    }
    if (method === "model.start") return service.start(value) as never
    if (method === "model.read") return service.read(value) as never
    if (method === "model.cancel") return service.cancel(value) as never
    if (method === "model.assert") return service.assertAuthorization(value) as never
    throw new Error("Unexpected main call: " + method)
  })

  const originalFetch = globalThis.fetch
  let unregister: (() => void) | undefined
  let heartbeat: ReturnType<typeof setInterval> | undefined
  try {
    globalThis.fetch = localModelFetch
    await works.initialize()
    let state = await repo.saveModel(0, draft)
    const modelId = state.models[0]!.id
    state.settings.agent.textModelId = modelId
    state.settings.agent.reviewModelId = modelId
    state = await repo.updateSettings(state.revision, state.settings)
    report.configuredModelId = modelId

    await works.runWithGlobal("inbox", async () => {
      // 夹具：叙事卡 ready、资料齐备、章纲已评审并经作者认可（与集成用例共用同一份）
      const ready = await seedDrawReadyChapter({ title: "抽卡验证作品" })

      // 真实对话回合：作者已配置并在会话中选中模型
      const binding = await beginChatRequest(USER, { clientRequestId: randomUUID(), novelId: ready.novelId, message: "正文抽卡（第二章 矿洞异响）", modelId })
      const execution = { ...scopeFor(binding.conversation, binding.turn, binding.attempt), progress: () => {} }
      assert.equal(execution.taskDefaults?.textModelId, modelId, "本轮任务必须携带所选模型")
      const resolved = await getModelByIdForUser(USER, execution.taskDefaults!.textModelId!, { conversationId: binding.conversation.id })
      execution.resolvedModel = { model: resolved.model, modelRecord: resolved.modelRecord, providerOptions: resolved.providerOptions }
      report.runtime = resolved.runtime ? { kind: resolved.runtime.kind, native: resolved.runtime.native, contextWindow: resolved.runtime.contextWindow } : null

      const controller = new AbortController()
      unregister = registerAttemptAbort(execution.attemptId, controller)
      heartbeat = setInterval(() => {
        void controlPrisma.conversation.updateMany({ where: { id: execution.conversationId, activeAttemptId: execution.attemptId }, data: { leaseExpiresAt: new Date(Date.now() + CHAT_LEASE_MS) } }).catch(() => undefined)
      }, 15_000)

      const tools = bindChatTools(createAgentTools({ userId: USER, novelId: ready.novelId, conversationId: binding.conversation.id }), () => execution)
      const draw = tools.drawChapterCandidates as unknown as { execute: (input: unknown, options: { toolCallId: string }) => Promise<Record<string, unknown>> }
      const startedAt = Date.now()
      const output = await draw.execute({ chapterId: ready.chapterId, expectedVersion: ready.expectedVersion }, { toolCallId: randomUUID() })
      const durationMs = Date.now() - startedAt

      const result = (output.draw ?? null) as { drawId?: string; candidates?: { id: string; label: string; wordCount: number; status: string }[]; failures?: unknown[] } | null
      report.tool = { ok: output.ok, message: output.message, committed: output.committed, durationMs }
      report.draw = result ? { drawId: result.drawId, candidates: result.candidates?.map(candidate => ({ label: candidate.label, wordCount: candidate.wordCount, status: candidate.status })), failures: result.failures } : null
      report.notices = notices
      report.resolves = resolves

      // ---------- 断言 ----------
      assert.equal(output.ok, true, `抽卡工具必须成功，实际：${String(output.message)}`)
      assert.ok(result && Array.isArray(result.candidates), "必须返回抽卡结果")
      assert.equal(result!.candidates!.length, 3, "默认一次抽 3 份候选")
      assert.ok(result!.candidates!.every(candidate => candidate.wordCount > 0), "每份候选都必须有实际正文（空候选不算正常抽卡）")
      assert.deepEqual(result!.failures ?? [], [], "不得有生成失败的角度")
      assert.equal(output.committed, false, "候选不得自动采用")
      assert.deepEqual(notices, [], "已配置并选中模型时不得弹出任何要求配置模型的引导")
      assert.equal(resolves.filter(call => call.id === null).length, 0, "不得以显式 null 请求模型解析")

      const rows = await prisma.contentCandidate.findMany({ where: { userId: USER, novelId: ready.novelId, chapterId: ready.chapterId, drawId: result!.drawId }, select: { id: true, variant: true, status: true } })
      assert.ok(rows.length >= 1, "候选必须真实落库")
      const run = await prisma.subAgentRun.findFirstOrThrow({ where: { novelId: ready.novelId, agentKind: "writer" }, orderBy: { createdAt: "desc" }, select: { status: true } })
      assert.equal(run.status, "done", "写手子代理运行必须完成")
      const audit = await prisma.chatToolExecution.findFirstOrThrow({ where: { turnId: binding.turn.id, toolName: "drawChapterCandidates" }, select: { status: true } })
      assert.equal(audit.status, "succeeded", "工具执行审计必须成功")
      const after = await prisma.chapter.findUniqueOrThrow({ where: { id: ready.chapterId }, select: { content: true } })
      assert.equal(after.content, "", "抽卡不得写入正文")

      report.status = "passed"
      report.evidence = { candidates: rows.length, subAgentRun: run.status, toolAudit: audit.status, chapterContentUntouched: after.content === "" }
    })
  } catch (error) {
    report.status = "failed"
    report.error = { name: error instanceof Error ? error.name : "Unknown", message: error instanceof Error ? error.message : String(error) }
    report.notices = notices
    report.resolves = resolves
    throw error
  } finally {
    if (heartbeat) clearInterval(heartbeat)
    unregister?.()
    globalThis.fetch = originalFetch
    await service.close().catch(() => undefined)
    await works.close().catch(() => undefined)
    await rm(root, { recursive: true, force: true }).catch(() => undefined)
    report.finishedAt = new Date().toISOString()
    console.log(JSON.stringify(report, null, 2))
  }
}

main().catch(() => { process.exitCode = 1 })
