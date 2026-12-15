import assert from "node:assert/strict"
import { test } from "node:test"
import type { Browser, Page } from "playwright-core"
import { expect } from "@playwright/test"
import { launch, revealTimelineCard, withWorldline, type WorldlineView } from "../helpers/worldline-browser-fixture"
import { chooseSelectField } from "../helpers/select-field"

/* docs/643 ES-01..ES-06: a work without any worldline opens the worldline panel with the approved empty state. Real
 * WorldlinePanel, real PlanningWorkspace, in-page planning fixture. Synthetic data only. */
const base = (over: Partial<WorldlineView> = {}): WorldlineView => ({
  version: 1,
  data: { schemaVersion: 1, worlds: [], lines: [], events: [], periods: [], cards: [], volumes: [], chapters: [], connections: [] },
  characters: [], materials: [], readonly: false, history: [], proposals: [], ...over,
})
const withWorlds = (names: string[]): WorldlineView["data"] => ({
  schemaVersion: 1, worlds: names.map((name, i) => ({ id: `w${i + 1}`, name })), lines: [], events: [], periods: [], cards: [], volumes: [], chapters: [], connections: [],
})
/** docs/638: the real reproduction used the product defaults (zoom levels on, command controller mounted). */
const PRODUCT_DEFAULT = { zoomLevels: "default", controller: true } as const

const emptyState = (page: Page) => page.locator("[data-worldline-empty]")
const toolbar = (page: Page) => page.getByRole("toolbar", { name: "世界线工具栏" })
const createButton = (page: Page) => page.getByRole("button", { name: "＋ 创建第一条世界线" })
const worldSelect = (page: Page) => page.getByRole("combobox", { name: "当前世界线" })
const more = (page: Page) => page.getByRole("button", { name: "更多操作", exact: true })
/** "disabled" proves the panel still owns the command and only refuses it; "none" would mean no registration. */
const searchOwner = (page: Page, selector: string) =>
  page.evaluate(sel => (window as any).desktopCommandTargets.owner("worldline.search", document.querySelector(sel)), selector)
const posts = (page: Page) => page.evaluate(() => (window as any).posts as { operations?: { kind: string; collection?: string }[] }[])
const worlds = (page: Page) => page.evaluate(() => (window as any).planningState().data.worlds as { id: string; name: string }[])

async function deleteCurrentWorldline(page: Page) {
  await more(page).click()
  await page.getByRole("menuitem", { name: "世界线设置" }).click()
  const dialog = page.getByRole("dialog", { name: "世界线设置" })
  await expect(dialog).toBeVisible()
  await dialog.getByRole("button", { name: "删除（有引用时先解除，可撤销）" }).click()
  await expect(dialog).toHaveCount(0)
}

let browser: Browser
test.before(async () => { browser = await launch() })
test.after(async () => { await browser?.close() })

test("ES-01: zero worldlines shows the approved empty state and nothing else (product defaults)", () => withWorldline(browser, base(), async page => {
  const state = emptyState(page)
  await expect(state).toBeVisible()
  await expect(page.locator("[data-worldline-root]")).toHaveCount(1)
  await expect(state.locator("svg")).toHaveCount(1)
  assert.equal(await state.locator("svg").first().evaluate((el) => !!el.closest("[aria-hidden=\"true\"]")), true, "the glyph is hidden from assistive technology")
  await expect(state.getByRole("heading", { name: "还没有世界线" })).toBeVisible()
  await expect(state.getByText("世界线记录客观发生的历史。事件、时期与角色变化都挂在这条线上。")).toBeVisible()
  await expect(createButton(page)).toBeEnabled()
  await expect(state.getByText("创建后可设置历法、参考零点与时间基准。")).toBeVisible()
  await expect(toolbar(page)).toHaveCount(0)
  await expect(page.locator("[data-worldline-panel]")).toHaveCount(0)
  assert.equal((await posts(page)).length, 0, "the empty state writes nothing")
  assert.equal(await searchOwner(page, "[data-worldline-root]"), "disabled", "no search box: the command stays registered but refuses")
  await createButton(page).click()
  await expect(page.getByRole("dialog", { name: "世界线设置" })).toBeVisible()
  assert.equal((await posts(page)).length, 0, "opening the dialog writes nothing")
}, PRODUCT_DEFAULT))

test("ES-02: a read-only work disables the create entry and explains why", () => withWorldline(browser, base({ readonly: true }), async page => {
  await expect(emptyState(page)).toBeVisible()
  await expect(createButton(page)).toBeDisabled()
  await expect(emptyState(page).getByText("当前作品为只读，无法新建世界线。")).toBeVisible()
  await createButton(page).click({ force: true })
  await expect(page.getByRole("dialog")).toHaveCount(0)
  assert.equal((await posts(page)).length, 0)
}, PRODUCT_DEFAULT))

