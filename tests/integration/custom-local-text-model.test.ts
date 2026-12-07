import assert from "node:assert/strict"
import { test } from "node:test"
import { createServer, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { randomUUID } from "node:crypto"
import type { LanguageModelV4, LanguageModelV4StreamPart } from "@ai-sdk/provider"
import { ModelRepository, type ModelDraft } from "../../desktop/main/model-repository"
import { ModelGateway } from "../../desktop/core/model-authorization"
import { ModelService } from "../../desktop/main/model-service"
import { configureModelTransport, localModelRecord } from "../../desktop/service/models"
import { instantiateModel } from "../../src/lib/ai/provider"

// A controlled loopback OpenAI-compatible endpoint proves the real gateway,
// main transport and SDK chain. It is not a real model and never stands in for one.
const protection = { isEncryptionAvailable: () => true, encryptString: (value: string) => Buffer.from(value), decryptString: (value: Buffer) => value.toString() }
interface Recorded { method: string; url: string; headers: Record<string, string | string[] | undefined>; body: string }
const prompt = [{ role: "user" as const, content: [{ type: "text" as const, text: "Reply only with OK." }] }]

async function controlled(handler: (request: Recorded, response: ServerResponse) => void) {
  const requests: Recorded[] = []
  const server = createServer((incoming, response) => {
    const chunks: Buffer[] = []
    incoming.on("data", chunk => chunks.push(chunk as Buffer))
    incoming.on("end", () => {
      const record: Recorded = { method: incoming.method ?? "", url: incoming.url ?? "", headers: incoming.headers, body: Buffer.concat(chunks).toString("utf8") }
      requests.push(record)
      handler(record, response)
    })
  })
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
  return {
    requests, origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => new Promise<void>((resolve, reject) => { server.closeAllConnections(); server.close(error => error ? reject(error) : resolve()) }),
  }
}
function json(response: ServerResponse, status: number, body: unknown) { response.writeHead(status, { "content-type": "application/json" }); response.end(JSON.stringify(body)) }
function sse(response: ServerResponse, modelId: string, text: string, end = true) {
  response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" })
  response.write(`data: ${JSON.stringify({ id: "fixture", created: 1, model: modelId, choices: [{ index: 0, delta: { role: "assistant", content: text }, finish_reason: null }] })}\n\n`)
  if (!end) return
  response.write(`data: ${JSON.stringify({ id: "fixture", created: 1, model: modelId, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 } })}\n\n`)
  response.write("data: [DONE]\n\n")
  response.end()
}
function chatCompletions(modelId: string, text: string) {
  return (request: Recorded, response: ServerResponse) => {
    if (request.url !== "/v1/chat/completions") { json(response, 404, { error: { message: "unexpected path" } }); return }
    sse(response, modelId, text)
  }
}
async function readText(stream: ReadableStream<LanguageModelV4StreamPart>) {
  const reader = stream.getReader()
  let text = ""
  for (;;) {
    const chunk = await reader.read()
    if (chunk.done) break
    if (chunk.value.type === "text-delta") text += chunk.value.delta
  }
  return text
}
function describe(error: unknown): string {
  if (!(error instanceof Error)) return JSON.stringify(error)
  return `${error.name}: ${error.message}` + (error.cause === undefined ? "" : ` <- ${describe(error.cause)}`)
}
async function fixture(handler: (request: Recorded, response: ServerResponse) => void) {
  const root = await mkdtemp(join(tmpdir(), "xuanxiang-custom-local-"))
  const server = await controlled(handler)
  let repository!: ModelRepository
  const gateway = new ModelGateway({ keyFor: (id, revision) => repository.keyFor(id, revision), fetch: (url, init) => fetch(url, init) })
  repository = new ModelRepository(join(root, "state.json"), protection, gateway)
  const service = new ModelService(repository, gateway)
  configureModelTransport(async (method, value) => {
    if (method === "model.defaults") return service.defaults() as never
    if (method === "model.resolve") return service.resolve(value) as never
    if (method === "model.start") return service.start(value) as never
    if (method === "model.read") return service.read(value) as never
    if (method === "model.cancel") return service.cancel(value) as never
    if (method === "model.assert") return service.assertAuthorization(value) as never
    throw new Error("Unexpected main call: " + method)
  })
  const draft = (endpoint: string, apiKey = ""): ModelDraft => ({ name: "本地模型", provider: "custom", protocol: "openai", modelId: "local-text", endpoint, kind: "TEXT", contextWindow: 0, enabled: true, thinkingLevels: [], defaultThinking: "default", apiKey })
  const adapter = async (id: string) => instantiateModel(localModelRecord(await service.resolve({ role: "text", id }))).model as LanguageModelV4
  const request = (model: { id: string; authRevision: number; kind: string; modelId: string }, url: string) => ({ id: randomUUID(), modelId: model.id, authRevision: model.authRevision, kind: model.kind, url, method: "POST" as const, headers: {} as Record<string, string>, body: JSON.stringify({ model: model.modelId }) })
  const close = async () => { await service.close(); await server.close(); await rm(root, { recursive: true, force: true }) }
  return { root, server, repository, gateway, service, draft, adapter, request, close }
}

test("CLM-I01: a keyless custom text model streams through the real gateway and SDK without any credential header", async () => {
  const f = await fixture(chatCompletions("local-text", "本地回复"))
  try {
    const state = await f.repository.saveModel(0, f.draft(f.server.origin + "/v1"))
    const model = state.models[0]
    assert.equal(JSON.parse(await readFile(join(f.root, "state.json"), "utf8")).value.models[0].encryptedKey, "")
    const stream = await (await f.adapter(model.id)).doStream({ prompt, abortSignal: AbortSignal.timeout(10_000) })
    assert.equal(await readText(stream.stream), "本地回复")
    assert.equal(f.server.requests.length, 1)
    const received = f.server.requests[0]
    assert.equal(received.url, "/v1/chat/completions")
    assert.equal(received.headers.authorization, undefined)
    assert.equal(received.headers["x-api-key"], undefined)
    assert.equal(received.headers.cookie, undefined)
    assert.equal(JSON.parse(received.body).model, "local-text")
    assert.equal(f.service.activeCount, 0)
  } finally { await f.close() }
})

test("CLM-I02: a keyed custom text model still sends its own credential to the configured endpoint only", async () => {
  const f = await fixture(chatCompletions("local-text", "带密钥回复"))
  try {
    const state = await f.repository.saveModel(0, f.draft(f.server.origin + "/v1", "local-only-fixture-key"))
    const stream = await (await f.adapter(state.models[0].id)).doStream({ prompt, abortSignal: AbortSignal.timeout(10_000) })
    assert.equal(await readText(stream.stream), "带密钥回复")
    assert.equal(f.server.requests[0].headers.authorization, "Bearer local-only-fixture-key")
  } finally { await f.close() }
})

test("CLM-I03: a keyless custom text model cannot send outside its authorized origin or path prefix", async () => {
  const f = await fixture(chatCompletions("local-text", "不应到达"))
  const other = await controlled(() => { throw new Error("unreachable origin must not receive a request") })
  try {
    const state = await f.repository.saveModel(0, f.draft(f.server.origin + "/v1"))
    const model = state.models[0]
    await assert.rejects(f.service.start(f.request(model, f.server.origin + "/other")), /ENDPOINT_NOT_AUTHORIZED/)
    await assert.rejects(f.service.start(f.request(model, other.origin + "/v1/chat/completions")), /ENDPOINT_NOT_AUTHORIZED/)
    await assert.rejects(f.service.start(f.request(model, "https://" + f.server.origin.slice("http://".length) + "/v1/chat/completions")), /ENDPOINT_NOT_AUTHORIZED/)
    assert.equal(f.server.requests.length, 0)
    assert.equal(other.requests.length, 0)
  } finally { await other.close(); await f.close() }
})

test("CLM-I04: a cross-origin redirect from a keyless custom text model is rejected", async () => {
  const other = await controlled(() => { throw new Error("redirect target must not receive a request") })
  const f = await fixture((_request, response) => { response.writeHead(307, { location: other.origin + "/v1/chat/completions" }); response.end() })
  try {
    const state = await f.repository.saveModel(0, f.draft(f.server.origin + "/v1"))
    await assert.rejects(f.service.start(f.request(state.models[0], f.server.origin + "/v1/chat/completions")), /ENDPOINT_NOT_AUTHORIZED/)
    assert.equal(f.server.requests.length, 1)
    assert.equal(other.requests.length, 0)
  } finally { await other.close(); await f.close() }
})

test("CLM-I05: revoking a keyless custom text model mid-stream ends the response without waiting for the server", async () => {
  const f = await fixture((_request, response) => { sse(response, "local-text", "第一段", false) })
  try {
    const state = await f.repository.saveModel(0, f.draft(f.server.origin + "/v1"))
    const model = state.models[0]
    const stream = await (await f.adapter(model.id)).doStream({ prompt, abortSignal: AbortSignal.timeout(10_000) })
    const reader = stream.stream.getReader()
    const read = () => reader.read().then(value => ({ value }), error => ({ error }))
    let seen = ""
    for (;;) {
      const step = await read()
      if ("error" in step || step.value.done) break
      const part = step.value.value as { type?: string; delta?: string }
      if (part.type === "text-delta") { seen += part.delta; break }
    }
    assert.equal(seen, "第一段")
    const pending = read()
    await f.repository.saveModel(state.revision, { ...f.draft(f.server.origin + "/v1", "rotated-fixture-key"), id: model.id })
    // The controlled endpoint never ends its response, so only revocation can settle the stream.
    const deadline = Date.now() + 3000
    let failure: unknown
    for (;;) {
      const step = await Promise.race([pending, new Promise<{ timeout: true }>(resolve => setTimeout(() => resolve({ timeout: true }), Math.max(1, deadline - Date.now())))])
      if ("timeout" in step) break
      if ("error" in step) { failure = step.error; break }
      if (step.value.done) break
      const part = step.value.value as { type?: string; error?: unknown }
      if (part.type === "error") { failure = part.error; break }
    }
    assert.notEqual(failure, undefined, "revocation must end the stream without waiting for the server")
    assert.match(describe(failure), /AUTHORIZATION_REVOKED/)
  } finally { await f.close() }
})

test("CLM-I06: a preset provider still refuses an empty Key and leaves state untouched", async () => {
  const f = await fixture(chatCompletions("local-text", "不应到达"))
  try {
    await assert.rejects(f.repository.saveModel(0, { ...f.draft("https://api.deepseek.com"), provider: "deepseek" }), /Key/)
    assert.equal((await f.repository.read()).models.length, 0)
    assert.equal(f.server.requests.length, 0)
  } finally { await f.close() }
})

test("CLM-I07: changing the endpoint drops the old Key, revokes the old authorization and reaches the new endpoint keyless", async () => {
  const next = await controlled(chatCompletions("local-text", "新端点回复"))
  const f = await fixture(chatCompletions("local-text", "旧端点回复"))
  try {
    const first = await f.repository.saveModel(0, f.draft(f.server.origin + "/v1", "old-fixture-key"))
    const model = first.models[0]
    assert.equal((await f.service.start(f.request(model, f.server.origin + "/v1/chat/completions"))).status, 200)
    assert.equal(f.server.requests[0].headers.authorization, "Bearer old-fixture-key")
    const second = await f.repository.saveModel(first.revision, { ...f.draft(next.origin + "/v1"), id: model.id })
    const moved = second.models[0]
    assert.equal(moved.authRevision, model.authRevision + 1)
    assert.equal(JSON.parse(await readFile(join(f.root, "state.json"), "utf8")).value.models[0].encryptedKey, "")
    await assert.rejects(f.service.start(f.request(model, f.server.origin + "/v1/chat/completions")), /AUTHORIZATION_REVOKED/)
    assert.equal(f.server.requests.length, 1)
    assert.equal((await f.service.start(f.request(moved, next.origin + "/v1/chat/completions"))).status, 200)
    assert.equal(next.requests.length, 1)
    assert.equal(next.requests[0].headers.authorization, undefined)
  } finally { await next.close(); await f.close() }
})

test("CLM-I08: a keyless local model that rejects native tools falls back to the text tool protocol", async () => {
  const f = await fixture((request, response) => {
    if (JSON.parse(request.body).tools) { json(response, 400, { error: { message: "this model does not support tools" } }); return }
    sse(response, "local-text", "纯文本回复")
  })
  try {
    const state = await f.repository.saveModel(0, f.draft(f.server.origin + "/v1"))
    const stream = await (await f.adapter(state.models[0].id)).doStream({ prompt, tools: [{ type: "function", name: "review", inputSchema: { type: "object", properties: {} } }], abortSignal: AbortSignal.timeout(10_000) })
    assert.equal(await readText(stream.stream), "纯文本回复")
    assert.equal(f.server.requests.length, 2)
    assert.ok(JSON.parse(f.server.requests[0].body).tools)
    assert.equal(JSON.parse(f.server.requests[1].body).tools, undefined)
    for (const received of f.server.requests) assert.equal(received.headers.authorization, undefined)
  } finally { await f.close() }
})

test("CLM-I09: a keyless custom text model on the Anthropic protocol sends no x-api-key but keeps anthropic-version", async () => {
  const f = await fixture((request, response) => {
    assert.equal(request.url, "/v1/messages")
    json(response, 200, { id: "msg_fixture", type: "message", role: "assistant", model: "local-text", content: [{ type: "text", text: "OK" }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 3, output_tokens: 2 } })
  })
  try {
    const state = await f.repository.saveModel(0, { ...f.draft(f.server.origin), protocol: "anthropic" })
    const result = await (await f.adapter(state.models[0].id)).doGenerate({ prompt, abortSignal: AbortSignal.timeout(10_000) })
    assert.deepEqual(result.content.filter(part => part.type === "text").map(part => part.text), ["OK"])
    assert.equal(f.server.requests[0].headers["x-api-key"], undefined)
    assert.equal(f.server.requests[0].headers.authorization, undefined)
    assert.equal(f.server.requests[0].headers["anthropic-version"], "2023-06-01")
  } finally { await f.close() }
})
