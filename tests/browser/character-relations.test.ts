import test from "node:test"
import assert from "node:assert/strict"
import { expect, type Locator } from "@playwright/test"
import { bundle, scenario, useBrowser as registerBrowser } from "../helpers/markdown-live-fixture"

const built = bundle(
  "character-relations",
  String.raw`
import { Relationships } from './src/components/content/character-relations/Relationships'
import { useCharacterDrafts } from './src/components/content/character-relations/staging'
import { useStagedChangesStore } from './src/stores/staged-changes'
import { relationshipKeys } from './src/lib/relationship-fingerprint'
const people=Array.from({length:65},(_,i)=>({id:'p'+i,name:i===0?'主角':i===1?'同伴':'角色'+i,novelId:'n',version:1,
  bio:'**一份简介**',roleType:'SUPPORTING',age:'',occupation:'',
  relationships:i>1?[{characterId:'p0',target:'主角',description:'角色的记录'}]:
    i===0?[{target:'同伴',characterId:'p1',description:'**同窗** 第一段'}]:[]}))
f.extraRelations=names=>people[0].relationships.push(...names.map(name=>({
  target:"同伴",characterId:"p1",description:"**" + name + "** 关于" + name + "的记录"
})))
f.importedRelations=()=>{
  people.length=3
  const owner=people[0]
  owner.relationships[0].description="在书院同行。"
  const [key]=relationshipKeys(owner.relationships)
  owner.extra={importArtifactId:"new",importRelationshipLabels:{[key]:"同门"}}
  people[2].extra={importArtifactId:"old"}
  people[2].relationships[0].description="二人是同事。"
}
f.stage=()=>useStagedChangesStore.getState().batches['character:p0']
f.revert=()=>useStagedChangesStore.getState().revert('character:p0')
function View({readOnly}) {
 const characters=useCharacterDrafts('n',people)
 return <Relationships novelId="n" selfId="p0" savedCharacters={people} characters={characters} readOnly={readOnly} flush={async()=>{}}/>
}
f.mount=(locked=false,width=910)=>f.render(<View readOnly={locked}/>,{width,height:730})
`
)
registerBrowser()

async function checkShortFields(editors: Locator, count: number) {
  await expect(editors).toHaveCount(count)
  await expect.poll(() => editors.evaluateAll(roots => roots.map(root => root.getBoundingClientRect().height)
    .filter(height => height < 90 || height > 120)), { message: "关系短字段高度超出范围" }).toEqual([])
}

test("690 导入和旧记录的关系名在图谱、列表和编辑时一致，浏览不触发补名或暂存", () =>
  scenario(built, {
    ready: "!!document.querySelector('[data-graph-node]')", mount: "f.importedRelations(); f.mount()",
  }, async ({ page, ev }) => {
    await expect(page.locator('[data-graph-tag="同门"]')).toBeVisible()
    await expect(page.locator('[data-graph-tag="同事"]')).toBeVisible()
    await expect(page.getByText("暂不同步")).toHaveCount(0)
    await page.getByRole("tab", { name: "关系列表" }).click()
    const list = page.locator(".rel-list")
    await expect(list.locator(".rel-tag[data-dir=in]")).toHaveText("同事")
    await expect(list.locator(".rel-tag[data-dir=out]")).toHaveText("同门")
    await page.getByPlaceholder("搜索人物、关系或介绍").fill("同伴")
    await list.getByRole("button", { name: "编辑", exact: true }).click()
    const edit = page.getByRole("dialog", { name: "编辑关系" })
    await expect(edit.getByLabel("关系名称", { exact: true })).toHaveValue("同门")
    await expect(edit.locator(".cm-content")).toHaveText("在书院同行。")
    assert.equal(await ev("!!f.stage()"), false)
    assert.equal(await ev("f.requests.some(r=>r.method==='POST')"), false)
  }))

