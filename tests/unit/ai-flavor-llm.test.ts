import assert from "node:assert/strict"
import test from "node:test"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { RateHeader, type Report } from "../../src/components/ai-flavor/FlavorReading"
import { rate } from "../../src/lib/ai-flavor/core"
import { flavorRequest, isEffectiveDraft, readOutput, readResponse } from "../../src/lib/ai-flavor/llm-contract"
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

test("F06 合批改稿只发送勾选文字、问题和必要上下文，区分明确删句与未改动，按输入次序返回", async t => {
  const items = Array.from({ length: 13 }, (_, i) => ({ ...item, id: String(i), internal: "无关材料" }))
  const requests = t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    assert.ok(!String(init.body).includes("无关材料"))
    const { items: batch } = JSON.parse(String(init.body)) as { items: typeof items }
    assert.ok(batch.length <= 12)
    return Response.json({ authRevision: 2, items: batch.map(({ id, quote }) => ({ id, text: id === "0" ? "" : quote })).reverse() })
  })
  assert.equal(rewriteFlavorRequests(items), 2)
  assert.equal(rewriteFlavorRequests(items.slice(0, 2).map(i => ({ ...i, quote: "风".repeat(5000) }))), 2)
  assert.deepEqual(await rewriteFlavor({ ...base, items }, signal), items.map(({ id }) => id === "0" ? { id, text: "" } : { id, unchanged: true }))
  assert.equal(requests.mock.callCount(), 2)
})

test("F06/F07 原句、当前稿、排版差异、不可见字符和整句说明均不能充作新版本", () => {
  const quote = "他拿起伞。"
  const current = "他把伞拿起来。"
  for (const text of [quote, current, "他把，伞拿起来！", " 他\n拿\t起 伞！", "他\u200B拿\u00AD起伞\uFE0F。",
    "他\u200D拿起伞。\u2060", "……", "\uFEFF\u200B", "（建议保留原文。）", "保留原句", "无需修改。", "原文不变。", "此处建议保留原文。",
    "保持原文不变。", "建议保留原句，无需改动。", "他拿起伞。\n保留原文。"]) {
    assert.equal(isEffectiveDraft(quote, text, current), false, text)
  }
  assert.equal(isEffectiveDraft(quote, "", current), true)
  assert.equal(isEffectiveDraft(quote, "", ""), false)
  assert.equal(isEffectiveDraft(quote, "他拎起伞。", current), true)
  assert.equal(isEffectiveDraft("她说：“建议保留原文。”", "她叩着稿纸说：“建议保留原文。”"), true)
  assert.equal(isEffectiveDraft("她说。\n“建议保留原文。”", "她叩着稿纸说。\n“建议保留原文。”"), true)
  assert.equal(isEffectiveDraft("她写道。\n建议保留原文。", "她提笔写道。\n建议保留原文。"), true)
  assert.equal(isEffectiveDraft("收起那页纸。", "我建议保留原文的末段，再添一页。"), true)
})

test("F06/F07 保留与未改说明不能冒充改稿，也不能附在原句或当前稿前后充数", () => {
  const quote = "风停了。", current = "风歇了。"
  for (const text of [
    "保留原文，未作修改。", "无需改写，建议保留原文。", "原文可保留。", "这句无需调整。", "原句可以保留。",
    "风停了。建议保留原文。", "（建议保留原句）风停了！", "风歇了。原文无需修改。", "保留当前版本：风歇了。",
    "建议保留原句：风停了。无需改动。", "保留原文。\n风停了。",
  ]) assert.equal(isEffectiveDraft(quote,text,current),false,text)
  for (const text of ["风停了。她说：“建议保留原文。”", "风停了。原文可保留的只有这几个字。", "建议保留原文的人走了。"]) {
    assert.equal(isEffectiveDraft(quote,text,current),true,text)
  }
  assert.equal(isEffectiveDraft("她说。","她说：“原文可保留。”"),true)
  assert.equal(isEffectiveDraft("他批注。","「无需修改。」他批注。"),true)
})

test("F06/F07 逐行识别给原文或当前稿附加的批注，其他行有改动也不能混入正文", () => {
  const quote = "风停了。\n雨落了。", current = "风歇了。\n下雨了。"
  for (const text of ["风停了。建议保留原文。\n雨落了。", "保留原文。风停了。\n雨点落下来。",
    "风歇了。无需修改。\n雨落了。", "风静了。\n保留当前版本。下雨了。"]) {
    assert.equal(isEffectiveDraft(quote,text,current),false,text)
  }
  assert.equal(isEffectiveDraft(quote,"风停了。\n雨点落下来。",current),true)
  assert.equal(isEffectiveDraft("他说。\n雨落了。","他说：“建议保留原文。”\n雨落了。"),true)
})

