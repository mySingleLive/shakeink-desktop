import assert from "node:assert/strict"
import { after, before, beforeEach, test } from "node:test"
import { mkdtemp, rm } from "node:fs/promises"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { randomUUID } from "node:crypto"
import { Workspaces } from "../../desktop/service/workspaces"
import { ModelRepository, type ModelDraft } from "../../desktop/main/model-repository"
import { ModelService } from "../../desktop/main/model-service"
import { ModelGateway } from "../../desktop/core/model-authorization"
import { configureModelTransport, localModelFetch } from "../../desktop/service/models"
import { LocalDispatcher, matchRoute } from "../../desktop/service/dispatcher"
import { LocalTemplateLibrary } from "../../desktop/service/template-library"
import type { LocalRequest } from "../../desktop/shared/ipc"
import { prisma } from "../../src/lib/db"
import { PROMPT_TEMPLATES } from "../../prisma/seed-templates"
import { WIZARD_TEMPLATES } from "../../src/lib/creation-wizard/templates"
import { prepareTextSelectionRewrite, type SelectionStreamEvent } from "../../src/lib/services/selection-ai"
import { CONTEXT_LIMITS, TEXT_KINDS } from "../../src/lib/selection-ai"

// docs/630 §2 WI-01–WI-12: selection AI for non-manuscript text. Real PGlite, real prompt rendering, real context
// builders, real model gateway with a scripted fetch (no provider is ever called). Prompts stay in memory.
const USER = "local-author"
const draft: ModelDraft = { name: "fixture", provider: "custom", protocol: "openai", modelId: "fixture-text", endpoint: "https://fixture.invalid/v1", kind: "TEXT", contextWindow: 128000, enabled: true, thinkingLevels: [], defaultThinking: "default", apiKey: "private-fixture-key" }
const draft2: ModelDraft = { ...draft, name: "fixture-2", modelId: "fixture-text-2", apiKey: "private-fixture-key-2" }
const protection = { isEncryptionAvailable: () => true, encryptString: (v: string) => Buffer.from(v), decryptString: (v: Buffer) => v.toString() }

type Script = { text: string[]; finish?: string; fail?: boolean; hang?: Promise<void> }
let script: Script = { text: ["改好的文字。"] }
const sent: { model: string; prompt: string; signal?: AbortSignal | null }[] = []
let root = "", works!: Workspaces, repo!: ModelRepository, service!: ModelService, m1 = "", m2 = ""
const originalFetch = globalThis.fetch

const chunk = (delta: object, finish: string | null = null, usage?: object) => `data: ${JSON.stringify({ id: "f", created: 1, model: "x", choices: [{ index: 0, delta, finish_reason: finish }], ...(usage ? { usage } : {}) })}\n\n`
const gateway = new ModelGateway({ keyFor: (id, rev) => repo.keyFor(id, rev), fetch: async (_url, init) => {
  const body = JSON.parse(String(init?.body))
  sent.push({ model: body.model, prompt: body.messages.map((m: { content: string | { text: string }[] }) => typeof m.content === "string" ? m.content : m.content.map(p => p.text).join("")).join("\n"), signal: init?.signal })
  if (script.fail) throw new Error("upstream exploded")
  const parts = [...script.text.map(t => chunk({ content: t })), chunk({}, script.finish ?? "stop", { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 })]
  const enc = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({ async start(c) {
    for (const [i, p] of parts.entries()) { if (i === 1 && script.hang) await script.hang; if (init?.signal?.aborted) { c.error(new DOMException("aborted", "AbortError")); return } c.enqueue(enc.encode(p)) }
    c.enqueue(enc.encode("data: [DONE]\n\n")); c.close()
  } })
  return new Response(stream, { headers: { "content-type": "text/event-stream" } })
} })

const run = <T>(fn: () => Promise<T>) => works.runWithGlobal("inbox", fn)
const scope = { userId: USER, novelId: "novel-t" }
const QUOTE = "雾港码头每逢涨潮便被浓雾封锁，船只只能靠钟声辨认方向。"
const BEFORE = "雾港是一座终年潮湿的海边小城。"
const AFTER = "守雾人世代住在码头尽头的石屋里。"
const REQUIREMENT = "语气更克制，突出私密要求标记"
const TABLE = "| 地点 | 特点 |\n| --- | --- |\n| 雾港码头 | 涨潮封雾 |\n| 钟楼 | 夜里报时 |"
const CELLS = "| 雾港码头 | 涨潮封雾 |\n| 钟楼 | 夜里报时 |"
const TABLE_GUIDE = "保留表头与分隔行"
const CELLS_GUIDE = "不要输出表头分隔行"
const base = () => ({ action: "polish" as const, kind: "world" as const, shape: "text" as const, quote: QUOTE, before: BEFORE, after: AFTER, modelId: m1 })

async function collect(events: AsyncIterable<SelectionStreamEvent>) { const out: SelectionStreamEvent[] = []; for await (const e of events) out.push(e); return out }
/** Body of a 【name】 section, up to the next section header. */
function section(prompt: string, name: string) { const start = prompt.indexOf(`【${name}】`); assert.ok(start >= 0, name); const rest = prompt.slice(start + name.length + 2); const end = rest.indexOf("【"); return end < 0 ? rest : rest.slice(0, end) }
const text = (events: SelectionStreamEvent[]) => events.filter(e => e.type === "text-delta").map(e => (e as { delta: string }).delta).join("")

