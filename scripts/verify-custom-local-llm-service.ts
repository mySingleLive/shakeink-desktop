/** docs/620 real-target check: the real main-process model chain against a real local ollama
 * endpoint over http with no Key. Vault protection here is a fixture, not real safeStorage; the real
 * safeStorage path is covered by scripts/verify-custom-local-llm.mjs. No response bodies in the report. */
import assert from "node:assert/strict"
import { createHash, randomUUID } from "node:crypto"
import { createServer, request as httpRequest, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import type { LanguageModelV4, LanguageModelV4StreamPart } from "@ai-sdk/provider"
import { ModelRepository, type ModelDraft } from "../desktop/main/model-repository"
import { ModelGateway, ModelAuthorizationError } from "../desktop/core/model-authorization"
import { ModelService } from "../desktop/main/model-service"
import { ModelConfigurationService } from "../desktop/main/model-configuration"
import { configureModelTransport, localModelRecord } from "../desktop/service/models"
import { instantiateModel } from "../src/lib/ai/provider"

const origin = process.argv.find(value => value.startsWith("--endpoint="))?.slice(10) ?? "http://127.0.0.1:11434"
const modelId = process.argv.find(value => value.startsWith("--model="))?.slice(8) ?? "qwen2.5:0.5b"
const reportPath = resolve("docs/evidence/620-custom-local-llm-evidence/service-ollama.json")
const protection = { isEncryptionAvailable: () => true, encryptString: (value: string) => Buffer.from(value), decryptString: (value: Buffer) => value.toString() }
const prompt = [{ role: "user" as const, content: [{ type: "text" as const, text: "请只回复 OK" }] }]
const report = { status: "running", startedAt: new Date().toISOString(), scope: "Real ModelRepository/ModelGateway/ModelService/ModelConfigurationService/SDK chain against a real local ollama endpoint over http with no Key.", endpoint: origin, modelId, checks: [], limitations: ["Vault protection is a fixture; real safeStorage is verified by the Electron run.", "The observation proxy is test instrumentation on loopback, not a product listener."] }

async function readText(stream: ReadableStream<LanguageModelV4StreamPart>) {
  const reader = stream.getReader(); let text = ""
  for (;;) { const chunk = await reader.read(); if (chunk.done) break; if (chunk.value.type === "text-delta") text += chunk.value.delta }
  return text
}
function findCode(error: unknown): string | undefined {
  for (let current = error; current && typeof current === "object"; current = (current as { cause?: unknown }).cause) if (current instanceof ModelAuthorizationError) return current.code
  return undefined
}
async function observationProxy(target: { host: string; port: number }) {
  const seen: { path: string; authorization?: string; apiKey?: string }[] = []
  const server = createServer((incoming, response: ServerResponse) => {
    seen.push({ path: incoming.url ?? "", authorization: incoming.headers.authorization, apiKey: incoming.headers["x-api-key"] as string | undefined })
    const forwarded = httpRequest({ host: target.host, port: target.port, path: incoming.url, method: incoming.method, headers: { ...incoming.headers, host: `${target.host}:${target.port}` } }, upstream => { response.writeHead(upstream.statusCode ?? 502, upstream.headers); upstream.pipe(response) })
    incoming.pipe(forwarded)
    forwarded.on("error", () => { response.writeHead(502); response.end() })
  })
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done))
  return { seen, origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => new Promise<void>((done, fail) => { server.closeAllConnections(); server.close(error => error ? fail(error) : done()) }) }
}
function check(id: string, detail: Record<string, unknown> = {}) { report.checks.push({ id, result: "pass", ...detail }); console.log("pass", id) }

