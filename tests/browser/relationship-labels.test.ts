import test from "node:test"
import assert from "node:assert/strict"
import { expect } from "@playwright/test"
import type { Page } from "playwright-core"
import { bundle, scenario, useBrowser } from "../helpers/markdown-live-fixture"

const built = bundle(
  "relationship-labels",
  String.raw`
import { useQuery } from '@tanstack/react-query'
import { Relationships } from './src/components/content/character-relations/Relationships'
import { useCharacterDrafts } from './src/components/content/character-relations/staging'
import { useStagedChangesStore } from './src/stores/staged-changes'
import { useChatStore } from './src/stores/chat'
import { useTabsStore } from './src/stores/tabs'
import { ModelPicker } from './src/components/chat/ModelPicker'
const person=(id,name,relationships=[])=>({id,name,relationships,novelId:'n',version:1,roleType:'SUPPORTING',bio:'私密资料'})
f.people=[person('a','小满',[{target:'老白',characterId:'b',description:'小满拜入老白门下。'}]),person('b','老白')]
f.person=person
f.catalog={models:[],defaultModelId:null}
f.configure=(id='m1',disabled=false)=>{
  const b=useDesktopStore.getState().bootstrap
  const models=['m1','m2','image','disabled'].map(id=>({
    id,name:'模型'+id,modelId:'model-'+id,authRevision:id==='m2'?3:1,kind:id==='image'?'IMAGE':'TEXT',
    enabled:id!=='disabled'&&!(disabled&&id==='m2'),provider:'custom',contextWindow:128000,
    thinkingLevels:id==='m2'?['default','high']:[],defaultThinking:'default'
  }))
  useDesktopStore.setState({bootstrap:{...b,models,settings:{...b.settings,agent:{...b.settings.agent,textModelId:id}}}})
  f.catalog={defaultModelId:id,models:models.filter(m=>m.enabled&&m.kind==='TEXT').map(m=>({
    id:m.id,modelId:m.modelId,name:m.name,provider:m.provider,tier:'NORMAL',free:false,contextWindow:m.contextWindow,
    thinkingEfforts:m.thinkingLevels.map(value=>({value,label:value==='high'?'高':'默认'}))
  }))}
  f.client?.setQueryData(['chat-models'],f.catalog)
}
f.chatState=()=>{const {modelChoice,modelEffortMemory}=useChatStore.getState();return {modelChoice,modelEffortMemory}}
f.defaultModel=()=>useDesktopStore.getState().bootstrap.settings.agent.textModelId
f.activate=id=>useTabsStore.setState({activeTabId:'character:'+id})
f.changeAccount=()=>useChatStore.setState({accountId:'other'})
f.stage=()=>useStagedChangesStore.getState().batches['character:a']
f.revert=()=>useStagedChangesStore.getState().revert('character:a')
f.calls=[]; f.commits=[]
f.routes.push(async(method,path,body)=>{
  if(path==='/api/models')return Response.json(f.catalog)
  if(path!='/api/novels/n/characters/assist')return
  if(body?.kind==='relationshipCommit'){
    f.commits.push(body)
    if(f.rejectSave)return Response.json({error:'版本冲突'},{status:409})
    const characters=body.changes.map(c=>{
      const p=f.people.find(p=>p.id===c.id)
      if(!p||p.version!==c.expectedVersion)throw Error('错误的保存版本')
      return {id:p.id,relationships:c.relationships,version:p.version+Number(JSON.stringify(p.relationships.map(r=>[r.characterId??null,r.target,r.description]))!==JSON.stringify(c.relationships.map(r=>[r.characterId??null,r.target,r.description])))}
    })
    f.people=f.people.map(p=>({...p,...characters.find(c=>c.id===p.id)}))
    return Response.json({characters})
  }
  f.calls.push(body)
  if(body?.kind!=='relationshipSync'||body.selfId!=='a'||!body.peers?.length||body.peers.length>4)
    return Response.json({error:'请求范围不正确'},{status:400})
  if(f.delay)await new Promise(r=>f.finish=r)
  if(f.fail)return Response.json({error:"模拟失败"},{status:503})
  if(f.malformed&&f.calls.length===1)return Response.json({error:"结构不合法"},{status:422})
  if(f.answer)return Response.json(f.answer(body))
  const changes=[]
  body.peers.forEach(({sets},peer)=>sets.forEach((set,slot)=>{
    for(const side of ['out','in']){
      const field=set[side]
      if(!field||field.name.trim()||!field.description.trim()||(f.unclear&&peer===0&&f.calls.length===1))continue
      changes.push({peer,slot,side,name:side==='out'?'徒弟':'师父',description:field.description,source:'关系介绍'})
    }
  }))
  return Response.json({changes:changes.reverse(),failed:[]})
})
function View({id,locked}) {
 const [readonly,set]=React.useState(locked)
 f.lock=()=>set(true)
 const {data}=useQuery({queryKey:['characters','n'],initialData:()=>({characters:f.people}),enabled:false})
 const characters=useCharacterDrafts('n',data.characters)
 return <Relationships novelId="n" selfId={id} savedCharacters={data.characters} characters={characters} readOnly={readonly} flush={async()=>{}}/>
}
f.mount=(locked=false,both=false)=>f.render(<>{f.chat&&<div id="chat"><ModelPicker/></div>}<View id="a" locked={locked}/>{both&&<View id="b" locked={locked}/>}</>,{width:960,height:790})
`
)
useBrowser()
const ready = "!!document.querySelector('[data-graph-node]')"
const tag = '[data-graph-tag="徒弟"]'
const dialog = (page: Page) => page.getByRole("dialog", { name: "同步人物关系？" })
const start = (page: Page) => dialog(page).getByRole("button", { name: "开始同步" }).click()
const ask = (page: Page) => page.locator(".crg header").getByRole("button", { name: "同步关系", exact: true }).click()
const model = (page: Page) => dialog(page).getByRole("button", { name: "选择模型与思考强度" })
const selectModel = async (page: Page, id = "m2") => {
  await model(page).click()
  await page.getByRole("menuitem", { name: new RegExp("模型" + id) }).click()
  await expect(model(page)).toContainText("模型" + id)
}
const changes = (page: Page) => page.getByRole("dialog", { name: "同步变更" })
const busy = "[data-graph-tag] .rel-tag[aria-busy=true]"

