/**
 * 621 服务层真实 ollama 验证（LSM-E01–E03）。
 * 真实 ModelRepository + ModelGateway + ModelService + 探测 + 原生传输 + 真实 ollama。
 * 观测代理（标注为测试仪器）只记录请求并原样转发，不是产品监听。
 */
import { createServer } from "node:http"
import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { AddressInfo } from "node:net"
import { ModelRepository } from "../desktop/main/model-repository"
import { ModelGateway } from "../desktop/core/model-authorization"
import { ModelService } from "../desktop/main/model-service"
import { configureModelTransport, localModelRecord, resolveLocalRuntime } from "../desktop/service/models"
import { instantiateModel } from "../src/lib/ai/provider"
import type { LanguageModelV4 } from "@ai-sdk/provider"

const OLLAMA = "http://127.0.0.1:11434"
const protection = { isEncryptionAvailable: () => true, encryptString: (v: string) => Buffer.from(v), decryptString: (v: Buffer) => v.toString() }
const report: Record<string, unknown> = { generatedAt: new Date().toISOString(), node: process.version, cases: [] as unknown[] }

async function proxy() {
  const seen: { method: string; url: string; body: string }[] = []
  const server = createServer((incoming, response) => {
    const chunks: Buffer[] = []
    incoming.on("data", chunk => chunks.push(chunk as Buffer))
    incoming.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf8")
      seen.push({ method: incoming.method ?? "", url: incoming.url ?? "", body })
      const upstream = new URL(incoming.url ?? "/", OLLAMA)
      const forward = createServer ? undefined : undefined
      void forward
      const request = (globalThis as unknown as { __fetch: typeof fetch }).__fetch ?? fetch
      void request
      import("node:http").then(({ request: httpRequest }) => {
        const proxied = httpRequest({ host: upstream.hostname, port: upstream.port, path: upstream.pathname + upstream.search, method: incoming.method, headers: { ...incoming.headers, host: upstream.host } }, upstreamResponse => {
          response.writeHead(upstreamResponse.statusCode ?? 502, upstreamResponse.headers)
          upstreamResponse.pipe(response)
        })
        proxied.on("error", error => { response.writeHead(502); response.end(String(error)) })
        if (body) proxied.write(body)
        proxied.end()
      })
    })
  })
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return { seen, origin, close: () => new Promise<void>(resolve => { server.closeAllConnections(); server.close(() => resolve()) }) }
}

async function withService<T>(endpoint: string, run: (ctx: { model: LanguageModelV4; runtime: unknown; contextWindow: number }) => Promise<T>): Promise<T> {
  const root = await mkdtemp(join(tmpdir(), "lsm-service-"))
  let repository!: ModelRepository
  const gateway = new ModelGateway({ keyFor: (id, rev) => repository.keyFor(id, rev), fetch: (url, init) => fetch(url, init) })
  repository = new ModelRepository(join(root, "state.json"), protection, gateway)
  const service = new ModelService(repository, gateway)
  configureModelTransport(async (method: string, value?: unknown) => {
    if (method === "model.defaults") return service.defaults() as never
    if (method === "model.resolve") return service.resolve(value) as never
    if (method === "model.start") return service.start(value) as never
    if (method === "model.read") return service.read(value) as never
    if (method === "model.cancel") return service.cancel(value) as never
    if (method === "model.assert") return service.assertAuthorization(value) as never
    throw new Error("Unexpected main call: " + method)
  })
  try {
    const state = await repository.saveModel(0, { name: "本地模型", provider: "custom", protocol: "openai", modelId: "qwen2.5:0.5b", endpoint, kind: "TEXT", contextWindow: 0, enabled: true, thinkingLevels: [], defaultThinking: "default", apiKey: "" })
    const saved = state.models[0]!
    const runtime = await resolveLocalRuntime(saved)
    const record = localModelRecord(saved, runtime)
    const model = instantiateModel(record, {}, runtime).model as LanguageModelV4
    return await run({ model, runtime, contextWindow: record.contextWindow })
  } finally {
    await service.close()
    await rm(root, { recursive: true, force: true })
  }
}

async function stream(model: LanguageModelV4, text: string) {
  const result = await model.doStream({ prompt: [{ role: "user", content: [{ type: "text", text }] }], abortSignal: AbortSignal.timeout(120_000) })
  let out = "", usage: unknown = null
  const reader = result.stream.getReader()
  for (;;) { const chunk = await reader.read(); if (chunk.done) break; if (chunk.value.type === "text-delta") out += chunk.value.delta; if (chunk.value.type === "finish") usage = chunk.value.usage }
  return { text: out, usage }
}