test("R3 full graph, hover bridge, dual edit, same names, one-side delete and revert", () =>
  scenario(
    built,
    { ready: "!!document.querySelector('[data-graph-node]')", mount: "f.mount()" },
    async ({ page: p, ev }) => {
      p.setDefaultTimeout(5000)
      await p.getByText("暂不同步").click()
      const nodes = p.locator("[data-graph-node]")
      await expect(nodes).toHaveCount(64)
      await expect(p.locator("[data-graph-tag]")).toHaveCount(64)
      const tag = p.locator('[data-graph-tag="同窗"]')
      await tag.hover()
      const tip = p.locator("[data-graph-peek]")
      await expect(tip).toBeVisible()
      await tip.hover()
      await p.waitForTimeout(450)
      await expect(tip).toBeVisible()
      await tip.click()
      const detail = p.getByRole("dialog").first()
      await expect(detail).toContainText("同伴")
      await detail.getByRole("button", { name: "编辑", exact: true }).first().click()
      const edit = p.getByRole("dialog", { name: "编辑关系" })
      await edit.getByText("双向关系", { exact: true }).click()
      await edit.getByLabel("主角的关系名称", { exact: true }).fill("徒弟")
      await edit.getByLabel("同伴的关系名称", { exact: true }).fill("师父")
      await expect(edit.locator(".rel-tag")).toHaveCount(2)
      const editors = edit.locator("[data-character-markdown] .md-live-shell [data-live-ai=setting]")
      await checkShortFields(editors, 2)
      await expect(edit.locator(".character-md-count")).toHaveCount(0)
      assert.ok(await editors.evaluateAll(roots => roots.every(root => {
        const box = root.getBoundingClientRect()
        const tools = root.querySelector(".md-float-tools")!.getBoundingClientRect()
        return tools.width > 0 && tools.top > box.top && tools.right < box.right &&
          tools.left > box.left && tools.bottom < box.bottom
      })))
      await edit.locator(".cm-content").last().click()
      await p.keyboard.insertText("对方的介绍")
      await edit.getByText("保存修改").click()
      await expect(edit).toHaveCount(0)
      await expect(detail).toContainText("对方的介绍")
      assert.equal(await ev("f.stage().changes.length"), 2)
      await detail.getByRole("button", { name: "编辑", exact: true }).last().click()
      await edit.getByLabel("同伴的关系名称", { exact: true }).fill("徒弟")
      await expect(edit.locator(".rel-tag[data-dir=both]")).toHaveCount(1)
      await edit.getByText("保存修改").click()
      await detail.getByText("在列表中查看").click()
      await p.getByPlaceholder("搜索人物、关系或介绍").fill("同伴")
      await expect(p.locator(".rel-list .rel-tag")).toHaveCount(1)
      await p.getByRole("button", { name: /删除同伴的记录/ }).click()
      await p.mouse.click(4, 4)
      await expect(p.getByRole("dialog")).toHaveCount(0)
      await p.getByRole("button", { name: /删除同伴的记录/ }).click()
      await p.getByRole("button", { name: "确认删除" }).click()
      await expect(p.locator(".rel-list .rel-tag[data-dir=out]")).toHaveCount(1)
      await ev("f.revert()")
      await expect(p.locator(".rel-list .rel-tag")).toHaveText("同窗")
    }
  ))
test("R3 narrow read-only, detail accessible, no changes", () =>
  scenario(
    built,
    { ready: "!!document.querySelector('[data-graph-node]')", mount: "f.mount(true,355)" },
    async ({ page: p, ev }) => {
      await p.locator('[data-graph-node="p1"]').click()
      const person = p.getByRole("dialog", { name: "人物详情" })
      await expect(person.locator(".rel-header h3")).toHaveText("同伴")
      await expect(person).toContainText("一份简介")
      const bio = person.locator('.rel-bio [data-live-editor]')
      await expect(bio.locator(".cm-content[contenteditable=false]")).toBeVisible()
      await checkShortFields(bio, 1)
      await checkShortFields(person.locator(".rel-record [data-live-editor]:has(.cm-content[contenteditable=false])"), 1)
      await expect(person.locator("[contenteditable=true]")).toHaveCount(0)
      await expect(p.getByText("添加关系", { exact: true })).toHaveCount(0)
      await p.mouse.click(2, 3)
      await expect(p.getByRole("dialog")).toHaveCount(0)
      assert.equal(await ev("!!f.stage()"), false)
    }
  ))
