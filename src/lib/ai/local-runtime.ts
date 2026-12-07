/**
 * 本地端点能力探测（docs/621 C1）。
 *
 * 目的：自定义文本模型（本地部署）的**真实**可用窗口必须被获知，而不是沿用 16000 的保守默认值。
 * ollama 的 OpenAI 兼容端点忽略 `options.num_ctx`，只有原生 `/api/chat` 支持按请求下发；
 * 因此应用需要先识别「这是不是 ollama」，再决定是否挂载原生传输层（C2）。
 *
 * 约束：
 * - 只对自定义文本模型发起；预设供应商与文生图永不探测。
 * - 探测请求必须走已授权出口（调用方传入 `bindModelFetch` 包装后的 fetch），不得绕过主进程网关。
 * - 探测失败不是错误：返回 `unknown`，调用方沿用既有行为。
 */

export type LocalRuntimeKind = "ollama" | "unknown"
export interface LocalRuntimeProbe { kind: LocalRuntimeKind; modelContextLength?: number }

const SHOW_TIMEOUT_MS = 5_000
const MAX_SHOW_BYTES = 256 * 1024
const SUCCESS_TTL_MS = 10 * 60_000
const FAILURE_TTL_MS = 60_000

/** 去掉末尾 `/v1`（含 `/v1/`）；无路径时取 origin。 */
export function nativeBase(endpoint: string): string {
  const url = new URL(endpoint)
  const path = url.pathname.replace(/\/+$/, "")
  return url.origin + (path.endsWith("/v1") ? path.slice(0, -3) : path)
}

/**
 * 端点是否位于 origin 根。
 * 这是网关 native 路径白名单（C1）与原生传输层挂载（C2）的**共同前提**：
 * 子路径端点（如 `https://host/tenant-A/v1`）一律不开放 `/api/*`，避免跨租户路径逃逸。
 */
export function isOriginRootEndpoint(endpoint: string): boolean {
  try { return nativeBase(endpoint) === new URL(endpoint).origin } catch { return false }
}

interface CacheEntry { value: LocalRuntimeProbe; expiresAt: number }
const cache = new Map<string, CacheEntry>()
const inflight = new Map<string, Promise<LocalRuntimeProbe>>()

/** 测试用：清空探测缓存。 */
export function resetLocalRuntimeCache() { cache.clear(); inflight.clear() }

function contextLengthOf(modelInfo: unknown): number | undefined {
  if (!modelInfo || typeof modelInfo !== "object" || Array.isArray(modelInfo)) return undefined
  let best: number | undefined
  for (const [key, value] of Object.entries(modelInfo as Record<string, unknown>)) {
    if (!key.endsWith(".context_length")) continue
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) continue
    if (best === undefined || value > best) best = value
  }
  return best
}

function isOllamaShow(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false
  const row = value as Record<string, unknown>
  const modelInfo = row.model_info
  return (!!modelInfo && typeof modelInfo === "object" && !Array.isArray(modelInfo))
    || Array.isArray(row.capabilities)
    || typeof row.template === "string"
}

async function readBounded(response: Response, limit: number): Promise<string> {
  if (!response.body) return ""
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) break
      size += chunk.value.byteLength
      if (size > limit) { await reader.cancel().catch(() => undefined); return "" }
      chunks.push(chunk.value)
    }
  } finally { reader.releaseLock() }
  return Buffer.concat(chunks, size).toString("utf8")
}

export interface ProbeInput {
  endpoint: string
  modelId: string
  /** 必须是已授权出口（bindModelFetch 包装后的 fetch）。 */
  fetch: typeof fetch
  signal?: AbortSignal
  now?: () => number
}

/**
 * 探测本地端点是否为 ollama，并读取模型真实上下文上限。
 * 成功缓存 10 分钟，失败缓存 60 秒；同 key 的并发探测合并为一次。
 */
export async function probeLocalRuntime(input: ProbeInput): Promise<LocalRuntimeProbe> {
  const now = input.now ?? Date.now
  const key = `${input.endpoint}|${input.modelId}`
  const cached = cache.get(key)
  if (cached && cached.expiresAt > now()) return cached.value
  const pending = inflight.get(key)
  if (pending) return pending
  const run = (async (): Promise<LocalRuntimeProbe> => {
    let result: LocalRuntimeProbe = { kind: "unknown" }
    try {
      const url = nativeBase(input.endpoint) + "/api/show"
      const timeout = AbortSignal.timeout(SHOW_TIMEOUT_MS)
      const signal = input.signal ? AbortSignal.any([input.signal, timeout]) : timeout
      const response = await input.fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ model: input.modelId }),
        signal,
      })
      if (response.ok) {
        const parsed: unknown = JSON.parse(await readBounded(response, MAX_SHOW_BYTES) || "null")
        if (isOllamaShow(parsed)) {
          const modelContextLength = contextLengthOf(parsed.model_info)
          result = { kind: "ollama", ...(modelContextLength ? { modelContextLength } : {}) }
        }
      } else { await response.body?.cancel().catch(() => undefined) }
    } catch { result = { kind: "unknown" } }
    cache.set(key, { value: result, expiresAt: now() + (result.kind === "ollama" ? SUCCESS_TTL_MS : FAILURE_TTL_MS) })
    return result
  })()
  inflight.set(key, run)
  try { return await run } finally { inflight.delete(key) }
}
