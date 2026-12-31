import assert from "node:assert/strict"
import { test } from "node:test"
import { randomUUID } from "node:crypto"
import { streamText } from "ai"
import { builtinModels } from "../../desktop/shared/builtin-model-catalog"
import { textPlanFor } from "../../desktop/shared/model-catalog"
import { localModelRecord, snapshotForRecord } from "../../desktop/service/models"
import { instantiateModel } from "../../src/lib/ai/provider"
import { thinkingEffortOptionsFor } from "../../src/lib/ai/thinking-effort"
import type { PublicModel } from "../../desktop/core/settings"

for (const [modelId, endpoint, expectedDefault] of [
  ["kimi-k3.2-flash", "https://api.moonshot.cn/v1", "max"],
  ["k3.2-flash", "https://api.kimi.com/coding/v1", "high"],
] as const) {
  test(`P4: Kimi SDK sends ${modelId} to the selected endpoint with reasoning enabled`, async () => {
    const scope = { provider: "moonshot", kind: "TEXT", protocol: "openai", endpoint } as const
    const entries = textPlanFor(scope)?.models ?? builtinModels(scope.provider, scope.kind)
    const entry = entries.find(row => row.id === modelId)
    assert.ok(entry)
    assert.equal(entry.contextWindow, 1_048_576)
    assert.deepEqual(entry.thinkingLevels, ["low", "high", "max"])
    assert.equal(entry.defaultThinking, expectedDefault)
    const snapshot: PublicModel = {
      ...scope, id: randomUUID(), modelId: entry.id, name: entry.name, enabled: true, authRevision: 1, keyMask: "••••••••",
      contextWindow: entry.contextWindow, thinkingLevels: entry.thinkingLevels, defaultThinking: entry.defaultThinking,
    }
    for (const thinkingEffort of [null, "low"]) {
      const requests: Request[] = []
      const resolved = instantiateModel(localModelRecord(snapshot), {
        thinkingEffort,
        fetch: async (url, init) => {
          requests.push(new Request(url, init))
          const chunk = { id: "fixture", model: modelId, choices: [{ index: 0, delta: { content: "OK" }, finish_reason: "stop" }] }
          return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } })
        },
      })
      const result = streamText({ model: resolved.model, providerOptions: resolved.providerOptions, prompt: "OK", maxRetries: 0 })
      assert.equal(await result.text, "OK")
      assert.equal(requests.length, 1)
      assert.equal(requests[0].method, "POST")
      assert.equal(requests[0].url, `${endpoint}/chat/completions`)
      const payload = await requests[0].json()
      assert.equal(payload.model, modelId)
      assert.equal(payload.stream, true)
      assert.equal(payload.thinking.type, "enabled")
      assert.equal(payload.reasoning_effort, thinkingEffort ?? expectedDefault)
    }
  })
}

for (const [provider, canonical, modelId, endpoint] of [
  ["moonshot", "kimi", "kimi-k3", "https://api.moonshot.cn/v1"],
  ["zai", "zhipu", "glm-5.3", "https://api.z.ai/api/paas/v4"],
  ["alibaba", "qwen", "qwen-fixture", "https://dashscope.aliyuncs.com/compatible-mode/v1"],
] as const) {
  test(`provider preset ${provider} retains ${canonical} SDK/capability semantics without rewriting stored identity or endpoint`, () => {
    const supported=thinkingEffortOptionsFor(provider,modelId).map(option=>option.value)
    const model: PublicModel = { id: randomUUID(), provider, modelId, protocol: "openai", endpoint, name: "公开夹具", kind: "TEXT", contextWindow: 0, enabled: true, authRevision: 1, keyMask: "••••••••", thinkingLevels: supported, defaultThinking: supported.includes("high")?"high":"default" }
    const record = localModelRecord(model)
    const actual = instantiateModel(record)
    const expected = instantiateModel(localModelRecord({ ...model, provider: canonical }))
    assert.deepEqual(actual.providerOptions, expected.providerOptions, "configured thinking must survive a supplier-ID alias")
    assert.deepEqual(thinkingEffortOptionsFor(provider, modelId), thinkingEffortOptionsFor(canonical, modelId))
    assert.equal((actual.model as { provider: string }).provider, (expected.model as { provider: string }).provider)
    assert.equal(record.provider, provider)
    assert.equal(record.baseUrl, endpoint)
    assert.equal(snapshotForRecord(record).provider, provider)
    assert.equal(snapshotForRecord(record).protocol, "openai")
    assert.equal(snapshotForRecord(record).endpoint, endpoint)
    // Supplier aliases must never replace an author's explicitly selected protocol.
    const explicit = instantiateModel(localModelRecord({ ...model, protocol: "anthropic" }))
    assert.match((explicit.model as { provider: string }).provider, /anthropic/)
  })
}

test("CLM-U70/U71: a custom OpenAI-protocol model follows the official table only when its model id collides", () => {
  const model = (modelId: string): PublicModel => ({ id: randomUUID(), provider: "custom", modelId, protocol: "openai", endpoint: "http://127.0.0.1:11434/v1", name: "本地", kind: "TEXT", contextWindow: 0, enabled: true, authRevision: 1, keyMask: "••••••••", thinkingLevels: [], defaultThinking: "default" })
  assert.equal((instantiateModel(localModelRecord(model("codex-mini-latest"))).model as { provider: string }).provider, "openai.responses")
  const local = instantiateModel(localModelRecord(model("local-text")))
  assert.equal((local.model as { provider: string }).provider, "openai.chat")
  assert.deepEqual(local.providerOptions, undefined)
})
