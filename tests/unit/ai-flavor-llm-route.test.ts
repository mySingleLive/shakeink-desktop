import assert from "node:assert/strict"
import test from "node:test"
import { POST } from "../../desktop/handlers/novels/[id]/ai-flavor/route"
import { LOCAL_AUTHOR_ID, runInDatabaseContext, type DatabaseContext } from "../../desktop/service/context"
import { configureModelTransport, listLocalModels } from "../../desktop/service/models"
import { routes } from "../../desktop/service/routes.generated"
import { runInsideLongTask } from "../../src/lib/long-task"
import { ModelResponseTimeoutError } from "../../src/lib/ai/timeouts"
import { contentHash } from "../../src/lib/services/content-commit"
import { rewriteFlavor, rewriteFlavorRequests } from "../../src/lib/ai-flavor/llm"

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

test("G3 短稿只给出本项保护词，章节另附逐字引语，不接受模型自报拦截", async () => {
  const quote = "他没有5元。她说：“等等！”"
  const target = {...item, quote, before:"他有3元。", after:"“好的。”", current:"他没有5元。她喊：“等等！”"}
  for (const kind of ["chapter","character"]) {
    const f = fixture({output:{items:[{id:item.id,text:quote}]}})
    const input = {...rewrite,kind,items:[target]}
    assert.equal((await f.send(input)).status,200)
    const prompt = JSON.parse(f.starts[0]).messages.at(-1).content
    const [sent] = JSON.parse(prompt.split("\n").at(-1))
    assert.deepEqual(sent.keep,["没有","5"])
    assert.deepEqual(sent.quotes,kind==="chapter" ? ["“等等！”"] : undefined)
    assert.match(prompt,/keep.*不能新增/)
    assert.equal(f.starts.length,1)
    for (const forged of [{unchanged:true,blocked:"quote"},{text:quote,blocked:"tokens"}]) {
      const bad = fixture({output:{items:[{id:item.id,...forged}]}})
      assert.equal((await bad.send(input)).status,502)
    }
  }
})

test("G3 三批长文中间整批保护受阻，原样交付前后安全稿，不额外请求", async t => {
  const text = "白雾落在窗上。".repeat(620)
  const items = ["a","b","c"].map(id=>({...item,id,quote:text+"他有7元。"}))
  const input = {...rewrite,kind:"chapter",novelId:"work",items}
  assert.equal(rewriteFlavorRequests(items),3)
  const issued: string[] = []
  t.mock.method(globalThis,"fetch",async (url:string,init:RequestInit)=>{
    assert.equal(url,"/api/novels/work/ai-flavor")
    const body = JSON.parse(String(init.body))
    const [{id,quote}] = body.items
    const reply = id==="b" ? quote.replace("7","8") : quote.replace("白雾","薄雾")
    const f = fixture({output:{items:[{id,lines:[{n:1,text:reply}]}]}})
    const response = await f.send(body)
    assert.equal(f.starts.length,1)
    issued.push(id)
    return response
  })
  const drafts = await rewriteFlavor(input,new AbortController().signal)
  assert.deepEqual(issued,["a","b","c"])
  assert.deepEqual(drafts,items.map(({id,quote})=>id==="b"
    ? {id,unchanged:true,blocked:"tokens"}
    : {id,text:quote.replace("白雾","薄雾")}))
})

test("G4 短稿和资料中出现非法控制字符，归一化前拒绝整批，不回显、不自动重发", async () => {
  const items = [item,{...item,id:"b"}]
  for (const kind of ["chapter","scene"]) {
    for (const text of ["\u0000",item.quote+"\u0000","风\u000B停了。","风歇了。\u001F"]) {
      const f = fixture({output:{items:[{id:"b",text:"邻项安全稿。"},{id:item.id,text}]}})
      const response = await f.send({...rewrite,kind,items})
      assert.equal(response.status,502)
      assert.doesNotMatch(await response.text(),/邻项安全稿|风停了|风歇了|unchanged/)
      assert.equal(f.starts.length,1)
    }
  }
})

test("F06/F07 正文短句与资料逐项实改，未改动按 id 返回，不丢失同批有效稿也不重发", async () => {
  const other = {...item, id:"b"}
  const changed = { id:"b", text:"风歇了。" }
  for (const kind of ["chapter","scene"]) {
    for (const text of [item.quote, " 风\u200B停了！", "建议保留原文。"]) {
      const f = fixture({output:{items:[changed,{id:item.id,text}]}})
      const result = await f.send({...rewrite,kind,items:[item,other]})
      assert.deepEqual(await result.json(),{items:[{id:item.id,unchanged:true},changed],authRevision:8})
      assert.equal(f.starts.length,1)
      assert.match(f.starts[0],/每个 id.*实质改写/)
      assert.doesNotMatch(f.starts[0],/需要保留时原样返回/)
    }
  }
  for (const text of ["风歇了！",item.quote]) {
    const f = fixture({output:{items:[{id:item.id,text}]}})
    const result = await f.send({...rewrite,items:[{...item,current:changed.text}]})
    assert.deepEqual(await result.json(),{items:[{id:item.id,unchanged:true}],authRevision:8})
    assert.equal(f.starts.length,1)
  }
  for (const extra of [{unchanged:true},{text:changed.text,unchanged:true}]) {
    const f = fixture({output:{items:[{id:item.id,...extra}]}})
    assert.equal((await f.send(rewrite)).status,502)
  }
})

