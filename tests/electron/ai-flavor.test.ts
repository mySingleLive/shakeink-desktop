import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtemp, realpath, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { test } from "node:test"
import { _electron as electron, type Page } from "playwright-core"

async function expectLocated(page: Page, number: number) {
  const card = page.locator(".af-issue").nth(number - 1)
  assert.equal(await card.getAttribute("data-active"), "true")
  const mark = page.locator(".af-reading .af-mark[data-active=true]")
  assert.equal(await mark.locator("small b").textContent(), String(number))
  assert.ok((await mark.textContent())!.startsWith((await card.locator("blockquote").textContent())!))
  assert.ok(await mark.evaluate(el => el === document.activeElement), "焦点应在原文标注上")
  await page.waitForFunction(() => {
    const pane = document.querySelector(".af-reading > div")!
    const mark = pane.querySelector(".af-mark[data-active=true]")!
    const frame = pane.getBoundingClientRect()
    const target = mark.getBoundingClientRect().height > frame.height ? mark.querySelector("small")! : mark
    const box = target.getBoundingClientRect()
    return box.top >= frame.top && box.bottom <= frame.bottom
  })
  assert.equal(await page.getByRole("dialog").count(), 0)
}

async function expectDraftLocated(page: Page, number: number) {
  const card = page.locator(".af-issue").nth(number - 1)
  const pair = page.locator(".af-pair[data-draft][data-active=true]")
  await pair.waitFor()
  assert.equal(await card.getAttribute("data-active"), "true")
  assert.equal(await page.getByRole("button",{name:"看改稿",exact:true}).getAttribute("aria-pressed"), "true")
  assert.ok((await pair.textContent())!.includes((await card.locator("blockquote").textContent())!))
  await page.waitForFunction(() => {
    const pane = document.querySelector(".af-reading > div")!
    const active = pane.querySelector(".af-pair[data-draft][data-active=true]")
    if (!active || active !== document.activeElement) return false
    const frame = pane.getBoundingClientRect()
    const box = active.getBoundingClientRect()
    return box.top >= frame.top && box.bottom <= frame.bottom
  })
}

