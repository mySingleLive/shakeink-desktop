import { randomUUID } from "node:crypto"
import { lookup } from "node:dns/promises"
import type { LookupAddress } from "node:dns"
import { isIP } from "node:net"
import { Agent } from "undici"
import { z } from "zod"
import { waitWithAbort } from "../../src/lib/abortable-stream"
import { publicAddress } from "../core/image-resource"
import { RevisionConflict, VersionedStore, type StoreOptions } from "../core/versioned-store"
import { normalizeZhuqueGateway, needsZhuqueConfirmation } from "../shared/zhuque"
import type { ZhuqueReply, ZhuqueSegment, ZhuqueStatus } from "../shared/zhuque"
import type { SecretProtection } from "./model-repository"

const responseSchema = z.object({
  status: z.literal("success"),
  segment_labels: z.array(z.object({
    text: z.string().min(1),
    label: z.union([z.literal(0), z.literal(1), z.literal(2)]),
    order: z.int().nonnegative(),
    position: z.tuple([z.int().nonnegative(), z.int().positive()]),
    conf: z.number().min(0).max(1).nullish()
  })).min(1).max(50_000)
})
const invalidResult = "朱雀结果不完整或无法与原文对齐，请检查范围后重试。"
class ZhuqueError extends Error {}

/** Makers returns [start, length]. The single segment in the official example
 * also fits [start, end]. Require one convention and one unit for the entire
 * response, then return exact offsets in the original UTF-16 string. */
export function mapZhuqueSegments(text: string, response: unknown): ZhuqueSegment[] {
  const parsed = responseSchema.safeParse(response)
  if (!parsed.success) throw new ZhuqueError(invalidResult)
  const rows = parsed.data.segment_labels.sort((a, b) => a.order - b.order)
  if (rows.some((row, i) => i > 0 && row.order === rows[i - 1].order)) throw new ZhuqueError(invalidResult)
  function align(units: (part: string) => number) {
    const segments: ZhuqueSegment[] = []
    let cursor = 0, position = 0
    let matchesEnd = true, matchesLength = true
    for (const row of rows) {
      const [start, second] = row.position
      while (position < start && /\s/u.test(text[cursor] ?? "")) position += units(text[cursor++])
      if (position !== start || !row.text.isWellFormed() || !text.startsWith(row.text, cursor)) return null
      const length = units(row.text)
      matchesLength &&= second === length
      matchesEnd &&= second === start + length
      if (!matchesLength && !matchesEnd) return null
      if (row.text.trim()) {
        segments.push({ start: cursor, end: cursor + row.text.length, label: row.label,
          confidence: row.conf == null ? null : Number((row.conf * 100).toFixed(8)) })
      }
      position = start + length
      cursor += row.text.length
    }
    return segments.length && !text.slice(cursor).trim() ? segments : null
  }
  const segments = align(s => s.length) ?? align(s => Array.from(s).length) ?? align(s => Buffer.byteLength(s))
  if (!segments) throw new ZhuqueError(invalidResult)
  return segments
}

const gatewayName = z.string().max(253)
  .regex(/^(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,63}$/)
  .refine(host => !/\.(?:localhost|local|lan|internal|invalid|test|onion|example)$/.test(host))
const keySchema = z.string().max(4096).regex(/^[\x21-\x7e]+$/)
const actionSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("status") }),
  z.strictObject({ type: z.literal("save"), revision: z.uuid().nullable(), gateway: z.string().max(300),
    confirmGateway: z.string().max(300).optional(), apiKey: z.union([keySchema,z.literal("")]), enabled: z.boolean() }),
  z.strictObject({ type: z.literal("remove"), revision: z.uuid() }),
  z.strictObject({ type: z.literal("detect"), revision: z.uuid(), id: z.uuid(), text: z.string().max(500_000).refine(text => Boolean(text.trim())) })
])
const configSchema = z.strictObject({
  revision: z.uuid(), gateway: gatewayName, encrypted: z.base64().max(32768),
  state: z.enum(["pending", "available", "invalid", "disabled"])
}).nullable()
type Config = z.infer<typeof configSchema>
type Protection = SecretProtection & { getSelectedStorageBackend?(): string }
type Action = z.infer<typeof actionSchema>
const changed = "朱雀网关配置已变更，请重新确认。"
const invalidKey = "朱雀凭证失效，请在设置中更新 API Key。"
const cancelled = "朱雀检测已停止。"

function status(config: Config): ZhuqueStatus {
  if (!config) return { state: "missing", gateway: "", revision: null }
  return { state: config.state, gateway: config.gateway, revision: config.revision }
}

