import assert from "node:assert/strict"
import { test } from "node:test"
import type { Browser, Page } from "playwright-core"
import { expect } from "@playwright/test"
import { launch, withPanelBoundary } from "../helpers/panel-boundary-fixture"

/* docs/639 CT-01/CT-02: a panel that throws takes down only its own tab in the real ContentTabs. */
const tabs = [
  { id: "tab-a", type: "worldline", novelId: "isolated-novel", title: "世界线" },
  { id: "tab-b", type: "theme", novelId: "isolated-novel", title: "主题" },
]
const tabStrip = (page: Page, id: string) => page.locator(`[role="tab"][data-tab-id="${id}"]`)
async function panelOf(page: Page, id: string) {
  const controls = await tabStrip(page, id).getAttribute("aria-controls")
  return page.locator(`[role="tabpanel"][id="${controls}"]`)
}

let browser: Browser
test.before(async () => { browser = await launch() })
test.after(async () => { await browser?.close() })

test("CT-01: a throwing panel shows the fallback; the staged bar of that tab is replaced, the other tab stays usable", () => withPanelBoundary(browser, { tabs, active: "tab-a", throwTabs: ["tab-a"] }, async page => {
  await page.evaluate(() => { const fixture = (window as any).boundaryFixture; fixture.seedStaged("tab-a"); fixture.seedStaged("tab-b") })
  const panelA = await panelOf(page, "tab-a"), panelB = await panelOf(page, "tab-b")
  await expect(panelA.getByRole("alert")).toBeVisible()
  // The boundary sits outside the staged layer: the whole staged surface of this tab is replaced.
  await expect(panelA.locator('[data-testid="staged-edit-button"]')).toHaveCount(0)
  const instanceB = await panelB.locator('[data-panel-id="tab-b"]').getAttribute("data-instance")
  // The other tab still switches and works while this one is in the fallback.
  await page.evaluate(() => (window as any).boundaryFixture.activate("tab-b"))
  await expect(panelB.locator('[data-panel-id="tab-b"]')).toBeVisible()
  await expect(panelB.locator('[data-testid="staged-edit-button"]')).toBeVisible()
  assert.equal(await panelB.locator('[data-panel-id="tab-b"]').getAttribute("data-instance"), instanceB)
  // A healthy panel adds no wrapper: the tabpanel's only element child is the real StagedSaveSurface root.
  const shape = await panelB.evaluate(element => ({ children: element.children.length, className: element.firstElementChild?.className ?? "" }))
  assert.equal(shape.children, 1)
  assert.ok(shape.className.includes("flex") && shape.className.includes("h-full"), shape.className)
  // Back to the failed tab: its fallback can close the tab, and the other one survives untouched.
  await page.evaluate(() => (window as any).boundaryFixture.activate("tab-a"))
  await expect(panelA.getByRole("alert")).toBeVisible()
  await panelA.getByRole("button", { name: "关闭标签页" }).click()
  await expect(tabStrip(page, "tab-a")).toHaveCount(0)
  assert.deepEqual(await page.evaluate(() => (window as any).boundaryFixture.tabs()), ["tab-b"])
  await expect(panelB.locator('[data-panel-id="tab-b"]')).toBeVisible()
  assert.equal(await panelB.locator('[data-panel-id="tab-b"]').getAttribute("data-instance"), instanceB)
  await panelB.getByLabel("草稿 tab-b").fill("仍可编辑")
  await expect(panelB.getByLabel("草稿 tab-b")).toHaveValue("仍可编辑")
}))

test("CT-02: retry restores the panel and its staged batch", () => withPanelBoundary(browser, { tabs, active: "tab-a", throwTabs: ["tab-a"] }, async page => {
  await page.evaluate(() => (window as any).boundaryFixture.seedStaged("tab-a"))
  const panelA = await panelOf(page, "tab-a"), panelB = await panelOf(page, "tab-b")
  const instanceB = await panelB.locator('[data-panel-id="tab-b"]').getAttribute("data-instance")
  await expect(panelA.getByRole("alert")).toBeVisible()
  await page.evaluate(() => (window as any).boundaryFixture.throwTab("tab-a", false))
  await panelA.getByRole("button", { name: "重试" }).click()
  await expect(panelA.locator('[data-panel-id="tab-a"]')).toBeVisible()
  await expect(panelA.locator('[data-testid="staged-edit-button"]')).toBeVisible()
  assert.equal(await panelB.locator('[data-panel-id="tab-b"]').getAttribute("data-instance"), instanceB)
}))
