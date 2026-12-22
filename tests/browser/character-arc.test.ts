import assert from "node:assert/strict"
import test from "node:test"
import { expect, type Locator } from "@playwright/test"
import { bundle, scenario, useBrowser as registerBrowser } from "../helpers/markdown-live-fixture"

const app = bundle("character-arc", String.raw`
import { ArcTab } from './src/components/content/character-arc/arc-tab'
const stage = (id, name) => ({ id, name, markers:[], startChapter:null, description:"**途中**", changes:[], tags:[], isDebut:false })
const data = [stage("a","少年"), { ...stage("b","远行"), isDebut:true, changes:[
  {section:"relation",field:"relationships",value:[{target:"旅人", description:"仅此阶段的**回忆**", characterId:"peer"}]},
  {section:"ability",field:"abilities",value:"剑术"}
]}]
f.routes.push((_,path)=>path.endsWith("/outline") ? Response.json({volumes:[]}) : undefined)
f.saves=[]
function Host({empty,readOnly,over}) {
  const [stages,setStages]=React.useState(empty?[]:over?[{...stage("o","改变"), changes:[
    {section:"ability", field:"abilities", value:"长".repeat(2001)}
  ]}]:data)
  f.stages=stages
  return <div className="overflow-y-auto @container p-3"><ArcTab novelId="n" selfId="hero" selfName="行者"
    arcStages={stages} backstory="**旧时经历**" growthArc="一路走来" readOnly={readOnly}
    allCharacters={[{name:"旅人",id:"peer",relationships:[{target:"行者",description:"现时关系",characterId:"hero"}]}]}
    onArcStagesChange={(next,immediate)=>{f.saves.push({next,immediate});setStages(next)}} onBlurSave={()=>{}} /></div>
}
f.mount=(props={},width=740)=>f.render(<Host {...props}/>,{width,height:780})
`)
registerBrowser()
const ready = "!!document.querySelector('#panel button')"

// The fixture has one line per stage, snapshot and legacy field.
async function checkShortFields(editors: Locator, count: number) {
  await expect(editors).toHaveCount(count)
  await expect.poll(() => editors.evaluateAll(roots => roots.map(root => root.getBoundingClientRect().height)
    .filter(height => height < 90 || height > 120)), { message: "弧线短字段高度超出范围" }).toEqual([])
}

test("C2 多张阶段卡同页展开和重排，首次出场排他，阶段描述和快照复用通用 Markdown", () =>
  scenario(app, {mount:"f.mount()", ready}, async ({page, ev}) => {
    const button = (name: string) => page.getByRole("button", {name, exact:true})
    await checkShortFields(page.locator('[data-live-editor]:has(.cm-content[contenteditable=false])'), 2)
    await button("展开少年").click()
    await button("展开远行").click()
    await expect(page.getByLabel("阶段名称", {exact:true})).toHaveCount(2)
    await expect(page.locator('[data-character-markdown] .md-live-shell [data-live-ai=setting] .cm-content[contenteditable=true]')).toHaveCount(4)
    await checkShortFields(page.locator('[data-character-markdown] [data-live-editor]:has(.cm-content[contenteditable=true])'), 4)
    await expect(page.locator(".character-md-count")).toHaveCount(0)
    assert.deepEqual(await ev("f.saves"), [])
    await expect(page.locator("#panel")).not.toContainText("现时关系")
    await page.getByRole("checkbox", {name:/设为首次出场/}).first().check()
    assert.deepEqual(await ev("f.stages.map(s=>s.isDebut)"), [true,false])
    await button("上移远行").click()
    assert.deepEqual(await ev("f.stages.map(s=>s.id)"), ["b","a"])
    await expect(page.getByLabel("阶段名称",{exact:true}).first()).toHaveValue("远行")
    await button("全部收起").click()
    await expect(page.getByLabel("阶段名称", {exact:true})).toHaveCount(0)
    await button("全部展开").click()
    await expect(page.getByLabel("阶段名称", {exact:true})).toHaveCount(2)
    await button("删除阶段").first().click()
    await expect(page.getByRole("dialog")).toBeVisible()
    await page.mouse.click(10,10)
    await expect(page.getByRole("dialog")).toHaveCount(0)
    assert.equal(await ev("f.stages.length"), 2)
    await button("删除阶段").first().click()
    await button("确认删除").click()
    assert.deepEqual(await ev("f.stages.map(s=>s.id)"), ["a"])
  }))