function request(path: string, body: unknown): LocalRequest {
  return { version: 1, id: randomUUID(), path, method: "POST", headers: { "content-type": "application/json" }, body: Array.from(new TextEncoder().encode(JSON.stringify(body))) }
}
function sse(raw: string) { return raw.split("\n\n").filter(Boolean).map(block => { assert.ok(block.startsWith("data: "), block); return JSON.parse(block.slice(6)) as { type: string; data: Record<string, unknown> } }) }

async function contentSnapshot() {
  const [novel, theme, worlds, settings, characters, foreshadows, scenes] = await Promise.all([
    prisma.novel.findMany({ orderBy: { id: "asc" } }), prisma.theme.findMany({ orderBy: { novelId: "asc" } }), prisma.world.findMany({ orderBy: { id: "asc" } }),
    prisma.setting.findMany({ orderBy: { id: "asc" } }), prisma.character.findMany({ orderBy: { id: "asc" } }), prisma.foreshadow.findMany({ orderBy: { id: "asc" } }), prisma.scene.findMany({ orderBy: { id: "asc" } }),
  ])
  return JSON.stringify({ novel, theme, worlds, settings, characters, foreshadows, scenes, versions: await prisma.contentVersion.count(), mutations: await prisma.contentMutation.count(), planning: await prisma.planningDocument.count() })
}

before(async () => {
  root = await mkdtemp(join(tmpdir(), "xuanxiang-text-selection-ai-"))
  works = new Workspaces(join(root, "app"), join(process.cwd(), "prisma/migrations"))
  repo = new ModelRepository(join(root, "state.json"), protection, gateway); service = new ModelService(repo, gateway)
  configureModelTransport(async (method, value) => {
    if (method === "model.defaults") return service.defaults() as never
    if (method === "model.resolve") return service.resolve(value) as never
    if (method === "model.start") return service.start(value) as never
    if (method === "model.read") return service.read(value) as never
    if (method === "model.cancel") return service.cancel(value) as never
    throw Error("Unexpected transport method " + method)
  })
  globalThis.fetch = localModelFetch
  await works.initialize()
  let state = await repo.saveModel(0, draft); m1 = state.models[0].id
  state = await repo.saveModel(state.revision, draft2); m2 = state.models.find(m => m.modelId === draft2.modelId)!.id
  state.settings.agent.textModelId = m1; await repo.updateSettings(state.revision, state.settings)
  await run(async () => {
    for (const template of PROMPT_TEMPLATES) if (!await prisma.promptTemplate.findUnique({ where: { key: template.key } })) await prisma.promptTemplate.create({ data: { ...template, version: 1, enabled: true } })
  })
})
after(async () => { globalThis.fetch = originalFetch; await service?.close(); await works?.close(); if (root) await rm(root, { recursive: true, force: true }) })

beforeEach(() => run(async () => {
  sent.length = 0; script = { text: ["改好的文字。"] }
  await prisma.scene.deleteMany({ where: { novelId: { in: ["novel-t", "novel-x"] } } })
  await prisma.foreshadow.deleteMany({ where: { novelId: { in: ["novel-t", "novel-x"] } } })
  await prisma.novel.deleteMany({ where: { id: { in: ["novel-t", "novel-x"] } } })
  await prisma.usageRecord.deleteMany({})
  await prisma.novel.create({ data: { id: "novel-t", userId: USER, title: "雾港纪事" } })
  await prisma.theme.create({ data: { novelId: "novel-t", title: "雾中守望", synopsis: "守雾人与小城的故事", referenceCases: "", channel: "男频", genre: "奇幻", tags: [], sellingPoints: "", targetAudience: "" } })
  await prisma.setting.create({ data: { id: "t-style", novelId: "novel-t", type: "STYLE", name: "文风", content: { tone: "冷峻简洁的白描" } } })
  await prisma.world.create({ data: { id: "t-world", novelId: "novel-t", name: "雾海世界", description: "海雾覆盖的群岛" } })
  await prisma.setting.create({ data: { id: "t-rule", novelId: "novel-t", worldId: "t-world", type: "CONCEPT", name: "守雾规则", content: { rule: "雾起时禁止鸣笛" } } })
  await prisma.character.create({ data: { id: "t-keeper", novelId: "novel-t", name: "沈默", roleType: "PROTAGONIST", age: "三十", occupation: "守雾人", personality: "寡言", appearance: "高瘦", clothing: "油布雨衣", catchphrase: "", growthArc: "", relationships: [], extra: {} } })
  await prisma.foreshadow.create({ data: { id: "t-bell", novelId: "novel-t", title: "哑钟", content: "钟楼里有一口从不响的钟" } })
  await prisma.scene.create({ data: { id: "t-dock", novelId: "novel-t", name: "雾港码头", description: "停满渔船的旧码头" } })
  await prisma.scene.create({ data: { id: "t-tower", novelId: "novel-t", name: "钟楼", description: "城中最高的建筑" } })
  // Another user's work in the same database.
  await prisma.user.upsert({ where: { id: "other-user" }, update: {}, create: { id: "other-user", name: "另一位作者", email: "other-user@fixture.invalid", passwordHash: "" } })
  await prisma.novel.create({ data: { id: "novel-x", userId: "other-user", title: "别人的作品" } })
}))