test("同步与聊天使用同一菜单目录及档位，调整本次选择不修改聊天、记忆或默认项", () =>
  scenario(
    built,
    {
      ready,
      setup: "f.configure(); f.chat=true; f.people[0].relationships[0].description='**同门** 一起学艺。'",
      mount: "f.mount()",
    },
    async ({ page, ev }) => {
      await expect(dialog(page)).toHaveCount(0)
      const before = await ev("f.chatState()")
      const menuItems = page.getByRole("menuitem")
      const snapshot = () => menuItems.evaluateAll(items => items.map(el => ({
        text: el.textContent, logo: el.querySelector("[data-provider-logo]")?.getAttribute("data-provider-logo"),
      })))
      await page.locator("#chat").getByRole("button", { name: "选择模型与思考强度" }).click()
      await expect(menuItems).toHaveCount(3)
      const chat = await snapshot()
      assert.deepEqual(chat.map(item => item.text), ["模型m1128K", "模型m2", "管理模型"])
      await page.keyboard.press("Escape")
      await expect(menuItems).toHaveCount(0)
      await ask(page)
      await model(page).click()
      await expect(menuItems).toHaveCount(3)
      assert.deepEqual(await snapshot(), chat)
      await page.keyboard.press("Escape")
      await expect(menuItems).toHaveCount(0)
      await expect(dialog(page)).toBeVisible()
      await model(page).click()
      await page.getByRole("menuitem", { name: /模型m2/ }).hover()
      await page.getByRole("menuitem", { name: "高", exact: true }).click()
      await expect(model(page)).toContainText("模型m2 · 高")
      assert.equal(await ev("f.calls.length"), 0)
      await start(page)
      await expect(page.locator(".crg")).toContainText("已核对 1 位人物")
      assert.deepEqual(await ev("f.calls.map(c=>[c.modelId,c.authRevision,c.effort])"), [["m2", 3, "high"]])
      assert.deepEqual(await ev("f.chatState()"), before)
      assert.equal(await ev("f.defaultModel()"), "m1")
      assert.equal(await ev("f.requests.some(r=>r.method==='PATCH')"), false)
    }
  ))

test("首屏立即询问、四种关闭都不发送，展开重开选用非默认模型并显示标签动效", () =>
  scenario(built, { ready, setup: "f.configure(); f.delay=true", mount: "f.mount()" }, async ({ page, ev }) => {
    const modal = dialog(page)
    assert.equal(await modal.count(), 1)
    await expect(modal).toContainText("Token")
    await expect(model(page)).toContainText("模型m1")
    await selectModel(page)
    await page.waitForTimeout(1000)
    await modal.getByText("暂不同步").click()
    await expect(modal).toHaveCount(0)
    await ask(page)
    await page.keyboard.press("Escape")
    await ask(page)
    await modal.locator('[data-slot="dialog-close"]').click()
    await ask(page)
    await page.mouse.click(2, 2)
    await page.getByRole("button", { name: "展开画布" }).click()
    await ask(page)
    await selectModel(page)
    assert.equal(await ev("f.calls.length"), 0)
    await start(page)
    await expect(modal).toHaveCount(0)
    await expect(page.locator(busy)).toHaveText("同步中")
    await expect(page.locator(busy + " svg")).toHaveCount(2)
    await expect(page.locator(busy + " svg").first()).not.toHaveCSS("animation-name", "none")
    await expect(page.locator(".crg[data-expanded]")).toContainText("正在核对 0 / 1 位人物")
    assert.equal(await ev("f.calls[0].kind"), "relationshipSync")
    assert.equal(await ev("f.calls[0].modelId"), "m2")
    assert.equal(await ev("f.calls[0].authRevision"), 3)
    assert.equal(await ev("f.defaultModel()"), "m1")
    await page.emulateMedia({ reducedMotion: "reduce" })
    await expect(page.locator(busy + " svg").first()).toHaveCSS("animation-name", "none")
    await ev("f.finish()")
    await expect(page.locator(tag)).toHaveCount(1)
    await expect(page.locator(busy)).toHaveCount(0)
    await expect(page.locator(".crg[data-expanded]")).toContainText("已核对 1 位人物")
    await expect(page.getByRole("button", { name: "同步关系", exact: true })).toBeEnabled()
  }))
