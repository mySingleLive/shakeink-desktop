import assert from "node:assert/strict"
import { test } from "node:test"
import { createOllamaTransport } from "../../src/lib/ai/ollama-transport"

const ENDPOINT = "http://127.0.0.1:11434/v1"
const URL_ = ENDPOINT + "/chat/completions"

interface Seen { url: string; body: Record<string, unknown>; headers: Record<string, string> }
function harness(respond: (seen: Seen) => Response | Promise<Response>) {
  const seen: Seen[] = []
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const record: Seen = { url: String(input), body: init?.body ? JSON.parse(String(init.body)) : {}, headers: Object.fromEntries(new Headers(init?.headers)) }
    seen.push(record)
    return respond(record)
  }) as typeof fetch
  return { seen, transport: createOllamaTransport({ endpoint: ENDPOINT, contextWindow: 8192, fetch: fetchImpl }) }
}
const request = (body: Record<string, unknown>) => ({ method: "POST", body: JSON.stringify(body) })
function ndjson(lines: unknown[]): Response {
  const text = lines.map(line => JSON.stringify(line)).join("\n") + "\n"
  return new Response(new TextEncoder().encode(text), { status: 200, headers: { "content-type": "application/x-ndjson" } })
}
async function readSse(response: Response): Promise<{ chunks: unknown[]; done: boolean }> {
  const text = await response.text()
  const parts = text.split("\n\n").filter(Boolean)
  const chunks = parts.filter(part => part !== "data: [DONE]").map(part => JSON.parse(part.slice("data: ".length)))
  return { chunks, done: parts.includes("data: [DONE]") }
}
/** 按路径安全取值（仓库启用 noUncheckedIndexedAccess，测试断言统一走这里）。 */
function pick(value: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((acc, key) => (acc && typeof acc === "object" ? (acc as Record<string, unknown>)[key] : undefined), value)
}

test("LSM-U30: OpenAI 请求体改写为原生请求，num_ctx 等于有效窗口", async () => {
  const { seen, transport } = harness(() => new Response(JSON.stringify({ message: { content: "ok" }, done: true, done_reason: "stop", prompt_eval_count: 5, eval_count: 2 }), { status: 200 }))
  await transport(URL_, request({ model: "m", messages: [{ role: "user", content: "hi" }], stream: false, max_tokens: 64, temperature: 0.4, top_p: 0.9, stop: ["END"] }))
  assert.equal(seen[0].url, "http://127.0.0.1:11434/api/chat")
  assert.equal(seen[0].body.model, "m")
  assert.deepEqual(seen[0].body.options, { num_ctx: 8192, num_predict: 64, temperature: 0.4, top_p: 0.9, stop: ["END"] })
  assert.equal(seen[0].body.stream, false)
})

test("LSM-U31: assistant tool_calls 的字符串 arguments 必须转成对象", async () => {
  const { seen, transport } = harness(() => new Response(JSON.stringify({ message: { content: "" }, done: true }), { status: 200 }))
  await transport(URL_, request({ model: "m", stream: false, messages: [{ role: "assistant", content: "", tool_calls: [{ id: "c1", type: "function", function: { name: "f", arguments: "{\"a\":1}" } }] }] }))
  const call = (seen[0].body.messages as Record<string, unknown>[])[0].tool_calls as Record<string, unknown>[]
  assert.deepEqual((call[0].function as Record<string, unknown>).arguments, { a: 1 })
  const broken = harness(() => new Response(JSON.stringify({ message: { content: "" }, done: true }), { status: 200 }))
  await broken.transport(URL_, request({ model: "m", stream: false, messages: [{ role: "assistant", tool_calls: [{ function: { name: "f", arguments: "not json" } }] }] }))
  const brokenCall = (broken.seen[0].body.messages as Record<string, unknown>[])[0].tool_calls as Record<string, unknown>[]
  assert.deepEqual((brokenCall[0].function as Record<string, unknown>).arguments, {})
})

test("LSM-U32: role:tool 消息原样保留（三种形态）", async () => {
  const { seen, transport } = harness(() => new Response(JSON.stringify({ message: { content: "" }, done: true }), { status: 200 }))
  const messages = [
    { role: "tool", tool_call_id: "c1", content: "{\"t\":1}" },
    { role: "tool", tool_name: "f", content: "{\"t\":2}" },
    { role: "tool", content: "{\"t\":3}" },
  ]
  await transport(URL_, request({ model: "m", stream: false, messages }))
  assert.deepEqual(seen[0].body.messages, messages)
})

test("LSM-U33/U34/U35: tools 透传、format 映射、OpenAI 专有字段被丢弃", async () => {
  const { seen, transport } = harness(() => new Response(JSON.stringify({ message: { content: "" }, done: true }), { status: 200 }))
  const tools = [{ type: "function", function: { name: "f", parameters: { type: "object" } } }]
  await transport(URL_, request({ model: "m", stream: false, messages: [], tools, response_format: { type: "json_schema", json_schema: { schema: { type: "object" } } }, stream_options: { include_usage: true }, tool_choice: "auto", reasoning_effort: "high", store: false, user: "u", logprobs: true, presence_penalty: 1, frequency_penalty: 1 }))
  assert.deepEqual(seen[0].body.tools, tools)
  assert.deepEqual(seen[0].body.format, { type: "object" })
  for (const dropped of ["stream_options", "tool_choice", "reasoning_effort", "store", "user", "logprobs", "presence_penalty", "frequency_penalty", "response_format"]) {
    assert.equal(dropped in seen[0].body, false, dropped)
  }
  const object = harness(() => new Response(JSON.stringify({ message: { content: "" }, done: true }), { status: 200 }))
  await object.transport(URL_, request({ model: "m", stream: false, messages: [], response_format: { type: "json_object" } }))
  assert.equal(object.seen[0].body.format, "json")
})

