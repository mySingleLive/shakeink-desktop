import assert from "node:assert/strict"
import test from "node:test"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { RateHeader, type Report } from "../../src/components/ai-flavor/FlavorReading"
import { rate } from "../../src/lib/ai-flavor/core"
import { flavorRequest, readOutput, readResponse } from "../../src/lib/ai-flavor/llm-contract"
import { mergeFlavorReport, readFlavor, readFlavorReport, readFlavorRequests, rewriteFlavor, rewriteFlavorRequests } from "../../src/lib/ai-flavor/llm"

const base = { novelId: "fixture", modelId: "model-b", effort: "low", kind: "chapter" }
const signal = new AbortController().signal
const field = { field: "content", label: "正文", text: "他看了看。叹气。" }
const issue = { field: field.field, quote: "叹气。", title: "动作重复", reason: "两次叹气", hint: "保留一次" }
const item = { ...issue, id: "a", before: "他看了看。", after: "雨还没停。" }

test("T3 只有正文单字段精读可请求本地采用记录，模型输出不能夹带记录", () => {
  const {modelId,effort,kind} = base
  const read = {task:"read",kind,fields:[field],modelId,effort,chapterId:"c"}
  assert.ok(flavorRequest.safeParse(read).success)
  const compare = {...read,compareDrafts:true}
  assert.ok(flavorRequest.safeParse(compare).success)
  for (const patch of [{chapterId:undefined},{compareDrafts:false},{fields:[{...field,before:""}]},{fields:[{...field,after:"雨"}]}]) {
    assert.equal(flavorRequest.safeParse({...compare,...patch}).success,false)
  }
  assert.ok(flavorRequest.safeParse({...read,chapterId:"章".repeat(200)}).success)
  const other = {...field,field:"title"}
  for (const patch of [{chapterId:""},{chapterId:" "},{chapterId:"章".repeat(201)},{kind:"world"},
    {fields:[other]},{fields:[field,other]}]) {
    assert.equal(flavorRequest.safeParse({...read,...patch}).success,false)
  }
  assert.equal(flavorRequest.safeParse({modelId,effort,kind,task:"rewrite",items:[item],chapterId:"c"}).success,false)
  const response = {issues:[],chapterSource:{adoptions:1,exact:true}}
  assert.equal(readOutput.safeParse(response).success,false)
  assert.ok(readResponse.safeParse({...response,authRevision:1}).success)
  for (const chapterSource of [{adoptions:0,exact:true},{adoptions:1.2,exact:true},{adoptions:2,exact:1},
    {adoptions:1},{adoptions:1,exact:false,extra:true},{adoptions:1,exact:false,matchedChars:19},{adoptions:1,exact:false,matchedChars:20.1}]) {
    assert.equal(readResponse.safeParse({issues:[],authRevision:1,chapterSource}).success,false)
  }
})

test("T3 仅整章单批比对已采用稿，字数不超过非空白字符，全文一致或分批时不计相同字数", async t => {
  const text = "风".repeat(19)+" 🌿\n"
  const input = {...base,chapterId:"c",fields:[{...field,text}]}
  const requests: unknown[] = []
  const history = {adoptions:1,exact:false}
  const source = {...history,matchedChars:20}
  let chapterSource = source
  t.mock.method(globalThis,"fetch",async (_url: string, init: RequestInit) => {
    const {compareDrafts} = JSON.parse(String(init.body))
    requests.push(compareDrafts)
    return Response.json({authRevision:1,issues:[],chapterSource})
  })
  assert.deepEqual(await readFlavorReport(input,signal),{issues:[],chapterSource:source})
  chapterSource = {...source,matchedChars:21}
  assert.deepEqual(await readFlavorReport(input,signal),{issues:[],chapterSource:history})
  chapterSource = {...source,exact:true}
  assert.deepEqual(await readFlavorReport(input,signal),{issues:[],chapterSource:{...history,exact:true}})
  for (const prefix of ["长".repeat(8000)," ".repeat(8000)]) {
    assert.deepEqual(await readFlavorReport({...input,fields:[{...field,text:prefix+text}]},signal),{issues:[],chapterSource:history})
  }
  assert.deepEqual(requests,[true,true,true,undefined,undefined,undefined])
  const scoped = [{...field,text,offset:0}]
  const html = renderToStaticMarkup(createElement(RateHeader,{report:{method:"llm",scope:"all",name:"正文",
    scoped,hits:[],findings:[],stats:rate(scoped,[]),chapterSource:source}}))
  assert.match(html,/与已采用稿相同的文字共 20 字.*连续.*20 字.*忽略空白.*可能来自早期底稿.*文风标记可重叠，分开统计/)
  assert.match(html,/>0%</)
})