test("双向关系共用一次补名，保留加粗名，跳过空白介绍，重开编辑框可见且无暂存", () =>
  scenario(
    built,
    {
      ready,
      mount: "f.mount(false,true)",
      setup: `f.configure(null); f.activate("a")
      f.people[0].relationships.push({target:"邻居",description:"**旧识** 相识多年。"},{target:"空",description:"   "})
      f.people[1].relationships.push({target:"小满",characterId:"a",description:"老白收下小满。"})`,
    },
    async ({ page, ev }) => {
      await expect(dialog(page)).toHaveCount(1)
      await expect(dialog(page)).toContainText("3 条")
      await expect(dialog(page).getByText("开始同步")).toBeDisabled()
      await selectModel(page)
      await start(page)
      await expect(page.locator(tag)).toHaveCount(2)
      await expect(page.locator('[data-graph-tag="师父"]')).toHaveCount(2)
      await expect(page.locator('[data-graph-tag="旧识"]')).toHaveCount(1)
      await expect(page.locator(".crg").first()).toContainText("已核对 3 位人物")
      await expect(page.locator('[data-graph-tag="本方记录"]')).toHaveCount(1)
      assert.equal(await ev("f.calls.length"), 1)
      assert.deepEqual(await ev("f.calls[0].peers"), [
        { id: "b", name: "老白", sets: [
          { out: { name: "", description: "小满拜入老白门下。" } },
          { in: { name: "", description: "老白收下小满。" } },
        ] },
        { id: null, name: "邻居", sets: [{ out: { name: "旧识", description: "**旧识** 相识多年。" } }] },
        { id: null, name: "空", sets: [{ out: { name: "", description: "   " } }] },
      ])
      assert.equal(await ev('JSON.stringify(f.calls).includes("私密资料")'), false)
      await ev("f.unmount(), f.mount()")
      await expect(dialog(page)).toHaveCount(0)
      await ask(page)
      await expect(dialog(page)).toContainText("1 条")
      await expect(dialog(page).getByText("开始同步")).toBeDisabled()
      await page.keyboard.press("Escape")
      await expect(page.locator(tag)).toHaveCount(1)
      await page.locator(tag).click()
      await expect(page.getByRole("dialog", { name: "关系详情" })).toBeVisible()
      const detail = page.getByRole("dialog").first()
      await expect(detail).toContainText("徒弟")
      await detail.getByRole("button", { name: "编辑", exact: true }).first().click()
      await expect(page.getByLabel("关系名称", { exact: true })).toHaveValue("徒弟")
      await page.getByRole("button", { name: "取消", exact: true }).click()
      await detail.getByText("在列表中查看").click()
      await page.getByPlaceholder("搜索人物、关系或介绍").fill("徒弟")
      await expect(page.locator(".rel-list article")).toHaveCount(1)
      assert.equal(await ev("f.calls.length"), 1)
      assert.equal(await ev("!!f.stage()"), false)
    }
  ))

test("未配置和只读均不生成，模型失败不循环，允许重试", () =>
  scenario(built, { ready, mount: "f.mount()" }, async ({ page, ev }) => {
    await expect(dialog(page)).toContainText("添加或启用文本模型")
    await expect(dialog(page).getByText("开始同步")).toBeDisabled()
    assert.equal(await ev("f.calls.length"), 0)
    await ev("f.unmount(), f.configure(), f.mount(true)")
    await expect(dialog(page)).toHaveCount(0)
    await expect(page.getByText("同步关系", { exact: true })).toHaveCount(0)
    assert.equal(await ev("f.calls.length"), 0)
    await ev("f.unmount(), f.fail=true, f.mount()")
    await start(page)
    await expect(page.locator(".crg")).toContainText("同步失败")
    await page.waitForTimeout(1200)
    assert.equal(await ev("f.calls.length"), 1)
    await ev("f.fail=false")
    await ask(page)
    assert.equal(await ev("f.calls.length"), 1)
    await start(page)
    await expect(page.locator(tag)).toHaveCount(1)
  }))

for (const save of [true, false])
  test("生成过程中编辑，模型不能改动打开的表单，" + (save ? "手填优先" : "取消后恢复补名"), () =>
    scenario(built, { ready, setup: "f.configure(); f.delay=true", mount: "f.mount()" }, async ({ page, ev }) => {
      await start(page)
      await page.waitForFunction("!!f.finish", null, { timeout: 4000 })
      await page.locator('[data-graph-tag="本方记录"]').click()
      await expect(page.getByRole("dialog", { name: "关系详情" })).toBeVisible()
      await page.getByRole("button", { name: "编辑", exact: true }).click()
      const name = page.getByLabel("关系名称", { exact: true })
      await name.fill("学徒")
      await ev("f.delay=false, f.finish()")
      await page.waitForTimeout(200)
      await expect(name).toHaveValue("学徒")
      await page.getByRole("button", { name: save ? "保存修改" : "取消", exact: true }).click()
      await expect(page.locator(save ? '[data-graph-tag="学徒"]' : tag)).toHaveCount(1)
      assert.equal(await ev("f.calls.length"), 1)
    })
  )

test("新建空名关系属于手动草稿，不能用同步绕过发送，撤销移除", () =>
  scenario(
    built,
    {
      ready: "!!document.querySelector('.crg-empty')",
      setup: "f.configure();f.people[0].relationships=[]",
      mount: "f.mount()",
    },
    async ({ page, ev }) => {
      await page.getByText("添加第一段关系").click()
      const addDialog = page.getByRole("dialog")
      await addDialog.getByLabel("关系对象").selectOption("b")
      await addDialog.locator(".cm-content").click()
      await page.keyboard.insertText("拜入老白门下。")
      await addDialog.getByRole("button", { name: "添加关系" }).click()
      await expect(page.locator(".rel-list .rel-tag")).toHaveText("本方记录")
      await expect(dialog(page)).toHaveCount(0)
      assert.equal(await ev("f.calls.length"), 0)
      await page.getByRole("tab", { name: "关系图谱" }).click()
      await expect(dialog(page)).toHaveCount(0)
      await ask(page)
      await expect(dialog(page)).toContainText("手动修改")
      await expect(dialog(page).getByText("开始同步")).toBeDisabled()
      await page.keyboard.press("Escape")
      assert.equal(await ev("f.calls.length"), 0)
      assert.equal(await ev("f.stage().changes[0].request.body.relationships[0].description"), "拜入老白门下。")
      await ev("f.revert()")
      await expect(page.locator("[data-graph-tag]")).toHaveCount(0)
    }
  ))