test("WI-01: every text kind streams queued → text-delta → done with its label and guide in the prompt", () => run(async () => {
  assert.equal(TEXT_KINDS.length, 7)
  for (const [index, info] of TEXT_KINDS.entries()) {
    script = { text: ["改", "好了"] }
    const events = await collect(await prepareTextSelectionRewrite(scope, { ...base(), kind: info.key }))
    assert.deepEqual(events.map(e => e.type), ["queued", "text-delta", "text-delta", "done"], info.key)
    assert.equal(text(events), "改好了")
    assert.equal((events.at(-1) as { finishReason: string }).finishReason, "stop")
    const prompt = sent[index].prompt
    assert.ok(prompt.includes(info.label), info.key + " label"); assert.ok(prompt.includes(info.guide), info.key + " guide")
    for (const needle of ["雾港纪事", "润色", QUOTE, BEFORE, AFTER, "保留原意、情节、人称和信息量"]) assert.ok(prompt.includes(needle), `${info.key}: ${needle}`)
    // 「情节」 in the shared instruction is read according to the kind.
    assert.match(prompt, /「情节」/)
  }
  assert.equal(sent.length, 7)
}))

test("WI-02: novel context is included, the selection joins the task and sections are clamped", () => run(async () => {
  await collect(await prepareTextSelectionRewrite(scope, base()))
  const prompt = sent[0].prompt
  for (const needle of ["雾中守望", "冷峻简洁的白描", "沈默", "守雾人", "守雾规则", "雾起时禁止鸣笛", "雾海世界", "哑钟", "钟楼里有一口从不响的钟"]) assert.ok(prompt.includes(needle), needle)
  // The quote names 雾港码头, so its full scene context is selected; 钟楼 is only in the directory.
  assert.ok(prompt.includes("【选定场景路径】雾港码头"))
  assert.equal(prompt.includes("【选定场景路径】钟楼"), false)
  // The requirement is part of the task as well.
  await collect(await prepareTextSelectionRewrite(scope, { ...base(), requirement: "参考钟楼的气氛" }))
  assert.ok(sent[1].prompt.includes("【选定场景路径】钟楼"))
  // Oversized sections are clamped by CONTEXT_LIMITS.
  await prisma.setting.create({ data: { id: "t-huge", novelId: "novel-t", worldId: "t-world", type: "CONCEPT", name: "巨量设定", content: { text: "海".repeat(CONTEXT_LIMITS.settings + 2000) } } })
  await prisma.character.update({ where: { id: "t-keeper" }, data: { personality: "默".repeat(CONTEXT_LIMITS.characters + 2000) } })
  await collect(await prepareTextSelectionRewrite(scope, base()))
  const clamped = sent[2].prompt
  assert.ok(clamped.includes("（已截断）"))
  assert.ok(!clamped.includes("海".repeat(CONTEXT_LIMITS.settings + 1)), "settings clamped")
  assert.ok(!clamped.includes("默".repeat(CONTEXT_LIMITS.characters + 1)), "characters clamped")
}))

test("WI-03: invalid input is rejected with coded errors before any model call", () => run(async () => {
  const cases: [Record<string, unknown>, string, number][] = [
    [{ action: "translate" }, "INVALID_ACTION", 400],
    [{ kind: "chapter" }, "INVALID_KIND", 400],
    [{ quote: "  \n" }, "EMPTY_SELECTION", 400],
    [{ quote: "长".repeat(10001) }, "SELECTION_TOO_LONG", 422],
    [{ before: "前".repeat(1501) }, "INVALID_REQUEST", 400],
    [{ after: "后".repeat(1501) }, "INVALID_REQUEST", 400],
    [{ requirement: "字".repeat(2001) }, "REQUIREMENT_TOO_LONG", 400],
    [{ continuation: "续".repeat(200001) }, "INVALID_REQUEST", 400],
    [{ shape: "grid" }, "INVALID_SHAPE", 400],
    [{ shape: "cells", quote: "普通的一句话" }, "INVALID_SHAPE", 400],
    [{ shape: "cells", quote: "| 雾港码头 | 涨潮封雾 |\n钟楼 | 夜里报时 |" }, "INVALID_SHAPE", 400],
    [{ modelId: "" }, "MODEL_NOT_SELECTED", 400],
  ]
  for (const [patch, code, status] of cases) {
    await assert.rejects(prepareTextSelectionRewrite(scope, { ...base(), ...patch } as never), (e: { code?: string; status?: number }) => {
      assert.equal(e.code, code, JSON.stringify(patch).slice(0, 80)); assert.equal(e.status, status, code); return true
    })
  }
  assert.equal(sent.length, 0)
  // Limits count characters, not UTF-16 units: 1500 astral characters on each side are accepted; 10000 words with spaces are accepted.
  await collect(await prepareTextSelectionRewrite(scope, { ...base(), before: "😀".repeat(1500), after: "😀".repeat(1500), quote: "长 ".repeat(10000) }))
  // Table rows with blank lines between them are valid cells.
  await collect(await prepareTextSelectionRewrite(scope, { ...base(), shape: "cells", quote: "| 雾港码头 | 涨潮封雾 |\n\n| 钟楼 | 夜里报时 |\n" }))
  assert.equal(sent.length, 2)
}))