test("F06/F07 长段保护恢复后只交付实改稿，继续优化不能复用当前稿", async () => {
  const quote = section+"\n他有7元。"
  const chapter = {...rewrite,kind:"chapter",items:[{...item,quote},{...item,id:"b"}]}
  const changed = {id:"b",lines:[{n:3,text:"风歇了。"}]}
  const group = {id:item.id,lines:[{n:1,text:section},{n:2,text:"他有8元。"}]}
  const f = fixture({output:{items:[changed,group]}})
  const response = await f.send(chapter)
  assert.deepEqual(await response.json(),{items:[{id:item.id,unchanged:true,blocked:"tokens"},{id:"b",text:"风歇了。"}],authRevision:8})
  assert.equal(f.starts.length,1)
  const refined = section.replace("天快亮了","天将亮")
  const repeat = fixture({output:{items:[{id:item.id,lines:[{n:1,text:refined}]}]}})
  const result = await repeat.send({...chapter,items:[{...item,quote:section,current:refined}]})
  assert.deepEqual(await result.json(),{items:[{id:item.id,unchanged:true}],authRevision:8})
  assert.equal(repeat.starts.length,1)
  const forged = fixture({output:{items:[changed,{...group,unchanged:true}]}})
  assert.equal((await forged.send(chapter)).status,502)
  const note = fixture({output:{items:[{id:item.id,lines:[{n:1,text:section},{n:2,text:"建议保留原文。"}]}]}})
  const noteResult = await note.send({...chapter,items:[{...item,quote:section+"\n风停了。"}]})
  assert.deepEqual(await noteResult.json(),{items:[{id:item.id,unchanged:true}],authRevision:8})
})

// Keep the legacy clause validator covered with a low-diversity two-group sample.
const clauseSection = "天快亮了，车站还没开门。小贩在铺报纸。".repeat(9) + "白汽升起来，沿玻璃往下挂。"
const longRead = { ...read, fields: [{ ...field, text: clauseSection + "\r\n\r\n" + clauseSection }] }
const evidence = { id: 2, evidence: ["车站还没开门", "白汽升起来"], title: "重复收束", reason: "接连以静物结束动作", hint: "把重点放回人物" }

