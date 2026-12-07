import assert from "node:assert/strict"
import { test } from "node:test"
import { ModelGateway, ModelAuthorizationError } from "../../desktop/core/model-authorization"

type Kind = "TEXT" | "IMAGE"
const row = (extra: Partial<{ endpoint: string; kind: Kind; provider: string; authRevision: number }> = {}) => ({
  id: "local-model", authRevision: 1, endpoint: "http://127.0.0.1:11434/v1", kind: "TEXT" as Kind, enabled: true, provider: "custom", ...extra,
})
const blocked = (code: string) => (error: unknown) => error instanceof ModelAuthorizationError && error.code === code

function gatewayWith(endpointModel = row()) {
  const sent: { url: string; method: string }[] = []
  const gateway = new ModelGateway({
    keyFor: async () => "",
    fetch: async (input, init) => { sent.push({ url: String(input), method: String(init?.method ?? "GET") }); return new Response("{}", { status: 200 }) },
  })
  gateway.replace(endpointModel)
  return { gateway, sent, lease: () => gateway.begin(endpointModel.id, endpointModel.kind) }
}

test("LSM-U01/U02: custom TEXT、origin 根端点放行 /api/show、/api/chat、/api/ps", async () => {
  const { gateway, sent, lease } = gatewayWith()
  await gateway.fetch(lease(), "http://127.0.0.1:11434/api/show", { method: "POST" })
  await gateway.fetch(lease(), "http://127.0.0.1:11434/api/chat", { method: "POST" })
  await gateway.fetch(lease(), "http://127.0.0.1:11434/api/ps", { method: "GET" })
  assert.deepEqual(sent.map(row => row.url), ["http://127.0.0.1:11434/api/show", "http://127.0.0.1:11434/api/chat", "http://127.0.0.1:11434/api/ps"])
})

test("LSM-U03: 白名单外路径拒绝；既有 OpenAI 前缀规则不变", async () => {
  const { gateway, sent, lease } = gatewayWith()
  for (const path of ["/api/other", "/api/chat/x"]) {
    await assert.rejects(gateway.fetch(lease(), "http://127.0.0.1:11434" + path, { method: "POST" }), blocked("ENDPOINT_NOT_AUTHORIZED"))
  }
  assert.equal(sent.length, 0)
  await gateway.fetch(lease(), "http://127.0.0.1:11434/v1/chat/completions", { method: "POST" })
  assert.equal(sent.length, 1)
})

test("LSM-U03b: 路径必须精确等于白名单", async () => {
  const { gateway, sent, lease } = gatewayWith()
  for (const path of ["/api/chat/", "/api//chat", "/api/chat%20", "/API/CHAT", "/api/chat;", "/api/chat."]) {
    await assert.rejects(gateway.fetch(lease(), "http://127.0.0.1:11434" + path, { method: "POST" }), blocked("ENDPOINT_NOT_AUTHORIZED"), path)
  }
  assert.equal(sent.length, 0)
})

test("LSM-U03c: 方法限定（chat/show 仅 POST，ps 仅 GET）", async () => {
  const { gateway, sent, lease } = gatewayWith()
  await assert.rejects(gateway.fetch(lease(), "http://127.0.0.1:11434/api/chat", { method: "GET" }), blocked("ENDPOINT_NOT_AUTHORIZED"))
  await assert.rejects(gateway.fetch(lease(), "http://127.0.0.1:11434/api/show", { method: "GET" }), blocked("ENDPOINT_NOT_AUTHORIZED"))
  await assert.rejects(gateway.fetch(lease(), "http://127.0.0.1:11434/api/ps", { method: "POST" }), blocked("ENDPOINT_NOT_AUTHORIZED"))
  assert.equal(sent.length, 0)
})