test("WI-04: a stale model id fails without falling back; the chosen model is used", () => run(async () => {
  await assert.rejects(prepareTextSelectionRewrite(scope, { ...base(), modelId: "deleted-model" }), { code: "MODEL_NOT_FOUND" })
  assert.equal(sent.length, 0)
  await collect(await prepareTextSelectionRewrite(scope, { ...base(), modelId: m2 }))
  assert.equal(sent[0].model, draft2.modelId)
}))

test("WI-05: another user's work or a missing work is 404 before the model or context is touched", () => run(async () => {
  for (const novelId of ["novel-x", "novel-missing"]) {
    // A stale model id would fail with MODEL_NOT_FOUND if the model were resolved first.
    await assert.rejects(prepareTextSelectionRewrite({ userId: USER, novelId }, { ...base(), modelId: "deleted-model" }), { status: 404 })
    await assert.rejects(prepareTextSelectionRewrite({ userId: USER, novelId }, base()), { status: 404 })
  }
  await prisma.novel.update({ where: { id: "novel-t" }, data: { status: "DELETED" } })
  await assert.rejects(prepareTextSelectionRewrite(scope, base()), { status: 404 })
  assert.equal(sent.length, 0)
}))

test("WI-06: continuation carries the generated part and asks only for new text", () => run(async () => {
  await collect(await prepareTextSelectionRewrite(scope, { ...base(), action: "continue", continuation: "已经写好的前半段" }))
  assert.ok(sent[0].prompt.includes("已经写好的前半段"))
  assert.ok(section(sent[0].prompt, "本次任务").includes("只输出接在选区后的新文字"))
  await collect(await prepareTextSelectionRewrite(scope, { ...base(), action: "polish" }))
  assert.equal(section(sent[1].prompt, "本次任务").includes("只输出接在选区后的新文字"), false)
}))

test("WI-07: usage records selection.<action>; no content table is written and no version is created", () => run(async () => {
  const beforeState = await contentSnapshot()
  await collect(await prepareTextSelectionRewrite(scope, base()))
  await collect(await prepareTextSelectionRewrite(scope, { ...base(), action: "expand", requirement: REQUIREMENT }))
  const usage = await prisma.usageRecord.findMany({ orderBy: { createdAt: "asc" } })
  assert.deepEqual(usage.map(u => u.action), ["selection.polish", "selection.expand"])
  assert.ok(usage.every(u => u.novelId === "novel-t"))
  assert.equal(JSON.stringify(usage).includes(QUOTE), false); assert.equal(JSON.stringify(usage).includes(REQUIREMENT), false)
  assert.equal(await contentSnapshot(), beforeState)
}))

test("WI-08: POST /api/novels/novel-t/selection-ai dispatches through routes.generated.ts", () => run(async () => {
  const generated = readFileSync("desktop/service/routes.generated.ts", "utf8")
  const line = generated.split("\n").find(l => l.includes('path: "/api/novels/[id]/selection-ai"'))
  assert.ok(line, "routes.generated.ts registers the route"); assert.match(line!, /scope: "novel"/); assert.match(line!, /\["POST"\]/)
  const map = JSON.parse(readFileSync("docs/migration-map.json", "utf8")) as { routes: { path: string; local: string; origin?: string; methods: string[] }[] }
  const row = map.routes.find(r => r.path === "src/app/api/novels/[id]/selection-ai/route.ts")
  assert.ok(row); assert.equal(row!.local, "desktop/handlers/novels/[id]/selection-ai/route.ts"); assert.equal(row!.origin, "desktop-only"); assert.deepEqual(row!.methods, ["POST"])
  assert.equal(matchRoute("/api/novels/novel-t/selection-ai", "POST")?.row.path, "/api/novels/[id]/selection-ai")
  const dispatcher = new LocalDispatcher(works)
  const path = "/api/novels/novel-t/selection-ai"
  // success stream
  script = { text: ["甲", "乙"] }
  const ok = await dispatcher.handle(request(path, { ...base(), requirement: "更克制" }), new AbortController().signal)
  assert.equal(ok.status, 200); assert.match(ok.headers.get("content-type") ?? "", /^text\/event-stream/)
  const events = sse(await ok.text())
  assert.deepEqual(events.map(e => e.type), ["queued", "text-delta", "text-delta", "done"])
  assert.deepEqual(events.slice(1, 3).map(e => e.data.delta), ["甲", "乙"])
  assert.deepEqual(events[3].data, { finishReason: "stop" })
  // invalid parameters: JSON 400 before any stream
  for (const body of [{ ...base(), action: "translate" }, { ...base(), quote: 42 }, { ...base(), modelId: "" }]) {
    const bad = await dispatcher.handle(request(path, body), new AbortController().signal)
    assert.equal(bad.status, 400); assert.match(bad.headers.get("content-type") ?? "", /json/)
    assert.equal(typeof (await bad.json() as { error: string }).error, "string")
  }
  for (const [patch, code] of [[{ kind: "chapter" }, "INVALID_KIND"], [{ shape: "grid" }, "INVALID_SHAPE"], [{ quote: "" }, "EMPTY_SELECTION"]] as const) {
    const bad = await dispatcher.handle(request(path, { ...base(), ...patch }), new AbortController().signal)
    assert.equal(bad.status, 400); assert.equal((await bad.json() as { code: string }).code, code)
  }
  const missing = await dispatcher.handle(request("/api/novels/novel-missing/selection-ai", base()), new AbortController().signal)
  assert.equal(missing.status, 404)
  assert.equal(sent.length, 1)
  // model error during the stream
  script = { text: [], fail: true }
  const failed = await dispatcher.handle(request(path, base()), new AbortController().signal)
  assert.equal(failed.status, 200)
  const failedEvents = sse(await failed.text())
  assert.equal(failedEvents[0].type, "queued")
  const error = failedEvents.at(-1)!
  assert.equal(error.type, "error"); assert.equal(typeof error.data.code, "string"); assert.equal(typeof error.data.message, "string")
  assert.equal(JSON.stringify(failedEvents).includes(QUOTE), false)
}))