test("D1/D2 逐组精读原样定位，按组号区分重复段，完整回执只调用一次", async () => {
  const f = fixture({ output: { reviews: [evidence, { id: 1 }] } })
  const response = await f.send(longRead)
  assert.equal(response.status, 200)
  assert.equal(f.starts.length, 1)
  assert.match(f.starts[0], /evidence/)
  const { issues } = await response.json()
  assert.equal(issues.length, 1)
  assert.equal(issues[0].start, clauseSection.length + 4)
  assert.equal(issues[0].quote, clauseSection)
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
    pair(clauseSection), pair("沿玻璃", "往下挂"), pair("从上下文来"), pair("小贩在铺报纸"), pair("车站还没开门","车站还没开门"),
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
  assert.deepEqual((await result.json()).items,[{id:item.id,unchanged:true}])
  const blocked = fixture({output:output("“等我。”")})
  assert.deepEqual(await (await blocked.send(chapter)).json(),{items:[{id:item.id,unchanged:true,blocked:"quote"}],authRevision:8})
  for (const bad of [{items:[{id:item.id, text:section}]},{items:[{...output(speech).items[0],blocked:"quote"}]}]) {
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
  const refine = fixture({output:{items:[{id:item.id,lines}]}})
  const next = await refine.send({...chapter,items:[{...chapter.items[0],current:section+"天晴了。\n他有7元。"}]})
  assert.deepEqual(await next.json(),{items:[{id:item.id,unchanged:true,blocked:"tokens"}],authRevision:8})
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
  assert.match(empty.starts[0], /signals/)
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

test("B3 逐处精读每批发一次，末组越界不发布前组结果或泄露原文", async () => {
  const row = {id:1,signals:[[101,"节拍","逐句跟随相同动作"],[103,"解释","动作之后补足含义"]]}
  for (const bad of [false,true]) {
    const last = bad ? {id:23,signals:[[2401,"节拍","勿回显"]]} : complete.at(-1)
    const f = fixture({output:{reviews:[row,...complete.slice(1,-1),last]}})
    const response = await f.send(fullChapter)
    assert.equal(f.starts.length,1)
    assert.match(f.starts[0],/signals/)
    assert.match(f.starts[0],/必要因果/)
    assert.match(f.starts[0],/focus/)
    assert.match(f.starts[0],/256/)
    assert.doesNotMatch(f.starts[0],/勿发送的作品名|novel-secret|%|朱雀/)
    const body = await response.json()
    if (bad) {
      assert.equal(response.status,502)
      assert.equal(body.issues,undefined)
      assert.doesNotMatch(JSON.stringify(body),/勿回显|小巷灯亮了|逐句跟随/)
    } else {
      assert.equal(response.status,200)
      assert.deepEqual(body.issues.map((i:{start:number})=>i.start),[0,beat.length])
    }
  }
})

test("B5 逐项精读仅输出有证据的原文，保留理由不外传，末组缺号不发布部分结果", async () => {
  const line = "外头有人敲门。\n"
  const input = {...read,fields:[{...field,text:line.repeat(100)}]}
  for (const missing of [false,true]) {
    const reviews = [34,33,33].map((size,i)=>({
      id:i+1, decisions:Array.from({length:missing && i===2 ? size-1 : size}, (_,j) =>
        [(i+1)*100+j+1,...(i===0 && j===1 ? ["节拍","每次换人说话都跟着敲门声"] : ["保留","勿回显"])])
    }))
    const f = fixture({output:{reviews}})
    const response = await f.send(input)
    assert.equal(f.starts.length,1)
    assert.match(f.starts[0],/decisions/)
    assert.match(f.starts[0],/focus/)
    assert.match(f.starts[0],/平衡/)
    assert.doesNotMatch(f.starts[0],/profileBasis|generated|attributed|保留必须指出/)
    assert.doesNotMatch(f.starts[0],/勿发送的作品名|novel-secret|%|朱雀/)
    const body = await response.json()
    assert.doesNotMatch(JSON.stringify(body),/勿回显/)
    if (missing) {
      assert.equal(response.status,502)
      assert.equal(body.issues,undefined)
    } else {
      assert.equal(response.status,200)
      assert.equal(body.issues.length,1)
      assert.equal(body.issues[0].start,line.length)
      assert.equal(body.issues[0].quote,line.trim())
      assert.equal(body.issues[0].index,undefined)
    }
  }
})

test("正文单项与长短混批采用同一结构编辑要求，不扩展资料或回执协议", async () => {
  const a = {...item,quote:"他开门。回头看了一眼。",hint:"检查每次是否按相同顺序呈现线索、反应和结论"}
  const b = {...item,id:"b",quote:section}
  const text = "他开了门才回头看。"
  const single = {id:a.id,text}
  const edits = []
  for (const [kind,items,output] of [
    ["chapter",[a],[single]],
    ["chapter",[a,b],[{id:a.id,lines:[{n:1,text}]},{id:b.id,lines:[{n:2,text:section}]}]],
    ["scene",[a],[single]],
  ] as const) {
    const f = fixture({output:{items:output}})
    const result = await f.send({...rewrite,kind,items})
    assert.equal(result.status,200)
    assert.deepEqual((await result.json()).items[0],single)
    assert.equal(f.starts.length,1)
    assert.equal(f.writes.length,1)
    const prompt = JSON.parse(f.starts[0]).messages.at(-1).content
    const [sent] = JSON.parse(prompt.split("\n").at(-1))
    if (kind==="chapter") {
      assert.match(prompt,/两种/)
      assert.equal(sent.edit.focus,"编排")
      edits.push(sent.edit)
    } else {
      assert.equal(sent.edit,undefined)
      assert.doesNotMatch(prompt,/两种/)
    }
  }
  assert.deepEqual(edits[0],edits[1])
  for (const items of [[single,single],[{...single,analysis:"分析"}],[{...single,alternative:"另一个版本"}]]) {
    const f = fixture({output:{items}})
    assert.equal((await f.send({...rewrite,kind:"chapter",items:[a]})).status,502)
    assert.equal(f.starts.length,1)
  }
})

test("S5 可定位的二组中文稿一次逐项精读，只标出回执选中的重复段", async ()=>{
  const line="🍃船刚离开码头，雨就停了。我以为天要放晴，然而云还压在远山上。屋后有棵树，外婆说那树的年纪比她大。"
  const text=(line+"\n").repeat(8)
  const reviews=[1,2].map(id=>({id,decisions:[1,2,3,4].map(i=>
    [id*100+i,id===2&&i===1?"节拍":"保留","动作和特写衔接"])}))
  const f=fixture({output:{reviews}})
  const response=await f.send({...read,fields:[{...field,text}]})
  assert.equal(f.starts.length,1)
  assert.match(f.starts[0],/短稿/)
  assert.doesNotMatch(f.starts[0],/novel-secret|勿发送的作品名|profileBasis|%|朱雀/)
  assert.equal(response.status,200)
  const body=await response.json()
  assert.deepEqual(body.reading,{groups:2,uncertain:0})
  assert.equal(body.issues.length,1)
  assert.equal(body.issues[0].start,(line.length+1)*4)
  assert.equal(body.issues[0].quote,line)
})
