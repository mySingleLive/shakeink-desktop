import assert from "node:assert/strict"
import test from "node:test"
import { expect } from "@playwright/test"
import { bundle, scenario, useBrowser } from "../helpers/markdown-live-fixture"

const built = bundle("character-graph-names", String.raw`
import { Graph } from './src/components/content/character-relations/Graph'
import { groupsFor } from './src/components/content/character-relations/model'
f.mount = () => {
  const names = ["克莱尔·维斯特", "贝拉·蒙特罗斯", "守护王城和边疆的骑士团副团长", "AlexandriaNorthumberland"]
  const people = Array.from({length:65}, (_, i) => ({
    id:"p"+i, name:names[i] ?? (i%3 ? "同门"+i : "塞巴斯蒂安·夏尔"+i), roleType:"SUPPORTING",
    relationships:i ? [{characterId:"p0", target:names[0], description:"**同窗**"}] : []
  }))
  const groups = groupsFor("p0", people, {})
  function View() {
    const [expanded, toggle] = React.useState(false)
    const [selected, select] = React.useState({})
    return <div style={{display:"flex",width:expanded?1150:360,height:680}}>
      <Graph self={people[0]} groups={groups} expanded={expanded} onToggleExpand={()=>toggle(!expanded)}
        selected={selected.key} selectedEntry={selected.entry}
        onSelect={(g,row)=>select({key:g?.key,entry:(row?.out??row?.in)?.key})}
        onOpen={g=>f.open=g.key} onAdd={()=>{}} />
    </div>
  }
  f.render(<View/>,{width:1150,height:680})
}
`)
useBrowser()

test("关系图谱窄栏、展开和分组显示全名，长名换行，悬浮卡保留姓名", () =>
  scenario(built, { ready: "!!document.querySelector('[data-graph-node]')", mount: "f.mount()" }, async ({ page, frames, ev }) => {
    const check = async (count: number) => {
      await expect(page.locator(".crg-node b")).toHaveCount(count)
      await frames()
      const problems = await page.evaluate(() => {
        const canvas = document.querySelector(".crg-window")!.getBoundingClientRect()
        const errors: string[] = []
        const elements = [...document.querySelectorAll(".crg-node, .crg-node b, .crg-camera .crg-stack")]
        const boxes = elements.map(el => el.getBoundingClientRect())
        elements.forEach((el, i) => {
          const box = boxes[i]
          if (el.matches("b")) {
            const name = el.textContent!
            if (!el.parentElement!.ariaLabel?.startsWith(name + "，") || el.scrollWidth > el.clientWidth ||
                getComputedStyle(el).overflow !== "visible" || getComputedStyle(el).textOverflow === "ellipsis") errors.push("截断 " + name)
          }
          if (box.left < canvas.left || box.right > canvas.right || box.top < canvas.top || box.bottom > canvas.bottom)
            errors.push("越界 " + el.textContent)
          boxes.slice(0, i).forEach((other, j) => {
            if (box.left < other.right && box.right > other.left && box.top < other.bottom && box.bottom > other.top)
              errors.push("遮挡 " + el.textContent + "/" + elements[j].textContent)
          })
        })
        return errors
      })
      assert.deepEqual(problems, [])
    }
    await check(65)
    await page.getByRole("button", { name: "展开画布" }).click()
    await check(65)
    await page.getByRole("button", { name: "分组", exact: true }).click()
    await check(7)
    const person = page.locator('[data-graph-node="p3"]')
    await person.hover()
    const route = page.locator(".crg-route strong")
    await expect(route).toHaveText(["克莱尔·维斯特", "AlexandriaNorthumberland"])
    assert.ok(await route.evaluateAll(names => names.every(el => el.scrollWidth <= el.clientWidth)))
    await person.click()
    assert.equal(await ev("f.open"), "p3")
  }))