test("WI-09: a client disconnect aborts upstream (service signal and dispatcher request)", () => run(async () => {
  const gate = Promise.withResolvers<void>()
  script = { text: ["一", "二", "三"], hang: gate.promise }
  const abort = new AbortController()
  const it = (await prepareTextSelectionRewrite(scope, base(), abort.signal))[Symbol.asyncIterator]()
  let first = await it.next(); while (!first.done && first.value.type !== "text-delta") first = await it.next()
  abort.abort(); gate.resolve()
  const rest: SelectionStreamEvent[] = []; try { for (;;) { const n = await it.next(); if (n.done) break; rest.push(n.value) } } catch { /* aborted */ }
  assert.equal(sent[0].signal?.aborted, true)
  assert.equal(rest.some(e => e.type === "done"), false)
  // Through the route: the dispatcher's signal is the request signal.
  const gate2 = Promise.withResolvers<void>()
  script = { text: ["一", "二", "三"], hang: gate2.promise }
  const disconnect = new AbortController()
  const response = await new LocalDispatcher(works).handle(request("/api/novels/novel-t/selection-ai", base()), disconnect.signal)
  const reader = response.body!.getReader(), decoder = new TextDecoder()
  let seen = ""
  while (!seen.includes('"text-delta"')) { const n = await reader.read(); if (n.done) break; seen += decoder.decode(n.value) }
  disconnect.abort(); await reader.cancel().catch(() => {}); gate2.resolve()
  await new Promise(resolve => setTimeout(resolve, 50))
  assert.equal(sent[1].signal?.aborted, true)
}))

test("WI-10: the template library fills in selection.rewrite-text on startup; catalog counts", () => run(async () => {
  const seed = PROMPT_TEMPLATES.find(t => t.key === "selection.rewrite-text")
  assert.ok(seed, "seed template exists")
  const variables = ["action", "after", "before", "characters", "continuation", "foreshadows", "instruction", "kindGuide", "kindLabel", "novelTitle", "requirement", "selection", "settings", "shapeGuide", "style", "theme"]
  assert.deepEqual([...seed!.variables].sort(), variables)
  // A library initialized before this template existed gets it on the next startup.
  await prisma.promptTemplate.deleteMany({ where: { key: "selection.rewrite-text" } })
  await prisma.systemConfig.deleteMany({ where: { key: "desktop.template-library.v1" } })
  await new LocalTemplateLibrary({ prompts: PROMPT_TEMPLATES.filter(t => t.key !== "selection.rewrite-text") }).initialize()
  assert.equal(await prisma.promptTemplate.findUnique({ where: { key: "selection.rewrite-text" } }), null)
  const library = new LocalTemplateLibrary(); await library.initialize()
  const row = await prisma.promptTemplate.findUniqueOrThrow({ where: { key: "selection.rewrite-text" } })
  assert.equal(row.enabled, true); assert.deepEqual([...(row.variables as string[])].sort(), variables)
  assert.equal((await library.list()).prompts.find(p => p.key === "selection.rewrite-text")?.source, "builtin")
  const coverage = JSON.parse(readFileSync("docs/prompt-library-expansion/coverage.json", "utf8")) as { expected: { servicePrompts: number; combined: number } }
  assert.equal(coverage.expected.servicePrompts, 32); assert.equal(coverage.expected.combined, 503)
  assert.equal(PROMPT_TEMPLATES.length, 32); assert.equal(PROMPT_TEMPLATES.length + WIZARD_TEMPLATES.length, 503)
  // And the service still renders after the upgrade.
  await collect(await prepareTextSelectionRewrite(scope, base()))
  assert.equal(sent.length, 1)
}))

function describe(value: unknown): string {
  if (value instanceof Error) return `${value.message}\n${value.stack ?? ""}\n${describe((value as { cause?: unknown }).cause ?? "")}`
  if (typeof value === "string") return value
  try { return JSON.stringify(value) ?? String(value) } catch { return String(value) }
}

