import assert from "node:assert/strict"
import test from "node:test"
import { POST } from "../../desktop/handlers/novels/[id]/ai-flavor/route"
import { LOCAL_AUTHOR_ID, runInDatabaseContext, type DatabaseContext } from "../../desktop/service/context"
import { configureModelTransport, listLocalModels } from "../../desktop/service/models"
import { routes } from "../../desktop/service/routes.generated"
import { runInsideLongTask } from "../../src/lib/long-task"
import { ModelResponseTimeoutError } from "../../src/lib/ai/timeouts"
import { contentHash } from "../../src/lib/services/content-commit"

const field = { field: "content", label: "正文", text: "☔雨。雨。风停了。" }
const read = { task: "read", kind: "chapter", modelId: "author-model", effort: null, fields: [field] }
const issue = { field: field.field, quote: "风停了。", title: "反复点明", reason: "前文已写", hint: "减少重复" }
const item = { id: "a", quote: issue.quote, before: "雨。", after: "天晴了。", reason: issue.reason, hint: issue.hint }
const rewrite = { task: "rewrite", kind: "scene", modelId: read.modelId, effort: null, items: [item] }

test("F03 模型目录只需公开配置版本，模型调用和端点均不进入选择器", async () => {
  configureModelTransport(async <T>(method: string) => {
    assert.equal(method, "model.catalog")
    return { settings: { agent: {} }, models: [{ id: read.modelId, authRevision: 4, kind: "TEXT", enabled: true, thinkingLevels: [], endpoint: "https://fixture.invalid/v1" }] } as T
  })
  const { models } = await runInDatabaseContext({ workspaceId: "work", database: {} as DatabaseContext["database"] }, () => listLocalModels(LOCAL_AUTHOR_ID, "TEXT"))
  assert.equal(models[0].authRevision, 4)
  assert.ok(!("endpoint" in models[0]))
})

// Real handler, author context, provider adapter, SDK SSE parser and pre/post-validation.
// Only the database and the worker's final main-process transport are fixtures.
function fixture(options: {
  owner?: string; failure?: Error; finish?: string; revision?: number; output?: unknown
  history?: () => Promise<unknown>
  onStart?: () => Promise<void>; onCancel?: () => void
} = {}) {
  const resolutions: unknown[] = [], starts: string[] = [], writes: unknown[] = []
  const tx = { aIModel: { upsert: async () => {} }, user: { update: async () => {} }, usageRecord: { create: async (v: unknown) => writes.push(v) } }
  const database = {
    $queryRaw: options.history,
    novel: { findUnique: async () => ({ id: "novel-secret", userId: options.owner ?? LOCAL_AUTHOR_ID, title: "勿发送的作品名" }) },
    user: { findUniqueOrThrow: async () => ({ tokenUsed: 0 }) },
    $transaction: (work: (db: typeof tx) => unknown) => work(tx),
  } as unknown as DatabaseContext["database"]
  const output = typeof options.output === "string" ? options.output : JSON.stringify(options.output ?? { issues: [] })
  let sent = false
  configureModelTransport(async <T>(method: string, value?: unknown): Promise<T> => {
    if (method === "model.resolve") {
      resolutions.push(value)
      return {
        id: read.modelId, modelId: "fixture-llm", endpoint: "https://fixture.invalid/v1", enabled: true,
        kind: "TEXT", name: "fixture", provider: "qwen", protocol: "openai", authRevision: options.revision ?? 8,
        contextWindow: 64000, thinkingLevels: [], defaultThinking: "default",
      } as T
    }
    if (method === "model.start") {
      starts.push((value as { body: string }).body)
      await options.onStart?.()
      if (options.failure) throw options.failure
      return { status: 200, headers: { "content-type": "text/event-stream" } } as T
    }
    if (method === "model.read") {
      if (sent) return { done: true } as T
      sent = true
      const chunk = {
        id: "event", object: "chat.completion.chunk", created: 1, model: "fixture-llm",
        choices: [{ index: 0, delta: { role: "assistant", content: output }, finish_reason: options.finish ?? "stop" }],
        usage: { prompt_tokens: 49, completion_tokens: 12, total_tokens: 61 },
      }
      return { done: false, bytes: new TextEncoder().encode("data: " + JSON.stringify(chunk) + "\n\ndata: [DONE]\n\n") } as T
    }
    if (method === "model.cancel") options.onCancel?.()
    if (method === "model.assert" || method === "model.cancel") return undefined as T
    throw new Error("unexpected transport method " + method)
  })
  const send = (body: unknown = read, signal?: AbortSignal) => runInDatabaseContext({ workspaceId: "work", database }, () => runInsideLongTask(() =>
    POST(new Request("https://desktop.invalid/api/novels/novel-secret/ai-flavor", { method: "POST", body: JSON.stringify(body), signal }), { params: Promise.resolve({ id: "novel-secret" }) })))
  return { send, starts, resolutions, writes }
}

