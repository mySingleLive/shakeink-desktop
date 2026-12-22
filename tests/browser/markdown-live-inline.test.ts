import test from "node:test"
import assert from "node:assert/strict"
import { expect } from "@playwright/test"
import { bundle, HARNESS, scenario, useBrowser } from "../helpers/markdown-live-fixture"

const built = bundle("markdown-live-inline", HARNESS)
useBrowser()
const source = "**甲。**乙<br>**她细心。**听<BR /><strong>归来</strong>。"
const mount = (value: string, readOnly = false) => "f.harness(" + JSON.stringify({ value, readOnly }) + ")"

for (const readOnly of [false, true]) {
  test("689 中文加粗与换行在预览和分屏中生效，源码无损 " + (readOnly ? "只读" : "编辑"), () =>
    scenario(built, { mount: mount(source, readOnly) }, async ({page, ev}) => {
      const body = page.locator(".cm-content")
      const verify = async () => {
        const strong = body.locator(".cm-md-strong")
        await expect(strong).toHaveText(["甲。", "她细心。", "归来"])
        await expect(body).not.toContainText(/<br|<strong|\*\*/i)
        const boxes = await strong.evaluateAll(nodes => nodes.map(n => ({
          top: n.getBoundingClientRect().top, weight: Number(getComputedStyle(n).fontWeight),
        })))
        assert.ok(boxes.every((b,i) => b.weight >= 600 && (!i || b.top > boxes[i-1].top + 10)))
      }
      await verify()
      for (const name of ["代码", "分屏", "预览"]) {
        await page.locator("[data-live-editor]").hover()
        await page.getByRole("button", {name,exact:true}).click()
        if (name !== "预览") await expect.poll(() => ev("f.monaco()?.getValue()")).toBe(source)
        if (name !== "代码") await verify()
      }
      assert.equal(await ev("f.view().state.doc.toString()"), source)
      assert.deepEqual(await ev("f.changes"), [])
    }))
}

test("689 连续和独占行的换行实际占高，标签前后可移动、退格、撤销、继续输入", () => {
  const value = "甲<br/>乙<br><br>丙\r\n\r\n<br>\r\n## 标题"
  return scenario(built, { mount: mount(value) }, async ({page, ev, key, insert}) => {
    const body = page.locator(".cm-content")
    await expect(body.locator(".cm-md-h")).toHaveText("标题")
    await expect(body).not.toContainText("<br")
    const tops = await ev<number[]>("[0,6,15].map(p=>f.view().coordsAtPos(p,1).top)")
    const line = await body.evaluate(el => parseFloat(getComputedStyle(el).lineHeight))
    assert.ok(Math.abs(tops[1] - tops[0] - line) < 2 && Math.abs(tops[2] - tops[1] - 2*line) < 2, String(tops))
    await ev("f.view().focus()")
    await ev("f.view().dispatch({selection:{anchor:1}})")
    await key("ArrowRight")
    assert.equal(await ev("f.view().state.selection.main.head"), 6)
    await key("Backspace")
    assert.equal(await ev("f.current"), value.replace("<br/>",""))
    await page.keyboard.press("ControlOrMeta+z")
    await expect.poll(() => ev("f.current")).toBe(value)
    await ev("f.view().dispatch({selection:{anchor:6}})")
    await insert("新")
    assert.equal(await ev("f.current"), value.replace("乙","新乙"))
  })
})

test("689 行首换行标签前可以输入文字，撤销恢复源码", () =>
  scenario(built, { mount: mount("<br>甲") }, async ({page, ev, key, insert}) => {
    await ev("f.view().focus()")
    await ev("f.view().dispatch({selection:{anchor:4}})")
    await key("ArrowLeft")
    assert.equal(await ev("f.view().state.selection.main.head"), 0)
    await insert("前")
    assert.equal(await ev("f.current"), "前<br>甲")
    await page.keyboard.press("ControlOrMeta+z")
    await expect.poll(() => ev("f.current")).toBe("<br>甲")
  }))

test("689 转义、代码与带属性标签按文字保留，不生成可执行的 HTML", () => {
  const value = "甲\\<br>乙 \`<br>**原文。**听\` <br onclick='window.bad=1'> <img src='https://invalid.invalid/x'>\n\n~~~html\n<br>**代码。**她\n~~~"
  return scenario(built, { mount: mount(value) }, async ({page, ev}) => {
    const body = page.locator(".cm-content")
    await expect(body.locator(".cm-md-break,.cm-md-strong,[onclick],img[src^=http]")).toHaveCount(0)
    await expect(body).toContainText("<br onclick=")
    await expect(body).toContainText("**代码。**她")
    assert.equal(await ev("!!window.bad"), false)
    assert.equal(await ev("f.current"), value)
  })
})
