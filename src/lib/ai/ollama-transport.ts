/**
 * ollama 原生传输适配（docs/621 C2）。
 *
 * 为什么需要：ollama 的 OpenAI 兼容端点忽略 `options.num_ctx`（实测），
 * 而超长输入会被**静默截断**（只保留结尾、HTTP 200、无错误）；
 * 原生 `/api/chat` 支持按请求下发 `options.num_ctx`，应用因此可以自己保证「真实 prompt + 输出 ≤ num_ctx」。
 *
 * 做法：在 fetch 层把 AI SDK 发出的 OpenAI 格式 `/chat/completions` 请求改写为原生 `/api/chat`，
 * 再把原生响应（JSON 或 NDJSON 流）翻译回 OpenAI 格式。SDK、工具协议、权限、幂等与执行入口全部不变。
 *
 * 关键映射（均经本机真实 ollama 实测）：
 * - `tool_calls[].function.arguments` 必须是**对象**（OpenAI 的字符串会得到 HTTP 400）；
 * - `role:"tool"` 消息原样保留（带 `tool_call_id` / `tool_name` / 裸 `content` 三种形态均可用）；
 * - `format` 接受 JSON Schema；未知字段（如 `tool_choice`）被忽略；
 * - 原生流式把 tool_calls 放在**单个增量块**里，且**不一定是末块**——`finish_reason` 必须按整条流是否出现过工具调用判定。
 */

export interface OllamaTransportOptions {
  endpoint: string
  /** 下发给 ollama 的 `options.num_ctx`（= 有效窗口 W）。 */
  contextWindow: number
  fetch: typeof fetch
}

type Json = Record<string, unknown>

function parseArguments(value: unknown): unknown {
  if (typeof value !== "string") return value && typeof value === "object" ? value : {}
  try {
    const parsed: unknown = JSON.parse(value)
    return parsed && typeof parsed === "object" ? parsed : {}
  } catch { return {} }
}

function toOllamaMessages(messages: unknown): unknown[] {
  if (!Array.isArray(messages)) return []
  return messages.map(raw => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw
    const message: Json = { ...(raw as Json) }
    if (Array.isArray(message.content)) {
      const images: string[] = []
      for (const part of message.content) {
        if (part?.type !== "image_url") continue
        const url = part.image_url?.url
        const match = typeof url === "string" && /^data:image\/(?:png|jpeg|webp|gif);base64,([A-Za-z0-9+/]+=*)$/.exec(url)
        if (!match) throw new Error("本地模型无法读取此图片")
        images.push(match[1])
      }
      if (images.length) message.images = images
      message.content = message.content
        .filter(part => !!part && typeof part === "object" && (part as Json).type === "text" && typeof (part as Json).text === "string")
        .map(part => (part as Json).text as string).join("")
    }
    if (Array.isArray(message.tool_calls)) {
      message.tool_calls = message.tool_calls.map(call => {
        if (!call || typeof call !== "object" || Array.isArray(call)) return call
        const row: Json = { ...(call as Json) }
        const fn: Json = row.function && typeof row.function === "object" && !Array.isArray(row.function) ? { ...(row.function as Json) } : {}
        fn.arguments = parseArguments(fn.arguments)
        row.function = fn
        return row
      })
    }
    return message
  })
}

function toOllamaBody(body: Json, contextWindow: number): Json {
  const options: Json = { num_ctx: contextWindow }
  const maxTokens = body.max_tokens ?? body.max_completion_tokens
  if (typeof maxTokens === "number" && Number.isFinite(maxTokens)) options.num_predict = maxTokens
  // 不设输出上限时 ollama 会按默认上限截断（实测工具参数 JSON 被截成半截）：给一个与窗口相称的兜底上限。
  else options.num_predict = Math.max(1024, Math.min(8192, Math.floor(contextWindow * 0.25)))
  for (const key of ["temperature", "top_p"] as const) {
    const value = body[key]
    if (typeof value === "number" && Number.isFinite(value)) options[key] = value
  }
  if (typeof body.stop === "string" || Array.isArray(body.stop)) options.stop = body.stop
  const result: Json = { model: body.model, messages: toOllamaMessages(body.messages), stream: body.stream === true, options }
  if (Array.isArray(body.tools) && body.tools.length) result.tools = body.tools
  const format = body.response_format
  if (format && typeof format === "object" && !Array.isArray(format)) {
    const row = format as Json
    if (row.type === "json_schema") {
      const schema = (row.json_schema as Json | undefined)?.schema
      result.format = schema && typeof schema === "object" ? schema : "json"
    } else if (row.type === "json_object") result.format = "json"
  }
  return result
}

function count(value: unknown): number { return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.trunc(value) : 0 }

function finishReason(doneReason: unknown, sawToolCall: boolean): string {
  if (sawToolCall) return "tool_calls"
  return doneReason === "length" ? "length" : "stop"
}

