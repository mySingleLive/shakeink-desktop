import assert from "node:assert/strict"
import { test } from "node:test"
import type { Browser, Page } from "playwright-core"
import { expect } from "@playwright/test"
import { launch, revealTimelineCard, withWorldline, type WorldlineView } from "../helpers/worldline-browser-fixture"
import { chooseSelectField } from "../helpers/select-field"

/* docs/643 WD-01..WD-14: the worldline settings dialog after the approved redesign. Real WorldlinePanel, real
 * PlanningWorkspace, in-page planning fixture. Synthetic data only. */
const view = (over: Partial<WorldlineView> = {}): WorldlineView => ({
  version: 1,
  data: {
    schemaVersion: 1,
    worlds: [{ id: "w1", name: "主世界线" }],
    lines: [{ id: "l1", name: "主叙事线", primary: true }],
    events: [{ id: "e1", line: "w1", parent: null, title: "渡口相遇", time: { kind: "exact", value: 24 } }],
    periods: [], cards: [], volumes: [], chapters: [], connections: [],
  },
  characters: [], materials: [], readonly: false, history: [], proposals: [], ...over,
})
const emptyView = (): WorldlineView => ({ ...view(), data: { schemaVersion: 1, worlds: [], lines: [], events: [], periods: [], cards: [], volumes: [], chapters: [], connections: [] } })
const withBase = (): WorldlineView => {
  const v = view()
  ;(v.data as any).worlds[0].timeBases = [{ id: "b1", name: "甲", calendar: { kind: "fixed", epoch: "零点甲" }, offset: null, scale: 1, anchor: null, boundary: "start" }]
  return v
}
const withBases = (): WorldlineView => {
  const v = view()
  ;(v.data as any).worlds[0].timeBases = [
    { id: "b1", name: "甲", calendar: { kind: "fixed", epoch: "零点甲" }, offset: null, scale: 1, anchor: null, boundary: "start" },
    { id: "b2", name: "乙", calendar: { kind: "fixed", epoch: "零点乙" }, offset: null, scale: 1, anchor: null, boundary: "start" },
  ]
  return v
}

const more = (page: Page) => page.getByRole("button", { name: "更多操作", exact: true })
const dialog = (page: Page) => page.getByRole("dialog", { name: "世界线设置" })
const posts = (page: Page) => page.evaluate(() => (window as any).posts as { operations?: any[] }[])
const worlds = (page: Page) => page.evaluate(() => (window as any).planningState().data.worlds as any[])

async function openCreate(page: Page) {
  await more(page).click()
  await page.getByRole("menuitem", { name: "＋ 世界线" }).click()
  await dialog(page).waitFor()
}
async function openEdit(page: Page) {
  await more(page).click()
  await page.getByRole("menuitem", { name: "世界线设置" }).click()
  await dialog(page).waitFor()
}
/** The dialog unmounts when it closes, so a reopened details starts collapsed; the guard keeps the helper idempotent. */
async function expandBases(page: Page) {
  const details = dialog(page).locator("details")
  if (!(await details.evaluate((el: HTMLDetailsElement) => el.open))) await details.locator("summary").click()
}
/** Scrolls the dialog body (the overflow-y container between the name field and the form) and reports whether one exists. */
const scrollBody = (page: Page, top: number) =>
  dialog(page).getByLabel("名称", { exact: true }).evaluate((el, amount) => {
    let node: HTMLElement | null = el.parentElement
    while (node && node.tagName !== "FORM") {
      const style = getComputedStyle(node)
      if ((style.overflowY === "auto" || style.overflowY === "scroll") && node.scrollHeight > node.clientHeight) {
        node.scrollTop = amount
        return true
      }
      node = node.parentElement
    }
    return false
  }, top)
const FIELDS = ["名称", "历法类型", "参考零点", "一天的小时数", "一月天数", "一年月数"]

let browser: Browser
test.before(async () => { browser = await launch() })
test.after(async () => { await browser?.close() })

