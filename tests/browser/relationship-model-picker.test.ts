import assert from "node:assert/strict"
import test from "node:test"
import { expect } from "@playwright/test"
import { bundle, scenario, useBrowser } from "../helpers/markdown-live-fixture"

const built = bundle("relationship-model-picker", String.raw`
import { ModelPicker } from './src/components/chat/ModelPicker'
import { useChatModels } from './src/components/chat/use-chat-models'
import { LabelSyncDialog, LabelSyncStatus } from './src/components/content/character-relations/LabelSyncDialog'
import { useChatStore } from './src/stores/chat'
const levels=[{value:'default',label:'默认'},{value:'low',label:'低'},{value:'high',label:'高'}]
f.models=['初稿','审校','本机'].map((name,i)=>({
  ...f.models[0],id:'m'+i,name,provider:i===2?'custom':'openai',
  contextWindow:i===2?32000:128000,thinkingEfforts:i===2?[]:levels,
}))
useChatStore.setState({
  accountId:'local-author',conversationId:'c1',modelChoice:{modelId:'m1',effort:'low'},modelEffortMemory:{m1:'low'},
})
f.chat=()=>{const {modelChoice,modelEffortMemory,lastModelChoice}=useChatStore.getState();return {modelChoice,modelEffortMemory,lastModelChoice}}
f.confirmed=[]
f.settings=[]
window.addEventListener('desktop:settings',event=>f.settings.push(event.detail))
f.routes.push((method,path)=>path==='/api/models'?Response.json({defaultModelId:f.defaultId,models:f.models}):undefined)
function View() {
  const {data,isLoading}=useChatModels()
  const [open,setOpen]=React.useState(false)
  const [changes,setChanges]=React.useState(f.changes||[])
  const [locked,setLocked]=React.useState(false)
  f.lock=setLocked
  const sync={blocked:[],changedGroups:[],models:data?.models??[],defaultId:data?.defaultModelId,loading:isLoading,
    modelReady:id=>id!==f.blocked,failed:!!f.failed,
    self:{id:'a',name:'小满'},existing:2,total:3,missing:1,invalid:0,issues:f.issues||[],open,changes,locked,
    running:!!f.running,processed:f.running?1:3,status:f.status||'',busy:new Set(),close:()=>setOpen(false),ask:f.running?undefined:()=>setOpen(true),
    start:choice=>{f.confirmed.push(choice);setOpen(false)},
    undo:index=>setChanges(list=>list.map((row,i)=>index===undefined?{...row,undone:list.some(r=>!r.undone)}:i===index?{...row,undone:!row.undone}:row)),
  }
  return <><div id="chat" style={{display:"flex",justifyContent:"center"}}><ModelPicker/></div>
    <LabelSyncStatus sync={sync}/>{open&&<LabelSyncDialog sync={sync}/>}</>
}
f.mount=()=>f.render(<View/>)
`)
useBrowser()

const base = {
  mount: "f.mount()",
  ready: "document.querySelector('#chat')?.textContent.includes('审校')",
  allowRequests: /\/brands\/models\/openai\.svg$/,
}
const chooser = "选择模型与思考强度"

