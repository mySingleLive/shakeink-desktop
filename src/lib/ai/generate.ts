import { snapshotForRecord } from "@desktop/service/models"
import { IMPORT_AUTO_RETRIES } from "@desktop/shared/novel-import-wizard"
import { acquireLongTask, runInsideLongTask, withLongTask } from "@/lib/long-task"
import { jsonSchema, Output, streamText, type JSONSchema7 } from "ai"
import type { z } from "zod"

import { currentChatExecution } from "@/lib/chat-execution"
import { waitWithAbort } from "@/lib/abortable-stream"
import type { ModelTier } from "@/generated/prisma/client"
import { getMaxNetworkRetries, runWithNetworkRetry } from "@/lib/ai/network-retry"
import { getModelForUser, type ResolvedModel } from "@/lib/ai/provider"
import { renderPrompt } from "@/lib/prompts/render"
import { checkQuota, recordUsage } from "@/lib/quota"
import { storyDraftText } from "@/lib/story-draft"
import { JSON_OUTPUT_INSTRUCTION } from "@/lib/ai/json-output-instruction"
import { ContentError } from "@/lib/content-errors"
import { estimateTokens } from "./context-budget"
import { detectPromptTruncation, safeInputBudget } from "./local-budget"

export type GenerateUsage = { checkQuota: typeof checkQuota; recordUsage: typeof recordUsage }

/**
 * 一次性生成的窗口保护（docs/621 C7）：本地模型按安全预算校验，超限抛可执行错误。
 * 非本地模型行为完全不变。
 */
export function assertOneShotPromptFits(prompt: string, contextWindow: number, local: boolean) {
  if (!local) return
  const estimate = estimateTokens(prompt)
  const budget = safeInputBudget(contextWindow)
  if (estimate > budget) throw new ContentError("MODEL_CONTEXT_OVERFLOW", `本次生成所需上下文约 ${estimate} token，超过本地模型可用预算 ${budget}（窗口 ${contextWindow}）；请缩小本轮任务，或在模型「高级配置」提高上下文上限`, 413)
}

/** 生成后判定服务端是否静默截断（docs/621 C4）。命中即抛错，绝不把截断产物当成功。 */
export function assertNotTruncated(input: { prompt: string; actual: number; contextWindow: number; local: boolean; native: boolean }) {
  if (!input.local || !input.actual) return
  if (!detectPromptTruncation({ estimate: estimateTokens(input.prompt), calibration: 1, actual: input.actual, window: input.contextWindow, local: true, native: input.native })) return
  throw new ContentError("MODEL_CONTEXT_TRUNCATED", `模型服务实际只收到约 ${input.actual} token（本次发送约 ${estimateTokens(input.prompt)}），提示被服务端静默截断；请提高本地服务窗口（如 ollama 的 OLLAMA_CONTEXT_LENGTH 或 Modelfile num_ctx），或在模型「高级配置」调低上下文上限后重试`, 413)
}

interface GenerateBaseOptions {
  userId: string
  usage?: GenerateUsage
  maxNetworkRetries?: number
  novelId?: string
  /** Retained signature only; desktop never routes by platform tier. */
  tier?: ModelTier
  /** Review boundaries declare their role; no action-name guessing or text fallback. */
  role?: "text" | "review"
  /** 用量记录的场景标识，如 outline.generate / chapter.generate */
  action: string
  abortSignal?: AbortSignal
  /** 服务层固定评审配置后注入，不能来自路由/工具参数。 */
  resolvedModel?: ResolvedModel
  /** 服务层显式选择的原生 JSON 输出合同；不改变默认文本生成。 */
  jsonOutputSchema?: JSONSchema7
  /** 需要可复现的抽取时由调用者显式设置，其他生成沿用模型默认值。 */
  temperature?: number
  /** 服务层按实际模型容量显式预留输出；省略时使用原SDK默认值。 */
  maxOutputTokens?: number
  /** 子生成仅透出创作文本预览，评审和内部推理不发送到内容面板。 */
  preview?: boolean
}