test("切换账户丢弃在途结果，修改介绍后只接收最新请求", () =>
  scenario(built, { ready, setup: "f.configure(); f.delay=true", mount: "f.mount()" }, async ({ page, ev }) => {
    await start(page)
    await page.waitForFunction("!!f.finish", null, { timeout: 4000 })
    await ev("f.configure(null), f.changeAccount(), f.finish()")
    await page.waitForTimeout(100)
    await expect(page.locator(tag)).toHaveCount(0)
    assert.equal(
      await ev('Object.keys(localStorage).some(k=>k.startsWith("shakeink:relationship-labels:"))'),
      false
    )
    await expect(dialog(page).getByText("开始同步")).toBeDisabled()
    await ev("f.finish=undefined")
    await selectModel(page, "m1")
    await start(page)
    await page.waitForFunction("!!f.finish", null, { timeout: 4000 })
    await page.getByRole("tab", { name: "关系列表" }).click()
    await page.locator(".rel-list .cm-content").click()
    await page.keyboard.press("ControlOrMeta+a")
    await page.keyboard.insertText("新的介绍")
    await ev("f.delay=false, f.finish()")
    await page.waitForTimeout(1150)
    await expect(page.locator(".rel-list .rel-tag")).toHaveText("本方记录")
    assert.equal(await ev("f.calls.length"), 2)
    await page.getByPlaceholder("搜索人物、关系或介绍").focus()
    await page.getByRole("tab", { name: "关系图谱" }).click()
    await expect(dialog(page)).toHaveCount(0)
    await ask(page)
    await expect(dialog(page)).toContainText("手动修改")
    await expect(dialog(page).getByText("开始同步")).toBeDisabled()
    assert.equal(await ev("f.calls.length"), 2)
  }))

test("大图每批四人串行，单项无据不影响后续批次，再次确认重新核对所有有效人物", () =>
  scenario(
    built,
    {
      ready,
      mount: "f.mount()",
      setup: `f.configure(); f.unclear=true; f.delay=true
    f.people[0].relationships.push({target:'旧版',description:'长'.repeat(501)})
    for(let i=0;i<6;i++) f.people[0].relationships.push({target:'未建档'+i,description:'甲负责教授课程。'})`,
    },
    async ({ page, ev }) => {
      await expect(dialog(page)).toContainText("超出")
      await start(page)
      await expect(page.locator(".crg")).toContainText("正在核对 0 / 7 位人物")
      await expect(page.locator(busy)).toHaveCount(4)
      assert.equal(await ev("f.calls.length"), 1)
      await ev("f.finish()")
      await expect(page.locator(busy)).toHaveCount(3)
      await expect(page.locator(".crg")).toContainText("正在核对 4 / 7 位人物")
      await expect(page.locator(tag)).toHaveCount(3)
      await ev("f.delay=false,f.finish()")
      await expect(page.locator(tag)).toHaveCount(6)
      assert.deepEqual(await ev("f.calls.map(c=>c.peers.length)"), [4, 3])
      assert.equal(await ev('f.calls.some(c=>c.peers.some(p=>p.name==="旧版"))'), false)
      await ask(page)
      await start(page)
      await expect(page.locator(".crg")).toContainText("已核对 7 位人物")
      await expect(page.locator(tag)).toHaveCount(7)
      assert.deepEqual(await ev("f.calls.map(c=>c.peers.length)"), [4, 3, 4, 3])
    }
  ))

test("从图谱进入编辑窗后两侧长姓名也完整显示", () =>
  scenario(
    built,
    {
      ready,
      mount: "f.mount()",
      setup: 'f.people[0].name="亚历山德拉·斯诺菲尔德"; f.people[1].name="AlexandriaNorthumberland"',
    },
    async ({ page }) => {
      await dialog(page).getByText("暂不同步").click()
      await page.locator('[data-graph-tag="本方记录"]').click()
      await expect(page.getByRole("dialog", { name: "关系详情" })).toBeVisible()
      await page.getByRole("button", { name: "编辑", exact: true }).click()
      const names = page.locator(".rel-party strong")
      await expect(names).toHaveCount(2)
      assert.equal(
        await names.evaluateAll((nodes) =>
          nodes.every(
            (node) =>
              getComputedStyle(node).textOverflow !== "ellipsis" && node.scrollWidth <= node.clientWidth + 1
          )
        ),
        true
      )
    }
  ))

test("模型首批输出结构错误时仍自动处理后面的记录", () =>
  scenario(
    built,
    {
      ready,
      mount: "f.mount()",
      setup: `f.configure(); f.malformed = true
      for(let i=0;i<4;i++)f.people[0].relationships.push({target:"同行者"+i,description:"刚刚拜师。"})`,
    },
    async ({ page, ev }) => {
      await start(page)
      await expect(page.locator(tag)).toHaveCount(1)
      assert.deepEqual(await ev("f.calls.map(c=>c.peers.length)"), [4, 1])
      await ask(page)
      await start(page)
      await expect(page.locator(tag)).toHaveCount(5)
      await expect(page.locator(".crg")).toContainText("已核对 5 位人物")
      assert.deepEqual(await ev("f.calls.map(c=>c.peers.length)"), [4, 1, 4, 1])
    }
  ))

test("隐藏标签页不询问，重新激活、列表返回时按全部记录计数", () =>
  scenario(
    built,
    {
      ready,
      setup: `f.configure();f.activate("b")
    for(let i=0;i<9;i++)f.people[0].relationships.push({target:"同行者"+i,description:"刚刚拜师。"})`,
      mount: "f.mount()",
    },
    async ({ page, ev }) => {
      await expect(dialog(page)).toHaveCount(0)
      await ev('f.activate("a")')
      await dialog(page).getByText("暂不同步").click()
      await page.getByPlaceholder("搜索人物、关系或介绍").fill("老白")
      await expect(page.locator("[data-graph-node]")).toHaveCount(1)
      await page.getByRole("tab", { name: "关系列表" }).click()
      await page.getByRole("tab", { name: "关系图谱" }).click()
      await expect(dialog(page)).toHaveCount(0)
      await ev('f.activate("b")')
      await expect(dialog(page)).toHaveCount(0)
      await ev('f.activate("a")')
      await expect(dialog(page)).toHaveCount(0)
      await ask(page)
      await expect(dialog(page)).toContainText("10 条")
      await start(page)
      await expect(page.locator(".crg")).toContainText("已核对 10 位人物")
      assert.deepEqual(await ev("f.calls.map(c=>c.peers.length)"), [4, 4, 2])
      await ev("f.unmount(),f.mount()")
      await expect(page.locator(tag)).toHaveCount(10)
      await expect(dialog(page)).toHaveCount(0)
    }
  ))

