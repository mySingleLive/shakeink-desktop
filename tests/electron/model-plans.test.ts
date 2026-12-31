import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { execFileSync } from "node:child_process"
import { _electron as electron } from "playwright-core"
import { expect } from "@playwright/test"

// No real provider request. A disposable, local key exercises Electron safeStorage.
test("P5 套餐配置在本机独立保存，重开后切换普通 API 不携带原密钥", { timeout: 180_000 }, async () => {
  const base = await realpath(await mkdtemp(join(tmpdir(),"shakeink-plans-")))
  const root = join(base,"data")
  try {
    execFileSync(process.execPath,["--import","tsx","scripts/seed-electron-fixture.ts",base])
    const app = await electron.launch({args:[resolve(".")],env:{...process.env,SHAKEINK_TEST_ROOT:root},timeout:60_000})
    try {
      const page = await app.firstWindow()
      page.setDefaultTimeout(12_000)
      const btn = (name:string) => page.getByRole("button",{name,exact:true})
      await page.locator(".workspace-sidebar").first().waitFor({timeout:60_000})
      if (await btn("暂不配置").isVisible()) await btn("暂不配置").click()
      await page.getByRole("button",{name:/账号菜单/}).click()
      await page.getByRole("menuitem",{name:"设置",exact:true}).click()
      await btn("模型").click()
      await btn("添加文本模型").click()
      const dialog = page.getByRole("dialog",{name:"配置模型",exact:true})
      const choose = async (label:string,pattern:string) => {
        await dialog.getByLabel(label,{exact:true}).click()
        await page.getByRole("option").filter({hasText:pattern}).first().click()
      }
      await choose("供应商","月之暗面")
      await expect(btn("普通 API")).toHaveAttribute("aria-pressed","true")
      await choose("可用模型","kimi-k3.2-flash")
      await btn("Kimi Code").click()
      await expect(dialog).toContainText("api.kimi.com")
      await expect(btn("刷新模型列表")).toHaveCount(0)
      await choose("可用模型","Kimi K3.2 Flash")
      const field = dialog.getByLabel("API Key",{exact:true})
      const placeholder = "offline-plan-fixture"
      await field.fill(placeholder)
      await btn("保存模型").click()
      await expect(dialog).not.toBeVisible()
      const state = await page.evaluate(()=>window.desktop!.bootstrap())
      const model = state.models.at(-1)!
      assert.equal(model.modelId,"k3.2-flash")
      assert.equal(model.endpoint,"https://api.kimi.com/coding/v1")
      assert.equal(model.defaultThinking,"high")
      assert.equal(state.settings.agent.textModelId,null)
      assert.ok(!JSON.stringify(state).includes(placeholder))
      assert.ok(!(await readFile(join(root,"state.json"),"utf8")).includes(placeholder))
      await btn("编辑模型 "+model.name).click()
      await expect(btn("Kimi Code")).toHaveAttribute("aria-pressed","true")
      await expect(field).toHaveValue(placeholder)
      await btn("普通 API").click()
      await expect(field).toHaveValue("")
      await expect(dialog).toContainText("api.moonshot.cn")
      await expect(dialog.getByLabel("可用模型",{exact:true})).toContainText("请选择可用模型")
      await btn("取消").click()
      assert.deepEqual((await page.evaluate(()=>window.desktop!.bootstrap())).models,state.models)
    } finally {await app.close()}
  } finally {await rm(base,{recursive:true,force:true})}
})

test("P1/P5 首次引导中逐一切换供应商套餐，验证目录和短窗口操作区", {timeout:180_000}, async()=>{
  const root = await realpath(await mkdtemp(join(tmpdir(),"shakeink-plan-start-")))
  try {
    const app = await electron.launch({args:[resolve(".")],env:{...process.env,SHAKEINK_TEST_ROOT:root},timeout:60_000})
    try {
      const page=await app.firstWindow()
      const dialog=(name:string)=>page.getByRole("dialog",{name,exact:true})
      const step=(name:string)=>dialog(name).getByRole("button",{name:"继续",exact:true})
      await step("选择主题").click({timeout:60_000})
      await dialog("填写用户信息").getByLabel("笔名",{exact:true}).fill("测试")
      await step("填写用户信息").click()
      const setup=dialog("配置文本模型")
      const button=(name:string)=>setup.getByRole("button",{name,exact:true})
      const choose=async(label:string,value:string)=>{
        await setup.getByLabel(label,{exact:true}).click()
        await page.getByRole("option").filter({hasText:value}).first().click()
      }
      await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(800,600))
      for(const [provider,method,id] of [
        ["阿里巴巴","Token Plan","qwen3.8-flash"],["阿里巴巴","Coding Plan","qwen3.7-plus"],
        ["火山引擎","Coding Plan","ark-code-latest"],["智谱","GLM Coding Plan","glm-5.4"],
        ["腾讯","Token Plan","hy4-flash"],["Xiaomi","Token Plan","mimo-v2.6-flash"],
        ["MiniMax","M Plan","MiniMax-M4"],["月之暗面","Kimi Code","k3.2-flash"],
      ]) {
        if(!(await setup.getByLabel("供应商",{exact:true}).textContent())?.includes(provider)) await choose("供应商",provider)
        await button(method).click()
        await choose("可用模型",id)
        await expect(button("继续")).toBeInViewport()
        await expect(button("测试连接")).toBeInViewport()
        await expect(button("刷新模型列表")).toHaveCount(0)
      }
      await setup.getByLabel("API Key",{exact:true}).fill("onboarding-plan-fixture")
      await button("继续").click()
      await expect(dialog("要配置文生图模型吗？")).toBeVisible()
      const state=await page.evaluate(()=>window.desktop!.bootstrap())
      assert.equal(state.models.length,1)
      assert.equal(state.models[0].modelId,"k3.2-flash")
      assert.equal(state.models[0].id,state.settings.agent.textModelId)
    } finally {await app.close()}
  } finally {await rm(root,{recursive:true,force:true})}
})