test("WD-01: a new worldline dialog shows the approved structure", () => withWorldline(browser, emptyView(), async page => {
  await page.getByRole("button", { name: "＋ 创建第一条世界线" }).click()
  const d = dialog(page)
  await expect(d).toBeVisible()
  await expect(d.getByRole("heading", { name: "世界线设置" })).toBeVisible()
  await expect(d.getByText("名称与历法决定这条世界线上的时间怎么显示。")).toBeVisible()
  for (const name of FIELDS) await expect(d.getByLabel(name, { exact: true })).toBeVisible()
  assert.equal(await d.locator("details").evaluate((el: HTMLDetailsElement) => el.open), false)
  await expect(d.getByRole("button", { name: "取消" })).toBeVisible()
  await expect(d.getByRole("button", { name: "确认" })).toBeVisible()
  await expect(d.getByRole("button", { name: "删除（有引用时先解除，可撤销）" })).toHaveCount(0)
}))

test("WD-02: submitting only a name writes the same payload as before", () => withWorldline(browser, emptyView(), async page => {
  await page.getByRole("button", { name: "＋ 创建第一条世界线" }).click()
  await dialog(page).getByLabel("名称", { exact: true }).fill("主世界线")
  await dialog(page).getByRole("button", { name: "确认" }).click()
  await expect(dialog(page)).toHaveCount(0)
  const op = (await posts(page)).at(-1)!.operations![0]
  assert.equal(op.kind, "put")
  assert.equal(op.collection, "worlds")
  assert.equal(op.value.name, "主世界线")
  assert.equal(op.value.calendar.kind, "fixed")
  assert.equal(op.value.calendar.epoch, "故事开始")
  assert.equal(op.value.calendar.hoursPerDay, 24)
  assert.equal(op.value.calendar.daysPerMonth, null)
  assert.equal(op.value.calendar.monthsPerYear, null)
  assert.deepEqual(op.value.timeBases, [])
  assert.equal(op.value.worldId, null)
}))

test("WD-02b: a read-only work disables every entry into the worldline dialog", () => withWorldline(browser, view({ readonly: true }), async page => {
  await more(page).click()
  for (const name of ["世界线设置", "＋ 世界线", "单位与对应"]) await expect(page.getByRole("menuitem", { name, exact: true })).toBeDisabled()
  await page.getByRole("menuitem", { name: "＋ 世界线" }).click({ force: true })
  await expect(dialog(page)).toHaveCount(0)
  assert.equal((await posts(page)).length, 0)
}))

test("WD-03: the two unit labels are plain names with a 留空未知 placeholder", () => withWorldline(browser, view(), async page => {
  await openEdit(page)
  const d = dialog(page)
  await expect(d.getByLabel("一月天数", { exact: true })).toHaveAttribute("placeholder", "留空未知")
  await expect(d.getByLabel("一年月数", { exact: true })).toHaveAttribute("placeholder", "留空未知")
  await expect(d.getByLabel("名称", { exact: true })).toBeVisible()
  await expect(d.getByLabel("参考点对应值（留空未知）", { exact: true })).toHaveCount(1)
}))

test("WD-04: editing an existing worldline prefills the name and shows the delete action", () => withWorldline(browser, view(), async page => {
  await openEdit(page)
  const d = dialog(page)
  await expect(d.getByLabel("名称", { exact: true })).toHaveValue("主世界线")
  await expect(d.getByRole("button", { name: "删除（有引用时先解除，可撤销）" })).toBeVisible()
  await expect(d.getByText("名称与历法决定这条世界线上的时间怎么显示。")).toHaveCount(0)
  await d.getByLabel("名称", { exact: true }).fill("改名后的世界线")
  await d.getByRole("button", { name: "确认" }).click()
  await expect(d).toHaveCount(0)
  assert.equal((await worlds(page))[0].name, "改名后的世界线")
}))