for (const change of ["f.configure('m1',true)", "f.unmount()", "f.lock()"])
  test("任务期间停用所选模型、卸载或只读时不继续发送 " + change, () =>
    scenario(
      built,
      {
        ready,
        setup: `f.configure(); f.delay=true
      for(let i=0;i<9;i++)f.people[0].relationships.push({target:"同行者"+i,description:"刚刚拜师。"})`,
        mount: "f.mount()",
      },
      async ({ page, ev, frames }) => {
        await selectModel(page)
        await start(page)
        await expect(page.locator(busy)).toHaveCount(4)
        await ev(change)
        await frames()
        await ev("f.delay=false, f.finish()")
        await frames()
        assert.deepEqual(await ev("f.calls.map(c=>c.modelId)"), ["m2"])
        await expect(page.locator(busy)).toHaveCount(0)
        await expect(page.locator(tag)).toHaveCount(0)
      }
    )
  )

test("请求未返回就保存手工名，立即显示且不被晚到回复覆盖", () =>
  scenario(
    built,
    { ready, setup: "f.configure();f.delay=true", mount: "f.mount()" },
    async ({ page, ev, frames }) => {
      await start(page)
      await page.locator(busy).click()
      await expect(page.getByRole("dialog", { name: "关系详情" })).toBeVisible()
      await page.getByRole("button", { name: "编辑", exact: true }).click()
      await page.getByLabel("关系名称", { exact: true }).fill("学徒")
      await page.getByRole("button", { name: "保存修改" }).click()
      const manual = page.locator('[data-graph-tag="学徒"]')
      await expect(manual).toHaveText("学徒", { timeout: 1500 })
      await expect(page.locator(busy)).toHaveCount(0)
      await ev("f.finish()")
      await frames()
      await expect(manual).toHaveText("学徒")
      assert.equal(await ev("f.calls.length"), 1)
    }
  ))

test("同步中添加的关系留待下一次确认，不进入已授权的后续批次", () =>
  scenario(
    built,
    {
      ready,
      setup: `f.configure(); f.delay=true
    for(let i=0;i<8;i++)f.people[0].relationships.push({target:"同行者"+i,description:"刚刚拜师。"})`,
      mount: "f.mount()",
    },
    async ({ page, ev }) => {
      await start(page)
      await expect(page.locator(busy)).toHaveCount(4)
      await page.getByRole("button", { name: "添加关系", exact: true }).click()
      const add = page.getByRole("dialog", { name: "添加关系" })
      await add.getByLabel("关系对象").selectOption("b")
      await add.locator(".cm-content").click()
      await page.keyboard.insertText("日后重逢的同事。")
      await add.getByRole("button", { name: "添加关系", exact: true }).click()
      await expect(page.locator(".rel-list")).toBeVisible()
      await ev("f.delay=false,f.finish()")
      await expect(page.locator(".rel-panel")).toContainText("已核对")
      assert.deepEqual(await ev("f.calls.map(c=>c.peers.length)"), [4, 4, 1])
      assert.equal(await ev('JSON.stringify(f.calls).includes("日后重逢")'), false)
      await page.getByRole("tab", { name: "关系图谱" }).click()
      await expect(page.locator(tag)).toHaveCount(8)
      await expect(dialog(page)).toHaveCount(0)
      await ask(page)
      await expect(dialog(page)).toContainText("老白")
      await start(page)
      await expect(page.locator(".crg")).toContainText("已核对 8 位人物")
      assert.equal(await ev('JSON.stringify(f.calls).includes("日后重逢")'), false)
    }
  ))