test("C2 空草稿不暂存，插入并编辑后位置不变，窄容器无横向溢出", () =>
  scenario(app, {mount:"f.mount({},320)", ready}, async ({page, ev}) => {
    await page.getByRole("button",{name:"插入阶段"}).first().click()
    await page.getByRole("button",{name:"放弃草稿"}).click()
    assert.deepEqual(await ev("f.saves"), [])
    await page.getByRole("button",{name:"插入阶段"}).first().click()
    await page.getByLabel("阶段名称", {exact:true}).fill("转折")
    await page.getByRole("button",{name:"添加人物关系变化"}).click()
    await page.getByLabel("阶段关系对象").fill("旅人")
    assert.deepEqual(await ev("f.stages.map(s=>s.name)"), ["少年","转折","远行"])
    assert.equal(await ev("f.stages[1].changes[0].value[0].characterId"), "peer")
    assert.ok(await ev("document.querySelector('#panel').firstChild.scrollWidth<=document.querySelector('#panel').firstChild.clientWidth+1"))
    await page.getByRole("button",{name:"添加阶段",exact:true}).click()
    await page.getByRole("button",{name:"全部展开"}).click()
    await page.getByRole("button",{name:"全部收起"}).click()
    assert.equal(await ev("f.stages.length"), 3)
  }))

test("C2 无阶段时原有经历和成长文本可读，阅读不创建卡片", () =>
  scenario(app, {mount:"f.mount({empty:true})", ready}, async ({page, ev}) => {
    await page.getByText("出场前经历", {exact:true}).click()
    await expect(page.getByText("旧时经历")).toBeVisible()
    await page.getByText("成长弧线", {exact:true}).click()
    await expect(page.getByText("一路走来")).toBeVisible()
    await checkShortFields(page.locator('[data-live-editor]:has(.cm-content[contenteditable=false])'), 2)
    assert.deepEqual(await ev("f.saves"), [])
  }))

test("C2 只读弧线支持展开查阅，隐藏写入操作", () =>
  scenario(app, {mount:"f.mount({readOnly:true})", ready}, async ({page, ev}) => {
    await page.getByRole("button", {name:"全部展开"}).click()
    await expect(page.getByText("仅此阶段的", {exact:false})).toBeVisible()
    await checkShortFields(page.locator('[data-character-markdown] [data-live-editor]:has(.cm-content[contenteditable=false])'), 4)
    await expect(page.getByRole("button",{name:/添加|删除|上移|下移|插入/})).toHaveCount(0)
    await expect(page.locator("#panel input:not(:disabled):not([readonly]), #panel [contenteditable=true]")).toHaveCount(0)
    assert.deepEqual(await ev("f.saves"), [])
  }))

test("C2 收起时仍能定位内部超限变化，修正保留全部文本直到恢复合法", () =>
  scenario(app, { mount: "f.mount({over:true})", ready }, async ({page, ev, frames}) => {
    const invalid = page.locator('button[data-arc-toggle][data-invalid="true"]')
    await expect(invalid).toHaveCount(1)
    await invalid.click()
    await expect(page.locator('[data-character-markdown="能力"][data-invalid="true"]')).toHaveCount(1)
    assert.equal(await ev("f.view(1).state.doc.length"), 2001)
    await ev("f.view(1).dispatch({changes:{from:2000,to:2001}})")
    await frames()
    assert.equal(await ev("f.stages[0].changes[0].value.length"), 2000)
    await expect(page.locator('[data-invalid="true"]')).toHaveCount(0)
  }))