test("WD-05: time-base mappings can be added, selected and removed", () => withWorldline(browser, view(), async page => {
  await openEdit(page)
  await expandBases(page)
  await dialog(page).getByLabel("基准名称", { exact: true }).fill("甲")
  await dialog(page).getByLabel("显示零点", { exact: true }).fill("零点甲")
  await dialog(page).getByRole("button", { name: "确认" }).click()
  await expect(dialog(page)).toHaveCount(0)
  assert.equal((await worlds(page))[0].timeBases.length, 1)
  const operations = (await posts(page)).at(-1)!.operations!
  assert.ok(operations.every(op => op.collection === "worlds"), JSON.stringify(operations))

  await openEdit(page)
  await expandBases(page)
  const d = dialog(page)
  const select = d.getByLabel("时间基准", { exact: true })
  await chooseSelectField(page, select, "甲")
  await expect(d.getByLabel("删除此时间基准")).toHaveCount(1)
  await chooseSelectField(page, select, "新增基准")
  await expect(d.getByLabel("删除此时间基准")).toHaveCount(0)
  await chooseSelectField(page, select, "甲")
  await d.getByLabel("删除此时间基准").check()
  await d.getByRole("button", { name: "确认" }).click()
  await expect(d).toHaveCount(0)
  assert.equal((await worlds(page))[0].timeBases.length, 0)
}))

test("WD-05b: switching between two existing bases clears the delete checkbox", () => withWorldline(browser, withBases(), async page => {
  await openEdit(page)
  await expandBases(page)
  const d = dialog(page)
  const select = d.getByLabel("时间基准", { exact: true })
  await chooseSelectField(page, select, "甲")
  await d.getByLabel("删除此时间基准").check()
  await chooseSelectField(page, select, "乙")
  assert.equal(await d.getByLabel("删除此时间基准").isChecked(), false, "the checkbox must not carry over to another base")
  await d.getByRole("button", { name: "确认" }).click()
  await expect(d).toHaveCount(0)
  assert.deepEqual((await worlds(page))[0].timeBases.map((base: any) => base.name), ["甲", "乙"])
}))

test("WD-06: the header and footer stay in view while the body scrolls", () => withWorldline(browser, view(), async page => {
  await page.setViewportSize({ width: 1440, height: 560 })
  await openEdit(page)
  const d = dialog(page)
  await expandBases(page)
  await expect(d.getByRole("heading", { name: "世界线设置" })).toBeInViewport()
  await expect(d.getByRole("button", { name: "取消" })).toBeInViewport()
  await expect(d.getByRole("button", { name: "确认" })).toBeInViewport()
  assert.equal(await scrollBody(page, 120), true, "the dialog body is the scrolling element")
  await expect(d.getByRole("heading", { name: "世界线设置" })).toBeInViewport()
  await expect(d.getByRole("button", { name: "确认" })).toBeInViewport()
}, { width: 1440 }))

test("WD-07: Escape and 取消 close the dialog without a request", () => withWorldline(browser, view(), async page => {
  await openEdit(page)
  await page.keyboard.press("Escape")
  await expect(dialog(page)).toHaveCount(0)
  assert.equal((await posts(page)).length, 0)
  await openEdit(page)
  await dialog(page).getByRole("button", { name: "取消" }).click()
  await expect(dialog(page)).toHaveCount(0)
  assert.equal((await posts(page)).length, 0)
}))

test("WD-08: the other dialogs keep their structure", () => withWorldline(browser, view(), async page => {
  const check = async (name: string) => {
    const d = page.getByRole("dialog", { name })
    await expect(d).toBeVisible()
    const texts = await d.locator("button").allInnerTexts()
    assert.ok(texts.indexOf("取消") >= 0 && texts.indexOf("确认") > texts.indexOf("取消"), name + ": 取消 before 确认")
    await expect(d.getByText("名称与历法决定这条世界线上的时间怎么显示。")).toHaveCount(0)
    await expect(d.getByRole("heading", { name: "基础" })).toHaveCount(0)
    await expect(d.getByRole("heading", { name: "历法" })).toHaveCount(0)
    await expect(d.getByText("添加或修改时间基准映射")).toHaveCount(0)
    await page.keyboard.press("Escape")
    await expect(d).toHaveCount(0)
  }
  await more(page).click()
  await page.getByRole("menuitem", { name: "＋ 时期" }).click()
  await check("时期设置")
  await more(page).click()
  await page.getByRole("menuitem", { name: "跨世界连接" }).click()
  await check("跨世界连接")
  const card = page.locator("[data-timeline-plane] [data-event-card][aria-label=\"渡口相遇\"]")
  await revealTimelineCard(page, card)
  await card.locator("h3").click()
  await page.getByRole("region", { name: "世界时间线" }).or(page.locator("[aria-label=\"世界时间线\"]")).first().focus()
  await page.keyboard.press("Backspace")
  await check("删除事件")
}, { controller: true }))

