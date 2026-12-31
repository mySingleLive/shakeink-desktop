import assert from "node:assert/strict"
import { test } from "node:test"
import { chromium, type Browser, type Page } from "playwright-core"
import { withSidebar } from "../helpers/sidebar-navigation-fixture"

let browser: Browser
test.before(async () => {
  browser = await chromium.launch({ headless: true, executablePath: process.env.SHAKEINK_TEST_CHROMIUM })
})
test.after(async () => { await browser?.close() })

function volume(index: number, parents: { title: string; start: number }[], ...titles: string[]) {
  return {
    id: "stored-" + index, title: "存储卷" + index, index, parents,
    chapters: titles.map((title, i) => ({
      id: "leaf-" + index + "-" + i, title, index: i + 1, status: i ? "FINAL" : "WRITTEN", wordCount: 150,
    })),
  }
}

async function show(page: Page, volumes: ReturnType<typeof volume>[]) {
  await page.evaluate(volumes => {
    const fixture = (window as any).sidebarFixture
    const novel = { ...fixture.data["/api/novels/isolated-a"].novel, volumes }
    fixture.data["/api/novels/isolated-a"] = { novel }
    fixture.query.setQueryData(["novels", novel.id], { novel })
  }, volumes)
  await page.getByRole("tab", { name: "正文", exact: true }).click()
  await page.getByText("出发", { exact: false }).first().waitFor()
}

async function activeChapter(page: Page) {
  return page.evaluate(() => {
    const tabs = (window as any).sidebarFixture.state().tabs
    const tab = tabs.tabs.find((item: { id: string }) => item.id === tabs.activeTabId)
    return [tab.type, tab.novelId, tab.refId, tab.title]
  })
}

test("707 只有章节时直接展示原题和状态，普通作品保留原编号", () => withSidebar(browser, {}, async page => {
  await show(page, [volume(1, [], "第一回 渡江", "第二目 登岸")])
  assert.equal(await page.getByText("存储卷", { exact: false }).count(), 0)
  const chapter = page.getByRole("button", { name: "第二目 登岸", exact: true })
  assert.equal(await chapter.locator(".lucide-circle-check-big").count(), 1)
  assert.equal(await page.getByRole("button", { name: "第一回 渡江", exact: true }).count(), 1)
  await chapter.click()
  assert.deepEqual(await activeChapter(page), ["chapter-content", "isolated-a", "leaf-1-1", "第二目 登岸"])
  assert.equal(await page.getByRole("button", { name: "第 1 章 出发", exact: true }).count(), 1)
  assert.equal(await page.getByRole("button", { name: "第一卷", exact: true }).count(), 1)
}))

test("707 无分章正文可直接打开，根菜单可向唯一容器添加章节", () => withSidebar(browser, {}, async page => {
  await show(page, [volume(1, [], "未分章正文")])
  const leaf = page.getByRole("button", { name: "正文", exact: true })
  assert.equal(await leaf.count(), 1)
  await leaf.click()
  assert.deepEqual(await activeChapter(page), ["chapter-content", "isolated-a", "leaf-1-0", "正文"])
  await page.evaluate(() => {
    const fixture = (window as any).sidebarFixture
    if (!crypto.randomUUID) Object.defineProperty(crypto, "randomUUID", { value: () => "synthetic" })
    fixture.data["/api/novels/isolated-a/outline/volumes/stored-1/chapters"] = { chapter: { id: "added", title: "新章" } }
  })
  await page.getByRole("button", { name: "正文导航功能菜单" }).first().click()
  await page.getByRole("menuitem", { name: "添加卷", exact: true }).waitFor()
  assert.equal(await page.getByRole("menuitem", { name: "删除本卷", exact: true }).count(), 0)
  await page.getByRole("menuitem", { name: "添加章节", exact: true }).click()
  await page.getByRole("textbox", { name: "章节名" }).fill("新章")
  await page.getByRole("button", { name: "保存", exact: true }).click()
  await page.getByRole("dialog").waitFor({ state: "hidden" })
  assert.deepEqual(await activeChapter(page), ["chapter-content", "isolated-a", "added", "新章"])
}))

test("707 按偏移区分同名部和同名篇，内外层独立折叠，序言不能充当添加目标", () => withSidebar(browser, {}, async page => {
  const part = (start: number) => ({ title: "上部", start })
  const piece = (start: number) => ({ title: "第一篇", start })
  await show(page, [
    volume(1, [], "正文序言"),
    volume(2, [part(20), piece(25)], "第一回 初见"),
    volume(3, [part(20), { title: "第二篇", start: 60 }], "第二回 分别"),
    volume(4, [part(100), piece(105)], "第一回 重逢"),
    volume(5, [{ title: "番外", start: 160 }], "后记"),
  ])
  const row = (name: string) => page.getByRole("button", { name, exact: true })
  assert.equal(await row("上部").count(), 2)
  assert.equal(await row("第一篇").count(), 2)
  assert.equal(await row("番外").count(), 1)
  assert.equal(await row("后记").count(), 1)
  assert.equal(await row("正文序言").count(), 1)
  assert.equal(await row("第一篇").first().getByRole("button", { name: /功能菜单/u }).count(), 1)
  await row("第一篇").first().click()
  assert.equal(await row("第一回 初见").count(), 0)
  await row("上部").first().click()
  assert.equal(await row("第二回 分别").count(), 0)
  assert.equal(await row("第一回 重逢").count(), 1)
  await row("上部").first().press("Enter")
  assert.equal(await row("第一回 初见").count(), 0)
  assert.equal(await row("第二回 分别").count(), 1)
  await row("第一回 重逢").click()
  assert.deepEqual(await activeChapter(page), ["chapter-content", "isolated-a", "leaf-4-0", "第一回 重逢"])
  await row("正文导航功能菜单").first().click()
  await page.getByRole("menuitem", { name: "添加卷", exact: true }).waitFor()
  assert.equal(await page.getByRole("menuitem", { name: "添加章节", exact: true }).count(), 0)
}))