test("F03 作品内独立 POST，按明示模型授权、统计用量、只传选区，零命中可用", async () => {
  const route = routes.find(row => row.path === "/api/novels/[id]/ai-flavor")
  assert.equal(route?.scope, "novel")
  assert.deepEqual(route?.methods, ["POST"])
  const f = fixture()
  const response = await f.send()
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { issues: [], authRevision: 8 })
  assert.deepEqual(f.resolutions, [{ id: read.modelId, role: "text", intent: "selection" }])
  assert.equal(f.starts.length, 1)
  assert.match(f.starts[0], /风停了/)
  assert.doesNotMatch(f.starts[0], /novel-secret|勿发送的作品名|author-model/)
  assert.equal(f.writes.length, 1)
  assert.doesNotMatch(JSON.stringify(f.writes), /风停了|勿发送的作品名/)
})

test("F03 拒绝越权、未选模型、错误强度、超额批次、伏笔备注、未授权配置变化、已取消", async () => {
  const f = fixture({ owner: "other" })
  assert.equal((await f.send()).status, 403)
  assert.equal(f.resolutions.length, 0)
  const own = fixture()
  for (const changes of [
    { modelId: "" }, { kind: "other" }, { fields: [field, field] }, { fields: [{ ...field, text: "雨".repeat(8001) }] },
    { kind: "foreshadow", fields: [{ ...field, field: "notes" }] }, { apiKey: "forged" },
  ]) assert.equal((await own.send({ ...read, ...changes })).status, 400)
  assert.equal(own.resolutions.length, 0)
  assert.equal((await own.send({ ...read, effort: "high" })).status, 428)
  assert.equal((await own.send({ ...read, authRevision: 7 })).status, 428)
  assert.equal((await own.send(read, AbortSignal.abort())).ok, false)
  assert.equal(own.starts.length, 0)
})

test("F03 缺字段、引文错误、重复歧义、越界、低质量 JSON、截断均不作零命中，不自动重发", async () => {
  for (const output of [
    "无问题", "说明{\"issues\":[]}", {}, { issues: [{ ...issue, field: "other" }] }, { issues: [{ ...issue, quote: "错字" }] },
    { issues: [{ ...issue, quote: "雨。" }] }, { issues: [{ ...issue, index: 101 }] }, { issues: [{ ...issue, start: 20 }] },
  ]) {
    const f = fixture({ output })
    assert.equal((await f.send()).status, 502)
    assert.equal(f.starts.length, 1)
  }
  const incomplete = fixture({ finish: "length" })
  assert.equal((await incomplete.send()).status, 502)
  const good = { ...issue, quote: "雨。", start: 3, index: 0 }
  const response = await fixture({ output: { issues: [good] } }).send()
  assert.deepEqual(await response.json(), { issues: [good], authRevision: 8 })
})

test("F03/F07 进行中停止会取消已发出请求，迟到的改稿不能写入报告", { timeout: 3000 }, async () => {
  const controller = new AbortController()
  const started = Promise.withResolvers<void>(), release = Promise.withResolvers<void>(), cancel = Promise.withResolvers<void>()
  const f = fixture({
    onStart: () => { started.resolve(); return release.promise },
    onCancel: () => cancel.resolve(),
    output: { items: [{ id: item.id, text: "原文。" }] },
  })
  try {
    const operation = f.send({ ...rewrite, items: [{ ...item, current: "草稿。" }] }, controller.signal)
    await started.promise
    controller.abort()
    await cancel.promise
    const response = await operation
    assert.equal(response.status, 499)
    assert.equal(f.starts.length, 1)
    assert.equal(f.writes.length, 0)
  } finally { release.resolve() }
})