test("ES-03: zero worldlines with zoom levels off and no command controller shows the same empty state", () => withWorldline(browser, base(), async page => {
  await expect(emptyState(page)).toBeVisible()
  await expect(createButton(page)).toBeEnabled()
  await expect(toolbar(page)).toHaveCount(0)
  await expect(page.locator("[data-worldline-panel]")).toHaveCount(0)
}))

test("ES-04: orphan events with zero worldlines still show the empty state (adversarial / legacy data)", () => withWorldline(browser, base({
  data: { schemaVersion: 1, worlds: [], lines: [], events: [{ id: "e1", line: "ghost", parent: null, title: "孤儿事件", time: { kind: "exact", value: 24 } }], periods: [], cards: [], volumes: [], chapters: [], connections: [] },
}), async page => {
  await expect(emptyState(page)).toBeVisible()
  await expect(toolbar(page)).toHaveCount(0)
  await expect(page.locator("[data-worldline-panel]")).toHaveCount(0)
}, PRODUCT_DEFAULT))

test("ES-05: the empty state create button makes the first worldline and switches to it", () => withWorldline(browser, base(), async page => {
  await createButton(page).click()
  const dialog = page.getByRole("dialog", { name: "世界线设置" })
  await expect(dialog).toBeVisible()
  await dialog.getByLabel("名称", { exact: true }).fill("主世界线")
  await dialog.getByRole("button", { name: "确认" }).click()
  await expect(dialog).toHaveCount(0)
  await expect(emptyState(page)).toHaveCount(0)
  await expect(toolbar(page)).toBeVisible()
  const created = await worlds(page)
  assert.equal(created.length, 1)
  assert.equal(created[0].name, "主世界线")
  await expect(worldSelect(page)).toContainText("主世界线")
  await worldSelect(page).click()
  await expect(page.getByRole("option", { name: "主世界线", exact: true })).toHaveCount(1)
  await page.keyboard.press("Escape")
  assert.equal(await searchOwner(page, "[data-worldline-search]"), "enabled")
  const operations = (await posts(page)).at(-1)?.operations ?? []
  assert.ok(operations.some(op => op.kind === "put" && op.collection === "worlds"), JSON.stringify(operations))
}, PRODUCT_DEFAULT))

test("ES-06: deleting the last worldline shows the empty state", () => withWorldline(browser, base({ data: withWorlds(["甲世界线"]) }), async page => {
  await deleteCurrentWorldline(page)
  await expect(emptyState(page)).toBeVisible()
  await expect(toolbar(page)).toHaveCount(0)
  await expect(page.locator("[data-worldline-panel]")).toHaveCount(0)
  assert.equal((await worlds(page)).length, 0)
  const operations = (await posts(page)).at(-1)?.operations ?? []
  assert.ok(operations.some(op => op.kind === "delete" && op.collection === "worlds"), JSON.stringify(operations))
}, PRODUCT_DEFAULT))

test("WE-05: one worldline with no events keeps the toolbar and a zoom label with a unit", () => withWorldline(browser, base({ data: withWorlds(["主世界线"]) }), async page => {
  await expect(toolbar(page)).toBeVisible()
  await expect(emptyState(page)).toHaveCount(0)
  await expect(page.locator("[data-zoom-value]")).toHaveText(/^\d+\s*(小时|年)$/)
}, PRODUCT_DEFAULT))

test("WE-06: one worldline with two events renders the timeline", () => withWorldline(browser, base({
  data: {
    schemaVersion: 1, worlds: [{ id: "w", name: "主世界线" }], lines: [], periods: [], cards: [], volumes: [], chapters: [], connections: [],
    events: [
      { id: "e1", line: "w", parent: null, title: "渡口相遇", time: { kind: "exact", value: 24 } },
      { id: "e2", line: "w", parent: null, title: "东宫失言案", time: { kind: "exact", value: 48 } },
    ],
  },
}), async page => {
  await expect(toolbar(page)).toBeVisible()
  await expect(emptyState(page)).toHaveCount(0)
  for (const title of ["渡口相遇", "东宫失言案"]) {
    const card = page.locator(`[data-timeline-plane] [data-event-card][aria-label="${title}"]`)
    await revealTimelineCard(page, card)
    await expect(card).toBeVisible()
  }
}, PRODUCT_DEFAULT))

test("WE-07: deleting the selected worldline falls back to the first one", () => withWorldline(browser, base({ data: withWorlds(["甲世界线", "乙世界线"]) }), async page => {
  await chooseSelectField(page, worldSelect(page), "乙世界线")
  await deleteCurrentWorldline(page)
  await expect(toolbar(page)).toBeVisible()
  await expect(worldSelect(page)).toContainText("甲世界线")
  assert.equal((await worlds(page)).length, 1)
}, PRODUCT_DEFAULT))