test("聊天与同步共享目录和强度菜单，同步选择不影响会话、档位记忆或默认模型", () =>
  scenario(built, { ...base, setup: "f.defaultId='m0'" }, async ({ page, ev }) => {
    const chat = page.locator("#chat").getByRole("button", { name: chooser })
    const rows = page.locator('.ui-menu[data-slot="dropdown-menu-content"] .ui-menu-item')
    const catalog = () => rows.evaluateAll(items => items.map(el => [
      el.textContent, el.querySelector('[data-provider-logo]')?.getAttribute('data-provider-logo') ?? null,
    ]))
    const sub = page.locator('.ui-menu[data-submenu="true"]')
    await chat.click()
    await expect(rows).toHaveCount(4)
    const models = await catalog()
    assert.deepEqual(models, [["初稿", "openai"], ["审校", "openai"], ["本机32K", "custom"], ["管理模型", null]])
    await rows.nth(1).hover()
    await expect(sub).toContainText("思考强度 · 上下文 128K")
    const levels = await sub.innerText()
    await sub.getByText("低", { exact: true }).click()
    await expect(rows).toHaveCount(0)
    await page.waitForFunction("f.requests.some(r=>r.method==='PATCH')")
    const patches = await ev<unknown[]>("f.requests.filter(r=>r.method==='PATCH')")
    assert.equal(patches.length, 1)
    const chatState = await ev("f.chat()")
    assert.deepEqual(await ev("f.chat().modelChoice"), { modelId: "m1", effort: "low" })
    await page.getByRole("button", { name: "同步关系", exact: true }).click()
    const dialog = page.getByRole("dialog", { name: "同步人物关系？" })
    const picker = dialog.getByRole("button", { name: chooser })
    await expect(picker).toHaveText("初稿")
    await expect(dialog).toContainText("同步会消耗所选模型的 Token")
    await picker.click()
    await expect(rows).toHaveCount(4)
    assert.deepEqual(await catalog(), models)
    await page.keyboard.press("Escape")
    await expect(rows).toHaveCount(0)
    await expect(dialog).toBeVisible()
    await picker.click()
    await rows.nth(2).click()
    await expect(picker).toHaveText("本机")
    await picker.click()
    await rows.nth(1).click()
    await expect(picker).toHaveText("审校")
    await picker.click()
    await rows.nth(1).hover()
    await expect(sub).toBeVisible()
    assert.equal(await sub.innerText(), levels)
    await sub.getByText("高", { exact: true }).click()
    await expect(picker).toHaveText("审校 · 高")
    assert.deepEqual(await ev("f.confirmed"), [])
    await dialog.getByText("开始同步").click()
    await expect(dialog).toHaveCount(0)
    assert.deepEqual(await ev("f.confirmed"), [{ modelId: "m1", effort: "high" }])
    assert.deepEqual(await ev("f.chat()"), chatState)
    assert.deepEqual(await ev("f.requests.filter(r=>r.method==='PATCH')"), patches)
    assert.equal(await ev("f.requests.filter(r=>r.path==='/api/models').length"), 1)
    await page.getByText("同步关系", { exact: true }).click()
    await expect(picker).toHaveText("初稿")
  }))

test("菜单关闭不提交，已选模型失效后不会替换为唯一模型，点外关闭弹窗", () =>
  scenario(built, {
    ...base, setup: "f.defaultId='m0'; f.blocked='m2'; f.failed=true; f.status='同步失败'",
    viewport: {width: 360, height: 600},
  }, async ({ page, ev }) => {
    await page.getByText("同步关系", { exact: true }).click()
    const dialog = page.getByRole("dialog", { name: "同步人物关系？" })
    const picker = dialog.getByRole("button", { name: chooser })
    const menu = page.locator('[data-slot="dropdown-menu-content"]')
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth))
    await picker.click()
    await menu.getByText("审校").hover()
    const sub = page.locator('[data-slot="dropdown-menu-sub-content"]')
    await expect(sub).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(sub).toHaveCount(0)
    await expect(dialog).toBeVisible()
    if (await menu.count()) await page.keyboard.press("Escape")
    await expect(menu).toHaveCount(0)
    await picker.click()
    await menu.getByText("本机").click()
    await expect(picker).toHaveText("本机")
    await expect(dialog.getByText("开始同步")).toBeDisabled()
    await expect(dialog).toContainText("失效")
    await ev("f.client.setQueryData(['chat-models'],{defaultModelId:'m0',models:f.models.slice(0,1)})")
    await expect(picker).toHaveText("模型已失效")
    await expect(dialog.getByText("开始同步")).toBeDisabled()
    await page.mouse.click(2, 2)
    await expect(dialog).toHaveCount(0)
    await expect(page.locator('[role=status] .lucide-circle-alert')).toHaveCount(1)
    assert.deepEqual(await ev("f.confirmed"), [])
  }))