test("T3 本章记录仅随首批请求，跨批不能判定与全文一致，无请求时忽略返回的记录", async t => {
  const chapterId = "chapter-fixture"
  const chapterSource = {adoptions:2,exact:true}
  const requests: (string|undefined)[] = []
  t.mock.method(globalThis,"fetch",async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body))
    requests.push(body.chapterId)
    return Response.json({authRevision:1,issues:[],chapterSource:body.chapterId ? chapterSource : {adoptions:10,exact:true}})
  })
  const single = {...base,chapterId,fields:[field]}
  assert.deepEqual(await readFlavorReport(single,signal),{issues:[],chapterSource})
  const long = {...single,fields:[{...field,text:"风".repeat(16001)}]}
  assert.deepEqual(await readFlavorReport(long,signal),{issues:[],chapterSource:{adoptions:2,exact:false}})
  assert.deepEqual(await readFlavorReport({...base,fields:[field]},signal),{issues:[]})
  assert.deepEqual(requests,[chapterId,chapterId,undefined,undefined,undefined])
  await assert.rejects(readFlavorReport({...long,fields:[...long.fields,{...field,field:"other"}]},signal))
  assert.equal(requests.length,5)
})

test("T3 正文采用记录与文风覆盖率独立，区分全文一致和仅有历史，选区不展示", () => {
  const scoped = [{...field,offset:0}]
  const baseReport: Report = {method:"llm",scope:"all",name:"章节",scoped,hits:[],findings:[],stats:rate(scoped,[])}
  const render = (report:Report) => renderToStaticMarkup(createElement(RateHeader,{report}))
  assert.doesNotMatch(render(baseReport),/项目记录/)
  const report = {...baseReport,chapterSource:{adoptions:3,exact:true}}
  const exact = render(report)
  assert.match(exact,/项目记录 · 本章曾采用 AI 写手候选稿 3 次。本次正文与其中一稿一致/)
  assert.match(exact,/>0%</)
  assert.doesNotMatch(render({...report,scope:"selection"}),/项目记录/)
  const history = render({...report,chapterSource:{adoptions:1,exact:false},reading:{groups:3,uncertain:2}})
  assert.match(history,/仅反映采用历史，不计入文风覆盖率/)
  assert.match(history,/AI 率暂不可用/)
  assert.doesNotMatch(history,/一致|0%/)
})

test("T3 模型全存疑或部分存疑且零命中时，本机补充仍可查看，但不能显示确定的 AI 率", () => {
  const scoped = [{ ...field, text:"值得一提的是，窗前有雾。", offset:0 }]
  function show(notes: typeof issue[], uncertain: number) {
    const {findings,localIds} = mergeFlavorReport(scoped,notes)
    const report: Report = {method:"llm",name:"章节",scope:"all",model:"测试",scoped,hits:findings,findings,localIds,
      reading:{groups:3,uncertain},stats:rate(scoped,findings)}
    assert.ok(findings.length)
    return renderToStaticMarkup(createElement(RateHeader,{report}))
  }
  for (const uncertain of [1,3]) {
    const html = show([],uncertain)
    assert.match(html,/AI 率暂不可用/)
    assert.doesNotMatch(html,/%/)
  }
  assert.match(show([],0),/文风标记覆盖率/)
  assert.match(show([{...issue,quote:"窗前有雾。"}],1),/文风标记覆盖率/)
})

test("T3 同一句在不同字段和选区中重复时，模型与本机命中按字段、绝对位置及原句准确区分", () => {
  const quote = "值得一提的是，"
  const text = quote+"窗前有雾。"+quote+"雾里有光。"
  const a = { ...field, text, offset:"🌿选区".length }
  const b = { ...a, field:"other" }
  const note = { ...issue, quote, start:text.lastIndexOf(quote) }
  const {findings,localIds} = mergeFlavorReport([a,b],[note,note])
  assert.deepEqual(findings.map(h=>[h.field,h.start,localIds.has(h.id)]),[
    [a.field,a.offset,true],[a.field,a.offset+note.start,false],
    [b.field,b.offset,true],[b.field,b.offset+note.start,true],
  ])
  assert.equal(localIds.size,3)
  const allLocal = mergeFlavorReport([a],[])
  assert.equal(allLocal.localIds.size,2)
  const modelOnly = mergeFlavorReport([{...a,text:quote}],[{ ...issue, quote }])
  assert.equal(modelOnly.localIds.size,0)
  assert.throws(()=>mergeFlavorReport([a],[{...note,start:1}]))
})

