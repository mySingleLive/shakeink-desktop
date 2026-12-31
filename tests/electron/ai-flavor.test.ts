import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtemp, realpath, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { test } from "node:test"
import { _electron as electron } from "playwright-core"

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
    await page.keyboard.insertText("谷里下雨。心中涌起一股难以言喻的恐惧。天黑了。这一刻，他终于明白了什么叫作真正的告别。")
    await btn("AI 味").hover()
    assert.equal(await page.locator(".af-panel").count(),0)
    await btn("AI 味").click()
    await page.getByText("AI 率待测",{exact:true}).waitFor()
    await page.getByText("上下文精读",{exact:true}).click()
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
    await page.getByText("本机检查",{exact:true}).click()
    await btn("开始检测").click()
    const cards = page.locator(".af-issue")
    await cards.nth(1).waitFor()
    if (process.env.SHAKEINK_FLAVOR_EVIDENCE) await page.locator(".ai-flavor-layout:visible").first().screenshot({
      scale:"css",animations:"disabled",path:join(process.env.SHAKEINK_FLAVOR_EVIDENCE,"local.png")})
    const rate = await page.locator(".af-rate").innerText()
    const check = cards.nth(1).getByRole("checkbox")
    await cards.nth(1).locator("blockquote").click()
    assert.equal(await cards.nth(1).getAttribute("data-active"),"true")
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

    // Only this temporary app gets the IPC reply fixture. The real service
    // and network adapter are tested independently without credentials.
    await app.evaluate(({ipcMain})=>{
      const gateway = "fixture.example"
      const revision = "test-revision"
      let visits = 0
      ipcMain.removeHandler("desktop:zhuque")
      ipcMain.handle("desktop:zhuque", (_event,input)=>{
        const status = {gateway,revision,state:"available"}
        if (input.type==="status") return {ok:true,status}
        if (input.type!=="detect" || input.revision!==revision || !input.text.includes("新") ||
          Object.keys(input).sort().join(",")!=="id,revision,text,type") return {ok:false,error:"范围错误"}
        const segments = [
          {start:0,end:2,label:1,confidence:95},
          {start:2,end:5,label:2,confidence:62},
          {start:5,end:input.text.length,label:0,confidence:3},
        ]
        if (++visits===1) segments.pop()
        return {ok:true,status,segments}
      })
    })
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
  const ids = JSON.parse(execFileSync(process.execPath,["--import","tsx","scripts/seed-electron-fixture.ts",base,"--with-model"],{encoding:"utf8"}).trim().split("\n").at(-1)!)
  const app = await electron.launch({ args:[resolve(".")], env:{...process.env,SHAKEINK_TEST_ROOT:join(base,"data")},timeout:60000 })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(18000)
    const sidebar = page.locator(".workspace-sidebar").first()
    await sidebar.waitFor({timeout:60000})
    const btn = (name:string) => page.getByRole("button",{name,exact:true})
    for (const title of ["暂不配置","跳过"]) if (await btn(title).first().isVisible()) await btn(title).first().click()
    const source = "河岸上空无一人。渡船停得很稳。她觉得有点奇怪。"
    await page.evaluate(async ({ids,source})=>{
      const path = `/api/novels/${ids.novelId}/chapters/${ids.chapterId}`
      const {chapter} = await (await fetch(path)).json()
      const saved = await fetch(path,{method:"PATCH",headers:{"content-type":"application/json"},
        body:JSON.stringify({content:source,expectedVersion:chapter.version,operationId:crypto.randomUUID()})})
      if (!saved.ok) throw new Error("测试前置正文未保存，状态 "+saved.status)
      // Exercise the real offline dispatcher before supplying test model output.
      const {defaultModelId:modelId} = await (await fetch("/api/models")).json()
      const endpoint = "/api/novels/"+ids.novelId+"/ai-flavor"
      for (const [kind,field,expected] of [["foreshadow","note",400],["chapter","content",428]] as const) {
        const result = await fetch(endpoint,{method:"POST",headers:{"content-type":"application/json"},
          body:JSON.stringify({task:"read",kind,modelId,authRevision:1,effort:null,fields:[{field,label:"测试",text:source}]})})
        if (result.status!==expected) throw new Error(kind+" 应拒绝请求 "+expected+"，实际 "+result.status)
      }
      const send = window.fetch.bind(window)
      const log:string[]=[]
      Object.assign(window,{requestLog:log})
      window.fetch = async (url,init) => {
        if (typeof url !== "string" || !url.endsWith("/ai-flavor")) return send(url,init)
        const body = JSON.parse(String(init?.body))
        const {authRevision,fields,items} = body
        if (authRevision !== 1) return Response.json({error:"模型配置没有绑定"},{status:409})
        log.push(body.task)
        if (body.task==="read") {
          if (fields.length!==1 || fields[0].text!==source || body.chapterId!==ids.chapterId || body.compareDrafts!==true) throw new Error("范围错误")
          if (log.length>=5) return Response.json({authRevision,issues:[],reading:{groups:3,uncertain:log.length===5 ? 2 : 0},
            ...(log.length===6 && {chapterSource:{adoptions:1,exact:true}})})
          if (log.length>1) {
            await new Promise<void>(done => Object.assign(window,{finishReading:done}))
            return Response.json({authRevision,issues:[]})
          }
          const note = {field:fields[0].field,title:"旁白解释",reason:"线索已经出现",hint:"删掉重复解释"}
          return Response.json({authRevision,chapterSource:{adoptions:2,exact:false,matchedChars:20},
            issues:[{...note,quote:"渡船停得很稳。"},{...note,quote:"她觉得有点奇怪。"}]})
        }
        if ("chapterId" in body || "compareDrafts" in body) throw new Error("改稿不应请求采用记录")
        if (items.length!==1 || items[0].quote!=="她觉得有点奇怪。") throw new Error("越界")
        const {current,id,instruction} = items[0]
        if (current && (current!=="她停下脚。" || instruction!=="收紧")) throw new Error("未沿用当前版本")
        return Response.json({authRevision,items:[{id,text:current?"她停步。":"她停下脚。"}]})
      }
    },{ids,source})
    const calls = () => page.evaluate(()=>(window as unknown as {requestLog:string[]}).requestLog)
    await sidebar.getByRole("tab",{name:"正文",exact:true}).click()
    for (const group of await sidebar.locator('.nav-group-toggle[aria-expanded="false"]').all()) await group.press("Enter")
    await sidebar.getByText(/外观测试章/).first().click()
    await btn("进入全屏").click()
    await btn("AI 味").click()
    await page.getByText("上下文精读",{exact:true}).click()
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
    if (process.env.SHAKEINK_FLAVOR_EVIDENCE) await page.locator(".ai-flavor-layout:visible").first().screenshot({
      scale:"css",animations:"disabled",path:join(process.env.SHAKEINK_FLAVOR_EVIDENCE,"report.png")})
    await cards.first().getByRole("checkbox").click()
    await page.locator(".af-panel").getByRole("button",{name:/去除 AI 味/}).click()
    assert.deepEqual(await calls(),["read"])
    await btn("生成改稿").click()
    const pair = page.locator(".af-pair")
    await pair.waitFor()
    if (process.env.SHAKEINK_FLAVOR_EVIDENCE) await page.locator(".ai-flavor-layout:visible").first().screenshot({
      scale:"css",animations:"disabled",path:join(process.env.SHAKEINK_FLAVOR_EVIDENCE,"compare.png")})
    assert.equal(await pair.count(),1)
    assert.match(await pair.innerText(),/她觉得有点奇怪。.*她停下脚。/s)
    await btn("看原文").click()
    await pair.waitFor({state:"hidden"})
    await page.locator(".af-reading").getByText(source,{exact:true}).waitFor()
    await btn("看改稿").click()
    await pair.waitFor()
    await cards.first().getByRole("checkbox").click()
    await pair.waitFor({state:"hidden"})
    await cards.first().getByRole("checkbox").click()
    await pair.waitFor()
    await btn("继续优化").click()
    await page.getByRole("dialog").locator("textarea").fill("收紧")
    await btn("生成新版本").click()
    await pair.getByText("她停步。",{exact:false}).waitFor()
    assert.deepEqual(await calls(),["read","rewrite","rewrite"])
    await page.getByRole("combobox",{name:"改稿版本"}).click()
    await page.getByRole("option",{name:"第 1 版",exact:true}).click()
    assert.match(await pair.innerText(),/她停下脚。/)
    await page.getByRole("combobox",{name:"改稿版本"}).click()
    await page.getByRole("option",{name:"第 2 版",exact:true}).click()
    await page.locator(".af-panel").getByRole("button",{name:/采用改稿/}).click()
    const undo = page.locator(".af-panel").getByRole("button",{name:"撤销"})
    await undo.waitFor()
    await page.getByText("渡船停得很稳。她停步。",{exact:false}).first().waitFor()
    await undo.click()
    await undo.waitFor({state:"hidden"})
    await page.getByText(source,{exact:false}).first().waitFor()
    assert.deepEqual(await calls(),["read","rewrite","rewrite"])
    await btn("开始检测").click()
    await btn("停止").waitFor()
    await btn("AI 味").click()
    await btn("AI 味").click()
    await btn("停止").click()
    await page.getByText("本机检查",{exact:true}).click()
    await btn("开始检测").click()
    await page.evaluate(()=>(window as unknown as {finishReading:()=>void}).finishReading())
    await page.getByText("AI 率暂不可用",{exact:true}).waitFor()
    assert.equal(await page.locator(".af-mark").count(),0)
    assert.deepEqual(await calls(),["read","rewrite","rewrite","read"])

    await btn("重新检测").click()
    await page.getByText("上下文精读",{exact:true}).click()
    await btn("开始检测").click()
    await page.locator(".af-panel").getByText(/3 组中有 2 组依据不足/).waitFor()
    assert.equal(await page.locator(".af-rate,.af-mark").count(),0)
    assert.doesNotMatch(await page.locator(".af-panel").innerText(), /0%|项目记录/)
    await btn("重新检测").click()
    await btn("开始检测").click()
    await page.locator(".af-rate").getByText("0%",{exact:true}).waitFor()
    assert.match(await page.locator(".af-panel").innerText(),/本章曾采用 AI 写手候选稿 1 次。本次正文与其中一稿一致/)
    assert.match(await page.locator(".af-panel").innerText(),/没有标记.*无法判断.*AI 生成/)
    assert.equal((await calls()).length,6)
  } finally {
    await app.close()
    await rm(base,{recursive:true,force:true})
  }
})
