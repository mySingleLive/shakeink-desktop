/**
 * 621 E2E：真实对话路由 + 真实数据库 + 真实 ollama，自动走小说创作流程。
 * 自动应答问答面板（选第一个选项），逐轮记录工具调用与失败点，直到流程走通或达到轮数上限。
 */
import { mkdtemp, rm, mkdir, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { randomUUID } from "node:crypto"
import { Workspaces } from "../desktop/service/workspaces"
import { ModelRepository } from "../desktop/main/model-repository"
import { ModelService } from "../desktop/main/model-service"
import { ModelGateway } from "../desktop/core/model-authorization"
import { configureModelTransport, localModelFetch } from "../desktop/service/models"
import { runWithNewTaskDefaults } from "../desktop/service/task-defaults"
import { prisma } from "../src/lib/db"
import { PROMPT_TEMPLATES } from "../prisma/seed-templates"
import { POST } from "../desktop/handlers/chat/route"

const MAX_TURNS = Number(process.env.E2E_MAX_TURNS ?? 12)
const AUTHOR_MESSAGE = process.env.E2E_MESSAGE ?? "创作一本新的小说，背景是中式玄幻架构世界观，主角无意中被元婴老怪夺舍，但没有成功，主角没有失去意识，但元婴老怪的元婴却被困于主角体内，主角则利用元婴来学习和吸收功法，快速成长"

interface TurnReport { turn: number; message: string; tools: { name: string; ok: boolean; detail?: string }[]; text: string; error?: string; interaction?: string; ms: number }

function parseSse(body: string): Record<string, unknown>[] {
  return body.split("\n\n").filter(Boolean).map(part => part.trim()).filter(part => part.startsWith("data: "))
    .map(part => part.slice(6)).filter(payload => payload !== "[DONE]").map(payload => { try { return JSON.parse(payload) as Record<string, unknown> } catch { return { type: "unparsed", raw: payload.slice(0, 200) } } })
}

async function main() {
  const root = await mkdtemp(join(tmpdir(), "lsm-e2e-"))
  const works = new Workspaces(join(root, "app"), join(process.cwd(), "prisma/migrations"))
  const protection = { isEncryptionAvailable: () => true, encryptString: (v: string) => Buffer.from(v), decryptString: (v: Buffer) => v.toString() }
  let repo!: ModelRepository
  // 网关必须用真实网络出口；worker 侧的 SDK 才走 localModelFetch（两者同进程，必须先捕获真实 fetch）。
  const realFetch = globalThis.fetch
  const gateway = new ModelGateway({ keyFor: (id, rev) => repo.keyFor(id, rev), fetch: (url, init) => realFetch(url, init) })
  repo = new ModelRepository(join(root, "state.json"), protection, gateway)
  const service = new ModelService(repo, gateway)
  configureModelTransport(async (method: string, value?: unknown) => {
    if (method === "model.defaults") return service.defaults() as never
    if (method === "model.resolve") return service.resolve(value) as never
    if (method === "model.start") return service.start(value) as never
    if (method === "model.read") return service.read(value) as never
    if (method === "model.cancel") return service.cancel(value) as never
    if (method === "model.assert") return service.assertAuthorization(value) as never
    throw new Error("Unexpected main call: " + method)
  })
  const originalFetch = globalThis.fetch
  const turns: TurnReport[] = []
  const milestones: string[] = []
  try {
    globalThis.fetch = localModelFetch
    await works.initialize()
    let state = await repo.saveModel(0, { name: "Ollama", provider: "custom", protocol: "openai", modelId: "qwen2.5:0.5b", endpoint: "http://127.0.0.1:11434/v1", kind: "TEXT", contextWindow: 0, enabled: true, thinkingLevels: [], defaultThinking: "default", apiKey: "" })
    const modelId = state.models[0]!.id
    state.settings.agent.textModelId = modelId
    state.settings.agent.reviewModelId = modelId
    state = await repo.updateSettings(state.revision, state.settings)
    await works.runWithGlobal("inbox", () => runWithNewTaskDefaults(async () => {
      for (const template of PROMPT_TEMPLATES) await prisma.promptTemplate.create({ data: { ...template, version: 1, enabled: true } })
      // 建书（startNovelFromChat）需要受信窗口里选作品目录，E2E 无法自动完成；
      // 这里预建作品并让会话直接关联，专注验证真正的创作流程（简报→主题→角色/世界→剧情→大纲）。
      const novel = await prisma.novel.create({ data: { title: "E2E 验证作品", userId: "local-author" } })
      let conversationId: string | undefined
      let pending: { turnId: string; id: string; revision: number; action: "answer" | "approve"; answer: string } | undefined
      for (let turn = 1; turn <= MAX_TURNS; turn++) {
        const started = Date.now()
        const body: Record<string, unknown> = { clientRequestId: randomUUID(), mode: "standard", ...(conversationId ? { conversationId } : { novelId: novel.id }) }
        if (pending) { body.interaction = { turnId: pending.turnId, id: pending.id, revision: pending.revision, action: pending.action }; body.message = pending.answer }
        else body.message = turn === 1 ? AUTHOR_MESSAGE : "继续推进创作流程，按当前环节完成下一步实际写入。"
        const response = await POST(new Request("https://local.invalid/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }))
        conversationId = response.headers.get("x-conversation-id") ?? conversationId
        const turnId = response.headers.get("x-turn-id") ?? ""
        const rawBody = await response.text()
        const events = parseSse(rawBody)
        if (response.status !== 200 || !events.length) { console.log(`T${turn} HTTP ${response.status} body=${rawBody.slice(0, 300)}`); turns.push({ turn, message: String(body.message).slice(0, 60), tools: [], text: "", error: `HTTP_${response.status}`, ms: Date.now() - started }); break }
        const report: TurnReport = { turn, message: String(body.message).slice(0, 60), tools: [], text: "", ms: 0 }
        let rawDeltas = ""
        const calls = new Map<string, string>()
        pending = undefined
        for (const event of events) {
          const type = String(event.type ?? "")
          if (type === "tool-input-available" || type === "tool-input-start") calls.set(String(event.toolCallId), String(event.toolName))
          if (type === "tool-input-delta") rawDeltas += String(event.delta ?? "")
          if (type === "tool-input-available") rawDeltas = JSON.stringify(event.input ?? null)
          if (type === "tool-output-available") {
            const name = calls.get(String(event.toolCallId)) ?? "?"
            const output = event.output as { ok?: boolean; message?: string; code?: string } | undefined
            report.tools.push({ name, ok: output?.ok !== false, detail: output?.ok === false ? String(output.message ?? output.code ?? "") : undefined })
            if (output?.ok !== false && !milestones.includes(name)) milestones.push(name)
          }
          if (type === "tool-output-error") report.tools.push({ name: calls.get(String(event.toolCallId)) ?? "?", ok: false, detail: String(event.errorText ?? "") })
          if (type === "tool-input-error") report.tools.push({ name: String(event.toolName ?? "?"), ok: false, detail: `TOOL_INPUT_INVALID raw=${JSON.stringify(event.input ?? null).slice(0, 300)} deltas=${rawDeltas.slice(0, 300)} text=${report.text.slice(-120)}` })
          if (type === "text-delta") report.text += String(event.delta ?? "")
          if (type === "data-chat-error") report.error = String((event.data as { code?: string } | undefined)?.code ?? "CHAT_ERROR")
          if (type === "error") report.error = report.error ?? String(event.errorText ?? "")
          if (type === "data-interaction") {
            const interaction = event.data as { id?: string; revision?: number; payload?: { questions?: { options?: unknown[] }[]; storyApproval?: unknown; contentApproval?: unknown } }
            const questions = interaction.payload?.questions ?? []
            const answer = questions.map(q => Array.isArray(q.options) && q.options.length ? String(q.options[0]) : "").filter(Boolean).join("；")
            // 应用对这类问答只接受 answer；approve 会 409 交互动作不匹配。
            pending = { turnId, id: String(interaction.id ?? ""), revision: Number(interaction.revision ?? 1), action: "answer", answer: answer || "认可这一版，继续" }
            report.interaction = answer.slice(0, 80)
          }
        }
        report.ms = Date.now() - started
        turns.push(report)
        console.log(`T${turn} tools=${JSON.stringify(report.tools.map(t => t.name + (t.ok ? "" : "✗")))} err=${report.error ?? "-"} interaction=${report.interaction ?? "-"} ${report.ms}ms`)
        if (report.error && !pending) break
      }
    }))
  } finally {
    globalThis.fetch = originalFetch
    await service.close(); await works.close(); await rm(root, { recursive: true, force: true })
  }
  const report = { generatedAt: new Date().toISOString(), model: "qwen2.5:0.5b", maxTurns: MAX_TURNS, milestones, turns }
  await mkdir("docs/evidence/621-local-small-model-evidence", { recursive: true })
  await writeFile("docs/evidence/621-local-small-model-evidence/novel-flow-e2e.json", JSON.stringify(report, null, 2) + "\n")
  console.log("MILESTONES:", JSON.stringify(milestones))
  console.log("FAILED_TOOLS:", JSON.stringify(turns.flatMap(t => t.tools.filter(x => !x.ok).map(x => ({ turn: t.turn, tool: x.name, detail: (x.detail ?? "").slice(0, 120) })))))
}
main().catch(error => { console.error("E2E_ERROR", error); process.exit(1) })