test("T3 混合长章与短尾段的精读统计仅累计有分组信息的批次，所有命中按原文位置保留", async t => {
  const text = "云".repeat(8000) + "风".repeat(8000) + issue.quote
  const fields = [{ ...field, text }]
  const calls = t.mock.method(globalThis,"fetch",async (_url: string, init: RequestInit) => {
    const [part] = JSON.parse(String(init.body)).fields
    if (part.text === issue.quote) return Response.json({ authRevision:1, issues:[issue] })
    const first = part.text.startsWith("云")
    return Response.json({authRevision:1,issues:first ? [{...issue,quote:"云",start:9}] : [],
      reading: first ? { groups:31, uncertain:2 } : { groups:32, uncertain:5 }})
  })
  assert.deepEqual(await readFlavorReport({...base,fields},signal),{
    reading:{groups:63,uncertain:7},
    issues:[{...issue,quote:"云",start:9},{...issue,start:16000}],
  })
  assert.equal(calls.mock.callCount(),3)
  assert.deepEqual(await readFlavorReport({...base,fields:[{...field,text:issue.quote}]},signal),{
    issues:[{...issue,start:0}],
  })
})

test("T3 精读分组统计拒绝越界、非整数、缺失和未知字段，保留旧调用的数组返回值", async t => {
  const input = {...base,fields:[field]}
  let reading: unknown
  t.mock.method(globalThis,"fetch",async () => Response.json({authRevision:1,issues:[],reading}))
  for (reading of [null,{}, {groups:0,uncertain:0},{groups:257,uncertain:0},{groups:2.5,uncertain:2},
    {groups:2,uncertain:-1},{groups:2,uncertain:1.5},{groups:2,uncertain:3},{groups:2,uncertain:0,extra:true}]) {
    await assert.rejects(readFlavorReport(input,signal),/不完整/)
  }
  for (reading of [{groups:1,uncertain:0},{groups:256,uncertain:256}]) {
    assert.deepEqual(await readFlavorReport(input,signal),{issues:[],reading})
    assert.deepEqual(await readFlavor(input,signal),[])
  }
})

test("F03 精读计划覆盖整份选区，分批串行、跨批固定配置、UTF-16 位置还原，不拆表情", async t => {
  const text = "云".repeat(7999) + "🌙" + "风".repeat(7999) + issue.quote
  const fields = [{ ...field, text, notes: "不发送备注" }]
  const inputs: string[] = []
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "/api/novels/fixture/ai-flavor")
    assert.equal(init.method, "POST")
    assert.ok(!String(init.body).includes("不发送备注"))
    const body = JSON.parse(String(init.body))
    assert.equal(body.modelId, base.modelId)
    assert.equal(body.effort, "low")
    assert.equal(body.authRevision, inputs.length ? 3 : undefined)
    const chunk: string = body.fields[0].text
    assert.ok(chunk.length <= 8000 && chunk.isWellFormed())
    if (inputs.length) assert.ok(body.fields[0].before.length)
    inputs.push(chunk)
    return Response.json({ authRevision: 3, issues: chunk.includes(issue.quote) ? [{ ...issue, index: 0 }] : [] })
  })
  assert.equal(readFlavorRequests(fields), 3)
  const result = await readFlavor({ ...base, fields }, signal)
  assert.equal(inputs.join(""), text)
  assert.equal(inputs.length, readFlavorRequests(fields))
  assert.deepEqual(result, [{ ...issue, index: 0, start: text.indexOf(issue.quote) }])
})

