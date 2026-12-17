/**
 * 「选了正文抽卡就立刻抽卡」E2E：进程内驱动真实 POST /api/chat（无 HTTP 监听）+ 真实工具执行 + 真实抽卡。
 *
 * 夹具供应商按脚本让模型：第 1 步先调用 askUserQuestion（模拟「先问下一步」）、第 2 步调用 drawChapterCandidates、
 * 第 3 步调用 askUserQuestion 请作者选稿。断言服务端闸门与选稿纪律：
 * 1) 第 1 次对话请求下发的工具集不含被拦工具、含 drawChapterCandidates，且系统提示/末条用户消息带闸门指令与精确参数；
 * 2) 抽卡前的问答不会产生交互、也不会有成功的 askUserQuestion 审计行；
 * 3) 抽卡成功且 3 份候选均有正文；
 * 4) 抽卡后的选稿问答生效：回合 waiting_user，交互载荷带 drawRedraw（证明是选稿面板，不是「下一步怎么走」）；
 * 5) 章节正文未被写入。
 *
 * 夹具供应商响应不代表真实模型；执行层兜底（WRITING_DRAW_REQUIRED）由 tests/integration/writing-draw-gate.test.ts 覆盖。
 * 运行：node --import tsx scripts/verify-writing-draw-flow.ts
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
import { configureModelTransport, localModelFetch } from "../desktop/service/models"
import { prisma } from "../src/lib/db"
import { POST } from "../desktop/handlers/chat/route"
import { seedDrawReadyChapter } from "../tests/helpers/chapter-draw-fixture"

const USER = "local-author"
const report: Record<string, unknown> = { startedAt: new Date().toISOString(), node: process.version, status: "running" }

function toolCallResponse(name: string, args: unknown, model: string) {
  const header = { id: "fixture", object: "chat.completion.chunk", created: 1, model }
  // 与仓库既有可用夹具一致：角色块 → 工具调用块 → 结束块（工具调用单独成块）
  const chunks = [
    { ...header, choices: [{ index: 0, delta: { role: "assistant", content: "" }, finish_reason: null }] },
    { ...header, choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: `call_${name}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] }, finish_reason: null }] },
    { ...header, choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }], usage: { prompt_tokens: 32, completion_tokens: 16, total_tokens: 48 } },
  ]
  return new Response(chunks.map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join("") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } })
}

function textResponse(model: string) {
  const chunks = [
    { id: "fixture", created: 1, model, choices: [{ index: 0, delta: { role: "assistant", content: "矿洞深处，灯火摇晃，石壁后传来规律的敲击声。" }, finish_reason: null }] },
    { id: "fixture", created: 1, model, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 } },
  ]
  return new Response(chunks.map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join("") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } })
}

async function main() {
  const root = await mkdtemp(join(tmpdir(), "writing-draw-flow-"))
  const works = new Workspaces(join(root, "app"), join(process.cwd(), "prisma/migrations"))
  const protection = { isEncryptionAvailable: () => true, encryptString: (value: string) => Buffer.from(value), decryptString: (value: Buffer) => value.toString() }
  let repo!: ModelRepository
  let chatRequests = 0
  const chatBodies: { tools: string[]; text: string }[] = []
  let drawArgs: { chapterId: string; expectedVersion: number } | null = null
  let noteMissing = false
  const gateway = new ModelGateway({ keyFor: (id, revision) => repo.keyFor(id, revision), fetch: async (url, init) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as { model?: string; tools?: { function?: { name?: string } }[]; messages?: { role?: string; content?: unknown }[] }
    const model = body.model ?? "fixture"
    if (Array.isArray(body.tools)) {
      chatRequests += 1
      // 用消息原文（不是 JSON.stringify）匹配：闸门指令里的参数 JSON 需要保持未转义形态
      const text = (body.messages ?? []).map(message => typeof message.content === "string" ? message.content : JSON.stringify(message.content ?? "")).join("\n")
      chatBodies.push({ tools: body.tools.map(tool => String(tool.function?.name ?? "")), text })
      if (chatRequests === 1) {
        // 模型按闸门指令直接抽卡；参数取自服务端下发的闸门指令（证明指令带精确参数）
        const matched = text.match(/\{"chapterId":"([^"]+)","expectedVersion":(\d+)\}/)
        if (!matched) { noteMissing = true; return textResponse(model) }
        drawArgs = { chapterId: matched[1]!, expectedVersion: Number(matched[2]) }
        return toolCallResponse("drawChapterCandidates", drawArgs, model)
      }
      if (chatRequests === 2) return toolCallResponse("askUserQuestion", { questions: [{ question: "三份候选稿已抽出，你选哪一张？", options: ["采用第一张", "以第一张为底稿改进"] }] }, model)
      return textResponse(model)
    }
    return textResponse(model)
  } })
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
  let sseText = ""
  try {
    globalThis.fetch = localModelFetch
    await works.initialize()
    // 预设供应商（非本地模型）：避免本地模型的静默截断保护对夹具 token 数误判
    const draft: ModelDraft = { name: "预设模型", provider: "deepseek", protocol: "openai", modelId: "fixture-chat", endpoint: "https://fixture.invalid/v1", kind: "TEXT", contextWindow: 128000, enabled: true, thinkingLevels: [], defaultThinking: "default", apiKey: "fixture-main-only-key" }
    let state = await repo.saveModel(0, draft)
    const modelId = state.models[0]!.id
    state.settings.agent.textModelId = modelId
    state.settings.agent.reviewModelId = modelId
    state = await repo.updateSettings(state.revision, state.settings)

    await works.runWithGlobal("inbox", async () => {
      const ready = await seedDrawReadyChapter({ title: "抽卡流程验证作品" })
      const response = await POST(new Request("https://local.invalid/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          clientRequestId: randomUUID(),
          novelId: ready.novelId,
          message: "正文抽卡（第二章 矿洞异响）",
          modelId,
          action: { kind: "storyTask", task: "writing", targetKey: `chapter-outline:${ready.chapterId}`, wordCount: 800 },
        }),
      }))
      const sse = await response.text()
      sseText = sse
      const turn = await prisma.chatTurn.findFirstOrThrow({ where: { conversation: { novelId: ready.novelId } }, orderBy: { createdAt: "desc" }, select: { id: true, status: true, interaction: true } })
      const audits = await prisma.chatToolExecution.findMany({ where: { turnId: turn.id }, orderBy: { createdAt: "asc" }, select: { toolName: true, status: true, output: true } })
      const candidates = await prisma.contentCandidate.findMany({ where: { userId: USER, novelId: ready.novelId, chapterId: ready.chapterId, drawId: { not: null } }, select: { id: true, drawId: true, status: true, content: true } })
      const chapter = await prisma.chapter.findUniqueOrThrow({ where: { id: ready.chapterId }, select: { content: true } })
      const interaction = turn.interaction as { kind?: string; state?: string; payload?: { drawRedraw?: { drawId?: string; chapterId?: string } } } | null

      report.turn = { status: turn.status, chatRequests, tools: chatBodies.map(body => body.tools) }
      report.audits = audits.map(audit => ({ tool: audit.toolName, status: audit.status }))
      report.candidates = candidates.map(candidate => ({ id: candidate.id, drawId: candidate.drawId, status: candidate.status, words: candidate.content.length }))
      report.interaction = interaction ? { kind: interaction.kind, state: interaction.state, drawRedraw: interaction.payload?.drawRedraw ?? null } : null

      // ① 首轮下发的工具集与闸门指令
      assert.ok(chatBodies.length >= 1, "至少一次对话请求")
      const first = chatBodies[0]!
      assert.deepEqual(first.tools, ["drawChapterCandidates"], "首轮必须只下发抽卡工具")
      for (const blocked of ["askUserQuestion", "completeStoryTask", "requestStoryApproval", "generateChapterContent", "writeChapterContent", "improveChapterContent", "generateStoryChapters"]) {
        assert.equal(first.tools.includes(blocked), false, `首轮不应下发被拦工具：${blocked}`)
      }
      assert.ok(first.text.includes("本轮唯一动作：立刻抽卡"), "首轮必须带闸门指令")
      assert.ok(first.text.includes(ready.chapterId) && first.text.includes(String(ready.expectedVersion)), "闸门指令必须带精确章节与版本")

      // ② 抽卡必须真实执行，且抽卡前没有任何问答审计行
      const drawAudit = audits.find(audit => audit.toolName === "drawChapterCandidates")
      assert.ok(drawAudit, "必须真的调用了抽卡")
      const askAudits = audits.filter(audit => audit.toolName === "askUserQuestion")
      assert.ok(askAudits.every(audit => audits.indexOf(audit) > audits.indexOf(drawAudit!)), "抽卡前不得出现任何问答")

      // ③ 抽卡成功且候选有正文
      assert.equal(candidates.length, 3, "默认一次抽 3 份候选")
      assert.ok(candidates.every(candidate => candidate.content.trim().length > 0), "每份候选都必须有实际正文")
      assert.equal((drawAudit!.output as { ok?: boolean }).ok, true)

      // ④ 抽卡后的选稿问答生效，且是选稿面板（带 drawRedraw）
      assert.equal(turn.status, "waiting_user")
      assert.equal(interaction?.kind, "question")
      assert.ok(interaction?.payload?.drawRedraw?.drawId, "选稿问答必须带 drawRedraw")
      assert.equal(interaction?.payload?.drawRedraw?.chapterId, ready.chapterId)
      assert.equal(interaction?.payload?.drawRedraw?.drawId, candidates[0]!.drawId)

      // ⑤ 正文未被写入
      assert.equal(chapter.content, "", "抽卡不得写入正文")

      report.status = "passed"
      report.sseHasGateCode = sse.includes("WRITING_DRAW_REQUIRED")
      report.sseHead = sse.slice(0, 1500)
      report.sseTypes = sse.split("\n\n").filter(Boolean).map(part => { try { const event = JSON.parse(part.slice(6)) as { type?: string; toolName?: string; errorText?: string; code?: string }; return [event.type, event.toolName, event.code, event.errorText].filter(Boolean).join("/") } catch { return part.slice(0, 40) } })
    })
  } catch (error) {
    report.status = "failed"
    report.error = { name: error instanceof Error ? error.name : "Unknown", message: error instanceof Error ? error.message : String(error) }
    report.sseHead = sseText.slice(0, 1500)
    report.sseTypes = sseText.split("\n\n").filter(Boolean).map(part => { try { const event = JSON.parse(part.slice(6)) as { type?: string; toolName?: string; errorText?: string; code?: string }; return [event.type, event.toolName, event.code, event.errorText].filter(Boolean).join("/") } catch { return part.slice(0, 40) } })
    throw error
  } finally {
    globalThis.fetch = originalFetch
    await service.close().catch(() => undefined)
    await works.close().catch(() => undefined)
    await rm(root, { recursive: true, force: true }).catch(() => undefined)
    report.finishedAt = new Date().toISOString()
    console.log(JSON.stringify(report, null, 2))
  }
}

main().catch(() => { process.exitCode = 1 })