test("名称齐全仍能同步，核对双方、新增连线并逐条和全部撤销恢复，暂存不残留空变更", () =>
  scenario(
    built,
    {
      ready,
      setup: `f.configure()
      f.people[0].relationships[0].description="**对手** 两人原本争夺线索。"
      f.people.push(f.person("c","阿翠"))
      f.answer=()=>({changes:[
        {peer:0,slot:0,side:"out",name:"盟友",description:"两人为查案结成同盟。",source:"第六章"},
        {peer:0,slot:0,side:"in",name:"搭档",description:"老白邀小满一同查案。",source:"人物简介"},
        {peer:1,slot:0,side:"in",name:"线人",description:"阿翠私下为小满传递情报。",source:"第七章"},
      ],failed:[]})`,
      mount: "f.mount()",
    },
    async ({ page, ev }) => {
      await expect(dialog(page)).toHaveCount(0)
      await expect(page.locator('[data-graph-tag="对手"]')).toHaveCount(1)
      await ask(page)
      await expect(dialog(page)).toContainText("小满")
      assert.equal(await ev("f.calls.length"), 0)
      await start(page)
      const graph = page.locator(".crg")
      await expect(graph).toContainText("已核对 2 位人物")
      assert.deepEqual(await ev("f.calls[0].peers"), [
        { id: "b", name: "老白", sets: [{ out: { name: "对手", description: "**对手** 两人原本争夺线索。" } }] },
        { id: "c", name: "阿翠", sets: [] },
      ])
      const updated = async () => {
        await expect(graph.locator("[data-graph-node]")).toHaveCount(2)
        for (const name of ["盟友", "搭档", "线人"]) {
          await expect(graph.locator('[data-graph-tag="' + name + '"]')).toHaveCount(1)
        }
        assert.equal(await ev("f.stage()?.changes.length ?? 0"), 0)
        assert.deepEqual(await ev("f.commits[0].changes.map(c=>c.id).sort()"), ["a", "b", "c"])
        assert.deepEqual(await ev("f.people.find(c=>c.id==='b').relationships"), [
          { target: "小满", characterId: "a", description: "老白邀小满一同查案。" },
        ])
      }
      await updated()
      await graph.getByRole("button", { name: /查看变更/ }).click()
      const list = changes(page)
      for (const text of ["小满", "老白", "阿翠", "对手", "盟友", "两人原本争夺线索。", "两人为查案结成同盟。", "第六章", "第七章"]) {
        await expect(list).toContainText(text)
      }
      const undo = list.getByRole("button", { name: /^(?!.*全部).*撤销/ })
      const restore = list.getByRole("button", { name: /^(?!.*全部).*恢复/ })
      await expect(undo).toHaveCount(3)
      await undo.first().click()
      await expect(restore).toHaveCount(1)
      assert.equal(await ev("f.stage()?.changes.length ?? 0"), 0)
      await restore.click()
      await updated()
      await list.getByRole("button", { name: /全部撤销/ }).click()
      await expect(graph.locator("[data-graph-node]")).toHaveCount(1)
      await expect(graph.locator('[data-graph-tag="对手"]')).toHaveCount(1)
      await expect(graph.locator("[data-graph-tag]")).toHaveCount(1)
      assert.equal(await ev("f.stage()?.changes.length ?? 0"), 0)
      await list.getByRole("button", { name: /全部恢复/ }).click()
      await updated()
      await page.keyboard.press("Escape")
      await expect(list).toHaveCount(0)
      assert.equal(await ev("f.calls.length"), 1)
    }
  ))

test("尚无连线时保留同步关系入口，确认后才发现相关人物，无依据对象不建边", () =>
  scenario(
    built,
    {
      ready: "!!document.querySelector('.crg-empty')",
      setup: `f.configure()
      f.people[0].relationships=[]
      f.people.push(f.person("c","阿翠"))
      f.answer=({peers})=>({changes:[{
        peer:peers.findIndex(p=>p.id==="b"),slot:0,side:"out",name:"邻居",
        description:"小满住在老白隔壁。",source:"第三章"
      }],failed:[]})`,
      mount: "f.mount()",
    },
    async ({ page, ev }) => {
      await expect(dialog(page)).toHaveCount(0)
      await ask(page)
      await expect(dialog(page)).toContainText("Token")
      assert.equal(await ev("f.calls.length"), 0)
      await start(page)
      const graph = page.locator(".crg")
      await expect(graph).toContainText("已核对 2 位人物")
      assert.deepEqual(await ev("f.calls[0].peers.map(p=>[p.id,p.sets.length]).sort()"), [["b", 0], ["c", 0]])
      await expect(graph.locator('[data-graph-node="b"]')).toHaveCount(1)
      await expect(graph.locator('[data-graph-node="c"]')).toHaveCount(0)
      await expect(graph.locator('[data-graph-tag="邻居"]')).toHaveCount(1)
      await graph.getByRole("button", { name: /查看变更/ }).click()
      await expect(changes(page)).toContainText("第三章")
      await changes(page).getByRole("button", { name: /^(?!.*全部).*撤销/ }).click()
      await expect(graph.locator(".crg-empty")).toHaveCount(1)
      assert.equal(await ev("f.stage()?.changes.length ?? 0"), 0)
      await changes(page).getByRole("button", { name: /^(?!.*全部).*恢复/ }).click()
      await expect(graph.locator('[data-graph-tag="邻居"]')).toHaveCount(1)
      assert.equal(await ev("f.calls.length"), 1)
    }
  ))

test("在途删除排在前面的关系，旧回复不能错位覆盖后面的手工关系", () =>
  scenario(
    built,
    {
      ready,
      setup: `f.configure(); f.delay=true
      f.people[0].relationships.unshift({target:"将删除",description:"**朋友** 一起游学。"})
      f.people[0].relationships.push({target:"邻居",description:"**旧邻** 住在小满隔壁。"})`,
      mount: "f.mount()",
    },
    async ({ page, ev }) => {
      await start(page)
      await page.waitForFunction("!!f.finish")
      await page.getByRole("tab", { name: "关系列表" }).click()
      const first = page.locator(".rel-list article").filter({ hasText: "将删除" })
      await first.getByRole("button", { name: "删除小满的记录" }).click()
      await page.getByRole("button", { name: "确认删除" }).click()
      await expect(first).toHaveCount(0)
      await ev("f.finish()")
      await expect(page.locator(".rel-panel")).toContainText("已核对")
      await expect(page.locator(".rel-list article")).toHaveCount(2)
      await expect(page.locator(".rel-list article").filter({ hasText: "邻居" }).locator(".rel-tag")).toHaveText("旧邻")
      assert.deepEqual(await ev("f.stage().changes[0].request.body.relationships.map(r=>[r.target,r.description])"), [
        ["老白", "小满拜入老白门下。"], ["邻居", "**旧邻** 住在小满隔壁。"],
      ])
    }
  ))