test("678 单击查看人物和关系，拖动不误开，关闭后保留选中和展开画布", () =>
  scenario(
    built,
    { ready: "!!document.querySelector('[data-graph-node]')", mount: "f.mount(false,910)" },
    async ({ page: p, ev }) => {
      await p.getByText("暂不同步").click()
      await p.getByRole("button", { name: "分组", exact: true }).click()
      const person = p.getByRole("dialog", { name: "人物详情" })
      const record = p.getByRole("dialog", { name: "关系详情" })
      const avatar = p.locator('[data-graph-node="p2"]')
      const tag = p.locator(".crg-pair").filter({ has: avatar }).locator("[data-graph-tag]")
      const close = async () => {
        await p.keyboard.press("Escape")
        await expect(p.getByRole("dialog")).toHaveCount(0)
      }
      await p.locator(".crg-center").click()
      await expect(person.locator(".rel-header h3")).toHaveText("主角")
      await close()
      for (const target of [avatar, tag]) {
        await target.hover()
        const point = await target.boundingBox()
        assert.ok(point)
        await p.mouse.down()
        await p.mouse.move(point.x + point.width / 2 + 20, point.y + point.height / 2 + 10, { steps: 3 })
        await p.mouse.up()
        await expect(p.getByRole("dialog")).toHaveCount(0)
      }
      await avatar.click()
      await expect(person.locator(".rel-header h3")).toHaveText("角色2")
      await expect(p.locator("[data-graph-peek]")).toHaveCount(0)
      await close()
      await expect(avatar).toHaveAttribute("aria-pressed", "true")
      await p.getByRole("button", { name: "展开画布" }).click()
      await tag.click()
      await expect(record.locator(".rel-record[data-selected] [data-side=in]")).toContainText("角色2的记录")
      await close()
      await expect(tag).toHaveAttribute("aria-pressed", "true")
      await expect(p.getByRole("button", { name: "收起画布" })).toBeVisible()
      await avatar.press("Enter")
      await expect(person.locator(".rel-header h3")).toHaveText("角色2")
      await close()
      await tag.press("Space")
      await expect(record).toContainText("角色2的记录")
      await close()
      assert.equal(await ev("!!f.stage()"), false)
    }
  ))
test("678 同一人物翻到第二页关系后，单击具体标签只选中对应记录", () =>
  scenario(
    built,
    {
      ready: "!!document.querySelector('[data-graph-node]')",
      setup: 'f.extraRelations(["同乡","邻居","同僚","队友","搭档"])',
      mount: "f.mount(false,910)",
    },
    async ({ page: p }) => {
      await p.getByText("暂不同步").click()
      await p.getByRole("button", { name: "分组", exact: true }).click()
      await p.getByRole("button", { name: "下一页关系", exact: true }).click()
      await expect(p.getByRole("dialog")).toHaveCount(0)
      const tag = p.locator('[data-graph-tag="搭档"]')
      await tag.click()
      const detail = p.getByRole("dialog", { name: "关系详情" })
      await expect(detail.locator(".rel-record")).toHaveCount(6)
      await expect(detail.locator(".rel-record[data-selected]")).toHaveCount(1)
      await expect(detail.locator(".rel-record[data-selected]")).toContainText("关于搭档的记录")
      await p.keyboard.press("Escape")
      await expect(tag).toHaveAttribute("aria-pressed", "true")
      await expect(p.locator('[data-graph-tag="队友"]')).toHaveAttribute("aria-pressed", "false")
    }
  ))