test("WD-09: both menu entries open the same redesigned dialog", () => withWorldline(browser, view(), async page => {
  await openCreate(page)
  const d = dialog(page)
  await expect(d.getByRole("heading", { name: "世界线设置" })).toBeVisible()
  await expect(d.getByText("名称与历法决定这条世界线上的时间怎么显示。")).toBeVisible()
  await expect(d.getByRole("button", { name: "删除（有引用时先解除，可撤销）" })).toHaveCount(0)
  await page.keyboard.press("Escape")
  await openEdit(page)
  await expect(d.getByRole("heading", { name: "世界线设置" })).toBeVisible()
  await expect(d.getByText("名称与历法决定这条世界线上的时间怎么显示。")).toHaveCount(0)
  await expect(d.getByRole("button", { name: "删除（有引用时先解除，可撤销）" })).toBeVisible()
  for (const name of FIELDS) await expect(d.getByLabel(name, { exact: true })).toBeVisible()
  await expect(d.getByRole("button", { name: "取消" })).toBeVisible()
  await expect(d.getByRole("button", { name: "确认" })).toBeVisible()
}))

test("WD-10: an empty name cannot be submitted", () => withWorldline(browser, emptyView(), async page => {
  await page.getByRole("button", { name: "＋ 创建第一条世界线" }).click()
  const d = dialog(page)
  await d.getByRole("button", { name: "确认" }).click()
  assert.equal(await d.getByLabel("名称", { exact: true }).evaluate((el: HTMLInputElement) => el.validity.valid), false)
  await expect(d).toBeVisible()
  assert.equal((await posts(page)).length, 0)
}))

test("WD-11: switching the time base re-initialises its fields", () => withWorldline(browser, view(), async page => {
  await openEdit(page)
  await expandBases(page)
  await dialog(page).getByLabel("基准名称", { exact: true }).fill("甲")
  await dialog(page).getByLabel("显示零点", { exact: true }).fill("零点甲")
  await dialog(page).getByRole("button", { name: "确认" }).click()
  await expect(dialog(page)).toHaveCount(0)
  await openEdit(page)
  await expandBases(page)
  const d = dialog(page)
  const select = d.getByLabel("时间基准", { exact: true })
  await chooseSelectField(page, select, "甲")
  await expect(d.getByLabel("基准名称", { exact: true })).toHaveValue("甲")
  await expect(d.getByLabel("显示零点", { exact: true })).toHaveValue("零点甲")
  await chooseSelectField(page, select, "新增基准")
  await expect(d.getByLabel("基准名称", { exact: true })).toHaveValue("")
  await expect(d.getByLabel("显示零点", { exact: true })).toHaveValue("")
}))

test("WD-12: a failed save shows the alert outside the scrolling body", () => withWorldline(browser, view(), async page => {
  await page.setViewportSize({ width: 1440, height: 560 })
  await openEdit(page)
  await expandBases(page)
  await page.evaluate(() => { (window as any).failNextSave = true })
  await dialog(page).getByRole("button", { name: "确认" }).click()
  const alert = dialog(page).getByRole("alert")
  await expect(alert).toBeVisible()
  await expect(alert).toBeInViewport()
  const insideScroller = await dialog(page).getByLabel("名称", { exact: true }).evaluate((el) => {
    let node: HTMLElement | null = el.parentElement
    while (node && node.tagName !== "FORM") {
      const style = getComputedStyle(node)
      if ((style.overflowY === "auto" || style.overflowY === "scroll") && node.scrollHeight > node.clientHeight) {
        const dialogRoot = el.closest("[role=\"dialog\"]")
        const alertElement = dialogRoot ? dialogRoot.querySelector("[role=\"alert\"]") : null
        return alertElement ? node.contains(alertElement) : null
      }
      node = node.parentElement
    }
    return null
  })
  assert.equal(insideScroller, false, "the alert sits outside the scrolling body")
  await expect(dialog(page)).toBeVisible()
  assert.equal((await posts(page)).length, 1)
}, { width: 1440 }))