test("撤销另一方的新连线不应连带清除本方的独立补名，仍可恢复", () =>
  scenario(
    built,
    {
      ready,
      setup: `f.configure()
      f.people.push(f.person("c","阿翠"))
      f.answer=()=>({changes:[
        {peer:0,slot:0,side:"out",name:"徒弟",description:"小满拜入老白门下。",source:"关系介绍"},
        {peer:1,slot:0,side:"in",name:"线人",description:"阿翠私下为小满传递情报。",source:"第七章"},
      ],failed:[]})`,
      mount: "f.mount()",
    },
    async ({ page, ev }) => {
      await start(page)
      const graph = page.locator(".crg")
      await expect(graph.locator(tag)).toHaveCount(1)
      await graph.getByRole("button", { name: /查看变更/ }).click()
      const list = changes(page)
      await list.getByRole("button", { name: /撤销阿翠/ }).click()
      await expect(graph.locator('[data-graph-node="c"]')).toHaveCount(0)
      await expect(graph.locator(tag)).toHaveCount(1)
      assert.equal(await ev("f.stage()?.changes.length ?? 0"), 0)
      await list.getByRole("button", { name: /恢复阿翠/ }).click()
      await expect(graph.locator('[data-graph-tag="线人"]')).toHaveCount(1)
      await expect(graph.locator(tag)).toHaveCount(1)
    }
  ))

test("A3 展开后搜索、方向筛选、空结果可退出，弹窗和搜索先于画布退出", () =>
  scenario(
    built,
    {
      ready,
      setup: "f.configure(); f.people[0].relationships[0].description='**同门** 旧识。'",
      mount: "f.mount()",
    },
    async ({ page }) => {
      const expand = page.getByRole("button", { name: "展开画布" })
      const collapse = page.getByRole("button", { name: "收起画布" })
      const search = page.getByRole("button", { name: "搜索人物、关系或介绍" })
      const input = page.getByPlaceholder("搜索人物、关系或介绍")
      await expand.click()
      await expect(page.locator(".rel-bar")).toBeHidden()
      await expect(search).toBeVisible()
      await search.click()
      await input.fill("未收录的人")
      await expect(page.getByText("没有匹配的关系")).toBeVisible()
      await page.keyboard.press("Escape")
      await expect(input).toBeHidden()
      await collapse.click()
      await expect(input).toHaveValue("未收录的人")
      await expand.click()
      await page.getByRole("button", { name: "清空筛选" }).click()
      await expect(page.locator("[data-graph-node]")).toHaveCount(1)
      await page.getByLabel("筛选关系方向").selectOption("in")
      await expect(page.getByText("没有匹配的关系")).toBeVisible()
      await page.getByLabel("筛选关系方向").selectOption("out")
      await expect(page.locator("[data-graph-node]")).toHaveCount(1)
      await page.getByRole("button", { name: "添加关系", exact: true }).click()
      await expect(page.getByRole("dialog", { name: "添加关系" })).toBeVisible()
      await page.keyboard.press("Escape")
      await expect(page.getByRole("dialog")).toHaveCount(0)
      await expect(collapse).toBeVisible()
      await ask(page)
      await expect(dialog(page)).toBeVisible()
      // A quick Escape can originate on the document before the portal gets focus.
      await page.evaluate(() =>
        document.body.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true })
        )
      )
      await expect(collapse).toBeVisible()
      if (await dialog(page).isVisible()) await page.keyboard.press("Escape")
      await expect(dialog(page)).toHaveCount(0)
      await ask(page)
      await expect(dialog(page)).toBeVisible()
      await page.keyboard.press("Escape")
      await expect(dialog(page)).toHaveCount(0)
      await expect(collapse).toBeVisible()
      await page.keyboard.press("Escape")
      await expect(expand).toBeVisible()
      await expect(page.getByLabel("筛选关系方向")).toHaveValue("out")
    }
  ))

test("A4 85 人同步时分页靠近人数，进度在宽窗居中、窄窗换行，不遮住操作", () =>
  scenario(
    built,
    {
      ready,
      viewport: { width: 1500, height: 900 },
      setup: `f.configure();f.delay=true
    for(let i=0;i<84;i++)f.people.push(f.person('p'+i,'学生'+i,[{characterId:'a',target:'小满',description:'**学生**'}]))`,
      mount: "f.mount(); document.querySelector('#panel').style.width='1440px'",
    },
    async ({ page, frames, ev }) => {
      await dialog(page).getByText("暂不同步").click()
      await page.getByRole("button", { name: "展开画布" }).click()
      await ask(page)
      await start(page)
      await expect(page.locator("progress")).toBeVisible()
      await expect(page.locator(".crg-pager")).toContainText("1 / 2")
      const check = async (width: number) => {
        await page.locator("#panel").evaluate((el, w) => {
          el.style.width = w + "px"
        }, width)
        await frames()
        const rects = await page.locator(".crg header").evaluate((header) => {
          const box = (el: Element) => {
            const { x, y, right, bottom, width, height } = el.getBoundingClientRect()
            return { x, y, right, bottom, width, height }
          }
          const count = document.createRange()
          const iter = document.createTreeWalker(header, NodeFilter.SHOW_TEXT)
          while (iter.nextNode())
            if (iter.currentNode.textContent?.includes("位相关人物")) {
              count.selectNodeContents(iter.currentNode)
              break
            }
          return {
            header: box(header),
            count: count.getBoundingClientRect().right,
            pager: box(header.querySelector(".crg-pager")!),
            sync: box(header.querySelector(".rel-sync-status")!),
            meter: box(header.querySelector("progress")!),
            exit: box(header.querySelector('button[title="收起画布"]')!),
          }
        })
        const { header, count, pager, sync, meter, exit } = rects
        assert.ok(pager.x - count >= 0 && pager.x - count < 36, JSON.stringify(rects))
        assert.ok(exit.right <= header.right && meter.right <= header.right, JSON.stringify(rects))
        if (width >= 1280) {
          assert.ok(Math.abs(sync.x + sync.width / 2 - header.x - header.width / 2) <= 1, JSON.stringify(rects))
          assert.ok(Math.abs(pager.y + pager.height / 2 - sync.y - sync.height / 2) <= 2, JSON.stringify(rects))
        } else {
          assert.ok(sync.y >= pager.bottom && sync.y >= exit.bottom - 1, JSON.stringify(rects))
        }
      }
      await check(1440)
      await page.getByRole("button", { name: "下一组" }).click()
      await check(850)
      await check(480)
      await check(1440)
      await expect(page.locator(".crg-pager")).toContainText("2 / 2")
      await ev("f.delay=false, f.finish()")
    }
  ))