/** 提示词来源：模板 key + 变量，或直接给完整 prompt */
export type PromptSource =
  | { promptKey: string; vars?: Record<string, string> }
  | { prompt: string }

export type GenerateOptions = GenerateBaseOptions & PromptSource

export interface GenerateResult {
  text: string
  promptTokens: number
  completionTokens: number
  cost: number
  finishReason?: string
  /** Present only when the provider or SDK reported a cache split (docs/522 §1). */
  cacheReadTokens?: number
  noCacheTokens?: number
  /** 'provider': DeepSeek metadata, undefined when unreported; 'sdk': SDK details, where 0 may mean unreported. */
  cacheSource?: "provider" | "sdk"
}

const count = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0
/** Single-step calls only: stream.usage equals totalUsage. Keys are added only with values. */
function cacheSplit(usage: { inputTokenDetails?: { cacheReadTokens?: number; noCacheTokens?: number } }, metadata: unknown): Pick<GenerateResult, "cacheReadTokens" | "noCacheTokens" | "cacheSource"> {
  const provider = metadata && typeof metadata === "object" ? (metadata as Record<string, unknown>).deepseek as Record<string, unknown> | undefined : undefined
  if (provider && count(provider.promptCacheHitTokens) && count(provider.promptCacheMissTokens)) return { cacheReadTokens: provider.promptCacheHitTokens, noCacheTokens: provider.promptCacheMissTokens, cacheSource: "provider" }
  const details = usage.inputTokenDetails
  if (details && count(details.cacheReadTokens) && count(details.noCacheTokens)) return { cacheReadTokens: details.cacheReadTokens, noCacheTokens: details.noCacheTokens, cacheSource: "sdk" }
  return {}
}

export interface GenerateJSONResult<T> {
  data: T
  promptTokens: number
  completionTokens: number
  cost: number
  finishReason?: string
}

async function resolvePrompt(source: PromptSource): Promise<string> {
  if ("prompt" in source) {
    return source.prompt
  }
  return renderPrompt(source.promptKey, source.vars ?? {})
}

/**
 * 一次性文本生成：checkQuota → 选模型 → 渲染提示词 → 调用 → 记录用量。
 */