test("WI-11: logs never contain the selection, surrounding text, requirement or context", () => run(async () => {
  const lines: string[] = []; const keep = { log: console.log, error: console.error, warn: console.warn, info: console.info, debug: console.debug }
  for (const k of Object.keys(keep) as (keyof typeof keep)[]) console[k] = (...a: unknown[]) => { lines.push(a.map(describe).join(" ")) }
  try {
    const input = { ...base(), requirement: REQUIREMENT, continuation: "私密续写标记" }
    await collect(await prepareTextSelectionRewrite(scope, input))
    script = { text: [], fail: true }
    await collect(await prepareTextSelectionRewrite(scope, input))
    await assert.rejects(prepareTextSelectionRewrite(scope, { ...input, modelId: "deleted-model" }))
    await assert.rejects(prepareTextSelectionRewrite(scope, { ...input, kind: "bogus" as never }))
    const dispatcher = new LocalDispatcher(works)
    script = { text: ["好"] }
    await (await dispatcher.handle(request("/api/novels/novel-t/selection-ai", input), new AbortController().signal)).text()
    script = { text: [], fail: true }
    await (await dispatcher.handle(request("/api/novels/novel-t/selection-ai", input), new AbortController().signal)).text()
    await (await dispatcher.handle(request("/api/novels/novel-t/selection-ai", { ...input, shape: "cells" }), new AbortController().signal)).text()
  } finally { Object.assign(console, keep) }
  assert.ok(sent.length >= 2)
  for (const secret of [QUOTE, BEFORE, AFTER, REQUIREMENT, "私密续写标记", "雾起时禁止鸣笛", "钟楼里有一口从不响的钟", "冷峻简洁的白描"]) {
    assert.equal(lines.some(l => l.includes(secret)), false, secret)
  }
}))

test("WI-12: table and cells shapes add their output rules; text adds neither", () => run(async () => {
  await collect(await prepareTextSelectionRewrite(scope, { ...base(), shape: "text" }))
  await collect(await prepareTextSelectionRewrite(scope, { ...base(), shape: "table", quote: TABLE }))
  await collect(await prepareTextSelectionRewrite(scope, { ...base(), shape: "cells", quote: CELLS }))
  const [plain, table, cells] = sent.map(s => s.prompt)
  assert.equal(plain.includes(TABLE_GUIDE), false); assert.equal(plain.includes(CELLS_GUIDE), false)
  assert.ok(table.includes(TABLE_GUIDE)); assert.ok(table.includes("列数不变")); assert.equal(table.includes(CELLS_GUIDE), false); assert.ok(table.includes(TABLE))
  assert.ok(cells.includes(CELLS_GUIDE)); assert.ok(cells.includes("同样行数")); assert.ok(cells.includes("同样列数")); assert.ok(cells.includes("以 `|` 开头与结尾")); assert.equal(cells.includes(TABLE_GUIDE), false); assert.ok(cells.includes(CELLS))
}))

test("WI-12b: 续写整表 / 单元格：要求输出包含原有行与新行的完整表格 / 每格原文 + 续写，不再要求「只输出新文字」（代码审核第 7 期必须修改 4）", () => run(async () => {
  await collect(await prepareTextSelectionRewrite(scope, { ...base(), action: "continue", shape: "text" }))
  await collect(await prepareTextSelectionRewrite(scope, { ...base(), action: "continue", shape: "table", quote: TABLE }))
  await collect(await prepareTextSelectionRewrite(scope, { ...base(), action: "continue", shape: "cells", quote: CELLS }))
  const [plain, table, cells] = sent.map(s => s.prompt)
  assert.ok(plain.includes("只输出接在选区后的新文字"), "text: only the new text")
  for (const p of [table, cells]) assert.equal(p.includes("只输出接在选区后的新文字"), false)
  assert.ok(table.includes("原有的全部行") && table.includes("新增的行") && table.includes(TABLE_GUIDE), "table: the whole table with the new rows")
  assert.ok(cells.includes("原文加续写") && cells.includes(CELLS_GUIDE), "cells: each cell its text plus the continuation")
  // The base 续写 instruction fits the shape (re-review suggestion 2): no 300–600 characters for a table or cells.
  assert.ok(section(plain, "本次任务").includes("300–600"))
  assert.equal(section(table, "本次任务").includes("300–600"), false); assert.ok(section(table, "本次任务").includes("1–3 行"))
  assert.equal(section(cells, "本次任务").includes("300–600"), false); assert.ok(section(cells, "本次任务").includes("一两句"))
}))


/* docs/701 (test cases §2, WI-13–WI-16): a selected diagram (shape "diagram"). */
const FLOW = "flowchart LR\n  A[甲] --> B[乙]"
const FLOW2 = "flowchart LR\n  A[甲] --> B[乙]\n  B --> C[丙]"
const DIAGRAM_GUIDE = "选中的是一段 Mermaid 图表源码"
const DIAGRAM_OVERRIDE = "总结也要输出图表源码"
const DIAGRAM_ACTIONS = { polish: "只优化节点", expand: "补充 2–4 个节点", shrink: "精简图表", continue: "续写 1–3 个新节点", rewrite: "换一种布局方向", summary: "输出 Mermaid 源码" } as const
const ACTIONS = ["polish", "expand", "shrink", "continue", "rewrite", "summary"] as const