test("F01/05/09 AI 味在真实资料编辑器中手动检测，选中、勾选、详情独立", {timeout:180000}, async () => {
  const base = await realpath(await mkdtemp(join(tmpdir(), "shakeink-flavor-")))
  execFileSync(process.execPath, ["--import","tsx","scripts/seed-electron-fixture.ts",base], {encoding:"utf8"})
  const app = await electron.launch({ args:[resolve(".")], env:{...process.env,SHAKEINK_TEST_ROOT:join(base,"data")},timeout:60000 })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(10000)
    await page.locator(".workspace-sidebar").first().waitFor({timeout:60000})
    for (const title of ["暂不配置","跳过"]) {
      const skip = page.getByRole("button",{name:title,exact:true}).first()
      if (await skip.isVisible()) await skip.click()
    }
    const btn = (name:string) => page.getByRole("button",{name,exact:true})
    await btn("创建世界").click({timeout:25000})
    const dialog = page.getByRole("dialog")
    await dialog.locator("input").first().fill("测验山谷")
    await dialog.getByRole("button",{name:"创建",exact:true}).click()
    const editor = page.locator(".cm-editor.cm-live .cm-content").first()
    await editor.click()
    await page.keyboard.insertText("谷里下雨。"+ "河水漫过浅滩。".repeat(80) + "天黑了。")
    await btn("AI 味").hover()
    assert.equal(await page.locator(".af-panel").count(),0)
    await btn("AI 味").click()
    await page.getByText("AI 率待测",{exact:true}).waitFor()
    const methods = page.getByRole("radiogroup",{name:"检测方式"})
    assert.deepEqual(await methods.locator("button[role=radio] b").allTextContents(), ["上下文精读","腾讯朱雀"])
    assert.equal(await methods.getByRole("radio",{name:/上下文精读/}).getAttribute("aria-checked"),"true")
    assert.ok(await btn("开始检测").isDisabled())
    await page.getByText("腾讯朱雀",{exact:true}).first().click()
    assert.ok(await btn("开始检测").isDisabled())
    // F04 uses the real local configuration service in the isolated userData directory.
    // Block outbound HTTPS in this isolated main process, including any
    // accidental automatic request with a fixture key.
    await app.evaluate(() => {
      const tls = process.getBuiltinModule("node:tls")!
      Object.assign(globalThis, { flavorTlsAttempts: 0 })
      tls.connect = () => {
        ;(globalThis as typeof globalThis & { flavorTlsAttempts: number }).flavorTlsAttempts++
        throw new Error("Unexpected HTTPS during local setup")
      }
    })
    await btn("去配置").click()
    const setup = page.getByRole("dialog",{name:"腾讯朱雀检测"})
    const host = setup.getByLabel("网关域名",{exact:true})
    const secret = setup.locator('input[type="password"]')
    const confirm = setup.getByLabel(/确认接收方/)
    const makers = "ai-gateway.edgeone.link"
    assert.equal(await host.inputValue(),makers)
    assert.ok(!await host.isEditable())
    assert.equal(await confirm.count(),0)
    await secret.fill("fixture-only")
    await btn("使用企业网关").click()
    assert.equal(await secret.inputValue(),"")
    await host.fill("gateway.example.net")
    await confirm.waitFor()
    await secret.fill("different-fixture")
    await btn("使用默认网关").click()
    assert.equal(await host.inputValue(),makers)
    assert.equal(await secret.inputValue(),"")
    assert.equal(await confirm.count(),0)
    await secret.fill("fixture-only")
    await btn("保存配置").click()
    await setup.waitFor({state:"hidden"})
    await page.getByText(/朱雀网关已配置，待验证/).waitFor()
    await page.locator(".af-panel").getByText(/消耗 Makers 额度/).waitFor()
    assert.doesNotMatch(await page.locator(".af-panel").innerText(),/￥/)
    await btn("查看配置").click()
    assert.equal(await host.inputValue(),makers)
    assert.equal(await secret.inputValue(),"")
    await btn("使用企业网关").click()
    await host.fill("gateway.example.net")
    await confirm.fill("gateway.example.net")
    await secret.fill("different-fixture")
    await btn("保存配置").click()
    await setup.waitFor({state:"hidden"})
    await page.locator(".af-panel").getByText(/￥0\.04/).waitFor()
    await btn("查看配置").click()
    assert.equal(await host.inputValue(),"gateway.example.net")
    assert.equal(await confirm.count(),0)
    await btn("使用默认网关").click()
    await setup.getByRole("button",{name:"取消",exact:true}).click()
    await page.getByText("gateway.example.net",{exact:true}).waitFor()
    assert.equal(await app.evaluate(() => Reflect.get(globalThis,"flavorTlsAttempts")),0)
    // Only the isolated app gets these synthetic segments. The first report
    // has a mark taller than the narrow reading pane.
    await page.getByText("上下文精读",{exact:true}).click()
    await app.evaluate(({ipcMain})=>{
      const status = {gateway:"fixture.example",revision:"test-revision",state:"available"}
      let visits = 0
      ipcMain.removeHandler("desktop:zhuque")
      ipcMain.handle("desktop:zhuque", (_event,input)=>{
        if (input.type==="status") return {ok:true,status}
        if (input.type!=="detect" || input.revision!==status.revision ||
          Object.keys(input).sort().join(",")!=="id,revision,text,type") return {ok:false,error:"范围错误"}
        const end = input.text.length
        if (++visits===1) return {ok:true,status,segments:[
          {start:0,end:2,label:1,confidence:95},
          {start:2,end:5,label:0,confidence:3},
          {start:5,end,label:2,confidence:62},
        ]}
        if (!input.text.includes("新")) return {ok:false,error:"原文未更新"}
        const segments = [
          {start:0,end:2,label:1,confidence:95},
          {start:2,end:5,label:2,confidence:62},
          {start:5,end,label:0,confidence:3},
        ]
        if (visits===2) segments.pop()
        return {ok:true,status,segments}
      })
    })
    await methods.getByRole("radio",{name:/腾讯朱雀/}).click()
    await page.getByText("fixture.example",{exact:true}).waitFor()
    await btn("开始检测").click()
    const cards = page.locator(".af-issue")
    await cards.nth(1).waitFor()
    const rate = await page.locator(".af-rate").innerText()
    const check = cards.nth(1).getByRole("checkbox")
    await cards.nth(1).getByRole("button",{name:/疑似 AI/}).click()
    await expectLocated(page,2)
    assert.ok(await check.isChecked())
    assert.equal(await dialog.count(),0)
    await check.click()
    assert.ok(!await check.isChecked())
    assert.equal(await page.locator(".af-rate").innerText(),rate)
    const closeDetail = async () => {
      await dialog.getByText("文字原文",{exact:true}).waitFor()
      await page.keyboard.press("Escape")
      await dialog.waitFor({state:"hidden"})
    }
    await cards.first().getByText("详情").click()
    await closeDetail()
    for (const kind of ["human","suspect"]) {
      await page.locator(`.af-mark[data-kind="${kind}"]`).first().click()
      await closeDetail()
    }
    await btn("重新检测").click()
    await btn("返回结果").click()
    assert.ok(!await check.isChecked())
    await page.locator(".af-panel").getByRole("button",{name:/去除 AI 味/}).click()
    assert.ok(await btn("生成改稿").isDisabled())
    await btn("返回").click()
    await btn("AI 味").click()
    await editor.waitFor()
    await btn("AI 味").click()
    assert.ok(!await check.isChecked())
    await btn("AI 味").click()
    await editor.click()
    await page.keyboard.insertText("新")
    await btn("AI 味").click()
    await page.getByText("AI 率待测",{exact:true}).waitFor()

    await page.getByText("腾讯朱雀",{exact:true}).first().click()
    await page.getByText("fixture.example",{exact:true}).waitFor()
    await btn("开始检测").click()
    await page.locator(".af-panel [role=alert]").waitFor()
    assert.equal(await page.locator(".af-rate,.af-mark").count(),0)
    await btn("开始检测").click()
    await cards.nth(1).waitFor()
    assert.match(await page.locator(".af-legend").innerText(),/AI 特征 2 字.*疑似 AI 3 字/s)
    assert.match(await page.locator(".af-rate").innerText(),/已标记 5/)
    if (process.env.SHAKEINK_FLAVOR_EVIDENCE) await page.locator(".ai-flavor-layout:visible").first().screenshot({
      scale:"css",animations:"disabled",path:join(process.env.SHAKEINK_FLAVOR_EVIDENCE,"zhuque-fixture.png")})
    await cards.nth(1).getByText("详情").click()
    await dialog.getByText(/朱雀置信度/).waitFor()
    assert.match(await dialog.innerText(),/62%/)
    await page.mouse.click(10,80)
    await dialog.waitFor({state:"hidden"})
    await page.locator(".af-panel").getByRole("button",{name:/去除 AI 味/}).click()
    assert.ok(await btn("生成改稿").isDisabled())
  } finally {
    await app.close()
    await rm(base,{recursive:true,force:true})
  }
})