test("F03 空范围、重复字段、无模型、已取消和超长修改要求在发送前被拦截", async t => {
  const monitor = t.mock.method(globalThis, "fetch")
  assert.equal(readFlavorRequests([]), 0)
  assert.equal(rewriteFlavorRequests([]), 0)
  for (const changes of [{ fields: [] }, { fields: [field, field] }, { modelId: "" }, { fields: [{ ...field, text: "  " }] }]) {
    await assert.rejects(readFlavor({ ...base, fields: [field], ...changes }, signal))
  }
  await assert.rejects(readFlavor({ ...base, fields: [field] }, AbortSignal.abort()), { name: "AbortError" })
  await assert.rejects(rewriteFlavor({ ...base, items: [{ ...item, current: "稿", instruction: "很".repeat(2001) }] }, signal))
  assert.equal(monitor.mock.callCount(), 0)
})

test("F03 精读分批时不切开 CRLF 换行", async t => {
  const fields = [{ ...field, text: "青".repeat(7999) + "\r\n" + "水".repeat(300) }]
  const parts: string[] = []
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body))
    parts.push(body.fields[0].text)
    return Response.json({ authRevision: 22, issues: [] })
  })
  await readFlavor({ ...base, fields }, signal)
  assert.equal(parts.join(""), fields[0].text)
  assert.ok(parts[1].startsWith("\r\n"))
})

test("F03 超长空白分隔前后片段保留独立的局部偏移", async t => {
  const text = "风".repeat(4000) + "。" + " ".repeat(8000) + issue.quote
  const fields = [{ ...field, text }]
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    const batch = JSON.parse(String(init.body)).fields
    assert.equal(batch.length, 1)
    return Response.json({ authRevision: 3, issues: batch[0].text === issue.quote ? [issue] : [] })
  })
  const result = await readFlavor({ ...base, fields }, signal)
  assert.equal(result[0].start, text.indexOf(issue.quote))
})

test("F03 停止后不接收迟到结果，也不启动下一批。第二批失败不返回第一批", async t => {
  const fields = [{ ...field, text: issue.quote + "雪".repeat(9000) }]
  const controller = new AbortController()
  const monitor = t.mock.method(globalThis, "fetch", async () => {
    controller.abort()
    return Response.json({ authRevision: 2, issues: [issue] })
  })
  await assert.rejects(readFlavor({ ...base, fields }, controller.signal), { name: "AbortError" })
  assert.equal(monitor.mock.callCount(), 1)
  monitor.mock.mockImplementationOnce(async () => Response.json({ authRevision: 2, issues: [] }))
  monitor.mock.mockImplementationOnce(async () => Response.json({ authRevision: 3, issues: [] }))
  await assert.rejects(readFlavor({ ...base, fields }, signal))
  assert.equal(monitor.mock.callCount(), 3)
})

test("F06 合批改稿只发送勾选文字、问题和必要上下文，接受明确删句与原样保留，按输入次序返回", async t => {
  const items = Array.from({ length: 13 }, (_, i) => ({ ...item, id: String(i), internal: "无关材料" }))
  const requests = t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    assert.ok(!String(init.body).includes("无关材料"))
    const { items: batch } = JSON.parse(String(init.body)) as { items: typeof items }
    assert.ok(batch.length <= 12)
    return Response.json({ authRevision: 2, items: batch.map(({ id, quote }) => ({ id, text: id === "0" ? "" : quote })).reverse() })
  })
  assert.equal(rewriteFlavorRequests(items), 2)
  assert.equal(rewriteFlavorRequests(items.slice(0, 2).map(i => ({ ...i, quote: "风".repeat(5000) }))), 2)
  assert.deepEqual(await rewriteFlavor({ ...base, items }, signal), items.map(({ id, quote }) => ({ id, text: id === "0" ? "" : quote })))
  assert.equal(requests.mock.callCount(), 2)
})

test("F07 单条优化仅发送当前版本，显式空稿也能继续优化，不允许连同其他条目重写", async t => {
  const items = [{ ...item, current: "", instruction: "保留停顿", history: ["旧稿勿发"] }]
  const requests = t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body))
    assert.equal(body.items[0].current, "")
    assert.equal(body.items[0].instruction, "保留停顿")
    assert.ok(!String(init.body).includes("旧稿勿发"))
    return Response.json({ authRevision: 1, items: [{ id: item.id, text: "叹了口气。" }] })
  })
  await rewriteFlavor({ ...base, items }, signal)
  await assert.rejects(rewriteFlavor({ ...base, items: [...items, { ...item, id: "b" }] }, signal))
  assert.equal(requests.mock.callCount(), 1)
})