export function generateText(opts: GenerateOptions): Promise<GenerateResult> {
  const executionSignal = currentChatExecution()?.signal
  const signal = opts.abortSignal && executionSignal ? AbortSignal.any([opts.abortSignal, executionSignal]) : opts.abortSignal ?? executionSignal
  return withLongTask(() => generateTextInSlot(opts), signal)
}
async function generateTextInSlot(opts: GenerateOptions): Promise<GenerateResult> {
  const execution = currentChatExecution()
  const signals = [opts.abortSignal, execution?.signal].filter((signal): signal is AbortSignal => !!signal)
  const abortSignal = AbortSignal.any(signals)
  if (opts.maxNetworkRetries !== undefined && (!Number.isSafeInteger(opts.maxNetworkRetries) || opts.maxNetworkRetries < 0 || opts.maxNetworkRetries > 5)) throw new Error("模型网络重试预算无效")
  await (opts.usage?.checkQuota ?? checkQuota)(opts.userId)
  const resolved = opts.resolvedModel ?? await getModelForUser(opts.userId, { tier: opts.tier, role: opts.role, fetch: currentChatExecution()?.networkRetry?.fetch })
  const { model, modelRecord, providerOptions } = resolved
  const prompt = await resolvePrompt(opts)
  assertOneShotPromptFits(prompt, modelRecord.contextWindow, !!resolved.runtime)

  // 网络断连透明重试（见 lib/ai/network-retry.ts；次数后台可配，缺省 5）：
  // 关闭 SDK 内建重试，计数统一由外层包装承担
  const callModel = async () => {
    let raw = "", previewAt = 0
    const progress = opts.preview ? execution?.progress : undefined
    progress?.({ storyDraft: { text: "" } })
    let streamError: unknown
    // These callers consume complete JSON. Keep its server format and final
    // validator, without repeatedly parsing incomplete prefixes for partials.
    const output = opts.jsonOutputSchema ? { ...Output.object({ schema: jsonSchema(opts.jsonOutputSchema) }), parsePartialOutput: async () => undefined } : undefined
    const stream = streamText({ onError: ({ error }) => { streamError = error }, model, prompt, providerOptions,
      ...(opts.temperature === undefined ? {} : { temperature: opts.temperature }),
      ...(output ? { output } : {}), ...(opts.maxOutputTokens === undefined ? {} : { maxOutputTokens: opts.maxOutputTokens }), maxRetries: 0, abortSignal, onChunk: ({ chunk }) => {
      if (!progress || chunk.type !== "text-delta") return
      raw += chunk.text
      if (Date.now() - previewAt >= 120) { previewAt = Date.now(); progress?.({ storyDraft: { text: storyDraftText(raw) } }) }
    } })
    const [text, usage, finishReason, providerMetadata] = await waitWithAbort(Promise.all([stream.text, stream.usage, stream.finishReason, stream.providerMetadata]), abortSignal).catch(error => {
      abortSignal.throwIfAborted()
      // SDK 的结果 promise 可能以 NoOutput 拒绝；保留 onError 已捕获的原供应商故障。
      throw streamError ?? error
    })
    abortSignal.throwIfAborted()
    if (streamError) throw streamError
    progress?.({ storyDraft: { text: storyDraftText(text) } })
    return { text, usage, finishReason, providerMetadata }
  }
  const result = await runWithNetworkRetry(callModel, {
    maxRetries: opts.maxNetworkRetries ?? execution?.networkRetry?.maxRetries ?? await getMaxNetworkRetries(),
    shouldRetry: execution?.networkRetry?.canRetry,
    signal: abortSignal,
    onRetry: execution?.networkRetry?.notify ?? (({ retryNumber, maxRetries }) =>
      console.warn(
        `[generate] 网络错误，进行第 ${retryNumber}/${maxRetries} 次重试（action=${opts.action}）`
      )),
  })
  const promptTokens = result.usage.inputTokens ?? 0
  assertNotTruncated({ prompt, actual: promptTokens, contextWindow: modelRecord.contextWindow, local: !!resolved.runtime, native: !!resolved.runtime?.native })
  const completionTokens = result.usage.outputTokens ?? 0
  const cost = result.usage.inputTokens === undefined && result.usage.outputTokens === undefined ? 0 : await (opts.usage?.recordUsage ?? recordUsage)({
    userId: opts.userId,
    novelId: opts.novelId,
    modelId: modelRecord.id,
    modelSnapshot: snapshotForRecord(modelRecord),
    action: opts.action,
    promptTokens,
    completionTokens,
  })

  return { text: result.text, promptTokens, completionTokens, cost, finishReason: result.finishReason, ...cacheSplit(result.usage, result.providerMetadata) }
}

/**
 * 流式文本生成：同 generateText 链路，返回 AI SDK 的 StreamTextResult。
 * 调用方用 result.toTextStreamResponse() / toUIMessageStreamResponse() 输出。
 * 用量在 onFinish 回调里记录（失败仅记日志，不影响流）。
 */