test("R3 direction drafts, matching peer, cancel confirmation, pan, zoom and navigation", () =>
  scenario(
    built,
    {
      ready: "!!document.querySelector('[data-graph-node]')",
      mount: "f.mount(false,720)",
    },
    async ({ page: p, ev }) => {
      p.setDefaultTimeout(6000)
      await p.getByText("暂不同步").click()
      const canvas = p.locator("[data-graph-canvas]")
      await p.getByRole("button", { name: "分组", exact: true }).click()
      await expect(p.locator("[data-graph-node]")).toHaveCount(6)
      await canvas.focus()
      await p.keyboard.press("=")
      await expect(p.getByRole("button", { name: "还原缩放与位置" })).toHaveText("120%")
      await p.keyboard.press("ArrowLeft")
      await p.keyboard.press("0")
      await expect(p.getByRole("button", { name: "还原缩放与位置" })).toHaveText("100%")
      const rect = await canvas.boundingBox()
      assert.ok(rect)
      await p.mouse.move(rect.x + 15, rect.y + 14)
      await p.mouse.down()
      await p.mouse.move(rect.x + 45, rect.y + 34, { steps: 4 })
      await p.mouse.up()
      await expect(p.locator(".crg-camera")).toHaveCSS("transform", "matrix(1, 0, 0, 1, 30, 20)")
      await p.mouse.wheel(0, -100)
      await expect(p.getByRole("button", { name: "还原缩放与位置" })).not.toHaveText("100%")
      await p.getByRole("button", { name: "适应画布" }).click()
      await p.getByRole("button", { name: "添加关系", exact: true }).click()
      const add = p.getByRole("dialog", { name: "添加关系" })
      await expect(add.getByRole("radio", { name: "对方发出" })).toBeDisabled()
      await add.getByLabel("关系对象").selectOption("p1")
      await add.getByLabel("关系名称", { exact: true }).fill("同窗")
      await add.getByText("对方发出", { exact: true }).click()
      await expect(add.locator(".rel-tag[data-dir=in]")).toHaveCount(1)
      await add.getByText("双向关系", { exact: true }).click()
      await add.locator(".cm-content").last().click()
      await p.keyboard.insertText("只属于同伴")
      await add.getByLabel("关系对象").selectOption("p2")
      await expect(add).not.toContainText("只属于同伴")
      await add.getByLabel("关系对象").selectOption("p1")
      await expect(add).toContainText("只属于同伴")
      await add.getByRole("button", { name: "取消" }).click()
      assert.equal(await ev("!!f.stage()"), false)
      await p.getByRole("button", { name: "展开画布" }).click()
      await p.locator('[data-graph-tag="同窗"]').click()
      await expect(p.getByRole("dialog", { name: "关系详情" }).locator(".rel-record[data-selected]")).toContainText("第一段")
      await p.keyboard.press("Escape")
      await expect(p.getByRole("dialog")).toHaveCount(0)
      await expect(p.getByRole("button", { name: "收起画布" })).toBeVisible()
      await p.getByRole("button", { name: "查看详情", exact: true }).click()
      await p.getByRole("button", { name: "在列表中查看" }).click()
      await expect(p.locator('.crg[data-expanded="true"]')).toHaveCount(0)
      await expect(p.locator(".rel-list")).toBeVisible()
      await p.getByPlaceholder("搜索人物、关系或介绍").fill("同伴")
      await p.locator(".rel-list").getByRole("button", { name: "编辑", exact: true }).click()
      const edit = p.getByRole("dialog", { name: "编辑关系" })
      await edit.getByText("双向关系", { exact: true }).click()
      await edit.getByRole("button", { name: "保存修改" }).click()
      await expect(p.locator(".rel-list .rel-tag[data-dir=both]")).toHaveCount(1)
      await p.locator(".rel-list").getByRole("button", { name: "编辑", exact: true }).first().click()
      await edit.getByText("对方发出", { exact: true }).click()
      await edit.getByRole("button", { name: "保存修改" }).click()
      await expect(p.getByRole("dialog", { name: "改为单向关系" })).toBeVisible()
      await p.mouse.click(6, 5)
      await expect(edit).toBeVisible()
      await p.mouse.click(6, 5)
      await expect(edit).toHaveCount(0)
      await expect(p.locator(".rel-list .rel-tag[data-dir=both]")).toHaveCount(1)
    }
  ))

test("R3 starting from the reverse side preserves its introduction and reuses a matching outgoing record", () =>
  scenario(
    built,
    {
      ready: "!!document.querySelector('[data-graph-node]')",
      mount: "f.mount()",
    },
    async ({ page: p, ev }) => {
      await p.getByText("暂不同步").click()
      await p.getByRole("button", { name: "添加关系", exact: true }).click()
      const add = p.getByRole("dialog", { name: "添加关系" })
      await add.getByLabel("关系对象").selectOption("p1")
      await add.getByText("对方发出", { exact: true }).click()
      await add.getByLabel("关系名称", { exact: true }).fill("同窗")
      await add.locator(".cm-content").click()
      await p.keyboard.insertText("反向的介绍")
      await add.getByText("双向关系", { exact: true }).click()
      await expect(add).toContainText("反向的介绍")
      await expect(add).toContainText("第一段")
      await add.getByRole("button", { name: "添加关系", exact: true }).click()
      await expect(p.locator(".rel-list")).toBeVisible()
      assert.equal(await ev("f.stage().changes.length"), 1)
      assert.equal(await ev("f.stage().changes[0].targetId"), "p1")
      assert.equal(await ev("f.stage().changes[0].request.body.relationships[0].description"), "反向的介绍")
    }
  ))