test("LSM-U04: 子路径端点不得打到 origin 根的 /api/*（跨租户逃逸）", async () => {
  const { gateway, sent, lease } = gatewayWith(row({ endpoint: "https://host.test/tenant-A/v1" }))
  await assert.rejects(gateway.fetch(lease(), "https://host.test/api/chat", { method: "POST" }), blocked("ENDPOINT_NOT_AUTHORIZED"))
  assert.equal(sent.length, 0)
})

test("LSM-U05/U05b: query / hash / userinfo 与带 query 的端点一律拒绝", async () => {
  const { gateway, sent, lease } = gatewayWith()
  for (const url of ["http://127.0.0.1:11434/api/chat?x=1", "http://127.0.0.1:11434/api/chat#frag", "http://user:pw@127.0.0.1:11434/api/chat"]) {
    await assert.rejects(gateway.fetch(lease(), url, { method: "POST" }), blocked("ENDPOINT_NOT_AUTHORIZED"), url)
  }
  assert.equal(sent.length, 0)
  const queried = gatewayWith(row({ endpoint: "http://127.0.0.1:11434/v1?a=1" }))
  await assert.rejects(queried.gateway.fetch(queried.lease(), "http://127.0.0.1:11434/api/chat", { method: "POST" }), blocked("ENDPOINT_NOT_AUTHORIZED"))
  assert.equal(queried.sent.length, 0)
})

test("LSM-U06: 路径编码逃逸仍被拒绝", async () => {
  const { gateway, sent, lease } = gatewayWith()
  for (const path of ["/api/chat%2f..%2fother", "/api/chat%5c", "/api/chat%00"]) {
    await assert.rejects(gateway.fetch(lease(), "http://127.0.0.1:11434" + path, { method: "POST" }), blocked("ENDPOINT_NOT_AUTHORIZED"), path)
  }
  assert.equal(sent.length, 0)
})

test("LSM-U07/U08: 预设供应商与 custom IMAGE 不开放 native 路径", async () => {
  const preset = gatewayWith(row({ provider: "deepseek", endpoint: "https://api.deepseek.com" }))
  await assert.rejects(preset.gateway.fetch(preset.lease(), "https://api.deepseek.com/api/chat", { method: "POST" }), blocked("ENDPOINT_NOT_AUTHORIZED"))
  assert.equal(preset.sent.length, 0)
  const image = gatewayWith(row({ kind: "IMAGE" }))
  await assert.rejects(image.gateway.fetch(image.lease(), "http://127.0.0.1:11434/api/chat", { method: "POST" }), blocked("ENDPOINT_NOT_AUTHORIZED"))
  assert.equal(image.sent.length, 0)
})

test("LSM-U09: 跨源仍拒", async () => {
  const { gateway, sent, lease } = gatewayWith()
  await assert.rejects(gateway.fetch(lease(), "http://127.0.0.2:11434/api/chat", { method: "POST" }), blocked("ENDPOINT_NOT_AUTHORIZED"))
  assert.equal(sent.length, 0)
})

test("LSM-U11: native 路径同样受撤销约束", async () => {
  const { gateway, sent } = gatewayWith()
  const lease = gateway.begin("local-model", "TEXT")
  gateway.remove("local-model")
  await assert.rejects(gateway.fetch(lease, "http://127.0.0.1:11434/api/chat", { method: "POST" }), blocked("AUTHORIZATION_REVOKED"))
  assert.equal(sent.length, 0)
})

test("LSM-U12: native 路径的重定向不得逃逸", async () => {
  const sent: string[] = []
  const gateway = new ModelGateway({
    keyFor: async () => "",
    fetch: async (input, init) => { sent.push(String(input)); return new Response(null, { status: 307, headers: { location: "http://127.0.0.2:11434/api/chat" } }) },
  })
  gateway.replace(row())
  const lease = gateway.begin("local-model", "TEXT")
  await assert.rejects(gateway.fetch(lease, "http://127.0.0.1:11434/api/chat", { method: "POST" }), blocked("ENDPOINT_NOT_AUTHORIZED"))
  assert.deepEqual(sent, ["http://127.0.0.1:11434/api/chat"])
})