test("F06/F07 改稿拒绝 ID 缺失、重复和越界，优化仅当前版本，原始响应/供应商异常不泄露", async () => {
  const draft = { id: "a", text: "" }
  for (const items of [[], [draft, draft], [{ id: "a" }], [{ ...draft, id: "b" }], [{ ...draft, text: " " }]]) {
    assert.equal((await fixture({ output: { items } }).send(rewrite)).status, 502)
  }
  const f = fixture({ output: { items: [draft] } })
  const response = await f.send({ ...rewrite, items: [{ ...item, current: "起风了。", instruction: "保持停顿" }] })
  assert.deepEqual(await response.json(), { items: [draft], authRevision: 8 })
  assert.match(f.starts[0], /起风了。/)
  assert.match(f.starts[0], /保持停顿/)
  assert.match(JSON.stringify(f.writes), /refine/)
  const bad = fixture({ failure: new Error("fixture-secret-勿显示") })
  const error = await bad.send()
  assert.equal(error.ok, false)
  assert.doesNotMatch(await error.text(), /fixture-secret|勿显示|雨。/)
  assert.equal(bad.starts.length, 1)
  const timeout = fixture({ failure: new ModelResponseTimeoutError(5000) })
  assert.equal((await timeout.send()).status, 504)
  assert.equal(timeout.starts.length, 1)
})

const passage = "天快亮了，车站还没开门。小贩在铺报纸，把刚到的两份压在底下。"
const section = passage.repeat(6) + "白汽升起来，沿玻璃往下挂。"
const longRead = { ...read, fields: [{ ...field, text: section + "\r\n\r\n" + section }] }
const evidence = { id: 2, evidence: ["车站还没开门", "白汽升起来"], title: "重复收束", reason: "接连以静物结束动作", hint: "把重点放回人物" }

test("D1/D2 逐组精读原样定位，按组号区分重复段，完整回执只调用一次", async () => {
  const f = fixture({ output: { reviews: [evidence, { id: 1 }] } })
  const response = await f.send(longRead)
  assert.equal(response.status, 200)
  assert.equal(f.starts.length, 1)
  assert.match(f.starts[0], /evidence/)
  const { issues } = await response.json()
  assert.equal(issues.length, 1)
  assert.equal(issues[0].start, section.length + 4)
  assert.equal(issues[0].quote, section)
  assert.equal(issues[0].index, undefined)
  assert.match(issues[0].reason, /车站还没开门/)
  assert.match(issues[0].reason, /白汽升起来/)
  const local = fixture({output:{ reviews:[{id:1},{...evidence,evidence:["白汽升起来"]}] }})
  const result = await (await local.send(longRead)).json()
  assert.equal(result.issues[0].quote, "白汽升起来")
  assert.equal(result.issues[0].start, longRead.fields[0].text.lastIndexOf("白汽升起来"))
})

test("D2 漏组、重复、越界、片段混入、歧义、同文、反序或重叠证据使整批失败", async () => {
  const pair = (a: string, b?: string) => [{id:1},{...evidence,evidence:b ? [a,b] : [a]}]
  for (const reviews of [
    [], [evidence], [{id:1},{id:1}], [{id:1},{id:3}], [{id:1},evidence,{id:3}],
    [{id:1},{id:2,title:"缺证据"}], [{id:1},{...evidence,index:90}],
    pair(section), pair("沿玻璃", "往下挂"), pair("从上下文来"), pair("小贩在铺报纸"), pair("车站还没开门","车站还没开门"),
    pair("白汽升起来","小贩在铺报纸"),pair("白汽升起来","起来，沿玻璃"),
  ]) {
    const f = fixture({output:{reviews}})
    const response = await f.send({ ...longRead, fields:[{...longRead.fields[0],before:"从上下文来"}] })
    assert.equal(response.status, 502)
    assert.equal(f.starts.length, 1)
  }
  assert.equal((await fixture({output:{issues:[]}}).send(longRead)).status, 502)
})

test("D3 分组仅用于至少 180 个非空白字符的正文，资料和短选段仍可精确摘句", async () => {
  const input = (n:number) => ({ ...read, fields:[{...field,text:"  🌿".repeat(n)}] })
  assert.equal((await fixture().send(input(179))).status, 200)
  assert.equal((await fixture().send({...longRead,kind:"world"})).status, 200)
  const f = fixture({output:{reviews:[{id:1}]}})
  assert.equal((await f.send(input(180))).status, 200)
})