test("R3 本方介绍原位编辑时保留超限输入，修正后沿用原标签和目标，撤销可恢复", () =>
  scenario(
    built,
    { ready: "!!document.querySelector('[data-graph-node]')", mount: "f.mount()" },
    async ({ page: p, ev }) => {
      await p.getByText("暂不同步").click()
      await p.getByRole("tab", { name: "关系列表" }).click()
      await p.getByPlaceholder("搜索人物、关系或介绍").fill("同伴")
      const field = p.locator(".rel-list [data-character-markdown] .md-live-shell [data-live-ai=setting]")
      const editor = field.locator(".cm-content")
      await checkShortFields(field, 1)
      const shortHeight = await field.evaluate(el => el.getBoundingClientRect().height)
      await expect(p.locator(".rel-list .character-md-count")).toHaveCount(0)
      await editor.click()
      await p.keyboard.press("ControlOrMeta+a")
      await p.keyboard.insertText("读".repeat(501))
      await expect(p.getByText("关系介绍尚未保存，点击修正")).toBeVisible()
      await expect.poll(() => field.evaluate(el => el.getBoundingClientRect().height)).toBeGreaterThan(shortHeight)
      assert.equal(await ev("!!f.stage()"), false)
      await p.keyboard.press("Backspace")
      await expect(p.getByText("关系介绍尚未保存，点击修正")).toHaveCount(0)
      assert.equal(await ev("f.stage().changes[0].request.body.relationships[0].description"), "读".repeat(500))
      assert.equal(await ev("f.stage().changes[0].request.body.relationships[0].characterId"), "p1")
      await expect(p.locator(".rel-list .rel-tag")).toHaveText("同窗")
      await ev("f.revert()")
      await expect(editor).toContainText("第一段")
      await checkShortFields(field, 1)
    }
  ))

test("图谱分组翻页后收窄和展开，所选人物跟随页码，工具栏无重叠", () =>
  scenario(
    built,
    { ready: "!!document.querySelector('[data-graph-node]')", mount: "f.mount(false,1240)" },
    async ({ page: p, frames }) => {
      await p.getByText("暂不同步").click()
      await p.getByRole("button", { name: "分组", exact: true }).click()
      await p.getByRole("button", { name: "下一组" }).click()
      const chosen = p.locator('[data-graph-node="p12"]')
      await chosen.click()
      await expect(p.getByRole("dialog", { name: "人物详情" }).locator(".rel-header h3")).toHaveText("角色12")
      await p.keyboard.press("Escape")
      await expect(p.getByRole("dialog")).toHaveCount(0)
      await p.getByRole("button", { name: "展开画布" }).click()
      const problems: string[] = []
      for (const width of [1240, 1061, 1060, 791, 790, 571, 570, 461, 460, 355, 300]) {
        await p.locator("#panel").evaluate((panel, width) => { panel.style.width = width + "px" }, width)
        await frames()
        await expect(chosen).toHaveAttribute("aria-pressed", "true")
        await expect(p.locator(".crg-pager")).toHaveText(width < 430 ? "3 / 16" : "2 / 11")
        const issues = await p.locator(".crg").evaluate(graph => {
          const parts = graph.querySelectorAll<HTMLElement>(".crg-population,.rel-sync-status,.crg-tools,.crg-legend,.crg-selection,.crg-zoom")
          const boxes = [...parts].filter(el => el.offsetWidth).map(el => ({ name: el.className, box: el.getBoundingClientRect() }))
          const area = graph.getBoundingClientRect()
          const issues: string[] = []
          boxes.forEach(({ name, box: a }, i) => {
            if (a.left < area.left || a.right > area.right) issues.push("越界 " + name)
            for (const { name: other, box: b } of boxes.slice(0, i)) {
              if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top)
                issues.push("重叠 " + name + "/" + other)
            }
          })
          return issues
        })
        problems.push(...issues.map(issue => width + "px " + issue))
      }
      assert.deepEqual(problems, [])
      await p.getByRole("button", { name: "收起画布" }).click()
      await expect(chosen).toHaveAttribute("aria-pressed", "true")
      await p.getByRole("button", { name: "上一组" }).click()
      await expect(p.getByRole("button", { name: "查看详情", exact: true })).toHaveCount(0)
    }
  ))