// The service contract has independent tests. Only model output is simulated here.
// The rest of the flow runs in the built workbench with an isolated real chapter.
test("F03/05/06/07/08 正文精读、选定改稿、单条优化、采用和撤销（模型响应夹具）",{timeout:210000}, async () => {
  const base = await realpath(await mkdtemp(join(tmpdir(),"shakeink-flavor-draft-")))
  const ids = JSON.parse(execFileSync(process.execPath,["--import","tsx","scripts/seed-electron-fixture.ts",base,"--with-model","--with-rewrite-model"],{encoding:"utf8"}).trim().split("\n").at(-1)!)
  const app = await electron.launch({ args:[resolve(".")], env:{...process.env,SHAKEINK_TEST_ROOT:join(base,"data")},timeout:60000 })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(18000)
    const sidebar = page.locator(".workspace-sidebar").first()
    await sidebar.waitFor({timeout:60000})
    const btn = (name:string) => page.getByRole("button",{name,exact:true})
    for (const title of ["暂不配置","跳过"]) if (await btn(title).first().isVisible()) await btn(title).first().click()
    const sentence = "渡船停得很稳。她觉得有点奇怪。"
    const source = "河岸上空无一人。" + sentence + "岸边芦花随风摇动。".repeat(420) + sentence
    await page.evaluate(async ({ids,source})=>{
      const path = `/api/novels/${ids.novelId}/chapters/${ids.chapterId}`
      const {chapter} = await (await fetch(path)).json()
      const saved = await fetch(path,{method:"PATCH",headers:{"content-type":"application/json"},
        body:JSON.stringify({content:source,expectedVersion:chapter.version,operationId:crypto.randomUUID()})})
      if (!saved.ok) throw new Error("测试前置正文未保存，状态 "+saved.status)
      // Exercise the real offline dispatcher before supplying test model output.
      const {defaultModelId:modelId,models} = await (await fetch("/api/models")).json()
      const alternate = models.find((m:{name:string})=>m.name==="E2E 改稿模型")
      if (!alternate || alternate.id===modelId) throw new Error("缺少独立改稿测试模型")
      const endpoint = "/api/novels/"+ids.novelId+"/ai-flavor"
      for (const [kind,field,expected] of [["foreshadow","note",400],["chapter","content",428]] as const) {
        const result = await fetch(endpoint,{method:"POST",headers:{"content-type":"application/json"},
          body:JSON.stringify({task:"read",kind,modelId,authRevision:1,effort:null,fields:[{field,label:"测试",text:source}]})})
        if (result.status!==expected) throw new Error(kind+" 应拒绝请求 "+expected+"，实际 "+result.status)
      }
      const send = window.fetch.bind(window)
      const log:string[]=[]
      let reads = 0, batches = 0, refinements = 0
      let firstId = "", lastId = ""
      Object.assign(window,{requestLog:log})
      window.fetch = async (url,init) => {
        if (typeof url !== "string" || !url.endsWith("/ai-flavor")) return send(url,init)
        const body = JSON.parse(String(init?.body))
        const {authRevision,fields,items} = body
        const switchModel = body.task==="rewrite" && items.length===2 && batches===3
        if (body.modelId!==(switchModel ? alternate.id : modelId) || authRevision!==(switchModel ? 2 : 1) || body.effort!==null) {
          return Response.json({error:"模型、授权版本或思考强度没有绑定"},{status:409})
        }
        if (body.task==="read") {
          log.push("read")
          if (fields.length!==1 || fields[0].text!==source || body.chapterId!==ids.chapterId || body.compareDrafts!==true) throw new Error("范围错误")
          reads++
          if (reads>=3) return Response.json({authRevision,issues:[],reading:{groups:3,uncertain:reads===3 ? 2 : 0},
            ...(reads===4 && {chapterSource:{adoptions:1,exact:true}})})
          if (reads===2) {
            await new Promise<void>(done => Object.assign(window,{finishReading:done}))
            return Response.json({authRevision,issues:[]})
          }
          const note = {field:fields[0].field,title:"旁白解释",reason:"线索已经出现",hint:"删掉重复解释"}
          return Response.json({authRevision,chapterSource:{adoptions:2,exact:false,matchedChars:20},
            issues:[{...note,quote:"渡船停得很稳。",start:source.indexOf("渡船")},
              {...note,quote:"她觉得有点奇怪。",start:source.lastIndexOf("她觉得")}]})
        }
        if (body.task!=="rewrite" || "chapterId" in body || "compareDrafts" in body) throw new Error("改稿不应请求采用记录")
        if (items.length===2) {
          if (items[0].quote!=="渡船停得很稳。" || items[1].quote!=="她觉得有点奇怪。" ||
              items[0].current!==undefined || items[1].current!==undefined) throw new Error("整批改稿范围错误")
          if (++batches===1) {
            firstId = items[0].id
            lastId = items[1].id
          } else if (items[0].id!==firstId || items[1].id!==lastId) throw new Error("重试条目与原始范围不匹配")
          // The first attempt and the retry after refinement both return the original text.
          log.push("整批")
          if (batches===4) return Response.json({authRevision,items:[{id:firstId,text:"渡船稳住了。"},
            {id:lastId,text:"她站住了。"}]})
          return Response.json({authRevision,items:[{id:firstId,text:items[0].quote},
            {id:lastId,text:batches===2 ? "她停下脚。" : items[1].quote}]})
        }
        if (items.length!==1) throw new Error("重试或优化越界")
        const {current,id,instruction} = items[0]
        if (current===undefined) {
          if (id!==firstId || items[0].quote!=="渡船停得很稳。") throw new Error("只应重试未改项")
          log.push("重试首项")
          return Response.json({authRevision,items:[{id,text:"船稳住了。"}]})
        }
        if (id!==lastId || items[0].quote!=="她觉得有点奇怪。" || current!=="她停下脚。" || instruction!=="收紧") throw new Error("未沿用当前版本")
        log.push("优化末项")
        return Response.json({authRevision,items:[{id,text:++refinements===1 ? current : "她停步。"}]})
      }
    },{ids,source})
    const calls = () => page.evaluate(()=>(window as unknown as {requestLog:string[]}).requestLog)
    await sidebar.getByRole("tab",{name:"正文",exact:true}).click()
    for (const group of await sidebar.locator('.nav-group-toggle[aria-expanded="false"]').all()) await group.press("Enter")
    await sidebar.getByText(/外观测试章/).first().click()
    await btn("进入全屏").click()
    await btn("AI 味").click()
    assert.ok(await page.getByRole("radio",{name:/上下文精读/}).isChecked())
    if (process.env.SHAKEINK_FLAVOR_EVIDENCE) await page.locator(".af-panel").screenshot({
      scale:"css",animations:"disabled",path:join(process.env.SHAKEINK_FLAVOR_EVIDENCE,"model.png")})
    await btn("选择模型与思考强度").first().waitFor()
    assert.deepEqual(await calls(),[])
    await btn("开始检测").click()
    const cards = page.locator(".af-issue")
    await cards.nth(1).waitFor()
    assert.match(await page.locator(".af-rate").innerText(), /文风标记覆盖率/)
    assert.match(await page.locator(".af-panel").innerText(),/本章曾采用 AI 写手候选稿 2 次。与已采用稿相同的文字共 20 字.*早期底稿.*文风标记可重叠，分开统计/)
    await page.locator(".af-reading").getByText("未标记",{exact:true}).first().waitFor()
    const report = await page.locator(".af-panel").boundingBox()
    const reading = await page.locator(".af-reading").boundingBox()
    assert.ok(report && reading && report.x >= reading.x + reading.width - 1, "宽视图应当左右并排")
    const pane = page.locator(".af-reading > div")
    const top = () => pane.evaluate(el => el.scrollTop)
    const last = page.locator('.af-mark[data-kind="suspect"]').nth(1)
    assert.equal(await top(),0)
    assert.ok(await last.evaluate(el => el.getBoundingClientRect().top > el.closest(".af-reading")!.getBoundingClientRect().bottom))
    await cards.nth(1).locator("blockquote").click()
    await expectLocated(page,2)
    assert.ok(await top() > 0)
    assert.ok(await cards.nth(1).getByRole("checkbox").isChecked())
    // The last mark is at the very end. Let smooth scrolling finish before
    // scrolling away and clicking the already selected issue again.
    await page.waitForFunction(() => {
      const el = document.querySelector(".af-reading > div")!
      return el.scrollHeight - el.clientHeight - el.scrollTop < 1
    })
    if (process.env.SHAKEINK_FLAVOR_EVIDENCE) await page.locator(".ai-flavor-layout:visible").first().screenshot({
      scale:"css",animations:"disabled",path:join(process.env.SHAKEINK_FLAVOR_EVIDENCE,"located.png")})
    await pane.hover()
    await page.mouse.wheel(0,await pane.evaluate(el => -el.scrollHeight))
    const atStart = () => page.waitForFunction(() => document.querySelector(".af-reading > div")!.scrollTop === 0)
    await atStart()
    await cards.nth(1).getByRole("button",{name:/旁白解释/}).click()
    await expectLocated(page,2)
    await cards.first().locator("blockquote").click()
    await expectLocated(page,1)
    await atStart()
    await cards.nth(1).getByRole("checkbox").click()
    await cards.nth(1).getByText("详情").click()
    const detail = page.getByRole("dialog")
    await detail.getByText("文字原文",{exact:true}).waitFor()
    await page.keyboard.press("Escape")
    await detail.waitFor({state:"hidden"})
    assert.equal(await cards.first().getAttribute("data-active"),"true")
    assert.equal(await top(),0)
    await cards.nth(1).getByRole("checkbox").click()
    if (process.env.SHAKEINK_FLAVOR_EVIDENCE) await page.locator(".ai-flavor-layout:visible").first().screenshot({
      scale:"css",animations:"disabled",path:join(process.env.SHAKEINK_FLAVOR_EVIDENCE,"report.png")})
    await page.locator(".af-panel").getByRole("button",{name:/去除 AI 味/}).click()
    assert.deepEqual(await calls(),["read"])
    await btn("生成改稿").click()
    const pairs = page.locator(".af-pair[data-draft]")
    const pair = pairs.filter({hasText:"她觉得有点奇怪。"})
    const first = cards.first(), second = cards.nth(1)
    const firstCheck = first.getByRole("checkbox")
    const secondCheck = second.getByRole("checkbox")
    const version = second.getByRole("combobox",{name:"改稿版本"})
    const adopt = page.locator(".af-panel").getByRole("button",{name:/采用改稿/})
    await btn("看改稿").waitFor()
    assert.equal(await cards.getByText("未生成有效改稿",{exact:true}).count(),2)
    assert.equal(await cards.getByRole("combobox").count(),0)
    assert.equal(await cards.getByRole("button",{name:"继续优化"}).count(),0)
    assert.ok(await adopt.isDisabled())
    await second.locator("blockquote").click()
    await expectDraftLocated(page,2)
    assert.match(await pair.innerText(),/她觉得有点奇怪。.*未生成有效改稿/s)
    assert.ok(await adopt.isDisabled())
    assert.deepEqual(await calls(),["read","整批"])
    await btn("仅重试未改项（2 处）").click()
    await btn("生成改稿").waitFor()
    assert.deepEqual(await page.locator(".af-summary .af-no").allTextContents(),["1","2"])
    assert.deepEqual(await calls(),["read","整批"])
    await btn("生成改稿").click()
    await btn("看改稿").waitFor()
    assert.match(await first.innerText(),/未生成有效改稿/)
    assert.equal(await first.getByRole("combobox").count(),0)
    assert.equal(await first.getByRole("button",{name:"继续优化"}).count(),0)
    if (await firstCheck.count()) {
      assert.ok(await firstCheck.isDisabled())
      assert.ok(!await firstCheck.isChecked())
    }
    assert.ok(await secondCheck.isChecked())
    assert.equal(await pairs.count(),1)
    assert.match(await pair.innerText(),/她觉得有点奇怪。.*她停下脚。/s)
    assert.deepEqual(await calls(),["read","整批","整批"])
    await btn("仅重试未改项（1 处）").click()
    await btn("生成改稿").waitFor()
    assert.equal(await page.locator(".af-summary").count(),1)
    assert.equal(await page.locator(".af-summary .af-no").innerText(),"1")
    assert.deepEqual(await calls(),["read","整批","整批"])
    await btn("生成改稿").click()
    const firstPair = pairs.filter({hasText:"船稳住了。"})
    await firstPair.waitFor()
    assert.deepEqual(await calls(),["read","整批","整批","重试首项"])
    assert.equal(await pairs.count(),2)
    assert.ok(await firstCheck.isChecked() && await secondCheck.isChecked())
    assert.match(await pair.innerText(),/她觉得有点奇怪。.*她停下脚。/s)
    await btn("看原文").click()
    await pairs.waitFor({state:"hidden"})
    await page.locator(".af-reading").getByText(source,{exact:true}).waitFor()
    await second.getByRole("button",{name:/旁白解释/}).click()
    await expectDraftLocated(page,2)
    assert.ok(await top() > await pane.evaluate(el=>el.clientHeight))
    await pane.hover()
    await page.mouse.wheel(0,await pane.evaluate(el=>-el.scrollHeight))
    await atStart()
    await second.locator("blockquote").click()
    await expectDraftLocated(page,2)
    if (process.env.SHAKEINK_FLAVOR_EVIDENCE) await page.locator(".ai-flavor-layout:visible").first().screenshot({
      scale:"css",animations:"disabled",path:join(process.env.SHAKEINK_FLAVOR_EVIDENCE,"compare.png")})
    await first.getByRole("button",{name:/旁白解释/}).press("Enter")
    await expectDraftLocated(page,1)
    await atStart()
    await secondCheck.click()
    await pair.waitFor({state:"hidden"})
    assert.equal(await first.getAttribute("data-active"),"true")
    assert.equal(await top(),0)
    await secondCheck.click()
    await pair.waitFor()
    assert.equal(await first.getAttribute("data-active"),"true")
    assert.equal(await top(),0)
    await firstCheck.click()
    await firstPair.waitFor({state:"hidden"})
    assert.match(await adopt.innerText(),/1 处/)
    const estimate = page.locator(".af-panel header p")
    const onlySecond = await estimate.innerText()
    assert.ok(onlySecond.includes("→ "+(source.length-"她觉得有点奇怪。".length+"她停下脚。".length)+" 字"))
    await first.locator("blockquote").click()
    await expectDraftLocated(page,1)
    assert.match(await firstPair.innerText(),/未勾选/)
    assert.ok(!await firstCheck.isChecked() && await secondCheck.isChecked())
    assert.equal(await estimate.innerText(),onlySecond)
    assert.match(await adopt.innerText(),/1 处/)
    await second.locator("blockquote").click()
    await expectDraftLocated(page,2)
    assert.equal(await pairs.count(),1)
    const refine = async () => {
      await second.getByRole("button",{name:"继续优化"}).click()
      await page.getByRole("dialog").locator("textarea").fill("收紧")
      await btn("生成新版本").click()
    }
    await refine()
    await page.locator(".af-panel [role=alert]").waitFor()
    assert.match(await pair.innerText(),/她停下脚。/)
    await version.click()
    await page.getByRole("option",{name:"第 1 版",exact:true}).waitFor()
    assert.deepEqual(await page.getByRole("option").allTextContents(),["第 1 版"])
    await page.getByRole("option",{name:"第 1 版",exact:true}).click()
    await page.getByRole("option").waitFor({state:"hidden"})
    assert.deepEqual(await calls(),["read","整批","整批","重试首项","优化末项"])
    await secondCheck.click()
    await pair.waitFor({state:"hidden"})
    assert.ok(await adopt.isDisabled())
    // Refine an unchecked draft while the reading pane is several screens away.
    await pane.hover()
    await page.mouse.wheel(0,await pane.evaluate(el=>-el.scrollHeight))
    await atStart()
    await refine()
    await pair.getByText("她停步。",{exact:false}).waitFor()
    await expectDraftLocated(page,2)
    assert.match(await pair.innerText(),/未勾选/)
    assert.ok(!await firstCheck.isChecked() && !await secondCheck.isChecked())
    assert.ok(await adopt.isDisabled())
    await secondCheck.click()
    assert.ok(await secondCheck.isChecked())
    assert.doesNotMatch(await pair.innerText(),/未勾选/)
    assert.match(await adopt.innerText(),/1 处/)
    const refinedCalls = ["read","整批","整批","重试首项","优化末项","优化末项"]
    assert.deepEqual(await calls(),refinedCalls)
    await btn("整批重试").click()
    await btn("生成改稿").waitFor()
    assert.deepEqual(await page.locator(".af-summary .af-no").allTextContents(),["1","2"])
    assert.deepEqual(await calls(),refinedCalls)
    await btn("生成改稿").click()
    await page.locator(".af-panel [role=alert]").waitFor()
    await btn("看改稿").waitFor()
    const draftCalls = [...refinedCalls,"整批"]
    assert.deepEqual(await calls(),draftCalls)
    assert.ok(!await firstCheck.isChecked() && await secondCheck.isChecked())
    assert.match(await adopt.innerText(),/1 处/)
    assert.equal(await first.locator("blockquote").textContent(),"船稳住了。")
    assert.match(await pair.innerText(),/她停步。/)
    assert.equal(await version.innerText(),"第 2 版")
    await version.click()
    await page.getByRole("option",{name:"第 2 版",exact:true}).waitFor()
    assert.deepEqual(await page.getByRole("option").allTextContents(),["第 1 版","第 2 版"])
    await page.getByRole("option",{name:"第 1 版",exact:true}).click()
    await page.getByRole("option").first().waitFor({state:"hidden"})
    assert.match(await pair.innerText(),/她停下脚。/)
    // A new writer may add versions. Refining a previous version still uses its own writer.
    await btn("整批重试").click()
    await page.locator(".af-panel").getByRole("button",{name:"选择模型与思考强度"}).click()
    await page.getByRole("menuitem",{name:/E2E 改稿模型/}).click()
    await btn("生成改稿").click()
    await pair.getByText("她站住了。",{exact:false}).waitFor()
    assert.ok(!await firstCheck.isChecked() && await secondCheck.isChecked())
    assert.equal(await version.innerText(),"第 3 版")
    await version.click()
    await page.getByRole("option",{name:"第 1 版",exact:true}).click()
    assert.match(await pair.innerText(),/她停下脚。/)
    await refine()
    await page.locator(".af-panel [role=alert]").filter({hasText:/已有版本/}).waitFor()
    draftCalls.push("整批","优化末项")
    assert.deepEqual(await calls(),draftCalls)
    await version.click()
    await page.getByRole("option",{name:"第 3 版",exact:true}).waitFor()
    assert.deepEqual(await page.getByRole("option").allTextContents(),["第 1 版","第 2 版","第 3 版"])
    await page.getByRole("option",{name:"第 2 版",exact:true}).click()
    await first.locator("blockquote").click()
    await expectDraftLocated(page,1)
    assert.ok(!await firstCheck.isChecked())
    await adopt.click()
    const undo = page.locator(".af-panel").getByRole("button",{name:"撤销"})
    await undo.waitFor()
    await page.getByText(source.slice(0,-"她觉得有点奇怪。".length)+"她停步。",{exact:false}).first().waitFor()
    await undo.click()
    await undo.waitFor({state:"hidden"})
    await page.getByText(source,{exact:false}).first().waitFor()
    assert.deepEqual(await calls(),draftCalls)
    await btn("开始检测").click()
    await btn("停止").waitFor()
    await btn("AI 味").click()
    await btn("AI 味").click()
    await btn("停止").click()
    await btn("开始检测").click()
    await page.locator(".af-panel").getByText(/3 组中有 2 组依据不足/).waitFor()
    await page.evaluate(()=>(window as unknown as {finishReading:()=>void}).finishReading())
    await page.getByText("AI 率暂不可用",{exact:true}).waitFor()
    assert.deepEqual(await calls(),[...draftCalls,"read","read"])
    await page.locator(".af-panel").getByText(/3 组中有 2 组依据不足/).waitFor()
    assert.equal(await page.locator(".af-rate,.af-mark").count(),0)
    assert.doesNotMatch(await page.locator(".af-panel").innerText(), /0%|项目记录/)
    await btn("重新检测").click()
    await btn("开始检测").click()
    await page.locator(".af-rate").getByText("0%",{exact:true}).waitFor()
    assert.match(await page.locator(".af-panel").innerText(),/本章曾采用 AI 写手候选稿 1 次。本次正文与其中一稿一致/)
    assert.match(await page.locator(".af-panel").innerText(),/没有标记.*无法判断.*AI 生成/)
    assert.deepEqual(await calls(),[...draftCalls,"read","read","read"])
  } finally {
    await app.close()
    await rm(base,{recursive:true,force:true})
  }
})