export async function streamGeneration(opts: GenerateOptions) {
  await checkQuota(opts.userId)
  const resolved = opts.resolvedModel ?? await getModelForUser(opts.userId, { tier: opts.tier, role: opts.role, fetch: currentChatExecution()?.networkRetry?.fetch })
  const { model, modelRecord, providerOptions } = resolved
  const prompt = await resolvePrompt(opts)
  assertOneShotPromptFits(prompt, modelRecord.contextWindow, !!resolved.runtime)

  const executionSignal = currentChatExecution()?.signal
  const signal = opts.abortSignal && executionSignal ? AbortSignal.any([opts.abortSignal, executionSignal]) : opts.abortSignal ?? executionSignal
  const release = await acquireLongTask(signal)
  try {
  const result = runInsideLongTask(() => streamText({
    model,
    prompt,
    providerOptions,
    abortSignal: signal,
    maxRetries: 0,
    onFinish: async (event) => {
      try {
        if (event.usage.inputTokens === undefined && event.usage.outputTokens === undefined) return
        await recordUsage({
          userId: opts.userId,
          novelId: opts.novelId,
          modelId: modelRecord.id,
    modelSnapshot: snapshotForRecord(modelRecord),
          action: opts.action,
          promptTokens: event.usage.inputTokens ?? 0,
          completionTokens: event.usage.outputTokens ?? 0,
        })
      } catch (err) {
        console.error(`[generate] 记录用量失败（action=${opts.action}）：`, err)
      }
    },
  }))
  // SDK finishReason resolves before the awaited onFinish callback. Keep the
  // database lease until stream flush and its final usage transaction settle.
  void Promise.resolve(result.consumeStream()).then(release, release)

  if (!resolved.runtime) return result
  // 本地模型：在 fullStream 上加截断守卫；命中即让整条流报错，消费方（章节/改进/框选）按既有失败分支处理。
  const guarded = result.fullStream.pipeThrough(new TransformStream({
    transform(part, controller) { controller.enqueue(part) },
    async flush(controller) {
      // 用量在流结束后才可读；命中静默截断即让整条流报错，消费方按既有失败分支处理。
      const usage = await Promise.resolve(result.usage).catch(() => null)
      const actual = typeof usage?.inputTokens === "number" ? usage.inputTokens : 0
      try { assertNotTruncated({ prompt, actual, contextWindow: resolved.modelRecord.contextWindow, local: true, native: !!resolved.runtime?.native }) }
      catch (error) { controller.error(error) }
    },
  }))
  return new Proxy(result, { get(target, property, receiver) { return property === "fullStream" ? guarded : Reflect.get(target, property, receiver) } })
  } catch (error) { release(); throw error }
}

type JsonGenerationOptions<T> = GenerateOptions & {
  schema: z.ZodType<T>
  plainJsonOnly?: boolean
  maxGenerations?: number
  repair?: (input: { text:string; error:StructuredGenerationError; prompt:string; correction:string }) =>
    string | { correction:string; jsonOutputSchema:JSONSchema7 } | Promise<string | { correction:string; jsonOutputSchema:JSONSchema7 }>
}
type JsonGenerationDeps = { generateText: typeof generateText }

/** 结构化生成默认允许一次纠错，普通调用最多生成四次。 */
export async function generateJSON<T>(
  opts: JsonGenerationOptions<T>,
  deps?: JsonGenerationDeps
): Promise<GenerateJSONResult<T>> {
  return generateBoundedJSON(opts, deps, 4)
}

/** Only the import service's frozen scene roster transaction gets the full repair allowance. */
export async function generateImportSceneRosterJSON<T>(
  opts: JsonGenerationOptions<T> & { repair: NonNullable<JsonGenerationOptions<T>["repair"]> },
  deps?: JsonGenerationDeps
): Promise<GenerateJSONResult<T>> {
  if (opts.action !== "novel.import.analyze" || typeof opts.repair !== "function") throw new Error("场景清单纠错请求无效")
  const limit = 1 + IMPORT_AUTO_RETRIES
  return generateBoundedJSON({ ...opts, maxGenerations: opts.maxGenerations ?? limit }, deps, limit)
}