test("同步时实际核对进度替代启动按钮，尊重减少动态效果", () =>
  scenario(built, { ...base, setup: "f.running=true; f.status='正在查找新关系 · 1 / 3 位人物'" }, async ({ page }) => {
    const progress = page.getByRole("progressbar", { name: "关系核对进度" })
    await expect(progress).toHaveAttribute("value", "1")
    await expect(progress).toHaveAttribute("max", "3")
    await expect(page.getByRole("button", { name: "同步关系", exact: true })).toHaveCount(0)
    await page.emulateMedia({ reducedMotion: "reduce" })
    await expect(page.locator(".rel-sync-spinner")).toHaveCSS("animation-name", "none")
  }))

for (const count of [0, 1, 3]) {
  test("没有默认项时仅有唯一模型才能预选，管理入口关闭同步框，目录数 " + count, () =>
    scenario(built, { ...base, setup: "f.defaultId=null; f.models.length=" + count, ready: "f.client.getQueryData(['chat-models'])" },
      async ({ page, ev }) => {
        await page.getByText("同步关系", { exact: true }).click()
        const modal = page.getByRole("dialog")
        const select = modal.getByRole("button", { name: chooser })
        await expect(select).toHaveText(count === 1 ? "初稿" : "选择模型")
        if (count === 1) await expect(modal.getByText("开始同步")).toBeEnabled()
        else await expect(modal.getByText("开始同步")).toBeDisabled()
        if (!count) await expect(modal).toContainText("添加或启用文本模型")
        await select.click()
        await page.getByText("管理模型", { exact: true }).click()
        await expect(modal).toHaveCount(0)
        assert.deepEqual(await ev("f.settings"), ["models"])
        assert.deepEqual(await ev("f.confirmed"), [])
      }))
}

test("窄窗显示变更方向、前后值、出处和失败原因，单项和整批操作可锁定", () =>
  scenario(built, {
    ...base, viewport: { width: 360, height: 600 },
    setup: `f.status='已核对 2 位人物，1 位未完成'
      f.issues=['缺少依据，已保留原记录。']
      f.changes=[
        {from:'小满',to:'既白',peerName:'既白',side:'out',kind:'更新关系',before:{name:'对手',description:'彼此切磋。'},after:{name:'盟友',description:'双方结盟。'},source:'第十章',undone:false},
        {from:'阿川',to:'小满',peerName:'阿川',side:'in',kind:'补对方记录',after:{name:'旧友',description:'十年前相识。'},source:'阿川的介绍',undone:false}
      ]`,
  }, async ({ page, ev }) => {
    await page.getByText("查看变更").click()
    const modal = page.getByRole("dialog", { name: "同步变更" })
    for (const value of ["小满 → 既白", "阿川 → 小满", "对手", "盟友", "彼此切磋。", "双方结盟。", "第十章", "缺少依据"]) {
      await expect(modal).toContainText(value)
    }
    assert.ok(await modal.evaluate(el => el.clientWidth >= el.scrollWidth))
    const action = (name: string) => modal.getByRole("button", { name: new RegExp("^" + name) })
    await action("撤销").first().click()
    await expect(action("恢复")).toHaveCount(1)
    await action("全部撤销").click()
    await expect(action("恢复")).toHaveCount(2)
    await ev("f.lock(true)")
    await expect(action("全部恢复")).toBeDisabled()
    await expect(action("恢复").first()).toBeDisabled()
    await ev("f.lock(false)")
    await action("全部恢复").click()
    await expect(action("撤销")).toHaveCount(2)
    await action("返回图谱").click()
    await expect(modal).toHaveCount(0)
    await page.getByText("查看变更").click()
    await page.keyboard.press("Escape")
    await expect(modal).toHaveCount(0)
  }))