test("E1 章节成组改稿回填原换行与引语，不接受旧格式绕过保护", async () => {
  const speech = "“你先回。”"
  const chapter = { ...rewrite, kind:"chapter", items:[{ ...item, quote:section+"\r\n  "+speech }] }
  const output = (reply:string) => ({items:[{id:item.id, lines:[{n:1,text:section},{n:2,text:reply}]}]})
  const f = fixture({output: output(speech)})
  const result = await f.send(chapter)
  assert.equal(result.status,200)
  assert.equal(f.starts.length,1)
  assert.equal((await result.json()).items[0].text,chapter.items[0].quote)
  for (const bad of [output("“等我。”"),{items:[{id:item.id, text:section}]}]) {
    const rejected = fixture({output: bad})
    assert.equal((await rejected.send(chapter)).status,502)
    assert.equal(rejected.starts.length,1)
  }
})

test("E3 返回冲突行数，只用通过保护的行预览，模型不得自报保留", async () => {
  const chapter = { ...rewrite, kind:"chapter", items:[{ ...item, quote:section+"\n他有7元。" }] }
  const lines = [{ n:1, text:section+"起风了。" }, { n:2,text:"他有8元。" }]
  const f = fixture({output:{items:[{id:item.id,lines}]}})
  const result = await f.send(chapter)
  assert.deepEqual(await result.json(),{items:[{id:item.id,text:section+"起风了。\n他有7元。",retainedLines:1}],authRevision:8})
  assert.equal(f.starts.length,1)
  const bad = fixture({output:{items:[{id:item.id,lines,retainedLines:1}]}})
  assert.equal((await bad.send(chapter)).status,502)
})

// Twenty-two 240-character paragraphs and a 140-character tail. The final
// clause occurs throughout the chapter, so a text search alone cannot locate it.
const beat = "小巷灯亮了。夜渐深。"
const chapterText = (beat.repeat(24) + "\r\n\r\n").repeat(22) + beat.repeat(14)
const fullChapter = { ...read, fields: [{ ...field, text: chapterText }] }
const complete = Array.from({ length: 23 }, (_, n) => ({ id: n + 1, keep:"人物在核对两盏不同的灯" }))
const lastClause = 2328 // group 23, 14 pairs
const observation = { title: "模板化收束", reason: "各段以同一句收束", hint: "保留首次交代" }

test("K3 5420 字整章精读接受乱序完整回执，末组单编号定位到重复句最后一次", async () => {
  assert.equal(chapterText.replace(/\s/gu, "").length, 5420)
  const empty = fixture({ output: { reviews: [...complete].reverse() } })
  const response = await empty.send(fullChapter)
  assert.equal(empty.starts.length, 1)
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { issues: [], reading:{groups:23,uncertain:0}, authRevision: 8 })
  assert.match(empty.starts[0], /targets/)
  assert.doesNotMatch(empty.starts[0], /refRange/)

  const last = { id: 23, targets:[lastClause], ...observation }
  const hit = fixture({ output: { reviews: [last, ...complete.slice(0, -1)] } })
  const marked = await hit.send(fullChapter)
  assert.equal(hit.starts.length, 1)
  assert.equal(marked.status, 200)
  const quote = "夜渐深。"
  assert.deepEqual(await marked.json(), {
    issues: [{ ...observation, field: field.field, quote, start: chapterText.length - quote.length }],
    reading:{groups:23,uncertain:0},
    authRevision: 8,
  })
})