// Keep the real renderer's request planner, merge, protection, apply and undo paths.
// Only the read/rewrite responses come from this isolated chapter's fixtures.
test("G1 95 处改稿分 9 批，数字冲突仅阻止本条，单独重试后可整章采用和撤销",{timeout:210000},async()=>{
  const base = await realpath(await mkdtemp(join(tmpdir(),"shakeink-flavor-batches-")))
  const ids = JSON.parse(execFileSync(process.execPath,["--import","tsx","scripts/seed-electron-fixture.ts",base,"--with-model"],{encoding:"utf8"}).trim().split("\n").at(-1)!)
  const app = await electron.launch({args:[resolve(".")],env:{...process.env,SHAKEINK_TEST_ROOT:join(base,"data")},timeout:60000})
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(18000)
    const sidebar = page.locator(".workspace-sidebar").first()
    await sidebar.waitFor({timeout:60000})
    const btn = (name:string) => page.getByRole("button",{name,exact:true})
    for (const title of ["暂不配置","跳过"]) if (await btn(title).first().isVisible()) await btn(title).first().click()

    // The 72nd entry is beyond the initial 60 cards, with later batches still pending.
    const conflict = 71
    const sentences = Array.from({length:95},(_,i)=>"港内第"+(101+i)+"号船已经靠岸。值班员从桌上拿起记录本，沿着斜梯走到舷窗边，望着窗外晃动的灯火。")
    const drafts = sentences.map(s=>s.replace("从桌上拿起记录本，沿着斜梯走到","拿起记录本，走到"))
    const source = sentences.join("")
    await page.evaluate(async ({ids,source,sentences,drafts,conflict})=>{
      const path = "/api/novels/"+ids.novelId+"/chapters/"+ids.chapterId
      const {chapter} = await (await fetch(path)).json()
      const saved = await fetch(path,{method:"PATCH",headers:{"content-type":"application/json"},
        body:JSON.stringify({content:source,expectedVersion:chapter.version,operationId:crypto.randomUUID()})})
      if (!saved.ok) throw new Error("测试正文未保存 "+saved.status)
      const send = window.fetch.bind(window)
      const calls:number[][] = []
      Object.assign(window,{batchLog:calls})
      window.fetch = async (url,init) => {
        if (typeof url!=="string" || !url.endsWith("/ai-flavor")) return send(url,init)
        const {task,authRevision,fields,items} = JSON.parse(String(init?.body))
        if (authRevision!==1) throw new Error("测试模型授权错误")
        if (task==="read") {
          calls.push([])
          if (fields.length!==1 || fields[0].text!==source) throw new Error("测试检测范围错误")
          return Response.json({authRevision,issues:sentences.map(quote=>({
            field:fields[0].field,quote,title:"动作堆叠",reason:"重复堆叠了多个细小动作，使原句的重心分散。",hint:"收紧值班员的动作，保留船号与场景。",
          }))})
        }
        if (items[0].current!==undefined && items[0].instruction!=="叙事深改\n更贴近原文") throw new Error("优化要求不完整")
        const indices = items.map(({quote}:{quote:string})=>sentences.indexOf(quote))
        calls.push(indices)
        const results = items.map(({id,current}:{id:string;current?:string},n:number)=>{
          const index = indices[n]
          if (index<0 || (current!==undefined && current!==drafts[index])) throw new Error("测试改稿范围或版本错误")
          const changeNumber = index===conflict && (items.length>1 || current!==undefined)
          const text = changeNumber ? drafts[index].replace(/\d+/,"999") : drafts[index]
          return {id,text}
        })
        return Response.json({authRevision,items:results.reverse()})
      }
    },{ids,source,sentences,drafts,conflict})
    const calls = () => page.evaluate(()=>(window as unknown as {batchLog:number[][]}).batchLog)
    await sidebar.getByRole("tab",{name:"正文",exact:true}).click()
    for (const group of await sidebar.locator('.nav-group-toggle[aria-expanded="false"]').all()) await group.press("Enter")
    await sidebar.getByText(/外观测试章/).first().click()
    await btn("进入全屏").click()
    await btn("AI 味").click()
    await btn("开始检测").click()
    const panel = page.locator(".af-panel")
    const alert = panel.getByRole("alert")
    await panel.getByRole("button",{name:/去除 AI 味.*95 处/}).click()
    assert.match(await panel.locator("footer").innerText(),/预计 9 次请求/)
    assert.deepEqual(await calls(),[[]])
    await btn("生成改稿").click()
    await btn("看改稿").or(alert).first().waitFor()
    const log = await calls()
    assert.equal(log.length,10,"首次检测和九批改稿各发一次")
    assert.deepEqual(log.slice(1).flat(),sentences.map((_,i)=>i))
    assert.ok(log[7].includes(conflict),"数字冲突应出现在第七批")
    assert.ok(await btn("看改稿").isVisible(),"其他改稿未进入对照："+(await alert.allTextContents()).join(""))
    assert.ok(await btn("采用改稿（94 处）").isEnabled())
    assert.equal(await page.locator(".af-pair[data-draft]").count(),94)
    await btn("加载更多").click()
    const cards = panel.locator(".af-issue")
    const card = cards.nth(conflict)
    assert.equal(await cards.count(),95)
    assert.match(await card.innerText(),/数字/)
    assert.ok(await card.getByRole("checkbox").isDisabled())
    assert.ok(!await card.getByRole("checkbox").isChecked())
    assert.equal(await card.getByRole("combobox").count(),0)
    assert.equal(await cards.last().locator("blockquote").textContent(),drafts.at(-1))
    await btn("仅重试未改项（1 处）").click()
    assert.deepEqual(await panel.locator(".af-summary .af-no").allTextContents(),[String(conflict+1)])
    assert.match(await panel.locator("footer").innerText(),/预计 1 次请求/)
    assert.deepEqual(await calls(),log)
    await btn("生成改稿").click()
    const apply = btn("采用改稿（95 处）")
    await apply.waitFor()
    assert.deepEqual(await calls(),[...log,[conflict]])
    if (await btn("加载更多").isVisible()) await btn("加载更多").click()
    assert.equal(await card.locator("blockquote").textContent(),drafts[conflict])
    assert.ok(await card.getByRole("checkbox").isChecked())
    assert.equal(await page.locator(".af-pair[data-draft]").count(),95)

    // A separately confirmed refinement must not replace the corrected version.
    await card.getByRole("button",{name:"继续优化"}).click()
    const preference = page.getByRole("dialog").locator("textarea")
    const deep = btn("叙事深改（实验）")
    await preference.fill("文".repeat(1996))
    assert.ok(await deep.isDisabled())
    assert.equal((await preference.inputValue()).length,1996)
    await preference.fill("文".repeat(1995))
    await deep.click()
    assert.equal(await preference.inputValue(),"叙事深改\n"+"文".repeat(1995))
    await preference.fill("保留原来的视角")
    await deep.click()
    assert.ok(await deep.isDisabled())
    assert.equal(await preference.inputValue(),"叙事深改\n保留原来的视角")
    await page.getByRole("dialog").getByRole("button",{name:"取消"}).click()
    await card.getByRole("button",{name:"继续优化"}).click()
    assert.equal(await preference.inputValue(),"")
    await deep.click()
    await btn("更贴近原文").click()
    assert.equal(await preference.inputValue(),"叙事深改\n更贴近原文")
    assert.deepEqual(await calls(),[...log,[conflict]])
    await btn("生成新版本").click()
    await alert.waitFor()
    assert.match(await alert.innerText(),/数字/)
    assert.equal(await card.locator("blockquote").textContent(),drafts[conflict])
    assert.ok(await card.getByRole("checkbox").isChecked())
    await card.getByRole("combobox",{name:"改稿版本"}).click()
    await page.getByRole("option",{name:"第 1 版",exact:true}).waitFor()
    assert.equal(await page.getByRole("option").count(),1)
    await page.getByRole("option",{name:"第 1 版",exact:true}).click()
    await page.getByRole("option").first().waitFor({state:"hidden"})
    await apply.click()
    const undo = panel.getByRole("button",{name:"撤销"})
    await undo.waitFor()
    await page.getByText(drafts.join(""),{exact:false}).first().waitFor()
    await undo.click()
    await undo.waitFor({state:"hidden"})
    await page.getByText(source,{exact:false}).first().waitFor()
    assert.deepEqual(await calls(),[...log,[conflict],[conflict]])
  } finally {
    await app.close()
    await rm(base,{recursive:true,force:true})
  }
})