function toOpenAIToolCalls(calls: unknown, nextIndex: () => number): Json[] {
  if (!Array.isArray(calls)) return []
  return calls.filter(call => !!call && typeof call === "object" && !Array.isArray(call)).map(call => {
    const row = call as Json
    const fn = row.function && typeof row.function === "object" && !Array.isArray(row.function) ? (row.function as Json) : {}
    const index = nextIndex()
    return {
      index,
      id: typeof row.id === "string" && row.id ? row.id : `call_${index}`,
      type: "function",
      function: { name: typeof fn.name === "string" ? fn.name : "", arguments: JSON.stringify(fn.arguments ?? {}) },
    }
  })
}

function usageOf(data: Json): Json {
  const prompt = count(data.prompt_eval_count)
  const completion = count(data.eval_count)
  return { prompt_tokens: prompt, completion_tokens: completion, total_tokens: prompt + completion }
}

/**
 * 挂载后只改写「同源 + POST + `/chat/completions`」；其它请求（探测、其它路径）原样透传。
 */
export function createOllamaTransport(options: OllamaTransportOptions): typeof fetch {
  const endpoint = new URL(options.endpoint)
  const native = options.endpoint.replace(/\/+$/, "").replace(/\/v1$/, "")
  return async (input, init) => {
    let url: URL
    try { url = new URL(String(input)) } catch { return options.fetch(input, init) }
    if (init?.method !== "POST" || url.origin !== endpoint.origin || !url.pathname.endsWith("/chat/completions")) return options.fetch(input, init)
    if (typeof init.body !== "string") throw new Error("本地模型请求正文不可解析")
    let body: Json
    try { body = JSON.parse(init.body) as Json } catch { throw new Error("本地模型请求正文不可解析") }
    const upstream = await options.fetch(native + "/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(toOllamaBody(body, options.contextWindow)),
      ...(init.signal ? { signal: init.signal } : {}),
    })
    // 错误原样返回：保留状态码，主进程仍按既有规则脱敏。
    if (!upstream.ok || !upstream.body) return upstream
    const id = `chatcmpl-${Date.now().toString(36)}`
    const created = Math.floor(Date.now() / 1000)
    const model = typeof body.model === "string" ? body.model : ""
    if (body.stream !== true) {
      const data = (await upstream.json()) as Json
      // 绝不把未标记完成的响应当作完整结果。
      if (data.done !== true) { await upstream.body?.cancel().catch(() => undefined); throw new Error("本地模型响应未完整结束") }
      const message = (data.message && typeof data.message === "object" && !Array.isArray(data.message) ? data.message : {}) as Json
      let index = 0
      const toolCalls = toOpenAIToolCalls(message.tool_calls, () => index++)
      return new Response(JSON.stringify({
        id, object: "chat.completion", created, model,
        choices: [{ index: 0, message: { role: "assistant", content: typeof message.content === "string" ? message.content : "", ...(toolCalls.length ? { tool_calls: toolCalls } : {}) }, finish_reason: finishReason(data.done_reason, toolCalls.length > 0) }],
        usage: usageOf(data),
      }), { status: 200, headers: { "content-type": "application/json" } })
    }
    const encoder = new TextEncoder()
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const reader = upstream.body!.getReader()
        const decoder = new TextDecoder()
        let buffer = "", sentRole = false, sawToolCall = false, sawDone = false, index = 0
        const emit = (chunk: unknown) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`))
        try {
          for (;;) {
            const { done, value } = await reader.read()
            if (done) break
            buffer += decoder.decode(value, { stream: true })
            let newline: number
            while ((newline = buffer.indexOf("\n")) >= 0) {
              const line = buffer.slice(0, newline).trim()
              buffer = buffer.slice(newline + 1)
              if (!line) continue
              const data = JSON.parse(line) as Json
              const message = (data.message && typeof data.message === "object" && !Array.isArray(data.message) ? data.message : {}) as Json
              const delta: Json = {}
              if (!sentRole) { delta.role = "assistant"; sentRole = true }
              if (typeof message.content === "string" && message.content) delta.content = message.content
              const toolCalls = toOpenAIToolCalls(message.tool_calls, () => index++)
              if (toolCalls.length) { delta.tool_calls = toolCalls; sawToolCall = true }
              if (data.done === true) {
                sawDone = true
                emit({ id, object: "chat.completion.chunk", created, model, choices: [{ index: 0, delta, finish_reason: finishReason(data.done_reason, sawToolCall) }], usage: usageOf(data) })
              } else {
                emit({ id, object: "chat.completion.chunk", created, model, choices: [{ index: 0, delta, finish_reason: null }] })
              }
            }
          }
          // 上游未给出 done 行即为截断：整条流报错，绝不补一个假的完成块。
          if (!sawDone) { controller.error(new Error("本地模型响应未完整结束")); return }
          controller.enqueue(encoder.encode("data: [DONE]\n\n"))
          controller.close()
        } catch (error) {
          // 上游中断或调用方取消：整条流报错，绝不补一个假的完成块。
          controller.error(error)
        } finally { reader.releaseLock() }
      },
      async cancel(reason) { await upstream.body?.cancel(reason).catch(() => undefined) },
    })
    return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream", "cache-control": "no-cache" } })
  }
}