async function generateBoundedJSON<T>(
  opts: JsonGenerationOptions<T>, deps: JsonGenerationDeps | undefined, limit: number
): Promise<GenerateJSONResult<T>> {
  const { schema, repair, plainJsonOnly, maxGenerations = 2, ...rest } = opts
  if (!Number.isSafeInteger(maxGenerations) || maxGenerations < 1 || maxGenerations > limit) throw new Error('结构化生成次数预算无效')
  // Some import checks require the entire response to be a single object.
  const prompt = (await resolvePrompt(rest)) + (plainJsonOnly ? "\n\n只输出一个完整的纯 JSON 对象，外层不用代码围栏，不加说明。" : JSON_OUTPUT_INSTRUCTION)
  const generate = deps?.generateText ?? generateText
  let correction = ""
  let nextOutputSchema: JSONSchema7 | undefined
  let promptTokens = 0
  let completionTokens = 0
  let cost = 0
  // 默认允许一次纠错；受信服务可在有限预算内选择次数，所有代次仍走原生成与用量路径。
  for (let attempt = 0; attempt < maxGenerations; attempt += 1) {
    const result = await generate({ ...rest, ...(nextOutputSchema === undefined ? {} : { jsonOutputSchema: nextOutputSchema }), prompt: prompt + correction })
    promptTokens += result.promptTokens
    completionTokens += result.completionTokens
    cost += result.cost
    try {
      if (result.finishReason && result.finishReason !== "stop") throw new StructuredGenerationError("incomplete")
      return { data: parseJsonOutput(result.text, schema), promptTokens, completionTokens, cost, finishReason: result.finishReason }
    } catch (error) {
      if (!(error instanceof StructuredGenerationError)) throw error
      const finishReason = result.finishReason === 'stop' || result.finishReason === 'length' || result.finishReason === 'content-filter' || result.finishReason === 'tool-calls' || result.finishReason === 'error' || result.finishReason === 'other' ? result.finishReason : 'unknown'
      try { Object.defineProperty(error, 'finishReason', { value: finishReason, enumerable: false }) } catch { /* Diagnostics never replace the original error. */ }
      if (attempt === maxGenerations - 1) throw error
      correction = `\n\n上一次输出未通过结构校验（${error.message}）。${error.feedback.length ? `具体字段要求：${error.feedback.join("；")}。` : ""}请重新生成完整、闭合的 JSON，严格保留要求的字段与类型，不要加入解释或 Markdown 之外的内容。`
      if (repair) {
        const repaired = await repair({ text: result.text, error, prompt, correction })
        if (typeof repaired === "string") correction = repaired
        else { correction = repaired.correction; nextOutputSchema = repaired.jsonOutputSchema }
      }
    }
  }
  throw new StructuredGenerationError("invalid_json")
}

export class StructuredGenerationError extends Error {
  declare readonly finishReason?: 'stop' | 'length' | 'content-filter' | 'tool-calls' | 'error' | 'other' | 'unknown'
  constructor(readonly kind: "invalid_json" | "invalid_schema" | "incomplete", readonly invalidFields: string[] = [], readonly feedback: string[] = []) {
    super(kind === "incomplete" ? "模型输出未完整结束" : kind === "invalid_json" ? "模型未返回可解析的 JSON" : `模型返回结构不完整${invalidFields.some(Boolean) ? `（${invalidFields.filter(Boolean).join("、")}）` : ""}`)
    this.name = "StructuredGenerationError"
  }
}

export function parseJsonOutput<T>(text: string, schema: z.ZodType<T>): T {
  const candidates: string[] = []
  let invalidFields: string[] | undefined
  let feedback: string[] = []

  // 1. ```json ... ``` 代码块
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/)
  if (fence?.[1]) {
    candidates.push(fence[1].trim())
  }

  // 2. 首个 {/[ 到末尾 }/] 的截取
  const start = text.search(/[{[]/)
  if (start >= 0) {
    const tail = text.slice(start)
    const end = Math.max(tail.lastIndexOf("}"), tail.lastIndexOf("]"))
    if (end >= 0) {
      candidates.push(tail.slice(0, end + 1))
    }
  }

  // 3. 原文兜底
  candidates.push(text.trim())

  for (const candidate of candidates) {
    if (!candidate) continue
    try {
      const parsed = schema.safeParse(JSON.parse(candidate))
      if (parsed.success) return parsed.data
      // 只保存结构路径，不将模型原文、请求头或凭证带入错误日志。
      invalidFields = parsed.error.issues.slice(0, 6).map(issue => issue.path.join(".").slice(0, 100))
      feedback = parsed.error.issues.slice(0, 6).map(issue => `${issue.path.join(".").slice(0, 100)}: ${issue.message.slice(0, 250)}`)
    } catch {
      // 尝试下一个候选
    }
  }
  throw new StructuredGenerationError(invalidFields ? "invalid_schema" : "invalid_json", invalidFields, feedback)
}