test("WI-13: diagram shape：六个动作各带图表输出规则与自己的说明，选中的原文是图表源码", () => run(async () => {
  for (const action of ACTIONS) {
    script = { text: [FLOW2] }
    const events = await collect(await prepareTextSelectionRewrite(scope, { ...base(), action, shape: "diagram", quote: FLOW }))
    assert.deepEqual(events.map(e => e.type), ["queued", "text-delta", "done"], action)
    assert.equal(text(events), FLOW2, action)
    assert.equal((events.at(-1) as { finishReason: string }).finishReason, "stop")
  }
  assert.equal(sent.length, 6)
  sent.forEach(({ prompt }, i) => {
    const action = ACTIONS[i]
    assert.ok(prompt.includes(DIAGRAM_GUIDE), action + " guide")
    assert.ok(prompt.includes("保留原有的开头指令与注释"), action + " keeps directives")
    assert.ok(prompt.includes(DIAGRAM_OVERRIDE), action + " override")
    assert.ok(section(prompt, "本次任务").includes(DIAGRAM_ACTIONS[action]), action + " instruction")
    assert.ok(section(prompt, "选中的原文").includes(FLOW), action + " selection")
    // The prose instruction of the text shape does not reach a diagram.
    assert.equal(section(prompt, "本次任务").includes("保留原意、情节、人称和信息量"), false, action)
  })
}))

test("WI-14: diagram + 续写：要求输出完整源码，不再要求「只输出新文字」或 300–600 字", () => run(async () => {
  await collect(await prepareTextSelectionRewrite(scope, { ...base(), action: "continue", shape: "diagram", quote: FLOW }))
  const prompt = sent[0].prompt
  assert.ok(section(prompt, "本次任务").includes("完整 Mermaid 源码"))
  assert.equal(prompt.includes("只输出接在选区后的新文字"), false)
  assert.equal(section(prompt, "本次任务").includes("300–600"), false)
}))

test("WI-15: diagram + 总结：模板规则 2 的「一段话」被图表输出规则覆盖（覆盖句排在规则之后）", () => run(async () => {
  await collect(await prepareTextSelectionRewrite(scope, { ...base(), action: "summary", shape: "diagram", quote: FLOW }))
  const prompt = sent[0].prompt
  assert.ok(prompt.includes("总结时用一段话概括"), "template rule 2 is still in the prompt")
  assert.ok(prompt.includes(DIAGRAM_OVERRIDE) && prompt.includes("本条优先于上面第 2 条"))
  assert.ok(prompt.indexOf(DIAGRAM_OVERRIDE) > prompt.indexOf("总结时用一段话概括"), "the override comes after the rule")
}))

test("WI-16: 回归：未知 shape 仍被拒；text / table / cells 的提示词不含图表规则", () => run(async () => {
  await assert.rejects(prepareTextSelectionRewrite(scope, { ...base(), shape: "chart" } as never), (e: { code?: string; status?: number }) => {
    assert.equal(e.code, "INVALID_SHAPE"); assert.equal(e.status, 400); return true
  })
  await collect(await prepareTextSelectionRewrite(scope, { ...base(), shape: "text" }))
  await collect(await prepareTextSelectionRewrite(scope, { ...base(), shape: "table", quote: TABLE }))
  await collect(await prepareTextSelectionRewrite(scope, { ...base(), shape: "cells", quote: CELLS }))
  assert.equal(sent.length, 3)
  for (const { prompt } of sent) { assert.equal(prompt.includes(DIAGRAM_GUIDE), false); assert.equal(prompt.includes(DIAGRAM_OVERRIDE), false) }
  assert.ok(sent[0].prompt.includes("保留原意、情节、人称和信息量"), "text keeps its own instruction")
}))

/* docs/702 (test cases §2, WI-17–WI-25): the diagram's own functions. */
const DIAGRAM_ONLY = ["ask", "fix", "retype", "totext", "describe"] as const
const ALL_ACTIONS = [...ACTIONS, ...DIAGRAM_ONLY] as const
const NAMES = { ask: "按要求修改", fix: "修复语法", retype: "换图表类型", totext: "换成文字", describe: "添加文字描述" } as const
const NEW_INSTRUCTIONS = { ask: "按作者在【作者的修改要求】里写下的要求修改整张图", fix: "这段 Mermaid 源码无法解析", retype: "重新组织", totext: "写成文字描述", describe: "写一段说明文字" } as const
const diagramInput = (action: string, extra: Record<string, unknown> = {}) => ({ ...base(), action, shape: "diagram", quote: FLOW, requirement: action === "ask" ? "把乙改成丙" : undefined, ...(action === "retype" ? { diagramType: "sequence" } : {}), ...extra } as never)
const rejects = async (input: unknown, code: string) => {
  await assert.rejects(prepareTextSelectionRewrite(scope, input as never), (e: { code?: string; status?: number }) => { assert.equal(e.code, code); assert.equal(e.status, 400); return true })
}

