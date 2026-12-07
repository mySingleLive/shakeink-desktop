import assert from "node:assert/strict"
import { test } from "node:test"
import { nativeBase, isOriginRootEndpoint, probeLocalRuntime, resetLocalRuntimeCache } from "../../src/lib/ai/local-runtime"

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
function recorder(handler: (url: string, init: RequestInit | undefined) => Response | Promise<Response>) {
  const calls: { url: string; body: unknown }[] = []
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), body: init?.body ? JSON.parse(String(init.body)) : undefined })
    return handler(String(input), init)
  }) as typeof fetch
  return { calls, fetchImpl }
}

test("LSM-U20: nativeBase 去掉末尾 /v1，无路径时取 origin", () => {
  assert.equal(nativeBase("http://127.0.0.1:11434/v1"), "http://127.0.0.1:11434")
  assert.equal(nativeBase("http://127.0.0.1:11434"), "http://127.0.0.1:11434")
  assert.equal(nativeBase("http://127.0.0.1:11434/v1/"), "http://127.0.0.1:11434")
  assert.equal(nativeBase("https://host.test/tenant-A/v1"), "https://host.test/tenant-A")
})

test("LSM-U21: 只有 origin 根端点才允许 native 路径", () => {
  assert.equal(isOriginRootEndpoint("http://127.0.0.1:11434/v1"), true)
  assert.equal(isOriginRootEndpoint("http://127.0.0.1:11434"), true)
  assert.equal(isOriginRootEndpoint("https://host.test/tenant-A/v1"), false)
  assert.equal(isOriginRootEndpoint("not-a-url"), false)
})

test("LSM-U22: /api/show 含 model_info 判为 ollama，并取最大 context_length", async () => {
  resetLocalRuntimeCache()
  const { calls, fetchImpl } = recorder(() => json({ model_info: { "qwen2.context_length": 32768, "qwen2.embedding_length": 896 } }))
  const result = await probeLocalRuntime({ endpoint: "http://127.0.0.1:11434/v1", modelId: "qwen2.5:0.5b", fetch: fetchImpl })
  assert.deepEqual(result, { kind: "ollama", modelContextLength: 32768 })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, "http://127.0.0.1:11434/api/show")
  assert.deepEqual(calls[0].body, { model: "qwen2.5:0.5b" })
})

test("LSM-U23: capabilities 或 template 也判为 ollama", async () => {
  resetLocalRuntimeCache()
  const withCapabilities = recorder(() => json({ capabilities: ["completion", "tools"] }))
  assert.equal((await probeLocalRuntime({ endpoint: "http://127.0.0.1:1/v1", modelId: "a", fetch: withCapabilities.fetchImpl })).kind, "ollama")
  const withTemplate = recorder(() => json({ template: "{{ .System }}" }))
  assert.equal((await probeLocalRuntime({ endpoint: "http://127.0.0.1:2/v1", modelId: "b", fetch: withTemplate.fetchImpl })).kind, "ollama")
})

test("LSM-U24: 404 / 500 / 非 JSON / 连接失败都返回 unknown 且不抛", async () => {
  resetLocalRuntimeCache()
  for (const [endpoint, handler] of [
    ["http://127.0.0.1:3/v1", () => json({ error: "not found" }, 404)],
    ["http://127.0.0.1:4/v1", () => json({ error: "boom" }, 500)],
    ["http://127.0.0.1:5/v1", () => new Response("not json", { status: 200 })],
    ["http://127.0.0.1:6/v1", () => { throw new Error("ECONNREFUSED") }],
  ] as const) {
    const { fetchImpl } = recorder(handler as () => Response)
    assert.deepEqual(await probeLocalRuntime({ endpoint, modelId: "m", fetch: fetchImpl }), { kind: "unknown" })
  }
})

test("LSM-U25: 缓存命中与并发探测去重", async () => {
  resetLocalRuntimeCache()
  let now = 1_000
  const { calls, fetchImpl } = recorder(() => json({ model_info: { "qwen2.context_length": 32768 } }))
  const input = { endpoint: "http://127.0.0.1:11434/v1", modelId: "qwen2.5:0.5b", fetch: fetchImpl, now: () => now }
  const [a, b] = await Promise.all([probeLocalRuntime(input), probeLocalRuntime(input)])
  assert.deepEqual(a, b)
  assert.equal(calls.length, 1, "并发探测必须合并为一次")
  await probeLocalRuntime(input)
  assert.equal(calls.length, 1, "缓存命中不得重复探测")
  now += 11 * 60_000
  await probeLocalRuntime(input)
  assert.equal(calls.length, 2, "成功缓存 10 分钟后重新探测")
})

test("LSM-U25b: 失败只缓存 60 秒", async () => {
  resetLocalRuntimeCache()
  let now = 1_000
  const { calls, fetchImpl } = recorder(() => json({ error: "nope" }, 404))
  const input = { endpoint: "http://127.0.0.1:7/v1", modelId: "m", fetch: fetchImpl, now: () => now }
  await probeLocalRuntime(input)
  await probeLocalRuntime(input)
  assert.equal(calls.length, 1)
  now += 61_000
  await probeLocalRuntime(input)
  assert.equal(calls.length, 2)
})