test("F06/F07 仅增添装饰符无效，数值、符号和算式变化仍须交给保护校验", () => {
  for (const text of ["风停了。～", "风停了。✨", "风停了～☆", "风停了。🌧️"]) {
    assert.equal(isEffectiveDraft("风停了。",text),false,text)
  }
  for (const [quote,text] of [["涨了5%。","涨了5。"], ["剩1.5元。","剩15元。"], ["-3度。","3度。"],
    ["算式为 A+B。","算式为 AB。"], ["售价为¥5。","售价为$5。"], ["2～3页。","23页。"]]) {
    assert.equal(isEffectiveDraft(quote,text),true,text)
  }
})

test("F06/F07 前端接收逐项未改动回执并复核旧式文本，拒绝缺项、混用及伪造保留行", async t => {
  const other = { ...item, id:"b" }
  const changed = { id:"b", text:"他叹了一声。", retainedLines:1 }
  const unchanged = { id:"a", unchanged:true }
  let reply: unknown = [changed, unchanged]
  const calls = t.mock.method(globalThis, "fetch", async () => Response.json({authRevision:2, items:reply}))
  const run = () => rewriteFlavor({...base,items:[item,other]},signal)
  assert.deepEqual(await run(), [unchanged,changed])
  for (const text of ["叹气！", "建议保留原文。"]) {
    reply = [changed,{id:"a",text}]
    assert.deepEqual(await run(), [unchanged,changed])
  }
  assert.equal(calls.mock.callCount(),3)
  for (reply of [[unchanged],[unchanged,unchanged],[changed,{...unchanged,text:"改稿"}],
    [changed,{...unchanged,retainedLines:1}],[changed,{id:"a",unchanged:false}]]) await assert.rejects(run())
  reply = [{id:"a",text:"他叹了口气！"}]
  assert.deepEqual(await rewriteFlavor({...base,items:[{...item,current:"他叹了口气。"}]},signal),[unchanged])
})

test("G4 旧服务回执拒绝非法控制字符，不得被折叠为未改动，保留制表符与正常换行", async t => {
  const items = Array.from({length:13},(_,i)=>({...item,id:String(i)}))
  let text = ""
  const calls = t.mock.method(globalThis,"fetch",async (_url:string,init:RequestInit)=>{
    const body = JSON.parse(String(init.body))
    return Response.json({authRevision:7,items:body.items.map(({id}:{id:string})=>({id,text:id==="0"?text:"安全稿。"}))})
  })
  const invalid = ["\u0000",item.quote+"\u0000","改\u0008稿","改\u000B稿","改\u000C稿","改\u000E稿","改\u001F稿"]
  for (text of invalid) await assert.rejects(rewriteFlavor({...base,items},signal),/改稿结果不完整/)
  assert.equal(calls.mock.callCount(),invalid.length)
  text = "叹了\t口气。\r\n窗外有雨。"
  const lines = [{...items[0],quote:"叹\t气。\r\n雨下着。"}]
  assert.deepEqual(await rewriteFlavor({...base,items:lines},signal),[{id:"0",text}])
})

test("G3 保护回执无法绕过授权、取消和格式校验，异常后一批不再发送", async t => {
  const items = Array.from({length:25},(_,i)=>({...item,id:String(i),quote:"水面起了风。".repeat(20)}))
  assert.equal(rewriteFlavorRequests(items),3)
  for (const fail of ["revoked","cancel","format","duplicate","forged"]) {
    const controller = new AbortController()
    let calls = 0
    const fetch = t.mock.method(globalThis,"fetch",async (_url:string,init:RequestInit)=>{
      const body = JSON.parse(String(init.body))
      const replies = body.items.map(({id}:{id:string})=>({id,unchanged:true,blocked:"tokens"}))
      if (++calls===2) {
        assert.equal(body.authRevision,7)
        if (fail==="cancel") controller.abort()
        if (fail==="format") replies[0].blocked="invalid"
        if (fail==="duplicate") replies[0]=replies[1]
        if (fail==="forged") replies[0].text="未授权文字"
      }
      return Response.json({authRevision:calls===2 && fail==="revoked" ? 8 : 7,items:replies})
    })
    await assert.rejects(rewriteFlavor({...base,items},controller.signal),fail==="cancel" ? {name:"AbortError"}
      : fail==="revoked" ? /模型配置已变更/ : /不完整|对应/)
    assert.equal(calls,2)
    fetch.mock.restore()
  }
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