test("WD-13: every field name and validation attribute is preserved", () => withWorldline(browser, withBase(), async page => {
  await openEdit(page)
  await expandBases(page)
  const d = dialog(page)
  await chooseSelectField(page, d.getByLabel("时间基准", { exact: true }), "甲")
  const fields = await d.evaluate((root) => {
    const out: Record<string, { type: string | null; required: boolean; min: string | null; step: string | null }> = {}
    root.querySelectorAll("[name]").forEach((el) => {
      out[el.getAttribute("name")!] = { type: el.getAttribute("type"), required: el.hasAttribute("required"), min: el.getAttribute("min"), step: el.getAttribute("step") }
    })
    return out
  })
  for (const name of ["title", "calendarKind", "epoch", "day", "month", "year", "baseId", "baseAnchor", "baseBoundary", "baseName", "baseKind", "baseEpoch", "baseOffset", "baseScale", "removeBase"])
    assert.ok(fields[name], "missing field " + name)
  assert.equal(fields.title.required, true)
  assert.equal(fields.day.type, "number"); assert.equal(fields.day.min, "1")
  assert.equal(fields.month.type, "number"); assert.equal(fields.month.min, "1")
  assert.equal(fields.year.type, "number"); assert.equal(fields.year.min, "1")
  assert.equal(fields.baseOffset.step, "any")
  assert.equal(fields.baseScale.step, "any"); assert.equal(fields.baseScale.min, "0.000001")
  assert.equal(fields.removeBase.type, "checkbox")
}))

test("WD-15: two mounted panels keep their dialog ids apart", () => withWorldline(browser, view(), async page => {
  // The first dialog's fixed overlay covers the second panel and menus portal to the body, so the second panel's
  // menu is opened and its item clicked programmatically.
  const moreMenu = page.getByRole("menu", { name: "更多操作" })
  await page.locator('[data-fixture-panel="p0"]').getByRole("button", { name: "更多操作", exact: true }).click()
  await moreMenu.getByRole("menuitem", { name: "世界线设置" }).click()
  await page.locator('[data-fixture-panel="p0"]').getByRole("dialog", { name: "世界线设置" }).waitFor()
  await page.evaluate(() => {
    const panel = document.querySelector('[data-fixture-panel="p1"]')
    const trigger = panel?.querySelector('button[aria-label="更多操作"]') as HTMLElement | null
    trigger?.click()
  })
  await page.waitForFunction(() => document.querySelectorAll('[data-menu-surface="true"][aria-label="更多操作"]').length >= 1)
  await page.evaluate(() => {
    const menus = [...document.querySelectorAll('[data-menu-surface="true"]')]
    const menu = menus[menus.length - 1]
    const entry = [...(menu?.querySelectorAll('[role="menuitem"]') ?? [])].find(el => el.textContent?.trim() === "世界线设置") as HTMLElement | undefined
    entry?.click()
  })
  await page.waitForFunction(() => document.querySelectorAll('[role="dialog"][aria-label="世界线设置"]').length === 2)
  const rows = await page.evaluate(() => [...document.querySelectorAll("[role=\"dialog\"][aria-label=\"世界线设置\"]")].map(dialogElement => {
    const label = [...dialogElement.querySelectorAll("label")].find(item => item.textContent?.trim() === "名称") as HTMLLabelElement | undefined
    const control = label?.control ?? null
    return {
      panel: dialogElement.closest("[data-fixture-panel]")?.getAttribute("data-fixture-panel") ?? null,
      id: control?.id ?? null,
      controlPanel: control?.closest("[data-fixture-panel]")?.getAttribute("data-fixture-panel") ?? null,
    }
  }))
  assert.equal(rows.length, 2)
  assert.notEqual(rows[0].id, rows[1].id, "ids must not repeat across mounted panels")
  for (const row of rows) assert.equal(row.controlPanel, row.panel, "each label must point at the control of its own panel")
}, { panels: 2 }))

test("WD-14: the first dialog button keeps the initial focus", () => withWorldline(browser, view(), async page => {
  await openCreate(page)
  await expect(dialog(page).getByRole("button", { name: "取消" })).toBeFocused()
  await page.keyboard.press("Escape")
  await openEdit(page)
  await expect(dialog(page).getByRole("button", { name: "删除（有引用时先解除，可撤销）" })).toBeFocused()
}))