test("LSM-U36: 非 /chat/completions 请求原样透传", async () => {
  const { seen, transport } = harness(() => new Response("{}", { status: 200 }))
  await transport("http://127.0.0.1:11434/api/show", { method: "POST", body: "{}" })
  await transport("http://127.0.0.1:11434/v1/models", { method: "GET" })
  assert.deepEqual(seen.map(row => row.url), ["http://127.0.0.1:11434/api/show", "http://127.0.0.1:11434/v1/models"])
})

test("LSM-U37/U38: 非流式文本与工具调用", async () => {
  const text = harness(() => new Response(JSON.stringify({ message: { content: "你好" }, done: true, done_reason: "stop", prompt_eval_count: 12, eval_count: 3 }), { status: 200 }))
  const body = await (await text.transport(URL_, request({ model: "m", stream: false, messages: [] }))).json()
  assert.equal(pick(body, "object"), "chat.completion")
  assert.equal(pick(body, "choices.0.message.content"), "你好")
  assert.equal(pick(body, "choices.0.finish_reason"), "stop")
  assert.deepEqual(pick(body, "usage"), { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15 })
  const tools = harness(() => new Response(JSON.stringify({ message: { content: "", tool_calls: [{ function: { name: "f", arguments: { a: 1 } } }] }, done: true, done_reason: "stop" }), { status: 200 }))
  const toolBody = await (await tools.transport(URL_, request({ model: "m", stream: false, messages: [] }))).json()
  assert.equal(pick(toolBody, "choices.0.finish_reason"), "tool_calls")
  assert.equal(pick(toolBody, "choices.0.message.tool_calls.0.function.arguments"), "{\"a\":1}")
  assert.equal(typeof pick(toolBody, "choices.0.message.tool_calls.0.id"), "string")
})

test("LSM-U39/U40/U41: 流式增量、末块 usage、非末块工具调用仍判 tool_calls、length", async () => {
  const plain = harness(() => ndjson([
    { message: { content: "你" }, done: false },
    { message: { content: "好" }, done: false },
    { message: { content: "" }, done: true, done_reason: "stop", prompt_eval_count: 7, eval_count: 2 },
  ]))
  const { chunks, done } = await readSse(await plain.transport(URL_, request({ model: "m", stream: true, messages: [] })))
  assert.equal(done, true)
  assert.equal(chunks.length, 3)
  assert.equal(pick(chunks[0], "choices.0.delta.role"), "assistant")
  assert.equal(pick(chunks[0], "choices.0.delta.content"), "你")
  assert.equal(pick(chunks[1], "choices.0.delta.content"), "好")
  assert.equal(pick(chunks[2], "choices.0.finish_reason"), "stop")
  assert.deepEqual(pick(chunks[2], "usage"), { prompt_tokens: 7, completion_tokens: 2, total_tokens: 9 })

  const toolStream = harness(() => ndjson([
    { message: { content: "", tool_calls: [{ id: "c1", function: { name: "f", arguments: { a: 1 } } }] }, done: false },
    { message: { content: "" }, done: true, done_reason: "stop", prompt_eval_count: 9, eval_count: 1 },
  ]))
  const toolResult = await readSse(await toolStream.transport(URL_, request({ model: "m", stream: true, messages: [] })))
  assert.equal(pick(toolResult.chunks[0], "choices.0.delta.tool_calls.0.function.arguments"), "{\"a\":1}")
  assert.equal(pick(toolResult.chunks[1], "choices.0.finish_reason"), "tool_calls", "工具调用出现在非末块时仍须判为 tool_calls")

  const length = harness(() => ndjson([{ message: { content: "x" }, done: true, done_reason: "length", prompt_eval_count: 1, eval_count: 1 }]))
  const lengthResult = await readSse(await length.transport(URL_, request({ model: "m", stream: true, messages: [] })))
  assert.equal(pick(lengthResult.chunks[0], "choices.0.finish_reason"), "length")
})

test("LSM-U42: 上游非 2xx 原样返回", async () => {
  const { transport } = harness(() => new Response(JSON.stringify({ error: "model not found" }), { status: 404, headers: { "content-type": "application/json" } }))
  const response = await transport(URL_, request({ model: "m", stream: false, messages: [] }))
  assert.equal(response.status, 404)
  assert.match(await response.text(), /model not found/)
})

test("LSM-U43b: 上游流提前结束（无 done 行）必须报错，不得发出 [DONE]", async () => {
  const { transport } = harness(() => ndjson([{ message: { content: "半句" }, done: false }]))
  const response = await transport(URL_, request({ model: "m", stream: true, messages: [] }))
  await assert.rejects(response.text())
})

test("LSM-U43c: 非流式响应缺少 done 标记必须抛错", async () => {
  const { transport } = harness(() => new Response(JSON.stringify({ message: { content: "半句" } }), { status: 200 }))
  await assert.rejects(transport(URL_, request({ model: "m", stream: false, messages: [] })))
})

test("LSM-U43: 非法 NDJSON 行必须让整条流报错", async () => {
  const { transport } = harness(() => new Response(new TextEncoder().encode("{not json}\n"), { status: 200 }))
  const response = await transport(URL_, request({ model: "m", stream: true, messages: [] }))
  await assert.rejects(response.text())
})