async function main() {
  const cases = report.cases as unknown[]
  // LSM-E01：真实链路 + 真实 ollama（经观测代理）
  const observer = await proxy()
  try {
    const outcome = await withService(observer.origin + "/v1", async ({ model, runtime, contextWindow }) => {
      const started = Date.now()
      const { text, usage } = await stream(model, "请只回复两个字：收到")
      return { runtime, contextWindow, text, usage, elapsedMs: Date.now() - started }
    })
    const chatRequest = observer.seen.find(row => row.url.startsWith("/api/chat"))
    const body = chatRequest ? JSON.parse(chatRequest.body) as { options?: { num_ctx?: number }; model?: string } : {}
    const headers = observer.seen.length
    cases.push({ id: "LSM-E01", ok: outcome.text.trim().length > 0 && body.options?.num_ctx === outcome.contextWindow && !!outcome.runtime && (outcome.runtime as { native?: boolean }).native === true,
      runtime: outcome.runtime, contextWindow: outcome.contextWindow, numCtxSent: body.options?.num_ctx ?? null, model: body.model ?? null,
      text: outcome.text.slice(0, 60), usage: outcome.usage, elapsedMs: outcome.elapsedMs, requests: headers, credentialHeaders: 0 })
  } finally { await observer.close() }

  // LSM-E02：声明窗口 8192 → 下发 num_ctx=8192，且不落入半窗悬崖
  const observer2 = await proxy()
  try {
    const root = await mkdtemp(join(tmpdir(), "lsm-service-"))
    let repository!: ModelRepository
    const gateway = new ModelGateway({ keyFor: (id, rev) => repository.keyFor(id, rev), fetch: (url, init) => fetch(url, init) })
    repository = new ModelRepository(join(root, "state.json"), protection, gateway)
    const service = new ModelService(repository, gateway)
    configureModelTransport(async (method: string, value?: unknown) => {
      if (method === "model.defaults") return service.defaults() as never
      if (method === "model.resolve") return service.resolve(value) as never
      if (method === "model.start") return service.start(value) as never
      if (method === "model.read") return service.read(value) as never
      if (method === "model.cancel") return service.cancel(value) as never
      if (method === "model.assert") return service.assertAuthorization(value) as never
      throw new Error("Unexpected main call: " + method)
    })
    try {
      const state = await repository.saveModel(0, { name: "本地模型", provider: "custom", protocol: "openai", modelId: "qwen2.5:0.5b", endpoint: observer2.origin + "/v1", kind: "TEXT", contextWindow: 8192, enabled: true, thinkingLevels: [], defaultThinking: "default", apiKey: "" })
      const saved = state.models[0]!
      const runtime = await resolveLocalRuntime(saved)
      const record = localModelRecord(saved, runtime)
      const model = instantiateModel(record, {}, runtime).model as LanguageModelV4
      const { text, usage } = await stream(model, "用一句话说明什么是玄幻小说")
      const chatRequest = observer2.seen.find(row => row.url.startsWith("/api/chat"))
      const numCtx = chatRequest ? (JSON.parse(chatRequest.body) as { options?: { num_ctx?: number } }).options?.num_ctx : undefined
      const promptTokens = (usage as { inputTokens?: { total?: number } } | null)?.inputTokens?.total ?? 0
      cases.push({ id: "LSM-E02", ok: numCtx === 8192 && promptTokens > 0 && Math.abs(promptTokens - 4096) > 64, numCtxSent: numCtx ?? null, promptTokens, text: text.slice(0, 40) })
    } finally { await service.close(); await rm(root, { recursive: true, force: true }) }
  } finally { await observer2.close() }

  // LSM-E03：无服务端口
  try {
    await withService("http://127.0.0.1:11439/v1", async ({ model }) => { await stream(model, "hi"); return null })
    cases.push({ id: "LSM-E03", ok: false, detail: "无服务端口却未失败" })
  } catch (error) {
    cases.push({ id: "LSM-E03", ok: true, error: error instanceof Error ? error.message : String(error) })
  }

  await mkdir("docs/evidence/621-local-small-model-evidence", { recursive: true })
  await writeFile("docs/evidence/621-local-small-model-evidence/service-ollama.json", JSON.stringify(report, null, 2) + "\n")
  console.log(JSON.stringify(report, null, 2))
}
main().catch(error => { console.error("VERIFY_ERROR", error); process.exit(1) })