test("WI-17: diagram shape 的新功能：功能名、指令、选中的原文", () => run(async () => {
  for (const action of DIAGRAM_ONLY) {
    script = { text: ["结果"] }
    const events = await collect(await prepareTextSelectionRewrite(scope, diagramInput(action)))
    assert.deepEqual(events.map(e => e.type), ["queued", "text-delta", "done"], action)
  }
  assert.equal(sent.length, DIAGRAM_ONLY.length)
  sent.forEach(({ prompt }, i) => {
    const action = DIAGRAM_ONLY[i]
    assert.ok(prompt.includes(`执行「${NAMES[action]}」`), action + " name")
    // 按要求修改's instruction names the template's own 【作者的修改要求】 section, so it is looked up in the whole prompt.
    assert.ok((action === "ask" ? prompt : section(prompt, "本次任务")).includes(NEW_INSTRUCTIONS[action]), action + " instruction")
    assert.ok(section(prompt, "选中的原文").includes(FLOW), action + " selection")
    assert.equal(prompt.includes("保留原意、情节、人称和信息量"), false, action)
  })
}))

test("WI-18: 换图表类型：指令与输出规则带所选类型名", () => run(async () => {
  for (const [type, name, other] of [["sequence", "时序图", "饼图"], ["pie", "饼图", "时序图"]] as const) {
    await collect(await prepareTextSelectionRewrite(scope, diagramInput("retype", { diagramType: type })))
    const prompt = sent.at(-1)!.prompt
    assert.ok(section(prompt, "本次任务").includes(name), type)
    assert.equal(prompt.includes(other), false, type)
    assert.ok(prompt.includes(`开头指令必须是${name}`), type)
    assert.ok(prompt.includes("只输出修改后的完整 Mermaid 源码"), type)
  }
}))

test("WI-19: 换成文字 / 添加文字描述：只输出文字，覆盖模板规则", () => run(async () => {
  for (const action of ["totext", "describe"] as const) {
    await collect(await prepareTextSelectionRewrite(scope, diagramInput(action)))
    const prompt = sent.at(-1)!.prompt
    assert.ok(prompt.includes("只输出文字本身") && prompt.includes("不要输出图表源码、代码围栏"), action)
    assert.equal(prompt.includes("只输出修改后的完整 Mermaid 源码"), false, action)
    const override = action === "totext" ? "本条优先于上面第 2 条与第 5 条" : "本条优先于上面第 1 条、第 2 条与第 5 条"
    assert.ok(prompt.includes(override), action)
    assert.ok(prompt.indexOf(override) > prompt.indexOf("总结时用一段话概括"), action + " override comes after the rules")
    assert.ok(prompt.indexOf(override) > prompt.indexOf("只输出用来替换选中原文的文字本身"), action + " override comes after rule 1")
  }
}))

test("WI-20: 按要求修改：没有写下要求时 400", () => run(async () => {
  for (const requirement of [undefined, "", "   "]) await rejects(diagramInput("ask", { requirement }), "REQUIREMENT_REQUIRED")
  await collect(await prepareTextSelectionRewrite(scope, diagramInput("ask")))
  assert.equal(sent.length, 1)
  assert.ok(sent[0].prompt.includes("【作者的修改要求】\n把乙改成丙"))
}))

test("WI-21: 换图表类型：缺少或未知的 diagramType 时 400", () => run(async () => {
  const { diagramType: _omitted, ...without } = diagramInput("retype") as Record<string, unknown>
  await rejects(without, "INVALID_SHAPE")
  await rejects(diagramInput("retype", { diagramType: "chart" }), "INVALID_SHAPE")
  assert.equal(sent.length, 0)
}))

test("WI-22: 图表专用键只对 diagram 生效；diagram 接受全部 11 个键；未知 shape 仍被拒", () => run(async () => {
  for (const [shape, action, quote] of [["text", "totext", QUOTE], ["table", "ask", TABLE], ["cells", "fix", CELLS]] as const) await rejects({ ...base(), action, shape, quote }, "INVALID_ACTION")
  for (const action of ALL_ACTIONS) {
    script = { text: ["结果"] }
    const events = await collect(await prepareTextSelectionRewrite(scope, diagramInput(action)))
    assert.equal(events.at(-1)?.type, "done", action)
  }
  assert.equal(sent.length, ALL_ACTIONS.length)
  await rejects({ ...base(), shape: "chart" }, "INVALID_SHAPE")
}))

test("WI-23: 路由层：text shape + 图表专用键 → 400，响应不含原文", () => run(async () => {
  const response = await new LocalDispatcher(works).handle(request("/api/novels/novel-t/selection-ai", { ...base(), action: "totext", shape: "text" }), new AbortController().signal)
  assert.equal(response.status, 400)
  const body = await response.text()
  assert.equal(body.includes(QUOTE), false)
  assert.equal(body.includes(BEFORE), false)
  assert.equal(sent.length, 0)
}))

test("WI-24: 用量记录：图表专用键记 selection.diagram-<key>，复用键不变", () => run(async () => {
  const recorded = async (action: string) => { for (let i = 0; i < 100; i++) { const row = await prisma.usageRecord.findFirst({ where: { action } }); if (row) return true; await new Promise(r => setTimeout(r, 50)) } return false }
  script = { text: ["结果"] }
  await collect(await prepareTextSelectionRewrite(scope, diagramInput("totext")))
  await collect(await prepareTextSelectionRewrite(scope, diagramInput("expand")))
  assert.equal(await recorded("selection.diagram-totext"), true)
  assert.equal(await recorded("selection.expand"), true)
  assert.equal(await prisma.usageRecord.findFirst({ where: { action: "selection.totext" } }), null)
}))