test("677 取消与无结果跨重开去重，仅关系内容变化时询问", () =>
  scenario(built,{ready,setup:"f.configure(); f.unclear=true",mount:"f.mount()"},async({page,ev,frames})=>{
    await dialog(page).getByText("暂不同步").click()
    await ev("f.unmount(),f.people[0].version++,f.people[0].bio='变动',f.mount()")
    await frames()
    await expect(dialog(page)).toHaveCount(0)
    await ask(page)
    await start(page)
    await expect(page.locator('.crg')).toContainText("已核对 1 位人物")
    await ev("f.unmount(),f.mount()")
    await frames()
    await expect(dialog(page)).toHaveCount(0)
    await ev("f.unmount(),f.people[0].relationships[0].description='**好友** 一同出行。',f.mount()")
    await expect(dialog(page)).toContainText("老白")
    await expect(dialog(page)).toContainText("直接保存")
    assert.equal(await ev("f.calls.length"),1)
  }))

test("677 仅手改名称进入暂存，另一条同步不提交手改，撤销手改保留同步",()=>
  scenario(built,{ready,setup:`f.configure(); f.people.push(f.person("c","阿翠"))
    f.answer=()=>({changes:[{peer:0,slot:0,side:"out",name:"故交",description:"相识多年。",source:"人物简介"}],failed:[]})`,mount:"f.mount()"},async({page,ev})=>{
    await dialog(page).getByText("暂不同步").click()
    await page.locator('[data-graph-tag="本方记录"]').click()
    await expect(page.getByRole("dialog", { name: "关系详情" })).toBeVisible()
    await page.getByRole("button",{name:"编辑",exact:true}).click()
    await page.getByLabel("关系名称",{exact:true}).fill("学生")
    await page.getByRole("button",{name:"保存修改",exact:true}).click()
    await page.keyboard.press("Escape")
    await expect(page.locator('[data-graph-tag="学生"]')).toHaveCount(1)
    assert.match(await ev("f.stage()?.changes[0]?.items[0]?.after || ''"),/学生/)
    await ask(page)
    await expect(dialog(page)).toContainText("老白")
    await start(page)
    await expect(page.locator(".crg")).toContainText("已同步并保存 1 处")
    assert.deepEqual(await ev("f.calls[0].peers.map(p=>p.id)"),["c"])
    assert.equal(await ev("f.stage().changes[0].request.body.expectedVersion"),2)
    assert.equal(await ev("f.stage().changes[0].request.body.relationships.length"),2)
    await ev("f.revert()")
    await expect(page.locator('[data-graph-tag="学生"]')).toHaveCount(0)
    await expect(page.locator('[data-graph-tag="故交"]')).toHaveCount(1)
    await expect(dialog(page)).toHaveCount(0)
  }))

test("677 部分失败只重试失败人物，成功项与变更记录保留",()=>
  scenario(built,{ready,setup:`f.configure(); f.people.push(f.person("c","阿翠"))
    f.answer=()=>({changes:[{peer:0,slot:0,side:"out",name:"故交",description:"相识多年。",source:"人物简介"}],failed:f.calls.length===1?[1]:[]})`,mount:"f.mount()"},async({page,ev})=>{
    await start(page)
    await page.getByRole("button",{name:"重试失败项"}).click()
    await expect(dialog(page)).toContainText("Token")
    await start(page)
    await expect(page.locator(".crg")).toContainText("已同步并保存 2 处")
    assert.deepEqual(await ev("f.calls.map(c=>c.peers.map(p=>p.id))"),[["b","c"],["c"]])
    assert.equal(await ev("f.stage()?.changes.length ?? 0"),0)
  }))

test("677 保存冲突不能冒充已保存，也不能生成手动暂存",()=>
  scenario(built,{ready,setup:`f.configure();f.rejectSave=true
    f.answer=()=>({changes:[{peer:0,slot:0,side:"out",name:"故交",description:"相识多年。",source:"人物简介"}],failed:[]})`,mount:"f.mount()"},async({page,ev})=>{
    await start(page)
    await expect(page.locator('.crg')).toContainText("版本冲突")
    await expect(page.locator('[data-graph-tag="故交"]')).toHaveCount(0)
    assert.equal(await ev("f.stage()?.changes.length ?? 0"),0)
  }))

for (const side of ["out","in"]) test("677 多批同步更新"+side+"方版本后继续，完成后双方重开均不重复询问", () =>
  scenario(built,{ready,setup:`f.configure()
    for(let i=0;i<4;i++)f.people.push(f.person('extra'+i,'额外'+i))
    f.answer=({peers})=>({changes:peers.map((_,peer)=>({peer,slot:0,side:'${side}',name:"故交",description:"多年前相识。",source:"人物简介"})),failed:[]})`,mount:"f.mount()"},async({page,ev,frames})=>{
    await start(page)
    await expect(page.locator('.crg')).toContainText("已同步并保存 5 处")
    assert.deepEqual(await ev("f.calls.map(c=>c.peers.length)"),[4,1])
    assert.equal(await ev("f.commits.length"),2)
    await expect(page.locator('[data-graph-node]')).toHaveCount(5)
    await ev('f.unmount(),f.mount(false,true)')
    await frames()
    await expect(dialog(page)).toHaveCount(0)
    assert.equal(await ev("f.stage()?.changes.length ?? 0"),0)
  }))