export async function resolveGateway(gateway: string, requested: string,
  resolve: (host: string) => Promise<LookupAddress[]> = host => lookup(host, { all: true })) {
  if (gateway !== requested || !gatewayName.safeParse(gateway).success) throw new Error("Invalid gateway")
  const addresses = await resolve(gateway)
  if (!addresses.length || addresses.length > 32 || addresses.some(({ address, family }) =>
    family !== isIP(address) || !publicAddress(address))) throw new Error("Invalid gateway")
  return addresses
}

// Resolve only inside the connector. TLS and Host still use the confirmed
// domain, and a second DNS answer cannot route credentials to the intranet.
function gatewayAgent(gateway: string, ensure: () => void) {
  return new Agent({ connect: { lookup(host, options, callback) {
    void resolveGateway(gateway, host).then(addresses => {
      ensure()
      const candidates = addresses.filter(row => !options.family || options.family === row.family)
      if (!candidates.length) throw new Error()
      if (options.all) callback(null, candidates)
      else callback(null, candidates[0].address, candidates[0].family)
    }).catch(() => callback(new Error("Gateway unavailable"), "", 4))
  } } })
}

async function readResult(response: Response, signal: AbortSignal) {
  const reader = response.body?.getReader()
  if (!reader) throw new ZhuqueError(invalidResult)
  const chunks: Uint8Array[] = []
  let length = 0
  try {
    for (;;) {
      const { done, value } = await waitWithAbort(reader.read(), signal)
      if (done) break
      length += value.length
      if (length > 8 * 1024 * 1024) throw new ZhuqueError(invalidResult)
      chunks.push(value)
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"))
  } catch { throw new ZhuqueError(invalidResult) }
  finally { void reader.cancel().catch(() => {}) }
}

/** The detector owns its own credentials. No chat-model or renderer API may
 * extract them, and the detector accepts no URL from a detection request. */
export class ZhuqueService {
  private readonly store: VersionedStore<Config>
  private readonly active = new Map<string, { owner: string; controller: AbortController; text: string }>()

  constructor(path: string, private protection: Protection, options: StoreOptions = {},
    private send: typeof fetch = globalThis.fetch, private timeout = 60_000) {
    this.store = new VersionedStore<Config>(path, null, configSchema.parse, options)
  }

  get activeCount() { return this.active.size }
  cancel(owner: string, id: string) {
    const request = this.active.get(id)
    if (request?.owner === owner) request.controller.abort()
  }
  cancelOwner(owner: string) {
    for (const [id, request] of this.active) if (request.owner === owner) this.cancel(owner, id)
  }

  private protect<T>(operation: () => T): T {
    try {
      if (this.protection.isEncryptionAvailable() && this.protection.getSelectedStorageBackend?.() !== "basic_text") return operation()
    } catch { /* Never forward OS errors or decrypted content. */ }
    throw new ZhuqueError("系统密钥保护不可用，请检查系统密钥服务或重新输入 API Key。")
  }

  async handle(owner: string, input: unknown, current: () => boolean = () => true): Promise<ZhuqueReply> {
    const check = () => { if (!current()) throw new ZhuqueError("所属窗口已变化，请重新打开检测面板。") }
    try {
      check()
      const parsed = actionSchema.safeParse(input)
      if (!parsed.success) throw new ZhuqueError("朱雀请求无效，请核对配置或缩小检测范围。")
      const action = parsed.data
      if (action.type === "detect") return await this.detect(owner, action, check)
      const { value, revision } = await this.store.read()
      check()
      if (action.type === "status") return { ok: true, status: status(value) }
      if (action.revision !== (value?.revision ?? null)) throw new ZhuqueError(changed)
      let next: Config = null
      if (action.type === "save") {
        const gateway = normalizeZhuqueGateway(action.gateway)
        if (!gatewayName.safeParse(gateway).success) throw new ZhuqueError("请填写腾讯云 EdgeOne 企业网关域名，不含路径或端口。")
        if (needsZhuqueConfirmation(gateway, value?.gateway ?? "") && normalizeZhuqueGateway(action.confirmGateway ?? "") !== gateway)
          throw new ZhuqueError("请再次输入腾讯云控制台分配的完整网关域名。")
        let encrypted: string
        if (action.apiKey) {
          encrypted = this.protect(() => this.protection.encryptString(JSON.stringify({ gateway, key: action.apiKey })).toString("base64"))
        } else {
          if (!value || value.gateway !== gateway) throw new ZhuqueError("请填写该网关的 API Key。")
          if (value.state === "invalid") throw new ZhuqueError(invalidKey)
          encrypted = value.encrypted
        }
        next = { gateway, encrypted, revision: randomUUID(), state: action.enabled ? "pending" : "disabled" }
      }
      await this.store.update(revision, next, () => {
        check()
        for (const { controller } of this.active.values()) controller.abort()
      })
      check()
      return { ok: true, status: status(next) }
    } catch (error) {
      return { ok: false, error: error instanceof ZhuqueError ? error.message :
        error instanceof RevisionConflict ? changed : "无法读写朱雀配置，请检查本机设置。" }
    }
  }

  private async remember(config: NonNullable<Config>, revision: number, state: "available" | "invalid" | "pending", check: () => void) {
    if (config.state === state) return
    try {
      await this.store.update(revision, { ...config, state }, check)
    } catch (error) {
      if (!(error instanceof RevisionConflict)) throw error
      // Two fields can complete concurrently. Reconcile metadata only, never
      // repeat a paid request or replace a newly issued credential.
      const latest = await this.store.read()
      check()
      if (!latest.value || latest.value.revision !== config.revision) throw new ZhuqueError(changed)
      if (latest.value.state === state) return
      if (latest.value.state === "invalid") throw new ZhuqueError(invalidKey)
      await this.store.update(latest.revision, { ...latest.value, state }, check)
    }
  }

  private async detect(owner: string, action: Extract<Action, { type: "detect" }>, check: () => void): Promise<ZhuqueReply> {
    const { id, text } = action
    if (this.active.has(id) || [...this.active.values()].some(request => request.owner === owner && request.text === text && !request.controller.signal.aborted))
      throw new ZhuqueError("该范围正在检测中。")
    const controller = new AbortController()
    this.active.set(id, { owner, controller, text })
    let deadline: AbortSignal | undefined
    let agent: Agent | undefined
    const ensure = () => {
      check()
      if (controller.signal.aborted) throw new ZhuqueError(cancelled)
      if (deadline?.aborted) throw new ZhuqueError("朱雀检测超时，请稍后重试。")
    }
    try {
      const { value, revision } = await this.store.read()
      ensure()
      if (!value || value.revision !== action.revision) throw new ZhuqueError(changed)
      if (value.state === "invalid") throw new ZhuqueError(invalidKey)
      if (value.state === "disabled") throw new ZhuqueError("朱雀检测已停用。")
      const key = this.protect(() => {
        const secret = JSON.parse(this.protection.decryptString(Buffer.from(value.encrypted, "base64")))
        if (secret.gateway !== value.gateway) throw new Error()
        return keySchema.parse(secret.key)
      })
      deadline = AbortSignal.timeout(this.timeout)
      const signal = AbortSignal.any([controller.signal, deadline])
      agent = gatewayAgent(value.gateway, ensure)
      const init: RequestInit & { dispatcher: Agent } = {
        method: "POST", signal, redirect: "error", credentials: "omit", dispatcher: agent,
        headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
        body: JSON.stringify({ text, is_merge: false })
      }
      const sent = this.send("https://" + value.gateway + "/v1/providers/zhuque-text/classify", init)
      const response = await waitWithAbort(sent.then(reply => {
        if (signal.aborted) void reply.body?.cancel().catch(() => {})
        return reply
      }), signal)
      ensure()
      if (!response.ok) {
        void response.body?.cancel().catch(() => {})
        if (response.status === 401) {
          await this.remember(value, revision, "invalid", ensure)
          ensure()
          for (const [other, request] of this.active) if (other !== id) request.controller.abort()
          throw new ZhuqueError(invalidKey)
        }
        if (response.status === 403) {
          await this.remember(value, revision, "pending", ensure)
          throw new ZhuqueError("朱雀网关未授权，请核对 zhuque-text 权限。")
        }
        if (response.status === 429) throw new ZhuqueError("朱雀网关限流，请稍后重试。")
        throw new ZhuqueError("朱雀服务暂时不可用，请稍后重试。")
      }
      const segments = mapZhuqueSegments(text, await readResult(response, signal))
      ensure()
      await this.remember(value, revision, "available", ensure)
      ensure()
      return { ok: true, status: status({ ...value, state: "available" }), segments }
    } catch (error) {
      ensure()
      if (error instanceof ZhuqueError || error instanceof RevisionConflict) throw error
      throw new ZhuqueError("朱雀网络请求失败，请检查网关和网络。")
    } finally {
      this.active.delete(id)
      void agent?.destroy().catch(() => {})
    }
  }
}