const firstHit = { id: 1, targets: [101, 102], ...observation }
const withLast = (last: object) => ({ reviews: [firstHit, ...complete.slice(1, -1), last] })
const invalidReviews: [string, unknown, RegExp][] = [
  ["非法 JSON", '{"reviews":[{"id":1,"title":"勿回显"', /格式/],
  ["非约定字段", withLast({ id: 23, unexpected: "勿回显" }), /格式/],
  ["漏组", { reviews: [firstHit, ...complete.slice(1, -1)] }, /分组/],
  ["空回执", withLast({ id: 23 }), /格式/],
  ["空白理由", withLast({ id: 23, keep:" " }), /格式/],
  ["重复组", withLast(complete[21]), /分组/],
  ["越界组", withLast({ id: 24, keep:"有意反复" }), /分组/],
  ["反序编号", withLast({ id: 23, targets: [lastClause, lastClause - 1], ...observation }), /第 23 组.*定位/],
  ["跨组单编号", withLast({ id: 23, targets:[101], ...observation }), /第 23 组.*定位/],
  ["第十九组的第二处证据越界", { reviews: complete.map(r => r.id === 19
    ? { id:19, targets: [1901, 2001], ...observation } : r) }, /第 19 组.*定位/],
  ["虚构引文", withLast({ id: 23, evidence: ["勿回显"], ...observation }), /格式/],
]
for (const [name, output, expected] of invalidReviews) {
  test("K3 整章精读失败只返回可信提示，不泄露或重发：" + name, async () => {
    const f = fixture({ output })
    const response = await f.send(fullChapter)
    assert.equal(f.starts.length, 1)
    assert.equal(response.status, 502)
    const result = await response.json()
    assert.equal(result.code, "FLAVOR_OUTPUT_INVALID")
    assert.equal("issues" in result, false)
    assert.doesNotMatch(JSON.stringify(result), /勿回显|小巷灯亮了|夜渐深|模板化收束/)
    assert.match(result.error, expected)
  })
}

test("K3 遭截断时即使 23 组语法完整也不生成报告或重发", async () => {
  const f = fixture({ output: { reviews: [firstHit, ...complete.slice(1)] }, finish: "length" })
  const response = await f.send(fullChapter)
  assert.equal(f.starts.length, 1)
  assert.equal(response.status, 502)
  const result = await response.json()
  assert.equal(result.code, "FLAVOR_OUTPUT_INCOMPLETE")
  assert.equal("issues" in result, false)
  assert.doesNotMatch(JSON.stringify(result), /小巷灯亮了|夜渐深|模板化收束/)
})

test("T5 本地采用记录在模型结束后核实，不外发、不改变命中、查询失败不重发", async () => {
  const chapterId = "private-chapter-742"
  const output = {reviews:complete}
  const chapterSource = {adoptions:5,exact:false}
  let queries = 0
  const f = fixture({output,history:async()=>{queries++;return [chapterSource]}})
  assert.deepEqual(await (await f.send({...fullChapter,chapterId})).json(),{
    issues:[],authRevision:8,reading:{groups:23,uncertain:0},chapterSource,
  })
  assert.equal(queries,1)
  assert.equal(f.starts.length,1)
  assert.doesNotMatch(f.starts[0],/private-chapter-742|chapterSource|adoptions|写手候选稿/)
  const noHistory = fixture({output,history:async()=>{throw Error("private-history")}})
  assert.deepEqual(await (await noHistory.send({...fullChapter,chapterId})).json(),{
    issues:[],authRevision:8,reading:{groups:23,uncertain:0},
  })
  assert.equal(noHistory.starts.length,1)
  const forged = fixture({output:{...output,chapterSource},history:async()=>{queries++;return [chapterSource]}})
  assert.equal((await forged.send({...fullChapter,chapterId})).status,502)
  assert.equal(queries,1)
})

test("T6 整章比对只向界面返回汇总，不把历史正文或标识交给精读模型", async () => {
  const text = chapterText.slice(0,45) + "此处是仅属于历史的底稿内容"
  const hash = contentHash(text)
  const output = {reviews:complete}
  const f = fixture({output,history:async()=>[{adoptions:1,exact:false,drafts:[{text,hash}]}]})
  const response = await f.send({...fullChapter,chapterId:"private-id",compareDrafts:true})
  const result = await response.json()
  assert.equal(response.status,200)
  assert.equal(f.starts.length,1)
  assert.ok(result.chapterSource.matchedChars>=20)
  assert.deepEqual(Object.keys(result.chapterSource).sort(),["adoptions","exact","matchedChars"])
  assert.doesNotMatch(f.starts[0],/private-id|compareDrafts|matchedChars|仅属于历史/)
  assert.doesNotMatch(JSON.stringify(result),/仅属于历史|drafts|hash/)
  assert.ok(!f.starts[0].includes(hash))
})