async function run() {
const root = await mkdtemp(join(tmpdir(), "shakeink-custom-local-service-"))
let repository!: ModelRepository
const gateway = new ModelGateway({ keyFor: (id, revision) => repository.keyFor(id, revision), fetch: (url, init) => fetch(url, init) })
repository = new ModelRepository(join(root, "state.json"), protection, gateway)
const service = new ModelService(repository, gateway)
const configuration = new ModelConfigurationService({ repository, gateway, fetch: (url, init) => fetch(url, init) })
configureModelTransport(async (method, value) => {
  if (method === "model.resolve") return service.resolve(value) as never
  if (method === "model.start") return service.start(value) as never
  if (method === "model.read") return service.read(value) as never
  if (method === "model.cancel") return service.cancel(value) as never
  if (method === "model.assert") return service.assertAuthorization(value) as never
  throw new Error("Unexpected main call: " + method)
})
const draft = (endpoint: string): ModelDraft => ({ name: "本地 ollama", provider: "custom", protocol: "openai", modelId, endpoint, kind: "TEXT", contextWindow: 0, enabled: true, thinkingLevels: [], defaultThinking: "default", apiKey: "" })
const adapter = async (id: string) => instantiateModel(localModelRecord(await service.resolve({ role: "text", id }))).model as LanguageModelV4
async function streamOnce(id: string) {
  const started = Date.now()
  const stream = await (await adapter(id)).doStream({ prompt, abortSignal: AbortSignal.timeout(180_000) })
  const text = await readText(stream.stream)
  return { text, durationMs: Date.now() - started }
}
async function main() {
  await mkdir(dirname(reportPath), { recursive: true })
  const direct = await repository.saveModel(0, draft(origin + "/v1"))
  const directResult = await streamOnce(direct.models[0].id)
  assert.ok(directResult.text.trim().length > 0, "the real local model must answer")
  check("CLM-E01", { durationMs: directResult.durationMs, replyChars: directResult.text.length, replySha256: createHash("sha256").update(directResult.text).digest("hex"), containsOK: /OK/i.test(directResult.text), keyStored: false })

  const proxy = await observationProxy({ host: "127.0.0.1", port: Number(new URL(origin).port || 80) })
  try {
    const observed = await repository.saveModel(direct.revision, draft(proxy.origin + "/v1"))
    const observedResult = await streamOnce(observed.models.at(-1)!.id)
    assert.ok(observedResult.text.trim().length > 0)
    assert.ok(proxy.seen.length >= 1, "the observation proxy must see the request")
    for (const request of proxy.seen) { assert.equal(request.authorization, undefined); assert.equal(request.apiKey, undefined) }
    check("CLM-E01b", { forwardedRequests: proxy.seen.length, paths: [...new Set(proxy.seen.map(request => request.path))], authorizationHeaders: 0, replyChars: observedResult.text.length })
  } finally { await proxy.close() }

  const tested = await configuration.test("verify", randomUUID(), { provider: "custom", kind: "TEXT", protocol: "openai", endpoint: origin + "/v1", apiKey: "", modelId }, { authorizeCharge: true })
  assert.equal(tested.ok, true, JSON.stringify(tested))
  const usage = tested.ok ? tested.usage : undefined
  for (const value of Object.values(usage ?? {})) assert.equal(Number.isSafeInteger(value) && Number(value) >= 0, true)
  check("CLM-E02", { usage: usage ?? null, durationMs: tested.ok ? tested.durationMs : null })

  const named = await repository.saveModel((await repository.read()).revision, draft("http://localhost:" + (new URL(origin).port || 80) + "/v1"))
  const namedResult = await streamOnce(named.models.at(-1)!.id)
  assert.ok(namedResult.text.trim().length > 0)
  check("CLM-E03", { durationMs: namedResult.durationMs, replyChars: namedResult.text.length })

  const dead = new URL(origin); dead.port = String(Number(dead.port || 80) + 1)
  const unreachable = await repository.saveModel((await repository.read()).revision, draft(dead.origin + "/v1"))
  let serviceCode: string | undefined
  try { await streamOnce(unreachable.models.at(-1)!.id) } catch (error) { serviceCode = findCode(error) }
  assert.equal(serviceCode, "MODEL_NETWORK_ERROR")
  const failed = await configuration.test("verify", randomUUID(), { provider: "custom", kind: "TEXT", protocol: "openai", endpoint: dead.origin + "/v1", apiKey: "", modelId }, { authorizeCharge: true })
  assert.equal(failed.ok, false); assert.equal(failed.ok === false && failed.code, "NETWORK_ERROR")
  check("CLM-E04", { serviceCode, configurationCode: failed.ok === false ? failed.code : null })
  report.status = "passed"
}
try { await main() } catch (error) { report.status = "failed"; report.failure = error instanceof Error ? error.message : String(error); process.exitCode = 1 }
finally {
  await service.close(); await configuration.close(); await rm(root, { recursive: true, force: true })
  report.completedAt = new Date().toISOString()
  await writeFile(reportPath, JSON.stringify(report, null, 2) + "\n")
  console.log(JSON.stringify({ status: report.status, checks: report.checks.length, failure: report.failure, report: reportPath }))
}
}
void run().catch(error => { console.error(error); process.exitCode = 1 })
