import assert from "node:assert/strict"
import test from "node:test"
import { expect } from "@playwright/test"
import { bundle, scenario, useBrowser } from "../helpers/markdown-live-fixture"

const built = bundle("character-graph-interaction", String.raw`
import { Graph } from './src/components/content/character-relations/Graph'
import { SyncingEntries } from './src/components/content/character-relations/Tags'
import { groupsFor } from './src/components/content/character-relations/model'
const link = (id, name) => ({characterId:id, target:id, description:"**" + name + "**"})
const people = [
  {id:"self",name:"主角",relationships:[link("a","学生"),link("b","同事")]},
  {id:"a",name:"江岚",relationships:[]},
  {id:"b",name:"沈月",relationships:[link("self","同事")]},
  {id:"c",name:"白山",relationships:[link("self","邻居")]},
]
const groups=groupsFor("self", people, {})
const busy=new Set([groups[0].rows[0].out.key])
function View() {
  const [expanded,toggle]=React.useState(false)
  const [active,activate]=React.useState(true)
  const [selected,select]=React.useState({})
  const focus=(group,row)=>select({key:group?.key,entry:(row?.out??row?.in)?.key})
  f.activate=activate
  return <SyncingEntries.Provider value={busy}>
    <Graph active={active} expanded={expanded} onToggleExpand={()=>toggle(!expanded)}
      selected={selected.key} selectedEntry={selected.entry}
      onSelect={focus}
      self={people[0]} groups={groups} onOpen={(group,row)=>{focus(group,row);f.detail=[group?.key,row?.label]}}
      onAdd={()=>{}} quickTools={<input type="search" aria-label="搜索" />}/>
  </SyncingEntries.Provider>
}
f.mount=()=>f.render(<View/>,{width:950,height:650})
`)
useBrowser()

const options = { mount: "f.mount()", ready: "!!document.querySelector('[data-graph-node]')" }
test("图谱悬停与固定联动方向，平移不误清除，空白取消，线段和标签可查看详情", () =>
  scenario(built, options, async ({ page, ev, frames }) => {
    page.setDefaultTimeout(3500)
    const lines = page.locator(".crg-lines g")
    const active = page.locator('.crg-lines g[data-active="true"]')
    const flows = active.locator(".crg-flow")
    const details = page.getByRole("button", { name: "查看详情", exact: true })
    const a = page.locator('[data-graph-node="a"]')
    await a.hover()
    await expect(active).toHaveCount(1)
    await expect(active).toHaveAttribute("data-syncing", "true")
    await expect(flows.first()).toHaveAttribute("data-dir", "out")
    await expect(flows.first()).toHaveCSS("animation-direction", "normal")
    assert.notEqual(await flows.first().evaluate(el => getComputedStyle(el).animationName), "none")
    await a.click()
    assert.equal(await ev("f.detail[0]"), "a")
    assert.equal(await ev("f.detail[1]"), undefined)
    await ev("f.detail=undefined")
    await page.mouse.move(5, 185)
    await expect(a).toHaveAttribute("aria-pressed", "true")
    await expect(details).toBeVisible()
    assert.equal(await ev("f.detail"), undefined)
    await page.mouse.down()
    await page.mouse.move(34, 200, { steps: 3 })
    await page.mouse.up()
    await expect(details).toBeVisible()
    await page.mouse.click(5, 185)
    await expect(details).toHaveCount(0)
    await expect(active).toHaveCount(0)

    const line = lines.nth(2).locator(".crg-hit")
    const p = await line.evaluate((el) => {
      const item = el as SVGLineElement
      const at = item.getPointAtLength(item.getTotalLength() * .22).matrixTransform(item.getScreenCTM()!)
      return { x: at.x, y: at.y }
    })
    await page.mouse.move(p.x, p.y)
    await expect(flows.first()).toHaveAttribute("data-dir", "in")
    await expect(flows.first()).toHaveCSS("animation-direction", "reverse")
    await page.mouse.click(p.x, p.y)
    await page.mouse.move(5, 185)
    await expect(page.locator(".crg-selection")).toContainText("白山")
    await expect(page.locator(".crg-selection")).toContainText("邻居")
    assert.equal(await ev("f.detail"), undefined)
    await details.click()
    assert.equal(await ev("f.detail[0]"), "c")

    const both = page.locator('[data-graph-tag="同事"]')
    await both.hover()
    await expect(active).toHaveCount(1)
    await expect(flows).toHaveCount(2)
    assert.deepEqual(await flows.evaluateAll(els => els.map(el => getComputedStyle(el).animationDirection).sort()), ["normal", "reverse"])
    await both.click()
    await page.mouse.move(5, 185)
    assert.deepEqual(await ev("f.detail"), ["b", "同事"])
    await page.emulateMedia({ reducedMotion: "reduce" })
    await frames()
    await expect(active).toHaveCount(1)
    assert.equal(await page.locator(".crg-lines").evaluate(el => el.getAnimations({ subtree: true }).length), 0)
  }))

test("展开保留图谱原位，键盘可固定，Esc 不穿透搜索或非活动页签", () =>
  scenario(built, options, async ({ page, ev, frames }) => {
    page.setDefaultTimeout(3500)
    await page.getByRole("button", { name: "展开画布" }).click()
    const expanded = page.locator('#panel .crg[data-expanded="true"]')
    await expect(expanded).toBeVisible()
    const b = page.locator('[data-graph-node="b"]')
    await b.press("Enter")
    assert.equal(await ev("f.detail[0]"), "b")
    await expect(b).toHaveAttribute("aria-pressed", "true")
    await page.getByLabel("搜索").press("Escape")
    await expect(b).toHaveAttribute("aria-pressed", "true")
    await page.locator(".crg-window").focus()
    await ev("f.activate(false)")
    await frames()
    await page.keyboard.press("Escape")
    await expect(b).toHaveAttribute("aria-pressed", "true")
    await ev("f.activate(true)")
    await frames()
    await page.keyboard.press("Shift+Escape")
    await expect(b).toHaveAttribute("aria-pressed", "true")
    await page.keyboard.press("Escape")
    await expect(b).toHaveAttribute("aria-pressed", "false")
    await expect(expanded).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(page.getByRole("button", { name: "展开画布" })).toBeFocused()
  }))
